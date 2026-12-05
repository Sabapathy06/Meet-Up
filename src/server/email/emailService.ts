import crypto from 'node:crypto';
import { and, desc, eq, gte, isNull, lte } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  emailLogs,
  emailWebhookEvents,
  invitations,
  meetings,
  notifications,
  profiles,
  scheduledMeetings,
  userSettings,
} from '../../db/schema.ts';
import {
  classifyResendError,
  createResendClient,
  getResendApiKey,
  getResendConfigSummary,
  getResendFromEmail,
  getSupportInboxEmail,
  isValidEmailAddress,
  maskEmailAddress,
  normalizeEmailAddress,
  parseSenderAddress,
  type ResendErrorCode,
  type VerifiedResendWebhookEvent,
} from './resend.ts';
import {
  buildAdminTestEmailTemplate,
  buildContactInquiryTemplate,
  buildFeedbackReceivedTemplate,
  buildFeedbackStatusUpdateTemplate,
  buildMeetingCanceledTemplate,
  buildMeetingConfirmationTemplate,
  buildMeetingInvitationTemplate,
  buildMeetingReminderTemplate,
  buildMeetingRescheduledTemplate,
  buildVerificationOtpEmailTemplate,
  sanitizeHeaderText,
} from './emailTemplates.ts';

export type EmailDeliveryStatus =
  | 'pending'
  | 'accepted'
  | 'sent'
  | 'delivered'
  | 'delivery_delayed'
  | 'bounced'
  | 'complained'
  | 'suppressed'
  | 'failed';

export type EmailType =
  | 'meeting_invitation'
  | 'meeting_confirmation'
  | 'meeting_reminder'
  | 'meeting_rescheduled'
  | 'meeting_canceled'
  | 'admin_test'
  | 'contact_inquiry'
  | 'feedback_confirmation'
  | 'feedback_status_update'
  | 'verification_otp';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  emailType: EmailType;
  replyTo?: string;
  idempotencyKey?: string;
  meetingId?: string | null;
  scheduleId?: string | null;
  triggeredByUserId?: string | null;
  metadata?: Record<string, unknown>;
  /** Internal test overrides (never exposed to HTTP requests) */
  _overrides?: {
    apiKey?: string;
    fromEmail?: string;
    timeoutMs?: number;
    maxAttempts?: number;
    skipDb?: boolean;
  };
}

