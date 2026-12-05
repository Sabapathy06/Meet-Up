import crypto from 'node:crypto';
import type { Express } from 'express';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { profiles, verificationOtps } from '../db/schema.ts';
import { getOrCreateProfile, getProfileWithSettings } from '../db/repository.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { checkRateLimit } from './integrations.ts';
import { sendVerificationOtpEmail } from './email/emailService.ts';
import { getResendConfigSummary } from './email/resend.ts';
import { getActiveSmsProvider, getSmsProviderStatus } from './smsProvider.ts';

export const EMAIL_OTP_EXPIRY_MINUTES = 10;
export const EMAIL_OTP_EXPIRY_MS = EMAIL_OTP_EXPIRY_MINUTES * 60_000;
export const PHONE_OTP_EXPIRY_MINUTES = 5;
export const PHONE_OTP_EXPIRY_MS = PHONE_OTP_EXPIRY_MINUTES * 60_000;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_RESEND_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000;
export const OTP_MAX_ATTEMPTS = 5;

// Ephemeral cryptographically strong secret if OTP_SECRET env var is unset
const OTP_HMAC_SECRET = process.env.OTP_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export function normalizePhoneE164(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}***`;
  return `${visible}@${domain}`;
}

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return '***';
  return `${phone.slice(0, 3)}••••${phone.slice(-4)}`;
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(
  userId: string,
  channel: 'email' | 'phone',
  target: string,
  code: string
): string {
  return crypto
    .createHmac('sha256', OTP_HMAC_SECRET)
    .update(`${userId}:${channel}:${target.toLowerCase()}:${code}`)
    .digest('hex');
}

function constantTimeEqualsHex(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function getRemainingCooldownSeconds(
  userId: string,
  channel: 'email' | 'phone'
): Promise<number> {
  const [latest] = await db
    .select({ createdAt: verificationOtps.createdAt })
    .from(verificationOtps)
    .where(and(eq(verificationOtps.userId, userId), eq(verificationOtps.channel, channel)))
    .orderBy(desc(verificationOtps.createdAt))
    .limit(1);

  if (!latest) return 0;
  const elapsedMs = Date.now() - latest.createdAt.getTime();
  if (elapsedMs >= OTP_RESEND_COOLDOWN_MS) return 0;
  return Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000));
}

export interface VerificationStatusPayload {
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  emailCooldownSeconds: number;
  phoneCooldownSeconds: number;
  emailProviderConfigured: boolean;
  emailTestingDomain: boolean;
  smsProviderConfigured: boolean;
  smsProviderName: string | null;
}

export async function getVerificationStatusForUser(
  userId: string
): Promise<VerificationStatusPayload> {
  const [{ profile }, emailCooldownSeconds, phoneCooldownSeconds] = await Promise.all([
    getProfileWithSettings(userId),
    getRemainingCooldownSeconds(userId, 'email'),
    getRemainingCooldownSeconds(userId, 'phone'),
  ]);

  const resendSummary = getResendConfigSummary();
  const smsStatus = getSmsProviderStatus();

  return {
    emailVerified: Boolean(profile?.emailVerified),
    emailVerifiedAt: profile?.emailVerifiedAt || null,
    phoneNumber: profile?.phoneNumber || null,
    phoneVerified: Boolean(profile?.phoneVerified),
    phoneVerifiedAt: profile?.phoneVerifiedAt || null,
    emailCooldownSeconds,
    phoneCooldownSeconds,
    emailProviderConfigured: resendSummary.configured,
    emailTestingDomain: resendSummary.testingDomain,
    smsProviderConfigured: smsStatus.configured,
    smsProviderName: smsStatus.providerName,
  };
}

export async function requestEmailOtpForUser(input: {
  uid: string;
  email: string;
  fallbackName?: string;
  fallbackPicture?: string | null;
  skipRateLimit?: boolean;
}) {
  const uid = input.uid;
  const email = (input.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      status: 400,
      body: { error: 'A valid account email address is required to verify.' },
    };
  }

  if (!input.skipRateLimit && !checkRateLimit(`otp-email-req:${uid}`, 5, 15 * 60_000)) {
    return {
      status: 429,
      body: {
        error: 'Too many email verification requests. Please wait 15 minutes before trying again.',
      },
    };
  }

  await getOrCreateProfile(uid, email, input.fallbackName, input.fallbackPicture || null);
  const { profile } = await getProfileWithSettings(uid);
  if (profile?.emailVerified) {
    return {
      status: 200,
      body: {
        alreadyVerified: true,
        sent: false,
        profile,
        notice: 'Your email address is already verified.',
      },
    };
  }

  const remainingCooldown = await getRemainingCooldownSeconds(uid, 'email');
  if (remainingCooldown > 0) {
    return {
      status: 429,
      body: {
        error: `Please wait ${remainingCooldown} second${remainingCooldown === 1 ? '' : 's'} before requesting another verification code.`,
        retryAfterSeconds: remainingCooldown,
      },
    };
  }

  const resendSummary = getResendConfigSummary();
  if (!resendSummary.configured) {
    return {
      status: 503,
      body: {
        error:
          'Email verification service is temporarily unavailable because Resend is not configured on the server.',
      },
    };
  }

  const now = new Date();
  // Invalidate any previously active email OTPs for this user
  await db
    .update(verificationOtps)
    .set({ consumedAt: now })
    .where(
      and(
        eq(verificationOtps.userId, uid),
        eq(verificationOtps.channel, 'email'),
        isNull(verificationOtps.consumedAt)
      )
    );

  const code = generateSixDigitOtp();
  const codeHash = hashOtp(uid, 'email', email, code);
  const expiresAt = new Date(Date.now() + EMAIL_OTP_EXPIRY_MS);

  const [createdOtp] = await db
    .insert(verificationOtps)
    .values({
      userId: uid,
      channel: 'email',
      target: email,
      codeHash,
      attempts: 0,
      expiresAt,
    })
    .returning({ id: verificationOtps.id });

  const recipientName = profile?.displayName || profile?.fullName || input.fallbackName || 'MeetUp User';
  const emailResult = await sendVerificationOtpEmail({
    to: email,
    recipientName,
    code,
    purpose: 'email',
    targetLabel: email,
    expiresMinutes: EMAIL_OTP_EXPIRY_MINUTES,
    triggeredByUserId: uid,
  });

  if (!emailResult || !emailResult.accepted) {
    // Roll back / invalidate the unsendable OTP so it can never be guessed or reused
    if (createdOtp?.id) {
      await db
        .update(verificationOtps)
        .set({ consumedAt: new Date() })
        .where(eq(verificationOtps.id, createdOtp.id))
        .catch(() => {});
    }

    const status =
      emailResult?.errorCode === 'RATE_LIMIT_EXCEEDED'
        ? 429
        : !emailResult || emailResult.errorCode === 'MISSING_API_KEY'
          ? 503
          : emailResult.testingDomainRestricted
            ? 422
            : 502;

    return {
      status,
      body: {
        sent: false,
        error:
          emailResult?.errorMessage ||
          'Unable to deliver verification email right now. Please try again shortly.',
        errorCode: emailResult?.errorCode || 'SERVICE_UNAVAILABLE',
        testingDomainRestricted: Boolean(emailResult?.testingDomainRestricted),
      },
    };
  }

  const maskedTarget = maskEmail(email);
  return {
    status: 200,
    body: {
      sent: true,
      deliveryChannel: 'email' as const,
      maskedTarget,
      expiresInSeconds: EMAIL_OTP_EXPIRY_MINUTES * 60,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      notice: `A 6-digit verification code was sent to ${maskedTarget}. It expires in ${EMAIL_OTP_EXPIRY_MINUTES} minutes.`,
    },
  };
}

export async function verifyEmailOtpForUser(input: {
  uid: string;
  email: string;
  rawCode: unknown;
  skipRateLimit?: boolean;
}) {
  const uid = input.uid;
  if (!input.skipRateLimit && !checkRateLimit(`otp-email-verify:${uid}`, 10, 10 * 60_000)) {
    return {
      status: 429,
      body: { error: 'Too many verification attempts. Please wait a few minutes.' },
    };
  }

  const rawCode = typeof input.rawCode === 'string' ? input.rawCode.trim() : '';
  if (!/^\d{6}$/.test(rawCode)) {
    return {
      status: 400,
      body: { error: 'Please enter the 6-digit verification code.' },
    };
  }

  const email = (input.email || '').trim().toLowerCase();
  const [otpRow] = await db
    .select()
    .from(verificationOtps)
    .where(
      and(
        eq(verificationOtps.userId, uid),
        eq(verificationOtps.channel, 'email'),
        eq(verificationOtps.target, email),
        isNull(verificationOtps.consumedAt)
      )
    )
    .orderBy(desc(verificationOtps.createdAt))
    .limit(1);

  if (!otpRow) {
    return {
      status: 400,
      body: { error: 'No active email verification code found. Please request a new code.' },
    };
  }

  const now = new Date();
  if (otpRow.expiresAt.getTime() < now.getTime()) {
    await db
      .update(verificationOtps)
      .set({ consumedAt: now })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));
    return {
      status: 400,
      body: { error: 'This verification code has expired. Please request a new code.' },
    };
  }

  if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
    await db
      .update(verificationOtps)
      .set({ consumedAt: now })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));
    return {
      status: 400,
      body: { error: 'Too many incorrect attempts. Please request a new verification code.' },
    };
  }

  const candidateHash = hashOtp(uid, 'email', email, rawCode);
  if (!constantTimeEqualsHex(otpRow.codeHash, candidateHash)) {
    const nextAttempts = otpRow.attempts + 1;
    await db
      .update(verificationOtps)
      .set({
        attempts: nextAttempts,
        ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { consumedAt: now } : {}),
      })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));

    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      status: 400,
      body: {
        error:
          remaining > 0
            ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Please request a new verification code.',
      },
    };
  }

  // Atomic consumption prevents concurrent replay of the same OTP
  const consumedRows = await db
    .update(verificationOtps)
    .set({ consumedAt: now })
    .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)))
    .returning({ id: verificationOtps.id });

  if (consumedRows.length === 0) {
    return {
      status: 409,
      body: { error: 'This verification code has already been used. Please request a new code.' },
    };
  }

  // Persist email verification without touching avatarUrl or admin/Founder permissions
  await db
    .update(profiles)
    .set({
      emailVerified: true,
      emailVerifiedAt: now,
      updatedAt: now,
    })
    .where(eq(profiles.id, uid));

  const { profile } = await getProfileWithSettings(uid);
  return {
    status: 200,
    body: {
      verified: true,
      profile,
    },
  };
}

export async function saveUserPhoneNumber(input: {
  uid: string;
  email: string;
  fallbackName?: string;
  fallbackPicture?: string | null;
  phoneNumber: unknown;
}) {
  const uid = input.uid;
  const email = (input.email || `${uid}@meetup.local`).trim().toLowerCase();
  await getOrCreateProfile(uid, email, input.fallbackName, input.fallbackPicture || null);

  const raw = input.phoneNumber;
  const clearing = raw === null || (typeof raw === 'string' && raw.trim() === '');

  let normalizedPhone: string | null = null;
  if (!clearing) {
    normalizedPhone = normalizePhoneE164(raw);
    if (!normalizedPhone) {
      return {
        status: 400,
        body: {
          error:
            'Enter a valid international mobile number with country code (for example, +919876543210 or +14155551234).',
        },
      };
    }
  }

  const { profile: existing } = await getProfileWithSettings(uid);
  const unchanged = (existing?.phoneNumber || null) === normalizedPhone;

  // Never mark phoneVerified = true here; reset phone verification whenever the number changes or is cleared
  const now = new Date();
  await db
    .update(profiles)
    .set({
      phoneNumber: normalizedPhone,
      ...(unchanged
        ? {}
        : {
            phoneVerified: false,
            phoneVerifiedAt: null,
          }),
      updatedAt: now,
    })
    .where(eq(profiles.id, uid));

  // Invalidate any pending phone OTPs if the user changed/cleared their number
  if (!unchanged) {
    await db
      .update(verificationOtps)
      .set({ consumedAt: now })
      .where(
        and(
          eq(verificationOtps.userId, uid),
          eq(verificationOtps.channel, 'phone'),
          isNull(verificationOtps.consumedAt)
        )
      )
      .catch(() => {});
  }

  const { profile } = await getProfileWithSettings(uid);
  const smsStatus = getSmsProviderStatus();

  return {
    status: 200,
    body: {
      saved: true,
      profile,
      smsProviderConfigured: smsStatus.configured,
      notice: clearing
        ? 'Mobile number removed from your profile.'
        : smsStatus.configured
          ? 'Mobile number saved. You can verify it via SMS OTP.'
          : 'Mobile number saved as Unverified. SMS verification is temporarily unavailable.',
    },
  };
}

export async function requestPhoneOtpForUser(input: {
  uid: string;
  email: string;
  fallbackName?: string;
  fallbackPicture?: string | null;
  phoneNumber: unknown;
  skipRateLimit?: boolean;
}) {
  const uid = input.uid;
  const smsProvider = getActiveSmsProvider();
  if (!smsProvider) {
    return {
      status: 503,
      body: {
        sent: false,
        smsUnavailable: true,
        error:
          'SMS verification is temporarily unavailable. You can save your mobile number now; it will remain Unverified until an SMS provider is configured.',
      },
    };
  }

  if (!input.skipRateLimit && !checkRateLimit(`otp-phone-req:${uid}`, 5, 15 * 60_000)) {
    return {
      status: 429,
      body: {
        error: 'Too many phone verification requests. Please wait 15 minutes before trying again.',
      },
    };
  }

  const normalizedPhone = normalizePhoneE164(input.phoneNumber);
  if (!normalizedPhone) {
    return {
      status: 400,
      body: {
        error:
          'Enter a valid international phone number with country code (for example, +919876543210 or +14155551234).',
      },
    };
  }

  const email = (input.email || `${uid}@meetup.local`).trim().toLowerCase();
  await getOrCreateProfile(uid, email, input.fallbackName, input.fallbackPicture || null);

  const { profile } = await getProfileWithSettings(uid);
  if (profile?.phoneVerified && profile.phoneNumber === normalizedPhone) {
    return {
      status: 200,
      body: {
        alreadyVerified: true,
        sent: false,
        profile,
        notice: 'This mobile number is already verified on your profile.',
      },
    };
  }

  const remainingCooldown = await getRemainingCooldownSeconds(uid, 'phone');
  if (remainingCooldown > 0) {
    return {
      status: 429,
      body: {
        error: `Please wait ${remainingCooldown} second${remainingCooldown === 1 ? '' : 's'} before requesting another SMS code.`,
        retryAfterSeconds: remainingCooldown,
      },
    };
  }

  const now = new Date();
  await db
    .update(verificationOtps)
    .set({ consumedAt: now })
    .where(
      and(
        eq(verificationOtps.userId, uid),
        eq(verificationOtps.channel, 'phone'),
        isNull(verificationOtps.consumedAt)
      )
    );

  const code = generateSixDigitOtp();
  const codeHash = hashOtp(uid, 'phone', normalizedPhone, code);
  const expiresAt = new Date(Date.now() + PHONE_OTP_EXPIRY_MS);

  const [createdOtp] = await db
    .insert(verificationOtps)
    .values({
      userId: uid,
      channel: 'phone',
      target: normalizedPhone,
      codeHash,
      attempts: 0,
      expiresAt,
    })
    .returning({ id: verificationOtps.id });

  const smsRes = await smsProvider.sendOtpSms({
    toPhoneE164: normalizedPhone,
    code,
    expiresMinutes: PHONE_OTP_EXPIRY_MINUTES,
  });

  if (!smsRes.ok) {
    if (createdOtp?.id) {
      await db
        .update(verificationOtps)
        .set({ consumedAt: new Date() })
        .where(eq(verificationOtps.id, createdOtp.id))
        .catch(() => {});
    }
    return {
      status: 502,
      body: {
        sent: false,
        error: smsRes.error || 'Unable to deliver SMS verification code. Please try again later.',
      },
    };
  }

  const maskedTarget = maskPhone(normalizedPhone);
  return {
    status: 200,
    body: {
      sent: true,
      deliveryChannel: 'sms' as const,
      maskedTarget,
      normalizedPhone,
      expiresInSeconds: PHONE_OTP_EXPIRY_MINUTES * 60,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      notice: `A 6-digit verification code was sent by SMS to ${maskedTarget}. It expires in ${PHONE_OTP_EXPIRY_MINUTES} minutes.`,
    },
  };
}

export async function verifyPhoneOtpForUser(input: {
  uid: string;
  phoneNumber: unknown;
  rawCode: unknown;
  skipRateLimit?: boolean;
}) {
  const uid = input.uid;
  const smsProvider = getActiveSmsProvider();
  if (!smsProvider) {
    return {
      status: 503,
      body: {
        verified: false,
        smsUnavailable: true,
        error: 'SMS verification is temporarily unavailable.',
      },
    };
  }

  if (!input.skipRateLimit && !checkRateLimit(`otp-phone-verify:${uid}`, 10, 10 * 60_000)) {
    return {
      status: 429,
      body: { error: 'Too many verification attempts. Please wait a few minutes.' },
    };
  }

  const normalizedPhone = normalizePhoneE164(input.phoneNumber);
  if (!normalizedPhone) {
    return {
      status: 400,
      body: { error: 'Please provide the mobile number you requested the code for.' },
    };
  }

  const rawCode = typeof input.rawCode === 'string' ? input.rawCode.trim() : '';
  if (!/^\d{6}$/.test(rawCode)) {
    return {
      status: 400,
      body: { error: 'Please enter the 6-digit verification code.' },
    };
  }

  const [otpRow] = await db
    .select()
    .from(verificationOtps)
    .where(
      and(
        eq(verificationOtps.userId, uid),
        eq(verificationOtps.channel, 'phone'),
        eq(verificationOtps.target, normalizedPhone),
        isNull(verificationOtps.consumedAt)
      )
    )
    .orderBy(desc(verificationOtps.createdAt))
    .limit(1);

  if (!otpRow) {
    return {
      status: 400,
      body: { error: 'No active SMS verification code found. Please request a new code.' },
    };
  }

  const now = new Date();
  if (otpRow.expiresAt.getTime() < now.getTime()) {
    await db
      .update(verificationOtps)
      .set({ consumedAt: now })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));
    return {
      status: 400,
      body: { error: 'This verification code has expired. Please request a new code.' },
    };
  }

  if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
    await db
      .update(verificationOtps)
      .set({ consumedAt: now })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));
    return {
      status: 400,
      body: { error: 'Too many incorrect attempts. Please request a new verification code.' },
    };
  }

  const candidateHash = hashOtp(uid, 'phone', normalizedPhone, rawCode);
  if (!constantTimeEqualsHex(otpRow.codeHash, candidateHash)) {
    const nextAttempts = otpRow.attempts + 1;
    await db
      .update(verificationOtps)
      .set({
        attempts: nextAttempts,
        ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { consumedAt: now } : {}),
      })
      .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)));

    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      status: 400,
      body: {
        error:
          remaining > 0
            ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Please request a new verification code.',
      },
    };
  }

  // Prevent cross-account verified phone collision only after proving OTP possession
  const [conflict] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.phoneNumber, normalizedPhone),
        eq(profiles.phoneVerified, true),
        ne(profiles.id, uid)
      )
    )
    .limit(1);

  if (conflict) {
    return {
      status: 409,
      body: { error: 'Unable to link this mobile number for verification.' },
    };
  }

  const consumedRows = await db
    .update(verificationOtps)
    .set({ consumedAt: now })
    .where(and(eq(verificationOtps.id, otpRow.id), isNull(verificationOtps.consumedAt)))
    .returning({ id: verificationOtps.id });

  if (consumedRows.length === 0) {
    return {
      status: 409,
      body: { error: 'This verification code has already been used. Please request a new code.' },
    };
  }

  await db
    .update(profiles)
    .set({
      phoneNumber: normalizedPhone,
      phoneVerified: true,
      phoneVerifiedAt: now,
      updatedAt: now,
    })
    .where(eq(profiles.id, uid));

  const { profile } = await getProfileWithSettings(uid);
  return {
    status: 200,
    body: {
      verified: true,
      profile,
    },
  };
}

export function registerVerificationRoutes(app: Express): void {
  // 0. Server-authoritative verification & provider status
  app.get('/api/profile/verification/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = (req.user!.email || `${uid}@meetup.local`).trim().toLowerCase();
      await getOrCreateProfile(uid, email, req.user!.name, req.user!.picture || null);
      const status = await getVerificationStatusForUser(uid);
      res.json(status);
    } catch (error: unknown) {
      console.error('[Verification] Failed to fetch verification status:', error);
      res.status(500).json({ error: 'Unable to load verification status.' });
    }
  });

  // 1. Request Email Verification OTP (Resend only, 10m expiry, 60s cooldown, no fake fallback)
  app.post('/api/profile/verification/email/request', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await requestEmailOtpForUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
        fallbackName: req.user!.name,
        fallbackPicture: req.user!.picture || null,
      });
      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('[Verification] Email OTP request failed:', error);
      res.status(500).json({ error: 'Unable to send email verification code. Please try again.' });
    }
  });

  // 2. Confirm Email Verification OTP (atomic single-use verification)
  app.post('/api/profile/verification/email/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await verifyEmailOtpForUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
        rawCode: req.body?.code,
      });
      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('[Verification] Email OTP verify failed:', error);
      res.status(500).json({ error: 'Failed to verify email code. Please try again.' });
    }
  });

  // 3. Save / Update Mobile Number on Profile (never marks verified without real SMS OTP)
  app.put('/api/profile/phone', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await saveUserPhoneNumber({
        uid: req.user!.uid,
        email: req.user!.email || '',
        fallbackName: req.user!.name,
        fallbackPicture: req.user!.picture || null,
        phoneNumber: req.body?.phoneNumber,
      });
      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('[Verification] Save phone number failed:', error);
      res.status(500).json({ error: 'Unable to save mobile number. Please try again.' });
    }
  });

  // 4. Request Phone SMS OTP (provider-independent; returns 503 honestly if no SMS provider configured)
  app.post('/api/profile/verification/phone/request', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await requestPhoneOtpForUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
        fallbackName: req.user!.name,
        fallbackPicture: req.user!.picture || null,
        phoneNumber: req.body?.phoneNumber,
      });
      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('[Verification] Phone OTP request failed:', error);
      res.status(500).json({ error: 'Unable to send phone verification code. Please try again.' });
    }
  });

  // 5. Confirm Phone SMS OTP (only active when a real SMS provider is configured)
  app.post('/api/profile/verification/phone/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await verifyPhoneOtpForUser({
        uid: req.user!.uid,
        phoneNumber: req.body?.phoneNumber,
        rawCode: req.body?.code,
      });
      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('[Verification] Phone OTP verify failed:', error);
      res.status(500).json({ error: 'Failed to confirm phone number. Please try again.' });
    }
  });
}
