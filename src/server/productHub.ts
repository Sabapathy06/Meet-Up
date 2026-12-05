import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request } from 'express';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  creatorProfileConfig,
  emailLogs,
  featureRequests,
  featureRequestVotes,
  feedbackSubmissions,
  meetings,
  notifications,
  profiles,
  releaseNotes,
  roadmapItems,
  scheduledMeetings,
} from '../db/schema.ts';
import { getOrCreateProfile, getProfileWithSettings } from '../db/repository.ts';
import {
  isVerifiedAdmin,
  isVerifiedFounder,
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { checkRateLimit, getIntegrationsStatus } from './integrations.ts';
import {
  FOUNDER_NAME,
  getResendConfigSummary,
} from './email/resend.ts';
import {
  sendFeedbackConfirmationEmail,
  sendFeedbackStatusUpdateEmail,
} from './email/emailService.ts';
import { deleteStoredMedia, getStoredMedia, saveStoredMedia } from './mediaStore.ts';

const FEEDBACK_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'feedback');
const CREATOR_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'creator');
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB

export const FEEDBACK_CATEGORIES = [
  'general',
  'bug_report',
  'feature_request',
  'ui_ux',
  'performance',
  'other',
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  general: 'General Feedback',
  bug_report: 'Bug Report',
  feature_request: 'Feature Request',
  ui_ux: 'UI/UX Improvement',
  performance: 'Performance Issue',
  other: 'Other Suggestions',
};

export const FEEDBACK_STATUSES = [
  'submitted',
  'under_review',
  'planned',
  'in_progress',
  'resolved',
  'closed',
] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  submitted: 'Submitted',
  under_review: 'Under Review',
  planned: 'Planned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const FEATURE_CATEGORIES = [
  'meetings',
  'ai_assistant',
  'collaboration',
  'scheduling',
  'mobile',
  'integrations',
  'other',
] as const;

export const FEATURE_STATUSES = [
  'under_review',
  'planned',
  'in_development',
  'released',
] as const;

export const ROADMAP_STATUSES = [
  'exploring',
  'planned',
  'in_progress',
  'under_testing',
  'released',
] as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_UPLOAD_FILENAME = /^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/;

const DEFAULT_CREATOR_PROFILE = {
  id: 'primary',
  fullName: FOUNDER_NAME,
  designation: 'Founder & Creator of MeetUp',
  photoUrl: null as string | null,
  shortBio:
    'Founder and creator behind MeetUp, focused on building fast, accessible browser-based video conferencing and real-time collaboration tools.',
  technicalInterests: [
    'Real-Time Video & WebRTC',
    'AI-Assisted Collaboration',
    'Full-Stack Web Engineering',
    'Responsive Interface Design',
  ],
  visionText:
    'Building an approachable, browser-first meeting platform where video calls, live collaboration, and structured follow-through work together without unnecessary complexity.',
  creatorMessage:
    'MeetUp was created with the vision of making online meetings more accessible, collaborative and intelligent. My goal is to build a platform where people can connect, communicate and work together seamlessly.',
  portfolioUrl: 'https://sabapathy-s-s-portfolio-ia9mzggnr.vercel.app',
  linkedinUrl: 'https://www.linkedin.com/in/sabapathy-s-s-130516315/',
};

function getClientIp(req: Request): string {
  return (req.get('x-forwarded-for') || req.ip || 'unknown').split(',')[0].trim() || 'unknown';
}

function getAppBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function detectImageMagicBytes(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeCreatorPhotoUrl(raw: unknown): string | null {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/api/uploads/creator/')) {
    const name = trimmed.slice('/api/uploads/creator/'.length);
    return SAFE_UPLOAD_FILENAME.test(name) ? trimmed : null;
  }
  return sanitizeHttpsUrl(trimmed);
}

function sanitizeStringArray(raw: unknown, maxItems = 20, maxItemLen = 240): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const text = item.trim().slice(0, maxItemLen);
    if (text) cleaned.push(text);
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

function isValidFeedbackScreenshotUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/api/uploads/feedback/')) return null;
  const filename = trimmed.slice('/api/uploads/feedback/'.length);
  return SAFE_UPLOAD_FILENAME.test(filename) ? trimmed : null;
}

let defaultsSeedPromise: Promise<void> | null = null;