export interface EmailSendResult {
  ok: boolean;
  accepted: boolean;
  duplicate: boolean;
  status: EmailDeliveryStatus;
  emailLogId: string | null;
  providerEmailId: string | null;
  sender: string;
  testingDomain: boolean;
  testingDomainRestricted: boolean;
  errorCode: ResendErrorCode | null;
  errorMessage: string | null;
  providerMessage: string | null;
  retryable: boolean;
  attempts: number;
  timestamp: string;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_ATTEMPTS = 3;

const STATUS_PRECEDENCE: Record<EmailDeliveryStatus, number> = {
  pending: 0,
  accepted: 1,
  sent: 2,
  delivery_delayed: 3,
  delivered: 4,
  bounced: 5,
  complained: 5,
  suppressed: 5,
  failed: 5,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashIdempotencyKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 48);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Resend API request timed out after ${timeoutMs}ms.`);
          err.name = 'AbortError';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function sendEmail(input: SendEmailInput): Promise<EmailSendResult> {
  const nowIso = new Date().toISOString();
  const skipDb = Boolean(input._overrides?.skipDb);
  const timeoutMs = input._overrides?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, Math.min(4, input._overrides?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));

  const apiKey = getResendApiKey(input._overrides?.apiKey);
  const rawFrom = getResendFromEmail(input._overrides?.fromEmail);
  const parsedSender = parseSenderAddress(rawFrom);
  const safeSubject = sanitizeHeaderText(input.subject, 200);

  // 1. Validate recipient email address
  if (!isValidEmailAddress(input.to)) {
    return {
      ok: false,
      accepted: false,
      duplicate: false,
      status: 'failed',
      emailLogId: null,
      providerEmailId: null,
      sender: parsedSender.formatted,
      testingDomain: parsedSender.isTestingDomain,
      testingDomainRestricted: false,
      errorCode: 'INVALID_RECIPIENT',
      errorMessage: 'The recipient email address is invalid.',
      providerMessage: 'Recipient email failed format validation before sending.',
      retryable: false,
      attempts: 0,
      timestamp: nowIso,
    };
  }

  const normalizedTo = normalizeEmailAddress(input.to);

  // 2. Validate sender address format
  if (!parsedSender.valid) {
    const emailLogId = await safeCreateEmailLog(skipDb, {
      emailType: input.emailType,
      recipientEmail: normalizedTo,
      senderAddress: rawFrom.slice(0, 160),
      subject: safeSubject,
      status: 'failed',
      idempotencyKey: input.idempotencyKey ? hashIdempotencyKey(input.idempotencyKey) : null,
      meetingId: input.meetingId,
      scheduleId: input.scheduleId,
      triggeredByUserId: input.triggeredByUserId,
      errorCode: 'INVALID_SENDER',
      errorMessage: parsedSender.error || 'Configured RESEND_FROM_EMAIL is invalid.',
      attempts: 0,
      metadata: input.metadata,
    });
    return {
      ok: false,
      accepted: false,
      duplicate: false,
      status: 'failed',
      emailLogId,
      providerEmailId: null,
      sender: rawFrom,
      testingDomain: false,
      testingDomainRestricted: false,
      errorCode: 'INVALID_SENDER',
      errorMessage: parsedSender.error || 'Configured RESEND_FROM_EMAIL is invalid.',
      providerMessage: parsedSender.error || 'Invalid sender format.',
      retryable: false,
      attempts: 0,
      timestamp: nowIso,
    };
  }

  // 3. Check API key presence (never substitute a fake sender or hardcoded key)
  if (!apiKey) {
    const msg = 'Email delivery is not configured: RESEND_API_KEY is missing on the server.';
    const emailLogId = await safeCreateEmailLog(skipDb, {
      emailType: input.emailType,
      recipientEmail: normalizedTo,
      senderAddress: parsedSender.formatted,
      subject: safeSubject,
      status: 'failed',
      idempotencyKey: null,
      meetingId: input.meetingId,
      scheduleId: input.scheduleId,
      triggeredByUserId: input.triggeredByUserId,
      errorCode: 'MISSING_API_KEY',
      errorMessage: msg,
      attempts: 0,
      metadata: input.metadata,
    });
    return {
      ok: false,
      accepted: false,
      duplicate: false,
      status: 'failed',
      emailLogId,
      providerEmailId: null,
      sender: parsedSender.formatted,
      testingDomain: parsedSender.isTestingDomain,
      testingDomainRestricted: false,
      errorCode: 'MISSING_API_KEY',
      errorMessage: msg,
      providerMessage: msg,
      retryable: false,
      attempts: 0,
      timestamp: nowIso,
    };
  }

  // 4. Idempotency check in PostgreSQL to prevent duplicate sends/invitations
  const hashedIdempotencyKey = input.idempotencyKey
    ? hashIdempotencyKey(input.idempotencyKey)
    : null;

  if (!skipDb && hashedIdempotencyKey) {
    try {
      const [existing] = await db
        .select()
        .from(emailLogs)
        .where(eq(emailLogs.idempotencyKey, hashedIdempotencyKey))
        .limit(1);

      if (existing && existing.status !== 'failed') {
        return {
          ok: true,
          accepted: true,
          duplicate: true,
          status: existing.status as EmailDeliveryStatus,
          emailLogId: existing.id,
          providerEmailId: existing.providerEmailId,
          sender: existing.senderAddress,
          testingDomain: parsedSender.isTestingDomain,
          testingDomainRestricted: false,
          errorCode: null,
          errorMessage: null,
          providerMessage: 'Duplicate send prevented by idempotency key.',
          retryable: false,
          attempts: existing.attempts,
          timestamp: existing.updatedAt.toISOString(),
        };
      }
    } catch (dbErr) {
      console.warn('[EmailService] Idempotency lookup warning:', dbErr);
    }
  }

  // 5. Create initial pending log record
  let emailLogId = await safeCreateEmailLog(skipDb, {
    emailType: input.emailType,
    recipientEmail: normalizedTo,
    senderAddress: parsedSender.formatted,
    subject: safeSubject,
    status: 'pending',
    idempotencyKey: hashedIdempotencyKey,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    triggeredByUserId: input.triggeredByUserId,
    attempts: 1,
    metadata: input.metadata,
  });

  // 6. Execute Resend API request with timeout & exponential backoff for transient errors only
  const resend = createResendClient(apiKey);
  const validReplyTo = input.replyTo && isValidEmailAddress(input.replyTo)
    ? normalizeEmailAddress(input.replyTo)
    : undefined;

  let attempts = 0;
  let lastClassified = classifyResendError(new Error('Email service unavailable.'), parsedSender.formatted);

  while (attempts < maxAttempts) {
    attempts += 1;
    try {
      const sendPromise = resend.emails.send(
        {
          from: parsedSender.formatted,
          to: [normalizedTo],
          subject: safeSubject,
          html: input.html,
          text: input.text,
          ...(validReplyTo ? { replyTo: validReplyTo } : {}),
        },
        hashedIdempotencyKey ? { idempotencyKey: hashedIdempotencyKey } : undefined
      );

      const response = await withTimeout(sendPromise, timeoutMs);

      if (response && typeof response === 'object' && 'error' in response && response.error) {
        lastClassified = classifyResendError(response.error, parsedSender.formatted);
        console.warn(
          `[EmailService] Resend rejected attempt ${attempts}/${maxAttempts} type=${input.emailType} code=${lastClassified.code} recipient=${maskEmailAddress(normalizedTo)}:`,
          lastClassified.providerMessage
        );
        if (lastClassified.retryable && attempts < maxAttempts) {
          const backoffMs = Math.min(4000, 500 * Math.pow(2, attempts - 1) + Math.floor(Math.random() * 200));
          await sleep(backoffMs);
          continue;
        }
        break;
      }

      const providerEmailId =
        response &&
        typeof response === 'object' &&
        'data' in response &&
        response.data &&
        typeof (response.data as { id?: unknown }).id === 'string'
          ? (response.data as { id: string }).id.trim()
          : '';

      if (!providerEmailId) {
        lastClassified = classifyResendError(
          new Error('Resend returned an empty response without an email ID.'),
          parsedSender.formatted
        );
        if (attempts < maxAttempts) {
          await sleep(500 * attempts);
          continue;
        }
        break;
      }

      // Provider accepted the email (do NOT falsely claim inbox delivery until webhook confirms delivered)
      await safeUpdateEmailLog(skipDb, emailLogId, {
        status: 'accepted',
        providerEmailId,
        errorCode: null,
        errorMessage: null,
        attempts,
      });

      console.info(
        `[EmailService] Accepted by Resend id=${providerEmailId} type=${input.emailType} recipient=${maskEmailAddress(normalizedTo)} sender=${parsedSender.email} attempts=${attempts}`
      );

      return {
        ok: true,
        accepted: true,
        duplicate: false,
        status: 'accepted',
        emailLogId,
        providerEmailId,
        sender: parsedSender.formatted,
        testingDomain: parsedSender.isTestingDomain,
        testingDomainRestricted: false,
        errorCode: null,
        errorMessage: null,
        providerMessage: 'Accepted by Resend for delivery.',
        retryable: false,
        attempts,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      lastClassified = classifyResendError(err, parsedSender.formatted);
      console.error(
        `[EmailService] Exception on attempt ${attempts}/${maxAttempts} type=${input.emailType} code=${lastClassified.code} recipient=${maskEmailAddress(normalizedTo)}:`,
        lastClassified.providerMessage
      );
      if (lastClassified.retryable && attempts < maxAttempts) {
        const backoffMs = Math.min(4000, 500 * Math.pow(2, attempts - 1) + Math.floor(Math.random() * 200));
        await sleep(backoffMs);
        continue;
      }
      break;
    }
  }

  const finalStatus: EmailDeliveryStatus =
    lastClassified.code === 'RECIPIENT_SUPPRESSED' ? 'suppressed' : 'failed';

  await safeUpdateEmailLog(skipDb, emailLogId, {
    status: finalStatus,
    errorCode: lastClassified.code,
    errorMessage: lastClassified.message,
    attempts,
  });

  return {
    ok: false,
    accepted: false,
    duplicate: false,
    status: finalStatus,
    emailLogId,
    providerEmailId: null,
    sender: parsedSender.formatted,
    testingDomain: parsedSender.isTestingDomain,
    testingDomainRestricted: lastClassified.testingDomainRestricted,
    errorCode: lastClassified.code,
    errorMessage: lastClassified.message,
    providerMessage: lastClassified.providerMessage,
    retryable: lastClassified.retryable,
    attempts,
    timestamp: new Date().toISOString(),
  };
}

async function safeCreateEmailLog(
  skipDb: boolean,
  row: {
    emailType: EmailType;
    recipientEmail: string;
    senderAddress: string;
    subject: string;
    status: EmailDeliveryStatus;
    idempotencyKey: string | null;
    meetingId?: string | null;
    scheduleId?: string | null;
    triggeredByUserId?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    attempts: number;
    metadata?: Record<string, unknown>;
  }
): Promise<string | null> {
  if (skipDb) return null;
  try {
    const [inserted] = await db
      .insert(emailLogs)
      .values({
        emailType: row.emailType,
        recipientEmail: row.recipientEmail,
        senderAddress: row.senderAddress,
        subject: row.subject,
        status: row.status,
        provider: 'resend',
        idempotencyKey: row.idempotencyKey,
        meetingId: row.meetingId || null,
        scheduleId: row.scheduleId || null,
        triggeredByUserId: row.triggeredByUserId || null,
        errorCode: row.errorCode || null,
        errorMessage: row.errorMessage || null,
        attempts: row.attempts,
        metadata: row.metadata || null,
      })
      .onConflictDoUpdate({
        target: emailLogs.idempotencyKey,
        set: {
          status: row.status,
          errorCode: row.errorCode || null,
          errorMessage: row.errorMessage || null,
          attempts: row.attempts,
          updatedAt: new Date(),
        },
      })
      .returning({ id: emailLogs.id });
    return inserted?.id || null;
  } catch (err) {
    console.warn('[EmailService] Failed to persist initial email_logs row:', err);
    return null;
  }
}

async function safeUpdateEmailLog(
  skipDb: boolean,
  emailLogId: string | null,
  patch: {
    status: EmailDeliveryStatus;
    providerEmailId?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    attempts: number;
  }
): Promise<void> {
  if (skipDb || !emailLogId) return;
  try {
    await db
      .update(emailLogs)
      .set({
        status: patch.status,
        ...(patch.providerEmailId !== undefined ? { providerEmailId: patch.providerEmailId } : {}),
        errorCode: patch.errorCode ?? null,
        errorMessage: patch.errorMessage ?? null,
        attempts: patch.attempts,
        updatedAt: new Date(),
      })
      .where(eq(emailLogs.id, emailLogId));
  } catch (err) {
    console.warn('[EmailService] Failed to update email_logs row:', err);
  }
}

export function buildInviteMailtoUrl(input: {
  to: string;
  senderName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt?: string;
  timezone?: string;
  description?: string;
}): string {
  const subject = `MeetUp Invitation: ${input.meetingTitle}`;
  const bodyLines = [
    'Hi,',
    '',
    `${input.senderName} invited you to join "${input.meetingTitle}" on MeetUp.`,
    input.scheduledAt
      ? `When: ${input.scheduledAt}${input.timezone ? ` (${input.timezone})` : ''}`
      : '',
    input.description ? `Agenda: ${input.description}` : '',
    '',
    `Join Meeting: ${input.joinUrl}`,
    `Meeting ID: ${input.meetingCode}`,
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
  return `mailto:${encodeURIComponent(input.to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}

// High-level Domain Email Functions

export async function sendMeetingInvitationEmail(input: {
  to: string;
  senderName: string;
  meetingId?: string | null;
  scheduleId?: string | null;
  triggeredByUserId?: string | null;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt?: Date | string;
  timezone?: string;
  durationMinutes?: number;
  description?: string;
  idempotencyKey?: string;
  _overrides?: SendEmailInput['_overrides'];
}) {
  const mailtoUrl = buildInviteMailtoUrl({
    to: input.to,
    senderName: input.senderName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    joinUrl: input.joinUrl,
    scheduledAt: input.scheduledAt ? String(input.scheduledAt) : undefined,
    timezone: input.timezone,
    description: input.description,
  });

  const template = buildMeetingInvitationTemplate({
    senderName: input.senderName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    joinUrl: input.joinUrl,
    scheduledAt: input.scheduledAt,
    timezone: input.timezone,
    durationMinutes: input.durationMinutes,
    description: input.description,
  });

  // 5-minute deduplication bucket prevents accidental double-click duplicate invites while allowing deliberate re-invites later
  const dedupeBucket = Math.floor(Date.now() / (5 * 60_000));
  const idempotencyKey =
    input.idempotencyKey ||
    `invite:${input.meetingId || input.meetingCode}:${normalizeEmailAddress(input.to)}:${dedupeBucket}`;

  const result = await sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'meeting_invitation',
    idempotencyKey,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    triggeredByUserId: input.triggeredByUserId,
    metadata: {
      meetingCode: input.meetingCode,
      timezone: input.timezone || null,
    },
    _overrides: input._overrides,
  });

