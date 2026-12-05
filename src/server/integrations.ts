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
import { getResendConfigSummary } from './email/resend.ts';
export { buildInviteMailtoUrl, sendMeetingInvitationEmail } from './email/emailService.ts';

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
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const resendSummary = getResendConfigSummary();

  return {
    livekit: {
      configured: livekitConfigured,
      mode: livekitConfigured ? 'livekit' : 'webrtc-fallback',
    },
    resend: {
      configured: resendSummary.configured,
      testingDomain: resendSummary.testingDomain,
      productionReady: resendSummary.productionReady,
      webhookConfigured: resendSummary.webhookSecretConfigured,
      mode: resendSummary.mode,
      fromAddress: resendSummary.fromAddress,
    },
    gemini: {
      configured: geminiConfigured,
    },
  };
}

export function parseLiveKitFounderMetadata(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = JSON.parse(raw) as { isFounder?: unknown };
    return parsed?.isFounder === true;
  } catch {
    return false;
  }
}

// LiveKit token minting
export async function mintLiveKitToken(input: {
  roomName: string;
  identity: string;
  name: string;
  isHostOrCoHost: boolean;
  isFounder?: boolean;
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

  const verifiedFounder = input.isFounder === true;
  const at = new AccessToken(apiKey, apiSecret, {
    identity: input.identity,
    name: input.name,
    metadata: JSON.stringify({ isFounder: verifiedFounder }),
    ttl: '4h',
  });

  at.addGrant({
    roomJoin: true,
    room: input.roomName,
    canPublish: input.canPublish ?? true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: false,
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
  kind: 'audio' | 'video' | 'screen'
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
          ? track.source === TrackSource.MICROPHONE ||
            (track.type === TrackType.AUDIO && track.source !== TrackSource.SCREEN_SHARE_AUDIO)
          : kind === 'video'
            ? track.source === TrackSource.CAMERA ||
              (track.type === TrackType.VIDEO && track.source !== TrackSource.SCREEN_SHARE)
            : track.source === TrackSource.SCREEN_SHARE ||
              track.source === TrackSource.SCREEN_SHARE_AUDIO;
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
  isFounder: boolean;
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
        isFounder: parseLiveKitFounderMetadata(p.metadata),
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
