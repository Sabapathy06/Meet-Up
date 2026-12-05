import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  createInvitation,
  createMeeting,
  createNotification,
  createRecordingRecord,
  createScheduledMeeting,
  deleteRecordingRecord,
  deleteScheduledMeeting,
  findProfileByEmail,
  getMeetingByCode,
  getMeetingById,
  getMeetingByRoomName,
  getOrCreateProfile,
  getProfilesByIds,
  getProfileWithSettings,
  getRecordingByEgressId,
  getRecordingById,
  getScheduledMeetingById,
  isUserMeetingMember,
  listActiveMeetingParticipants,
  listMeetingInvitations,
  listMeetingMessages,
  listScheduledMeetings,
  listUserMeetingHistory,
  listUserNotifications,
  listUserRecentMeetings,
  listUserRecordings,
  clearAllNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
  markParticipantLeftByRoomName,
  recordParticipantJoin,
  recordParticipantLeave,
  saveMeetingFeedback,
  saveMeetingSummary,
  saveMessageToDb,
  syncPendingInvitationsToNotifications,
  transferMeetingHost,
  updateMeeting,
  updateProfile,
  updateScheduledMeeting,
  updateUserSettings,
} from './src/db/repository.ts';
import {
  AuthRequest,
  isVerifiedAdmin,
  isVerifiedFounder,
  requireAdmin,
  requireAuth,
} from './src/middleware/auth.ts';
import {
  attachGeminiLiveBridge,
  generateMeetingSummary,
  generateSpokenRecap,
  sendAssistantChatMessage,
  type AssistantRolePreset,
  type AssistantSpeedMode,
} from './src/server/gemini.ts';
import {
  dispatchDueMeetingReminders,
  listAdminEmailLogs,
  processResendWebhookEvent,
  sendAdminTestEmail,
  sendContactInquiryNotification,
  sendMeetingCanceledEmail,
  sendMeetingInvitationEmail,
  sendMeetingRescheduledEmail,
  sendScheduledConfirmationEmail,
} from './src/server/email/emailService.ts';
import {
  getResendConfigSummary,
  isValidEmailAddress,
  verifyResendWebhookSignature,
} from './src/server/email/resend.ts';
import {
  checkRateLimit,
  getIntegrationsStatus,
  hashPasscode,
  listLiveKitParticipantDetails,
  listLiveKitParticipants,
  mintLiveKitToken,
  muteLiveKitParticipantTrack,
  removeLiveKitParticipant,
  startLiveKitRecording,
  stopLiveKitRecording,
  verifyLiveKitWebhook,
  verifyPasscode,
} from './src/server/integrations.ts';
import { getPublicScreenFromPath } from './src/seo/publicRoutes.ts';
import { injectSeoIntoHtml } from './src/server/seoHtml.ts';
import { registerProductHubRoutes } from './src/server/productHub.ts';
import { deleteStoredMedia, getStoredMedia, saveStoredMedia } from './src/server/mediaStore.ts';
import { registerVerificationRoutes } from './src/server/verification.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Confined persistent directory for validated user profile avatars & session recordings
const AVATAR_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'avatars');
const RECORDING_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'recordings');
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_RECORDING_BYTES = 100 * 1024 * 1024; // 100 MB
const SAFE_AVATAR_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/;
const SAFE_RECORDING_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(webm|mp4)$/;
const ALLOWED_DEFAULT_AVATARS = new Set([
  'aurora-blue',
  'emerald-pulse',
  'violet-orbit',
  'amber-glow',
  'rose-prism',
  'cyan-wave',
]);

try {
  fs.mkdirSync(AVATAR_UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(RECORDING_UPLOAD_DIR, { recursive: true });
} catch (err) {
  console.warn('Could not pre-create upload directories:', err);
}

function detectValidatedVideoType(buf: Buffer): { ext: 'webm' | 'mp4'; mime: string } | null {
  if (!buf || buf.length < 12) return null;
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'video/webm' };
  }
  // ISO BMFF / MP4: bytes 4..8 === 'ftyp'
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { ext: 'mp4', mime: 'video/mp4' };
  }
  return null;
}

function removeConfinedRecordingFile(storagePath?: string | null): void {
  if (!storagePath || !SAFE_RECORDING_FILENAME_RE.test(storagePath)) return;
  const resolved = path.resolve(RECORDING_UPLOAD_DIR, storagePath);
  if (!resolved.startsWith(`${RECORDING_UPLOAD_DIR}${path.sep}`)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('Failed to remove local recording file:', err);
  }
}

function getPublicAppBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const origin = (req.get('origin') || '').trim().replace(/\/+$/, '');
  if (origin && /^https?:\/\//i.test(origin)) {
    return origin;
  }
  const protoHeader = (req.get('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const hostHeader = (req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  return `${protoHeader}://${hostHeader}`;
}

interface ServerWaitingRoomEntry {
  id: string;
  meetingId: string;
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  defaultAvatar: string | null;
  status: 'pending' | 'admitted' | 'denied';
  requestedAt: number;
  updatedAt: number;
}

// Server-authoritative waiting room map: meetingId -> (userId -> entry)
const waitingRoomByMeeting = new Map<string, Map<string, ServerWaitingRoomEntry>>();

function getWaitingRoomBucket(meetingId: string): Map<string, ServerWaitingRoomEntry> {
  let bucket = waitingRoomByMeeting.get(meetingId);
  if (!bucket) {
    bucket = new Map();
    waitingRoomByMeeting.set(meetingId, bucket);
  }
  return bucket;
}

function detectValidatedImageType(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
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
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function safeUidPrefix(uid: string): string {
  return uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'user';
}

function removeOwnedLocalAvatar(uid: string, avatarUrl?: string | null): void {
  if (!avatarUrl || !avatarUrl.startsWith('/api/uploads/avatars/')) return;
  const filename = avatarUrl.slice('/api/uploads/avatars/'.length);
  if (!SAFE_AVATAR_FILENAME_RE.test(filename)) return;
  const expectedPrefix = `${safeUidPrefix(uid)}-`;
  if (!filename.startsWith(expectedPrefix)) return;
  const resolved = path.resolve(AVATAR_UPLOAD_DIR, filename);
  if (!resolved.startsWith(AVATAR_UPLOAD_DIR + path.sep)) return;
  fs.promises.unlink(resolved).catch(() => {});
  void deleteStoredMedia(filename, 'avatar');
}

const VALID_QUALITY_MODES = new Set([
  'performance',
  'balanced',
  'quality',
  'fhd1080',
  'qhd1440',
  'uhd2160',
]);

interface ActiveSessionRecord {
  meetingId: string;
  roomName: string;
  userId: string;
  displayName: string;
  role: 'host' | 'co_host' | 'participant';
  isFounder: boolean;
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  qualityMode?: string;
  historyId?: number;
  joinedAt: number;
  lastHeartbeatAt: number;
}

const activeSessions = new Map<string, ActiveSessionRecord>();
const recentlyLeftSessions = new Map<string, number>();
const STALE_SESSION_TIMEOUT_MS = 45_000;
const RECENTLY_LEFT_TTL_MS = 25_000;

interface ParticipantMediaControlRecord {
  micAllowed: boolean;
  cameraAllowed: boolean;
  screenShareAllowed: boolean | null;
  muteSeq: number;
  cameraOffSeq: number;
  stopScreenShareSeq: number;
  updatedAt: number;
}

const participantMediaControls = new Map<string, Map<string, ParticipantMediaControlRecord>>();

function getParticipantMediaControl(meetingId: string, userId: string): ParticipantMediaControlRecord {
  const existing = participantMediaControls.get(meetingId)?.get(userId);
  if (existing) return existing;
  return {
    micAllowed: true,
    cameraAllowed: true,
    screenShareAllowed: null,
    muteSeq: 0,
    cameraOffSeq: 0,
    stopScreenShareSeq: 0,
    updatedAt: 0,
  };
}

function upsertParticipantMediaControl(
  meetingId: string,
  userId: string,
  updater: (cur: ParticipantMediaControlRecord) => ParticipantMediaControlRecord
): ParticipantMediaControlRecord {
  let bucket = participantMediaControls.get(meetingId);
  if (!bucket) {
    bucket = new Map();
    participantMediaControls.set(meetingId, bucket);
  }
  const current = bucket.get(userId) || {
    micAllowed: true,
    cameraAllowed: true,
    screenShareAllowed: null,
    muteSeq: 0,
    cameraOffSeq: 0,
    stopScreenShareSeq: 0,
    updatedAt: 0,
  };
  const next = updater(current);
  bucket.set(userId, next);
  return next;
}

function sessionKey(meetingId: string, userId: string): string {
  return `${meetingId}:${userId}`;
}

function isRecentlyLeft(meetingId: string, userId: string, now = Date.now()): boolean {
  const leftAt = recentlyLeftSessions.get(sessionKey(meetingId, userId));
  if (!leftAt) return false;
  if (now - leftAt > RECENTLY_LEFT_TTL_MS) {
    recentlyLeftSessions.delete(sessionKey(meetingId, userId));
    return false;
  }
  return true;
}

async function sweepStaleSessions() {
  const now = Date.now();
  const candidates: Array<[string, ActiveSessionRecord]> = [];
  for (const [key, session] of activeSessions.entries()) {
    if (now - session.lastHeartbeatAt > STALE_SESSION_TIMEOUT_MS) {
      candidates.push([key, session]);
    }
  }
  if (candidates.length === 0) return;

  // Batch LiveKit active participant checks per room so live SFU peers aren't falsely expired
  const roomParticipantsCache = new Map<string, Set<string> | null>();
  for (const [key, session] of candidates) {
    if (!roomParticipantsCache.has(session.roomName)) {
      const liveIds = await listLiveKitParticipants(session.roomName);
      roomParticipantsCache.set(session.roomName, liveIds ? new Set(liveIds) : null);
    }
    const liveSet = roomParticipantsCache.get(session.roomName);
    if (liveSet && liveSet.has(session.userId)) {
      session.lastHeartbeatAt = now;
      continue;
    }

    activeSessions.delete(key);
    const durationSeconds = Math.max(0, Math.floor((now - session.joinedAt) / 1000));
    await recordParticipantLeave({
      meetingId: session.meetingId,
      userId: session.userId,
      historyId: session.historyId,
      durationSeconds,
    }).catch(() => {});
  }
}

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);

  // Authoritative signed LiveKit webhook — MUST be mounted before express.json() so raw body hash validates
  app.post(
    '/api/webhooks/livekit',
    express.raw({ type: ['application/webhook+json', 'application/json', 'text/plain'], limit: '1mb' }),
    async (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body.toString('utf8')
          : typeof req.body === 'string'
            ? req.body
            : '';
        const authHeader = req.get('authorization') || req.get('authorize') || undefined;

        const verification = await verifyLiveKitWebhook(rawBody, authHeader);
        if (!verification.configured) {
          res.status(503).json({ error: 'LiveKit webhook verification is not configured.' });
          return;
        }

        const event = verification.event;
        const roomName = event.room?.name;
        const identity = event.participant?.identity;

        if (
          roomName &&
          identity &&
          (event.event === 'participant_left' || event.event === 'participant_connection_aborted')
        ) {
          const meeting = await markParticipantLeftByRoomName(roomName, identity);
          if (meeting) {
            activeSessions.delete(sessionKey(meeting.id, identity));
          }
        } else if (roomName && event.event === 'room_finished') {
          const meeting = await getMeetingByRoomName(roomName);
          if (meeting) {
            for (const [key, session] of activeSessions.entries()) {
              if (session.meetingId === meeting.id) {
                activeSessions.delete(key);
                const durationSeconds = Math.max(0, Math.floor((Date.now() - session.joinedAt) / 1000));
                await recordParticipantLeave({
                  meetingId: meeting.id,
                  userId: session.userId,
                  historyId: session.historyId,
                  durationSeconds,
                }).catch(() => {});
              }
            }
          }
        } else if (roomName && identity && event.event === 'participant_joined') {
          const meeting = await getMeetingByRoomName(roomName);
          if (meeting) {
            const existing = activeSessions.get(sessionKey(meeting.id, identity));
            if (existing) {
              existing.lastHeartbeatAt = Date.now();
            }
          }
        }

        res.json({ received: true, event: event.event });
      } catch (error) {
        console.warn(
          'Rejected LiveKit webhook request:',
          error instanceof Error ? error.message : 'invalid signature'
        );
        res.status(401).json({ error: 'Invalid LiveKit webhook signature.' });
      }
    }
  );

  // Authoritative signed Resend delivery webhook — MUST be mounted before express.json() for raw body signature check
  app.post(
    '/api/webhooks/resend',
    express.raw({ type: '*/*', limit: '1mb' }),
    async (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body.toString('utf8')
          : typeof req.body === 'string'
            ? req.body
            : '';

        if (!rawBody) {
          res.status(400).json({ error: 'Empty webhook payload.' });
          return;
        }

        const svixId = req.get('svix-id') || req.get('webhook-id') || '';
        const svixTimestamp = req.get('svix-timestamp') || req.get('webhook-timestamp') || '';
        const svixSignature = req.get('svix-signature') || req.get('webhook-signature') || '';

        const verification = verifyResendWebhookSignature(rawBody, {
          id: svixId,
          timestamp: svixTimestamp,
          signature: svixSignature,
        });

        if (!verification.configured) {
          res.status(503).json({ error: 'Resend webhook signing secret is not configured.' });
          return;
        }
        if (!verification.valid) {
          console.warn('Rejected Resend webhook request:', verification.reason);
          res.status(401).json({ error: 'Invalid Resend webhook signature.' });
          return;
        }

        const outcome = await processResendWebhookEvent(verification.event, svixId);
        res.status(200).json({
          received: true,
          event: verification.event.type,
          ...outcome,
        });
      } catch (error) {
        console.error('Failed to process Resend webhook:', error);
        res.status(500).json({ error: 'Failed to process Resend webhook event.' });
      }
    }
  );

  app.use(express.json({ limit: '2mb' }));

  const sweeperInterval = setInterval(() => {
    sweepStaleSessions().catch(() => {});
  }, 15_000);
  sweeperInterval.unref?.();

  // Automated scheduled meeting reminder dispatcher (deduplicated per schedule & occurrence)
  const reminderBaseUrl =
    (process.env.APP_URL || '').trim().replace(/\/+$/, '') || 'https://meet-up.ai.studio';
  const initialReminderTimer = setTimeout(() => {
    dispatchDueMeetingReminders(reminderBaseUrl).catch(() => {});
  }, 15_000);
  initialReminderTimer.unref?.();
  const reminderInterval = setInterval(() => {
    dispatchDueMeetingReminders(reminderBaseUrl).catch(() => {});
  }, 60_000);
  reminderInterval.unref?.();

  const httpServer = http.createServer(app);
  attachGeminiLiveBridge(httpServer);

  // Health & public integration status (never leaks secret values)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/config/status', (_req, res) => {
    res.json(getIntegrationsStatus());
  });

  // Serve uploaded user avatars with strict path-confinement and Cloud SQL fallback
  app.get('/api/uploads/avatars/:filename', async (req, res) => {
    try {
      const filename = req.params.filename || '';
      if (!SAFE_AVATAR_FILENAME_RE.test(filename)) {
        res.status(400).json({ error: 'Invalid avatar filename.' });
        return;
      }
      const resolved = path.resolve(AVATAR_UPLOAD_DIR, filename);
      if (!resolved.startsWith(AVATAR_UPLOAD_DIR + path.sep)) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (fs.existsSync(resolved)) {
        const ext = path.extname(filename).toLowerCase();
        const mime =
          ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Content-Type', mime);
        res.sendFile(resolved);
        return;
      }

      const stored = await getStoredMedia(filename, 'avatar');
      if (!stored) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).json({ error: 'Avatar not found.' });
        return;
      }

      fs.promises
        .mkdir(AVATAR_UPLOAD_DIR, { recursive: true })
        .then(() => fs.promises.writeFile(resolved, stored.buffer))
        .catch(() => {});

      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Type', stored.mimeType);
      res.send(stored.buffer);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(500).json({ error: 'Failed to load avatar.' });
    }
  });

  // Upload authenticated user's profile picture (binary upload with real progress + magic-byte validation)
  app.post(
    '/api/profile/photo',
    requireAuth,
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
      limit: MAX_AVATAR_BYTES,
    }),
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        if (!checkRateLimit(`avatar-upload:${uid}`, 20, 60_000)) {
          res.status(429).json({ error: 'Too many photo uploads. Please wait a minute.' });
          return;
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || buf.length === 0) {
          res.status(400).json({ error: 'Please select a valid JPG, PNG, or WebP image.' });
          return;
        }
        if (buf.length > MAX_AVATAR_BYTES) {
          res.status(413).json({ error: 'Profile image must be 5 MB or smaller.' });
          return;
        }
        const detected = detectValidatedImageType(buf);
        if (!detected) {
          res.status(400).json({
            error: 'Unsupported or corrupted image file. Only JPG, PNG, and WebP images are allowed.',
          });
          return;
        }

        const filename = `${safeUidPrefix(uid)}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${detected.ext}`;

        // Persist durably in Cloud SQL so profile avatars never disappear across restarts
        await saveStoredMedia({
          filename,
          category: 'avatar',
          mimeType: detected.mime,
          buffer: buf,
          uploadedBy: uid,
        });

        await fs.promises.mkdir(AVATAR_UPLOAD_DIR, { recursive: true }).catch(() => {});
        const resolved = path.resolve(AVATAR_UPLOAD_DIR, filename);
        if (resolved.startsWith(AVATAR_UPLOAD_DIR + path.sep)) {
          await fs.promises.writeFile(resolved, buf).catch(() => {});
        }

        const existingData = await getProfileWithSettings(uid);
        const previousAvatarUrl = existingData.profile?.avatarUrl || null;

        const avatarUrl = `/api/uploads/avatars/${filename}`;

        const email = req.user!.email || `${uid}@meetup.local`;
        await getOrCreateProfile(uid, email, req.user!.name, avatarUrl);
        const updated = await updateProfile(uid, { avatarUrl });

        if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
          removeOwnedLocalAvatar(uid, previousAvatarUrl);
        }

        res.json({ avatarUrl, profile: updated });
      } catch (error: unknown) {
        console.error('Avatar upload failed:', error);
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Failed to upload profile photo.',
        });
      }
    }
  );

  // Remove authenticated user's profile picture
  app.delete('/api/profile/photo', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const existingData = await getProfileWithSettings(uid);
      const previousAvatarUrl = existingData.profile?.avatarUrl || null;
      const updated = await updateProfile(uid, { avatarUrl: null });
      if (previousAvatarUrl) {
        removeOwnedLocalAvatar(uid, previousAvatarUrl);
      }
      res.json({ profile: updated });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to remove profile photo.',
      });
    }
  });

  // Sync & fetch authenticated user profile + settings
  app.get('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@meetup.local`;
      await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);
      const data = await getProfileWithSettings(uid);
      res.json({
        ...data,
        isAdmin: isVerifiedAdmin(req.user),
        isFounder: isVerifiedFounder(req.user),
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load profile' });
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const { fullName, displayName, username, bio, avatarUrl, removeAvatar, defaultAvatar } = req.body as {
        fullName?: string;
        displayName?: string | null;
        username?: string | null;
        bio?: string;
        avatarUrl?: string | null;
        removeAvatar?: boolean;
        defaultAvatar?: string | null;
      };

      if (
        fullName !== undefined &&
        (typeof fullName !== 'string' || fullName.trim().length < 1 || fullName.trim().length > 80)
      ) {
        res.status(400).json({ error: 'Full name must be between 1 and 80 characters.' });
        return;
      }
      if (
        displayName !== undefined &&
        displayName !== null &&
        (typeof displayName !== 'string' || displayName.trim().length < 1 || displayName.trim().length > 80)
      ) {
        res.status(400).json({ error: 'Display name must be between 1 and 80 characters.' });
        return;
      }
      if (username !== undefined && username !== null && username !== '') {
        if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,30}$/.test(username.trim())) {
          res.status(400).json({
            error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.',
          });
          return;
        }
      }
      if (bio !== undefined && (typeof bio !== 'string' || bio.length > 240)) {
        res.status(400).json({ error: 'Bio must be 240 characters or fewer.' });
        return;
      }
      if (avatarUrl !== undefined && avatarUrl !== null && avatarUrl !== '') {
        const trimmedAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
        if (
          typeof avatarUrl !== 'string' ||
          trimmedAvatar.length > 500 ||
          trimmedAvatar.startsWith('blob:') ||
          trimmedAvatar.startsWith('data:') ||
          (!/^https?:\/\//i.test(trimmedAvatar) && !trimmedAvatar.startsWith('/api/uploads/avatars/'))
        ) {
          res.status(400).json({ error: 'Avatar URL must be a valid https:// link or uploaded photo path.' });
          return;
        }
      }
      if (defaultAvatar !== undefined && defaultAvatar !== null && defaultAvatar !== '') {
        if (typeof defaultAvatar !== 'string' || !ALLOWED_DEFAULT_AVATARS.has(defaultAvatar)) {
          res.status(400).json({ error: 'Invalid default avatar selection.' });
          return;
        }
      }

      const existingData = await getProfileWithSettings(uid);
      const previousAvatarUrl = existingData.profile?.avatarUrl || null;
      // Never wipe an existing uploaded profile photo unless removeAvatar === true is explicitly requested
      const nextAvatarUrl =
        removeAvatar === true
          ? null
          : typeof avatarUrl === 'string' && avatarUrl.trim().length > 0
            ? avatarUrl.trim()
            : undefined;

      const updated = await updateProfile(uid, {
        fullName: fullName !== undefined ? fullName.trim() : undefined,
        displayName:
          displayName === undefined
            ? undefined
            : displayName === null
              ? null
              : displayName.trim(),
        username:
          username === undefined
            ? undefined
            : username === null || username.trim() === ''
              ? null
              : username.trim().toLowerCase(),
        bio: bio !== undefined ? bio.trim() : undefined,
        avatarUrl: nextAvatarUrl,
        defaultAvatar:
          defaultAvatar === undefined
            ? undefined
            : defaultAvatar === null || defaultAvatar === ''
              ? null
              : defaultAvatar,
      });

      if (nextAvatarUrl !== undefined && previousAvatarUrl && previousAvatarUrl !== nextAvatarUrl) {
        removeOwnedLocalAvatar(uid, previousAvatarUrl);
      }

      res.json({ profile: updated });
    } catch (error: unknown) {
      const status = (error as { statusCode?: number })?.statusCode === 409 ? 409 : 500;
      res.status(status).json({ error: error instanceof Error ? error.message : 'Failed to update profile' });
    }
  });

  app.put('/api/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = req.body as {
        theme?: string;
        language?: string;
        cameraPreference?: string;
        microphonePreference?: string;
        speakerPreference?: string;
        notificationPreferences?: Record<string, unknown>;
        privacyPreferences?: Record<string, unknown>;
        meetingPreferences?: Record<string, unknown>;
        aiPreferences?: Record<string, unknown>;
      };

      const sanitized: Parameters<typeof updateUserSettings>[1] = {};
      if (body.theme === 'dark' || body.theme === 'light') {
        sanitized.theme = body.theme;
      }
      if (typeof body.language === 'string' && /^[a-zA-Z-]{2,12}$/.test(body.language.trim())) {
        sanitized.language = body.language.trim();
      }
      if (typeof body.cameraPreference === 'string') {
        sanitized.cameraPreference = body.cameraPreference.slice(0, 128);
      }
      if (typeof body.microphonePreference === 'string') {
        sanitized.microphonePreference = body.microphonePreference.slice(0, 128);
      }
      if (typeof body.speakerPreference === 'string') {
        sanitized.speakerPreference = body.speakerPreference.slice(0, 128);
      }
      if (body.notificationPreferences && typeof body.notificationPreferences === 'object') {
        sanitized.notificationPreferences = {
          emailInvites: Boolean(body.notificationPreferences.emailInvites),
          meetingReminders: Boolean(body.notificationPreferences.meetingReminders),
          chatSounds: Boolean(body.notificationPreferences.chatSounds),
          recordingReady: Boolean(body.notificationPreferences.recordingReady),
        };
      }
      if (body.privacyPreferences && typeof body.privacyPreferences === 'object') {
        sanitized.privacyPreferences = {
          autoMuteOnJoin: Boolean(body.privacyPreferences.autoMuteOnJoin),
          autoCamOffOnJoin: Boolean(body.privacyPreferences.autoCamOffOnJoin),
          waitingRoomByDefault: Boolean(body.privacyPreferences.waitingRoomByDefault),
        };
      }
      if (body.meetingPreferences && typeof body.meetingPreferences === 'object') {
        const mp = body.meetingPreferences;
        sanitized.meetingPreferences = {
          defaultLayout: mp.defaultLayout === 'speaker' ? 'speaker' : 'grid',
          defaultPresenterMode: mp.defaultPresenterMode === 'video' ? 'video' : 'slides',
          autoCaptionsOnJoin: Boolean(mp.autoCaptionsOnJoin),
          showConnectionIndicators: mp.showConnectionIndicators !== false,
        };
      }
      if (body.aiPreferences && typeof body.aiPreferences === 'object') {
        const ap = body.aiPreferences;
        const validRoles = new Set(['meeting_coach', 'agenda_planner', 'tech_support']);
        const validVoices = new Set(['Kore', 'Puck', 'Fenrir', 'Aoede']);
        sanitized.aiPreferences = {
          defaultAssistantRole:
            typeof ap.defaultAssistantRole === 'string' && validRoles.has(ap.defaultAssistantRole)
              ? ap.defaultAssistantRole
              : 'meeting_coach',
          defaultAssistantSpeed: ap.defaultAssistantSpeed === 'fast' ? 'fast' : 'balanced',
          recapVoice:
            typeof ap.recapVoice === 'string' && validVoices.has(ap.recapVoice)
              ? ap.recapVoice
              : 'Kore',
          requireConsentPrompt: ap.requireConsentPrompt !== false,
        };
      }

      const updated = await updateUserSettings(uid, sanitized);
      res.json({ settings: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update settings' });
    }
  });

  // Meetings CRUD & Joining
  app.get('/api/meetings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const list = await listUserRecentMeetings(uid);
      res.json({ meetings: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch meetings' });
    }
  });

  app.post('/api/meetings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`create-meeting:${uid}`, 30, 60_000)) {
        res.status(429).json({ error: 'Too many meeting creation requests. Please wait a moment.' });
        return;
      }
      const email = req.user!.email || `${uid}@meetup.local`;
      await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);

      const { title, description, isPrivate, passcode, status, meetingCode } = req.body as {
        title?: string;
        description?: string;
        isPrivate?: boolean;
        passcode?: string;
        status?: 'active' | 'scheduled';
        meetingCode?: string;
      };

      const passwordHash =
        passcode && passcode.trim().length > 0 ? hashPasscode(passcode.trim()) : null;

      const created = await createMeeting({
        hostId: uid,
        title: (title || 'Instant Meeting').slice(0, 140),
        description: (description || '').slice(0, 1000),
        isPrivate: Boolean(isPrivate),
        passwordHash,
        status: status === 'scheduled' ? 'scheduled' : 'active',
        meetingCode: meetingCode?.trim().toLowerCase() || undefined,
      });

      res.status(201).json({ meeting: created });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create meeting' });
    }
  });

  app.get('/api/meetings/lookup/:code', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawCode = String(req.params.code || '').trim();
      if (!rawCode || rawCode.length > 512) {
        res.status(400).json({ error: 'Enter a valid meeting ID or invite link.' });
        return;
      }
      const meeting = await getMeetingByCode(rawCode);
      if (!meeting) {
        res.status(404).json({
          error:
            'Meeting not found. Double-check the meeting ID (or paste the invite link directly) and try again.',
        });
        return;
      }
      res.json({
        meeting: {
          id: meeting.id,
          meetingCode: meeting.meetingCode,
          title: meeting.title,
          description: meeting.description,
          hostId: meeting.hostId,
          hostName: meeting.hostName,
          roomName: meeting.roomName,
          isPrivate: meeting.isPrivate,
          isLocked: meeting.isLocked,
          requiresPasscode: Boolean(meeting.passwordHash),
          allowChat: meeting.allowChat,
          allowScreenShare: meeting.allowScreenShare,
          status: meeting.status,
          createdAt: meeting.createdAt,
          endedAt: meeting.endedAt,
        },
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to validate meeting' });
    }
  });

  app.post('/api/meetings/:id/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const email = req.user!.email || `${uid}@meetup.local`;
      const profile = await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);

      const meeting = await getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (meeting.status === 'ended') {
        res.status(410).json({ error: 'This meeting has already ended.' });
        return;
      }

      const isHost = meeting.hostId === uid;
      const { displayName, passcode, isMuted, cameraEnabled, admitted } = req.body as {
        displayName?: string;
        passcode?: string;
        isMuted?: boolean;
        cameraEnabled?: boolean;
        admitted?: boolean;
      };

      const serverWaitEntry = waitingRoomByMeeting.get(meeting.id)?.get(uid);
      const serverAdmitted = serverWaitEntry?.status === 'admitted';

      if (!isHost && meeting.isLocked && !serverAdmitted) {
        res.status(403).json({ error: 'This meeting is currently locked by the host. Ask the host to admit you.' });
        return;
      }

      if (!isHost && meeting.isPrivate && !serverAdmitted) {
        res.status(403).json({ error: 'Waiting room is active. Please wait for the host to admit you.' });
        return;
      }

      if (!isHost && meeting.passwordHash) {
        if (!passcode || !verifyPasscode(passcode, meeting.passwordHash)) {
          res.status(403).json({ error: 'Incorrect meeting passcode.', passcodeRequired: true });
          return;
        }
      }

      const safeDisplayName = (displayName || profile.fullName || 'Participant').trim().slice(0, 80);
      const joinRecord = await recordParticipantJoin({
        meetingId: meeting.id,
        userId: uid,
        displayName: safeDisplayName,
        role: isHost ? 'host' : 'participant',
        isMuted: Boolean(isMuted),
        cameraEnabled: cameraEnabled !== false,
      });

      const isFounder = isVerifiedFounder(req.user);

      const livekit = await mintLiveKitToken({
        roomName: meeting.roomName,
        identity: uid,
        name: safeDisplayName,
        isHostOrCoHost: isHost,
        isFounder,
      });

      const now = Date.now();
      const sKey = sessionKey(meeting.id, uid);
      recentlyLeftSessions.delete(sKey);
      activeSessions.set(sKey, {
        meetingId: meeting.id,
        roomName: meeting.roomName,
        userId: uid,
        displayName: safeDisplayName,
        role: isHost ? 'host' : 'participant',
        isFounder,
        isMuted: Boolean(isMuted),
        cameraEnabled: cameraEnabled !== false,
        isScreenSharing: false,
        historyId: joinRecord.historyId,
        joinedAt: now,
        lastHeartbeatAt: now,
      });

      res.json({
        meeting: {
          id: meeting.id,
          meetingCode: meeting.meetingCode,
          title: meeting.title,
          description: meeting.description,
          hostId: meeting.hostId,
          hostName: meeting.hostName,
          roomName: meeting.roomName,
          isPrivate: meeting.isPrivate,
          isLocked: meeting.isLocked,
          allowChat: meeting.allowChat,
          allowScreenShare: meeting.allowScreenShare,
          status: meeting.status,
        },
        role: isHost ? 'host' : 'participant',
        isFounder,
        historyId: joinRecord.historyId,
        livekit,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to join meeting' });
    }
  });

  // Server-authoritative Waiting Room endpoints (guarantees reliable host admission across all clients)
  app.post('/api/meetings/:id/waiting-room', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const meeting = await getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (meeting.status === 'ended') {
        res.status(410).json({ error: 'This meeting has already ended.' });
        return;
      }

      const email = req.user!.email || `${uid}@meetup.local`;
      const profile = await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);
      const { displayName } = (req.body || {}) as { displayName?: string };
      const safeName = (displayName || profile.displayName || profile.fullName || 'Participant')
        .trim()
        .slice(0, 80);

      const bucket = getWaitingRoomBucket(meeting.id);
      const now = Date.now();
      const autoAdmit = meeting.hostId === uid || (!meeting.isPrivate && !meeting.isLocked);
      const existing = bucket.get(uid);

      const nextStatus: 'pending' | 'admitted' =
        autoAdmit || existing?.status === 'admitted' ? 'admitted' : 'pending';

      const entry: ServerWaitingRoomEntry = {
        id: uid,
        meetingId: meeting.id,
        roomId: meeting.roomName,
        userId: uid,
        displayName: safeName,
        avatarUrl: profile.avatarUrl || null,
        defaultAvatar: profile.defaultAvatar || null,
        status: nextStatus,
        requestedAt: existing?.requestedAt || now,
        updatedAt: now,
      };
      bucket.set(uid, entry);

      res.status(201).json({ request: entry });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to request waiting room entry',
      });
    }
  });

  app.get('/api/meetings/:id/waiting-room/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const meeting = await getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (meeting.status === 'ended') {
        res.json({
          status: 'ended',
          meetingStatus: meeting.status,
          isPrivate: meeting.isPrivate,
          isLocked: meeting.isLocked,
        });
        return;
      }

      const entry = waitingRoomByMeeting.get(meeting.id)?.get(uid);
      if (meeting.hostId === uid || (!meeting.isPrivate && !meeting.isLocked)) {
        res.json({
          status: 'admitted',
          meetingStatus: meeting.status,
          isPrivate: meeting.isPrivate,
          isLocked: meeting.isLocked,
        });
        return;
      }

      res.json({
        status: entry?.status || 'none',
        meetingStatus: meeting.status,
        isPrivate: meeting.isPrivate,
        isLocked: meeting.isLocked,
        request: entry || null,
      });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to check waiting room status',
      });
    }
  });

  app.get('/api/meetings/:id/waiting-room', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const meeting = await getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      const callerSession = activeSessions.get(sessionKey(meeting.id, uid));
      const isAuthorized = meeting.hostId === uid || callerSession?.role === 'co_host';
      if (!isAuthorized) {
        res.status(403).json({ error: 'Only the host or co-host can view waiting room requests.' });
        return;
      }

      const bucket = waitingRoomByMeeting.get(meeting.id);
      const pending = bucket
        ? Array.from(bucket.values())
            .filter((r) => r.status === 'pending')
            .sort((a, b) => a.requestedAt - b.requestedAt)
        : [];
      res.json({ requests: pending });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to list waiting room requests',
      });
    }
  });

  app.post(
    '/api/meetings/:id/waiting-room/:targetUserId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        const meetingId = req.params.id;
        const targetUserId = req.params.targetUserId;
        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
          res.status(404).json({ error: 'Meeting not found.' });
          return;
        }
        const callerSession = activeSessions.get(sessionKey(meeting.id, uid));
        const isAuthorized = meeting.hostId === uid || callerSession?.role === 'co_host';
        if (!isAuthorized) {
          res.status(403).json({ error: 'Only the host or co-host can admit or deny guests.' });
          return;
        }

        const { status } = (req.body || {}) as { status?: string };
        if (status !== 'admitted' && status !== 'denied') {
          res.status(400).json({ error: 'status must be "admitted" or "denied".' });
          return;
        }

        const bucket = getWaitingRoomBucket(meeting.id);
        const existing = bucket.get(targetUserId);
        const now = Date.now();
        const updated: ServerWaitingRoomEntry = existing
          ? { ...existing, status, updatedAt: now }
          : {
              id: targetUserId,
              meetingId: meeting.id,
              roomId: meeting.roomName,
              userId: targetUserId,
              displayName: 'Participant',
              avatarUrl: null,
              defaultAvatar: null,
              status,
              requestedAt: now,
              updatedAt: now,
            };
        bucket.set(targetUserId, updated);

        res.json({ request: updated });
      } catch (error: unknown) {
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Failed to resolve waiting room request',
        });
      }
    }
  );

  app.post('/api/meetings/:id/heartbeat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const allowed = await isUserMeetingMember(meetingId, uid);
      if (!allowed) {
        res.status(403).json({ error: 'Not an active member of this meeting.' });
        return;
      }

      const { displayName, isMuted, cameraEnabled, isScreenSharing, qualityMode } = (req.body ||
        {}) as {
        displayName?: string;
        isMuted?: boolean;
        cameraEnabled?: boolean;
        isScreenSharing?: boolean;
        qualityMode?: string;
      };
      const safeQualityMode =
        typeof qualityMode === 'string' && VALID_QUALITY_MODES.has(qualityMode)
          ? qualityMode
          : undefined;

      const key = sessionKey(meetingId, uid);
      const now = Date.now();
      // Ignore late in-flight heartbeats arriving right after the user explicitly left
      if (isRecentlyLeft(meetingId, uid, now)) {
        res.json({ ok: true, serverTime: now, ignored: true });
        return;
      }
      const myMediaControl = getParticipantMediaControl(meetingId, uid);
      const effectiveIsMuted = !myMediaControl.micAllowed
        ? true
        : typeof isMuted === 'boolean'
          ? isMuted
          : undefined;
      const effectiveCameraEnabled = !myMediaControl.cameraAllowed
        ? false
        : typeof cameraEnabled === 'boolean'
          ? cameraEnabled
          : undefined;
      const effectiveIsScreenSharing =
        myMediaControl.screenShareAllowed === false
          ? false
          : typeof isScreenSharing === 'boolean'
            ? isScreenSharing
            : undefined;

      const verifiedFounder = isVerifiedFounder(req.user);
      const existing = activeSessions.get(key);
      if (existing) {
        existing.lastHeartbeatAt = now;
        existing.isFounder = verifiedFounder;
        if (typeof displayName === 'string' && displayName.trim()) {
          existing.displayName = displayName.trim().slice(0, 80);
        }
        if (typeof effectiveIsMuted === 'boolean') existing.isMuted = effectiveIsMuted;
        if (typeof effectiveCameraEnabled === 'boolean') {
          existing.cameraEnabled = effectiveCameraEnabled;
        }
        if (typeof effectiveIsScreenSharing === 'boolean') {
          existing.isScreenSharing = effectiveIsScreenSharing;
        }
        if (safeQualityMode) {
          existing.qualityMode = safeQualityMode;
        }
      } else {
        const meeting = await getMeetingById(meetingId);
        if (!meeting || meeting.status === 'ended') {
          res.status(410).json({ error: 'This meeting has already ended.' });
          return;
        }
        activeSessions.set(key, {
          meetingId: meeting.id,
          roomName: meeting.roomName,
          userId: uid,
          displayName: (displayName || req.user!.name || 'Participant').trim().slice(0, 80),
          role: meeting.hostId === uid ? 'host' : 'participant',
          isFounder: verifiedFounder,
          isMuted: effectiveIsMuted !== undefined ? effectiveIsMuted : Boolean(isMuted),
          cameraEnabled:
            effectiveCameraEnabled !== undefined ? effectiveCameraEnabled : cameraEnabled !== false,
          isScreenSharing:
            effectiveIsScreenSharing !== undefined
              ? effectiveIsScreenSharing
              : Boolean(isScreenSharing),
          qualityMode: safeQualityMode,
          joinedAt: now,
          lastHeartbeatAt: now,
        });
      }

      res.json({ ok: true, serverTime: now, myMediaControl });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Heartbeat failed' });
    }
  });

  app.get('/api/meetings/:id/active-sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const allowed = await isUserMeetingMember(meetingId, uid);
      if (!allowed) {
        res.status(403).json({ error: 'Access denied to meeting roster.' });
        return;
      }
      const meeting = await getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }

      const now = Date.now();
      const participantsMap = new Map<
        string,
        {
          userId: string;
          displayName: string;
          role: 'host' | 'co_host' | 'participant';
          isFounder: boolean;
          isMuted: boolean;
          cameraEnabled: boolean;
          isScreenSharing: boolean;
          qualityMode?: string;
        }
      >();

      // 1. LiveKit SFU authoritative room membership (if configured)
      const livekitDetails = await listLiveKitParticipantDetails(meeting.roomName);
      if (livekitDetails) {
        const livekitIdSet = new Set(livekitDetails.map((lk) => lk.identity));

        // Include LiveKit-connected participants enriched with heartbeat session metadata,
        // excluding anyone who just explicitly left via /leave while LiveKit tears down their socket
        for (const lk of livekitDetails) {
          if (isRecentlyLeft(meetingId, lk.identity, now)) continue;
          const session = activeSessions.get(sessionKey(meetingId, lk.identity));
          participantsMap.set(lk.identity, {
            userId: lk.identity,
            displayName:
              (session?.displayName && session.displayName !== 'Participant'
                ? session.displayName
                : lk.name) || 'Participant',
            role: lk.identity === meeting.hostId ? 'host' : session?.role || 'participant',
            isFounder: Boolean(lk.isFounder || session?.isFounder),
            isMuted: session ? session.isMuted : false,
            cameraEnabled: session ? session.cameraEnabled : true,
            isScreenSharing: session ? session.isScreenSharing : false,
            qualityMode: session?.qualityMode,
          });
        }

        // Also include very recently joined sessions (<12s grace window while LiveKit connects)
        for (const session of activeSessions.values()) {
          if (
            session.meetingId === meetingId &&
            !livekitIdSet.has(session.userId) &&
            !isRecentlyLeft(meetingId, session.userId, now) &&
            now - session.joinedAt <= 12_000
          ) {
            participantsMap.set(session.userId, {
              userId: session.userId,
              displayName: session.displayName,
              role: session.userId === meeting.hostId ? 'host' : session.role,
              isFounder: Boolean(session.isFounder),
              isMuted: session.isMuted,
              cameraEnabled: session.cameraEnabled,
              isScreenSharing: session.isScreenSharing,
              qualityMode: session.qualityMode,
            });
          }
        }
      } else {
        // 2. WebRTC fallback mode: fresh in-memory heartbeat sessions
        for (const session of activeSessions.values()) {
          if (
            session.meetingId === meetingId &&
            !isRecentlyLeft(meetingId, session.userId, now) &&
            now - session.lastHeartbeatAt <= STALE_SESSION_TIMEOUT_MS
          ) {
            participantsMap.set(session.userId, {
              userId: session.userId,
              displayName: session.displayName,
              role: session.userId === meeting.hostId ? 'host' : session.role,
              isFounder: Boolean(session.isFounder),
              isMuted: session.isMuted,
              cameraEnabled: session.cameraEnabled,
              isScreenSharing: session.isScreenSharing,
              qualityMode: session.qualityMode,
            });
          }
        }

        // 3. Fallback to recently active PostgreSQL rows (recovers roster across server restarts)
        const dbActive = await listActiveMeetingParticipants(meetingId);
        const recentWindowMs = 120_000;
        for (const row of dbActive) {
          if (
            !participantsMap.has(row.userId) &&
            !isRecentlyLeft(meetingId, row.userId, now) &&
            now - row.joinedAt.getTime() <= recentWindowMs
          ) {
            participantsMap.set(row.userId, {
              userId: row.userId,
              displayName: row.displayName,
              role: row.userId === meeting.hostId ? 'host' : row.role,
              isFounder: false,
              isMuted: row.isMuted,
              cameraEnabled: row.cameraEnabled,
              isScreenSharing: false,
            });
          }
        }
      }

      const activeParticipantsRaw = Array.from(participantsMap.values());
      const activeUserIds = activeParticipantsRaw.map((p) => p.userId);
      const profileMap = await getProfilesByIds(activeUserIds);

      const activeParticipants = activeParticipantsRaw.map((p) => {
        const dbProf = profileMap.get(p.userId);
        const ctrl = getParticipantMediaControl(meetingId, p.userId);
        return {
          ...p,
          displayName:
            p.displayName && p.displayName !== 'Participant'
              ? p.displayName
              : dbProf?.displayName || p.displayName,
          avatarUrl: dbProf?.avatarUrl || null,
          defaultAvatar: dbProf?.defaultAvatar || null,
          emailVerified: Boolean(dbProf?.emailVerified),
          phoneVerified: Boolean(dbProf?.phoneVerified),
          isMuted: !ctrl.micAllowed ? true : p.isMuted,
          cameraEnabled: !ctrl.cameraAllowed ? false : p.cameraEnabled,
          isScreenSharing: ctrl.screenShareAllowed === false ? false : p.isScreenSharing,
          micAllowed: ctrl.micAllowed,
          cameraAllowed: ctrl.cameraAllowed,
          screenShareAllowed:
            typeof ctrl.screenShareAllowed === 'boolean' ? ctrl.screenShareAllowed : null,
          qualityMode: p.qualityMode || null,
        };
      });

      res.json({
        hostId: meeting.hostId,
        roomSettings: {
          isLocked: meeting.isLocked,
          isPrivate: meeting.isPrivate,
          allowChat: meeting.allowChat,
          allowScreenShare: meeting.allowScreenShare,
          status: meeting.status,
        },
        myMediaControl: getParticipantMediaControl(meetingId, uid),
        activeUserIds,
        livekitParticipantIds: livekitDetails ? livekitDetails.map((p) => p.identity) : null,
        participants: activeParticipants,
        source: livekitDetails ? ('livekit' as const) : ('heartbeat' as const),
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to inspect active sessions' });
    }
  });

  app.post('/api/meetings/:id/leave', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meetingId = req.params.id;
      const { historyId, durationSeconds } = (req.body || {}) as {
        historyId?: number;
        durationSeconds?: number;
      };

      const key = sessionKey(meetingId, uid);
      const existing = activeSessions.get(key);
      activeSessions.delete(key);
      recentlyLeftSessions.set(key, Date.now());

      const resolvedDuration =
        durationSeconds !== undefined
          ? durationSeconds
          : existing
            ? Math.max(0, Math.floor((Date.now() - existing.joinedAt) / 1000))
            : undefined;

      // Defensively evict departed user from LiveKit SFU so no ghost session lingers
      const roomNameToClean = existing?.roomName || (await getMeetingById(meetingId))?.roomName;
      if (roomNameToClean) {
        removeLiveKitParticipant(roomNameToClean, uid).catch(() => false);
      }

      await recordParticipantLeave({
        meetingId,
        userId: uid,
        historyId: historyId ?? existing?.historyId,
        durationSeconds: resolvedDuration,
      });
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to leave meeting' });
    }
  });

  app.patch('/api/meetings/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meeting = await getMeetingById(req.params.id);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      const session = activeSessions.get(sessionKey(meeting.id, uid));
      const isHost = meeting.hostId === uid;
      const isCoHost = session?.role === 'co_host';
      const { title, description, isPrivate, isLocked, allowChat, allowScreenShare, status } =
        req.body as {
          title?: string;
          description?: string;
          isPrivate?: boolean;
          isLocked?: boolean;
          allowChat?: boolean;
          allowScreenShare?: boolean;
          status?: string;
        };

      if (status === 'ended' && !isHost) {
        res.status(403).json({ error: 'Only the host can end the meeting for everyone.' });
        return;
      }
      if (!isHost && !isCoHost) {
        res.status(403).json({ error: 'Only the host or co-host can update meeting settings.' });
        return;
      }

      const updated = await updateMeeting(meeting.id, {
        ...(title !== undefined ? { title: title.slice(0, 140) } : {}),
        ...(description !== undefined ? { description: description.slice(0, 1000) } : {}),
        ...(isPrivate !== undefined ? { isPrivate: Boolean(isPrivate) } : {}),
        ...(isLocked !== undefined ? { isLocked: Boolean(isLocked) } : {}),
        ...(allowChat !== undefined ? { allowChat: Boolean(allowChat) } : {}),
        ...(allowScreenShare !== undefined ? { allowScreenShare: Boolean(allowScreenShare) } : {}),
        ...(status === 'ended' ? { status: 'ended', endedAt: new Date() } : {}),
      });
      if (status === 'ended') {
        participantMediaControls.delete(meeting.id);
      }
      res.json({ meeting: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update meeting' });
    }
  });

  app.post('/api/meetings/:id/remove-participant', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const meeting = await getMeetingById(req.params.id);
      if (!meeting || meeting.hostId !== uid) {
        res.status(403).json({ error: 'Only the meeting host can remove participants.' });
        return;
      }
      const { participantUserId } = req.body as { participantUserId?: string };
      if (!participantUserId || typeof participantUserId !== 'string') {
        res.status(400).json({ error: 'participantUserId is required.' });
        return;
      }
      if (participantUserId === uid) {
        res.status(400).json({ error: 'The host cannot remove themselves.' });
        return;
      }
      activeSessions.delete(sessionKey(meeting.id, participantUserId));
      participantMediaControls.get(meeting.id)?.delete(participantUserId);
      await removeLiveKitParticipant(meeting.roomName, participantUserId).catch(() => false);
      await recordParticipantLeave({ meetingId: meeting.id, userId: participantUserId });
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to remove participant' });
    }
  });

  app.post(
    '/api/meetings/:id/participant-media-control',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        if (!checkRateLimit(`media-ctrl:${uid}`, 60, 60_000)) {
          res.status(429).json({ error: 'Too many participant control requests. Please slow down.' });
          return;
        }
        const meeting = await getMeetingById(req.params.id);
        if (!meeting) {
          res.status(404).json({ error: 'Meeting not found.' });
          return;
        }
        if (meeting.status === 'ended') {
          res.status(400).json({ error: 'This meeting has already ended.' });
          return;
        }
        const callerSession = activeSessions.get(sessionKey(meeting.id, uid));
        const isHost = meeting.hostId === uid;
        const isCoHost = callerSession?.role === 'co_host';
        if (!isHost && !isCoHost) {
          res
            .status(403)
            .json({ error: 'Only the meeting host or co-host can manage participant media.' });
          return;
        }

        const {
          targetUserId,
          micAllowed,
          cameraAllowed,
          screenShareAllowed,
          muteNow,
          turnOffCameraNow,
          stopScreenShareNow,
        } = (req.body || {}) as {
          targetUserId?: string;
          micAllowed?: boolean;
          cameraAllowed?: boolean;
          screenShareAllowed?: boolean;
          muteNow?: boolean;
          turnOffCameraNow?: boolean;
          stopScreenShareNow?: boolean;
        };

        if (
          !targetUserId ||
          typeof targetUserId !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUserId)
        ) {
          res.status(400).json({ error: 'Valid targetUserId is required.' });
          return;
        }
        if (targetUserId === uid || targetUserId === meeting.hostId) {
          res.status(400).json({ error: 'Cannot restrict the host or yourself.' });
          return;
        }
        if (
          typeof micAllowed !== 'boolean' &&
          typeof cameraAllowed !== 'boolean' &&
          typeof screenShareAllowed !== 'boolean' &&
          muteNow !== true &&
          turnOffCameraNow !== true &&
          stopScreenShareNow !== true
        ) {
          res.status(400).json({ error: 'At least one media control action is required.' });
          return;
        }

        const now = Date.now();
        const shouldMuteNow = muteNow === true || micAllowed === false;
        const shouldTurnOffCameraNow = turnOffCameraNow === true || cameraAllowed === false;
        const shouldStopScreenNow = stopScreenShareNow === true || screenShareAllowed === false;

        const control = upsertParticipantMediaControl(meeting.id, targetUserId, (cur) => ({
          micAllowed: typeof micAllowed === 'boolean' ? micAllowed : cur.micAllowed,
          cameraAllowed: typeof cameraAllowed === 'boolean' ? cameraAllowed : cur.cameraAllowed,
          screenShareAllowed:
            typeof screenShareAllowed === 'boolean'
              ? screenShareAllowed
              : cur.screenShareAllowed,
          muteSeq: shouldMuteNow ? cur.muteSeq + 1 : cur.muteSeq,
          cameraOffSeq: shouldTurnOffCameraNow ? cur.cameraOffSeq + 1 : cur.cameraOffSeq,
          stopScreenShareSeq: shouldStopScreenNow
            ? cur.stopScreenShareSeq + 1
            : cur.stopScreenShareSeq,
          updatedAt: now,
        }));

        const targetSession = activeSessions.get(sessionKey(meeting.id, targetUserId));
        if (targetSession) {
          if (shouldMuteNow) targetSession.isMuted = true;
          if (shouldTurnOffCameraNow) targetSession.cameraEnabled = false;
          if (shouldStopScreenNow) targetSession.isScreenSharing = false;
        }

        // Immediately enforce server-side SFU muting when LiveKit is active
        const lkOps: Promise<unknown>[] = [];
        if (shouldMuteNow) {
          lkOps.push(muteLiveKitParticipantTrack(meeting.roomName, targetUserId, 'audio'));
        }
        if (shouldTurnOffCameraNow) {
          lkOps.push(muteLiveKitParticipantTrack(meeting.roomName, targetUserId, 'video'));
        }
        if (shouldStopScreenNow) {
          lkOps.push(muteLiveKitParticipantTrack(meeting.roomName, targetUserId, 'screen'));
        }
        if (lkOps.length > 0) {
          await Promise.allSettled(lkOps);
        }

        res.json({ ok: true, control });
      } catch (error: unknown) {
        res.status(500).json({
          error:
            error instanceof Error ? error.message : 'Failed to update participant media control',
        });
      }
    }
  );

  app.post('/api/meetings/:id/transfer-host', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`transfer-host:${uid}`, 10, 60_000)) {
        res.status(429).json({ error: 'Too many host transfer requests. Please wait a moment.' });
        return;
      }
      const meeting = await getMeetingById(req.params.id);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (meeting.hostId !== uid) {
        res.status(403).json({ error: 'Only the current meeting host can transfer the host role.' });
        return;
      }
      if (meeting.status === 'ended') {
        res.status(400).json({ error: 'Cannot transfer host role on an ended meeting.' });
        return;
      }
      const { newHostUserId } = req.body as { newHostUserId?: string };
      if (!newHostUserId || typeof newHostUserId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(newHostUserId)) {
        res.status(400).json({ error: 'A valid target participant ID is required.' });
        return;
      }
      if (newHostUserId === uid) {
        res.status(400).json({ error: 'You are already the host of this meeting.' });
        return;
      }

      const targetMember = await isUserMeetingMember(meeting.id, newHostUserId);
      if (!targetMember) {
        res.status(400).json({ error: 'The selected user must be a participant in this meeting.' });
        return;
      }

      const updated = await transferMeetingHost(meeting.id, uid, newHostUserId);
      if (!updated) {
        res.status(403).json({ error: 'Unable to transfer host role.' });
        return;
      }

      // Sync in-memory active session roles immediately
      const prevSession = activeSessions.get(sessionKey(meeting.id, uid));
      if (prevSession) prevSession.role = 'participant';
      const nextSession = activeSessions.get(sessionKey(meeting.id, newHostUserId));
      if (nextSession) nextSession.role = 'host';

      res.json({ meeting: updated, newHostId: newHostUserId });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to transfer host role',
      });
    }
  });

  // Archive chat messages to PostgreSQL
  app.get('/api/meetings/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await isUserMeetingMember(req.params.id, req.user!.uid);
      if (!allowed) {
        res.status(403).json({ error: 'Access denied to meeting messages.' });
        return;
      }
      const list = await listMeetingMessages(req.params.id);
      res.json({ messages: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch messages' });
    }
  });

  app.post('/api/meetings/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const allowed = await isUserMeetingMember(req.params.id, uid);
      if (!allowed) {
        res.status(403).json({ error: 'Join the meeting before posting messages.' });
        return;
      }
      const { message, senderName, messageType } = req.body as {
        message?: string;
        senderName?: string;
        messageType?: string;
      };
      if (!message || !message.trim()) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      const saved = await saveMessageToDb({
        meetingId: req.params.id,
        senderId: uid,
        senderName: (senderName || req.user!.name || 'Participant').slice(0, 80),
        message: message.trim().slice(0, 2000),
        messageType: messageType || 'text',
      });
      res.status(201).json({ message: saved });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save message' });
    }
  });

  // Scheduled Meetings & Invitations
  app.get('/api/schedules', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await listScheduledMeetings(req.user!.uid, req.user!.email);
      res.json({ schedules: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load schedules' });
    }
  });

  app.post('/api/schedules', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@meetup.local`;
      const profile = await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);

      const {
        title,
        description,
        scheduledAt,
        duration,
        timezone,
        recurringRule,
        reminderMinutesBefore,
        isPrivate,
        passcode,
        inviteEmails,
      } = req.body as {
        title?: string;
        description?: string;
        scheduledAt?: string;
        duration?: number;
        timezone?: string;
        recurringRule?: string;
        reminderMinutesBefore?: number;
        isPrivate?: boolean;
        passcode?: string;
        inviteEmails?: string[];
      };

      if (!title || !title.trim() || !scheduledAt) {
        res.status(400).json({ error: 'Title and scheduled date/time are required.' });
        return;
      }

      const parsedDate = new Date(scheduledAt);
      if (Number.isNaN(parsedDate.getTime())) {
        res.status(400).json({ error: 'Invalid scheduled date/time.' });
        return;
      }

      const safeDuration = Math.min(480, Math.max(15, Number(duration) || 60));
      const safeTimezone = (timezone || 'UTC').slice(0, 64);
      const safeReminderMinutes = Math.min(60, Math.max(5, Number(reminderMinutesBefore) || 15));

      const meeting = await createMeeting({
        hostId: uid,
        title: title.trim().slice(0, 140),
        description: (description || '').trim().slice(0, 1000),
        isPrivate: Boolean(isPrivate),
        passwordHash: passcode && passcode.trim() ? hashPasscode(passcode.trim()) : null,
        status: 'scheduled',
      });

      const schedule = await createScheduledMeeting({
        hostId: uid,
        meetingId: meeting.id,
        title: meeting.title,
        description: meeting.description,
        scheduledAt: parsedDate,
        duration: safeDuration,
        timezone: safeTimezone,
        recurringRule: ['none', 'daily', 'weekly', 'monthly'].includes(recurringRule || '')
          ? (recurringRule as string)
          : 'none',
        reminderMinutesBefore: safeReminderMinutes,
      });

      const appBaseUrl = getPublicAppBaseUrl(req);
      const joinUrl = `${appBaseUrl}/?join=${meeting.meetingCode}`;

      const invitationResults: Array<{
        email: string;
        status: string;
        sent: boolean;
        accepted: boolean;
        duplicate: boolean;
        inAppDelivered: boolean;
        testingDomainRestricted: boolean;
        providerEmailId: string | null;
        emailLogId: string | null;
        errorCode: string | null;
        errorMessage: string | null;
        joinUrl: string;
        mailtoUrl: string;
        note: string;
      }> = [];

      const rawEmails = Array.isArray(inviteEmails) ? inviteEmails : [];
      const invalidEmails: string[] = [];
      const uniqueEmails: string[] = [];
      const seenEmails = new Set<string>();
      for (const candidate of rawEmails) {
        if (typeof candidate !== 'string') continue;
        const trimmed = candidate.trim().toLowerCase();
        if (!trimmed) continue;
        if (!isValidEmailAddress(trimmed)) {
          invalidEmails.push(trimmed);
          continue;
        }
        if (!seenEmails.has(trimmed)) {
          seenEmails.add(trimmed);
          uniqueEmails.push(trimmed);
        }
      }
      const cappedEmails = uniqueEmails.slice(0, 25);

      for (const recipientEmail of cappedEmails) {
        const delivery = await sendMeetingInvitationEmail({
          to: recipientEmail,
          senderName: profile.fullName,
          meetingId: meeting.id,
          scheduleId: schedule.id,
          triggeredByUserId: uid,
          meetingTitle: meeting.title,
          meetingCode: meeting.meetingCode,
          joinUrl,
          scheduledAt: parsedDate,
          timezone: safeTimezone,
          durationMinutes: safeDuration,
          description: meeting.description,
          idempotencyKey: `schedule-invite:${schedule.id}:${recipientEmail}`,
        });

        const recipientProfile = await findProfileByEmail(recipientEmail);
        let inAppDelivered = false;
        if (recipientProfile) {
          await createNotification({
            userId: recipientProfile.id,
            title: `Meeting invite: ${meeting.title}`,
            message: `${profile.fullName} invited you to "${meeting.title}" on ${parsedDate.toLocaleString()} (ID: ${meeting.meetingCode}).`,
            notificationType: 'invite',
          }).catch(() => {});
          inAppDelivered = true;
        }

        const finalStatus = delivery.accepted
          ? delivery.status
          : inAppDelivered
            ? 'in_app'
            : delivery.status;

        await createInvitation({
          meetingId: meeting.id,
          senderId: uid,
          recipientEmail,
          invitationStatus: finalStatus,
          providerEmailId: delivery.providerEmailId,
          emailLogId: delivery.emailLogId,
        });

        const enrichedNote =
          inAppDelivered && !delivery.accepted
            ? `Sent in MeetUp. Email not sent: ${delivery.errorMessage || delivery.note}`
            : inAppDelivered && delivery.accepted
              ? `${delivery.note} Also delivered in MeetUp.`
              : delivery.note;

        invitationResults.push({
          email: recipientEmail,
          status: finalStatus,
          sent: delivery.accepted,
          accepted: delivery.accepted,
          duplicate: delivery.duplicate,
          inAppDelivered,
          testingDomainRestricted: delivery.testingDomainRestricted,
          providerEmailId: delivery.providerEmailId,
          emailLogId: delivery.emailLogId,
          errorCode: delivery.errorCode,
          errorMessage: delivery.errorMessage,
          joinUrl: delivery.joinUrl,
          mailtoUrl: delivery.mailtoUrl,
          note: enrichedNote,
        });
      }

      // Send host scheduling confirmation email if enabled in user settings and host has a real email
      let hostConfirmation: {
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorCode: string | null;
        errorMessage: string | null;
      } | null = null;

      const hostData = await getProfileWithSettings(uid);
      const hostWantsEmail =
        (hostData.settings?.notificationPreferences as { emailInvites?: boolean } | undefined)
          ?.emailInvites !== false;
      if (hostWantsEmail && isValidEmailAddress(email) && !email.endsWith('@meetup.local')) {
        const confirmRes = await sendScheduledConfirmationEmail({
          to: email,
          hostName: profile.fullName,
          meetingId: meeting.id,
          scheduleId: schedule.id,
          triggeredByUserId: uid,
          meetingTitle: meeting.title,
          meetingCode: meeting.meetingCode,
          joinUrl,
          scheduledAt: parsedDate,
          timezone: safeTimezone,
          durationMinutes: safeDuration,
          inviteeCount: cappedEmails.length,
          description: meeting.description,
        }).catch(() => null);

        if (confirmRes) {
          hostConfirmation = {
            accepted: confirmRes.accepted,
            status: confirmRes.status,
            providerEmailId: confirmRes.providerEmailId,
            errorCode: confirmRes.errorCode,
            errorMessage: confirmRes.errorMessage,
          };
        }
      }

      await createNotification({
        userId: uid,
        title: 'Meeting scheduled',
        message: `"${meeting.title}" scheduled for ${parsedDate.toLocaleString()} (ID: ${meeting.meetingCode}).`,
        notificationType: 'reminder',
      });

      res.status(201).json({
        schedule: {
          ...schedule,
          meetingCode: meeting.meetingCode,
          roomName: meeting.roomName,
          isPrivate: meeting.isPrivate,
          status: meeting.status,
          hostName: profile.fullName,
        },
        meeting,
        invitations: invitationResults,
        invalidEmails,
        hostConfirmation,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to schedule meeting' });
    }
  });

  app.put('/api/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const existingRow = await getScheduledMeetingById(req.params.id, uid);
      if (!existingRow) {
        res.status(404).json({ error: 'Scheduled meeting not found.' });
        return;
      }

      const {
        title,
        description,
        scheduledAt,
        duration,
        timezone,
        recurringRule,
        reminderMinutesBefore,
      } = req.body as {
        title?: string;
        description?: string;
        scheduledAt?: string;
        duration?: number;
        timezone?: string;
        recurringRule?: string;
        reminderMinutesBefore?: number;
      };

      const nextScheduledAt = scheduledAt ? new Date(scheduledAt) : undefined;
      if (nextScheduledAt && Number.isNaN(nextScheduledAt.getTime())) {
        res.status(400).json({ error: 'Invalid scheduled date/time.' });
        return;
      }

      const timeChanged =
        Boolean(nextScheduledAt) &&
        nextScheduledAt!.getTime() !== existingRow.schedule.scheduledAt.getTime();

      const updated = await updateScheduledMeeting(req.params.id, uid, {
        ...(title !== undefined ? { title: title.trim().slice(0, 140) } : {}),
        ...(description !== undefined ? { description: description.trim().slice(0, 1000) } : {}),
        ...(nextScheduledAt ? { scheduledAt: nextScheduledAt } : {}),
        ...(duration !== undefined ? { duration: Math.min(480, Math.max(15, Number(duration))) } : {}),
        ...(timezone !== undefined ? { timezone: timezone.slice(0, 64) } : {}),
        ...(recurringRule !== undefined ? { recurringRule } : {}),
        ...(reminderMinutesBefore !== undefined
          ? { reminderMinutesBefore: Math.min(60, Math.max(5, Number(reminderMinutesBefore))) }
          : {}),
        // Reset reminder lock if meeting moved to a new future time
        ...(timeChanged && nextScheduledAt!.getTime() > Date.now() ? { reminderSentAt: null } : {}),
      });

      if (!updated) {
        res.status(404).json({ error: 'Scheduled meeting not found.' });
        return;
      }

      if (title !== undefined || description !== undefined) {
        await updateMeeting(existingRow.schedule.meetingId, {
          ...(title !== undefined ? { title: updated.title } : {}),
          ...(description !== undefined ? { description: updated.description } : {}),
        }).catch(() => {});
      }

      // Notify invited participants when time, timezone, duration, or title changes
      const inviteRows = await listMeetingInvitations(existingRow.schedule.meetingId);
      const uniqueRecipients = Array.from(
        new Set(inviteRows.map((inv) => inv.recipientEmail.trim().toLowerCase()).filter(isValidEmailAddress))
      );

      const appBaseUrl = getPublicAppBaseUrl(req);
      const joinUrl = `${appBaseUrl}/?join=${existingRow.meetingCode}`;
      const rescheduleNotifications: Array<{
        email: string;
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorMessage: string | null;
      }> = [];

      for (const recipientEmail of uniqueRecipients) {
        const emailRes = await sendMeetingRescheduledEmail({
          to: recipientEmail,
          hostName: existingRow.hostName,
          meetingId: existingRow.schedule.meetingId,
          scheduleId: updated.id,
          triggeredByUserId: uid,
          meetingTitle: updated.title,
          meetingCode: existingRow.meetingCode,
          joinUrl,
          previousScheduledAt: existingRow.schedule.scheduledAt,
          newScheduledAt: updated.scheduledAt,
          timezone: updated.timezone,
          durationMinutes: updated.duration,
          description: updated.description,
        }).catch(() => null);

        if (emailRes) {
          rescheduleNotifications.push({
            email: recipientEmail,
            accepted: emailRes.accepted,
            status: emailRes.status,
            providerEmailId: emailRes.providerEmailId,
            errorMessage: emailRes.errorMessage,
          });
        }

        const recipientProfile = await findProfileByEmail(recipientEmail);
        if (recipientProfile) {
          await createNotification({
            userId: recipientProfile.id,
            title: `Meeting rescheduled: ${updated.title}`,
            message: `${existingRow.hostName} updated "${updated.title}" to ${updated.scheduledAt.toLocaleString()} (ID: ${existingRow.meetingCode}).`,
            notificationType: 'reminder',
          }).catch(() => {});
        }
      }

      res.json({ schedule: updated, notifications: rescheduleNotifications });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update schedule' });
    }
  });

  app.delete('/api/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const existingRow = await getScheduledMeetingById(req.params.id, uid);
      if (!existingRow) {
        res.status(404).json({ error: 'Scheduled meeting not found.' });
        return;
      }

      const inviteRows = await listMeetingInvitations(existingRow.schedule.meetingId);
      const uniqueRecipients = Array.from(
        new Set(inviteRows.map((inv) => inv.recipientEmail.trim().toLowerCase()).filter(isValidEmailAddress))
      );

      const cancelNotifications: Array<{
        email: string;
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorMessage: string | null;
      }> = [];

      for (const recipientEmail of uniqueRecipients) {
        const emailRes = await sendMeetingCanceledEmail({
          to: recipientEmail,
          hostName: existingRow.hostName,
          meetingId: existingRow.schedule.meetingId,
          scheduleId: existingRow.schedule.id,
          triggeredByUserId: uid,
          meetingTitle: existingRow.schedule.title,
          meetingCode: existingRow.meetingCode,
          scheduledAt: existingRow.schedule.scheduledAt,
          timezone: existingRow.schedule.timezone,
        }).catch(() => null);

        if (emailRes) {
          cancelNotifications.push({
            email: recipientEmail,
            accepted: emailRes.accepted,
            status: emailRes.status,
            providerEmailId: emailRes.providerEmailId,
            errorMessage: emailRes.errorMessage,
          });
        }

        const recipientProfile = await findProfileByEmail(recipientEmail);
        if (recipientProfile) {
          await createNotification({
            userId: recipientProfile.id,
            title: `Meeting canceled: ${existingRow.schedule.title}`,
            message: `${existingRow.hostName} canceled "${existingRow.schedule.title}" originally scheduled for ${existingRow.schedule.scheduledAt.toLocaleString()}.`,
            notificationType: 'system',
          }).catch(() => {});
        }
      }

      const deleted = await deleteScheduledMeeting(req.params.id, uid);
      if (!deleted) {
        res.status(404).json({ error: 'Scheduled meeting not found.' });
        return;
      }

      // Mark underlying scheduled meeting ended so no future reminders can ever trigger for it
      await updateMeeting(existingRow.schedule.meetingId, {
        status: 'ended',
        endedAt: new Date(),
      }).catch(() => {});

      res.json({ ok: true, notifications: cancelNotifications });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to cancel schedule' });
    }
  });

  // Standalone invitations endpoint (requires legitimate meeting access + rate limiting + duplicate prevention)
  app.post('/api/meetings/:id/invitations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`invite:${uid}`, 20, 60_000)) {
        res.status(429).json({ error: 'Invitation rate limit reached. Try again shortly.' });
        return;
      }
      const meeting = await getMeetingById(req.params.id);
      if (!meeting) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      const allowed = await isUserMeetingMember(meeting.id, uid);
      if (!allowed) {
        res.status(403).json({ error: 'Only meeting hosts or participants can send invitations.' });
        return;
      }
      const { recipientEmail, idempotencyKey } = req.body as {
        recipientEmail?: string;
        idempotencyKey?: string;
      };
      if (!isValidEmailAddress(recipientEmail)) {
        res.status(400).json({ error: 'Enter a valid recipient email address.' });
        return;
      }

      const normalizedRecipient = recipientEmail.trim().toLowerCase();
      const appBaseUrl = getPublicAppBaseUrl(req);
      const joinUrl = `${appBaseUrl}/?join=${meeting.meetingCode}`;
      const senderName = req.user!.name || 'MeetUp Host';

      const delivery = await sendMeetingInvitationEmail({
        to: normalizedRecipient,
        senderName,
        meetingId: meeting.id,
        triggeredByUserId: uid,
        meetingTitle: meeting.title,
        meetingCode: meeting.meetingCode,
        joinUrl,
        description: meeting.description,
        ...(typeof idempotencyKey === 'string' && idempotencyKey.trim()
          ? { idempotencyKey: `manual-invite:${meeting.id}:${idempotencyKey.trim().slice(0, 80)}` }
          : {}),
      });

      const recipientProfile = await findProfileByEmail(normalizedRecipient);
      let inAppDelivered = false;
      if (recipientProfile && !delivery.duplicate) {
        await createNotification({
          userId: recipientProfile.id,
          title: `Meeting invite: ${meeting.title}`,
          message: `${senderName} invited you to join "${meeting.title}" now (ID: ${meeting.meetingCode}).`,
          notificationType: 'invite',
        }).catch(() => {});
        inAppDelivered = true;
      } else if (recipientProfile) {
        inAppDelivered = true;
      }

      const finalStatus = delivery.accepted
        ? delivery.status
        : inAppDelivered
          ? 'in_app'
          : delivery.status;

      const record = await createInvitation({
        meetingId: meeting.id,
        senderId: uid,
        recipientEmail: normalizedRecipient,
        invitationStatus: finalStatus,
        providerEmailId: delivery.providerEmailId,
        emailLogId: delivery.emailLogId,
      });

      const enrichedNote =
        delivery.duplicate
          ? 'Invitation already accepted moments ago (duplicate prevented).'
          : inAppDelivered && !delivery.accepted
            ? `Sent in MeetUp. Email not sent: ${delivery.errorMessage || delivery.note}`
            : inAppDelivered && delivery.accepted
              ? `${delivery.note} Also delivered in MeetUp.`
              : delivery.note;

      res.status(201).json({
        invitation: record,
        delivery: {
          sent: delivery.accepted,
          accepted: delivery.accepted,
          duplicate: delivery.duplicate,
          status: finalStatus,
          providerEmailId: delivery.providerEmailId,
          emailLogId: delivery.emailLogId,
          errorCode: delivery.errorCode,
          errorMessage: delivery.errorMessage,
          testingDomain: delivery.testingDomain,
          testingDomainRestricted: delivery.testingDomainRestricted,
          inAppDelivered,
          joinUrl: delivery.joinUrl,
          mailtoUrl: delivery.mailtoUrl,
          note: enrichedNote,
        },
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to send invitation' });
    }
  });

  app.get('/api/meetings/:id/invitations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await isUserMeetingMember(req.params.id, req.user!.uid);
      if (!allowed) {
        res.status(403).json({ error: 'Access denied to meeting invitations.' });
        return;
      }
      const list = await listMeetingInvitations(req.params.id);
      res.json({ invitations: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch invitations' });
    }
  });

  // Meeting History & Feedback
  app.get('/api/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await listUserMeetingHistory(req.user!.uid);
      res.json({ history: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load history' });
    }
  });

  app.post('/api/history/:id/feedback', requireAuth, async (req: AuthRequest, res) => {
    try {
      const historyId = Number(req.params.id);
      const { rating, comment } = req.body as { rating?: number; comment?: string };
      if (!historyId || !rating || rating < 1 || rating > 5) {
        res.status(400).json({ error: 'Provide a rating between 1 and 5.' });
        return;
      }
      const updated = await saveMeetingFeedback(historyId, req.user!.uid, rating, comment || '');
      res.json({ history: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save feedback' });
    }
  });

  // Recordings (LiveKit Egress cloud recording + Built-in browser session recording)
  app.get('/api/recordings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await listUserRecordings(req.user!.uid);
      const normalized = list.map((rec) => ({
        ...rec,
        recordingUrl:
          rec.recordingUrl ||
          (SAFE_RECORDING_FILENAME_RE.test(rec.storagePath || '')
            ? `/api/recordings/${rec.id}/media`
            : null),
      }));
      res.json({
        recordings: normalized,
        egressConfigured: getIntegrationsStatus().livekit.configured,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load recordings' });
    }
  });

  app.post(
    '/api/recordings/upload',
    requireAuth,
    express.raw({
      type: ['video/webm', 'video/mp4', 'application/octet-stream'],
      limit: MAX_RECORDING_BYTES,
    }),
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        const meetingId = String(req.header('x-meeting-id') || req.query.meetingId || '').trim();
        const rawDuration = Number(req.header('x-recording-duration') || req.query.duration || 0);
        const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(86400, Math.round(rawDuration)) : 1;

        if (!meetingId) {
          res.status(400).json({ error: 'meetingId is required to save a recording.' });
          return;
        }

        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
          res.status(404).json({ error: 'Meeting not found.' });
          return;
        }

        const allowed = await isUserMeetingMember(meeting.id, uid);
        if (!allowed) {
          res.status(403).json({ error: 'Only meeting participants can save session recordings.' });
          return;
        }

        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (bodyBuf.length < 32) {
          res.status(400).json({ error: 'Recording file is empty or too short.' });
          return;
        }
        if (bodyBuf.length > MAX_RECORDING_BYTES) {
          res.status(413).json({ error: 'Recording exceeds the 100 MB upload limit.' });
          return;
        }

        const detected = detectValidatedVideoType(bodyBuf);
        if (!detected) {
          res.status(400).json({ error: 'Unsupported recording format. Only WebM and MP4 videos are accepted.' });
          return;
        }

        const filename = `${safeUidPrefix(uid)}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${detected.ext}`;
        const destPath = path.resolve(RECORDING_UPLOAD_DIR, filename);
        if (!destPath.startsWith(`${RECORDING_UPLOAD_DIR}${path.sep}`)) {
          res.status(400).json({ error: 'Invalid recording destination path.' });
          return;
        }

        fs.mkdirSync(RECORDING_UPLOAD_DIR, { recursive: true });
        fs.writeFileSync(destPath, bodyBuf);

        const rawTitle = String(req.header('x-recording-title') || '').trim();
        const safeTitle = (rawTitle || `${meeting.title} Recording`).slice(0, 140);

        const record = await createRecordingRecord({
          meetingId: meeting.id,
          hostId: uid,
          title: safeTitle,
          storagePath: filename,
          duration,
          status: 'ready',
        });

        await createNotification({
          userId: uid,
          title: 'Recording ready',
          message: `"${safeTitle}" (${duration}s) was saved to your Recordings library.`,
          notificationType: 'recording',
        }).catch(() => {});

        res.status(201).json({
          recording: {
            ...record,
            meetingTitle: meeting.title,
            meetingCode: meeting.meetingCode,
            recordingUrl: `/api/recordings/${record.id}/media`,
          },
        });
      } catch (error: unknown) {
        console.error('Recording upload error:', error);
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Failed to save recording',
        });
      }
    }
  );

  app.get('/api/recordings/:id/media', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const rec = await getRecordingById(req.params.id);
      if (!rec) {
        res.status(404).json({ error: 'Recording not found.' });
        return;
      }

      const allowed = rec.hostId === uid || (await isUserMeetingMember(rec.meetingId, uid));
      if (!allowed) {
        res.status(403).json({ error: 'Access denied to this recording.' });
        return;
      }

      if (!rec.storagePath || !SAFE_RECORDING_FILENAME_RE.test(rec.storagePath)) {
        res.status(404).json({ error: 'Recording media file is not stored locally.' });
        return;
      }

      const resolved = path.resolve(RECORDING_UPLOAD_DIR, rec.storagePath);
      if (!resolved.startsWith(`${RECORDING_UPLOAD_DIR}${path.sep}`) || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Recording file not found on server.' });
        return;
      }

      const stat = fs.statSync(resolved);
      const mimeType = rec.storagePath.endsWith('.mp4') ? 'video/mp4' : 'video/webm';
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
          if (start >= 0 && start <= end && start < stat.size) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', String(end - start + 1));
            fs.createReadStream(resolved, { start, end }).pipe(res);
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(stat.size));
      fs.createReadStream(resolved).pipe(res);
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to stream recording',
      });
    }
  });

  app.post('/api/recordings/start', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const { meetingId } = req.body as { meetingId?: string };
      if (!meetingId) {
        res.status(400).json({ error: 'meetingId is required.' });
        return;
      }
      const meeting = await getMeetingById(meetingId);
      if (!meeting || meeting.hostId !== uid) {
        res.status(403).json({ error: 'Only the host can start server-side meeting recording.' });
        return;
      }

      const egress = await startLiveKitRecording(meeting.roomName);
      if (!egress.supported) {
        res.status(503).json({
          error: egress.reason,
          egressConfigured: false,
        });
        return;
      }

      const record = await createRecordingRecord({
        meetingId: meeting.id,
        hostId: uid,
        egressId: egress.egressId,
        title: `${meeting.title} Recording`,
        storagePath: egress.storagePath,
        status: 'recording',
      });

      res.status(201).json({ recording: record });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to start LiveKit Egress recording',
      });
    }
  });

  app.post('/api/recordings/:egressId/stop', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rec = await getRecordingByEgressId(req.params.egressId);
      if (!rec || rec.hostId !== req.user!.uid) {
        res.status(403).json({ error: 'Only the recording host can stop this recording.' });
        return;
      }
      const ok = await stopLiveKitRecording(req.params.egressId);
      res.json({ ok });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to stop recording' });
    }
  });

  app.delete('/api/recordings/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const deleted = await deleteRecordingRecord(req.params.id, req.user!.uid);
      if (!deleted) {
        res.status(404).json({ error: 'Recording not found.' });
        return;
      }
      removeConfinedRecordingFile(deleted.storagePath);
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete recording' });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      await syncPendingInvitationsToNotifications(req.user!.uid, req.user!.email);
      const list = await listUserNotifications(req.user!.uid);
      res.json({ notifications: list });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load notifications' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await markAllNotificationsRead(req.user!.uid);
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update notifications' });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid notification ID' });
        return;
      }
      await markNotificationRead(req.user!.uid, id);
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to mark notification as read' });
    }
  });

  app.delete('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      await clearAllNotifications(req.user!.uid);
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to clear notifications' });
    }
  });

  app.delete('/api/notifications/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid notification ID' });
        return;
      }
      await deleteNotification(req.user!.uid, id);
      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete notification' });
    }
  });

  // Gemini AI Routes (Server-Side Only)
  app.post('/api/ai/summary', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`ai-summary:${uid}`, 15, 60_000)) {
        res.status(429).json({ error: 'AI rate limit reached. Please wait a minute.' });
        return;
      }
      const { meetingId, meetingTitle, transcript, chatHistory, manualNotes } = req.body as {
        meetingId?: string;
        meetingTitle?: string;
        transcript?: string;
        chatHistory?: Array<{ senderName: string; message: string }>;
        manualNotes?: string;
      };

      let resolvedChat = chatHistory || [];
      if (meetingId && resolvedChat.length === 0) {
        const allowed = await isUserMeetingMember(meetingId, uid);
        if (allowed) {
          const dbMessages = await listMeetingMessages(meetingId);
          resolvedChat = dbMessages.map((m) => ({
            senderName: m.senderName,
            message: m.message,
          }));
        }
      }

      const cleanTranscript = (transcript || '').trim();
      const cleanNotes = (manualNotes || '').trim();
      if (!cleanTranscript && resolvedChat.length === 0 && !cleanNotes) {
        res.status(400).json({
          error:
            'Add meeting notes, enable live captions, or send chat messages before generating an AI summary.',
        });
        return;
      }

      const summary = await generateMeetingSummary({
        meetingTitle: meetingTitle || 'MeetUp Session',
        transcript: cleanTranscript,
        chatHistory: resolvedChat,
        manualNotes: cleanNotes,
      });

      if (meetingId) {
        await saveMeetingSummary(meetingId, uid, summary as unknown as Record<string, unknown>);
      }

      res.json({ summary });
    } catch (error: unknown) {
      console.error('AI summary error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to generate AI meeting summary.',
      });
    }
  });

  app.post('/api/ai/tts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`ai-tts:${uid}`, 15, 60_000)) {
        res.status(429).json({ error: 'TTS rate limit reached. Please wait a minute.' });
        return;
      }
      const { title, script, mode, voiceName } = req.body as {
        title?: string;
        script?: string;
        mode?: 'single' | 'dual';
        voiceName?: string;
      };

      if (!script || !script.trim()) {
        res.status(400).json({ error: 'Summary text is required for spoken recap.' });
        return;
      }

      const audio = await generateSpokenRecap({
        title: title || 'Meet-Up Recap',
        script,
        mode: mode === 'dual' ? 'dual' : 'single',
        voiceName,
      });

      res.json(audio);
    } catch (error: unknown) {
      console.error('AI TTS error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to generate spoken recap.',
      });
    }
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`ai-chat:${uid}`, 30, 60_000)) {
        res.status(429).json({ error: 'Chat rate limit reached. Please wait a minute.' });
        return;
      }

      const { history, message, rolePreset, speedMode, workspaceContext } = req.body as {
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        message?: string;
        rolePreset?: AssistantRolePreset;
        speedMode?: AssistantSpeedMode;
        workspaceContext?: {
          personalMeetingCode?: string;
          personalMeetingLink?: string;
          upcomingMeetings?: Array<{
            title?: string;
            scheduledAt?: string;
            startTime?: string;
            meetingCode?: string;
          }>;
        };
      };

      if (!message || !message.trim()) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const sanitizedContext = workspaceContext
        ? {
            personalMeetingCode:
              typeof workspaceContext.personalMeetingCode === 'string'
                ? workspaceContext.personalMeetingCode.trim().slice(0, 64)
                : undefined,
            personalMeetingLink:
              typeof workspaceContext.personalMeetingLink === 'string'
                ? workspaceContext.personalMeetingLink.trim().slice(0, 300)
                : undefined,
            upcomingMeetings: Array.isArray(workspaceContext.upcomingMeetings)
              ? workspaceContext.upcomingMeetings
                  .slice(0, 5)
                  .filter((m) => m && typeof m.title === 'string')
                  .map((m) => ({
                    title: String(m.title || '').slice(0, 140),
                    scheduledAt: String(m.scheduledAt || m.startTime || '').slice(0, 80),
                    meetingCode: m.meetingCode ? String(m.meetingCode).slice(0, 64) : undefined,
                  }))
              : undefined,
          }
        : undefined;

      const result = await sendAssistantChatMessage({
        history: Array.isArray(history) ? history : [],
        message,
        rolePreset,
        speedMode,
        userName: req.user?.name,
        workspaceContext: sanitizedContext,
      });

      res.json({ reply: result.reply });
    } catch (error: unknown) {
      console.error('MeetUp AI chat error:', error);
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'Failed to get response from MeetUp AI Assistant.',
      });
    }
  });

  // Public Contact Inquiry Endpoint (rate-limited, validated, notifies configured internal support inbox only)
  app.post('/api/contact', async (req, res) => {
    const clientIp =
      (req.get('x-forwarded-for') || req.ip || 'unknown').split(',')[0].trim() || 'unknown';
    if (!checkRateLimit(`contact:${clientIp}`, 5, 10 * 60_000)) {
      res.status(429).json({
        error: 'Too many messages submitted recently. Please wait a few minutes and try again.',
      });
      return;
    }

    const { name, email, topic, message } = (req.body || {}) as {
      name?: string;
      email?: string;
      topic?: string;
      message?: string;
    };

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 60) : 'General Question';
    const cleanMessage = typeof message === 'string' ? message.trim() : '';

    if (cleanName.length < 1 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please provide a valid name (1–80 characters).' });
      return;
    }
    if (!isValidEmailAddress(cleanEmail) || cleanEmail.length > 120) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (cleanMessage.length < 10 || cleanMessage.length > 2000) {
      res.status(400).json({ error: 'Message must be between 10 and 2000 characters.' });
      return;
    }

    const referenceId = `MU-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    console.info(
      `[Contact Inquiry ${referenceId}] topic="${cleanTopic}" length=${cleanMessage.length}`
    );

    // Notify internal support/admin inbox via Resend (never relays to arbitrary external addresses)
    const emailOutcome = await sendContactInquiryNotification({
      referenceId,
      senderName: cleanName,
      senderEmail: cleanEmail,
      topic: cleanTopic,
      message: cleanMessage,
    }).catch(() => null);

    res.status(201).json({
      ok: true,
      referenceId,
      emailQueued: Boolean(emailOutcome?.accepted),
    });
  });

  // Administrator-Only Email Diagnostics, Testing & Delivery Monitoring APIs
  app.get('/api/admin/email/status', requireAdmin, (req: AuthRequest, res) => {
    const summary = getResendConfigSummary();
    const baseUrl = getPublicAppBaseUrl(req);
    res.json({
      ...summary,
      webhookEndpoint: `${baseUrl}/api/webhooks/resend`,
      authEmailsProvider: 'Firebase Authentication (built-in email verification & password reset)',
      supportedWebhookEvents: [
        'email.sent',
        'email.delivered',
        'email.delivery_delayed',
        'email.bounced',
        'email.complained',
        'email.failed',
        'email.suppressed',
      ],
    });
  });

  app.post('/api/admin/email/test', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`admin-email-test:${uid}`, 10, 5 * 60_000)) {
        res.status(429).json({
          error: 'Test email rate limit reached. Wait a few minutes before sending another diagnostic test.',
        });
        return;
      }

      const { recipientEmail } = (req.body || {}) as { recipientEmail?: string };
      if (!isValidEmailAddress(recipientEmail)) {
        res.status(400).json({ error: 'Please enter a valid permitted test recipient email address.' });
        return;
      }

      const result = await sendAdminTestEmail({
        to: recipientEmail.trim().toLowerCase(),
        triggeredByUserId: uid,
        triggeredByEmail: req.user!.email || uid,
      });

      const httpStatus = result.accepted
        ? 200
        : result.errorCode === 'MISSING_API_KEY'
          ? 503
          : result.errorCode === 'RATE_LIMIT_EXCEEDED'
            ? 429
            : 400;

      res.status(httpStatus).json({
        result,
        config: getResendConfigSummary(),
      });
    } catch (error: unknown) {
      console.error('Admin test email route error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to execute email diagnostic test.',
      });
    }
  });

  app.get('/api/admin/email/logs', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const limit = Number(req.query.limit) || 50;
      const status = typeof req.query.status === 'string' ? req.query.status : 'all';
      const emailType = typeof req.query.emailType === 'string' ? req.query.emailType : 'all';
      const revealRecipients = req.query.reveal === 'true';

      const data = await listAdminEmailLogs({
        limit,
        status,
        emailType,
        revealRecipients,
      });
      res.json(data);
    } catch (error: unknown) {
      console.error('Failed to load admin email logs:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load email delivery logs.',
      });
    }
  });

  app.post('/api/admin/email/dispatch-reminders', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      if (!checkRateLimit(`admin-reminders:${uid}`, 5, 60_000)) {
        res.status(429).json({ error: 'Please wait before running another reminder check.' });
        return;
      }
      const outcome = await dispatchDueMeetingReminders(getPublicAppBaseUrl(req));
      res.json({ ok: true, ...outcome });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to run reminder dispatcher.',
      });
    }
  });

  // Feedback Center, Admin Feedback Management, Feature Requests & Voting, Roadmap, Release Notes, Creator Profile & Founder Overview
  registerProductHubRoutes(app, {
    getActiveSessionsSummary: () => {
      const now = Date.now();
      const activeRoomIds = new Set<string>();
      let activeParticipantCount = 0;
      for (const session of activeSessions.values()) {
        if (now - session.lastHeartbeatAt <= STALE_SESSION_TIMEOUT_MS) {
          activeParticipantCount += 1;
          activeRoomIds.add(session.meetingId);
        }
      }
      return {
        activeParticipantCount,
        activeRoomCount: activeRoomIds.size,
      };
    },
  });

  // Email & Phone OTP Verification routes
  registerVerificationRoutes(app);

  // Explicitly serve /robots.txt and /sitemap.xml with proper MIME types before SPA routing
  const resolveStaticRootFile = (filename: string): string | null => {
    const candidates = isProduction
      ? [path.resolve(process.cwd(), 'dist', filename), path.resolve(process.cwd(), 'public', filename)]
      : [path.resolve(process.cwd(), 'public', filename), path.resolve(process.cwd(), 'dist', filename)];
    return candidates.find((p) => fs.existsSync(p)) || null;
  };

  app.get('/robots.txt', (_req, res) => {
    const filePath = resolveStaticRootFile('robots.txt');
    if (filePath) {
      res.type('text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(filePath);
      return;
    }
    res.status(404).type('text/plain').send('Not Found');
  });

  app.get('/sitemap.xml', (_req, res) => {
    const filePath = resolveStaticRootFile('sitemap.xml');
    if (filePath) {
      res.type('application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(filePath);
      return;
    }
    res.status(404).type('text/plain').send('Not Found');
  });

  // Canonicalize trailing slashes on nested public SEO pages (e.g. /features/ -> /features)
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.path.length > 1 && req.path.endsWith('/')) {
      const stripped = req.path.replace(/\/+$/, '');
      if (getPublicScreenFromPath(stripped)) {
        const query = req.originalUrl.includes('?')
          ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
          : '';
        res.redirect(301, `${stripped}${query}`);
        return;
      }
    }
    next();
  });

  // Mount Vite middleware in development or serve dist in production with per-route SEO HTML
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = await fs.promises.readFile(indexPath, 'utf-8');
        const seoHtml = injectSeoIntoHtml(rawHtml, req.path);
        const transformed = await vite.transformIndexHtml(req.originalUrl, seoHtml);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    const cachedProdHtml = fs.existsSync(distIndexPath)
      ? fs.readFileSync(distIndexPath, 'utf-8')
      : null;

    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      const baseHtml = cachedProdHtml ?? fs.readFileSync(distIndexPath, 'utf-8');
      const seoHtml = injectSeoIntoHtml(baseHtml, req.path);
      res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(seoHtml);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Meet-Up server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal error starting Meet-Up server:', err);
  process.exit(1);
});