  return {
    ...result,
    // Backward-compatible fields consumed by existing ScheduleScreen & ActiveMeetingScreen
    sent: result.accepted,
    joinUrl: input.joinUrl,
    mailtoUrl,
    note: result.duplicate
      ? 'Invitation was already accepted by Resend moments ago (duplicate prevented).'
      : result.accepted
        ? result.testingDomain
          ? 'Accepted by Resend (testing domain).'
          : 'Accepted by Resend for delivery.'
        : result.errorMessage || 'Email delivery failed.',
  };
}

export async function sendScheduledConfirmationEmail(input: {
  to: string;
  hostName: string;
  meetingId: string;
  scheduleId: string;
  triggeredByUserId: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt: Date | string;
  timezone: string;
  durationMinutes: number;
  inviteeCount: number;
  description?: string;
}): Promise<EmailSendResult> {
  const template = buildMeetingConfirmationTemplate({
    hostName: input.hostName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    joinUrl: input.joinUrl,
    scheduledAt: input.scheduledAt,
    timezone: input.timezone,
    durationMinutes: input.durationMinutes,
    inviteeCount: input.inviteeCount,
    description: input.description,
  });

  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'meeting_confirmation',
    idempotencyKey: `confirm:${input.scheduleId}:${normalizeEmailAddress(input.to)}`,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    triggeredByUserId: input.triggeredByUserId,
    metadata: { meetingCode: input.meetingCode, timezone: input.timezone },
  });
}