async function ensureProductHubDefaults(): Promise<void> {
  if (defaultsSeedPromise) return defaultsSeedPromise;
  defaultsSeedPromise = (async () => {
    try {
      // 1. Seed verified Creator Profile if absent
      const existingCreator = await db
        .select({ id: creatorProfileConfig.id })
        .from(creatorProfileConfig)
        .where(eq(creatorProfileConfig.id, 'primary'))
        .limit(1);

      if (existingCreator.length === 0) {
        await db
          .insert(creatorProfileConfig)
          .values(DEFAULT_CREATOR_PROFILE)
          .onConflictDoNothing();
      }

      // 2. Seed initial honest Feature Requests if empty
      const existingFeatures = await db
        .select({ id: featureRequests.id, title: featureRequests.title })
        .from(featureRequests)
        .limit(1);

      let seededFeatureIds: Record<string, string> = {};
      if (existingFeatures.length === 0) {
        const insertedFeatures = await db
          .insert(featureRequests)
          .values([
            {
              authorName: 'MeetUp Community',
              title: 'Export AI Summaries & Transcripts as Markdown or PDF',
              description:
                'Allow hosts and attendees to download structured AI meeting summaries, action items, and live captions as formatted Markdown or PDF documents directly from Meeting History.',
              category: 'ai_assistant',
              status: 'planned',
              voteCount: 0,
              isFeatured: true,
            },
            {
              authorName: 'MeetUp Community',
              title: 'Calendar Invite (.ics) Attachments for Scheduled Meetings',
              description:
                'Attach standard .ics calendar files to scheduled meeting confirmation and invitation emails so invitees can add sessions to Google Calendar, Outlook, or Apple Calendar in one click.',
              category: 'scheduling',
              status: 'in_development',
              voteCount: 0,
              isFeatured: true,
            },
            {
              authorName: 'MeetUp Community',
              title: 'Reusable Meeting Room Presets & Templates',
              description:
                'Save recurring room configurations including waiting room policy, chat permissions, and pre-prepared polls for weekly stand-ups, classes, or workshops.',
              category: 'meetings',
              status: 'under_review',
              voteCount: 0,
              isFeatured: false,
            },
            {
              authorName: 'MeetUp Community',
              title: 'In-Call Keyboard Shortcuts Reference Overlay',
              description:
                'Provide a quick keyboard shortcut cheat sheet inside active meetings for muting audio, toggling video, raising hand, and opening chat or notes.',
              category: 'collaboration',
              status: 'under_review',
              voteCount: 0,
              isFeatured: false,
            },
          ])
          .returning({ id: featureRequests.id, title: featureRequests.title });

        for (const f of insertedFeatures) {
          seededFeatureIds[f.title] = f.id;
        }
      }

      // 3. Seed accurate Product Roadmap if empty (never mark unfinished items as released)
      const existingRoadmap = await db
        .select({ id: roadmapItems.id })
        .from(roadmapItems)
        .limit(1);

      if (existingRoadmap.length === 0) {
        await db.insert(roadmapItems).values([
          {
            title: 'HD Browser Video Meetings & Adaptive Layouts',
            description:
              'Browser-based video conferencing via WebRTC and LiveKit SFU with gallery and speaker spotlight views, pre-join lobby device checks, virtual backgrounds, and floating Picture-in-Picture.',
            status: 'released',
            category: 'Core Meetings',
            targetTimeline: 'Live Now',
            sortOrder: 10,
          },
          {
            title: 'Real-Time Collaboration & AI Meeting Assistant',
            description:
              'In-call chat, shared notes, live polls, upvoted Q&A, collaborative whiteboard, breakout rooms, and grounded AI meeting summaries with action items and spoken recaps.',
            status: 'released',
            category: 'Collaboration & AI',
            targetTimeline: 'Live Now',
            sortOrder: 20,
          },
          {
            title: 'Feedback Center, Feature Voting, Roadmap & Release Notes',
            description:
              'Dedicated user Feedback Center with status tracking, community feature request voting, transparent public roadmap, and versioned release notes.',
            status: 'released',
            category: 'Community',
            targetTimeline: 'Live Now',
            sortOrder: 30,
          },
          {
            title: 'Calendar Invite (.ics) Attachments',
            description:
              'Include downloadable .ics calendar invitations alongside MeetUp scheduled meeting emails for effortless calendar syncing.',
            status: 'in_progress',
            category: 'Scheduling',
            targetTimeline: 'Next Update',
            linkedFeatureRequestId:
              seededFeatureIds['Calendar Invite (.ics) Attachments for Scheduled Meetings'] || null,
            sortOrder: 40,
          },
          {
            title: 'Summary & Transcript Document Exports',
            description:
              'One-click Markdown and print-ready PDF exports for structured AI meeting summaries, decisions, and action items.',
            status: 'planned',
            category: 'AI Assistant',
            targetTimeline: 'Upcoming',
            linkedFeatureRequestId:
              seededFeatureIds['Export AI Summaries & Transcripts as Markdown or PDF'] || null,
            sortOrder: 50,
          },
          {
            title: 'Reusable Meeting Room Templates',
            description:
              'Exploring saved meeting presets for recurring teams with pre-configured security settings and starter collaboration tools.',
            status: 'exploring',
            category: 'Workspace',
            targetTimeline: 'Exploring',
            linkedFeatureRequestId:
              seededFeatureIds['Reusable Meeting Room Presets & Templates'] || null,
            sortOrder: 60,
          },
        ]);
      }

      // 4. Seed accurate Release Notes timeline if empty
      const existingReleases = await db
        .select({ id: releaseNotes.id })
        .from(releaseNotes)
        .limit(1);

      if (existingReleases.length === 0) {
        await db.insert(releaseNotes).values([
          {
            version: 'v2.4.0',
            title: 'Feedback Center, Community Voting, Roadmap & Mobile Polish',
            releaseDate: '2026-12-04',
            summary:
              'Introducing the MeetUp Feedback Center, community feature voting, transparent Product Roadmap, Release Notes, and mobile layout refinements.',
            newFeatures: [
              'Launched the MeetUp Feedback Center supporting 6 submission categories, optional star ratings, screenshot attachments, device metadata, and anonymous submissions.',
              'Added the Community Feature Requests board with authenticated one-vote-per-user upvoting and status filtering.',
              'Published the live Product Roadmap and versioned Release Notes timeline.',
              'Upgraded the About MeetUp page with a dedicated Meet the Creator profile section.',
            ],
            improvements: [
              'Redesigned the Notification Center with responsive viewport positioning, mobile bottom-sheet behavior, and keyboard accessibility.',
              'Unified MeetUp branding consistently across public pages, workspace navigation, and outgoing emails.',
            ],
            bugFixes: [
              'Fixed narrow-viewport header overflow on mobile screens where the menu button clipped near the right edge.',
              'Improved scroll containment and touch target sizing across mobile drawers and overlays.',
            ],
            announcements: [
              'Have an idea or spotted an issue? Visit the Feedback Center or upvote suggestions on the Feature Requests page anytime.',
            ],
            isPublished: true,
          },
          {
            version: 'v2.3.0',
            title: 'Reliable Email Notifications & Delivery Diagnostics',
            releaseDate: '2026-11-30',
            summary:
              'Centralized Resend email infrastructure for meeting invitations, scheduling confirmations, reminders, reschedules, and cancellations.',
            newFeatures: [
              'Added branded MeetUp email templates for meeting invitations, confirmations, reminders, schedule updates, and cancellations.',
              'Implemented automated scheduled meeting reminder dispatching with per-user notification preference checks.',
              'Added an Administrator Email Diagnostics & Delivery Logs console with webhook delivery tracking.',
            ],
            improvements: [
              'Standardized outgoing MeetUp sender display name and responsive HTML + plain-text email layouts.',
            ],
            bugFixes: [
              'Added idempotency guards to prevent duplicate invitation emails on accidental repeated submissions.',
            ],
            announcements: [],
            isPublished: true,
          },
          {
            version: 'v2.2.0',
            title: 'AI Meeting Assistant, Camera Effects & Live Collaboration Suite',
            releaseDate: '2026-11-20',
            summary:
              'Expanded MeetUp online meetings with real-time browser camera effects, interactive collaboration tools, and structured AI meeting summaries.',
            newFeatures: [
              'Added browser-side portrait background blur, ten built-in virtual backgrounds, and custom background image uploads.',
              'Launched structured AI meeting summaries, key decisions, action items, and optional spoken audio recaps.',
              'Introduced live polls, upvoted Q&A, categorized shared notes, collaborative whiteboard, and breakout rooms.',
            ],
            improvements: [
              'Added pre-join lobby device selection and floating Picture-in-Picture call view for multitasking.',
            ],
            bugFixes: [
              'Strengthened waiting room admission flows, room locking, and host media permission controls.',
            ],
            announcements: [],
            isPublished: true,
          },
        ]);
      }
    } catch (err) {
      console.warn('[ProductHub] Default seed check warning:', err);
      defaultsSeedPromise = null;
    }
  })();

  return defaultsSeedPromise;
}

export interface ProductHubRouteDeps {
  getActiveSessionsSummary?: () => {
    activeParticipantCount: number;
    activeRoomCount: number;
  };
}

