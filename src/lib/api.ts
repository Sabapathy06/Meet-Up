import { onIdTokenChanged } from 'firebase/auth';
import { auth } from './firebase';
import type {
  AdminEmailConfigStatus,
  AdminEmailLogsResponse,
  AdminEmailSendResult,
  AdminFeedbackMetrics,
  AdminOverviewResponse,
  CreatorProfileData,
  FeatureRequestCategory,
  FeatureRequestRecord,
  FeatureRequestStatus,
  FeedbackCategory,
  FeedbackStatus,
  FeedbackSubmissionRecord,
  IntegrationsStatus,
  MeetingHistoryRecord,
  MeetingRecord,
  NotificationRecord,
  RecordingRecord,
  ReleaseNoteRecord,
  RoadmapItemRecord,
  RoadmapStatus,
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

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    return { 'Content-Type': 'application/json' };
  }
  try {
    const token = await user.getIdToken();
    cachedIdToken = token;
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  } catch {
    return { 'Content-Type': 'application/json' };
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  authMode: boolean | 'optional' = true
): Promise<T> {
  const headers: Record<string, string> =
    authMode === true
      ? await getAuthHeaders()
      : authMode === 'optional'
        ? await getOptionalAuthHeaders()
        : { 'Content-Type': 'application/json' };

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          ...headers,
          ...(options.headers as Record<string, string> | undefined),
        },
      });

      if (res.status === 204) {
        return {} as T;
      }

      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (!res.ok) {
        const errPayload = isJson
          ? ((await res.json().catch(() => ({}))) as { error?: string })
          : {};
        const isTransientStatus = res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransientStatus && attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, attempt * 400));
          continue;
        }
        throw new Error(errPayload.error || `Request failed (${res.status})`);
      }

      if (!isJson) {
        if (attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, attempt * 400));
          continue;
        }
        throw new Error('Server returned an unexpected response. Please try again.');
      }

      const data = (await res.json()) as { error?: string } & T;
      return data;
    } catch (err) {
      lastError = err;
      const isNetworkFailure =
        err instanceof TypeError ||
        (err instanceof Error && /failed to fetch|networkerror|load failed/i.test(err.message));
      if (isNetworkFailure && attempt < maxAttempts) {
        await new Promise((r) => window.setTimeout(r, attempt * 400));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed.');
}

export const api = {
  getConfigStatus: () => requestJson<IntegrationsStatus>('/api/config/status', {}, false),

  getProfile: () =>
    requestJson<{
      profile: UserProfile | null;
      settings: UserSettings | null;
      isAdmin?: boolean;
      isFounder?: boolean;
    }>('/api/profile'),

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

  getVerificationStatus: () =>
    requestJson<{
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
    }>('/api/profile/verification/status'),

  requestEmailVerificationOtp: () =>
    requestJson<{
      sent: boolean;
      alreadyVerified?: boolean;
      deliveryChannel?: 'email';
      maskedTarget?: string;
      expiresInSeconds?: number;
      cooldownSeconds?: number;
      notice: string;
      profile?: UserProfile;
    }>('/api/profile/verification/email/request', {
      method: 'POST',
    }),

  verifyEmailOtp: (code: string) =>
    requestJson<{ verified: boolean; profile: UserProfile }>(
      '/api/profile/verification/email/verify',
      {
        method: 'POST',
        body: JSON.stringify({ code }),
      }
    ),

  savePhoneNumber: (phoneNumber: string | null) =>
    requestJson<{
      saved: boolean;
      profile: UserProfile;
      smsProviderConfigured: boolean;
      notice: string;
    }>('/api/profile/phone', {
      method: 'PUT',
      body: JSON.stringify({ phoneNumber }),
    }),

  requestPhoneVerificationOtp: (phoneNumber: string) =>
    requestJson<{
      sent: boolean;
      alreadyVerified?: boolean;
      smsUnavailable?: boolean;
      deliveryChannel?: 'sms';
      maskedTarget?: string;
      normalizedPhone?: string;
      expiresInSeconds?: number;
      cooldownSeconds?: number;
      notice: string;
      profile?: UserProfile;
    }>('/api/profile/verification/phone/request', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  verifyPhoneOtp: (phoneNumber: string, code: string) =>
    requestJson<{ verified: boolean; profile: UserProfile }>(
      '/api/profile/verification/phone/verify',
      {
        method: 'POST',
        body: JSON.stringify({ phoneNumber, code }),
      }
    ),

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
      isFounder?: boolean;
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
      qualityMode?: string;
    }
  ) =>
    requestJson<{
      ok: boolean;
      serverTime: number;
      myMediaControl?: {
        micAllowed: boolean;
        cameraAllowed: boolean;
        screenShareAllowed: boolean | null;
        muteSeq: number;
        cameraOffSeq: number;
        stopScreenShareSeq: number;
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
        screenShareAllowed: boolean | null;
        muteSeq: number;
        cameraOffSeq: number;
        stopScreenShareSeq: number;
        updatedAt: number;
      };
      activeUserIds: string[];
      livekitParticipantIds: string[] | null;
      participants: Array<{
        userId: string;
        displayName: string;
        avatarUrl?: string | null;
        defaultAvatar?: string | null;
        emailVerified?: boolean;
        phoneVerified?: boolean;
        role: 'host' | 'co_host' | 'participant';
        isFounder?: boolean;
        isMuted: boolean;
        cameraEnabled: boolean;
        isScreenSharing: boolean;
        micAllowed?: boolean;
        cameraAllowed?: boolean;
        screenShareAllowed?: boolean | null;
        qualityMode?: string | null;
      }>;
      source: 'livekit' | 'heartbeat';
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/active-sessions`),

  controlParticipantMedia: (
    meetingId: string,
    body: {
      targetUserId: string;
      micAllowed?: boolean;
      cameraAllowed?: boolean;
      screenShareAllowed?: boolean;
      muteNow?: boolean;
      turnOffCameraNow?: boolean;
      stopScreenShareNow?: boolean;
    }
  ) =>
    requestJson<{
      ok: boolean;
      control: {
        micAllowed: boolean;
        cameraAllowed: boolean;
        screenShareAllowed: boolean | null;
        muteSeq: number;
        cameraOffSeq: number;
        stopScreenShareSeq: number;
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
    reminderMinutesBefore?: number;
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
        accepted?: boolean;
        duplicate?: boolean;
        inAppDelivered: boolean;
        testingDomainRestricted: boolean;
        providerEmailId?: string | null;
        emailLogId?: string | null;
        errorCode?: string | null;
        errorMessage?: string | null;
        joinUrl: string;
        mailtoUrl: string;
        note: string;
      }>;
      invalidEmails?: string[];
      hostConfirmation?: {
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorCode: string | null;
        errorMessage: string | null;
      } | null;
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
      reminderMinutesBefore?: number;
    }
  ) =>
    requestJson<{
      schedule: ScheduledMeetingRecord;
      notifications?: Array<{
        email: string;
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorMessage: string | null;
      }>;
    }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  deleteSchedule: (id: string) =>
    requestJson<{
      ok: boolean;
      notifications?: Array<{
        email: string;
        accepted: boolean;
        status: string;
        providerEmailId: string | null;
        errorMessage: string | null;
      }>;
    }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  sendInvitation: (meetingId: string, recipientEmail: string, idempotencyKey?: string) =>
    requestJson<{
      invitation: unknown;
      delivery: {
        sent: boolean;
        accepted?: boolean;
        duplicate?: boolean;
        status: string;
        providerEmailId?: string | null;
        emailLogId?: string | null;
        errorCode?: string | null;
        errorMessage?: string | null;
        testingDomain?: boolean;
        inAppDelivered: boolean;
        testingDomainRestricted: boolean;
        joinUrl: string;
        mailtoUrl: string;
        note: string;
      };
    }>(`/api/meetings/${encodeURIComponent(meetingId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ recipientEmail, idempotencyKey }),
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

  markNotificationRead: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(String(id))}/read`, {
      method: 'POST',
    }),

  deleteNotification: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(String(id))}`, {
      method: 'DELETE',
    }),

  clearAllNotifications: () =>
    requestJson<{ ok: boolean }>('/api/notifications', {
      method: 'DELETE',
    }),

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
    workspaceContext?: {
      personalMeetingCode?: string;
      personalMeetingLink?: string;
      upcomingMeetings?: Array<{ title: string; scheduledAt: string }>;
    };
  }) =>
    requestJson<{ reply: string }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getAdminOverview: () => requestJson<AdminOverviewResponse>('/api/admin/overview'),

  getAdminEmailStatus: () => requestJson<AdminEmailConfigStatus>('/api/admin/email/status'),

  sendAdminTestEmail: async (
    recipientEmail: string
  ): Promise<{ result: AdminEmailSendResult; config?: AdminEmailConfigStatus }> => {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/email/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({ recipientEmail }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      result?: AdminEmailSendResult;
      config?: AdminEmailConfigStatus;
      error?: string;
    };
    if (data.result) {
      return { result: data.result, config: data.config };
    }
    throw new Error(data.error || `Test email request failed (${res.status})`);
  },

  getAdminEmailLogs: (params?: {
    limit?: number;
    status?: string;
    emailType?: string;
    reveal?: boolean;
  }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status && params.status !== 'all') query.set('status', params.status);
    if (params?.emailType && params.emailType !== 'all') query.set('emailType', params.emailType);
    if (params?.reveal) query.set('reveal', 'true');
    const qs = query.toString();
    return requestJson<AdminEmailLogsResponse>(`/api/admin/email/logs${qs ? `?${qs}` : ''}`);
  },

  dispatchMeetingReminders: () =>
    requestJson<{ checked: number; remindersSent: number; failures: number }>(
      '/api/admin/email/dispatch-reminders',
      { method: 'POST' }
    ),

  // -------------------------------------------------------------------------
  // Feedback Center & Admin Feedback Management
  // -------------------------------------------------------------------------
  uploadFeedbackScreenshot: async (file: File): Promise<{ screenshotUrl: string }> => {
    const headers: Record<string, string> = {
      'Content-Type': file.type || 'image/png',
    };
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/feedback/screenshot', {
      method: 'POST',
      headers,
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as { screenshotUrl?: string; error?: string };
    if (!res.ok || !data.screenshotUrl) {
      throw new Error(data.error || `Screenshot upload failed (${res.status})`);
    }
    return { screenshotUrl: data.screenshotUrl };
  },

  submitProductFeedback: (body: {
    category: FeedbackCategory;
    title: string;
    description: string;
    rating?: number | null;
    screenshotUrl?: string | null;
    deviceInfo?: string | null;
    isAnonymous?: boolean;
  }) =>
    requestJson<{
      ok: boolean;
      feedback: FeedbackSubmissionRecord;
      emailConfirmationSent: boolean;
    }>(
      '/api/feedback',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      'optional'
    ),

  getMyFeedback: () =>
    requestJson<{ submissions: FeedbackSubmissionRecord[] }>('/api/feedback/mine'),

  getAdminFeedback: (params?: {
    category?: string;
    status?: string;
    search?: string;
    sort?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.category && params.category !== 'all') q.set('category', params.category);
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.search?.trim()) q.set('search', params.search.trim());
    if (params?.sort) q.set('sort', params.sort);
    const qs = q.toString();
    return requestJson<{
      metrics: AdminFeedbackMetrics;
      submissions: FeedbackSubmissionRecord[];
    }>(`/api/admin/feedback${qs ? `?${qs}` : ''}`);
  },

  updateAdminFeedback: (
    id: string,
    body: {
      status?: FeedbackStatus;
      isImportant?: boolean;
      internalNotes?: string;
      adminResponse?: string | null;
      notifyUser?: boolean;
    }
  ) =>
    requestJson<{
      ok: boolean;
      emailNotificationSent: boolean;
      submission: FeedbackSubmissionRecord;
    }>(`/api/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteAdminFeedback: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // -------------------------------------------------------------------------
  // Community Feature Requests & Voting
  // -------------------------------------------------------------------------
  listFeatureRequests: (params?: {
    status?: string;
    category?: string;
    sort?: 'popular' | 'recent';
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.category && params.category !== 'all') q.set('category', params.category);
    if (params?.sort) q.set('sort', params.sort);
    if (params?.search?.trim()) q.set('search', params.search.trim());
    const qs = q.toString();
    return requestJson<{ requests: FeatureRequestRecord[] }>(
      `/api/feature-requests${qs ? `?${qs}` : ''}`,
      {},
      'optional'
    );
  },

  createFeatureRequest: (body: {
    title: string;
    description: string;
    category: FeatureRequestCategory;
  }) =>
    requestJson<{ request: FeatureRequestRecord }>('/api/feature-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  toggleFeatureVote: (id: string) =>
    requestJson<{ id: string; voteCount: number; hasVoted: boolean }>(
      `/api/feature-requests/${encodeURIComponent(id)}/vote`,
      { method: 'POST' }
    ),

  updateAdminFeatureRequest: (
    id: string,
    body: {
      status?: FeatureRequestStatus;
      category?: FeatureRequestCategory;
      title?: string;
      description?: string;
      isFeatured?: boolean;
    }
  ) =>
    requestJson<{ request: FeatureRequestRecord }>(
      `/api/admin/feature-requests/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),

  deleteAdminFeatureRequest: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(
      `/api/admin/feature-requests/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // -------------------------------------------------------------------------
  // Product Roadmap
  // -------------------------------------------------------------------------
  listRoadmap: () => requestJson<{ items: RoadmapItemRecord[] }>('/api/roadmap', {}, 'optional'),

  createRoadmapItem: (body: {
    title: string;
    description: string;
    status: RoadmapStatus;
    category: string;
    targetTimeline?: string | null;
    linkedFeatureRequestId?: string | null;
    sortOrder?: number;
  }) =>
    requestJson<{ item: RoadmapItemRecord }>('/api/admin/roadmap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateRoadmapItem: (
    id: string,
    body: Partial<{
      title: string;
      description: string;
      status: RoadmapStatus;
      category: string;
      targetTimeline: string | null;
      linkedFeatureRequestId: string | null;
      sortOrder: number;
    }>
  ) =>
    requestJson<{ item: RoadmapItemRecord }>(`/api/admin/roadmap/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteRoadmapItem: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/roadmap/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // -------------------------------------------------------------------------
  // Release Notes & Announcements
  // -------------------------------------------------------------------------
  listReleaseNotes: () =>
    requestJson<{ releases: ReleaseNoteRecord[] }>('/api/release-notes', {}, false),

  listAdminReleaseNotes: () =>
    requestJson<{ releases: ReleaseNoteRecord[] }>('/api/admin/release-notes'),

  createReleaseNote: (body: {
    version: string;
    title: string;
    releaseDate: string;
    summary: string;
    newFeatures: string[];
    improvements: string[];
    bugFixes: string[];
    announcements: string[];
    isPublished?: boolean;
    showWhatsNew?: boolean;
  }) =>
    requestJson<{ release: ReleaseNoteRecord }>('/api/admin/release-notes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateReleaseNote: (
    id: string,
    body: Partial<{
      version: string;
      title: string;
      releaseDate: string;
      summary: string;
      newFeatures: string[];
      improvements: string[];
      bugFixes: string[];
      announcements: string[];
      isPublished: boolean;
    }>
  ) =>
    requestJson<{ release: ReleaseNoteRecord }>(
      `/api/admin/release-notes/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),

  deleteReleaseNote: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/release-notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getSiteConfig: () =>
    requestJson<{ whatsNewEnabled: boolean }>('/api/site-config', {}, false),

  updateAdminSiteConfig: (body: { whatsNewEnabled: boolean }) =>
    requestJson<{ whatsNewEnabled: boolean }>('/api/admin/site-config', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // -------------------------------------------------------------------------
  // Configurable Meet the Creator Profile
  // -------------------------------------------------------------------------
  getCreatorProfile: () =>
    requestJson<{ creator: CreatorProfileData }>('/api/creator-profile', {}, false),

  updateCreatorProfile: (body: Partial<CreatorProfileData> & { removePhoto?: boolean }) =>
    requestJson<{ creator: CreatorProfileData }>('/api/admin/creator-profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadCreatorPhoto: async (
    file: File
  ): Promise<{ photoUrl: string; creator: CreatorProfileData }> => {
    const user = auth.currentUser;
    if (!user) throw new Error('Administrator sign-in required.');
    const token = await user.getIdToken();
    const res = await fetch('/api/admin/creator-profile/photo', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': file.type || 'image/jpeg',
      },
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as {
      photoUrl?: string;
      creator?: CreatorProfileData;
      error?: string;
    };
    if (!res.ok || !data.photoUrl || !data.creator) {
      throw new Error(data.error || `Failed to upload creator photo (${res.status})`);
    }
    return { photoUrl: data.photoUrl, creator: data.creator };
  },
};