export async function sendMeetingReminderEmail(input: {
  to: string;
  hostName: string;
  meetingId: string;
  scheduleId: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt: Date;
  timezone: string;
  durationMinutes: number;
  minutesBefore: number;
}): Promise<EmailSendResult> {
  const template = buildMeetingReminderTemplate({
    hostName: input.hostName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    joinUrl: input.joinUrl,
    scheduledAt: input.scheduledAt,
    timezone: input.timezone,
    durationMinutes: input.durationMinutes,
    minutesBefore: input.minutesBefore,
  });

  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'meeting_reminder',
    idempotencyKey: `reminder:${input.scheduleId}:${input.scheduledAt.getTime()}:${normalizeEmailAddress(input.to)}`,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    metadata: { meetingCode: input.meetingCode, minutesBefore: input.minutesBefore },
  });
}

export async function sendMeetingRescheduledEmail(input: {
  to: string;
  hostName: string;
  meetingId: string;
  scheduleId: string;
  triggeredByUserId: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  previousScheduledAt?: Date | string;
  newScheduledAt: Date;
  timezone: string;
  durationMinutes: number;
  description?: string;
}): Promise<EmailSendResult> {
  const template = buildMeetingRescheduledTemplate({
    hostName: input.hostName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    joinUrl: input.joinUrl,
    previousScheduledAt: input.previousScheduledAt,
    newScheduledAt: input.newScheduledAt,
    timezone: input.timezone,
    durationMinutes: input.durationMinutes,
    description: input.description,
  });

  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'meeting_rescheduled',
    idempotencyKey: `reschedule:${input.scheduleId}:${input.newScheduledAt.getTime()}:${normalizeEmailAddress(input.to)}`,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    triggeredByUserId: input.triggeredByUserId,
    metadata: { meetingCode: input.meetingCode, timezone: input.timezone },
  });
}