export function registerProductHubRoutes(app: Express, deps: ProductHubRouteDeps = {}): void {
  // -------------------------------------------------------------------------
  // 0. FOUNDER & ADMINISTRATOR CONTROL CENTER OVERVIEW (STRICTLY requireAdmin)
  // -------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, async (req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();

      const [
        [usersRow],
        [meetingsRow],
        [activeMeetingsRow],
        [scheduledRow],
        [feedbackTotalRow],
        [feedbackNewRow],
        [pendingBugsRow],
        [featureReqRow],
        [featureVotesRow],
        [roadmapRow],
        [releaseNotesRow],
        [emailsTotalRow],
        [emailsDeliveredRow],
        [emailsFailedRow],
        recentFeedback,
      ] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(profiles),
        db.select({ count: sql<number>`count(*)::int` }).from(meetings),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(meetings)
          .where(eq(meetings.status, 'active')),
        db.select({ count: sql<number>`count(*)::int` }).from(scheduledMeetings),
        db.select({ count: sql<number>`count(*)::int` }).from(feedbackSubmissions),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(feedbackSubmissions)
          .where(eq(feedbackSubmissions.status, 'submitted')),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(feedbackSubmissions)
          .where(
            and(
              eq(feedbackSubmissions.category, 'bug_report'),
              sql`${feedbackSubmissions.status} NOT IN ('resolved', 'closed')`
            )
          ),
        db.select({ count: sql<number>`count(*)::int` }).from(featureRequests),
        db.select({ count: sql<number>`count(*)::int` }).from(featureRequestVotes),
        db.select({ count: sql<number>`count(*)::int` }).from(roadmapItems),
        db.select({ count: sql<number>`count(*)::int` }).from(releaseNotes),
        db.select({ count: sql<number>`count(*)::int` }).from(emailLogs),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(emailLogs)
          .where(sql`${emailLogs.status} IN ('delivered', 'sent', 'accepted')`),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(emailLogs)
          .where(sql`${emailLogs.status} IN ('failed', 'bounced', 'complained', 'suppressed')`),
        db
          .select({
            id: feedbackSubmissions.id,
            referenceId: feedbackSubmissions.referenceId,
            title: feedbackSubmissions.title,
            category: feedbackSubmissions.category,
            status: feedbackSubmissions.status,
            isImportant: feedbackSubmissions.isImportant,
            createdAt: feedbackSubmissions.createdAt,
          })
          .from(feedbackSubmissions)
          .orderBy(desc(feedbackSubmissions.createdAt))
          .limit(5),
      ]);

      const liveSessions = deps.getActiveSessionsSummary
        ? deps.getActiveSessionsSummary()
        : { activeParticipantCount: 0, activeRoomCount: 0 };
      const integrations = getIntegrationsStatus();
      const resendSummary = getResendConfigSummary();

      res.json({
        generatedAt: new Date().toISOString(),
        viewer: {
          isFounder: isVerifiedFounder(req.user),
          isAdmin: isVerifiedAdmin(req.user),
        },
        metrics: {
          totalUsers: Number(usersRow?.count || 0),
          activeParticipantsNow: liveSessions.activeParticipantCount,
          activeRoomsNow: liveSessions.activeRoomCount,
          totalMeetings: Number(meetingsRow?.count || 0),
          activeMeetingsInDb: Number(activeMeetingsRow?.count || 0),
          scheduledMeetings: Number(scheduledRow?.count || 0),
          totalFeedback: Number(feedbackTotalRow?.count || 0),
          newFeedback: Number(feedbackNewRow?.count || 0),
          pendingBugReports: Number(pendingBugsRow?.count || 0),
          totalFeatureRequests: Number(featureReqRow?.count || 0),
          totalFeatureVotes: Number(featureVotesRow?.count || 0),
          roadmapItems: Number(roadmapRow?.count || 0),
          releaseNotes: Number(releaseNotesRow?.count || 0),
          emailsTotal: Number(emailsTotalRow?.count || 0),
          emailsDeliveredOrAccepted: Number(emailsDeliveredRow?.count || 0),
          emailsFailed: Number(emailsFailedRow?.count || 0),
        },
        health: {
          database: 'connected',
          livekitConfigured: Boolean(integrations.livekit?.configured),
          geminiConfigured: Boolean(integrations.gemini?.configured),
          resendConfigured: resendSummary.configured,
          resendMode: resendSummary.mode,
          webhookSecretConfigured: resendSummary.webhookSecretConfigured,
        },
        recentFeedback: recentFeedback.map((item) => ({
          id: item.id,
          referenceId: item.referenceId,
          title: item.title,
          category: item.category,
          status: item.status,
          isImportant: item.isImportant,
          createdAt: item.createdAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Failed to build admin overview:', error);
      res.status(500).json({ error: 'Failed to load Founder Control Center overview.' });
    }
  });

  // -------------------------------------------------------------------------
  // 1. FEEDBACK SCREENSHOT UPLOAD & AUTHORIZED RETRIEVAL
  // -------------------------------------------------------------------------
  app.post(
    '/api/feedback/screenshot',
    optionalAuth,
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
      limit: MAX_IMAGE_BYTES,
    }),
    async (req: AuthRequest, res) => {
      try {
        const rateKey = req.user?.uid ? `fb-shot:${req.user.uid}` : `fb-shot-ip:${getClientIp(req)}`;
        if (!checkRateLimit(rateKey, 10, 10 * 60_000)) {
          res.status(429).json({ error: 'Too many image uploads. Please wait a few minutes.' });
          return;
        }

        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || buf.length === 0) {
          res.status(400).json({ error: 'Please select a valid PNG, JPG, or WebP screenshot.' });
          return;
        }
        if (buf.length > MAX_IMAGE_BYTES) {
          res.status(413).json({ error: 'Screenshot must be 3 MB or smaller.' });
          return;
        }

        const detected = detectImageMagicBytes(buf);
        if (!detected) {
          res.status(400).json({
            error: 'Unsupported or invalid image format. Only PNG, JPG, and WebP images are allowed.',
          });
          return;
        }

        await fs.promises.mkdir(FEEDBACK_UPLOAD_DIR, { recursive: true });
        const filename = `fb-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${detected.ext}`;
        const resolved = path.resolve(FEEDBACK_UPLOAD_DIR, filename);
        if (!resolved.startsWith(FEEDBACK_UPLOAD_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }

        await saveStoredMedia({
          filename,
          category: 'feedback',
          mimeType: detected.mime,
          buffer: buf,
          uploadedBy: req.user?.email || req.user?.uid || null,
        });
        await fs.promises.writeFile(resolved, buf).catch(() => {});
        res.status(201).json({
          screenshotUrl: `/api/uploads/feedback/${filename}`,
          mimeType: detected.mime,
          sizeBytes: buf.length,
        });
      } catch (error: unknown) {
        console.error('[ProductHub] Feedback screenshot upload failed:', error);
        res.status(500).json({ error: 'Failed to upload screenshot. Please try again.' });
      }
    }
  );

  // Serve feedback screenshot ONLY to authenticated Admin or owning submitter
  app.get('/api/uploads/feedback/:filename', requireAuth, async (req: AuthRequest, res) => {
    try {
      const filename = String(req.params.filename || '');
      if (!SAFE_UPLOAD_FILENAME.test(filename)) {
        res.status(400).json({ error: 'Invalid filename.' });
        return;
      }
      const screenshotPath = `/api/uploads/feedback/${filename}`;
      const isAdmin = isVerifiedAdmin(req.user);

      if (!isAdmin) {
        const [owned] = await db
          .select({ id: feedbackSubmissions.id })
          .from(feedbackSubmissions)
          .where(
            and(
              eq(feedbackSubmissions.screenshotUrl, screenshotPath),
              eq(feedbackSubmissions.userId, req.user!.uid)
            )
          )
          .limit(1);

        if (!owned) {
          res.status(403).json({ error: 'Forbidden: You do not have access to this attachment.' });
          return;
        }
      }

      const resolved = path.resolve(FEEDBACK_UPLOAD_DIR, filename);
      if (!resolved.startsWith(FEEDBACK_UPLOAD_DIR + path.sep)) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }

      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (fs.existsSync(resolved)) {
        res.sendFile(resolved);
        return;
      }

      const stored = await getStoredMedia(filename, 'feedback');
      if (!stored) {
        res.status(404).json({ error: 'Screenshot not found.' });
        return;
      }

      fs.promises
        .mkdir(FEEDBACK_UPLOAD_DIR, { recursive: true })
        .then(() => fs.promises.writeFile(resolved, stored.buffer))
        .catch(() => {});

      res.setHeader('Content-Type', stored.mimeType);
      res.send(stored.buffer);
    } catch {
      res.status(500).json({ error: 'Failed to load screenshot.' });
    }
  });

  // -------------------------------------------------------------------------
  // 2. FEEDBACK CENTER (PUBLIC / USER SUBMISSION + MY SUBMISSIONS)
  // -------------------------------------------------------------------------
  app.post('/api/feedback', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const clientIp = getClientIp(req);
      const rateKey = req.user?.uid ? `fb-submit:${req.user.uid}` : `fb-submit-ip:${clientIp}`;
      if (!checkRateLimit(rateKey, 8, 10 * 60_000)) {
        res.status(429).json({
          error: 'You have submitted feedback several times recently. Please wait a few minutes.',
        });
        return;
      }

      const body = (req.body || {}) as {
        category?: string;
        title?: string;
        description?: string;
        rating?: number | null;
        screenshotUrl?: string | null;
        deviceInfo?: string | null;
        isAnonymous?: boolean;
      };

      const category = FEEDBACK_CATEGORIES.includes(body.category as FeedbackCategory)
        ? (body.category as FeedbackCategory)
        : null;
      if (!category) {
        res.status(400).json({ error: 'Please choose a valid feedback category.' });
        return;
      }

      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      if (title.length < 3 || title.length > 140) {
        res.status(400).json({ error: 'Feedback title must be between 3 and 140 characters.' });
        return;
      }
      if (description.length < 10 || description.length > 4000) {
        res.status(400).json({ error: 'Detailed description must be between 10 and 4000 characters.' });
        return;
      }

      let rating: number | null = null;
      if (body.rating !== undefined && body.rating !== null) {
        const parsedRating = Number(body.rating);
        if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
          res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
          return;
        }
        rating = parsedRating;
      }

      const screenshotUrl = body.screenshotUrl
        ? isValidFeedbackScreenshotUrl(body.screenshotUrl)
        : null;
      if (body.screenshotUrl && !screenshotUrl) {
        res.status(400).json({ error: 'Invalid screenshot attachment reference.' });
        return;
      }

      const deviceInfo =
        typeof body.deviceInfo === 'string' && body.deviceInfo.trim()
          ? body.deviceInfo.trim().slice(0, 320)
          : null;

      const isAnonymous = Boolean(body.isAnonymous) || !req.user;

      // Duplicate submission guard (within 5 minutes)
      const dedupeSeed = `${req.user?.uid || clientIp}|${category}|${title.toLowerCase()}|${description.toLowerCase()}`;
      const duplicateHash = crypto.createHash('sha256').update(dedupeSeed).digest('hex');
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);

      const [existingDup] = await db
        .select({ referenceId: feedbackSubmissions.referenceId })
        .from(feedbackSubmissions)
        .where(
          and(
            eq(feedbackSubmissions.duplicateHash, duplicateHash),
            gte(feedbackSubmissions.createdAt, fiveMinutesAgo)
          )
        )
        .limit(1);

      if (existingDup) {
        res.status(409).json({
          error: `This feedback was already submitted moments ago (Reference: ${existingDup.referenceId}).`,
          referenceId: existingDup.referenceId,
        });
        return;
      }

      let userId: string | null = null;
      let userEmail: string | null = null;
      let userName: string | null = 'Anonymous';

      if (req.user && !isAnonymous) {
        userId = req.user.uid;
        userEmail = req.user.email || null;
        const emailForProfile = req.user.email || `${req.user.uid}@meetup.local`;
        await getOrCreateProfile(req.user.uid, emailForProfile, req.user.name, req.user.picture || null);
        const profileData = await getProfileWithSettings(req.user.uid);
        userName =
          profileData.profile?.displayName ||
          profileData.profile?.fullName ||
          req.user.name ||
          'MeetUp User';
      }

      const referenceId = `FB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const [created] = await db
        .insert(feedbackSubmissions)
        .values({
          referenceId,
          userId,
          userEmail,
          userName,
          isAnonymous,
          category,
          title,
          description,
          rating,
          screenshotUrl,
          deviceInfo,
          status: 'submitted',
          duplicateHash,
        })
        .returning();

      // Send optional confirmation email for non-anonymous signed-in users via centralized Resend service
      let emailConfirmationSent = false;
      if (!isAnonymous && userEmail) {
        const feedbackUrl = `${getAppBaseUrl(req)}/feedback`;
        const emailRes = await sendFeedbackConfirmationEmail({
          to: userEmail,
          userName: userName || 'MeetUp User',
          referenceId,
          categoryLabel: FEEDBACK_CATEGORY_LABELS[category],
          title,
          triggeredByUserId: userId,
          feedbackUrl,
        }).catch(() => null);
        emailConfirmationSent = Boolean(emailRes?.accepted);
      }

      res.status(201).json({
        ok: true,
        feedback: {
          id: created.id,
          referenceId: created.referenceId,
          category: created.category,
          title: created.title,
          description: created.description,
          rating: created.rating,
          screenshotUrl: created.screenshotUrl,
          deviceInfo: created.deviceInfo,
          isAnonymous: created.isAnonymous,
          status: created.status,
          adminResponse: created.adminResponse,
          respondedAt: created.respondedAt ? created.respondedAt.toISOString() : null,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
        emailConfirmationSent,
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Feedback submission error:', error);
      res.status(500).json({ error: 'Unable to submit feedback right now. Please try again.' });
    }
  });

  // Authenticated user's own feedback history (strictly excludes internalNotes and other users' data)
  app.get('/api/feedback/mine', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const rows = await db
        .select({
          id: feedbackSubmissions.id,
          referenceId: feedbackSubmissions.referenceId,
          category: feedbackSubmissions.category,
          title: feedbackSubmissions.title,
          description: feedbackSubmissions.description,
          rating: feedbackSubmissions.rating,
          screenshotUrl: feedbackSubmissions.screenshotUrl,
          deviceInfo: feedbackSubmissions.deviceInfo,
          isAnonymous: feedbackSubmissions.isAnonymous,
          status: feedbackSubmissions.status,
          adminResponse: feedbackSubmissions.adminResponse,
          respondedAt: feedbackSubmissions.respondedAt,
          createdAt: feedbackSubmissions.createdAt,
          updatedAt: feedbackSubmissions.updatedAt,
        })
        .from(feedbackSubmissions)
        .where(eq(feedbackSubmissions.userId, uid))
        .orderBy(desc(feedbackSubmissions.createdAt))
        .limit(50);

      res.json({
        submissions: rows.map((row) => ({
          ...row,
          respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Failed to load user feedback history:', error);
      res.status(500).json({ error: 'Failed to load your feedback submissions.' });
    }
  });

  // -------------------------------------------------------------------------
  // 3. ADMINISTRATOR FEEDBACK MANAGEMENT DASHBOARD (STRICTLY requireAdmin)
  // -------------------------------------------------------------------------
  app.get('/api/admin/feedback', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const categoryFilter =
        typeof req.query.category === 'string' ? req.query.category.trim() : 'all';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest';

      const allRows = await db
        .select()
        .from(feedbackSubmissions)
        .orderBy(desc(feedbackSubmissions.createdAt))
        .limit(500);

      // Compute accurate metrics over all feedback records
      const categoryCounts: Record<string, number> = {
        general: 0,
        bug_report: 0,
        feature_request: 0,
        ui_ux: 0,
        performance: 0,
        other: 0,
      };
      let newCount = 0;
      let openBugCount = 0;
      let featureRequestCount = 0;
      let ratingSum = 0;
      let ratingCount = 0;

      for (const row of allRows) {
        if (row.category in categoryCounts) {
          categoryCounts[row.category] += 1;
        }
        if (row.status === 'submitted') newCount += 1;
        if (row.category === 'bug_report' && row.status !== 'resolved' && row.status !== 'closed') {
          openBugCount += 1;
        }
        if (row.category === 'feature_request') {
          featureRequestCount += 1;
        }
        if (typeof row.rating === 'number' && row.rating >= 1 && row.rating <= 5) {
          ratingSum += row.rating;
          ratingCount += 1;
        }
      }

      let filtered = allRows;
      if (categoryFilter !== 'all') {
        filtered = filtered.filter((r) => r.category === categoryFilter);
      }
      if (statusFilter !== 'all') {
        filtered = filtered.filter((r) => r.status === statusFilter);
      }
      if (search) {
        filtered = filtered.filter(
          (r) =>
            r.title.toLowerCase().includes(search) ||
            r.description.toLowerCase().includes(search) ||
            r.referenceId.toLowerCase().includes(search) ||
            (r.userName || '').toLowerCase().includes(search)
        );
      }

      if (sort === 'oldest') {
        filtered = [...filtered].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      } else if (sort === 'rating_high') {
        filtered = [...filtered].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      } else if (sort === 'rating_low') {
        filtered = [...filtered].sort((a, b) => (a.rating ?? 99) - (b.rating ?? 99));
      } else if (sort === 'status') {
        filtered = [...filtered].sort((a, b) => a.status.localeCompare(b.status));
      } else if (sort === 'important') {
        filtered = [...filtered].sort(
          (a, b) => Number(b.isImportant) - Number(a.isImportant) || b.createdAt.getTime() - a.createdAt.getTime()
        );
      }

      res.json({
        metrics: {
          total: allRows.length,
          newSubmissions: newCount,
          openBugs: openBugCount,
          featureRequests: featureRequestCount,
          averageRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : null,
          ratedCount: ratingCount,
          categoryBreakdown: categoryCounts,
        },
        submissions: filtered.map((row) => ({
          id: row.id,
          referenceId: row.referenceId,
          userId: row.isAnonymous ? null : row.userId,
          userName: row.isAnonymous ? 'Anonymous' : row.userName || 'MeetUp User',
          userEmail: row.isAnonymous ? null : row.userEmail,
          isAnonymous: row.isAnonymous,
          category: row.category,
          title: row.title,
          description: row.description,
          rating: row.rating,
          screenshotUrl: row.screenshotUrl,
          deviceInfo: row.deviceInfo,
          status: row.status,
          isImportant: row.isImportant,
          internalNotes: row.internalNotes,
          adminResponse: row.adminResponse,
          respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
          respondedBy: row.respondedBy,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Admin feedback list failed:', error);
      res.status(500).json({ error: 'Failed to load feedback submissions.' });
    }
  });

  app.patch('/api/admin/feedback/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid feedback ID.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(feedbackSubmissions)
        .where(eq(feedbackSubmissions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Feedback submission not found.' });
        return;
      }

      const body = (req.body || {}) as {
        status?: string;
        isImportant?: boolean;
        internalNotes?: string;
        adminResponse?: string | null;
        notifyUser?: boolean;
      };

      const patch: Partial<typeof feedbackSubmissions.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (body.status !== undefined) {
        if (!FEEDBACK_STATUSES.includes(body.status as FeedbackStatus)) {
          res.status(400).json({ error: 'Invalid feedback status.' });
          return;
        }
        patch.status = body.status;
      }

      if (body.isImportant !== undefined) {
        patch.isImportant = Boolean(body.isImportant);
      }

      if (body.internalNotes !== undefined) {
        patch.internalNotes =
          typeof body.internalNotes === 'string' ? body.internalNotes.trim().slice(0, 3000) : '';
      }

      if (body.adminResponse !== undefined) {
        const cleanReply =
          typeof body.adminResponse === 'string' ? body.adminResponse.trim().slice(0, 3000) : '';
        patch.adminResponse = cleanReply || null;
        if (cleanReply) {
          patch.respondedAt = new Date();
          patch.respondedBy = req.user!.email || req.user!.uid;
        }
      }

      const [updated] = await db
        .update(feedbackSubmissions)
        .set(patch)
        .where(eq(feedbackSubmissions.id, id))
        .returning();

      let emailNotificationSent = false;
      const statusChanged = patch.status && patch.status !== existing.status;
      const replyUpdated =
        body.adminResponse !== undefined &&
        (patch.adminResponse || '') !== (existing.adminResponse || '');

      if (updated.userId && !updated.isAnonymous && (statusChanged || replyUpdated)) {
        const statusLabel =
          FEEDBACK_STATUS_LABELS[updated.status as FeedbackStatus] || updated.status;
        // Create an in-app notification for the user
        await db
          .insert(notifications)
          .values({
            userId: updated.userId,
            title: `Feedback update (${updated.referenceId})`,
            message: updated.adminResponse
              ? `Status: ${statusLabel}. Response: "${updated.adminResponse.slice(0, 120)}"`
              : `Your feedback "${updated.title}" is now marked as ${statusLabel}.`,
            notificationType: 'system',
          })
          .catch(() => {});

        if (body.notifyUser && updated.userEmail) {
          const emailRes = await sendFeedbackStatusUpdateEmail({
            to: updated.userEmail,
            userName: updated.userName || 'MeetUp User',
            referenceId: updated.referenceId,
            title: updated.title,
            statusLabel,
            adminResponse: updated.adminResponse,
            triggeredByUserId: req.user!.uid,
            feedbackUrl: `${getAppBaseUrl(req)}/feedback`,
          }).catch(() => null);
          emailNotificationSent = Boolean(emailRes?.accepted);
        }
      }

      res.json({
        ok: true,
        emailNotificationSent,
        submission: {
          id: updated.id,
          referenceId: updated.referenceId,
          userId: updated.isAnonymous ? null : updated.userId,
          userName: updated.isAnonymous ? 'Anonymous' : updated.userName || 'MeetUp User',
          userEmail: updated.isAnonymous ? null : updated.userEmail,
          isAnonymous: updated.isAnonymous,
          category: updated.category,
          title: updated.title,
          description: updated.description,
          rating: updated.rating,
          screenshotUrl: updated.screenshotUrl,
          deviceInfo: updated.deviceInfo,
          status: updated.status,
          isImportant: updated.isImportant,
          internalNotes: updated.internalNotes,
          adminResponse: updated.adminResponse,
          respondedAt: updated.respondedAt ? updated.respondedAt.toISOString() : null,
          respondedBy: updated.respondedBy,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Admin feedback update error:', error);
      res.status(500).json({ error: 'Failed to update feedback submission.' });
    }
  });

  app.delete('/api/admin/feedback/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid feedback ID.' });
        return;
      }
      const [deleted] = await db
        .delete(feedbackSubmissions)
        .where(eq(feedbackSubmissions.id, id))
        .returning({ id: feedbackSubmissions.id, screenshotUrl: feedbackSubmissions.screenshotUrl });

      if (!deleted) {
        res.status(404).json({ error: 'Feedback submission not found.' });
        return;
      }

      // Clean up associated screenshot file and DB record if present
      if (deleted.screenshotUrl?.startsWith('/api/uploads/feedback/')) {
        const filename = deleted.screenshotUrl.slice('/api/uploads/feedback/'.length);
        if (SAFE_UPLOAD_FILENAME.test(filename)) {
          const resolved = path.resolve(FEEDBACK_UPLOAD_DIR, filename);
          if (resolved.startsWith(FEEDBACK_UPLOAD_DIR + path.sep)) {
            fs.promises.unlink(resolved).catch(() => {});
          }
          await deleteStoredMedia(filename, 'feedback');
        }
      }

      res.json({ ok: true, id: deleted.id });
    } catch (error: unknown) {
      console.error('[ProductHub] Admin feedback delete error:', error);
      res.status(500).json({ error: 'Failed to delete feedback submission.' });
    }
  });

  // -------------------------------------------------------------------------
  // 4. COMMUNITY FEATURE REQUESTS & VOTING
  // -------------------------------------------------------------------------
  app.get('/api/feature-requests', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const categoryFilter =
        typeof req.query.category === 'string' ? req.query.category.trim() : 'all';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'popular';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

      let rows = await db
        .select()
        .from(featureRequests)
        .orderBy(
          sort === 'recent' ? desc(featureRequests.createdAt) : desc(featureRequests.voteCount),
          desc(featureRequests.createdAt)
        )
        .limit(200);

      if (statusFilter !== 'all') {
        rows = rows.filter((r) => r.status === statusFilter);
      }
      if (categoryFilter !== 'all') {
        rows = rows.filter((r) => r.category === categoryFilter);
      }
      if (search) {
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(search) || r.description.toLowerCase().includes(search)
        );
      }

      const votedIds = new Set<string>();
      if (req.user?.uid) {
        const userVotes = await db
          .select({ featureRequestId: featureRequestVotes.featureRequestId })
          .from(featureRequestVotes)
          .where(eq(featureRequestVotes.userId, req.user.uid));
        for (const v of userVotes) votedIds.add(v.featureRequestId);
      }

      res.json({
        requests: rows.map((row) => ({
          id: row.id,
          authorName: row.authorName,
          title: row.title,
          description: row.description,
          category: row.category,
          status: row.status,
          voteCount: row.voteCount,
          isFeatured: row.isFeatured,
          hasVoted: votedIds.has(row.id),
          isOwner: Boolean(req.user?.uid && row.userId === req.user.uid),
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Feature requests load error:', error);
      res.status(500).json({ error: 'Failed to load feature requests.' });
    }
  });

  app.post('/api/feature-requests', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`feature-create:${uid}`, 8, 10 * 60_000)) {
        res.status(429).json({ error: 'Too many feature suggestions submitted recently. Please wait.' });
        return;
      }

      const body = (req.body || {}) as {
        title?: string;
        description?: string;
        category?: string;
      };

      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const category = FEATURE_CATEGORIES.includes(body.category as (typeof FEATURE_CATEGORIES)[number])
        ? body.category!
        : 'meetings';

      if (title.length < 4 || title.length > 120) {
        res.status(400).json({ error: 'Feature title must be between 4 and 120 characters.' });
        return;
      }
      if (description.length < 12 || description.length > 2500) {
        res.status(400).json({ error: 'Description must be between 12 and 2500 characters.' });
        return;
      }

      const email = req.user!.email || `${uid}@meetup.local`;
      await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);
      const profileData = await getProfileWithSettings(uid);
      const authorName =
        profileData.profile?.displayName ||
        profileData.profile?.fullName ||
        req.user!.name ||
        'MeetUp Member';

      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(featureRequests)
          .values({
            userId: uid,
            authorName,
            title,
            description,
            category,
            status: 'under_review',
            voteCount: 1,
          })
          .returning();

        await tx
          .insert(featureRequestVotes)
          .values({
            featureRequestId: inserted.id,
            userId: uid,
          })
          .onConflictDoNothing();

        return inserted;
      });

      res.status(201).json({
        request: {
          id: created.id,
          authorName: created.authorName,
          title: created.title,
          description: created.description,
          category: created.category,
          status: created.status,
          voteCount: created.voteCount,
          isFeatured: created.isFeatured,
          hasVoted: true,
          isOwner: true,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Feature request create error:', error);
      res.status(500).json({ error: 'Failed to submit feature request.' });
    }
  });

  // Toggle upvote atomically — unique index guarantees 1 vote max per user per feature request
  app.post('/api/feature-requests/:id/vote', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`feature-vote:${uid}`, 60, 60_000)) {
        res.status(429).json({ error: 'Voting rate limit reached. Please try again in a moment.' });
        return;
      }

      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid feature request ID.' });
        return;
      }

      const email = req.user!.email || `${uid}@meetup.local`;
      await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);

      const outcome = await db.transaction(async (tx) => {
        const [feature] = await tx
          .select({ id: featureRequests.id })
          .from(featureRequests)
          .where(eq(featureRequests.id, id))
          .limit(1);

        if (!feature) {
          return null;
        }

        const [existingVote] = await tx
          .select({ id: featureRequestVotes.id })
          .from(featureRequestVotes)
          .where(
            and(
              eq(featureRequestVotes.featureRequestId, id),
              eq(featureRequestVotes.userId, uid)
            )
          )
          .limit(1);

        let hasVoted = false;
        if (existingVote) {
          await tx
            .delete(featureRequestVotes)
            .where(eq(featureRequestVotes.id, existingVote.id));
          hasVoted = false;
        } else {
          await tx
            .insert(featureRequestVotes)
            .values({ featureRequestId: id, userId: uid })
            .onConflictDoNothing();
          hasVoted = true;
        }

        const [countRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(featureRequestVotes)
          .where(eq(featureRequestVotes.featureRequestId, id));

        const voteCount = Number(countRow?.count ?? 0);

        await tx
          .update(featureRequests)
          .set({ voteCount, updatedAt: new Date() })
          .where(eq(featureRequests.id, id));

        return { id, voteCount, hasVoted };
      });

      if (!outcome) {
        res.status(404).json({ error: 'Feature request not found.' });
        return;
      }

      res.json(outcome);
    } catch (error: unknown) {
      console.error('[ProductHub] Feature vote error:', error);
      res.status(500).json({ error: 'Failed to update your vote.' });
    }
  });

  app.patch('/api/admin/feature-requests/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid feature request ID.' });
        return;
      }
      const body = (req.body || {}) as {
        status?: string;
        title?: string;
        description?: string;
        category?: string;
        isFeatured?: boolean;
      };

      const patch: Partial<typeof featureRequests.$inferInsert> = { updatedAt: new Date() };
      if (body.status !== undefined) {
        if (!FEATURE_STATUSES.includes(body.status as (typeof FEATURE_STATUSES)[number])) {
          res.status(400).json({ error: 'Invalid feature request status.' });
          return;
        }
        patch.status = body.status;
      }
      if (body.category !== undefined) {
        if (!FEATURE_CATEGORIES.includes(body.category as (typeof FEATURE_CATEGORIES)[number])) {
          res.status(400).json({ error: 'Invalid category.' });
          return;
        }
        patch.category = body.category;
      }
      if (typeof body.title === 'string' && body.title.trim().length >= 4) {
        patch.title = body.title.trim().slice(0, 120);
      }
      if (typeof body.description === 'string' && body.description.trim().length >= 10) {
        patch.description = body.description.trim().slice(0, 2500);
      }
      if (body.isFeatured !== undefined) {
        patch.isFeatured = Boolean(body.isFeatured);
      }

      const [updated] = await db
        .update(featureRequests)
        .set(patch)
        .where(eq(featureRequests.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Feature request not found.' });
        return;
      }

      res.json({
        request: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Admin feature update error:', error);
      res.status(500).json({ error: 'Failed to update feature request.' });
    }
  });

  app.delete('/api/admin/feature-requests/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid feature request ID.' });
        return;
      }
      const [deleted] = await db
        .delete(featureRequests)
        .where(eq(featureRequests.id, id))
        .returning({ id: featureRequests.id });
      if (!deleted) {
        res.status(404).json({ error: 'Feature request not found.' });
        return;
      }
      res.json({ ok: true, id: deleted.id });
    } catch {
      res.status(500).json({ error: 'Failed to delete feature request.' });
    }
  });

  // -------------------------------------------------------------------------
  // 5. PUBLIC PRODUCT ROADMAP + ADMIN CRUD
  // -------------------------------------------------------------------------
  app.get('/api/roadmap', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();
      const rows = await db
        .select({
          item: roadmapItems,
          linkedVotes: featureRequests.voteCount,
          linkedTitle: featureRequests.title,
        })
        .from(roadmapItems)
        .leftJoin(featureRequests, eq(roadmapItems.linkedFeatureRequestId, featureRequests.id))
        .orderBy(roadmapItems.sortOrder, desc(roadmapItems.updatedAt))
        .limit(100);

      const votedIds = new Set<string>();
      if (req.user?.uid) {
        const userVotes = await db
          .select({ featureRequestId: featureRequestVotes.featureRequestId })
          .from(featureRequestVotes)
          .where(eq(featureRequestVotes.userId, req.user.uid));
        for (const v of userVotes) votedIds.add(v.featureRequestId);
      }

      res.json({
        items: rows.map(({ item, linkedVotes, linkedTitle }) => ({
          id: item.id,
          title: item.title,
          description: item.description,
          status: item.status,
          category: item.category,
          targetTimeline: item.targetTimeline,
          linkedFeatureRequestId: item.linkedFeatureRequestId,
          linkedFeatureTitle: linkedTitle || null,
          voteCount: linkedVotes ?? null,
          hasVoted: item.linkedFeatureRequestId ? votedIds.has(item.linkedFeatureRequestId) : false,
          sortOrder: item.sortOrder,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Roadmap load error:', error);
      res.status(500).json({ error: 'Failed to load product roadmap.' });
    }
  });

  app.post('/api/admin/roadmap', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as {
        title?: string;
        description?: string;
        status?: string;
        category?: string;
        targetTimeline?: string | null;
        linkedFeatureRequestId?: string | null;
        sortOrder?: number;
      };

      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const status = ROADMAP_STATUSES.includes(body.status as (typeof ROADMAP_STATUSES)[number])
        ? body.status!
        : 'exploring';

      if (title.length < 3 || title.length > 140) {
        res.status(400).json({ error: 'Roadmap title must be between 3 and 140 characters.' });
        return;
      }
      if (description.length < 10 || description.length > 2000) {
        res.status(400).json({ error: 'Roadmap description must be between 10 and 2000 characters.' });
        return;
      }

      const linkedFeatureRequestId =
        typeof body.linkedFeatureRequestId === 'string' && UUID_REGEX.test(body.linkedFeatureRequestId)
          ? body.linkedFeatureRequestId
          : null;

      const [created] = await db
        .insert(roadmapItems)
        .values({
          title,
          description,
          status,
          category:
            typeof body.category === 'string' && body.category.trim()
              ? body.category.trim().slice(0, 60)
              : 'Platform',
          targetTimeline:
            typeof body.targetTimeline === 'string' && body.targetTimeline.trim()
              ? body.targetTimeline.trim().slice(0, 40)
              : null,
          linkedFeatureRequestId,
          sortOrder: Number.isFinite(body.sortOrder) ? Number(body.sortOrder) : 50,
          createdBy: req.user!.email || req.user!.uid,
        })
        .returning();

      res.status(201).json({
        item: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Roadmap create error:', error);
      res.status(500).json({ error: 'Failed to create roadmap item.' });
    }
  });

  app.patch('/api/admin/roadmap/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid roadmap item ID.' });
        return;
      }

      const body = (req.body || {}) as {
        title?: string;
        description?: string;
        status?: string;
        category?: string;
        targetTimeline?: string | null;
        linkedFeatureRequestId?: string | null;
        sortOrder?: number;
      };

      const patch: Partial<typeof roadmapItems.$inferInsert> = { updatedAt: new Date() };
      if (typeof body.title === 'string' && body.title.trim().length >= 3) {
        patch.title = body.title.trim().slice(0, 140);
      }
      if (typeof body.description === 'string' && body.description.trim().length >= 10) {
        patch.description = body.description.trim().slice(0, 2000);
      }
      if (body.status !== undefined) {
        if (!ROADMAP_STATUSES.includes(body.status as (typeof ROADMAP_STATUSES)[number])) {
          res.status(400).json({ error: 'Invalid roadmap status.' });
          return;
        }
        patch.status = body.status;
      }
      if (typeof body.category === 'string' && body.category.trim()) {
        patch.category = body.category.trim().slice(0, 60);
      }
      if (body.targetTimeline !== undefined) {
        patch.targetTimeline =
          typeof body.targetTimeline === 'string' && body.targetTimeline.trim()
            ? body.targetTimeline.trim().slice(0, 40)
            : null;
      }
      if (body.linkedFeatureRequestId !== undefined) {
        patch.linkedFeatureRequestId =
          typeof body.linkedFeatureRequestId === 'string' &&
          UUID_REGEX.test(body.linkedFeatureRequestId)
            ? body.linkedFeatureRequestId
            : null;
      }
      if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
        patch.sortOrder = Math.round(body.sortOrder);
      }

      const [updated] = await db
        .update(roadmapItems)
        .set(patch)
        .where(eq(roadmapItems.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Roadmap item not found.' });
        return;
      }

      res.json({
        item: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Roadmap update error:', error);
      res.status(500).json({ error: 'Failed to update roadmap item.' });
    }
  });

  app.delete('/api/admin/roadmap/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid roadmap item ID.' });
        return;
      }
      const [deleted] = await db
        .delete(roadmapItems)
        .where(eq(roadmapItems.id, id))
        .returning({ id: roadmapItems.id });
      if (!deleted) {
        res.status(404).json({ error: 'Roadmap item not found.' });
        return;
      }
      res.json({ ok: true, id: deleted.id });
    } catch {
      res.status(500).json({ error: 'Failed to delete roadmap item.' });
    }
  });

  // -------------------------------------------------------------------------
  // 6. RELEASE NOTES & ANNOUNCEMENTS + ADMIN CRUD
  // -------------------------------------------------------------------------
  app.get('/api/release-notes', async (_req, res) => {
    try {
      await ensureProductHubDefaults();
      const rows = await db
        .select()
        .from(releaseNotes)
        .where(eq(releaseNotes.isPublished, true))
        .orderBy(desc(releaseNotes.releaseDate), desc(releaseNotes.createdAt))
        .limit(100);

      res.json({
        releases: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Release notes load error:', error);
      res.status(500).json({ error: 'Failed to load release notes.' });
    }
  });

  app.get('/api/admin/release-notes', requireAdmin, async (_req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();
      const rows = await db
        .select()
        .from(releaseNotes)
        .orderBy(desc(releaseNotes.releaseDate), desc(releaseNotes.createdAt))
        .limit(100);

      res.json({
        releases: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load release notes.' });
    }
  });

  app.post('/api/admin/release-notes', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as {
        version?: string;
        title?: string;
        releaseDate?: string;
        summary?: string;
        newFeatures?: string[];
        improvements?: string[];
        bugFixes?: string[];
        announcements?: string[];
        isPublished?: boolean;
        showWhatsNew?: boolean;
      };

      const version = typeof body.version === 'string' ? body.version.trim().slice(0, 32) : '';
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
      const releaseDate =
        typeof body.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.releaseDate.trim())
          ? body.releaseDate.trim()
          : new Date().toISOString().slice(0, 10);

      if (!version || title.length < 3) {
        res.status(400).json({ error: 'Please provide a version number and release title.' });
        return;
      }

      const [created] = await db
        .insert(releaseNotes)
        .values({
          version,
          title,
          releaseDate,
          summary: typeof body.summary === 'string' ? body.summary.trim().slice(0, 1000) : '',
          newFeatures: sanitizeStringArray(body.newFeatures),
          improvements: sanitizeStringArray(body.improvements),
          bugFixes: sanitizeStringArray(body.bugFixes),
          announcements: sanitizeStringArray(body.announcements),
          isPublished: body.isPublished !== false,
          createdBy: req.user!.email || req.user!.uid,
        })
        .returning();

      if (body.showWhatsNew === true && created.isPublished) {
        await ensureProductHubDefaults();
        await db
          .update(creatorProfileConfig)
          .set({
            whatsNewEnabled: true,
            updatedBy: req.user!.email || req.user!.uid,
            updatedAt: new Date(),
          })
          .where(eq(creatorProfileConfig.id, 'primary'))
          .catch(() => {});
      }

      res.status(201).json({
        release: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.toLowerCase().includes('unique')) {
        res.status(409).json({ error: 'A release note with that version number already exists.' });
        return;
      }
      console.error('[ProductHub] Release note create error:', error);
      res.status(500).json({ error: 'Failed to publish release note.' });
    }
  });

  app.patch('/api/admin/release-notes/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid release note ID.' });
        return;
      }

      const body = (req.body || {}) as {
        version?: string;
        title?: string;
        releaseDate?: string;
        summary?: string;
        newFeatures?: string[];
        improvements?: string[];
        bugFixes?: string[];
        announcements?: string[];
        isPublished?: boolean;
      };

      const patch: Partial<typeof releaseNotes.$inferInsert> = { updatedAt: new Date() };
      if (typeof body.version === 'string' && body.version.trim()) {
        patch.version = body.version.trim().slice(0, 32);
      }
      if (typeof body.title === 'string' && body.title.trim().length >= 3) {
        patch.title = body.title.trim().slice(0, 140);
      }
      if (typeof body.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.releaseDate.trim())) {
        patch.releaseDate = body.releaseDate.trim();
      }
      if (typeof body.summary === 'string') {
        patch.summary = body.summary.trim().slice(0, 1000);
      }
      if (body.newFeatures !== undefined) {
        patch.newFeatures = sanitizeStringArray(body.newFeatures);
      }
      if (body.improvements !== undefined) {
        patch.improvements = sanitizeStringArray(body.improvements);
      }
      if (body.bugFixes !== undefined) {
        patch.bugFixes = sanitizeStringArray(body.bugFixes);
      }
      if (body.announcements !== undefined) {
        patch.announcements = sanitizeStringArray(body.announcements);
      }
      if (body.isPublished !== undefined) {
        patch.isPublished = Boolean(body.isPublished);
      }

      const [updated] = await db
        .update(releaseNotes)
        .set(patch)
        .where(eq(releaseNotes.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Release note not found.' });
        return;
      }

      res.json({
        release: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Release note update error:', error);
      res.status(500).json({ error: 'Failed to update release note.' });
    }
  });

  app.delete('/api/admin/release-notes/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid release note ID.' });
        return;
      }
      const [deleted] = await db
        .delete(releaseNotes)
        .where(eq(releaseNotes.id, id))
        .returning({ id: releaseNotes.id });
      if (!deleted) {
        res.status(404).json({ error: 'Release note not found.' });
        return;
      }
      res.json({ ok: true, id: deleted.id });
    } catch {
      res.status(500).json({ error: 'Failed to delete release note.' });
    }
  });

  // -------------------------------------------------------------------------
  // 6B. SITE VISIBILITY CONFIG (What's New admin toggle)
  // -------------------------------------------------------------------------
  app.get('/api/site-config', async (_req, res) => {
    try {
      await ensureProductHubDefaults();
      const [row] = await db
        .select({ whatsNewEnabled: creatorProfileConfig.whatsNewEnabled })
        .from(creatorProfileConfig)
        .where(eq(creatorProfileConfig.id, 'primary'))
        .limit(1);

      res.json({
        whatsNewEnabled: Boolean(row?.whatsNewEnabled),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Site config load error:', error);
      res.json({ whatsNewEnabled: false });
    }
  });

  app.patch('/api/admin/site-config', requireAdmin, async (req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();
      const body = (req.body || {}) as { whatsNewEnabled?: unknown };
      if (typeof body.whatsNewEnabled !== 'boolean') {
        res.status(400).json({ error: 'whatsNewEnabled must be a boolean.' });
        return;
      }

      const [updated] = await db
        .update(creatorProfileConfig)
        .set({
          whatsNewEnabled: body.whatsNewEnabled,
          updatedBy: req.user!.email || req.user!.uid,
          updatedAt: new Date(),
        })
        .where(eq(creatorProfileConfig.id, 'primary'))
        .returning({ whatsNewEnabled: creatorProfileConfig.whatsNewEnabled });

      res.json({
        whatsNewEnabled: Boolean(updated?.whatsNewEnabled),
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Site config update error:', error);
      res.status(500).json({ error: 'Failed to update What\'s New visibility.' });
    }
  });

  // -------------------------------------------------------------------------
  // 7. CONFIGURABLE MEET THE CREATOR PROFILE (PUBLIC READ + ADMIN EDIT)
  // -------------------------------------------------------------------------
  app.get('/api/creator-profile', async (_req, res) => {
    try {
      await ensureProductHubDefaults();
      const [row] = await db
        .select()
        .from(creatorProfileConfig)
        .where(eq(creatorProfileConfig.id, 'primary'))
        .limit(1);

      const profile = row || {
        ...DEFAULT_CREATOR_PROFILE,
        updatedAt: new Date(),
      };

      res.json({
        creator: {
          fullName: profile.fullName,
          designation: profile.designation,
          photoUrl: profile.photoUrl,
          shortBio: profile.shortBio,
          technicalInterests: profile.technicalInterests || [],
          visionText: profile.visionText,
          creatorMessage: profile.creatorMessage,
          portfolioUrl: profile.portfolioUrl,
          linkedinUrl: profile.linkedinUrl,
          updatedAt: profile.updatedAt instanceof Date ? profile.updatedAt.toISOString() : new Date().toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Creator profile load error:', error);
      res.json({
        creator: {
          ...DEFAULT_CREATOR_PROFILE,
          updatedAt: new Date().toISOString(),
        },
      });
    }
  });

  app.patch('/api/admin/creator-profile', requireAdmin, async (req: AuthRequest, res) => {
    try {
      await ensureProductHubDefaults();
      const body = (req.body || {}) as {
        fullName?: string;
        designation?: string;
        photoUrl?: string | null;
        removePhoto?: boolean;
        shortBio?: string;
        technicalInterests?: string[];
        visionText?: string;
        creatorMessage?: string;
        portfolioUrl?: string;
        linkedinUrl?: string;
      };

      const patch: Partial<typeof creatorProfileConfig.$inferInsert> = {
        updatedBy: req.user!.email || req.user!.uid,
        updatedAt: new Date(),
      };

      if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
        patch.fullName = body.fullName.trim().slice(0, 80);
      }
      if (typeof body.designation === 'string' && body.designation.trim().length >= 2) {
        patch.designation = body.designation.trim().slice(0, 120);
      }
      // Never clear the admin photo unless removePhoto === true is explicitly requested
      if (body.removePhoto === true) {
        patch.photoUrl = null;
      } else if (typeof body.photoUrl === 'string' && body.photoUrl.trim().length > 0) {
        const safePhoto = sanitizeCreatorPhotoUrl(body.photoUrl);
        if (!safePhoto) {
          res.status(400).json({ error: 'Photo URL must be a valid HTTPS image URL or uploaded photo.' });
          return;
        }
        patch.photoUrl = safePhoto;
      }
      if (typeof body.shortBio === 'string') {
        patch.shortBio = body.shortBio.trim().slice(0, 600);
      }
      if (body.technicalInterests !== undefined) {
        patch.technicalInterests = sanitizeStringArray(body.technicalInterests, 12, 60);
      }
      if (typeof body.visionText === 'string') {
        patch.visionText = body.visionText.trim().slice(0, 800);
      }
      if (typeof body.creatorMessage === 'string') {
        patch.creatorMessage = body.creatorMessage.trim().slice(0, 1000);
      }
      if (body.portfolioUrl !== undefined) {
        const safePortfolio = sanitizeHttpsUrl(body.portfolioUrl);
        if (!safePortfolio) {
          res.status(400).json({ error: 'Portfolio URL must start with https://' });
          return;
        }
        patch.portfolioUrl = safePortfolio;
      }
      if (body.linkedinUrl !== undefined) {
        const safeLinkedin = sanitizeHttpsUrl(body.linkedinUrl);
        if (!safeLinkedin) {
          res.status(400).json({ error: 'LinkedIn URL must start with https://' });
          return;
        }
        patch.linkedinUrl = safeLinkedin;
      }

      const [updated] = await db
        .update(creatorProfileConfig)
        .set(patch)
        .where(eq(creatorProfileConfig.id, 'primary'))
        .returning();

      res.json({
        creator: {
          fullName: updated.fullName,
          designation: updated.designation,
          photoUrl: updated.photoUrl,
          shortBio: updated.shortBio,
          technicalInterests: updated.technicalInterests || [],
          visionText: updated.visionText,
          creatorMessage: updated.creatorMessage,
          portfolioUrl: updated.portfolioUrl,
          linkedinUrl: updated.linkedinUrl,
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      console.error('[ProductHub] Creator profile update error:', error);
      res.status(500).json({ error: 'Failed to update creator profile.' });
    }
  });

  app.post(
    '/api/admin/creator-profile/photo',
    requireAdmin,
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
      limit: MAX_IMAGE_BYTES,
    }),
    async (req: AuthRequest, res) => {
      try {
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || buf.length === 0) {
          res.status(400).json({ error: 'Please select a valid PNG, JPG, or WebP image.' });
          return;
        }
        const detected = detectImageMagicBytes(buf);
        if (!detected) {
          res.status(400).json({ error: 'Only PNG, JPG, and WebP images are supported.' });
          return;
        }

        await ensureProductHubDefaults();
        const filename = `creator-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${detected.ext}`;

        // Persist durably in Cloud SQL so the admin photo survives container restarts and redeploys
        await saveStoredMedia({
          filename,
          category: 'creator',
          mimeType: detected.mime,
          buffer: buf,
          uploadedBy: req.user!.email || req.user!.uid,
        });

        // Also cache on local disk for fast subsequent reads
        await fs.promises.mkdir(CREATOR_UPLOAD_DIR, { recursive: true }).catch(() => {});
        const resolved = path.resolve(CREATOR_UPLOAD_DIR, filename);
        if (resolved.startsWith(CREATOR_UPLOAD_DIR + path.sep)) {
          await fs.promises.writeFile(resolved, buf).catch(() => {});
        }

        const photoUrl = `/api/uploads/creator/${filename}`;

        const [updated] = await db
          .update(creatorProfileConfig)
          .set({
            photoUrl,
            updatedBy: req.user!.email || req.user!.uid,
            updatedAt: new Date(),
          })
          .where(eq(creatorProfileConfig.id, 'primary'))
          .returning();

        res.json({
          photoUrl,
          creator: {
            fullName: updated.fullName,
            designation: updated.designation,
            photoUrl: updated.photoUrl,
            shortBio: updated.shortBio,
            technicalInterests: updated.technicalInterests || [],
            visionText: updated.visionText,
            creatorMessage: updated.creatorMessage,
            portfolioUrl: updated.portfolioUrl,
            linkedinUrl: updated.linkedinUrl,
            updatedAt: updated.updatedAt.toISOString(),
          },
        });
      } catch (error: unknown) {
        console.error('[ProductHub] Creator photo upload failed:', error);
        res.status(500).json({ error: 'Failed to upload creator photo.' });
      }
    }
  );

  app.get('/api/uploads/creator/:filename', async (req, res) => {
    try {
      const filename = String(req.params.filename || '');
      if (!SAFE_UPLOAD_FILENAME.test(filename)) {
        res.status(400).json({ error: 'Invalid filename.' });
        return;
      }
      const resolved = path.resolve(CREATOR_UPLOAD_DIR, filename);
      if (!resolved.startsWith(CREATOR_UPLOAD_DIR + path.sep)) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (fs.existsSync(resolved)) {
        const ext = path.extname(filename).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Content-Type', mime);
        res.sendFile(resolved);
        return;
      }

      const stored = await getStoredMedia(filename, 'creator');
      if (!stored) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).json({ error: 'Photo not found.' });
        return;
      }

      // Warm local disk cache asynchronously
      fs.promises
        .mkdir(CREATOR_UPLOAD_DIR, { recursive: true })
        .then(() => fs.promises.writeFile(resolved, stored.buffer))
        .catch(() => {});

      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Type', stored.mimeType);
      res.send(stored.buffer);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(500).json({ error: 'Failed to load creator photo.' });
    }
  });
}
