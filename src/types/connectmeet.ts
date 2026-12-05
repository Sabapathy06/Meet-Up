export type AppScreen =
  | 'landing'
  | 'features'
  | 'about'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'feedback'
  | 'whats-new'
  | 'feature-requests'
  | 'roadmap'
  | 'release-notes'
  | 'login'
  | 'register'
  | 'dashboard'
  | 'new-meeting'
  | 'join-meeting'
  | 'lobby'
  | 'active-meeting'
  | 'schedule'
  | 'history'
  | 'recordings'
  | 'settings'
  | 'founder-center'
  | 'meeting-ended';

export interface UserProfile {
  id: string;
  fullName: string;
  displayName: string;
  username: string | null;
  bio: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  isVerified: boolean;
  avatarUrl: string | null;
  defaultAvatar: string | null;
  personalMeetingCode: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiveUserProfile {
  userId: string;
  fullName: string;
  displayName: string;
  avatarUrl?: string;
  defaultAvatar?: string;
  updatedAt?: unknown;
}

export interface MeetingPreferences {
  defaultLayout: 'grid' | 'speaker';
  defaultPresenterMode: 'slides' | 'video';
  autoCaptionsOnJoin: boolean;
  showConnectionIndicators: boolean;
}

export interface AiPreferences {
  defaultAssistantRole: 'meeting_coach' | 'agenda_planner' | 'tech_support';
  defaultAssistantSpeed: 'balanced' | 'fast';
  recapVoice: 'Kore' | 'Puck' | 'Fenrir' | 'Aoede';
  requireConsentPrompt: boolean;
}

export interface UserSettings {
  id: number;
  userId: string;
  theme: 'dark' | 'light';
  language: string;
  cameraPreference: string;
  microphonePreference: string;
  speakerPreference: string;
  notificationPreferences: {
    emailInvites: boolean;
    meetingReminders: boolean;
    chatSounds: boolean;
    recordingReady: boolean;
  };
  privacyPreferences: {
    autoMuteOnJoin: boolean;
    autoCamOffOnJoin: boolean;
    waitingRoomByDefault: boolean;
  };
  meetingPreferences?: MeetingPreferences;
  aiPreferences?: AiPreferences;
}

export interface IntegrationsStatus {
  livekit: {
    configured: boolean;
    mode: 'livekit' | 'webrtc-fallback';
  };
  resend: {
    configured: boolean;
    testingDomain?: boolean;
    productionReady?: boolean;
    webhookConfigured?: boolean;
    mode?: 'unconfigured' | 'testing' | 'production';
    fromAddress?: string;
  };
  gemini: {
    configured: boolean;
  };
}

export interface MeetingRecord {
  id: string;
  meetingCode: string;
  title: string;
  description: string;
  hostId: string;
  hostName?: string;
  roomName: string;
  isPrivate: boolean;
  isLocked: boolean;
  requiresPasscode?: boolean;
  allowChat: boolean;
  allowScreenShare: boolean;
  status: 'active' | 'scheduled' | 'ended';
  createdAt: string;
  endedAt?: string | null;
}

export interface ScheduledMeetingRecord {
  id: string;
  hostId: string;
  meetingId: string;
  meetingCode: string;
  roomName: string;
  title: string;
  description: string;
  scheduledAt: string;
  duration: number;
  timezone: string;
  recurringRule: 'none' | 'daily' | 'weekly' | 'monthly';
  isPrivate: boolean;
  status: string;
  hostName: string;
  createdAt: string;
}

export interface StructuredMeetingSummary {
  executiveSummary: string;
  keyDiscussionPoints: string[];
  decisionsMade: string[];
  actionItems: Array<{
    task: string;
    owner: string;
    priority: string;
  }>;
  smartNotes: string;
}

export interface MeetingHistoryRecord {
  id: number;
  meetingId: string;
  userId: string;
  joinedAt: string;
  leftAt: string | null;
  duration: number;
  meetingTitle: string;
  meetingCode: string;
  meetingStatus: string;
  hostId: string;
  hostName: string;
  participantCount: number;
  aiSummary?: StructuredMeetingSummary | null;
  feedbackRating?: number | null;
  feedbackComment?: string | null;
}

export interface RecordingRecord {
  id: string;
  meetingId: string;
  hostId: string;
  egressId: string | null;
  title: string;
  meetingTitle: string;
  meetingCode: string;
  recordingUrl: string | null;
  storagePath: string;
  duration: number;
  status: 'recording' | 'processing' | 'ready' | 'failed';
  createdAt: string;
}

export interface NotificationRecord {
  id: number;
  userId: string;
  title: string;
  message: string;
  notificationType: string;
  isRead: boolean;
  createdAt: string;
}

export type BackgroundEffect = 'none' | 'blur' | 'office' | 'skyline' | 'studio';

export type BackgroundEffectMode = 'none' | 'blur' | 'virtual' | 'custom';

export type BlurIntensity = 'light' | 'standard' | 'strong';

export type EffectsQualityMode =
  | 'performance'
  | 'balanced'
  | 'quality'
  | 'fhd1080'
  | 'qhd1440'
  | 'uhd2160';

export type VirtualBackgroundId =
  | 'office'
  | 'meeting-room'
  | 'studio'
  | 'home-office'
  | 'library'
  | 'nature'
  | 'mountain'
  | 'beach'
  | 'gradient'
  | 'tech-workspace';

export interface VisualEffectsConfig {
  mode: BackgroundEffectMode;
  blurIntensity: BlurIntensity;
  virtualBackgroundId: VirtualBackgroundId;
  customBackgroundUrl: string | null;
  customBackgroundName: string | null;
  qualityMode: EffectsQualityMode;
  softLighting: boolean;
  backgroundColorCorrection: boolean;
  edgeEnhancement: boolean;
}

export interface VisualEffectsStatus {
  state: 'idle' | 'loading' | 'ready' | 'error' | 'unsupported';
  delegate: 'GPU' | 'CPU' | null;
  message: string | null;
}

export type PresenterMode = 'slides' | 'video';

export type ConnectionQualityLevel = 'excellent' | 'good' | 'poor' | 'reconnecting';

export interface LobbyJoinConfig {
  meeting: MeetingRecord;
  displayName: string;
  cameraEnabled: boolean;
  micEnabled: boolean;
  cameraDeviceId: string;
  micDeviceId: string;
  speakerDeviceId: string;
  visualEffects: VisualEffectsConfig;
  startWithScreenShare: boolean;
  initialScreenStream?: MediaStream | null;
  initialPresenterMode?: PresenterMode;
  passcode?: string;
  historyId?: number;
  role: 'host' | 'co_host' | 'participant';
  isFounder?: boolean;
  livekit?: {
    configured: boolean;
    mode: 'livekit' | 'webrtc-fallback';
    url: string | null;
    token: string | null;
  };
}

export interface RoomDoc {
  roomId: string;
  meetingCode: string;
  title: string;
  hostId: string;
  coHostIds: string[];
  status: 'active' | 'ended';
  isLocked: boolean;
  isPrivate: boolean;
  allowChat: boolean;
  allowScreenShare: boolean;
  activeSpeakerId?: string;
}

export interface RoomPresence {
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  defaultAvatar?: string;
  role: 'host' | 'co_host' | 'participant';
  isFounder?: boolean;
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  handRaised: boolean;
  reaction?: string;
  reactionAt?: number;
  breakoutRoom?: string;
  kicked: boolean;
  muteRequested: boolean;
  cameraOffRequested?: boolean;
  stopScreenShareRequested?: boolean;
  micAllowed?: boolean;
  cameraAllowed?: boolean;
  screenShareAllowed?: boolean;
  qualityMode?: EffectsQualityMode;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  body: string;
  messageType: 'text' | 'system' | 'ai_note';
  createdAt: Date;
}

export interface WaitingRoomRequest {
  id: string;
  roomId: string;
  hostId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  defaultAvatar?: string;
  status: 'pending' | 'admitted' | 'denied';
}

export interface RoomPoll {
  id: string;
  roomId: string;
  creatorId: string;
  creatorName: string;
  question: string;
  options: string[];
  votes: Record<string, number | number[]>;
  voterNames?: Record<string, string>;
  allowMultiple?: boolean;
  isAnonymous?: boolean;
  hideResultsUntilVoted?: boolean;
  isClosed: boolean;
}

export interface RoomQuestion {
  id: string;
  roomId: string;
  authorId: string;
  authorName: string;
  text: string;
  upvoterIds: string[];
  downvoterIds?: string[];
  answered: boolean;
}

export type RoomNoteCategory = 'note' | 'action' | 'decision' | 'followup';

export interface RoomNote {
  id: string;
  roomId: string;
  authorId: string;
  authorName: string;
  category: RoomNoteCategory;
  body: string;
  completed: boolean;
  createdAt: Date;
}

export interface RoomBreakout {
  id: string;
  roomId: string;
  creatorId: string;
  name: string;
  description: string;
  isOpen: boolean;
}

export interface WhiteboardStroke {
  id: string;
  roomId: string;
  authorId: string;
  color: string;
  width: number;
  points: number[];
}

export interface EndedMeetingSummary {
  meeting: MeetingRecord;
  durationSeconds: number;
  historyId?: number;
  endedByHost: boolean;
  transcriptText: string;
  chatMessages: Array<{ senderName: string; message: string }>;
}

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

export interface AdminEmailConfigStatus {
  configured: boolean;
  apiKeyFormatValid: boolean;
  fromAddress: string;
  senderEmail: string;
  senderDomain: string;
  senderValid: boolean;
  testingDomain: boolean;
  productionReady: boolean;
  webhookSecretConfigured: boolean;
  mode: 'unconfigured' | 'testing' | 'production';
  issues: string[];
  webhookEndpoint: string;
  authEmailsProvider: string;
  supportedWebhookEvents: string[];
}

export interface AdminEmailSendResult {
  ok: boolean;
  accepted: boolean;
  duplicate: boolean;
  status: EmailDeliveryStatus;
  emailLogId: string | null;
  providerEmailId: string | null;
  sender: string;
  testingDomain: boolean;
  testingDomainRestricted: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  providerMessage: string | null;
  retryable: boolean;
  attempts: number;
  timestamp: string;
}

export interface AdminEmailLogItem {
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

export interface AdminEmailLogsResponse {
  logs: AdminEmailLogItem[];
  summary: Record<EmailDeliveryStatus, number> & { total: number };
}

export type FeedbackCategory =
  | 'general'
  | 'bug_report'
  | 'feature_request'
  | 'ui_ux'
  | 'performance'
  | 'other';

export type FeedbackStatus =
  | 'submitted'
  | 'under_review'
  | 'planned'
  | 'in_progress'
  | 'resolved'
  | 'closed';

export interface FeedbackSubmissionRecord {
  id: string;
  referenceId: string;
  userId?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  isAnonymous: boolean;
  category: FeedbackCategory;
  title: string;
  description: string;
  rating: number | null;
  screenshotUrl: string | null;
  deviceInfo: string | null;
  status: FeedbackStatus;
  isImportant?: boolean;
  internalNotes?: string;
  adminResponse: string | null;
  respondedAt: string | null;
  respondedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminFeedbackMetrics {
  total: number;
  newSubmissions: number;
  openBugs: number;
  featureRequests: number;
  averageRating: number | null;
  ratedCount: number;
  categoryBreakdown: Record<FeedbackCategory, number>;
}

export type FeatureRequestCategory =
  | 'meetings'
  | 'ai_assistant'
  | 'collaboration'
  | 'scheduling'
  | 'mobile'
  | 'integrations'
  | 'other';

export type FeatureRequestStatus =
  | 'under_review'
  | 'planned'
  | 'in_development'
  | 'released';

export interface FeatureRequestRecord {
  id: string;
  authorName: string;
  title: string;
  description: string;
  category: FeatureRequestCategory;
  status: FeatureRequestStatus;
  voteCount: number;
  isFeatured: boolean;
  hasVoted: boolean;
  isOwner?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type RoadmapStatus =
  | 'exploring'
  | 'planned'
  | 'in_progress'
  | 'under_testing'
  | 'released';

export interface RoadmapItemRecord {
  id: string;
  title: string;
  description: string;
  status: RoadmapStatus;
  category: string;
  targetTimeline: string | null;
  linkedFeatureRequestId: string | null;
  linkedFeatureTitle?: string | null;
  voteCount?: number | null;
  hasVoted?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReleaseNoteRecord {
  id: string;
  version: string;
  title: string;
  releaseDate: string;
  summary: string;
  newFeatures: string[];
  improvements: string[];
  bugFixes: string[];
  announcements: string[];
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorProfileData {
  fullName: string;
  designation: string;
  photoUrl: string | null;
  shortBio: string;
  technicalInterests: string[];
  visionText: string;
  creatorMessage: string;
  portfolioUrl: string;
  linkedinUrl: string;
  updatedAt: string;
}

export interface AdminOverviewResponse {
  generatedAt: string;
  viewer: {
    isFounder: boolean;
    isAdmin: boolean;
  };
  metrics: {
    totalUsers: number;
    activeParticipantsNow: number;
    activeRoomsNow: number;
    totalMeetings: number;
    activeMeetingsInDb: number;
    scheduledMeetings: number;
    totalFeedback: number;
    newFeedback: number;
    pendingBugReports: number;
    totalFeatureRequests: number;
    totalFeatureVotes: number;
    roadmapItems: number;
    releaseNotes: number;
    emailsTotal: number;
    emailsDeliveredOrAccepted: number;
    emailsFailed: number;
  };
  health: {
    database: string;
    livekitConfigured: boolean;
    geminiConfigured: boolean;
    resendConfigured: boolean;
    resendMode: 'unconfigured' | 'testing' | 'production';
    webhookSecretConfigured: boolean;
  };
  recentFeedback: Array<{
    id: string;
    referenceId: string;
    title: string;
    category: FeedbackCategory;
    status: FeedbackStatus;
    isImportant: boolean;
    createdAt: string;
  }>;
}
