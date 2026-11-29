import crypto from 'node:crypto';
import {
  AccessToken,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  TrackSource,
  TrackType,
  WebhookReceiver,
  type WebhookEvent,
} from 'livekit-server-sdk';
import { Resend } from 'resend';

// Cryptographic passcode hashing (scrypt)
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Simple in-memory sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

// External integration status
export function getIntegrationsStatus() {
  const livekitConfigured = Boolean(
    process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
  );
  const resendConfigured = Boolean(process.env.RESEND_API_KEY);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);

  const resendFrom = process.env.RESEND_FROM_EMAIL || 'Meet-Up <onboarding@resend.dev>';
  const resendTestingDomain = /@resend\.dev>?$/i.test(resendFrom.trim());

  return {
    livekit: {
      configured: livekitConfigured,
      mode: livekitConfigured ? 'livekit' : 'webrtc-fallback',
    },
    resend: {
      configured: resendConfigured,
      testingDomain: resendTestingDomain,
      fromAddress: resendFrom,
    },
    gemini: {
      configured: geminiConfigured,
    },
  };
}

// LiveKit token minting
export async function mintLiveKitToken(input: {
  roomName: string;
  identity: string;
  name: string;
  isHostOrCoHost: boolean;
  canPublish?: boolean;
}) {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;

  if (!url || !apiKey || !apiSecret) {
    return {
      configured: false as const,
      mode: 'webrtc-fallback' as const,
      url: null,
      token: null,
    };
  }

  const at = new AccessToken(apiKey, apiSecret, {
    identity: input.identity,
    name: input.name,
    ttl: '4h',
  });

  at.addGrant({
    roomJoin: true,
    room: input.roomName,
    canPublish: input.canPublish ?? true,
    canSubscribe: true,
    canPublishData: true,
    roomAdmin: input.isHostOrCoHost,
  });

  const token = await at.toJwt();
  return {
    configured: true as const,
    mode: 'livekit' as const,
    url,
    token,
  };
}

function getLiveKitHttpUrl(): string | null {
  const raw = process.env.LIVEKIT_URL;
  if (!raw) return null;
  return raw.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
}

export async function removeLiveKitParticipant(roomName: string, identity: string) {
  const httpUrl = getLiveKitHttpUrl();
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!httpUrl || !apiKey || !apiSecret) return false;

  const client = new RoomServiceClient(httpUrl, apiKey, apiSecret);
  await client.removeParticipant(roomName, identity);
  return true;
}

export async function muteLiveKitParticipantTrack(
  roomName: string,
  identity: string,
  kind: 'audio' | 'video'
): Promise<{ mutedCount: number }> {
  const httpUrl = getLiveKitHttpUrl();
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!httpUrl || !apiKey || !apiSecret) return { mutedCount: 0 };

  try {
    const client = new RoomServiceClient(httpUrl, apiKey, apiSecret);
    const participant = await client.getParticipant(roomName, identity);
    const tracks = participant.tracks || [];
    let mutedCount = 0;

    for (const track of tracks) {
      if (!track.sid || track.muted) continue;
      const isMatch =
        kind === 'audio'
          ? track.source === TrackSource.MICROPHONE || track.type === TrackType.AUDIO
          : track.source === TrackSource.CAMERA ||
            (track.type === TrackType.VIDEO && track.source !== TrackSource.SCREEN_SHARE);
      if (isMatch) {
        try {
          await client.mutePublishedTrack(roomName, identity, track.sid, true);
          mutedCount += 1;
        } catch {
          // Track may already have been unpublished while muting
        }
      }
    }

    return { mutedCount };
  } catch {
    return { mutedCount: 0 };
  }
}

export interface LiveKitServerParticipantDetail {
  identity: string;
  name: string;
  joinedAt?: number;
}

export async function listLiveKitParticipantDetails(
  roomName: string
): Promise<LiveKitServerParticipantDetail[] | null> {
  const httpUrl = getLiveKitHttpUrl();
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!httpUrl || !apiKey || !apiSecret) return null;

  try {
    const client = new RoomServiceClient(httpUrl, apiKey, apiSecret);
    const list = await client.listParticipants(roomName);
    return list
      .filter((p) => Boolean(p.identity))
      .map((p) => ({
        identity: p.identity,
        name: (p.name || '').trim() || 'Participant',
        joinedAt: p.joinedAt ? Number(p.joinedAt) * 1000 : undefined,
      }));
  } catch {
    return null;
  }
}

export async function listLiveKitParticipants(roomName: string): Promise<string[] | null> {
  const details = await listLiveKitParticipantDetails(roomName);
  if (!details) return null;
  return details.map((p) => p.identity);
}

export async function verifyLiveKitWebhook(
  rawBody: string,
  authHeader?: string
): Promise<{ configured: false } | { configured: true; event: WebhookEvent }> {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) {
    return { configured: false };
  }
  const receiver = new WebhookReceiver(apiKey, apiSecret);
  const event = await receiver.receive(rawBody, authHeader);
  return { configured: true, event };
}