export async function sendMeetingCanceledEmail(input: {
  to: string;
  hostName: string;
  meetingId: string;
  scheduleId: string;
  triggeredByUserId: string;
  meetingTitle: string;
  meetingCode: string;
  scheduledAt: Date | string;
  timezone: string;
}): Promise<EmailSendResult> {
  const template = buildMeetingCanceledTemplate({
    hostName: input.hostName,
    meetingTitle: input.meetingTitle,
    meetingCode: input.meetingCode,
    scheduledAt: input.scheduledAt,
    timezone: input.timezone,
  });

  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'meeting_canceled',
    idempotencyKey: `cancel:${input.scheduleId}:${normalizeEmailAddress(input.to)}`,
    meetingId: input.meetingId,
    scheduleId: input.scheduleId,
    triggeredByUserId: input.triggeredByUserId,
    metadata: { meetingCode: input.meetingCode },
  });
}

export async function sendAdminTestEmail(input: {
  to: string;
  triggeredByUserId: string;
  triggeredByEmail: string;
  _overrides?: SendEmailInput['_overrides'];
}): Promise<EmailSendResult> {
  const config = getResendConfigSummary({
    apiKey: input._overrides?.apiKey,
    fromEmail: input._overrides?.fromEmail,
  });
  const sentAtIso = new Date().toISOString();
  const template = buildAdminTestEmailTemplate({
    triggeredByEmail: input.triggeredByEmail,
    senderAddress: config.fromAddress,
    testingDomain: config.testingDomain,
    sentAtIso,
  });

  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'admin_test',
    triggeredByUserId: input.triggeredByUserId,
    metadata: {
      mode: config.mode,
      testingDomain: config.testingDomain,
    },
    _overrides: input._overrides,
  });
}

export async function sendContactInquiryNotification(input: {
  referenceId: string;
  senderName: string;
  senderEmail: string;
  topic: string;
  message: string;
}): Promise<EmailSendResult | null> {
  const supportInbox = getSupportInboxEmail();
  if (!supportInbox || !getResendApiKey()) {
    return null;
  }
  const template = buildContactInquiryTemplate(input);
  return sendEmail({
    to: supportInbox,
    replyTo: input.senderEmail,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'contact_inquiry',
    idempotencyKey: `contact:${input.referenceId}`,
    metadata: { referenceId: input.referenceId, topic: input.topic },
  });
}

