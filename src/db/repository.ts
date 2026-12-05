import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import { db } from './index.ts';
import {
  invitations,
  meetingHistory,
  meetings,
  messages,
  notifications,
  participants,
  profiles,
  recordings,
  scheduledMeetings,
  userSettings,
} from './schema.ts';

function generateMeetingCode(): string {
  // Exclude visually ambiguous letters (i, l, o, v) so typed codes are never misread
  const letters = 'abcdefghjkmnpqrstuwxyz';
  const seg = (len: number) =>
    Array.from(crypto.randomBytes(len))
      .map((b) => letters[b % letters.length])
      .join('');
  return `${seg(3)}-${seg(4)}-${seg(3)}`;
}

export function extractNormalizedMeetingCode(raw: string): string {
  // Strip invisible zero-width characters & normalize typographic dashes/whitespace
  const cleaned = raw
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim();
  if (!cleaned) return '';

  // 1. Extract ?join=<code> from a full or embedded URL (with or without protocol)
  const joinQueryMatch = cleaned.match(/[?&]join=([a-zA-Z0-9_-]+)/i);
  if (joinQueryMatch?.[1]) {
    return joinQueryMatch[1].trim().toLowerCase();
  }

  // 2. Parse explicit URL if present
  const urlMatch = cleaned.match(/https?:\/\/[^\s]+/i);
  if (urlMatch?.[0]) {
    try {
      const u = new URL(urlMatch[0]);
      const param = u.searchParams.get('join');
      if (param) return param.trim().toLowerCase();
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs.length > 0) return segs[segs.length - 1].trim().toLowerCase();
    } catch {
      // Fall through to pattern extraction
    }
  }

  // 3. Extract explicit standard code pattern (e.g. "ID: abc-defg-hij" or "abc defg hij")
  const dashedMatch = cleaned.match(/\b([a-zA-Z0-9]{3})[\s\-_]+([a-zA-Z0-9]{4})[\s\-_]+([a-zA-Z0-9]{3})\b/);
  if (dashedMatch) {
    return `${dashedMatch[1]}-${dashedMatch[2]}-${dashedMatch[3]}`.toLowerCase();
  }

  // 4. Strip common label prefixes like "Meeting ID:" or "ID:"
  const withoutPrefix = cleaned.replace(/^(?:meeting\s*(?:id|code)|id|code)\s*[:#-]?\s*/i, '').trim();

  // 5. If user typed 10 contiguous letters without hyphens (e.g. "abcdefgehij"), normalize to 3-4-3
  const compact = withoutPrefix.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
  if (/^[a-z]{10}$/.test(compact)) {
    return `${compact.slice(0, 3)}-${compact.slice(3, 7)}-${compact.slice(7, 10)}`;
  }

  return withoutPrefix.toLowerCase();
}

function normalizeProfile<T extends typeof profiles.$inferSelect>(row: T) {
  const emailVerified = Boolean(row.emailVerified);
  const phoneVerified = Boolean(row.phoneVerified);
  return {
    ...row,
    displayName: (row.displayName && row.displayName.trim()) || row.fullName,
    username: row.username || null,
    bio: row.bio || '',
    defaultAvatar: row.defaultAvatar || null,
    emailVerified,
    emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
    phoneNumber: row.phoneNumber || null,
    phoneVerified,
    phoneVerifiedAt: row.phoneVerifiedAt ? row.phoneVerifiedAt.toISOString() : null,
    isVerified: emailVerified && phoneVerified,
  };
}

export async function getOrCreateProfile(
  uid: string,
  email: string,
  fullName?: string,
  avatarUrl?: string | null
) {
  try {
    const safeName = (fullName && fullName.trim()) || email.split('@')[0] || 'MeetUp User';
    const personalCode = generateMeetingCode();

    const safeInitialAvatar =
      typeof avatarUrl === 'string' &&
      avatarUrl.trim() &&
      !avatarUrl.trim().startsWith('blob:') &&
      !avatarUrl.trim().startsWith('data:')
        ? avatarUrl.trim()
        : null;

    const [profile] = await db
      .insert(profiles)
      .values({
        id: uid,
        email,
        fullName: safeName,
        displayName: safeName,
        bio: '',
        avatarUrl: safeInitialAvatar,
        defaultAvatar: null,
        personalMeetingCode: personalCode,
      })
      .onConflictDoUpdate({
        target: profiles.id,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Ensure default settings row exists
    await db
      .insert(userSettings)
      .values({ userId: uid })
      .onConflictDoNothing({ target: userSettings.userId });

    return normalizeProfile(profile);
  } catch (error) {
    console.error('Database query failed (getOrCreateProfile):', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

const DEFAULT_MEETING_PREFS = {
  defaultLayout: 'grid' as const,
  defaultPresenterMode: 'slides' as const,
  autoCaptionsOnJoin: false,
  showConnectionIndicators: true,
};

const DEFAULT_AI_PREFS = {
  defaultAssistantRole: 'meeting_coach' as const,
  defaultAssistantSpeed: 'balanced' as const,
  recapVoice: 'Kore' as const,
  requireConsentPrompt: true,
};

function normalizeSettings<T extends typeof userSettings.$inferSelect>(row: T) {
  return {
    ...row,
    meetingPreferences: {
      ...DEFAULT_MEETING_PREFS,
      ...((row.meetingPreferences as Record<string, unknown> | null) || {}),
    },
    aiPreferences: {
      ...DEFAULT_AI_PREFS,
      ...((row.aiPreferences as Record<string, unknown> | null) || {}),
    },
  };
}

export async function getProfileWithSettings(uid: string) {
  try {
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, uid)).limit(1);
    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, uid))
      .limit(1);
    return {
      profile: profile ? normalizeProfile(profile) : null,
      settings: settings ? normalizeSettings(settings) : null,
    };
  } catch (error) {
    console.error('Database query failed (getProfileWithSettings):', error);
    throw new Error('Failed to load profile settings.', { cause: error });
  }
}

export async function getProfilesByIds(userIds: string[]) {
  if (!userIds.length)
    return new Map<
      string,
      {
        fullName: string;
        displayName: string;
        avatarUrl: string | null;
        defaultAvatar: string | null;
        emailVerified: boolean;
        phoneVerified: boolean;
      }
    >();
  try {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    const rows = await db
      .select({
        id: profiles.id,
        fullName: profiles.fullName,
        displayName: profiles.displayName,
        avatarUrl: profiles.avatarUrl,
        defaultAvatar: profiles.defaultAvatar,
        emailVerified: profiles.emailVerified,
        phoneVerified: profiles.phoneVerified,
      })
      .from(profiles)
      .where(inArray(profiles.id, uniqueIds));

    const map = new Map<
      string,
      {
        fullName: string;
        displayName: string;
        avatarUrl: string | null;
        defaultAvatar: string | null;
        emailVerified: boolean;
        phoneVerified: boolean;
      }
    >();
    rows.forEach((r) => {
      map.set(r.id, {
        fullName: r.fullName,
        displayName: (r.displayName && r.displayName.trim()) || r.fullName,
        avatarUrl: r.avatarUrl || null,
        defaultAvatar: r.defaultAvatar || null,
        emailVerified: Boolean(r.emailVerified),
        phoneVerified: Boolean(r.phoneVerified),
      });
    });
    return map;
  } catch (error) {
    console.error('Database query failed (getProfilesByIds):', error);
    return new Map();
  }
}

export async function findProfileByEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const [row] = await db
      .select()
      .from(profiles)
      .where(sql`lower(${profiles.email}) = ${normalized}`)
      .limit(1);
    return row ? normalizeProfile(row) : null;
  } catch (error) {
    console.error('Database query failed (findProfileByEmail):', error);
    return null;
  }
}