export async function startLiveKitRecording(roomName: string) {
  const httpUrl = getLiveKitHttpUrl();
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!httpUrl || !apiKey || !apiSecret) {
    return {
      supported: false as const,
      reason:
        'LiveKit Egress requires LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET plus configured cloud storage egress.',
    };
  }

  const egressClient = new EgressClient(httpUrl, apiKey, apiSecret);
  const storagePath = `recordings/${roomName}-${Date.now()}.mp4`;
  const info = await egressClient.startRoomCompositeEgress(roomName, {
    file: new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: storagePath,
    }),
  });

  return {
    supported: true as const,
    egressId: info.egressId,
    storagePath,
  };
}

export async function stopLiveKitRecording(egressId: string) {
  const httpUrl = getLiveKitHttpUrl();
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!httpUrl || !apiKey || !apiSecret) return false;

  const egressClient = new EgressClient(httpUrl, apiKey, apiSecret);
  await egressClient.stopEgress(egressId);
  return true;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildInviteMailtoUrl(input: {
  to: string;
  senderName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt?: string;
  description?: string;
}): string {
  const subject = `Meet-Up Invitation: ${input.meetingTitle}`;
  const bodyLines = [
    `Hi,`,
    ``,
    `${input.senderName} invited you to join "${input.meetingTitle}" on Meet-Up.`,
    input.scheduledAt ? `When: ${input.scheduledAt}` : '',
    input.description ? `Agenda: ${input.description}` : '',
    ``,
    `Join Meeting: ${input.joinUrl}`,
    `Meeting ID: ${input.meetingCode}`,
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
  return `mailto:${encodeURIComponent(input.to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}

// Resend Email Integration
export async function sendMeetingInvitationEmail(input: {
  to: string;
  senderName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt?: string;
  description?: string;
}) {
  const mailtoUrl = buildInviteMailtoUrl(input);
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      sent: false,
      status: 'pending' as const,
      testingDomainRestricted: false,
      joinUrl: input.joinUrl,
      mailtoUrl,
      note: 'Open Email App to send.',
    };
  }

  const resend = new Resend(apiKey);
  const from = process.env.RESEND_FROM_EMAIL || 'Meet-Up <onboarding@resend.dev>';
  const safeTitle = escapeHtml(input.meetingTitle);
  const safeSender = escapeHtml(input.senderName);
  const safeDesc = escapeHtml(input.description || '');
  const safeCode = escapeHtml(input.meetingCode);
  const safeScheduled = input.scheduledAt ? escapeHtml(input.scheduledAt) : '';
  const safeJoinUrl = /^https?:\/\//i.test(input.joinUrl) ? escapeHtml(input.joinUrl) : '#';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #0b1326; color: #dae2fd; border-radius: 16px;">
      <h2 style="margin: 0 0 8px; color: #ffffff;">Meet-Up Invitation</h2>
      <p style="margin: 0 0 16px; color: #c3c6d7;">${safeSender} invited you to join <strong>${safeTitle}</strong>.</p>
      ${safeScheduled ? `<p style="margin: 0 0 12px; color: #b4c5ff;"><strong>When:</strong> ${safeScheduled}</p>` : ''}
      ${safeDesc ? `<p style="margin: 0 0 16px; color: #c3c6d7;">${safeDesc}</p>` : ''}
      <p style="margin: 0 0 20px; font-family: monospace; color: #4edea3;">Meeting ID: ${safeCode}</p>
      <a href="${safeJoinUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 999px; font-weight: 600;">Join Meeting</a>
      <p style="margin: 18px 0 0; font-size: 12px; color: #94a3b8; word-break: break-all;">Or open directly: ${safeJoinUrl}</p>
    </div>
  `;

  try {
    const result = await resend.emails.send({
      from,
      to: [input.to],
      subject: `Meet-Up Invite: ${input.meetingTitle.replace(/[\r\n]+/g, ' ').slice(0, 140)}`,
      html,
    });
    if (result && typeof result === 'object' && 'error' in result && result.error) {
      const errMsg =
        typeof (result.error as { message?: string }).message === 'string'
          ? (result.error as { message: string }).message
          : 'Email delivery restricted.';
      const isTestingRestriction =
        /testing emails|verify a domain|onboarding@resend\.dev/i.test(errMsg) ||
        /@resend\.dev>?$/i.test(from.trim());
      console.warn('Resend delivery warning:', errMsg);
      return {
        sent: false,
        status: 'pending' as const,
        testingDomainRestricted: isTestingRestriction,
        joinUrl: input.joinUrl,
        mailtoUrl,
        note: 'Open Email App to send.',
      };
    }
    return {
      sent: true,
      status: 'sent' as const,
      testingDomainRestricted: false,
      joinUrl: input.joinUrl,
      mailtoUrl,
      note: 'Email sent.',
    };
  } catch (error) {
    console.error('Resend email delivery error:', error);
    return {
      sent: false,
      status: 'pending' as const,
      testingDomainRestricted: /@resend\.dev>?$/i.test(from.trim()),
      joinUrl: input.joinUrl,
      mailtoUrl,
      note: 'Open Email App to send.',
    };
  }
}
