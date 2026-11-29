import { onIdTokenChanged } from 'firebase/auth';
import { auth } from './firebase';
import type {
  IntegrationsStatus,
  MeetingHistoryRecord,
  MeetingRecord,
  NotificationRecord,
  RecordingRecord,
  ScheduledMeetingRecord,
  StructuredMeetingSummary,
  UserProfile,
  UserSettings,
} from '../types/connectmeet';

let cachedIdToken: string | null = null;

// Keep an in-memory ID token warm so synchronous pagehide keepalive requests can authenticate
onIdTokenChanged(auth, (user) => {
  if (!user) {
    cachedIdToken = null;
    return;
  }
  user
    .getIdToken()
    .then((token) => {
      cachedIdToken = token;
    })
    .catch(() => {
      cachedIdToken = null;
    });
});

export function getCachedIdToken(): string | null {
  return cachedIdToken;
}

export function clearCachedAuthToken(): void {
  cachedIdToken = null;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  cachedIdToken = token;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function requestJson<T>(url: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const headers: Record<string, string> = authenticated
    ? await getAuthHeaders()
    : { 'Content-Type': 'application/json' };

  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getConfigStatus: () => requestJson<IntegrationsStatus>('/api/config/status', {}, false),

  getProfile: () =>
    requestJson<{ profile: UserProfile | null; settings: UserSettings | null }>('/api/profile'),

  updateProfile: (body: {
    fullName?: string;
    displayName?: string | null;
    username?: string | null;
    bio?: string;
    avatarUrl?: string | null;
    defaultAvatar?: string | null;
  }) =>
    requestJson<{ profile: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  uploadProfilePhoto: async (
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ avatarUrl: string; profile: UserProfile }> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in to upload a profile photo.');
    }
    const token = await user.getIdToken();
    cachedIdToken = token;

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/profile/photo');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Content-Type', file.type || 'image/jpeg');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        let parsed: { avatarUrl?: string; profile?: UserProfile; error?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.avatarUrl && parsed.profile) {
          onProgress?.(100);
          resolve({ avatarUrl: parsed.avatarUrl, profile: parsed.profile });
        } else {
          reject(new Error(parsed.error || `Photo upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading profile photo. Please try again.'));
      };

      xhr.onabort = () => {
        reject(new Error('Photo upload was cancelled.'));
      };

      xhr.send(file);
    });
  },

  deleteProfilePhoto: () =>
    requestJson<{ profile: UserProfile }>('/api/profile/photo', {
      method: 'DELETE',
    }),

  updateSettings: (body: Partial<UserSettings>) =>
    requestJson<{ settings: UserSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  listMeetings: () => requestJson<{ meetings: MeetingRecord[] }>('/api/meetings'),

  createMeeting: (body: {
    title: string;
    description?: string;
    isPrivate?: boolean;
    passcode?: string;
    status?: 'active' | 'scheduled';
    meetingCode?: string;
  }) =>
    requestJson<{ meeting: MeetingRecord }>('/api/meetings', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  lookupMeeting: (code: string) =>
    requestJson<{ meeting: MeetingRecord }>(`/api/meetings/lookup/${encodeURIComponent(code)}`),

  joinMeeting: (
    meetingId: string,
    body: {
      displayName: string;
      passcode?: string;
      isMuted: boolean;
      cameraEnabled: boolean;
      admitted?: boolean;
    }
  ) =>
    requestJson<{
      meeting: MeetingRecord;
      role: 'host' | 'co_host' | 'participant';
      historyId: number;
      livekit: {
        configured: boolean;
        mode: 'livekit' | 'webrtc-fallback';
        url: string | null;
        token: string | null;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/join`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  requestWaitingRoom: (meetingId: string, body: { displayName: string }) =>
    requestJson<{
      request: {
        id: string;
        meetingId: string;
        roomId: string;
        userId: string;
        displayName: string;
        avatarUrl: string | null;
        defaultAvatar: string | null;
        status: 'pending' | 'admitted' | 'denied';
        requestedAt: number;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/waiting-room`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getWaitingRoomStatus: (meetingId: string) =>
    requestJson<{
      status: 'pending' | 'admitted' | 'denied' | 'ended' | 'none';
      meetingStatus: string;
      isPrivate: boolean;
      isLocked: boolean;
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/waiting-room/status`),

  listWaitingRoom: (meetingId: string) =>
    requestJson<{
      requests: Array<{
        id: string;
        meetingId: string;
        roomId: string;
        userId: string;
        displayName: string;
        avatarUrl: string | null;
        defaultAvatar: string | null;
        status: 'pending' | 'admitted' | 'denied';
        requestedAt: number;
      }>;
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/waiting-room`),

  resolveWaitingRoom: (meetingId: string, targetUserId: string, status: 'admitted' | 'denied') =>
    requestJson<{
      request: {
        id: string;
        userId: string;
        displayName: string;
        status: 'admitted' | 'denied';
      };
    }>(
      `/api/meetings/${encodeURIComponent(meetingId)}/waiting-room/${encodeURIComponent(targetUserId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ status }),
      }
    ),

  leaveMeeting: (meetingId: string, body: { historyId?: number; durationSeconds?: number }) =>
    requestJson<{ ok: boolean }>(`/api/meetings/${encodeURIComponent(meetingId)}/leave`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  leaveMeetingKeepalive: (
    meetingId: string,
    body: { historyId?: number; durationSeconds?: number }
  ) => {
    const token = cachedIdToken;
    if (!token) return;
    try {
      void fetch(`/api/meetings/${encodeURIComponent(meetingId)}/leave`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
    } catch {
      // Best-effort exit request
    }
  },

  sendHeartbeat: (
    meetingId: string,
    state?: {
      displayName?: string;
      isMuted?: boolean;
      cameraEnabled?: boolean;
      isScreenSharing?: boolean;
    }
  ) =>
    requestJson<{
      ok: boolean;
      serverTime: number;
      myMediaControl?: {
        micAllowed: boolean;
        cameraAllowed: boolean;
        muteSeq: number;
        cameraOffSeq: number;
        updatedAt: number;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/heartbeat`, {
      method: 'POST',
      body: JSON.stringify(state || {}),
    }),

  getActiveSessions: (meetingId: string) =>
    requestJson<{
      hostId?: string;
      roomSettings?: {
        isLocked: boolean;
        isPrivate: boolean;
        allowChat: boolean;
        allowScreenShare: boolean;
        status: string;
      };
      myMediaControl?: {
        micAllowed: boolean;
        cameraAllowed: boolean;
        muteSeq: number;
        cameraOffSeq: number;
        updatedAt: number;
      };
      activeUserIds: string[];
      livekitParticipantIds: string[] | null;
      participants: Array<{
        userId: string;
        displayName: string;
        avatarUrl?: string | null;
        defaultAvatar?: string | null;
        role: 'host' | 'co_host' | 'participant';
        isMuted: boolean;
        cameraEnabled: boolean;
        isScreenSharing: boolean;
        micAllowed?: boolean;
        cameraAllowed?: boolean;
      }>;
      source: 'livekit' | 'heartbeat';
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/active-sessions`),

  controlParticipantMedia: (
    meetingId: string,
    body: {
      targetUserId: string;
      micAllowed?: boolean;
      cameraAllowed?: boolean;
      muteNow?: boolean;
      turnOffCameraNow?: boolean;
    }
  ) =>
    requestJson<{
      ok: boolean;
      control: {
        micAllowed: boolean;
        cameraAllowed: boolean;
        muteSeq: number;
        cameraOffSeq: number;
        updatedAt: number;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/participant-media-control`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateMeeting: (
    meetingId: string,
    body: Partial<
      Pick<
        MeetingRecord,
        'title' | 'description' | 'isPrivate' | 'isLocked' | 'allowChat' | 'allowScreenShare' | 'status'
      >
    >
  ) =>
    requestJson<{ meeting: MeetingRecord }>(`/api/meetings/${encodeURIComponent(meetingId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  removeParticipant: (meetingId: string, participantUserId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/meetings/${encodeURIComponent(meetingId)}/remove-participant`,
      {
        method: 'POST',
        body: JSON.stringify({ participantUserId }),
      }
    ),

  transferHost: (meetingId: string, newHostUserId: string) =>
    requestJson<{ meeting: MeetingRecord; newHostId: string }>(
      `/api/meetings/${encodeURIComponent(meetingId)}/transfer-host`,
      {
        method: 'POST',
        body: JSON.stringify({ newHostUserId }),
      }
    ),

  archiveMessage: (
    meetingId: string,
    body: { message: string; senderName: string; messageType?: string }
  ) =>
    requestJson<{ message: unknown }>(`/api/meetings/${encodeURIComponent(meetingId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listMeetingMessages: (meetingId: string) =>
    requestJson<{
      messages: Array<{
        id: number;
        senderId: string;
        senderName: string;
        message: string;
        messageType: string;
        createdAt: string;
      }>;
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/messages`),

  listSchedules: () => requestJson<{ schedules: ScheduledMeetingRecord[] }>('/api/schedules'),

  createSchedule: (body: {
    title: string;
    description?: string;
    scheduledAt: string;
    duration: number;
    timezone: string;
    recurringRule: string;
    isPrivate?: boolean;
    passcode?: string;
    inviteEmails?: string[];
  }) =>
    requestJson<{
      schedule: ScheduledMeetingRecord;
      meeting: MeetingRecord;
      invitations: Array<{
        email: string;
        status: string;
        sent: boolean;
        inAppDelivered: boolean;
        testingDomainRestricted: boolean;
        joinUrl: string;
        mailtoUrl: string;
        note: string;
      }>;
    }>('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateSchedule: (
    id: string,
    body: {
      title?: string;
      description?: string;
      scheduledAt?: string;
      duration?: number;
      timezone?: string;
      recurringRule?: string;
    }
  ) =>
    requestJson<{ schedule: ScheduledMeetingRecord }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  deleteSchedule: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  sendInvitation: (meetingId: string, recipientEmail: string) =>
    requestJson<{
      invitation: unknown;
      delivery: {
        sent: boolean;
        status: string;
        inAppDelivered: boolean;
        testingDomainRestricted: boolean;
        joinUrl: string;
        mailtoUrl: string;
        note: string;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ recipientEmail }),
    }),

  listHistory: () => requestJson<{ history: MeetingHistoryRecord[] }>('/api/history'),

  submitFeedback: (historyId: number, rating: number, comment: string) =>
    requestJson<{ history: MeetingHistoryRecord }>(`/api/history/${historyId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    }),

  listRecordings: () =>
    requestJson<{ recordings: RecordingRecord[]; egressConfigured: boolean }>('/api/recordings'),

  uploadRecording: async (input: {
    meetingId: string;
    title: string;
    durationSeconds: number;
    blob: Blob;
    mimeType: string;
  }): Promise<{ recording: RecordingRecord }> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in to save recordings.');
    }
    const token = await user.getIdToken();
    cachedIdToken = token;

    const cleanMime = (input.mimeType || input.blob.type || 'video/webm').split(';')[0];
    const res = await fetch('/api/recordings/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': cleanMime === 'video/mp4' ? 'video/mp4' : 'video/webm',
        'x-meeting-id': input.meetingId,
        'x-recording-title': input.title.slice(0, 140),
        'x-recording-duration': String(Math.max(1, Math.round(input.durationSeconds))),
      },
      body: input.blob,
    });
    const data = (await res.json().catch(() => ({}))) as {
      recording?: RecordingRecord;
      error?: string;
    };
    if (!res.ok || !data.recording) {
      throw new Error(data.error || `Failed to save recording (${res.status})`);
    }
    return { recording: data.recording };
  },

  fetchAuthenticatedMediaBlob: async (url: string): Promise<Blob> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in to access this recording.');
    }
    const token = await user.getIdToken();
    cachedIdToken = token;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Unable to load recording (${res.status})`);
    }
    return res.blob();
  },

  startRecording: (meetingId: string) =>
    requestJson<{ recording: RecordingRecord }>('/api/recordings/start', {
      method: 'POST',
      body: JSON.stringify({ meetingId }),
    }),

  stopRecording: (egressId: string) =>
    requestJson<{ ok: boolean }>(`/api/recordings/${encodeURIComponent(egressId)}/stop`, {
      method: 'POST',
    }),

  deleteRecording: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/recordings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listNotifications: () => requestJson<{ notifications: NotificationRecord[] }>('/api/notifications'),

  markNotificationsRead: () =>
    requestJson<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  generateAiSummary: (body: {
    meetingId?: string;
    meetingTitle: string;
    transcript: string;
    chatHistory?: Array<{ senderName: string; message: string }>;
    manualNotes?: string;
  }) =>
    requestJson<{ summary: StructuredMeetingSummary }>('/api/ai/summary', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateSpokenRecap: (body: {
    title: string;
    script: string;
    mode?: 'single' | 'dual';
    voiceName?: string;
  }) =>
    requestJson<{ audioBase64: string; mimeType: string }>('/api/ai/tts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  sendAiChat: (body: {
    history: Array<{ role: 'user' | 'model'; text: string }>;
    message: string;
    rolePreset?: 'meeting_coach' | 'agenda_planner' | 'tech_support';
    speedMode?: 'balanced' | 'fast';
  }) =>
    requestJson<{ reply: string; model: string }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