export async function updateProfile(
  uid: string,
  updates: {
    fullName?: string;
    displayName?: string | null;
    username?: string | null;
    bio?: string;
    avatarUrl?: string | null;
    defaultAvatar?: string | null;
  }
) {
  try {
    if (updates.username !== undefined && updates.username !== null && updates.username !== '') {
      const normalizedUsername = updates.username.trim().toLowerCase();
      const [conflict] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            sql`lower(${profiles.username}) = ${normalizedUsername}`,
            ne(profiles.id, uid)
          )
        )
        .limit(1);
      if (conflict) {
        const conflictErr = new Error('That username is already taken. Please choose another.');
        (conflictErr as Error & { statusCode?: number }).statusCode = 409;
        throw conflictErr;
      }
    }

    const [updated] = await db
      .update(profiles)
      .set({
        ...(updates.fullName !== undefined ? { fullName: updates.fullName } : {}),
        ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
        ...(updates.username !== undefined
          ? { username: updates.username ? updates.username.trim().toLowerCase() : null }
          : {}),
        ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
        ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
        ...(updates.defaultAvatar !== undefined ? { defaultAvatar: updates.defaultAvatar } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, uid))
      .returning();
    return updated ? normalizeProfile(updated) : null;
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 409) {
      throw error;
    }
    console.error('Database query failed (updateProfile):', error);
    throw new Error('Failed to update profile.', { cause: error });
  }
}