export async function sendFeedbackConfirmationEmail(input: {
  to: string;
  userName: string;
  referenceId: string;
  categoryLabel: string;
  title: string;
  triggeredByUserId?: string | null;
  feedbackUrl?: string;
}): Promise<EmailSendResult | null> {
  if (!getResendApiKey() || !isValidEmailAddress(input.to)) {
    return null;
  }
  const template = buildFeedbackReceivedTemplate({
    referenceId: input.referenceId,
    userName: input.userName,
    categoryLabel: input.categoryLabel,
    title: input.title,
    feedbackUrl: input.feedbackUrl,
  });
  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'feedback_confirmation',
    idempotencyKey: `feedback-confirm:${input.referenceId}`,
    triggeredByUserId: input.triggeredByUserId || null,
    metadata: { referenceId: input.referenceId, category: input.categoryLabel },
  });
}

export async function sendFeedbackStatusUpdateEmail(input: {
  to: string;
  userName: string;
  referenceId: string;
  title: string;
  statusLabel: string;
  adminResponse?: string | null;
  triggeredByUserId?: string | null;
  feedbackUrl?: string;
}): Promise<EmailSendResult | null> {
  if (!getResendApiKey() || !isValidEmailAddress(input.to)) {
    return null;
  }
  const template = buildFeedbackStatusUpdateTemplate({
    referenceId: input.referenceId,
    userName: input.userName,
    title: input.title,
    statusLabel: input.statusLabel,
    adminResponse: input.adminResponse,
    feedbackUrl: input.feedbackUrl,
  });
  const updateBucket = Math.floor(Date.now() / 60_000);
  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'feedback_status_update',
    idempotencyKey: `feedback-update:${input.referenceId}:${input.statusLabel}:${updateBucket}`,
    triggeredByUserId: input.triggeredByUserId || null,
    metadata: { referenceId: input.referenceId, status: input.statusLabel },
  });
}

export async function sendVerificationOtpEmail(input: {
  to: string;
  recipientName: string;
  code: string;
  purpose: 'email' | 'phone';
  targetLabel: string;
  expiresMinutes: number;
  triggeredByUserId: string;
}): Promise<EmailSendResult | null> {
  if (!getResendApiKey() || !isValidEmailAddress(input.to)) {
    return null;
  }
  const template = buildVerificationOtpEmailTemplate({
    recipientName: input.recipientName,
    code: input.code,
    purpose: input.purpose,
    targetLabel: input.targetLabel,
    expiresMinutes: input.expiresMinutes,
  });
  return sendEmail({
    to: input.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
    emailType: 'verification_otp',
    triggeredByUserId: input.triggeredByUserId,
    metadata: { purpose: input.purpose },
  });
}

// Resend Webhook Processing (Idempotent + Precedence-Safe)

function mapWebhookTypeToStatus(eventType: string): EmailDeliveryStatus | null {
  switch (eventType) {
    case 'email.sent':
      return 'sent';
    case 'email.delivered':
      return 'delivered';
    case 'email.delivery_delayed':
      return 'delivery_delayed';
    case 'email.bounced':
      return 'bounced';
    case 'email.complained':
      return 'complained';
    case 'email.suppressed':
      return 'suppressed';
    case 'email.failed':
      return 'failed';
    default:
      return null;
  }
}

function extractWebhookFailureReason(event: VerifiedResendWebhookEvent): string | null {
  const data = event.data;
  if (!data) return null;
  if (data.bounce?.message) return `Bounced: ${data.bounce.message}`;
  if (data.bounce?.type) return `Bounced (${data.bounce.type}${data.bounce.subType ? ` / ${data.bounce.subType}` : ''})`;
  if (data.suppressed?.message) return `Suppressed: ${data.suppressed.message}`;
  if (data.suppressed?.type) return `Suppressed (${data.suppressed.type})`;
  if (data.failed?.reason) return `Failed: ${data.failed.reason}`;
  if (event.type === 'email.complained') return 'Recipient marked the email as spam (complaint).';
  if (event.type === 'email.delivery_delayed') return 'Temporary delivery delay reported by receiving mail server.';
  return null;
}