export async function updateUserSettings(
  uid: string,
  updates: {
    theme?: string;
    language?: string;
    cameraPreference?: string;
    microphonePreference?: string;
    speakerPreference?: string;
    notificationPreferences?: Record<string, boolean>;
    privacyPreferences?: Record<string, boolean>;
    meetingPreferences?: Record<string, unknown>;
    aiPreferences?: Record<string, unknown>;
  }
) {
  try {
    const [updated] = await db
      .insert(userSettings)
      .values({
        userId: uid,
        theme: updates.theme ?? 'dark',
        language: updates.language ?? 'en',
        cameraPreference: updates.cameraPreference ?? 'default',
        microphonePreference: updates.microphonePreference ?? 'default',
        speakerPreference: updates.speakerPreference ?? 'default',
        notificationPreferences: updates.notificationPreferences ?? {
          emailInvites: true,
          meetingReminders: true,
          chatSounds: true,
          recordingReady: true,
        },
        privacyPreferences: updates.privacyPreferences ?? {
          autoMuteOnJoin: false,
          autoCamOffOnJoin: false,
          waitingRoomByDefault: false,
        },
        meetingPreferences: updates.meetingPreferences ?? DEFAULT_MEETING_PREFS,
        aiPreferences: updates.aiPreferences ?? DEFAULT_AI_PREFS,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          ...(updates.theme !== undefined ? { theme: updates.theme } : {}),
          ...(updates.language !== undefined ? { language: updates.language } : {}),
          ...(updates.cameraPreference !== undefined
            ? { cameraPreference: updates.cameraPreference }
            : {}),
          ...(updates.microphonePreference !== undefined
            ? { microphonePreference: updates.microphonePreference }
            : {}),
          ...(updates.speakerPreference !== undefined
            ? { speakerPreference: updates.speakerPreference }
            : {}),
          ...(updates.notificationPreferences !== undefined
            ? { notificationPreferences: updates.notificationPreferences }
            : {}),
          ...(updates.privacyPreferences !== undefined
            ? { privacyPreferences: updates.privacyPreferences }
            : {}),
          ...(updates.meetingPreferences !== undefined
            ? { meetingPreferences: updates.meetingPreferences }
            : {}),
          ...(updates.aiPreferences !== undefined
            ? { aiPreferences: updates.aiPreferences }
            : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    return normalizeSettings(updated);
  } catch (error) {
    console.error('Database query failed (updateUserSettings):', error);
    throw new Error('Failed to update user settings.', { cause: error });
  }
}

export async function createMeeting(input: {
  hostId: string;
  title: string;
  description?: string;
  isPrivate?: boolean;
  passwordHash?: string | null;
  status?: 'active' | 'scheduled';
  meetingCode?: string;
}) {
  try {
    const requestedCode = input.meetingCode?.trim().toLowerCase() || '';
    const safeTitle = input.title.trim() || 'Instant Meeting';
    const safeDescription = (input.description || '').trim();
    const targetStatus = input.status || 'active';

    if (requestedCode) {
      const [existing] = await db
        .select()
        .from(meetings)
        .where(eq(meetings.meetingCode, requestedCode))
        .limit(1);

      if (existing) {
        if (existing.hostId === input.hostId) {
          if (existing.status !== 'ended') {
            return existing;
          }
          // Reactivate host's personal room with a fresh LiveKit/Firestore roomName so the ended room stays archived
          const freshRoomName = `cm-${requestedCode}-${crypto.randomBytes(2).toString('hex')}`;
          const [reactivated] = await db
            .update(meetings)
            .set({
              title: safeTitle,
              description: safeDescription,
              roomName: freshRoomName,
              isPrivate: Boolean(input.isPrivate),
              isLocked: false,
              passwordHash: input.passwordHash ?? null,
              status: targetStatus,
              endedAt: null,
            })
            .where(eq(meetings.id, existing.id))
            .returning();
          return reactivated;
        }
        // Requested code belongs to another user; fall through to generate a fresh unique code
      } else {
        const roomName = `cm-${requestedCode}-${crypto.randomBytes(2).toString('hex')}`;
        const [created] = await db
          .insert(meetings)
          .values({
            meetingCode: requestedCode,
            title: safeTitle,
            description: safeDescription,
            hostId: input.hostId,
            roomName,
            isPrivate: Boolean(input.isPrivate),
            passwordHash: input.passwordHash || null,
            status: targetStatus,
          })
          .returning();
        return created;
      }
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const code = generateMeetingCode();
      const roomName = `cm-${code}-${crypto.randomBytes(2).toString('hex')}`;
      try {
        const [created] = await db
          .insert(meetings)
          .values({
            meetingCode: code,
            title: safeTitle,
            description: safeDescription,
            hostId: input.hostId,
            roomName,
            isPrivate: Boolean(input.isPrivate),
            passwordHash: input.passwordHash || null,
            status: targetStatus,
          })
          .returning();
        return created;
      } catch (err: unknown) {
        const pgCode =
          (err as { code?: string; cause?: { code?: string } })?.code ||
          (err as { cause?: { code?: string } })?.cause?.code;
        if (pgCode === '23505' && attempt < 2) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Could not allocate a unique meeting code.');
  } catch (error) {
    console.error('Database query failed (createMeeting):', error);
    throw new Error('Failed to create meeting.', { cause: error });
  }
}

export async function getMeetingByCode(code: string) {
  try {
    const normalized = extractNormalizedMeetingCode(code);
    if (!normalized) return null;
    const compactAlnum = normalized.replace(/[^a-z0-9]/g, '');

    const lookupConditions = [
      sql`lower(${meetings.meetingCode}) = ${normalized}`,
      sql`lower(${meetings.roomName}) = ${normalized}`,
    ];
    if (compactAlnum.length >= 6) {
      lookupConditions.push(
        sql`replace(lower(${meetings.meetingCode}), '-', '') = ${compactAlnum}`
      );
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(normalized)) {
      lookupConditions.push(eq(meetings.id, normalized));
    }

    const rows = await db
      .select({
        meeting: meetings,
        hostName: profiles.fullName,
        hostEmail: profiles.email,
      })
      .from(meetings)
      .innerJoin(profiles, eq(meetings.hostId, profiles.id))
      .where(or(...lookupConditions))
      .orderBy(
        sql`case when ${meetings.status} = 'active' then 0 when ${meetings.status} = 'scheduled' then 1 else 2 end`,
        desc(meetings.createdAt)
      )
      .limit(1);

    if (rows[0]) {
      return { ...rows[0].meeting, hostName: rows[0].hostName, hostEmail: rows[0].hostEmail };
    }

    // Fallback: resolve a host's Personal Meeting Code even before they first clicked "Open Personal Room"
    const personalConditions = [sql`lower(${profiles.personalMeetingCode}) = ${normalized}`];
    if (compactAlnum.length >= 6) {
      personalConditions.push(
        sql`replace(lower(${profiles.personalMeetingCode}), '-', '') = ${compactAlnum}`
      );
    }
    const [personalOwner] = await db
      .select()
      .from(profiles)
      .where(or(...personalConditions))
      .limit(1);

    if (personalOwner) {
      const ownerName =
        (personalOwner.displayName && personalOwner.displayName.trim()) ||
        personalOwner.fullName ||
        'MeetUp Host';
      const createdPersonal = await createMeeting({
        hostId: personalOwner.id,
        title: `${ownerName}'s Personal Room`,
        description: 'Always-ready personal meeting room',
        meetingCode: personalOwner.personalMeetingCode,
        isPrivate: false,
        status: 'active',
      });
      return {
        ...createdPersonal,
        hostName: personalOwner.fullName,
        hostEmail: personalOwner.email,
      };
    }

    return null;
  } catch (error) {
    console.error('Database query failed (getMeetingByCode):', error);
    throw new Error('Failed to look up meeting.', { cause: error });
  }
}

export async function getMeetingById(id: string) {
  try {
    const [row] = await db
      .select({
        meeting: meetings,
        hostName: profiles.fullName,
      })
      .from(meetings)
      .innerJoin(profiles, eq(meetings.hostId, profiles.id))
      .where(eq(meetings.id, id))
      .limit(1);
    return row ? { ...row.meeting, hostName: row.hostName } : null;
  } catch (error) {
    console.error('Database query failed (getMeetingById):', error);
    throw new Error('Failed to load meeting details.', { cause: error });
  }
}

export async function getMeetingByRoomName(roomName: string) {
  try {
    const [row] = await db
      .select()
      .from(meetings)
      .where(eq(meetings.roomName, roomName))
      .limit(1);
    return row || null;
  } catch (error) {
    console.error('Database query failed (getMeetingByRoomName):', error);
    throw new Error('Failed to resolve meeting by room name.', { cause: error });
  }
}

export async function updateMeeting(
  meetingId: string,
  updates: {
    title?: string;
    description?: string;
    isPrivate?: boolean;
    isLocked?: boolean;
    allowChat?: boolean;
    allowScreenShare?: boolean;
    status?: string;
    endedAt?: Date | null;
  }
) {
  try {
    const [updated] = await db
      .update(meetings)
      .set(updates)
      .where(eq(meetings.id, meetingId))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Database query failed (updateMeeting):', error);
    throw new Error('Failed to update meeting.', { cause: error });
  }
}

export async function transferMeetingHost(
  meetingId: string,
  currentHostId: string,
  newHostUserId: string
) {
  try {
    const [updated] = await db
      .update(meetings)
      .set({ hostId: newHostUserId })
      .where(and(eq(meetings.id, meetingId), eq(meetings.hostId, currentHostId)))
      .returning();

    if (!updated) return null;

    // Demote old host's active participant rows and promote new host's active participant rows
    await db
      .update(participants)
      .set({ role: 'participant' })
      .where(
        and(
          eq(participants.meetingId, meetingId),
          eq(participants.userId, currentHostId),
          isNull(participants.leftAt)
        )
      );

    await db
      .update(participants)
      .set({ role: 'host' })
      .where(
        and(
          eq(participants.meetingId, meetingId),
          eq(participants.userId, newHostUserId),
          isNull(participants.leftAt)
        )
      );

    return updated;
  } catch (error) {
    console.error('Database query failed (transferMeetingHost):', error);
    throw new Error('Failed to transfer meeting host role.', { cause: error });
  }
}

export async function listUserRecentMeetings(userId: string) {
  try {
    const rows = await db
      .select({
        meeting: meetings,
        hostName: profiles.fullName,
      })
      .from(meetings)
      .innerJoin(profiles, eq(meetings.hostId, profiles.id))
      .where(eq(meetings.hostId, userId))
      .orderBy(desc(meetings.createdAt))
      .limit(25);
    return rows.map((r) => ({ ...r.meeting, hostName: r.hostName }));
  } catch (error) {
    console.error('Database query failed (listUserRecentMeetings):', error);
    throw new Error('Failed to load meetings.', { cause: error });
  }
}

export async function recordParticipantJoin(input: {
  meetingId: string;
  userId: string;
  displayName: string;
  role: 'host' | 'co_host' | 'participant';
  isMuted: boolean;
  cameraEnabled: boolean;
}) {
  try {
    const [participant] = await db
      .insert(participants)
      .values({
        meetingId: input.meetingId,
        userId: input.userId,
        displayName: input.displayName,
        role: input.role,
        isMuted: input.isMuted,
        cameraEnabled: input.cameraEnabled,
      })
      .returning();

    const [historyRow] = await db
      .insert(meetingHistory)
      .values({
        meetingId: input.meetingId,
        userId: input.userId,
        joinedAt: new Date(),
        duration: 0,
      })
      .returning();

    return { participant, historyId: historyRow.id };
  } catch (error) {
    console.error('Database query failed (recordParticipantJoin):', error);
    throw new Error('Failed to record meeting join.', { cause: error });
  }
}

export async function recordParticipantLeave(input: {
  meetingId: string;
  userId: string;
  historyId?: number;
  durationSeconds?: number;
}) {
  try {
    const now = new Date();
    await db
      .update(participants)
      .set({ leftAt: now })
      .where(
        and(
          eq(participants.meetingId, input.meetingId),
          eq(participants.userId, input.userId),
          isNull(participants.leftAt)
        )
      );

    if (input.historyId) {
      await db
        .update(meetingHistory)
        .set({
          leftAt: now,
          duration: Math.max(0, Math.floor(input.durationSeconds || 0)),
        })
        .where(
          and(
            eq(meetingHistory.id, input.historyId),
            eq(meetingHistory.userId, input.userId),
            isNull(meetingHistory.leftAt)
          )
        );
    } else {
      const [openHistory] = await db
        .select()
        .from(meetingHistory)
        .where(
          and(
            eq(meetingHistory.meetingId, input.meetingId),
            eq(meetingHistory.userId, input.userId),
            isNull(meetingHistory.leftAt)
          )
        )
        .orderBy(desc(meetingHistory.joinedAt))
        .limit(1);

      if (openHistory) {
        const computedDuration =
          input.durationSeconds !== undefined
            ? Math.max(0, Math.floor(input.durationSeconds))
            : Math.max(0, Math.floor((now.getTime() - openHistory.joinedAt.getTime()) / 1000));
        await db
          .update(meetingHistory)
          .set({ leftAt: now, duration: computedDuration })
          .where(eq(meetingHistory.id, openHistory.id));
      }
    }
  } catch (error) {
    console.error('Database query failed (recordParticipantLeave):', error);
    throw new Error('Failed to update leave timestamp.', { cause: error });
  }
}

export async function markParticipantLeftByRoomName(roomName: string, userId: string) {
  const meeting = await getMeetingByRoomName(roomName);
  if (!meeting) return null;
  await recordParticipantLeave({
    meetingId: meeting.id,
    userId,
  });
  return meeting;
}

export async function listActiveMeetingParticipants(meetingId: string) {
  try {
    const rows = await db
      .select()
      .from(participants)
      .where(and(eq(participants.meetingId, meetingId), isNull(participants.leftAt)))
      .orderBy(desc(participants.joinedAt));

    const deduped = new Map<
      string,
      {
        userId: string;
        displayName: string;
        role: 'host' | 'co_host' | 'participant';
        isMuted: boolean;
        cameraEnabled: boolean;
        joinedAt: Date;
      }
    >();

    for (const row of rows) {
      if (!deduped.has(row.userId)) {
        const normalizedRole: 'host' | 'co_host' | 'participant' =
          row.role === 'host' || row.role === 'co_host' ? row.role : 'participant';
        deduped.set(row.userId, {
          userId: row.userId,
          displayName: row.displayName || 'Participant',
          role: normalizedRole,
          isMuted: Boolean(row.isMuted),
          cameraEnabled: row.cameraEnabled !== false,
          joinedAt: row.joinedAt,
        });
      }
    }

    return Array.from(deduped.values());
  } catch (error) {
    console.error('Database query failed (listActiveMeetingParticipants):', error);
    return [];
  }
}

export async function saveMessageToDb(input: {
  meetingId: string;
  senderId: string;
  senderName: string;
  message: string;
  messageType?: string;
}) {
  try {
    const [saved] = await db
      .insert(messages)
      .values({
        meetingId: input.meetingId,
        senderId: input.senderId,
        senderName: input.senderName,
        message: input.message.slice(0, 2000),
        messageType: input.messageType || 'text',
      })
      .returning();
    return saved;
  } catch (error) {
    console.error('Database query failed (saveMessageToDb):', error);
    throw new Error('Failed to archive message.', { cause: error });
  }
}

export async function listMeetingMessages(meetingId: string) {
  try {
    return await db
      .select()
      .from(messages)
      .where(eq(messages.meetingId, meetingId))
      .orderBy(messages.createdAt);
  } catch (error) {
    console.error('Database query failed (listMeetingMessages):', error);
    throw new Error('Failed to load meeting messages.', { cause: error });
  }
}

export async function createScheduledMeeting(input: {
  hostId: string;
  meetingId: string;
  title: string;
  description: string;
  scheduledAt: Date;
  duration: number;
  timezone: string;
  recurringRule: string;
  reminderMinutesBefore?: number;
}) {
  try {
    const [created] = await db
      .insert(scheduledMeetings)
      .values({
        hostId: input.hostId,
        meetingId: input.meetingId,
        title: input.title,
        description: input.description,
        scheduledAt: input.scheduledAt,
        duration: input.duration,
        timezone: input.timezone,
        recurringRule: input.recurringRule,
        reminderMinutesBefore: Math.min(60, Math.max(5, Number(input.reminderMinutesBefore) || 15)),
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed (createScheduledMeeting):', error);
    throw new Error('Failed to schedule meeting.', { cause: error });
  }
}

export async function getScheduledMeetingById(scheduleId: string, hostId: string) {
  try {
    const [row] = await db
      .select({
        schedule: scheduledMeetings,
        meetingCode: meetings.meetingCode,
        roomName: meetings.roomName,
        hostName: profiles.fullName,
        hostEmail: profiles.email,
      })
      .from(scheduledMeetings)
      .innerJoin(meetings, eq(scheduledMeetings.meetingId, meetings.id))
      .innerJoin(profiles, eq(scheduledMeetings.hostId, profiles.id))
      .where(and(eq(scheduledMeetings.id, scheduleId), eq(scheduledMeetings.hostId, hostId)))
      .limit(1);
    return row || null;
  } catch (error) {
    console.error('Database query failed (getScheduledMeetingById):', error);
    return null;
  }
}

export async function listScheduledMeetings(userId: string, userEmail?: string) {
  try {
    const rows = await db
      .select({
        schedule: scheduledMeetings,
        meetingCode: meetings.meetingCode,
        roomName: meetings.roomName,
        isPrivate: meetings.isPrivate,
        status: meetings.status,
        hostName: profiles.fullName,
      })
      .from(scheduledMeetings)
      .innerJoin(meetings, eq(scheduledMeetings.meetingId, meetings.id))
      .innerJoin(profiles, eq(scheduledMeetings.hostId, profiles.id))
      .where(eq(scheduledMeetings.hostId, userId))
      .orderBy(scheduledMeetings.scheduledAt);

    // Also include scheduled meetings where the user was invited by email
    let invitedRows: typeof rows = [];
    if (userEmail) {
      invitedRows = await db
        .select({
          schedule: scheduledMeetings,
          meetingCode: meetings.meetingCode,
          roomName: meetings.roomName,
          isPrivate: meetings.isPrivate,
          status: meetings.status,
          hostName: profiles.fullName,
        })
        .from(invitations)
        .innerJoin(meetings, eq(invitations.meetingId, meetings.id))
        .innerJoin(scheduledMeetings, eq(scheduledMeetings.meetingId, meetings.id))
        .innerJoin(profiles, eq(scheduledMeetings.hostId, profiles.id))
        .where(
          and(
            eq(invitations.recipientEmail, userEmail.toLowerCase()),
            gte(scheduledMeetings.scheduledAt, new Date(Date.now() - 86400000))
          )
        );
    }

    const byId = new Map<string, (typeof rows)[number]>();
    for (const r of [...rows, ...invitedRows]) {
      byId.set(r.schedule.id, r);
    }

    return Array.from(byId.values())
      .sort((a, b) => a.schedule.scheduledAt.getTime() - b.schedule.scheduledAt.getTime())
      .map((r) => ({
        ...r.schedule,
        meetingCode: r.meetingCode,
        roomName: r.roomName,
        isPrivate: r.isPrivate,
        status: r.status,
        hostName: r.hostName,
      }));
  } catch (error) {
    console.error('Database query failed (listScheduledMeetings):', error);
    throw new Error('Failed to fetch scheduled meetings.', { cause: error });
  }
}

export async function updateScheduledMeeting(
  scheduleId: string,
  hostId: string,
  updates: {
    title?: string;
    description?: string;
    scheduledAt?: Date;
    duration?: number;
    timezone?: string;
    recurringRule?: string;
    reminderMinutesBefore?: number;
    reminderSentAt?: Date | null;
  }
) {
  try {
    const [updated] = await db
      .update(scheduledMeetings)
      .set(updates)
      .where(and(eq(scheduledMeetings.id, scheduleId), eq(scheduledMeetings.hostId, hostId)))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Database query failed (updateScheduledMeeting):', error);
    throw new Error('Failed to update scheduled meeting.', { cause: error });
  }
}

export async function deleteScheduledMeeting(scheduleId: string, hostId: string) {
  try {
    const [deleted] = await db
      .delete(scheduledMeetings)
      .where(and(eq(scheduledMeetings.id, scheduleId), eq(scheduledMeetings.hostId, hostId)))
      .returning();
    return deleted || null;
  } catch (error) {
    console.error('Database query failed (deleteScheduledMeeting):', error);
    throw new Error('Failed to cancel scheduled meeting.', { cause: error });
  }
}

export async function createInvitation(input: {
  meetingId: string;
  senderId: string;
  recipientEmail: string;
  invitationStatus: string;
  providerEmailId?: string | null;
  emailLogId?: string | null;
}) {
  try {
    const normalizedRecipient = input.recipientEmail.trim().toLowerCase();
    const [existing] = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.meetingId, input.meetingId),
          sql`lower(${invitations.recipientEmail}) = ${normalizedRecipient}`
        )
      )
      .orderBy(desc(invitations.createdAt))
      .limit(1);

    // Avoid duplicating invitation rows for the same meeting + recipient; update status & provider ID in place
    if (existing) {
      const [updated] = await db
        .update(invitations)
        .set({
          invitationStatus: input.invitationStatus,
          ...(input.providerEmailId !== undefined ? { providerEmailId: input.providerEmailId } : {}),
          ...(input.emailLogId !== undefined ? { emailLogId: input.emailLogId } : {}),
          updatedAt: new Date(),
        })
        .where(eq(invitations.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(invitations)
      .values({
        meetingId: input.meetingId,
        senderId: input.senderId,
        recipientEmail: normalizedRecipient,
        invitationStatus: input.invitationStatus,
        providerEmailId: input.providerEmailId || null,
        emailLogId: input.emailLogId || null,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed (createInvitation):', error);
    throw new Error('Failed to save invitation.', { cause: error });
  }
}

export async function listMeetingInvitations(meetingId: string) {
  try {
    return await db
      .select()
      .from(invitations)
      .where(eq(invitations.meetingId, meetingId))
      .orderBy(desc(invitations.createdAt));
  } catch (error) {
    console.error('Database query failed (listMeetingInvitations):', error);
    throw new Error('Failed to list invitations.', { cause: error });
  }
}

export async function listUserMeetingHistory(userId: string) {
  try {
    const rows = await db
      .select({
        history: meetingHistory,
        meetingTitle: meetings.title,
        meetingCode: meetings.meetingCode,
        meetingStatus: meetings.status,
        hostId: meetings.hostId,
        hostName: profiles.fullName,
        participantCount: sql<number>`(SELECT COUNT(DISTINCT user_id)::int FROM participants WHERE participants.meeting_id = ${meetings.id})`,
      })
      .from(meetingHistory)
      .innerJoin(meetings, eq(meetingHistory.meetingId, meetings.id))
      .innerJoin(profiles, eq(meetings.hostId, profiles.id))
      .where(eq(meetingHistory.userId, userId))
      .orderBy(desc(meetingHistory.joinedAt))
      .limit(50);

    return rows.map((r) => ({
      ...r.history,
      meetingTitle: r.meetingTitle,
      meetingCode: r.meetingCode,
      meetingStatus: r.meetingStatus,
      hostId: r.hostId,
      hostName: r.hostName,
      participantCount: r.participantCount || 1,
    }));
  } catch (error) {
    console.error('Database query failed (listUserMeetingHistory):', error);
    throw new Error('Failed to fetch meeting history.', { cause: error });
  }
}

export async function saveMeetingSummary(
  meetingId: string,
  userId: string,
  summaryPayload: Record<string, unknown>
) {
  try {
    const [existingRow] = await db
      .select()
      .from(meetingHistory)
      .where(and(eq(meetingHistory.meetingId, meetingId), eq(meetingHistory.userId, userId)))
      .orderBy(desc(meetingHistory.joinedAt))
      .limit(1);

    if (existingRow) {
      const [updated] = await db
        .update(meetingHistory)
        .set({ aiSummary: summaryPayload })
        .where(eq(meetingHistory.id, existingRow.id))
        .returning();
      return updated;
    }

    const [inserted] = await db
      .insert(meetingHistory)
      .values({
        meetingId,
        userId,
        aiSummary: summaryPayload,
        duration: 0,
      })
      .returning();
    return inserted;
  } catch (error) {
    console.error('Database query failed (saveMeetingSummary):', error);
    throw new Error('Failed to save AI meeting summary.', { cause: error });
  }
}

export async function saveMeetingFeedback(
  historyId: number,
  userId: string,
  rating: number,
  comment: string
) {
  try {
    const [updated] = await db
      .update(meetingHistory)
      .set({
        feedbackRating: Math.min(5, Math.max(1, Math.round(rating))),
        feedbackComment: comment.slice(0, 1000),
      })
      .where(and(eq(meetingHistory.id, historyId), eq(meetingHistory.userId, userId)))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Database query failed (saveMeetingFeedback):', error);
    throw new Error('Failed to submit feedback.', { cause: error });
  }
}

export async function listUserRecordings(userId: string) {
  try {
    const rows = await db
      .select({
        recording: recordings,
        meetingTitle: meetings.title,
        meetingCode: meetings.meetingCode,
      })
      .from(recordings)
      .innerJoin(meetings, eq(recordings.meetingId, meetings.id))
      .where(eq(recordings.hostId, userId))
      .orderBy(desc(recordings.createdAt));

    return rows.map((r) => ({
      ...r.recording,
      meetingTitle: r.meetingTitle,
      meetingCode: r.meetingCode,
    }));
  } catch (error) {
    console.error('Database query failed (listUserRecordings):', error);
    throw new Error('Failed to fetch recordings.', { cause: error });
  }
}

export async function createRecordingRecord(input: {
  meetingId: string;
  hostId: string;
  egressId?: string | null;
  title: string;
  recordingUrl?: string | null;
  storagePath: string;
  duration?: number;
  status?: string;
}) {
  try {
    const [created] = await db
      .insert(recordings)
      .values({
        meetingId: input.meetingId,
        hostId: input.hostId,
        egressId: input.egressId || null,
        title: input.title,
        recordingUrl: input.recordingUrl || null,
        storagePath: input.storagePath,
        duration: input.duration || 0,
        status: input.status || 'recording',
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed (createRecordingRecord):', error);
    throw new Error('Failed to create recording entry.', { cause: error });
  }
}

export async function isUserMeetingMember(meetingId: string, userId: string): Promise<boolean> {
  try {
    const [meetingRow] = await db
      .select({ hostId: meetings.hostId })
      .from(meetings)
      .where(eq(meetings.id, meetingId))
      .limit(1);
    if (!meetingRow) return false;
    if (meetingRow.hostId === userId) return true;

    const [participantRow] = await db
      .select({ id: participants.id })
      .from(participants)
      .where(and(eq(participants.meetingId, meetingId), eq(participants.userId, userId)))
      .limit(1);
    return Boolean(participantRow);
  } catch (error) {
    console.error('Database query failed (isUserMeetingMember):', error);
    return false;
  }
}

export async function getRecordingByEgressId(egressId: string) {
  try {
    const [row] = await db
      .select()
      .from(recordings)
      .where(eq(recordings.egressId, egressId))
      .limit(1);
    return row || null;
  } catch (error) {
    console.error('Database query failed (getRecordingByEgressId):', error);
    return null;
  }
}

export async function getRecordingById(recordingId: string) {
  try {
    const [row] = await db
      .select()
      .from(recordings)
      .where(eq(recordings.id, recordingId))
      .limit(1);
    return row || null;
  } catch (error) {
    console.error('Database query failed (getRecordingById):', error);
    return null;
  }
}

export async function deleteRecordingRecord(recordingId: string, hostId: string) {
  try {
    const [deleted] = await db
      .delete(recordings)
      .where(and(eq(recordings.id, recordingId), eq(recordings.hostId, hostId)))
      .returning();
    return deleted || null;
  } catch (error) {
    console.error('Database query failed (deleteRecordingRecord):', error);
    throw new Error('Failed to delete recording.', { cause: error });
  }
}

export async function createNotification(input: {
  userId: string;
  title: string;
  message: string;
  notificationType?: string;
}) {
  try {
    const [created] = await db
      .insert(notifications)
      .values({
        userId: input.userId,
        title: input.title,
        message: input.message,
        notificationType: input.notificationType || 'system',
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed (createNotification):', error);
    throw new Error('Failed to create notification.', { cause: error });
  }
}

export async function syncPendingInvitationsToNotifications(
  userId: string,
  userEmail?: string | null
) {
  const normalizedEmail = (userEmail || '').trim().toLowerCase();
  if (!normalizedEmail) return;
  try {
    const inviteRows = await db
      .select({
        invitationId: invitations.id,
        meetingId: invitations.meetingId,
        createdAt: invitations.createdAt,
        meetingTitle: meetings.title,
        meetingCode: meetings.meetingCode,
        senderName: profiles.fullName,
      })
      .from(invitations)
      .innerJoin(meetings, eq(invitations.meetingId, meetings.id))
      .leftJoin(profiles, eq(invitations.senderId, profiles.id))
      .where(sql`lower(${invitations.recipientEmail}) = ${normalizedEmail}`)
      .orderBy(desc(invitations.createdAt))
      .limit(20);

    if (inviteRows.length === 0) return;

    const existingNotifs = await db
      .select({
        message: notifications.message,
      })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.notificationType, 'invite')));

    const existingInviteCodes = new Set<string>();
    for (const n of existingNotifs) {
      const m = n.message.match(/ID:\s*([a-z0-9-]{6,24})/i);
      if (m?.[1]) {
        existingInviteCodes.add(m[1].toLowerCase());
      }
    }

    const seenNewCodes = new Set<string>();
    for (const inv of inviteRows) {
      const codeLower = (inv.meetingCode || '').toLowerCase();
      if (!codeLower || existingInviteCodes.has(codeLower) || seenNewCodes.has(codeLower)) {
        continue;
      }
      seenNewCodes.add(codeLower);
      const sender = inv.senderName?.trim() || 'A MeetUp host';
      await db.insert(notifications).values({
        userId,
        title: `Meeting invite: ${inv.meetingTitle}`,
        message: `${sender} invited you to join "${inv.meetingTitle}" (ID: ${inv.meetingCode}).`,
        notificationType: 'invite',
      });
    }
  } catch (error) {
    console.warn('Non-fatal invitation-to-notification sync warning:', error);
  }
}

export async function listUserNotifications(userId: string) {
  try {
    return await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isDismissed, false)))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
  } catch (error) {
    console.error('Database query failed (listUserNotifications):', error);
    throw new Error('Failed to load notifications.', { cause: error });
  }
}

export async function markAllNotificationsRead(userId: string) {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.userId, userId), eq(notifications.isDismissed, false)));
  } catch (error) {
    console.error('Database query failed (markAllNotificationsRead):', error);
    throw new Error('Failed to update notifications.', { cause: error });
  }
}

export async function markNotificationRead(userId: string, notificationId: number) {
  try {
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Database query failed (markNotificationRead):', error);
    throw new Error('Failed to mark notification as read.', { cause: error });
  }
}

export async function deleteNotification(userId: string, notificationId: number) {
  try {
    const updated = await db
      .update(notifications)
      .set({ isDismissed: true, isRead: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
      .returning({ id: notifications.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database query failed (deleteNotification):', error);
    throw new Error('Failed to delete notification.', { cause: error });
  }
}

export async function clearAllNotifications(userId: string) {
  try {
    await db
      .update(notifications)
      .set({ isDismissed: true, isRead: true })
      .where(and(eq(notifications.userId, userId), eq(notifications.isDismissed, false)));
  } catch (error) {
    console.error('Database query failed (clearAllNotifications):', error);
    throw new Error('Failed to clear notifications.', { cause: error });
  }
}