export async function processResendWebhookEvent(
  event: VerifiedResendWebhookEvent,
  svixId?: string
): Promise<{
  processed: boolean;
  duplicate: boolean;
  ignored: boolean;
  mappedStatus: EmailDeliveryStatus | null;
  providerEmailId: string | null;
}> {
  const mappedStatus = mapWebhookTypeToStatus(event.type);
  const providerEmailId =
    typeof event.data?.email_id === 'string' && event.data.email_id.trim()
      ? event.data.email_id.trim()
      : null;

  if (!mappedStatus || !providerEmailId) {
    return {
      processed: false,
      duplicate: false,
      ignored: true,
      mappedStatus,
      providerEmailId,
    };
  }

  const eventId =
    (svixId && svixId.trim()) ||
    hashIdempotencyKey(`${event.type}:${providerEmailId}:${event.created_at || ''}`);

  // Idempotency ledger check: insert once; duplicate event IDs are safely ignored
  const insertedEvent = await db
    .insert(emailWebhookEvents)
    .values({
      eventId,
      eventType: event.type,
      providerEmailId,
    })
    .onConflictDoNothing({ target: emailWebhookEvents.eventId })
    .returning({ eventId: emailWebhookEvents.eventId });

  if (insertedEvent.length === 0) {
    return {
      processed: false,
      duplicate: true,
      ignored: false,
      mappedStatus,
      providerEmailId,
    };
  }

  const [existingLog] = await db
    .select()
    .from(emailLogs)
    .where(eq(emailLogs.providerEmailId, providerEmailId))
    .limit(1);

  const reason = extractWebhookFailureReason(event);

  if (existingLog) {
    const currentStatus = (existingLog.status as EmailDeliveryStatus) || 'accepted';
    const currentRank = STATUS_PRECEDENCE[currentStatus] ?? 0;
    const incomingRank = STATUS_PRECEDENCE[mappedStatus] ?? 0;

    // Never downgrade a terminal/higher status due to out-of-order webhook delivery
    if (incomingRank >= currentRank) {
      await db
        .update(emailLogs)
        .set({
          status: mappedStatus,
          lastEventId: eventId,
          lastWebhookAt: new Date(),
          ...(reason ? { errorMessage: reason.slice(0, 500) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(emailLogs.id, existingLog.id));
    } else {
      await db
        .update(emailLogs)
        .set({
          lastEventId: eventId,
          lastWebhookAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(emailLogs.id, existingLog.id));
    }
  }

  // Keep invitation status synchronized with provider delivery lifecycle
  await db
    .update(invitations)
    .set({
      invitationStatus: mappedStatus,
      updatedAt: new Date(),
    })
    .where(eq(invitations.providerEmailId, providerEmailId));

  return {
    processed: true,
    duplicate: false,
    ignored: false,
    mappedStatus,
    providerEmailId,
  };
}

// Admin Monitoring Query (Masks recipient emails by default for privacy)

export interface EmailLogViewItem {
  id: string;
  emailType: string;
  recipientMasked: string;
  recipientEmail?: string;
  senderAddress: string;
  subject: string;
  status: EmailDeliveryStatus;
  provider: string;
  providerEmailId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  lastWebhookAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listAdminEmailLogs(opts?: {
  limit?: number;
  status?: string;
  emailType?: string;
  revealRecipients?: boolean;
}): Promise<{
  logs: EmailLogViewItem[];
  summary: Record<EmailDeliveryStatus, number> & { total: number };
}> {
  const limit = Math.min(100, Math.max(1, opts?.limit ?? 50));
  const conditions = [];
  if (opts?.status && opts.status !== 'all') {
    conditions.push(eq(emailLogs.status, opts.status));
  }
  if (opts?.emailType && opts.emailType !== 'all') {
    conditions.push(eq(emailLogs.emailType, opts.emailType));
  }

  const rows =
    conditions.length > 0
      ? await db
          .select()
          .from(emailLogs)
          .where(and(...conditions))
          .orderBy(desc(emailLogs.createdAt))
          .limit(limit)
      : await db.select().from(emailLogs).orderBy(desc(emailLogs.createdAt)).limit(limit);

  const summary: Record<EmailDeliveryStatus, number> & { total: number } = {
    total: 0,
    pending: 0,
    accepted: 0,
    sent: 0,
    delivered: 0,
    delivery_delayed: 0,
    bounced: 0,
    complained: 0,
    suppressed: 0,
    failed: 0,
  };

  const recentForCounts = await db
    .select({ status: emailLogs.status })
    .from(emailLogs)
    .orderBy(desc(emailLogs.createdAt))
    .limit(500);

  for (const r of recentForCounts) {
    summary.total += 1;
    const st = r.status as EmailDeliveryStatus;
    if (st in summary) {
      summary[st] += 1;
    }
  }

  const logs: EmailLogViewItem[] = rows.map((row) => ({
    id: row.id,
    emailType: row.emailType,
    recipientMasked: maskEmailAddress(row.recipientEmail),
    ...(opts?.revealRecipients ? { recipientEmail: row.recipientEmail } : {}),
    senderAddress: row.senderAddress,
    subject: row.subject,
    status: row.status as EmailDeliveryStatus,
    provider: row.provider,
    providerEmailId: row.providerEmailId || null,
    errorCode: row.errorCode || null,
    errorMessage: row.errorMessage || null,
    attempts: row.attempts,
    lastWebhookAt: row.lastWebhookAt ? row.lastWebhookAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));

  return { logs, summary };
}

// Automated Scheduled Meeting Reminder Dispatcher (deduplicated & respects user preferences)

let reminderDispatchRunning = false;

export async function dispatchDueMeetingReminders(appBaseUrl: string): Promise<{
  checked: number;
  remindedSchedules: number;
  emailsAttempted: number;
}> {
  if (reminderDispatchRunning) {
    return { checked: 0, remindedSchedules: 0, emailsAttempted: 0 };
  }
  reminderDispatchRunning = true;

  try {
    const now = new Date();
    const maxLookahead = new Date(now.getTime() + 65 * 60_000);

    const candidates = await db
      .select({
        schedule: scheduledMeetings,
        meetingCode: meetings.meetingCode,
        meetingStatus: meetings.status,
        hostName: profiles.fullName,
        hostEmail: profiles.email,
      })
      .from(scheduledMeetings)
      .innerJoin(meetings, eq(scheduledMeetings.meetingId, meetings.id))
      .innerJoin(profiles, eq(scheduledMeetings.hostId, profiles.id))
      .where(
        and(
          isNull(scheduledMeetings.reminderSentAt),
          gte(scheduledMeetings.scheduledAt, now),
          lte(scheduledMeetings.scheduledAt, maxLookahead)
        )
      )
      .limit(25);

    let remindedSchedules = 0;
    let emailsAttempted = 0;

    for (const row of candidates) {
      if (row.meetingStatus === 'ended') continue;
      const minsBefore = Math.max(5, Math.min(60, row.schedule.reminderMinutesBefore || 15));
      const msUntilStart = row.schedule.scheduledAt.getTime() - now.getTime();
      if (msUntilStart > minsBefore * 60_000) continue;

      // Atomically claim reminder slot so concurrent server instances never send duplicate reminders
      const claimed = await db
        .update(scheduledMeetings)
        .set({ reminderSentAt: now })
        .where(and(eq(scheduledMeetings.id, row.schedule.id), isNull(scheduledMeetings.reminderSentAt)))
        .returning({ id: scheduledMeetings.id });

      if (claimed.length === 0) continue;
      remindedSchedules += 1;

      const cleanBase = appBaseUrl.replace(/\/+$/, '');
      const joinUrl = `${cleanBase}/?join=${row.meetingCode}`;

      // Collect host + unique invitees
      const inviteRows = await db
        .select({ recipientEmail: invitations.recipientEmail })
        .from(invitations)
        .where(eq(invitations.meetingId, row.schedule.meetingId));

      const recipientSet = new Set<string>();
      if (isValidEmailAddress(row.hostEmail)) {
        recipientSet.add(normalizeEmailAddress(row.hostEmail));
      }
      for (const inv of inviteRows) {
        if (isValidEmailAddress(inv.recipientEmail)) {
          recipientSet.add(normalizeEmailAddress(inv.recipientEmail));
        }
      }

      const approxMinutes = Math.max(1, Math.round(msUntilStart / 60_000));

      for (const recipientEmail of recipientSet) {
        // Respect registered user's notificationPreferences.meetingReminders toggle
        let shouldEmail = true;
        const [recipientProfile] = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.email, recipientEmail))
          .limit(1);

        if (recipientProfile) {
          const [prefsRow] = await db
            .select({ notificationPreferences: userSettings.notificationPreferences })
            .from(userSettings)
            .where(eq(userSettings.userId, recipientProfile.id))
            .limit(1);

          const notifPrefs = prefsRow?.notificationPreferences as
            | { meetingReminders?: boolean }
            | null
            | undefined;
          if (notifPrefs && notifPrefs.meetingReminders === false) {
            shouldEmail = false;
          } else {
            await db
              .insert(notifications)
              .values({
                userId: recipientProfile.id,
                title: `Starting soon: ${row.schedule.title}`,
                message: `"${row.schedule.title}" starts in ~${approxMinutes} min (ID: ${row.meetingCode}).`,
                notificationType: 'reminder',
              })
              .catch(() => {});
          }
        }

        if (!shouldEmail) continue;

        emailsAttempted += 1;
        await sendMeetingReminderEmail({
          to: recipientEmail,
          hostName: row.hostName,
          meetingId: row.schedule.meetingId,
          scheduleId: row.schedule.id,
          meetingTitle: row.schedule.title,
          meetingCode: row.meetingCode,
          joinUrl,
          scheduledAt: row.schedule.scheduledAt,
          timezone: row.schedule.timezone,
          durationMinutes: row.schedule.duration,
          minutesBefore: approxMinutes,
        }).catch((err) => {
          console.warn('[EmailService] Reminder email send failed:', err);
        });
      }
    }

    return {
      checked: candidates.length,
      remindedSchedules,
      emailsAttempted,
    };
  } catch (err) {
    console.warn('[EmailService] Scheduled reminder sweep warning:', err);
    return { checked: 0, remindedSchedules: 0, emailsAttempted: 0 };
  } finally {
    reminderDispatchRunning = false;
  }
}
