import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Camera,
  CameraOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  Disc,
  ExternalLink,
  Hand,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Loader2,
  Lock,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  MoreHorizontal,
  Pause,
  PhoneOff,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Send,
  Shield,
  Smartphone,
  Smile,
  Sparkles,
  Square,
  Subtitles,
  Unlock,
  UserCheck,
  UserMinus,
  Users,
  UserX,
  Volume2,
  VolumeX,
  Wand2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { Room as LiveKitRoom } from 'livekit-client';
import { formatDuration } from '../components/BrandLogo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FounderBadge } from '../components/FounderBadge';
import { MeetingActivitiesPanel } from '../components/MeetingActivitiesPanel';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { VisualEffectsPanel } from '../components/VisualEffectsPanel';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { CallPipManager, isAnyOsPipSupported, isMobileBrowser } from '../lib/callPopout';
import {
  acquireLocalMedia,
  acquireScreenShareStream,
  applyCameraQualityConstraints,
  applyScreenShareMode,
  buildLiveKitLocalStream,
  connectLiveKitRoom,
  createAudioLevelMonitor,
  detachVideoElement,
  enumerateMediaDevices,
  getLiveVideoTracks,
  getScreenShareCapabilities,
  ImageDeckPresenter,
  publishLiveKitScreenShare,
  retryLiveKitVisualEffects,
  setScreenShareAudioMuted,
  switchLiveKitDevice,
  syncLiveKitVisualEffects,
  unpublishLiveKitScreenShare,
  WebRtcMeshManager,
  type LiveKitRemoteParticipant,
  type MediaDevicesSnapshot,
  type PublishedScreenShareHandle,
  type RemoteScreenAudioEntry,
  type RemoteStreamEntry,
} from '../lib/mediaEngine';
import {
  isBrowserRecordingSupported,
  MeetingSessionRecorder,
  type RecordingSourcesSnapshot,
} from '../lib/meetingRecorder';
import {
  ensureFirestoreRoom,
  heartbeatOwnPresence,
  hostUpdateParticipant,
  joinRoomPresence,
  leaveRoomPresence,
  removeOrphanedPresence,
  resolveWaitingRoomRequest,
  sendRoomChat,
  subscribePresence,
  subscribeRoom,
  subscribeRoomMessages,
  subscribeUserProfiles,
  subscribeWaitingRoom,
  updateFirestoreRoom,
  updateOwnPresence,
} from '../lib/roomRealtime';
import {
  createDefaultVisualEffectsConfig,
  getActiveEffectLabel,
  getQualityModeOption,
  isValidQualityMode,
  isVisualEffectsActive,
} from '../lib/visualEffectsCatalog';
import { StandaloneVideoEffectsPipeline } from '../lib/visualEffectsEngine';
import type {
  ConnectionQualityLevel,
  EndedMeetingSummary,
  LiveUserProfile,
  LobbyJoinConfig,
  PresenterMode,
  RoomChatMessage,
  RoomDoc,
  RoomPresence,
  VisualEffectsConfig,
  VisualEffectsStatus,
  WaitingRoomRequest,
} from '../types/connectmeet';

interface ActiveMeetingScreenProps {
  joinConfig: LobbyJoinConfig;
  isMinimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
  onMeetingEnded: (summary: EndedMeetingSummary) => void;
}

type SidebarTab = 'chat' | 'participants' | 'info' | 'activities' | null;

interface ServerSessionParticipant {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  defaultAvatar?: string | null;
  role: 'host' | 'co_host' | 'participant';
  isFounder?: boolean;
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  micAllowed?: boolean;
  cameraAllowed?: boolean;
  screenShareAllowed?: boolean | null;
  qualityMode?: string | null;
}

function getFirestoreTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return null;
}

const REACTIONS = ['👍', '👏', '🎉', '❤️', '😂', '🔥'];
const CHAT_EMOJIS = ['👍', '🙌', '🚀', '✅', '💡', '👏', '😄', '❤️'];

const QUALITY_LABELS: Record<ConnectionQualityLevel, string> = {
  excellent: 'Excellent',
  good: 'Good',
  poor: 'Poor',
  reconnecting: 'Reconnecting',
};

const QUALITY_DOT_COLORS: Record<ConnectionQualityLevel, string> = {
  excellent: 'bg-[#10b981]',
  good: 'bg-[#38bdf8]',
  poor: 'bg-amber-400',
  reconnecting: 'bg-rose-400 animate-pulse',
};

// Isolated timer component so 1-second ticks never re-render the video grid or stage
const MeetingTimer = React.memo(function MeetingTimer({ joinedAt }: { joinedAt: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - joinedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [joinedAt]);
  return (
    <span className="font-mono text-xs text-slate-300 tabular-nums">
      {formatDuration(elapsed)}
    </span>
  );
});

// Dedicated remote screen-share audio player (strictly remote tracks — never echoes to local presenter)
const RemoteScreenAudioItem = React.memo(function RemoteScreenAudioItem({
  entry,
  muted,
  speakerDeviceId,
  onAutoplayBlocked,
}: {
  entry: RemoteScreenAudioEntry;
  muted: boolean;
  speakerDeviceId?: string;
  onAutoplayBlocked: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== entry.stream) {
      el.srcObject = entry.stream;
    }
    el.muted = muted;
    if (
      speakerDeviceId &&
      speakerDeviceId !== 'default' &&
      'setSinkId' in el &&
      typeof (el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
        'function'
    ) {
      (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(speakerDeviceId)
        .catch(() => {});
    }
    if (!muted) {
      el.play().catch((err: unknown) => {
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError') {
          onAutoplayBlocked();
        }
      });
    }
  }, [entry.stream, muted, speakerDeviceId, onAutoplayBlocked]);

  return <audio ref={audioRef} autoPlay playsInline muted={muted} className="hidden" />;
});

const StreamVideoTile = React.memo(function StreamVideoTile({
  tileId,
  userId,
  stream,
  muted,
  mirror,
  speakerDeviceId,
  displayName,
  avatarUrl,
  defaultAvatar,
  role,
  isFounder,
  isMuted,
  cameraEnabled,
  isPresenting,
  isReconnecting,
  isCompact,
  handRaised,
  isActiveSpeaker,
  isPinned,
  isScreenShare,
  isFullscreen,
  reaction,
  onTogglePin,
  onToggleFullscreen,
}: {
  tileId: string;
  userId?: string;
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  speakerDeviceId?: string;
  displayName: string;
  avatarUrl?: string | null;
  defaultAvatar?: string | null;
  role?: string;
  isFounder?: boolean;
  isMuted: boolean;
  cameraEnabled: boolean;
  isPresenting?: boolean;
  isReconnecting?: boolean;
  isCompact?: boolean;
  handRaised?: boolean;
  isActiveSpeaker: boolean;
  isPinned: boolean;
  isScreenShare?: boolean;
  isFullscreen?: boolean;
  reaction?: string;
  onTogglePin?: (tileId: string) => void;
  onToggleFullscreen?: () => void;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [trackRevision, setTrackRevision] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);

  // Ref callback guarantees synchronous frame buffer flush & srcObject detachment on <video> unmount
  const setVideoRef = useCallback((node: HTMLVideoElement | null) => {
    if (!node && videoElRef.current) {
      detachVideoElement(videoElRef.current);
    }
    videoElRef.current = node;
  }, []);

  // Subscribe directly to MediaStream & video MediaStreamTrack lifecycle events (mute/unmute/ended/addtrack/removetrack)
  // Camera tiles strictly detach on mute to avoid frozen frames; screen-share tiles tolerate brief OS rotation mute blips.
  useEffect(() => {
    if (!stream) {
      setVideoDims(null);
      return;
    }

    const watchedTracks = new Set<MediaStreamTrack>();

    const handleTrackMuted = () => {
      if (!isScreenShare && getLiveVideoTracks(stream, false).length === 0) {
        detachVideoElement(videoElRef.current);
      }
      setTrackRevision((v) => v + 1);
    };

    const handleTrackEndedOrRemoved = () => {
      if (getLiveVideoTracks(stream, Boolean(isScreenShare)).length === 0) {
        detachVideoElement(videoElRef.current);
        setVideoDims(null);
      }
      setTrackRevision((v) => v + 1);
    };

    const handleTrackUnmuted = () => {
      setTrackRevision((v) => v + 1);
      if (videoElRef.current) {
        videoElRef.current.play().catch(() => {});
      }
    };

    const attachTrackListeners = (track: MediaStreamTrack) => {
      if (track.kind !== 'video' || watchedTracks.has(track)) return;
      watchedTracks.add(track);
      track.addEventListener('mute', handleTrackMuted);
      track.addEventListener('ended', handleTrackEndedOrRemoved);
      track.addEventListener('unmute', handleTrackUnmuted);
    };

    const detachTrackListeners = (track: MediaStreamTrack) => {
      if (!watchedTracks.has(track)) return;
      watchedTracks.delete(track);
      track.removeEventListener('mute', handleTrackMuted);
      track.removeEventListener('ended', handleTrackEndedOrRemoved);
      track.removeEventListener('unmute', handleTrackUnmuted);
    };

    stream.getVideoTracks().forEach(attachTrackListeners);

    const onAddTrack = (event: MediaStreamTrackEvent) => {
      if (event.track.kind === 'video') {
        attachTrackListeners(event.track);
        setTrackRevision((v) => v + 1);
      }
    };

    const onRemoveTrack = (event: MediaStreamTrackEvent) => {
      if (event.track.kind === 'video') {
        detachTrackListeners(event.track);
        handleTrackEndedOrRemoved();
      }
    };

    stream.addEventListener('addtrack', onAddTrack);
    stream.addEventListener('removetrack', onRemoveTrack);

    return () => {
      stream.removeEventListener('addtrack', onAddTrack);
      stream.removeEventListener('removetrack', onRemoveTrack);
      watchedTracks.forEach(detachTrackListeners);
    };
  }, [stream, isScreenShare]);

  // Re-evaluated whenever stream, cameraEnabled, or trackRevision changes
  const liveVideoTracks = useMemo(
    () => getLiveVideoTracks(stream, Boolean(isScreenShare)),
    [stream, trackRevision, isScreenShare]
  );
  // For screen share, omit transient muted flag from the React key so phone rotation never remounts <video>
  const activeVideoTrackKey = liveVideoTracks
    .map((t) =>
      isScreenShare
        ? `${t.id}:${t.readyState}:${t.enabled ? 1 : 0}`
        : `${t.id}:${t.readyState}:${t.enabled ? 1 : 0}:${t.muted ? 1 : 0}`
    )
    .join(',');

  // STRICT: Only render live video when camera is ON (or screen share) AND at least one live video track exists
  const hasVideo = Boolean((isScreenShare || cameraEnabled) && liveVideoTracks.length > 0);
  const hasRemoteAudio = Boolean(
    !muted && !isScreenShare && stream && stream.getAudioTracks().some((t) => t.readyState === 'live')
  );

  // Build a video-only stream for <video> so its lifecycle is completely decoupled from remote audio
  const videoOnlyStream = useMemo(() => {
    if (!hasVideo || liveVideoTracks.length === 0) return null;
    return new MediaStream(liveVideoTracks);
  }, [hasVideo, activeVideoTrackKey]);

  // Synchronously bind or clear <video> srcObject BEFORE browser paint so zero frozen last-frame artifacts survive
  useLayoutEffect(() => {
    const el = videoElRef.current;
    if (!el) return;
    if (hasVideo && videoOnlyStream) {
      if (el.srcObject !== videoOnlyStream) {
        el.srcObject = videoOnlyStream;
      }
      el.play().catch(() => {});
    } else {
      detachVideoElement(el);
    }
    return () => {
      detachVideoElement(el);
    };
  }, [videoOnlyStream, hasVideo, activeVideoTrackKey]);

  // Dedicated remote microphone audio element — never unmounts or glitches when camera toggles OFF/ON
  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;
    if (!hasRemoteAudio || !stream) {
      el.srcObject = null;
      return;
    }
    const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    const currentAudioStream = el.srcObject as MediaStream | null;
    const currentIds = currentAudioStream
      ? currentAudioStream.getAudioTracks().map((t) => t.id).sort().join(',')
      : '';
    const nextIds = audioTracks.map((t) => t.id).sort().join(',');
    if (currentIds !== nextIds && audioTracks.length > 0) {
      el.srcObject = new MediaStream(audioTracks);
    }
    if (
      speakerDeviceId &&
      speakerDeviceId !== 'default' &&
      'setSinkId' in el &&
      typeof (el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
        'function'
    ) {
      (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(speakerDeviceId)
        .catch(() => {});
    }
    el.play().catch(() => {});
  }, [stream, hasRemoteAudio, speakerDeviceId]);

  return (
    <div
      className={`group relative h-full w-full overflow-hidden rounded-2xl bg-[#131b2e] border transition-all duration-150 ${
        isActiveSpeaker
          ? 'border-[#10b981] active-speaker-ring'
          : 'border-white/10'
      }`}
    >
      {/* Dedicated hidden remote audio element (independent of camera video element) */}
      {hasRemoteAudio && <audio ref={audioElRef} autoPlay playsInline className="hidden" />}

      {hasVideo && videoOnlyStream ? (
        <video
          key={activeVideoTrackKey}
          ref={setVideoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setVideoDims({ w: v.videoWidth, h: v.videoHeight });
            }
          }}
          onResize={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setVideoDims({ w: v.videoWidth, h: v.videoHeight });
            }
            v.play().catch(() => {});
          }}
          className={`relative z-10 h-full w-full transition-all duration-200 ${
            isScreenShare ? 'object-contain bg-[#060913]' : 'object-cover'
          } ${mirror && !isScreenShare ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#162038] via-[#11192d] to-[#0d1425] p-3 sm:p-5 text-center">
          <ParticipantAvatar
            name={displayName}
            userId={userId || tileId}
            avatarUrl={avatarUrl}
            defaultAvatar={defaultAvatar}
            size={isCompact ? 'compact-tile' : 'tile'}
            isActiveSpeaker={isActiveSpeaker}
          />
          {!isCompact && (
            <div className="mt-3 max-w-[85%] space-y-0.5">
              <p className="text-sm font-semibold text-white truncate">{displayName}</p>
              <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-400">
                <CameraOff className="h-3 w-3 text-slate-400 shrink-0" />
                <span>{isScreenShare ? 'Screen share paused' : 'Camera off'}</span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* Top-left status indicators (reaction, reconnecting, or presenting) */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
        {reaction && (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15 text-xl animate-bounce">
            {reaction}
          </div>
        )}
        {isReconnecting && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-950/85 backdrop-blur-md border border-amber-400/35 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
            <WifiOff className="h-3 w-3 text-amber-400 animate-pulse shrink-0" />
            Reconnecting
          </span>
        )}
        {isPresenting && !isScreenShare && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-950/80 backdrop-blur-md border border-emerald-400/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
            <MonitorUp className="h-3 w-3 shrink-0" />
            <span className="hidden sm:inline">Presenting</span>
          </span>
        )}
      </div>

      {/* Top right indicators (orientation badge, fullscreen toggle, hand raise, pin toggle) */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
        {isScreenShare && videoDims && (
          <span
            className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 px-2.5 py-1 text-[10px] font-medium text-slate-200"
            title={`Shared screen resolution: ${videoDims.w}×${videoDims.h}`}
          >
            {videoDims.h > videoDims.w ? (
              <>
                <Smartphone className="h-3 w-3 text-[#93c5fd]" />
                <span>Portrait</span>
              </>
            ) : (
              <span>Landscape</span>
            )}
          </span>
        )}
        {isScreenShare && onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit full screen' : 'View presentation full screen'}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/75 hover:bg-slate-900 text-white backdrop-blur-md border border-white/15 shadow-lg transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        )}
        {handRaised && (
          <span
            title="Hand raised"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2563eb] text-white shadow"
          >
            <Hand className="h-4 w-4" />
          </span>
        )}
        {onTogglePin && !isScreenShare && (
          <button
            type="button"
            onClick={() => onTogglePin(tileId)}
            aria-label={isPinned ? 'Unpin participant' : 'Pin participant'}
            className={`flex h-8 w-8 items-center justify-center rounded-full backdrop-blur-md border border-white/15 transition-opacity cursor-pointer ${
              isPinned
                ? 'bg-[#2563eb] text-white opacity-100'
                : 'bg-slate-900/65 text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Measured contrast scrim + participant badge */}
      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/10 px-3 py-1 text-xs font-medium text-white max-w-[85%]">
          {isMuted ? (
            <MicOff className="h-3.5 w-3.5 text-[#ef4444] shrink-0" />
          ) : (
            <Mic className={`h-3.5 w-3.5 shrink-0 ${isActiveSpeaker ? 'text-[#10b981]' : 'text-slate-300'}`} />
          )}
          {!isScreenShare && !hasVideo && (
            <CameraOff className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          )}
          <span className="truncate">
            {isScreenShare ? `${displayName} (Presenting)` : displayName}
          </span>
          {isFounder && <FounderBadge variant="meeting" size="xs" />}
          {role === 'host' && !isFounder && <Crown className="h-3 w-3 text-amber-400 shrink-0" />}
        </div>
      </div>
    </div>
  );
});

export function ActiveMeetingScreen({
  joinConfig,
  isMinimized = false,
  onMinimizedChange,
  onMeetingEnded,
}: ActiveMeetingScreenProps) {
  const { firebaseUser, profile, settings, isFounder, pushToast, refreshNotifications } = useApp();
  const userId = firebaseUser!.uid;
  const roomId = joinConfig.meeting.roomName;
  const isVerifiedLocalFounder = Boolean(isFounder || joinConfig.isFounder);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const joinedAtRef = useRef<number>(Date.now());
  const localStreamRef = useRef<MediaStream | null>(null);
  const rawFallbackStreamRef = useRef<MediaStream | null>(null);
  const fallbackEffectsPipelineRef = useRef<StandaloneVideoEffectsPipeline | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(joinConfig.initialScreenStream || null);
  const publishedScreenHandleRef = useRef<PublishedScreenShareHandle | null>(null);
  const liveKitRoomRef = useRef<LiveKitRoom | null>(null);
  const meshRef = useRef<WebRtcMeshManager | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  // Lifecycle & departure deduplication refs
  const leaveExecutedRef = useRef(false);
  const knownPeersRef = useRef<Map<string, string>>(new Map());
  const notifiedLeftRef = useRef<Set<string>>(new Set());
  const departedPeersRef = useRef<Map<string, number>>(new Map());
  const presenceListRef = useRef<RoomPresence[]>([]);
  const roomDocRef = useRef<RoomDoc | null>(null);
  const sidebarTabRef = useRef<SidebarTab>(null);
  const micEnabledRef = useRef(joinConfig.micEnabled);
  const cameraEnabledRef = useRef(joinConfig.cameraEnabled);
  const cameraToggleInFlightRef = useRef(false);
  const initialVisualEffects: VisualEffectsConfig =
    joinConfig.visualEffects || createDefaultVisualEffectsConfig();
  const visualEffectsRef = useRef<VisualEffectsConfig>(initialVisualEffects);
  const defaultPresenterMode: PresenterMode =
    joinConfig.initialPresenterMode ||
    settings?.meetingPreferences?.defaultPresenterMode ||
    'slides';
  const presenterModeRef = useRef<PresenterMode>(defaultPresenterMode);

  const [roomDoc, setRoomDoc] = useState<RoomDoc | null>(null);
  const [serverHostId, setServerHostId] = useState<string>(joinConfig.meeting.hostId);
  const [presenceList, setPresenceList] = useState<RoomPresence[]>([]);
  const [liveKitParticipants, setLiveKitParticipants] = useState<LiveKitRemoteParticipant[]>([]);
  const [serverParticipants, setServerParticipants] = useState<ServerSessionParticipant[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, LiveUserProfile>>({});
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const messagesRef = useRef<RoomChatMessage[]>([]);
  const [waitingRequests, setWaitingRequests] = useState<WaitingRoomRequest[]>([]);
  const [serverWaitingRequests, setServerWaitingRequests] = useState<WaitingRoomRequest[]>([]);
  const [resolvingWaitingId, setResolvingWaitingId] = useState<string | null>(null);
  const seenWaitingIdsRef = useRef<Set<string>>(new Set());

  const [roomPerms, setRoomPerms] = useState({
    isLocked: Boolean(joinConfig.meeting.isLocked),
    isPrivate: Boolean(joinConfig.meeting.isPrivate),
    allowChat: joinConfig.meeting.allowChat !== false,
    allowScreenShare: joinConfig.meeting.allowScreenShare !== false,
  });
  const roomPermsRef = useRef(roomPerms);
  const permPendingUntilRef = useRef<
    Record<'isLocked' | 'isPrivate' | 'allowChat' | 'allowScreenShare', number>
  >({
    isLocked: 0,
    isPrivate: 0,
    allowChat: 0,
    allowScreenShare: 0,
  });
  const permMutationSeqRef = useRef<
    Record<'isLocked' | 'isPrivate' | 'allowChat' | 'allowScreenShare', number>
  >({
    isLocked: 0,
    isPrivate: 0,
    allowChat: 0,
    allowScreenShare: 0,
  });

  const screenCapabilities = useMemo(() => getScreenShareCapabilities(), []);
  const presentationStageRef = useRef<HTMLDivElement | null>(null);
  const screenSharePendingRef = useRef(false);
  const [screenShareStarting, setScreenShareStarting] = useState(false);
  const [screenShareError, setScreenShareError] = useState<string | null>(null);
  const [presentationFullscreen, setPresentationFullscreen] = useState(false);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(
    joinConfig.initialScreenStream || null
  );
  const [screenAudioAvailable, setScreenAudioAvailable] = useState<boolean>(() =>
    Boolean(joinConfig.initialScreenStream?.getAudioTracks().some((t) => t.readyState === 'live'))
  );
  const [includeScreenAudio, setIncludeScreenAudio] = useState<boolean>(
    () => screenCapabilities.supportsAudioCapture
  );
  const [screenAudioMutedByPresenter, setScreenAudioMutedByPresenter] = useState(false);
  const [presentMenuOpen, setPresentMenuOpen] = useState(false);
  const [presenterMode, setPresenterMode] = useState<PresenterMode>(defaultPresenterMode);
  const [remoteStreams, setRemoteStreams] = useState<RemoteStreamEntry[]>([]);
  const [remoteScreenAudio, setRemoteScreenAudio] = useState<RemoteScreenAudioEntry[]>([]);
  const [screenAudioMutedLocally, setScreenAudioMutedLocally] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQualityLevel | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Slide / image deck presenter (explicitly separate from live screen capture)
  const imageDeckRef = useRef<ImageDeckPresenter | null>(null);
  const mobileSlideInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileShareModalOpen, setMobileShareModalOpen] = useState(false);
  const [mobileShareBusy, setMobileShareBusy] = useState(false);
  const [slideState, setSlideState] = useState<{ index: number; total: number; name: string } | null>(null);

  // Built-in browser session recorder + LiveKit Egress state
  const recorderRef = useRef<MeetingSessionRecorder | null>(null);
  const recordingSnapshotRef = useRef<RecordingSourcesSnapshot>({
    meetingTitle: joinConfig.meeting.title,
    meetingCode: joinConfig.meeting.meetingCode,
    videoSources: [],
    audioSources: [],
  });
  const [localRecordingState, setLocalRecordingState] = useState<
    'idle' | 'recording' | 'paused' | 'saving'
  >('idle');
  const [recordingElapsed, setRecordingElapsed] = useState(0);

  const [micEnabled, setMicEnabled] = useState(joinConfig.micEnabled);
  const [cameraEnabled, setCameraEnabled] = useState(joinConfig.cameraEnabled);
  const [cameraDeviceId, setCameraDeviceId] = useState(joinConfig.cameraDeviceId);
  const [micDeviceId, setMicDeviceId] = useState(joinConfig.micDeviceId);
  const [visualEffects, setVisualEffects] = useState<VisualEffectsConfig>(initialVisualEffects);
  const [effectsStatus, setEffectsStatus] = useState<VisualEffectsStatus>({
    state: 'idle',
    delegate: null,
    message: null,
  });
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(
    Boolean(settings?.meetingPreferences?.autoCaptionsOnJoin)
  );
  const [captionLine, setCaptionLine] = useState('');
  const [transcriptLines, setTranscriptLines] = useState<string[]>([]);
  const transcriptLinesRef = useRef<string[]>([]);
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);
  const [localSpeaking, setLocalSpeaking] = useState(false);

  const [layoutMode, setLayoutMode] = useState<'grid' | 'speaker'>(
    settings?.meetingPreferences?.defaultLayout === 'speaker' ? 'speaker' : 'grid'
  );
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [leaveMenuOpen, setLeaveMenuOpen] = useState(false);
  const [currentBreakout, setCurrentBreakout] = useState('main');
  const [activeRecordingEgressId, setActiveRecordingEgressId] = useState<string | null>(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [confirmRemoveTarget, setConfirmRemoveTarget] = useState<RoomPresence | null>(null);
  const [confirmTransferTarget, setConfirmTransferTarget] = useState<RoomPresence | null>(null);
  const [hostActionBusy, setHostActionBusy] = useState(false);

  // Per-participant host media restrictions (for local participant enforcement & host People-tab feedback)
  const [micAllowedByHost, setMicAllowedByHost] = useState(true);
  const micAllowedByHostRef = useRef(true);
  const [cameraAllowedByHost, setCameraAllowedByHost] = useState(true);
  const cameraAllowedByHostRef = useRef(true);
  // null = inherit room allowScreenShare setting; true = explicitly granted by host; false = explicitly denied by host
  const [screenShareAllowedByHost, setScreenShareAllowedByHost] = useState<boolean | null>(null);
  const screenShareAllowedByHostRef = useRef<boolean | null>(null);
  const lastHandledMuteSeqRef = useRef(0);
  const lastHandledCameraOffSeqRef = useRef(0);
  const lastHandledStopScreenSeqRef = useRef(0);
  const lastFirestoreMicAllowedRef = useRef<boolean | undefined>(undefined);
  const lastFirestoreCamAllowedRef = useRef<boolean | undefined>(undefined);
  const lastFirestoreScreenAllowedRef = useRef<boolean | undefined>(undefined);
  const [optimisticMediaPerms, setOptimisticMediaPerms] = useState<
    Record<
      string,
      {
        micAllowed?: boolean;
        cameraAllowed?: boolean;
        screenShareAllowed?: boolean;
        expiresAt: number;
      }
    >
  >({});
  const [mediaControlBusyKey, setMediaControlBusyKey] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState('');
  const [showEmojiRow, setShowEmojiRow] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastInviteDelivery, setLastInviteDelivery] = useState<{
    email: string;
    sent: boolean;
    accepted?: boolean;
    duplicate?: boolean;
    status?: string;
    errorMessage?: string | null;
    inAppDelivered: boolean;
    testingDomainRestricted: boolean;
    joinUrl: string;
    mailtoUrl: string;
    note: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedMeetingId, setCopiedMeetingId] = useState(false);
  const [devices, setDevices] = useState<MediaDevicesSnapshot>({
    cameras: [],
    microphones: [],
    speakers: [],
  });

  const activeHostId = roomDoc?.hostId || serverHostId || joinConfig.meeting.hostId;
  const isHost = activeHostId === userId;
  const isCoHost = Boolean(roomDoc?.coHostIds?.includes(userId));
  const isHostOrCoHost = isHost || isCoHost;
  const canLocalUserPresent =
    isHostOrCoHost ||
    (screenShareAllowedByHost === true
      ? true
      : screenShareAllowedByHost === false
        ? false
        : roomPerms.allowScreenShare);
  const showConnectionIndicators = settings?.meetingPreferences?.showConnectionIndicators !== false;

  useEffect(() => {
    roomPermsRef.current = roomPerms;
  }, [roomPerms]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    transcriptLinesRef.current = transcriptLines;
  }, [transcriptLines]);

  const applyExternalRoomPerms = useCallback(
    (incoming: Partial<typeof roomPerms>) => {
      const now = Date.now();
      setRoomPerms((prev) => {
        const next = {
          isLocked:
            typeof incoming.isLocked === 'boolean' && now > permPendingUntilRef.current.isLocked
              ? incoming.isLocked
              : prev.isLocked,
          isPrivate:
            typeof incoming.isPrivate === 'boolean' && now > permPendingUntilRef.current.isPrivate
              ? incoming.isPrivate
              : prev.isPrivate,
          allowChat:
            typeof incoming.allowChat === 'boolean' && now > permPendingUntilRef.current.allowChat
              ? incoming.allowChat
              : prev.allowChat,
          allowScreenShare:
            typeof incoming.allowScreenShare === 'boolean' &&
            now > permPendingUntilRef.current.allowScreenShare
              ? incoming.allowScreenShare
              : prev.allowScreenShare,
        };
        if (
          next.isLocked === prev.isLocked &&
          next.isPrivate === prev.isPrivate &&
          next.allowChat === prev.allowChat &&
          next.allowScreenShare === prev.allowScreenShare
        ) {
          return prev;
        }
        roomPermsRef.current = next;
        return next;
      });
    },
    []
  );

  // Sync Firestore roomDoc permission changes without clobbering freshly toggled host settings
  useEffect(() => {
    if (!roomDoc) return;
    applyExternalRoomPerms({
      isLocked: typeof roomDoc.isLocked === 'boolean' ? roomDoc.isLocked : undefined,
      isPrivate: typeof roomDoc.isPrivate === 'boolean' ? roomDoc.isPrivate : undefined,
      allowChat: typeof roomDoc.allowChat === 'boolean' ? roomDoc.allowChat : undefined,
      allowScreenShare:
        typeof roomDoc.allowScreenShare === 'boolean' ? roomDoc.allowScreenShare : undefined,
    });
  }, [roomDoc, applyExternalRoomPerms]);

  // Unified waiting room queue merging server-authoritative API + Firestore real-time listener
  const allWaitingRequests = useMemo<WaitingRoomRequest[]>(() => {
    const map = new Map<string, WaitingRoomRequest>();
    serverWaitingRequests.forEach((req) => {
      if (req.status === 'pending') map.set(req.userId, req);
    });
    waitingRequests.forEach((req) => {
      if (req.status === 'pending' && !map.has(req.userId)) {
        map.set(req.userId, req);
      }
    });
    return Array.from(map.values());
  }, [serverWaitingRequests, waitingRequests]);

  // Poll server waiting room queue for host & co-hosts (works even if Firestore rules/index lag)
  useEffect(() => {
    if (!isHostOrCoHost) {
      setServerWaitingRequests([]);
      return;
    }
    let cancelled = false;
    const pollWaiting = async () => {
      if (cancelled || leaveExecutedRef.current) return;
      try {
        const res = await api.listWaitingRoom(joinConfig.meeting.id);
        if (cancelled) return;
        const mapped: WaitingRoomRequest[] = (res.requests || []).map((r) => ({
          id: r.id,
          roomId: r.roomId,
          hostId: activeHostId,
          userId: r.userId,
          displayName: r.displayName,
          avatarUrl: r.avatarUrl || undefined,
          status: r.status,
        }));
        setServerWaitingRequests(mapped);
      } catch {
        // Non-fatal; retry on next poll tick
      }
    };
    pollWaiting();
    const id = window.setInterval(pollWaiting, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activeHostId, isHostOrCoHost, joinConfig.meeting.id]);

  // Alert host/co-host immediately when a new participant knocks in the waiting room
  useEffect(() => {
    if (!isHostOrCoHost) return;
    const activeIds = new Set(allWaitingRequests.map((r) => r.userId));
    for (const prevId of Array.from(seenWaitingIdsRef.current)) {
      if (!activeIds.has(prevId)) {
        seenWaitingIdsRef.current.delete(prevId);
      }
    }
    for (const req of allWaitingRequests) {
      if (!seenWaitingIdsRef.current.has(req.userId)) {
        seenWaitingIdsRef.current.add(req.userId);
        pushToast(
          `${req.displayName} is waiting to join`,
          'info',
          'Use Admit or Deny in the waiting room alert.'
        );
      }
    }
  }, [allWaitingRequests, isHostOrCoHost, pushToast]);

  const handleResolveWaitingRoom = useCallback(
    async (targetUserId: string, decision: 'admitted' | 'denied', displayName?: string) => {
      setResolvingWaitingId(targetUserId);
      setServerWaitingRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
      setWaitingRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
      try {
        await Promise.allSettled([
          api.resolveWaitingRoom(joinConfig.meeting.id, targetUserId, decision),
          resolveWaitingRoomRequest(roomId, targetUserId, decision),
        ]);
        pushToast(
          decision === 'admitted'
            ? `${displayName || 'Participant'} admitted to the meeting`
            : `${displayName || 'Participant'} denied entry`,
          decision === 'admitted' ? 'success' : 'info'
        );
      } finally {
        setResolvingWaitingId((cur) => (cur === targetUserId ? null : cur));
      }
    },
    [joinConfig.meeting.id, pushToast, roomId]
  );

  useEffect(() => {
    sidebarTabRef.current = sidebarTab;
  }, [sidebarTab]);

  useEffect(() => {
    micEnabledRef.current = micEnabled;
  }, [micEnabled]);

  useEffect(() => {
    cameraEnabledRef.current = cameraEnabled;
  }, [cameraEnabled]);

  useEffect(() => {
    presenterModeRef.current = presenterMode;
  }, [presenterMode]);

  useEffect(() => {
    roomDocRef.current = roomDoc;
  }, [roomDoc]);

  useEffect(() => {
    visualEffectsRef.current = visualEffects;
  }, [visualEffects]);

  // Apply AI Visual Effects for WebRTC fallback (ensures both local preview and remote WebRTC peers get processed video)
  const applyFallbackStreamWithEffects = useCallback(
    (rawStream: MediaStream | null, nextConfig?: VisualEffectsConfig) => {
      rawFallbackStreamRef.current = rawStream;
      const cfg = nextConfig || visualEffectsRef.current;

      if (!rawStream || !cameraEnabledRef.current || getLiveVideoTracks(rawStream).length === 0) {
        if (fallbackEffectsPipelineRef.current) {
          fallbackEffectsPipelineRef.current.setInputStream(null);
        }
        localStreamRef.current = rawStream;
        setLocalStream(rawStream);
        meshRef.current?.updateLocalStream(rawStream);
        return rawStream;
      }

      if (!fallbackEffectsPipelineRef.current) {
        fallbackEffectsPipelineRef.current = new StandaloneVideoEffectsPipeline(
          cfg,
          setEffectsStatus
        );
      } else {
        fallbackEffectsPipelineRef.current.updateConfig(cfg);
      }

      const processed = fallbackEffectsPipelineRef.current.setInputStream(rawStream);
      localStreamRef.current = processed;
      setLocalStream(processed);
      meshRef.current?.updateLocalStream(processed);
      return processed;
    },
    []
  );

  // Live-sync Visual Effects changes during an active call (never turns camera ON when camera is OFF)
  useEffect(() => {
    if (!cameraEnabled) {
      if (fallbackEffectsPipelineRef.current) {
        fallbackEffectsPipelineRef.current.setInputStream(null);
      }
      if (!isVisualEffectsActive(visualEffects)) {
        setEffectsStatus({ state: 'idle', delegate: null, message: null });
      }
      return;
    }

    if (liveKitRoomRef.current) {
      syncLiveKitVisualEffects(liveKitRoomRef.current, visualEffects, setEffectsStatus).then(() => {
        if (liveKitRoomRef.current) {
          const updated = buildLiveKitLocalStream(liveKitRoomRef.current);
          localStreamRef.current = updated;
          setLocalStream(updated);
        }
      });
    } else if (rawFallbackStreamRef.current) {
      if (fallbackEffectsPipelineRef.current) {
        const processed = fallbackEffectsPipelineRef.current.updateConfig(visualEffects);
        localStreamRef.current = processed;
        setLocalStream(processed);
        meshRef.current?.updateLocalStream(processed);
      } else {
        applyFallbackStreamWithEffects(rawFallbackStreamRef.current, visualEffects);
      }
    }
  }, [visualEffects, cameraEnabled, applyFallbackStreamWithEffects]);

  // Apply chosen Processing Quality (360p through 2160p 4K) to live camera & report to Host in real time
  useEffect(() => {
    if (leaveExecutedRef.current) return;
    const chosenQuality = visualEffects.qualityMode;

    updateOwnPresence(roomId, userId, { qualityMode: chosenQuality }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !micEnabledRef.current,
        cameraEnabled: cameraEnabledRef.current,
        isScreenSharing: Boolean(screenStreamRef.current),
        qualityMode: chosenQuality,
      })
      .catch(() => {});

    if (cameraEnabled) {
      applyCameraQualityConstraints(
        liveKitRoomRef.current,
        rawFallbackStreamRef.current,
        chosenQuality,
        cameraDeviceId
      ).catch(() => {});
    }
  }, [
    visualEffects.qualityMode,
    cameraEnabled,
    cameraDeviceId,
    joinConfig.displayName,
    joinConfig.meeting.id,
    roomId,
    userId,
  ]);

  const handleRetryVisualEffects = useCallback(() => {
    if (liveKitRoomRef.current) {
      retryLiveKitVisualEffects(liveKitRoomRef.current);
      syncLiveKitVisualEffects(liveKitRoomRef.current, visualEffectsRef.current, setEffectsStatus);
    } else if (fallbackEffectsPipelineRef.current) {
      fallbackEffectsPipelineRef.current.retry();
    }
  }, []);

  const stopAllLocalMediaAndConnections = useCallback(() => {
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore speech cleanup errors
    }
    speechRecRef.current = null;

    if (fallbackEffectsPipelineRef.current) {
      fallbackEffectsPipelineRef.current.destroy();
      fallbackEffectsPipelineRef.current = null;
    }

    if (rawFallbackStreamRef.current) {
      rawFallbackStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      rawFallbackStreamRef.current = null;
    }

    if (imageDeckRef.current) {
      imageDeckRef.current.destroy();
      imageDeckRef.current = null;
    }

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenStreamRef.current = null;
    }
    publishedScreenHandleRef.current = null;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      localStreamRef.current = null;
    }

    if (liveKitRoomRef.current) {
      try {
        liveKitRoomRef.current.disconnect(true);
      } catch {
        // Ignore disconnect error on teardown
      }
      liveKitRoomRef.current = null;
    }

    if (meshRef.current) {
      meshRef.current.destroy();
      meshRef.current = null;
    }
  }, []);

  const stopAndSaveRecording = useCallback(
    async (silent = false) => {
      const recorder = recorderRef.current;
      if (!recorder) return;
      recorderRef.current = null;
      setLocalRecordingState('saving');

      try {
        const result = await recorder.stop();
        if (!result.blob || result.blob.size === 0) {
          if (!silent) {
            pushToast('Recording was empty', 'info', 'Start recording for a few seconds before stopping.');
          }
          return;
        }

        const timeLabel = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        const recTitle = `${roomDocRef.current?.title || joinConfig.meeting.title} · ${timeLabel}`;

        try {
          await api.uploadRecording({
            meetingId: joinConfig.meeting.id,
            title: recTitle,
            durationSeconds: result.durationSeconds,
            blob: result.blob,
            mimeType: result.mimeType,
          });
          refreshNotifications();
          if (!silent) {
            pushToast(
              'Recording saved to Recordings',
              'success',
              'Watch or download your session anytime from the Recordings tab.'
            );
          }
        } catch (uploadErr) {
          // Always preserve the recording via local download if server upload fails
          const ext = result.mimeType.includes('mp4') ? 'mp4' : 'webm';
          const url = URL.createObjectURL(result.blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `meetup-${joinConfig.meeting.meetingCode}.${ext}`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 5000);
          if (!silent) {
            pushToast(
              'Recording downloaded to your device',
              'info',
              uploadErr instanceof Error
                ? `Cloud save failed (${uploadErr.message}), so a local copy was saved.`
                : 'A local copy was saved to your device.'
            );
          }
        }
      } catch (err) {
        if (!silent) {
          pushToast(
            'Could not finalize recording',
            'error',
            err instanceof Error ? err.message : undefined
          );
        }
      } finally {
        setLocalRecordingState('idle');
        setRecordingElapsed(0);
      }
    },
    [joinConfig.meeting.id, joinConfig.meeting.meetingCode, joinConfig.meeting.title, pushToast, refreshNotifications]
  );

  const isPeerTombstoned = useCallback((peerId: string, joinedAtMs?: number | null): boolean => {
    const departedAt = departedPeersRef.current.get(peerId);
    if (!departedAt) return false;
    const now = Date.now();
    if (now - departedAt > 25_000) {
      departedPeersRef.current.delete(peerId);
      return false;
    }
    // If LiveKit actively sees this participant right now, they legitimately rejoined
    if (liveKitRoomRef.current?.remoteParticipants.has(peerId)) {
      departedPeersRef.current.delete(peerId);
      return false;
    }
    // If Firestore presence carries a genuinely newer joinedAt timestamp, allow rejoin
    if (joinedAtMs !== null && joinedAtMs !== undefined && joinedAtMs > departedAt + 1_500) {
      departedPeersRef.current.delete(peerId);
      return false;
    }
    return true;
  }, []);

  const finishAndExit = useCallback(
    async (endedByHost: boolean) => {
      if (leaveExecutedRef.current) return;
      leaveExecutedRef.current = true;

      if (recorderRef.current) {
        await stopAndSaveRecording(false).catch(() => {});
      }

      const durationSeconds = Math.max(0, Math.floor((Date.now() - joinedAtRef.current) / 1000));

      // Turn off local hardware tracks immediately (instant camera LED off),
      // then clear Firestore presence & backend session BEFORE disconnecting LiveKit
      // so remote peers never receive stale presence snapshots after ParticipantDisconnected.
      try {
        speechRecRef.current?.stop();
      } catch {
        // Ignore speech cleanup errors
      }
      speechRecRef.current = null;
      if (fallbackEffectsPipelineRef.current) {
        fallbackEffectsPipelineRef.current.destroy();
        fallbackEffectsPipelineRef.current = null;
      }
      rawFallbackStreamRef.current?.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      rawFallbackStreamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      localStreamRef.current = null;

      await Promise.race([
        Promise.allSettled([
          leaveRoomPresence(roomId, userId),
          api.leaveMeeting(joinConfig.meeting.id, {
            historyId: joinConfig.historyId,
            durationSeconds,
          }),
        ]),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
      ]);

      stopAllLocalMediaAndConnections();

      onMeetingEnded({
        meeting: joinConfig.meeting,
        durationSeconds,
        historyId: joinConfig.historyId,
        endedByHost,
        transcriptText: transcriptLinesRef.current.join('\n'),
        chatMessages: messagesRef.current.map((m) => ({
          senderName: m.senderName,
          message: m.body,
        })),
      });
    },
    [
      joinConfig.historyId,
      joinConfig.meeting,
      onMeetingEnded,
      roomId,
      stopAllLocalMediaAndConnections,
      stopAndSaveRecording,
      userId,
    ]
  );

  // Deduplicated handler when a remote peer leaves, refreshes, closes tab, or expires
  const handlePeerDeparted = useCallback(
    (departedUserId: string, fallbackName?: string) => {
      if (!departedUserId || departedUserId === userId || leaveExecutedRef.current) return;

      // Always tombstone & purge immediately even if toast was already emitted
      departedPeersRef.current.set(departedUserId, Date.now());
      presenceListRef.current = presenceListRef.current.filter((p) => p.userId !== departedUserId);
      setRemoteStreams((prev) => prev.filter((r) => r.userId !== departedUserId));
      setRemoteScreenAudio((prev) => prev.filter((r) => r.userId !== departedUserId));
      setPresenceList((prev) => prev.filter((p) => p.userId !== departedUserId));
      setLiveKitParticipants((prev) => prev.filter((p) => p.userId !== departedUserId));
      setServerParticipants((prev) => prev.filter((p) => p.userId !== departedUserId));

      if (notifiedLeftRef.current.has(departedUserId)) return;
      notifiedLeftRef.current.add(departedUserId);

      const displayName =
        knownPeersRef.current.get(departedUserId) || fallbackName || 'A participant';
      knownPeersRef.current.delete(departedUserId);

      pushToast(`${displayName} left the meeting`, 'info');

      // Deterministic single-writer election so only ONE remaining participant posts the system chat notice
      const remainingSet = new Set<string>(
        presenceListRef.current.map((p) => p.userId).filter((id) => id !== departedUserId)
      );
      liveKitRoomRef.current?.remoteParticipants.forEach((p) => {
        if (p.identity && p.identity !== departedUserId) remainingSet.add(p.identity);
      });
      remainingSet.add(userId);
      const remainingIds = Array.from(remainingSet).sort();

      const hostPresent = remainingIds.includes(joinConfig.meeting.hostId);
      const isDesignatedWriter = hostPresent
        ? userId === joinConfig.meeting.hostId
        : remainingIds[0] === userId;

      if (isDesignatedWriter) {
        sendRoomChat(roomId, userId, 'MeetUp', `${displayName} left the meeting`, 'system').catch(
          () => {}
        );
      }

      // Host or co-host immediately cleans up any orphaned Firestore presence doc left by tab close/refresh
      const currentCoHost = Boolean(roomDocRef.current?.coHostIds?.includes(userId));
      if (isHost || currentCoHost) {
        removeOrphanedPresence(roomId, departedUserId).catch(() => {});
      }
    },
    [isHost, joinConfig.meeting.hostId, pushToast, roomId, userId]
  );

  const finishAndExitRef = useRef(finishAndExit);
  const handlePeerDepartedRef = useRef(handlePeerDeparted);
  const pushToastRef = useRef(pushToast);

  useEffect(() => {
    finishAndExitRef.current = finishAndExit;
  }, [finishAndExit]);

  useEffect(() => {
    handlePeerDepartedRef.current = handlePeerDeparted;
  }, [handlePeerDeparted]);

  useEffect(() => {
    pushToastRef.current = pushToast;
  }, [pushToast]);

  const attachScreenTrackListeners = useCallback(
    (stream: MediaStream, onVideoEnded: () => void) => {
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = onVideoEnded;
      }
      const audioTracks = stream.getAudioTracks();
      const liveAudio = audioTracks.some((t) => t.readyState === 'live');
      setScreenAudioAvailable(liveAudio);
      audioTracks.forEach((audioTrack) => {
        audioTrack.onended = () => {
          const anyLeft = stream.getAudioTracks().some((t) => t.readyState === 'live');
          setScreenAudioAvailable(anyLeft);
        };
      });
    },
    []
  );

  const stopScreenShare = useCallback(async () => {
    const activeStream = screenStreamRef.current;
    const publishedHandle = publishedScreenHandleRef.current;
    screenStreamRef.current = null;
    publishedScreenHandleRef.current = null;
    if (imageDeckRef.current) {
      imageDeckRef.current.destroy();
      imageDeckRef.current = null;
    }
    setSlideState(null);
    setScreenStream(null);
    setScreenAudioAvailable(false);
    setScreenAudioMutedByPresenter(false);
    setScreenShareError(null);
    setPresentationFullscreen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    if (liveKitRoomRef.current) {
      await unpublishLiveKitScreenShare(liveKitRoomRef.current, publishedHandle).catch(() => {});
    }
    meshRef.current?.setScreenShareStream(null);

    if (activeStream) {
      activeStream.getTracks().forEach((t) => {
        t.onended = null;
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
    }
    updateOwnPresence(roomId, userId, {
      isScreenSharing: false,
      stopScreenShareRequested: false,
    }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !micEnabledRef.current,
        cameraEnabled: cameraEnabledRef.current,
        isScreenSharing: false,
        qualityMode: visualEffectsRef.current.qualityMode,
      })
      .catch(() => {});
  }, [joinConfig.displayName, joinConfig.meeting.id, roomId, userId]);

  const stopScreenShareRef = useRef(stopScreenShare);
  useEffect(() => {
    stopScreenShareRef.current = stopScreenShare;
  }, [stopScreenShare]);

  const handleTogglePresentationFullscreen = useCallback(async () => {
    const stageEl = presentationStageRef.current;
    if (!presentationFullscreen) {
      setPresentationFullscreen(true);
      if (stageEl && typeof stageEl.requestFullscreen === 'function') {
        try {
          await stageEl.requestFullscreen();
        } catch {
          // Keep CSS full-viewport overlay active on browsers without Fullscreen API (e.g., iOS Safari)
        }
      }
      return;
    }

    setPresentationFullscreen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
  }, [presentationFullscreen]);

  // Sync React fullscreen state if user exits native fullscreen via Escape or gesture
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setPresentationFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Mobile lifecycle recovery: detect OS-terminated screen capture after app switch & adapt constraints on phone rotation
  useEffect(() => {
    if (!screenStream) return;

    const handleVisibilityReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const active = screenStreamRef.current;
      if (!active) return;
      const liveVideo = active.getVideoTracks().some((t) => t.readyState === 'live');
      if (!liveVideo) {
        void stopScreenShareRef.current();
        pushToastRef.current(
          'Screen sharing stopped',
          'info',
          'Your device ended screen capture while MeetUp was in the background.'
        );
      }
    };

    const handleOrientationChange = () => {
      const active = screenStreamRef.current;
      if (!active) return;
      const degraded = connectionQuality === 'poor';
      window.setTimeout(() => {
        if (!screenStreamRef.current) return;
        applyScreenShareMode(
          screenStreamRef.current,
          liveKitRoomRef.current,
          presenterModeRef.current,
          degraded
        ).catch(() => {});
      }, 220);
    };

    document.addEventListener('visibilitychange', handleVisibilityReturn);
    window.addEventListener('orientationchange', handleOrientationChange);
    window.screen?.orientation?.addEventListener?.('change', handleOrientationChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityReturn);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.screen?.orientation?.removeEventListener?.('change', handleOrientationChange);
    };
  }, [screenStream, connectionQuality]);

  const handlePresenterModeChange = useCallback(
    async (nextMode: PresenterMode) => {
      setPresenterMode(nextMode);
      presenterModeRef.current = nextMode;
      const degraded = connectionQuality === 'poor';
      await applyScreenShareMode(screenStreamRef.current, liveKitRoomRef.current, nextMode, degraded);
    },
    [connectionQuality]
  );

  // Dynamically degrade/recover screen share encoding when LiveKit connection quality shifts
  useEffect(() => {
    if (!screenStreamRef.current || !connectionQuality || connectionQuality === 'reconnecting') {
      return;
    }
    const degraded = connectionQuality === 'poor';
    applyScreenShareMode(
      screenStreamRef.current,
      liveKitRoomRef.current,
      presenterModeRef.current,
      degraded
    ).catch(() => {});
  }, [connectionQuality]);

  // Browser online/offline status listener for graceful temporary network drop feedback
  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setConnectionQuality('reconnecting');
      pushToast('Network connection lost', 'error', 'Attempting to reconnect automatically...');
    };
    const onOnline = () => {
      setIsOffline(false);
      pushToast('Network restored', 'success', 'Re-establishing media connection...');
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [pushToast]);

  // Automatic leave on page refresh, tab close, or browser navigation away via pagehide (not beforeunload-only)
  useEffect(() => {
    const handlePageHide = () => {
      if (leaveExecutedRef.current) return;
      leaveExecutedRef.current = true;

      const durationSeconds = Math.max(0, Math.floor((Date.now() - joinedAtRef.current) / 1000));
      try {
        sessionStorage.setItem(
          'meetup_refresh_leave',
          JSON.stringify({ title: joinConfig.meeting.title, at: Date.now() })
        );
      } catch {
        // Ignore storage restrictions
      }

      // Synchronously stop camera, microphone, screen video, screen audio & send LiveKit disconnect
      stopAllLocalMediaAndConnections();

      // Authenticated keepalive POST survives page unload/refresh to update backend & PostgreSQL
      api.leaveMeetingKeepalive(joinConfig.meeting.id, {
        historyId: joinConfig.historyId,
        durationSeconds,
      });

      // Best-effort Firestore presence delete (also backed up by LiveKit ParticipantDisconnected + host cleanup)
      leaveRoomPresence(roomId, userId).catch(() => {});
    };

    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [
    joinConfig.historyId,
    joinConfig.meeting.id,
    joinConfig.meeting.title,
    roomId,
    stopAllLocalMediaAndConnections,
    userId,
  ]);

  // If user becomes the host (e.g., via transfer), lift any prior participant media restrictions
  useEffect(() => {
    if (!isHost) return;
    if (!micAllowedByHostRef.current) {
      micAllowedByHostRef.current = true;
      setMicAllowedByHost(true);
    }
    if (!cameraAllowedByHostRef.current) {
      cameraAllowedByHostRef.current = true;
      setCameraAllowedByHost(true);
    }
    if (screenShareAllowedByHostRef.current === false) {
      screenShareAllowedByHostRef.current = null;
      setScreenShareAllowedByHost(null);
    }
  }, [isHost]);

  // Enforce room-level or per-participant screen-share denial immediately if currently presenting
  useEffect(() => {
    if (!canLocalUserPresent && screenStreamRef.current) {
      stopScreenShare();
      setPresentMenuOpen(false);
      pushToastRef.current(
        'Screen presenting stopped by host',
        'info',
        'The host restricted your screen presenting access.'
      );
    }
  }, [canLocalUserPresent, stopScreenShare]);

  const forceDisableLocalMic = useCallback(
    (toastTitle?: string, toastDesc?: string) => {
      micEnabledRef.current = false;
      setMicEnabled(false);
      if (liveKitRoomRef.current) {
        liveKitRoomRef.current.localParticipant
          .setMicrophoneEnabled(false)
          .then(() => {
            if (!liveKitRoomRef.current) return;
            const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
            localStreamRef.current = updatedStream;
            setLocalStream(updatedStream);
          })
          .catch(() => {});
      } else {
        localStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        rawFallbackStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      updateOwnPresence(roomId, userId, { isMuted: true, muteRequested: false }).catch(() => {});
      api
        .sendHeartbeat(joinConfig.meeting.id, {
          displayName: joinConfig.displayName,
          isMuted: true,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: Boolean(screenStreamRef.current),
        })
        .catch(() => {});
      if (toastTitle) {
        pushToastRef.current(toastTitle, 'info', toastDesc);
      }
    },
    [joinConfig.displayName, joinConfig.meeting.id, roomId, userId]
  );

  const forceDisableLocalCamera = useCallback(
    (toastTitle?: string, toastDesc?: string) => {
      // Immediately clear local video stream so zero frozen frame remains and profile avatar renders instantly
      cameraEnabledRef.current = false;
      setCameraEnabled(false);
      const curLocal = localStreamRef.current;
      if (curLocal && curLocal.getVideoTracks().length > 0) {
        const liveAudioOnly = curLocal.getAudioTracks().filter((t) => t.readyState === 'live');
        const strippedStream = liveAudioOnly.length > 0 ? new MediaStream(liveAudioOnly) : null;
        setLocalStream(strippedStream);
        if (liveKitRoomRef.current) {
          localStreamRef.current = strippedStream;
        }
      }

      if (liveKitRoomRef.current) {
        liveKitRoomRef.current.localParticipant
          .setCameraEnabled(false)
          .then(() => {
            if (!liveKitRoomRef.current) return;
            const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
            localStreamRef.current = updatedStream;
            setLocalStream(updatedStream);
          })
          .catch(() => {});
      } else {
        if (fallbackEffectsPipelineRef.current) {
          fallbackEffectsPipelineRef.current.setInputStream(null);
        }
        const prevRaw = rawFallbackStreamRef.current || localStreamRef.current;
        if (prevRaw) {
          prevRaw.getVideoTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
          const remainingAudio = prevRaw.getAudioTracks().filter((t) => t.readyState === 'live');
          const audioOnlyStream =
            remainingAudio.length > 0 ? new MediaStream(remainingAudio) : null;
          rawFallbackStreamRef.current = audioOnlyStream;
          localStreamRef.current = audioOnlyStream;
          setLocalStream(audioOnlyStream);
          meshRef.current?.updateLocalStream(audioOnlyStream);
        }
      }

      updateOwnPresence(roomId, userId, {
        cameraEnabled: false,
        cameraOffRequested: false,
      }).catch(() => {});
      api
        .sendHeartbeat(joinConfig.meeting.id, {
          displayName: joinConfig.displayName,
          isMuted: !micEnabledRef.current,
          cameraEnabled: false,
          isScreenSharing: Boolean(screenStreamRef.current),
        })
        .catch(() => {});
      if (toastTitle) {
        pushToastRef.current(toastTitle, 'info', toastDesc);
      }
    },
    [joinConfig.displayName, joinConfig.meeting.id, roomId, userId]
  );

  const applyIncomingMediaControl = useCallback(
    (incoming?: {
      micAllowed?: boolean;
      cameraAllowed?: boolean;
      screenShareAllowed?: boolean | null;
      muteRequested?: boolean;
      cameraOffRequested?: boolean;
      stopScreenShareRequested?: boolean;
      muteSeq?: number;
      cameraOffSeq?: number;
      stopScreenShareSeq?: number;
    }) => {
      if (!incoming || isHost) return;

      let micForcedThisTick = false;
      let camForcedThisTick = false;
      let screenForcedThisTick = false;

      if (
        typeof incoming.micAllowed === 'boolean' &&
        incoming.micAllowed !== micAllowedByHostRef.current
      ) {
        micAllowedByHostRef.current = incoming.micAllowed;
        setMicAllowedByHost(incoming.micAllowed);
        if (!incoming.micAllowed) {
          micForcedThisTick = true;
          forceDisableLocalMic(
            'Host muted your microphone',
            'Microphone access is locked until the host allows it again.'
          );
        } else {
          pushToastRef.current(
            'Host enabled your microphone access',
            'success',
            'You can unmute your microphone now.'
          );
        }
      }

      if (
        typeof incoming.cameraAllowed === 'boolean' &&
        incoming.cameraAllowed !== cameraAllowedByHostRef.current
      ) {
        cameraAllowedByHostRef.current = incoming.cameraAllowed;
        setCameraAllowedByHost(incoming.cameraAllowed);
        if (!incoming.cameraAllowed) {
          camForcedThisTick = true;
          forceDisableLocalCamera(
            'Host turned off your camera',
            'Camera access is locked until the host allows it again.'
          );
        } else {
          pushToastRef.current(
            'Host enabled your camera access',
            'success',
            'You can turn on your camera now.'
          );
        }
      }

      if (
        typeof incoming.screenShareAllowed === 'boolean' &&
        incoming.screenShareAllowed !== screenShareAllowedByHostRef.current
      ) {
        screenShareAllowedByHostRef.current = incoming.screenShareAllowed;
        setScreenShareAllowedByHost(incoming.screenShareAllowed);
        if (!incoming.screenShareAllowed) {
          screenForcedThisTick = true;
          setPresentMenuOpen(false);
          if (screenStreamRef.current) {
            stopScreenShare();
          } else {
            updateOwnPresence(roomId, userId, { stopScreenShareRequested: false }).catch(() => {});
          }
          pushToastRef.current(
            'Host denied your screen presenting access',
            'info',
            'You cannot present your screen until the host grants permission again.'
          );
        } else {
          pushToastRef.current(
            'Host granted you screen presenting access',
            'success',
            'You can present your screen now.'
          );
        }
      }

      const hasNewMuteSeq =
        typeof incoming.muteSeq === 'number' && incoming.muteSeq > lastHandledMuteSeqRef.current;
      if (hasNewMuteSeq) {
        lastHandledMuteSeqRef.current = incoming.muteSeq!;
      }

      if ((incoming.muteRequested || hasNewMuteSeq || !micAllowedByHostRef.current) && !micForcedThisTick) {
        if (micEnabledRef.current) {
          forceDisableLocalMic(
            'Host muted your microphone',
            !micAllowedByHostRef.current
              ? 'Microphone access is locked until the host allows it again.'
              : undefined
          );
        } else if (incoming.muteRequested) {
          updateOwnPresence(roomId, userId, { isMuted: true, muteRequested: false }).catch(() => {});
        }
      }

      const hasNewCamSeq =
        typeof incoming.cameraOffSeq === 'number' &&
        incoming.cameraOffSeq > lastHandledCameraOffSeqRef.current;
      if (hasNewCamSeq) {
        lastHandledCameraOffSeqRef.current = incoming.cameraOffSeq!;
      }

      if (
        (incoming.cameraOffRequested || hasNewCamSeq || !cameraAllowedByHostRef.current) &&
        !camForcedThisTick
      ) {
        if (cameraEnabledRef.current) {
          forceDisableLocalCamera(
            'Host turned off your camera',
            !cameraAllowedByHostRef.current
              ? 'Camera access is locked until the host allows it again.'
              : undefined
          );
        } else if (incoming.cameraOffRequested) {
          updateOwnPresence(roomId, userId, {
            cameraEnabled: false,
            cameraOffRequested: false,
          }).catch(() => {});
        }
      }

      const hasNewStopScreenSeq =
        typeof incoming.stopScreenShareSeq === 'number' &&
        incoming.stopScreenShareSeq > lastHandledStopScreenSeqRef.current;
      if (hasNewStopScreenSeq) {
        lastHandledStopScreenSeqRef.current = incoming.stopScreenShareSeq!;
      }

      if (
        (incoming.stopScreenShareRequested ||
          hasNewStopScreenSeq ||
          screenShareAllowedByHostRef.current === false) &&
        !screenForcedThisTick
      ) {
        if (screenStreamRef.current) {
          stopScreenShare();
          setPresentMenuOpen(false);
          pushToastRef.current(
            'Host stopped your screen presentation',
            'info',
            screenShareAllowedByHostRef.current === false
              ? 'Screen presenting access is locked until the host allows it again.'
              : undefined
          );
        } else if (incoming.stopScreenShareRequested) {
          updateOwnPresence(roomId, userId, {
            isScreenSharing: false,
            stopScreenShareRequested: false,
          }).catch(() => {});
        }
      }
    },
    [forceDisableLocalCamera, forceDisableLocalMic, isHost, roomId, stopScreenShare, userId]
  );

  const applyIncomingMediaControlRef = useRef(applyIncomingMediaControl);
  useEffect(() => {
    applyIncomingMediaControlRef.current = applyIncomingMediaControl;
  }, [applyIncomingMediaControl]);

  // Authenticated 15s session heartbeat + 3.5s active roster & media control sync + safe stale-peer reconciliation
  useEffect(() => {
    const sendPulse = () => {
      if (leaveExecutedRef.current || !navigator.onLine) return;
      api
        .sendHeartbeat(joinConfig.meeting.id, {
          displayName: joinConfig.displayName,
          isMuted: !micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: Boolean(screenStreamRef.current),
          qualityMode: visualEffectsRef.current.qualityMode,
        })
        .then((res) => {
          if (leaveExecutedRef.current) return;
          if (res?.myMediaControl) {
            applyIncomingMediaControlRef.current(res.myMediaControl);
          }
        })
        .catch(() => {});

      const hasOwnPresence = presenceListRef.current.some((p) => p.userId === userId);
      if (!hasOwnPresence && roomDocRef.current?.status === 'active') {
        joinRoomPresence({
          roomId,
          userId,
          displayName: joinConfig.displayName,
          avatarUrl: profile?.avatarUrl || null,
          defaultAvatar: profile?.defaultAvatar || null,
          role: isHost ? 'host' : 'participant',
          isMuted: !micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: Boolean(screenStreamRef.current),
          qualityMode: visualEffectsRef.current.qualityMode,
        }).catch(() => {});
      } else {
        heartbeatOwnPresence(roomId, userId).catch(() => {});
      }
    };

    const syncRoster = () => {
      if (leaveExecutedRef.current || !navigator.onLine) return;
      api
        .getActiveSessions(joinConfig.meeting.id)
        .then((res) => {
          if (leaveExecutedRef.current) return;
          if (res.hostId) {
            setServerHostId(res.hostId);
          }
          if (res.roomSettings) {
            if (res.roomSettings.status === 'ended') {
              finishAndExitRef.current(true);
              return;
            }
            applyExternalRoomPerms({
              isLocked: res.roomSettings.isLocked,
              isPrivate: res.roomSettings.isPrivate,
              allowChat: res.roomSettings.allowChat,
              allowScreenShare: res.roomSettings.allowScreenShare,
            });
          }
          if (res.myMediaControl) {
            applyIncomingMediaControlRef.current(res.myMediaControl);
          }

          const rawServerList = Array.isArray(res.participants) ? res.participants : [];
          const serverList = rawServerList.filter(
            (p) => p.userId === userId || !isPeerTombstoned(p.userId)
          );
          setServerParticipants(serverList);
          serverList.forEach((p) => {
            if (p.userId !== userId) {
              knownPeersRef.current.set(p.userId, p.displayName);
              notifiedLeftRef.current.delete(p.userId);
            }
          });

          const activeSet = new Set(serverList.map((p) => p.userId));
          const lkRoom = liveKitRoomRef.current;
          const now = Date.now();
          const inCallForMs = now - joinedAtRef.current;
          // When LiveKit SFU is authoritative, evict orphaned presence docs quickly (6s);
          // in WebRTC fallback mode, wait for the 45s heartbeat window.
          const evictionWindowMs = res.source === 'livekit' && lkRoom ? 6_000 : 45_000;

          presenceListRef.current.forEach((peer) => {
            if (peer.userId === userId) return;
            const inLiveKit = lkRoom ? lkRoom.remoteParticipants.has(peer.userId) : false;
            if (activeSet.has(peer.userId) || inLiveKit) return;

            const updatedAtMs = getFirestoreTimestampMs(peer.updatedAt);
            const isStale =
              updatedAtMs !== null
                ? now - updatedAtMs > evictionWindowMs
                : inCallForMs > evictionWindowMs;
            if (isStale || isPeerTombstoned(peer.userId)) {
              handlePeerDepartedRef.current(peer.userId, peer.displayName);
            }
          });
        })
        .catch(() => {});
    };

    sendPulse();
    const initialRosterTimeout = window.setTimeout(syncRoster, 1_200);
    const hbId = window.setInterval(sendPulse, 15_000);
    const rosterId = window.setInterval(syncRoster, 3_500);

    return () => {
      window.clearTimeout(initialRosterTimeout);
      window.clearInterval(hbId);
      window.clearInterval(rosterId);
    };
  }, [
    applyExternalRoomPerms,
    isHost,
    isPeerTombstoned,
    joinConfig.displayName,
    joinConfig.meeting.id,
    profile?.avatarUrl,
    roomId,
    userId,
  ]);

  // Initialize LiveKit (single hardware capture!) OR WebRTC fallback + Firestore presence
  useEffect(() => {
    let cancelled = false;

    const startFallbackWebRtc = async (initialScreen: MediaStream | null) => {
      const { stream } = await acquireLocalMedia({
        video: joinConfig.cameraEnabled,
        audio: joinConfig.micEnabled,
        cameraDeviceId: joinConfig.cameraDeviceId,
        micDeviceId: joinConfig.micDeviceId,
        qualityMode: visualEffectsRef.current.qualityMode,
      });
      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      const effectiveStream = applyFallbackStreamWithEffects(stream, visualEffectsRef.current);
      enumerateMediaDevices().then(setDevices).catch(() => {});

      const mesh = new WebRtcMeshManager(roomId, userId, setRemoteStreams, setConnectionQuality);
      mesh.start(effectiveStream);
      if (initialScreen) {
        mesh.setScreenShareStream(initialScreen);
      }
      meshRef.current = mesh;
      setConnectionQuality('good');
    };

    const init = async () => {
      const initialScreen = screenStreamRef.current;

      if (isHost) {
        await ensureFirestoreRoom(joinConfig.meeting).catch(() => {});
      }

      await joinRoomPresence({
        roomId,
        userId,
        displayName: joinConfig.displayName,
        avatarUrl: profile?.avatarUrl || null,
        defaultAvatar: profile?.defaultAvatar || null,
        role: isHost ? 'host' : 'participant',
        isMuted: !joinConfig.micEnabled,
        cameraEnabled: joinConfig.cameraEnabled,
        isScreenSharing: Boolean(initialScreen),
        qualityMode: visualEffectsRef.current.qualityMode,
      }).catch(() => {});

      if (initialScreen) {
        attachScreenTrackListeners(initialScreen, stopScreenShare);
      }

      if (joinConfig.livekit?.configured && joinConfig.livekit.url && joinConfig.livekit.token) {
        try {
          const lkRoom = await connectLiveKitRoom({
            url: joinConfig.livekit.url,
            token: joinConfig.livekit.token,
            cameraEnabled: joinConfig.cameraEnabled,
            micEnabled: joinConfig.micEnabled,
            cameraDeviceId: joinConfig.cameraDeviceId,
            micDeviceId: joinConfig.micDeviceId,
            qualityMode: visualEffectsRef.current.qualityMode,
            onLocalStreamChange: (lkLocalStream) => {
              if (cancelled) return;
              localStreamRef.current = lkLocalStream;
              setLocalStream(lkLocalStream);
            },
            onLocalCameraInterrupted: () => {
              if (cancelled) return;
              cameraEnabledRef.current = false;
              setCameraEnabled(false);
              updateOwnPresence(roomId, userId, { cameraEnabled: false }).catch(() => {});
              api
                .sendHeartbeat(joinConfig.meeting.id, {
                  displayName: joinConfig.displayName,
                  isMuted: !micEnabledRef.current,
                  cameraEnabled: false,
                  isScreenSharing: Boolean(screenStreamRef.current),
                })
                .catch(() => {});
              pushToast('Camera disconnected', 'info', 'Switched to your profile avatar.');
            },
            onLocalScreenShareEnded: () => {
              if (cancelled || !screenStreamRef.current) return;
              void stopScreenShareRef.current();
              pushToast('Presentation stopped', 'info', 'Screen sharing ended.');
            },
            onRemoteStreamsChange: setRemoteStreams,
            onRemoteParticipantsChange: setLiveKitParticipants,
            onRemoteScreenAudioChange: (entries) => {
              setRemoteScreenAudio(entries);
              if (entries.length === 0) setAutoplayBlocked(false);
            },
            onActiveSpeakersChange: setActiveSpeakers,
            onConnectionQualityChange: setConnectionQuality,
            onConnectionStateChange: () => {},
            onParticipantConnected: (identity, name) => {
              if (identity !== userId) {
                if (name) knownPeersRef.current.set(identity, name);
                departedPeersRef.current.delete(identity);
                notifiedLeftRef.current.delete(identity);
              }
            },
            onParticipantDisconnected: (identity, name) => {
              handlePeerDepartedRef.current(identity, name);
            },
            onReconnecting: () => {
              pushToast('Connection interrupted', 'info', 'Reconnecting to the meeting...');
            },
            onReconnected: () => {
              pushToast('Connection restored', 'success');
              if (
                liveKitRoomRef.current &&
                cameraEnabledRef.current &&
                isVisualEffectsActive(visualEffectsRef.current)
              ) {
                syncLiveKitVisualEffects(
                  liveKitRoomRef.current,
                  visualEffectsRef.current,
                  setEffectsStatus
                ).then(() => {
                  if (liveKitRoomRef.current) {
                    const updated = buildLiveKitLocalStream(liveKitRoomRef.current);
                    localStreamRef.current = updated;
                    setLocalStream(updated);
                  }
                });
              }
            },
            onDisconnected: () => {
              if (cancelled) return;
              if (screenStreamRef.current) {
                void stopScreenShareRef.current();
              }
            },
          });

          if (cancelled) {
            lkRoom.disconnect(true);
            return;
          }

          liveKitRoomRef.current = lkRoom;
          enumerateMediaDevices().then(setDevices).catch(() => {});

          // Carry over any Pre-Join Visual Effect immediately onto the outgoing LiveKit camera track
          if (joinConfig.cameraEnabled && isVisualEffectsActive(visualEffectsRef.current)) {
            await syncLiveKitVisualEffects(lkRoom, visualEffectsRef.current, setEffectsStatus);
            const updatedStream = buildLiveKitLocalStream(lkRoom);
            if (!cancelled) {
              localStreamRef.current = updatedStream;
              setLocalStream(updatedStream);
            }
          }

          if (initialScreen) {
            const handle = await publishLiveKitScreenShare(
              lkRoom,
              initialScreen,
              presenterModeRef.current
            ).catch(() => null);
            publishedScreenHandleRef.current = handle;
          }
        } catch (err) {
          if (cancelled) return;
          pushToast(
            'LiveKit fallback active',
            'info',
            err instanceof Error ? err.message : 'Switched to direct WebRTC.'
          );
          await startFallbackWebRtc(initialScreen);
        }
      } else {
        await startFallbackWebRtc(initialScreen);
      }

      if (!initialScreen && joinConfig.startWithScreenShare) {
        pushToast(
          'Ready to present',
          'info',
          'Click the Share Screen button in the bottom bar to choose a tab, window, or screen.'
        );
      }
    };

    init();

    return () => {
      cancelled = true;
      if (!leaveExecutedRef.current) {
        leaveExecutedRef.current = true;
        const durationSeconds = Math.max(0, Math.floor((Date.now() - joinedAtRef.current) / 1000));
        stopAllLocalMediaAndConnections();
        api.leaveMeetingKeepalive(joinConfig.meeting.id, {
          historyId: joinConfig.historyId,
          durationSeconds,
        });
        leaveRoomPresence(roomId, userId).catch(() => {});
      }
    };
  }, []);

  // Local audio level monitor for active speaker glow
  useEffect(() => {
    const cleanup = createAudioLevelMonitor(micEnabled ? localStream : null, (lvl) => {
      setLocalSpeaking(lvl > 0.14);
    });
    return cleanup;
  }, [localStream, micEnabled]);

  // Subscribe Firestore Room, Presence, Chat, and Waiting Room (stable deps so chat updates never re-subscribe)
  useEffect(() => {
    const unsubRoom = subscribeRoom(roomId, (docData) => {
      setRoomDoc(docData);
      if (docData?.status === 'ended') {
        finishAndExitRef.current(true);
      }
    });

    const unsubPresence = subscribePresence(roomId, (rawList) => {
      const filteredList = rawList.filter((p) => {
        if (p.userId === userId) return true;
        return !isPeerTombstoned(p.userId, getFirestoreTimestampMs(p.joinedAt));
      });
      const prevList = presenceListRef.current;
      presenceListRef.current = filteredList;
      setPresenceList(filteredList);

      const currentIds = new Set(filteredList.map((p) => p.userId));
      filteredList.forEach((p) => {
        if (p.userId !== userId) {
          knownPeersRef.current.set(p.userId, p.displayName);
          notifiedLeftRef.current.delete(p.userId);
        }
      });

      // Detect peers removed cleanly from Firestore presence (deduplicated with LiveKit ParticipantDisconnected)
      prevList.forEach((prevPeer) => {
        if (prevPeer.userId !== userId && !currentIds.has(prevPeer.userId)) {
          handlePeerDepartedRef.current(prevPeer.userId, prevPeer.displayName);
        }
      });

      const mine = filteredList.find((p) => p.userId === userId);
      if (mine?.kicked) {
        pushToastRef.current('You were removed from the meeting by the host', 'error');
        finishAndExitRef.current(false);
        return;
      }
      if (mine) {
        const nextFsMic = typeof mine.micAllowed === 'boolean' ? mine.micAllowed : undefined;
        const nextFsCam = typeof mine.cameraAllowed === 'boolean' ? mine.cameraAllowed : undefined;
        const nextFsScreen =
          typeof mine.screenShareAllowed === 'boolean' ? mine.screenShareAllowed : undefined;
        const micChangedInFirestore =
          nextFsMic !== undefined && nextFsMic !== lastFirestoreMicAllowedRef.current;
        const camChangedInFirestore =
          nextFsCam !== undefined && nextFsCam !== lastFirestoreCamAllowedRef.current;
        const screenChangedInFirestore =
          nextFsScreen !== undefined && nextFsScreen !== lastFirestoreScreenAllowedRef.current;
        if (micChangedInFirestore) lastFirestoreMicAllowedRef.current = nextFsMic;
        if (camChangedInFirestore) lastFirestoreCamAllowedRef.current = nextFsCam;
        if (screenChangedInFirestore) lastFirestoreScreenAllowedRef.current = nextFsScreen;

        applyIncomingMediaControlRef.current({
          micAllowed: micChangedInFirestore ? nextFsMic : undefined,
          cameraAllowed: camChangedInFirestore ? nextFsCam : undefined,
          screenShareAllowed: screenChangedInFirestore ? nextFsScreen : undefined,
          muteRequested: Boolean(mine.muteRequested),
          cameraOffRequested: Boolean(mine.cameraOffRequested),
          stopScreenShareRequested: Boolean(mine.stopScreenShareRequested),
        });
      }
    });

    const unsubChat = subscribeRoomMessages(roomId, (msgs) => {
      setMessages((prev) => {
        if (sidebarTabRef.current !== 'chat' && msgs.length > prev.length && prev.length > 0) {
          setUnreadChat((c) => c + (msgs.length - prev.length));
        }
        return msgs;
      });
    });

    const unsubWaiting = isHost
      ? subscribeWaitingRoom(roomId, userId, (reqs) => {
          setWaitingRequests(reqs.filter((r) => r.status === 'pending'));
        })
      : () => {};

    return () => {
      unsubRoom();
      unsubPresence();
      unsubChat();
      unsubWaiting();
    };
  }, [isHost, isPeerTombstoned, roomId, userId]);

  // Auto-register own Firestore presence once room becomes active (handles guests joining before host)
  useEffect(() => {
    if (leaveExecutedRef.current || roomDoc?.status !== 'active') return;
    if (presenceListRef.current.some((p) => p.userId === userId)) return;
    joinRoomPresence({
      roomId,
      userId,
      displayName: joinConfig.displayName,
      avatarUrl: profile?.avatarUrl || null,
      defaultAvatar: profile?.defaultAvatar || null,
      role: isHost ? 'host' : 'participant',
      isMuted: !micEnabledRef.current,
      cameraEnabled: cameraEnabledRef.current,
      isScreenSharing: Boolean(screenStreamRef.current),
      qualityMode: visualEffectsRef.current.qualityMode,
    }).catch(() => {});
  }, [
    isHost,
    joinConfig.displayName,
    profile?.avatarUrl,
    profile?.defaultAvatar,
    roomDoc?.status,
    roomId,
    userId,
  ]);

  // Sync own profile updates (photo, default avatar, name) into live room presence in real time
  useEffect(() => {
    if (leaveExecutedRef.current || roomDoc?.status !== 'active') return;
    if (!presenceListRef.current.some((p) => p.userId === userId)) return;
    const liveSelf = liveProfiles[userId];
    const nextAvatarUrl = liveSelf?.avatarUrl ?? profile?.avatarUrl ?? '';
    const nextDefaultAvatar = liveSelf?.defaultAvatar ?? profile?.defaultAvatar ?? '';
    const nextDisplayName = liveSelf?.displayName || profile?.displayName || joinConfig.displayName;
    updateOwnPresence(roomId, userId, {
      displayName: nextDisplayName,
      avatarUrl: nextAvatarUrl,
      defaultAvatar: nextDefaultAvatar,
    }).catch(() => {});
  }, [
    joinConfig.displayName,
    liveProfiles[userId]?.avatarUrl,
    liveProfiles[userId]?.defaultAvatar,
    liveProfiles[userId]?.displayName,
    profile?.avatarUrl,
    profile?.defaultAvatar,
    profile?.displayName,
    roomDoc?.status,
    roomId,
    userId,
  ]);

  // Live Captions via Web Speech API
  useEffect(() => {
    if (!captionsEnabled) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // Ignore
      }
      speechRecRef.current = null;
      setCaptionLine('');
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      pushToast('Live browser captions are not supported in this browser', 'info');
      setCaptionsEnabled(false);
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          const line = `${joinConfig.displayName}: ${text.trim()}`;
          setTranscriptLines((prev) => [...prev.slice(-150), line]);
          setCaptionLine(line);
        } else {
          interim += text;
        }
      }
      if (interim) {
        setCaptionLine(`${joinConfig.displayName}: ${interim}`);
      }
    };
    rec.onerror = () => {};
    try {
      rec.start();
      speechRecRef.current = rec;
    } catch {
      setCaptionsEnabled(false);
    }

    return () => {
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    };
  }, [captionsEnabled, joinConfig.displayName, pushToast]);

  const toggleMic = async () => {
    const next = !micEnabledRef.current;
    if (next && !micAllowedByHostRef.current && !isHost) {
      pushToast(
        'Microphone restricted by host',
        'info',
        'The host has disabled your microphone access. Wait until the host grants permission.'
      );
      return;
    }
    if (liveKitRoomRef.current) {
      try {
        const opts =
          next && micDeviceId && micDeviceId !== 'default' ? { deviceId: micDeviceId } : undefined;
        await liveKitRoomRef.current.localParticipant.setMicrophoneEnabled(next, opts);
        const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
        localStreamRef.current = updatedStream;
        setLocalStream(updatedStream);
      } catch (err) {
        pushToast(
          'Microphone unavailable',
          'error',
          err instanceof Error ? err.message : 'Unable to change microphone state.'
        );
        return;
      }
    } else if (next && (!localStreamRef.current || localStreamRef.current.getAudioTracks().length === 0)) {
      const { stream, error } = await acquireLocalMedia({
        video: cameraEnabled,
        audio: true,
        cameraDeviceId,
        micDeviceId,
      });
      if (error || !stream) {
        pushToast('Microphone unavailable', 'error', error || undefined);
        return;
      }
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      setLocalStream(stream);
      meshRef.current?.updateLocalStream(stream);
    } else {
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    micEnabledRef.current = next;
    setMicEnabled(next);
    updateOwnPresence(roomId, userId, { isMuted: !next }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !next,
        cameraEnabled: cameraEnabledRef.current,
        isScreenSharing: Boolean(screenStreamRef.current),
      })
      .catch(() => {});
  };

  const toggleCamera = async () => {
    const next = !cameraEnabledRef.current;
    if (next && !cameraAllowedByHostRef.current && !isHost) {
      pushToast(
        'Camera restricted by host',
        'info',
        'The host has disabled your camera access. Wait until the host grants permission.'
      );
      return;
    }
    if (cameraToggleInFlightRef.current) return;
    cameraToggleInFlightRef.current = true;

    try {
      // When turning camera OFF, immediately flip UI state AND strip video tracks from localStream
      // so the <video> element detaches and the avatar appears instantaneously (zero frozen frame)
      if (!next) {
        cameraEnabledRef.current = false;
        setCameraEnabled(false);
        const curLocal = localStreamRef.current;
        if (curLocal && curLocal.getVideoTracks().length > 0) {
          const liveAudioOnly = curLocal.getAudioTracks().filter((t) => t.readyState === 'live');
          const strippedStream = liveAudioOnly.length > 0 ? new MediaStream(liveAudioOnly) : null;
          setLocalStream(strippedStream);
          if (liveKitRoomRef.current) {
            localStreamRef.current = strippedStream;
          }
        }
        updateOwnPresence(roomId, userId, { cameraEnabled: false }).catch(() => {});
        api
          .sendHeartbeat(joinConfig.meeting.id, {
            displayName: joinConfig.displayName,
            isMuted: !micEnabledRef.current,
            cameraEnabled: false,
            isScreenSharing: Boolean(screenStreamRef.current),
          })
          .catch(() => {});
      }

      if (liveKitRoomRef.current) {
        try {
          const opts =
            next && cameraDeviceId && cameraDeviceId !== 'default'
              ? { deviceId: cameraDeviceId }
              : undefined;
          await liveKitRoomRef.current.localParticipant.setCameraEnabled(next, opts);
          if (next && isVisualEffectsActive(visualEffectsRef.current)) {
            await syncLiveKitVisualEffects(
              liveKitRoomRef.current,
              visualEffectsRef.current,
              setEffectsStatus
            );
          }
          const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
          localStreamRef.current = updatedStream;
          setLocalStream(updatedStream);
        } catch (err) {
          cameraEnabledRef.current = false;
          setCameraEnabled(false);
          pushToast(
            'Camera unavailable',
            'error',
            err instanceof Error
              ? err.message
              : 'Camera permission was denied or the device is disconnected.'
          );
          return;
        }
      } else if (!next) {
        // WebRTC fallback: stop AI pipeline & physical video tracks (preserves live mic audio & turns off webcam LED)
        if (fallbackEffectsPipelineRef.current) {
          fallbackEffectsPipelineRef.current.setInputStream(null);
        }
        const prevRaw = rawFallbackStreamRef.current || localStreamRef.current;
        if (prevRaw) {
          prevRaw.getVideoTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
          const remainingAudio = prevRaw.getAudioTracks().filter((t) => t.readyState === 'live');
          const audioOnlyStream =
            remainingAudio.length > 0 ? new MediaStream(remainingAudio) : null;
          rawFallbackStreamRef.current = audioOnlyStream;
          localStreamRef.current = audioOnlyStream;
          setLocalStream(audioOnlyStream);
          meshRef.current?.updateLocalStream(audioOnlyStream);
        }
      } else {
        // WebRTC fallback: acquire fresh video track while keeping existing audio track uninterrupted
        const { stream: camOnlyStream, error } = await acquireLocalMedia({
          video: true,
          audio: false,
          cameraDeviceId,
          qualityMode: visualEffectsRef.current.qualityMode,
        });
        if (error || !camOnlyStream) {
          cameraEnabledRef.current = false;
          setCameraEnabled(false);
          pushToast(
            'Camera unavailable',
            'error',
            error || 'Camera permission was denied or no camera was detected.'
          );
          return;
        }
        const newVideoTrack = camOnlyStream.getVideoTracks()[0];
        if (newVideoTrack) {
          newVideoTrack.onended = () => {
            if (!cameraEnabledRef.current) return;
            cameraEnabledRef.current = false;
            setCameraEnabled(false);
            if (fallbackEffectsPipelineRef.current) {
              fallbackEffectsPipelineRef.current.setInputStream(null);
            }
            const cur = rawFallbackStreamRef.current || localStreamRef.current;
            const liveAudio = cur
              ? cur.getAudioTracks().filter((t) => t.readyState === 'live')
              : [];
            const nextStream = liveAudio.length > 0 ? new MediaStream(liveAudio) : null;
            rawFallbackStreamRef.current = nextStream;
            localStreamRef.current = nextStream;
            setLocalStream(nextStream);
            meshRef.current?.updateLocalStream(nextStream);
            updateOwnPresence(roomId, userId, { cameraEnabled: false }).catch(() => {});
            pushToast('Camera disconnected', 'info', 'Switched to your profile avatar.');
          };
        }
        const existingAudio =
          (rawFallbackStreamRef.current || localStreamRef.current)
            ?.getAudioTracks()
            .filter((t) => t.readyState === 'live') || [];
        const combined = new MediaStream([...camOnlyStream.getVideoTracks(), ...existingAudio]);
        cameraEnabledRef.current = true;
        applyFallbackStreamWithEffects(combined, visualEffectsRef.current);
      }

      if (next) {
        cameraEnabledRef.current = true;
        setCameraEnabled(true);
        updateOwnPresence(roomId, userId, { cameraEnabled: true }).catch(() => {});
        api
          .sendHeartbeat(joinConfig.meeting.id, {
            displayName: joinConfig.displayName,
            isMuted: !micEnabledRef.current,
            cameraEnabled: true,
            isScreenSharing: Boolean(screenStreamRef.current),
          })
          .catch(() => {});
      }
    } finally {
      cameraToggleInFlightRef.current = false;
    }
  };

  const handleHostMediaControl = async (
    target: RoomPresence,
    action: {
      micAllowed?: boolean;
      cameraAllowed?: boolean;
      screenShareAllowed?: boolean;
      muteNow?: boolean;
      turnOffCameraNow?: boolean;
      stopScreenShareNow?: boolean;
    }
  ) => {
    if (!isHostOrCoHost || target.userId === userId || target.role === 'host') return;
    const actionKind =
      action.screenShareAllowed !== undefined || action.stopScreenShareNow
        ? 'screen'
        : action.micAllowed !== undefined || action.muteNow
          ? 'mic'
          : 'cam';
    const busyKey = `${target.userId}:${actionKind}`;
    setMediaControlBusyKey(busyKey);

    // Optimistic host UI update so buttons toggle instantaneously without flicker
    const expiresAt = Date.now() + 8_000;
    setOptimisticMediaPerms((prev) => ({
      ...prev,
      [target.userId]: {
        micAllowed:
          typeof action.micAllowed === 'boolean'
            ? action.micAllowed
            : prev[target.userId]?.micAllowed,
        cameraAllowed:
          typeof action.cameraAllowed === 'boolean'
            ? action.cameraAllowed
            : prev[target.userId]?.cameraAllowed,
        screenShareAllowed:
          typeof action.screenShareAllowed === 'boolean'
            ? action.screenShareAllowed
            : prev[target.userId]?.screenShareAllowed,
        expiresAt,
      },
    }));

    const firestoreUpdates: Partial<
      Pick<
        RoomPresence,
        | 'muteRequested'
        | 'cameraOffRequested'
        | 'stopScreenShareRequested'
        | 'micAllowed'
        | 'cameraAllowed'
        | 'screenShareAllowed'
      >
    > = {};
    if (typeof action.micAllowed === 'boolean') {
      firestoreUpdates.micAllowed = action.micAllowed;
      if (!action.micAllowed) firestoreUpdates.muteRequested = true;
    } else if (action.muteNow) {
      firestoreUpdates.muteRequested = true;
    }
    if (typeof action.cameraAllowed === 'boolean') {
      firestoreUpdates.cameraAllowed = action.cameraAllowed;
      if (!action.cameraAllowed) firestoreUpdates.cameraOffRequested = true;
    } else if (action.turnOffCameraNow) {
      firestoreUpdates.cameraOffRequested = true;
    }
    if (typeof action.screenShareAllowed === 'boolean') {
      firestoreUpdates.screenShareAllowed = action.screenShareAllowed;
      if (!action.screenShareAllowed) firestoreUpdates.stopScreenShareRequested = true;
    } else if (action.stopScreenShareNow) {
      firestoreUpdates.stopScreenShareRequested = true;
    }

    try {
      const [serverRes] = await Promise.allSettled([
        api.controlParticipantMedia(joinConfig.meeting.id, {
          targetUserId: target.userId,
          ...action,
        }),
        hostUpdateParticipant(roomId, target.userId, firestoreUpdates),
      ]);

      if (serverRes.status === 'fulfilled' && serverRes.value?.control) {
        const ctrl = serverRes.value.control;
        setServerParticipants((prev) =>
          prev.map((sp) =>
            sp.userId === target.userId
              ? {
                  ...sp,
                  micAllowed: ctrl.micAllowed,
                  cameraAllowed: ctrl.cameraAllowed,
                  screenShareAllowed: ctrl.screenShareAllowed,
                  isMuted: !ctrl.micAllowed ? true : sp.isMuted,
                  cameraEnabled: !ctrl.cameraAllowed ? false : sp.cameraEnabled,
                  isScreenSharing:
                    ctrl.screenShareAllowed === false ? false : sp.isScreenSharing,
                }
              : sp
          )
        );
      }

      if (action.micAllowed === false) {
        pushToast(
          `Muted & locked ${target.displayName}'s microphone`,
          'info',
          'They cannot unmute until you allow microphone access again.'
        );
      } else if (action.micAllowed === true) {
        pushToast(`Allowed ${target.displayName} to use their microphone`, 'success');
      } else if (action.cameraAllowed === false) {
        pushToast(
          `Turned off & locked ${target.displayName}'s camera`,
          'info',
          'They cannot turn their camera on until you allow camera access again.'
        );
      } else if (action.cameraAllowed === true) {
        pushToast(`Allowed ${target.displayName} to turn on their camera`, 'success');
      } else if (action.screenShareAllowed === false) {
        pushToast(
          `Denied ${target.displayName}'s screen presenting access`,
          'info',
          'Any active screen share was stopped and presenting is locked for them.'
        );
      } else if (action.screenShareAllowed === true) {
        pushToast(`Granted ${target.displayName} access to present their screen`, 'success');
      }
    } catch (err) {
      pushToast(
        'Could not update participant media control',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setMediaControlBusyKey((cur) => (cur === busyKey ? null : cur));
    }
  };

  const switchHardware = async (nextCam: string, nextMic: string) => {
    setCameraDeviceId(nextCam);
    setMicDeviceId(nextMic);
    if (liveKitRoomRef.current) {
      if (nextCam !== cameraDeviceId) {
        await switchLiveKitDevice(liveKitRoomRef.current, 'videoinput', nextCam);
        if (cameraEnabledRef.current && isVisualEffectsActive(visualEffectsRef.current)) {
          await syncLiveKitVisualEffects(
            liveKitRoomRef.current,
            visualEffectsRef.current,
            setEffectsStatus
          );
        }
      }
      if (nextMic !== micDeviceId) {
        await switchLiveKitDevice(liveKitRoomRef.current, 'audioinput', nextMic);
      }
      const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
      localStreamRef.current = updatedStream;
      setLocalStream(updatedStream);
      pushToast('Media device updated', 'success');
      return;
    }

    const { stream, error } = await acquireLocalMedia({
      video: cameraEnabled,
      audio: micEnabled,
      cameraDeviceId: nextCam,
      micDeviceId: nextMic,
    });
    if (error || !stream) {
      pushToast('Could not switch device', 'error', error || undefined);
      return;
    }
    rawFallbackStreamRef.current?.getTracks().forEach((t) => t.stop());
    applyFallbackStreamWithEffects(stream, visualEffectsRef.current);
    pushToast('Media device updated', 'success');
  };

  const publishAcquiredScreenStream = useCallback(
    async (
      stream: MediaStream,
      hasAudio: boolean,
      options?: { suppressNoAudioTip?: boolean; audioUnsupportedNote?: string | null }
    ) => {
      screenStreamRef.current = stream;
      setScreenStream(stream);
      setScreenShareError(null);
      attachScreenTrackListeners(stream, () => {
        void stopScreenShareRef.current();
      });
      updateOwnPresence(roomId, userId, { isScreenSharing: true }).catch(() => {});
      api
        .sendHeartbeat(joinConfig.meeting.id, {
          displayName: joinConfig.displayName,
          isMuted: !micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: true,
        })
        .catch(() => {});

      if (!hasAudio && !options?.suppressNoAudioTip) {
        pushToast(
          'Presenting screen (video only)',
          'info',
          options?.audioUnsupportedNote || screenCapabilities.audioGuidance
        );
      }

      if (liveKitRoomRef.current) {
        try {
          const degraded = connectionQuality === 'poor';
          const published = await publishLiveKitScreenShare(
            liveKitRoomRef.current,
            stream,
            presenterModeRef.current,
            degraded
          );
          publishedScreenHandleRef.current = published;
          if (!published.audioTrack) {
            setScreenAudioAvailable(false);
          }
        } catch (err) {
          console.error('LiveKit screen publish error:', err);
          await stopScreenShareRef.current();
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not publish your screen track to the meeting room.';
          setScreenShareError(msg);
          pushToast('Could not share screen', 'error', msg);
        }
      } else if (meshRef.current) {
        meshRef.current.setScreenShareStream(stream);
      }
    },
    [
      attachScreenTrackListeners,
      connectionQuality,
      joinConfig.displayName,
      joinConfig.meeting.id,
      pushToast,
      roomId,
      screenCapabilities.audioGuidance,
      userId,
    ]
  );

  const handleMobileSlideFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setMobileShareBusy(true);
    try {
      if (screenStreamRef.current) {
        await stopScreenShare();
      }
      if (imageDeckRef.current) {
        imageDeckRef.current.destroy();
      }
      const deck = new ImageDeckPresenter();
      const { stream, count } = await deck.loadFiles(files);
      imageDeckRef.current = deck;
      setSlideState(deck.getSlideState());
      setMobileShareModalOpen(false);
      await publishAcquiredScreenStream(stream, false, { suppressNoAudioTip: true });
      pushToast(
        count === 1 ? 'Presenting 1 slide' : `Presenting ${count} slides`,
        'success',
        count > 1 ? 'Use the Previous / Next arrows above the slide to navigate.' : undefined
      );
    } catch (err) {
      pushToast(
        'Could not load slides',
        'error',
        err instanceof Error ? err.message : 'Please select image files (PNG, JPG, or WebP).'
      );
    } finally {
      e.target.value = '';
      setMobileShareBusy(false);
    }
  };

  const startScreenShareWithOptions = async (withAudio: boolean) => {
    if (screenSharePendingRef.current) return;
    if (!canLocalUserPresent) {
      setPresentMenuOpen(false);
      pushToast(
        'Screen presenting restricted by host',
        'info',
        'The host has denied your screen presenting access. Wait until the host grants permission.'
      );
      return;
    }

    // Do not simulate screen sharing on unsupported browsers — show honest platform guidance instead
    if (!screenCapabilities.canCaptureScreen) {
      setScreenShareError(screenCapabilities.unsupportedReason);
      setPresentMenuOpen(true);
      return;
    }

    screenSharePendingRef.current = true;
    setScreenShareStarting(true);
    setScreenShareError(null);
    try {
      // Acquire display capture directly inside the user click/tap gesture
      const { stream, hasAudio, error, cancelled, audioUnsupportedNote } =
        await acquireScreenShareStream(presenterModeRef.current, {
          includeAudio: withAudio && screenCapabilities.supportsAudioCapture,
        });
      if (cancelled) {
        return;
      }
      if (error || !stream) {
        const msg = error || 'Unable to start screen capture on this device.';
        setScreenShareError(msg);
        setPresentMenuOpen(true);
        pushToast('Screen sharing unavailable', 'error', msg);
        return;
      }

      setPresentMenuOpen(false);

      // Cleanly await unpublishing any prior screen share before publishing the replacement
      if (screenStreamRef.current) {
        await stopScreenShare();
      }
      setScreenAudioMutedByPresenter(false);
      await publishAcquiredScreenStream(stream, hasAudio, {
        suppressNoAudioTip: !withAudio,
        audioUnsupportedNote,
      });
      if (withAudio && hasAudio) {
        pushToast('Presenting screen with audio', 'success');
      } else if (!withAudio || !audioUnsupportedNote) {
        pushToast(
          screenCapabilities.isMobile ? 'Presenting your phone screen' : 'Presenting your screen',
          'success'
        );
      }
    } finally {
      screenSharePendingRef.current = false;
      setScreenShareStarting(false);
    }
  };

  const handleTogglePresenterScreenAudio = async () => {
    const nextMuted = !screenAudioMutedByPresenter;
    const ok = await setScreenShareAudioMuted(
      liveKitRoomRef.current,
      screenStreamRef.current,
      nextMuted
    );
    if (ok) {
      setScreenAudioMutedByPresenter(nextMuted);
      pushToast(
        nextMuted ? 'Screen presentation audio muted' : 'Screen presentation audio unmuted',
        'info'
      );
    }
  };

  const toggleScreenShare = async () => {
    if (!canLocalUserPresent) {
      pushToast(
        'Screen presenting restricted by host',
        'info',
        'The host has denied your screen presenting access. Wait until the host grants permission.'
      );
      return;
    }

    if (screenStreamRef.current) {
      setPresentMenuOpen(false);
      await stopScreenShare();
      pushToast('Presentation stopped', 'info');
      return;
    }

    setScreenShareError(null);
    setPresentMenuOpen((v) => !v);
    setEffectsOpen(false);
    setMoreOpen(false);
    setReactionsOpen(false);
    setLeaveMenuOpen(false);
  };

  const toggleHandRaise = async () => {
    const next = !handRaised;
    setHandRaised(next);
    await updateOwnPresence(roomId, userId, { handRaised: next }).catch(() => {});
  };

  const sendReaction = async (emoji: string) => {
    setReactionsOpen(false);
    await updateOwnPresence(roomId, userId, {
      reaction: emoji,
      reactionAt: Date.now(),
    }).catch(() => {});
    window.setTimeout(() => {
      if (leaveExecutedRef.current) return;
      updateOwnPresence(roomId, userId, { reaction: '', reactionAt: 0 }).catch(() => {});
    }, 3500);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    if (!roomPerms.allowChat && !isHostOrCoHost) {
      pushToast('Chat is currently disabled by the host', 'info');
      return;
    }
    const text = chatInput.trim();
    setChatInput('');
    try {
      await sendRoomChat(roomId, userId, joinConfig.displayName, text, 'text');
      api
        .archiveMessage(joinConfig.meeting.id, {
          message: text,
          senderName: joinConfig.displayName,
          messageType: 'text',
        })
        .catch(() => {});
    } catch (err) {
      pushToast('Could not send message', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const applyRoomPermissionToggle = async (
    field: 'isLocked' | 'isPrivate' | 'allowChat' | 'allowScreenShare',
    enabledMessage: string,
    disabledMessage: string
  ) => {
    const prevValue = roomPermsRef.current[field];
    const next = !prevValue;
    const seq = ++permMutationSeqRef.current[field];
    // Hold external snapshot overrides while the backend + Firestore persist this toggle
    permPendingUntilRef.current[field] = Date.now() + 8_000;

    setRoomPerms((prev) => {
      const updated = { ...prev, [field]: next };
      roomPermsRef.current = updated;
      return updated;
    });

    // Fire Firestore sync in parallel while PostgreSQL PATCH acts as authoritative persistence
    const firestoreSync = updateFirestoreRoom(roomId, { [field]: next }).catch(() => false);

    try {
      const res = await api.updateMeeting(joinConfig.meeting.id, { [field]: next });
      const persistedVal =
        res.meeting && typeof res.meeting[field] === 'boolean' ? res.meeting[field] : next;
      if (permMutationSeqRef.current[field] === seq) {
        // Keep guard active for a few seconds so a lagging Firestore snapshot cannot snap it back
        permPendingUntilRef.current[field] = Date.now() + 6_000;
        setRoomPerms((prev) => {
          const updated = { ...prev, [field]: persistedVal };
          roomPermsRef.current = updated;
          return updated;
        });
      }
      await firestoreSync;
      pushToast(persistedVal ? enabledMessage : disabledMessage, 'info');
    } catch (err) {
      if (permMutationSeqRef.current[field] === seq) {
        permPendingUntilRef.current[field] = 0;
        setRoomPerms((prev) => {
          const reverted = { ...prev, [field]: prevValue };
          roomPermsRef.current = reverted;
          return reverted;
        });
      }
      pushToast(
        'Could not update meeting setting',
        'error',
        err instanceof Error ? err.message : 'Please try again.'
      );
    }
  };

  const handleToggleLock = () =>
    applyRoomPermissionToggle('isLocked', 'Meeting entry locked', 'Meeting entry opened');

  const handleToggleWaitingRoom = () =>
    applyRoomPermissionToggle(
      'isPrivate',
      'Waiting room enabled — host approval required',
      'Waiting room turned off — direct entry allowed'
    );

  const handleToggleRoomPerm = (field: 'allowChat' | 'allowScreenShare') =>
    applyRoomPermissionToggle(
      field,
      field === 'allowChat' ? 'Participant chat enabled' : 'Participant screen share enabled',
      field === 'allowChat' ? 'Participant chat disabled' : 'Participant screen share disabled'
    );

  const handleToggleCoHost = async (target: RoomPresence) => {
    const current = roomDoc?.coHostIds || [];
    const promote = !current.includes(target.userId);
    const nextIds = promote
      ? [...current, target.userId].slice(0, 10)
      : current.filter((id) => id !== target.userId);
    await updateFirestoreRoom(roomId, { coHostIds: nextIds }).catch(() => {});
    await hostUpdateParticipant(roomId, target.userId, {
      role: promote ? 'co_host' : 'participant',
    }).catch(() => {});
    pushToast(
      promote ? `${target.displayName} promoted to Co-Host` : `${target.displayName} is now a Participant`,
      'info'
    );
  };

  const handleRemoveParticipant = async (target: RoomPresence) => {
    setHostActionBusy(true);
    try {
      await hostUpdateParticipant(roomId, target.userId, { kicked: true }).catch(() => {});
      await api.removeParticipant(joinConfig.meeting.id, target.userId).catch(() => {});
      pushToast(`${target.displayName} removed from meeting`, 'info');
      setConfirmRemoveTarget(null);
    } finally {
      setHostActionBusy(false);
    }
  };

  const handleTransferHost = async (target: RoomPresence) => {
    setHostActionBusy(true);
    try {
      await api.transferHost(joinConfig.meeting.id, target.userId);
      setServerHostId(target.userId);
      const nextCoHosts = (roomDoc?.coHostIds || []).filter((id) => id !== target.userId);
      await updateFirestoreRoom(roomId, {
        hostId: target.userId,
        coHostIds: nextCoHosts,
      }).catch(() => {});
      await hostUpdateParticipant(roomId, target.userId, { role: 'host' }).catch(() => {});
      await sendRoomChat(
        roomId,
        userId,
        'MeetUp',
        `${target.displayName} is now the meeting host.`,
        'system'
      ).catch(() => {});
      pushToast(`Host role transferred to ${target.displayName}`, 'success');
      setConfirmTransferTarget(null);
    } catch (err) {
      pushToast(
        'Could not transfer host role',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setHostActionBusy(false);
    }
  };

  const handleEndForEveryone = async () => {
    setHostActionBusy(true);
    try {
      setConfirmEndOpen(false);
      setLeaveMenuOpen(false);
      await updateFirestoreRoom(roomId, { status: 'ended' }).catch(() => {});
      await api.updateMeeting(joinConfig.meeting.id, { status: 'ended' }).catch(() => {});
      await finishAndExit(true);
    } finally {
      setHostActionBusy(false);
    }
  };

  const handlePauseResumeRecording = () => {
    if (!recorderRef.current) return;
    if (localRecordingState === 'recording') {
      recorderRef.current.pause();
      setLocalRecordingState('paused');
      pushToast('Recording paused', 'info');
    } else if (localRecordingState === 'paused') {
      recorderRef.current.resume();
      setLocalRecordingState('recording');
      pushToast('Recording resumed', 'info');
    }
  };

  const handleToggleRecording = async () => {
    setMoreOpen(false);
    if (localRecordingState === 'saving') return;

    if (recorderRef.current) {
      await stopAndSaveRecording(false);
      return;
    }

    if (activeRecordingEgressId) {
      await api.stopRecording(activeRecordingEgressId).catch(() => {});
      setActiveRecordingEgressId(null);
      pushToast('Cloud recording stopped', 'info');
      return;
    }

    if (!isBrowserRecordingSupported()) {
      pushToast(
        'Recording not supported in this browser',
        'error',
        'Use a modern Chromium, Firefox, or Safari browser to record sessions.'
      );
      return;
    }

    try {
      const recorder = new MeetingSessionRecorder(
        () => recordingSnapshotRef.current,
        (elapsed) => setRecordingElapsed(elapsed)
      );
      await recorder.start();
      recorderRef.current = recorder;
      setRecordingElapsed(0);
      setLocalRecordingState('recording');
      pushToast(
        'Session recording started',
        'success',
        'Capturing meeting video and audio. Click Stop to save to Recordings.'
      );
    } catch (err) {
      pushToast(
        'Could not start recording',
        'error',
        err instanceof Error ? err.message : 'Unable to initialize session recorder.'
      );
    }
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement && containerRef.current) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleCopyInvite = async () => {
    await navigator.clipboard
      .writeText(`${window.location.origin}/?join=${joinConfig.meeting.meetingCode}`)
      .catch(() => {});
    setCopiedCode(true);
    pushToast('Meeting link copied', 'success');
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyMeetingId = async () => {
    await navigator.clipboard.writeText(joinConfig.meeting.meetingCode).catch(() => {});
    setCopiedMeetingId(true);
    pushToast('Meeting ID copied', 'success');
    window.setTimeout(() => setCopiedMeetingId(false), 2000);
  };

  const handleInviteEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = inviteEmail.trim();
    if (!targetEmail) return;
    setSendingInvite(true);
    setLastInviteDelivery(null);
    try {
      const res = await api.sendInvitation(joinConfig.meeting.id, targetEmail);
      setLastInviteDelivery({
        email: targetEmail,
        ...res.delivery,
      });
      const isAccepted = Boolean(res.delivery.accepted ?? res.delivery.sent);
      if (res.delivery.duplicate) {
        pushToast('Invitation already sent recently', 'info', targetEmail);
      } else if (isAccepted) {
        pushToast('Invite accepted by Resend', 'success', targetEmail);
      } else if (res.delivery.inAppDelivered) {
        pushToast('Invite sent in MeetUp', 'success', res.delivery.note || targetEmail);
      } else {
        pushToast(
          'Email not sent',
          'info',
          res.delivery.errorMessage || res.delivery.note || 'Open Email App to send.'
        );
      }
      setInviteEmail('');
    } catch (err) {
      pushToast('Invite failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingInvite(false);
    }
  };

  // Authoritative unified roster merging Self + LiveKit SFU + Backend Active Sessions + Firestore Presence + Live Profiles
  const allMembers = useMemo<RoomPresence[]>(() => {
    const map = new Map<string, RoomPresence>();
    const ownPresence = presenceList.find((p) => p.userId === userId);
    const coHostSet = new Set(roomDoc?.coHostIds || []);
    const liveKitMap = new Map<string, LiveKitRemoteParticipant>();
    liveKitParticipants.forEach((lk) => {
      if (lk.userId && lk.userId !== userId) {
        liveKitMap.set(lk.userId, lk);
      }
    });

    const selfLiveProfile = liveProfiles[userId];
    const resolvedSelfName =
      selfLiveProfile?.displayName || profile?.displayName || joinConfig.displayName;
    const resolvedSelfAvatar =
      selfLiveProfile !== undefined
        ? selfLiveProfile.avatarUrl || undefined
        : profile?.avatarUrl || ownPresence?.avatarUrl || undefined;
    const resolvedSelfDefaultAvatar =
      selfLiveProfile !== undefined
        ? selfLiveProfile.defaultAvatar || undefined
        : profile?.defaultAvatar || ownPresence?.defaultAvatar || undefined;

    // 1. Always include local user with live local media & profile state
    map.set(userId, {
      roomId,
      userId,
      displayName: resolvedSelfName,
      avatarUrl: resolvedSelfAvatar,
      defaultAvatar: resolvedSelfDefaultAvatar,
      role: isHost ? 'host' : isCoHost ? 'co_host' : 'participant',
      isFounder: isVerifiedLocalFounder,
      isMuted: !micEnabled,
      cameraEnabled,
      isScreenSharing: Boolean(screenStream),
      handRaised,
      reaction: ownPresence?.reaction,
      reactionAt: ownPresence?.reactionAt,
      breakoutRoom: currentBreakout,
      kicked: false,
      muteRequested: Boolean(ownPresence?.muteRequested),
      cameraOffRequested: Boolean(ownPresence?.cameraOffRequested),
      stopScreenShareRequested: Boolean(ownPresence?.stopScreenShareRequested),
      micAllowed: micAllowedByHost,
      cameraAllowed: cameraAllowedByHost,
      screenShareAllowed:
        typeof screenShareAllowedByHost === 'boolean' ? screenShareAllowedByHost : undefined,
      qualityMode: visualEffects.qualityMode,
    });

    // 2. Merge backend active sessions (LiveKit Server API / Heartbeat / Cloud SQL with avatars)
    serverParticipants.forEach((sp) => {
      if (!sp.userId || sp.userId === userId) return;
      if (!liveKitMap.has(sp.userId) && isPeerTombstoned(sp.userId)) return;
      const role: 'host' | 'co_host' | 'participant' =
        sp.userId === activeHostId
          ? 'host'
          : coHostSet.has(sp.userId)
            ? 'co_host'
            : sp.role;
      map.set(sp.userId, {
        roomId,
        userId: sp.userId,
        displayName: sp.displayName || 'Participant',
        avatarUrl: sp.avatarUrl || undefined,
        defaultAvatar: sp.defaultAvatar || undefined,
        role,
        isFounder: Boolean(sp.isFounder),
        isMuted: sp.isMuted,
        cameraEnabled: sp.cameraEnabled,
        isScreenSharing: sp.isScreenSharing,
        handRaised: false,
        breakoutRoom: 'main',
        kicked: false,
        muteRequested: false,
        cameraOffRequested: false,
        micAllowed: typeof sp.micAllowed === 'boolean' ? sp.micAllowed : true,
        cameraAllowed: typeof sp.cameraAllowed === 'boolean' ? sp.cameraAllowed : true,
        screenShareAllowed:
          typeof sp.screenShareAllowed === 'boolean' ? sp.screenShareAllowed : undefined,
        qualityMode: isValidQualityMode(sp.qualityMode) ? sp.qualityMode : undefined,
      });
    });

    // 3. Merge live LiveKit SFU remote participants (real-time ground truth for connected media state)
    liveKitMap.forEach((lk, peerId) => {
      const existing = map.get(peerId);
      const role: 'host' | 'co_host' | 'participant' =
        peerId === activeHostId
          ? 'host'
          : coHostSet.has(peerId)
            ? 'co_host'
            : existing?.role || 'participant';
      const resolvedName =
        lk.displayName && lk.displayName !== 'Participant'
          ? lk.displayName
          : existing?.displayName || lk.displayName || 'Participant';
      map.set(peerId, {
        roomId,
        userId: peerId,
        displayName: resolvedName,
        avatarUrl: existing?.avatarUrl,
        defaultAvatar: existing?.defaultAvatar,
        role,
        isFounder: Boolean(lk.isFounder || existing?.isFounder),
        isMuted: lk.isMuted,
        cameraEnabled: lk.cameraEnabled,
        isScreenSharing: lk.isScreenSharing,
        handRaised: existing?.handRaised || false,
        reaction: existing?.reaction,
        reactionAt: existing?.reactionAt,
        breakoutRoom: existing?.breakoutRoom || 'main',
        kicked: false,
        muteRequested: existing?.muteRequested || false,
        cameraOffRequested: existing?.cameraOffRequested || false,
        micAllowed: existing?.micAllowed ?? true,
        cameraAllowed: existing?.cameraAllowed ?? true,
        screenShareAllowed: existing?.screenShareAllowed,
        qualityMode: existing?.qualityMode,
      });
    });

    // 4. Merge any remote WebRTC media stream peers not yet listed
    remoteStreams.forEach((rs) => {
      if (!rs.userId || rs.userId === userId || map.has(rs.userId)) return;
      if (!liveKitMap.has(rs.userId) && isPeerTombstoned(rs.userId)) return;
      const hasLiveVideo = rs.stream
        .getVideoTracks()
        .some((t) => t.readyState === 'live' && t.enabled && !t.muted);
      const hasLiveAudio = rs.stream.getAudioTracks().some((t) => t.readyState === 'live');
      map.set(rs.userId, {
        roomId,
        userId: rs.userId,
        displayName: knownPeersRef.current.get(rs.userId) || 'Participant',
        role:
          rs.userId === activeHostId
            ? 'host'
            : coHostSet.has(rs.userId)
              ? 'co_host'
              : 'participant',
        isMuted: !hasLiveAudio,
        cameraEnabled: hasLiveVideo,
        isScreenSharing: rs.isScreenShare,
        handRaised: false,
        breakoutRoom: 'main',
        kicked: false,
        muteRequested: false,
        cameraOffRequested: false,
        micAllowed: true,
        cameraAllowed: true,
      });
    });

    // 5. Merge Firestore presence (enriches reactions, hand raises, avatars, breakouts, quality, and host controls)
    presenceList.forEach((p) => {
      if (!p.userId || p.userId === userId) return;
      if (p.kicked) {
        map.delete(p.userId);
        return;
      }
      if (
        !liveKitMap.has(p.userId) &&
        isPeerTombstoned(p.userId, getFirestoreTimestampMs(p.joinedAt))
      ) {
        return;
      }
      const existing = map.get(p.userId);
      const lk = liveKitMap.get(p.userId);
      const role: 'host' | 'co_host' | 'participant' =
        p.userId === activeHostId
          ? 'host'
          : coHostSet.has(p.userId)
            ? 'co_host'
            : p.role === 'host'
              ? 'participant'
              : p.role;
      map.set(p.userId, {
        ...p,
        displayName:
          p.displayName && p.displayName.trim()
            ? p.displayName
            : existing?.displayName || 'Participant',
        avatarUrl: p.avatarUrl || existing?.avatarUrl,
        defaultAvatar: p.defaultAvatar || existing?.defaultAvatar,
        role,
        // STRICT anti-spoofing: never accept isFounder from client-writable Firestore presence
        isFounder: Boolean(lk?.isFounder || existing?.isFounder),
        // Prefer LiveKit's real-time track state when the peer is actively connected in LiveKit
        isMuted: lk ? lk.isMuted : p.isMuted,
        cameraEnabled: lk ? lk.cameraEnabled : p.cameraEnabled,
        isScreenSharing: lk ? lk.isScreenSharing : p.isScreenSharing,
        // Prefer authoritative server media permission state when available, falling back to Firestore
        micAllowed:
          typeof existing?.micAllowed === 'boolean'
            ? existing.micAllowed
            : typeof p.micAllowed === 'boolean'
              ? p.micAllowed
              : true,
        cameraAllowed:
          typeof existing?.cameraAllowed === 'boolean'
            ? existing.cameraAllowed
            : typeof p.cameraAllowed === 'boolean'
              ? p.cameraAllowed
              : true,
        screenShareAllowed:
          typeof existing?.screenShareAllowed === 'boolean'
            ? existing.screenShareAllowed
            : typeof p.screenShareAllowed === 'boolean'
              ? p.screenShareAllowed
              : undefined,
        qualityMode: isValidQualityMode(p.qualityMode)
          ? p.qualityMode
          : existing?.qualityMode,
        breakoutRoom: p.breakoutRoom || existing?.breakoutRoom || 'main',
      });
    });

    // 6. Overlay real-time Firestore `/users/{uid}` profiles & fresh optimistic host media controls
    const nowTs = Date.now();
    map.forEach((member, memberId) => {
      const liveProf = liveProfiles[memberId];
      const opt = optimisticMediaPerms[memberId];
      const optActive = opt && nowTs < opt.expiresAt;
      if (!liveProf && !optActive) return;
      map.set(memberId, {
        ...member,
        displayName: liveProf?.displayName?.trim() || member.displayName,
        avatarUrl: liveProf ? (liveProf.avatarUrl ? liveProf.avatarUrl : undefined) : member.avatarUrl,
        defaultAvatar: liveProf
          ? liveProf.defaultAvatar
            ? liveProf.defaultAvatar
            : undefined
          : member.defaultAvatar,
        micAllowed:
          optActive && typeof opt.micAllowed === 'boolean' ? opt.micAllowed : member.micAllowed,
        cameraAllowed:
          optActive && typeof opt.cameraAllowed === 'boolean'
            ? opt.cameraAllowed
            : member.cameraAllowed,
        screenShareAllowed:
          optActive && typeof opt.screenShareAllowed === 'boolean'
            ? opt.screenShareAllowed
            : member.screenShareAllowed,
      });
    });

    const roleOrder = { host: 0, co_host: 1, participant: 2 };
    return Array.from(map.values()).sort((a, b) => {
      if (a.userId === userId) return -1;
      if (b.userId === userId) return 1;
      const roleDiff = roleOrder[a.role] - roleOrder[b.role];
      if (roleDiff !== 0) return roleDiff;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [
    presenceList,
    liveKitParticipants,
    micAllowedByHost,
    cameraAllowedByHost,
    screenShareAllowedByHost,
    visualEffects.qualityMode,
    optimisticMediaPerms,
    serverParticipants,
    remoteStreams,
    liveProfiles,
    roomDoc?.coHostIds,
    roomId,
    userId,
    joinConfig.displayName,
    activeHostId,
    profile?.avatarUrl,
    profile?.defaultAvatar,
    profile?.displayName,
    isHost,
    isCoHost,
    micEnabled,
    cameraEnabled,
    screenStream,
    handRaised,
    currentBreakout,
    isPeerTombstoned,
  ]);

  // Subscribe in real time to `/users/{uid}` for all active participants (stable key prevents churn)
  const activeMemberIdsKey = useMemo(
    () => allMembers.map((m) => m.userId).sort().join(','),
    [allMembers]
  );

  useEffect(() => {
    const ids = activeMemberIdsKey ? activeMemberIdsKey.split(',').filter(Boolean) : [];
    if (ids.length === 0) return;
    return subscribeUserProfiles(ids, setLiveProfiles);
  }, [activeMemberIdsKey]);

  // Keep WebRTC mesh peers synchronized with unified active members in the current breakout
  useEffect(() => {
    if (!meshRef.current) return;
    const sameBreakoutIds = allMembers
      .filter((p) => (p.breakoutRoom || 'main') === currentBreakout)
      .map((p) => p.userId);
    meshRef.current.syncPeers(sameBreakoutIds);
  }, [allMembers, currentBreakout]);

  // Build visible video tiles for current breakout room
  const visibleParticipants = useMemo(() => {
    const selfMember = allMembers.find((p) => p.userId === userId);
    const others = allMembers.filter(
      (p) => p.userId !== userId && (p.breakoutRoom || 'main') === currentBreakout
    );
    const lkQualityMap = new Map<string, ConnectionQualityLevel | null | undefined>();
    liveKitParticipants.forEach((lk) => lkQualityMap.set(lk.userId, lk.connectionQuality));

    const selfTile = {
      id: userId,
      userId,
      displayName: `${selfMember?.displayName || joinConfig.displayName} (You)`,
      avatarUrl: selfMember?.avatarUrl || null,
      defaultAvatar: selfMember?.defaultAvatar || null,
      role: isHost ? 'host' : isCoHost ? 'co_host' : 'participant',
      isFounder: Boolean(selfMember?.isFounder || isVerifiedLocalFounder),
      stream: localStream,
      isMuted: !micEnabled,
      cameraEnabled,
      isPresenting: Boolean(screenStream),
      isReconnecting: connectionQuality === 'reconnecting' || isOffline,
      handRaised,
      isActiveSpeaker: localSpeaking || activeSpeakers.includes(userId),
      isScreenShare: false,
      mirror: true,
      reaction: selfMember?.reaction,
    };

    const peerTiles = others.map((p) => {
      const remote = remoteStreams.find((r) => r.userId === p.userId && !r.isScreenShare);
      return {
        id: p.userId,
        userId: p.userId,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl || null,
        defaultAvatar: p.defaultAvatar || null,
        role: p.role,
        isFounder: Boolean(p.isFounder),
        stream: remote?.stream || null,
        isMuted: p.isMuted,
        // STRICT: Respect real-time cameraEnabled state (never force true from a stale frozen video track)
        cameraEnabled: p.cameraEnabled,
        isPresenting: p.isScreenSharing,
        isReconnecting: lkQualityMap.get(p.userId) === 'reconnecting',
        handRaised: p.handRaised,
        isActiveSpeaker: activeSpeakers.includes(p.userId),
        isScreenShare: false,
        mirror: false,
        reaction: p.reaction,
      };
    });

    return [selfTile, ...peerTiles];
  }, [
    allMembers,
    liveKitParticipants,
    userId,
    currentBreakout,
    joinConfig.displayName,
    isHost,
    isCoHost,
    isVerifiedLocalFounder,
    localStream,
    micEnabled,
    cameraEnabled,
    screenStream,
    connectionQuality,
    isOffline,
    handRaised,
    localSpeaking,
    activeSpeakers,
    remoteStreams,
  ]);

  // Active screen share spotlight (local, LiveKit remote screen track, or WebRTC fallback remote presenter)
  const activeScreenTile = useMemo(() => {
    if (screenStream) {
      return {
        id: 'local-screen',
        userId,
        isLocal: true,
        displayName: joinConfig.displayName,
        isFounder: isVerifiedLocalFounder,
        stream: screenStream,
      };
    }
    const remoteScreen = remoteStreams.find((r) => r.isScreenShare);
    if (remoteScreen) {
      const peer = allMembers.find((p) => p.userId === remoteScreen.userId);
      return {
        id: `screen-${remoteScreen.userId}`,
        userId: remoteScreen.userId,
        isLocal: false,
        displayName: peer?.displayName || knownPeersRef.current.get(remoteScreen.userId) || 'Presenter',
        isFounder: Boolean(peer?.isFounder),
        stream: remoteScreen.stream,
      };
    }
    // WebRTC fallback mode replaces the presenter's peer video track while presence marks isScreenSharing=true
    if (!liveKitRoomRef.current) {
      const fallbackPresenter = allMembers.find((p) => p.userId !== userId && p.isScreenSharing);
      if (fallbackPresenter) {
        const fallbackStream = remoteStreams.find((r) => r.userId === fallbackPresenter.userId);
        if (fallbackStream) {
          return {
            id: `screen-${fallbackPresenter.userId}`,
            userId: fallbackPresenter.userId,
            isLocal: false,
            displayName: fallbackPresenter.displayName,
            isFounder: Boolean(fallbackPresenter.isFounder),
            stream: fallbackStream.stream,
          };
        }
      }
    }
    return null;
  }, [screenStream, userId, joinConfig.displayName, isVerifiedLocalFounder, remoteStreams, allMembers]);

  const activeRemoteScreenHasAudio = useMemo(() => {
    if (!activeScreenTile || activeScreenTile.isLocal) return false;
    return remoteScreenAudio.some((entry) => entry.userId === activeScreenTile.userId);
  }, [activeScreenTile, remoteScreenAudio]);

  const handleAutoplayBlocked = useCallback(() => {
    setAutoplayBlocked(true);
  }, []);

  const handleUnlockPresentationAudio = useCallback(() => {
    setAutoplayBlocked(false);
    setScreenAudioMutedLocally(false);
    // Re-trigger playback inside user click gesture
    document.querySelectorAll('audio').forEach((el) => {
      el.play().catch(() => {});
    });
  }, []);

  const handleTogglePin = useCallback((tileId: string) => {
    setPinnedId((prev) => (prev === tileId ? null : tileId));
  }, []);

  // Keep live video & audio references synchronized for built-in session recording
  useEffect(() => {
    const videoSources = [
      ...(activeScreenTile
        ? [
            {
              id: activeScreenTile.id,
              label: `${activeScreenTile.displayName} (Presenting)`,
              stream: activeScreenTile.stream,
              isScreenShare: true,
              mirror: false,
            },
          ]
        : []),
      ...visibleParticipants.map((tile) => ({
        id: tile.id,
        label: tile.displayName,
        stream: tile.cameraEnabled ? tile.stream : null,
        isScreenShare: false,
        mirror: tile.mirror,
      })),
    ];

    const audioSources = [
      { id: 'local-audio', stream: micEnabled ? localStream : null },
      ...remoteStreams.map((r) => ({ id: `remote-${r.userId}`, stream: r.stream })),
      ...remoteScreenAudio.map((a) => ({ id: `screen-audio-${a.trackId}`, stream: a.stream })),
    ];

    recordingSnapshotRef.current = {
      meetingTitle: roomDoc?.title || joinConfig.meeting.title,
      meetingCode: joinConfig.meeting.meetingCode,
      videoSources,
      audioSources,
    };
  }, [
    activeScreenTile,
    joinConfig.meeting.meetingCode,
    joinConfig.meeting.title,
    localStream,
    micEnabled,
    remoteScreenAudio,
    remoteStreams,
    roomDoc?.title,
    visibleParticipants,
  ]);

  const spotlightTile = useMemo(() => {
    if (pinnedId) {
      return visibleParticipants.find((t) => t.id === pinnedId) || null;
    }
    if (layoutMode === 'speaker') {
      return (
        visibleParticipants.find((t) => t.isActiveSpeaker) || visibleParticipants[0] || null
      );
    }
    return null;
  }, [pinnedId, layoutMode, visibleParticipants]);

  const gridColsClass =
    visibleParticipants.length <= 1
      ? 'grid-cols-1 max-w-4xl mx-auto'
      : visibleParticipants.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : visibleParticipants.length <= 4
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-2 lg:grid-cols-3';

  // Picture-in-Picture & Pop-Up Screen State
  const [osPipActive, setOsPipActive] = useState(false);
  const [autoPopoutOnLeave, setAutoPopoutOnLeave] = useState(true);
  const [miniPos, setMiniPos] = useState<{ x: number; y: number } | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const miniVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipManagerRef = useRef<CallPipManager | null>(null);
  const autoEnteredPipRef = useRef(false);

  const pipActiveTile = useMemo(() => {
    const hasLiveVideo = (stream: MediaStream | null | undefined) =>
      Boolean(stream && getLiveVideoTracks(stream).length > 0);

    // 1. Always show active presentation centered when someone is presenting
    if (activeScreenTile && hasLiveVideo(activeScreenTile.stream)) {
      return {
        label: activeScreenTile.displayName,
        stream: activeScreenTile.stream,
        mirror: false,
        isPresenting: true,
        avatarUrl: undefined as string | undefined,
        defaultAvatar: undefined as string | undefined,
        cameraEnabled: true,
      };
    }

    // 2. Otherwise prioritize whoever has a live camera ON (spotlight -> remote speaking -> remote -> self)
    const liveCameraTile =
      (spotlightTile && spotlightTile.cameraEnabled && hasLiveVideo(spotlightTile.stream)
        ? spotlightTile
        : null) ||
      visibleParticipants.find(
        (t) =>
          t.userId !== userId &&
          t.isActiveSpeaker &&
          t.cameraEnabled &&
          hasLiveVideo(t.stream)
      ) ||
      visibleParticipants.find(
        (t) => t.userId !== userId && t.cameraEnabled && hasLiveVideo(t.stream)
      ) ||
      visibleParticipants.find(
        (t) => t.userId === userId && t.cameraEnabled && hasLiveVideo(t.stream)
      );

    if (liveCameraTile) {
      return {
        label: liveCameraTile.displayName,
        stream: liveCameraTile.stream,
        mirror: liveCameraTile.mirror,
        isPresenting: false,
        avatarUrl: liveCameraTile.avatarUrl,
        defaultAvatar: liveCameraTile.defaultAvatar,
        cameraEnabled: true,
      };
    }

    // 3. Fallback avatar when nobody is presenting and all cameras are off
    const fallback =
      spotlightTile ||
      visibleParticipants.find((t) => t.userId !== userId && t.isActiveSpeaker) ||
      visibleParticipants.find((t) => t.userId !== userId) ||
      visibleParticipants[0];

    if (!fallback) {
      return {
        label: joinConfig.displayName,
        stream: null,
        mirror: true,
        isPresenting: false,
        avatarUrl: profile?.avatarUrl || undefined,
        defaultAvatar: profile?.defaultAvatar || undefined,
        cameraEnabled: false,
      };
    }
    return {
      label: fallback.displayName,
      stream: null,
      mirror: fallback.mirror,
      isPresenting: false,
      avatarUrl: fallback.avatarUrl,
      defaultAvatar: fallback.defaultAvatar,
      cameraEnabled: false,
    };
  }, [activeScreenTile, spotlightTile, visibleParticipants, userId, joinConfig.displayName, profile]);

  const toggleMicRef = useRef(toggleMic);
  const toggleCameraRef = useRef(toggleCamera);
  useEffect(() => {
    toggleMicRef.current = toggleMic;
    toggleCameraRef.current = toggleCamera;
  }, [toggleMic, toggleCamera]);

  // Initialize OS Picture-in-Picture manager
  useEffect(() => {
    const manager = new CallPipManager(
      {
        meetingTitle: roomDoc?.title || joinConfig.meeting.title,
        meetingCode: joinConfig.meeting.meetingCode,
        participantCount: allMembers.length,
        micEnabled,
        cameraEnabled,
        activeLabel: pipActiveTile.label,
        activeStream: pipActiveTile.stream,
        mirror: pipActiveTile.mirror,
        isPresenting: pipActiveTile.isPresenting,
        elapsedText: formatDuration(Math.floor((Date.now() - joinedAtRef.current) / 1000)),
      },
      {
        onToggleMic: () => void toggleMicRef.current(),
        onToggleCamera: () => void toggleCameraRef.current(),
        onReturnToTab: () => onMinimizedChange?.(false),
        onLeaveCall: () => void finishAndExitRef.current(false),
      },
      (active, _mode, meta) => {
        setOsPipActive(active);
        if (active && (meta?.viaBackground || document.visibilityState === 'hidden')) {
          autoEnteredPipRef.current = true;
        }
        if (!active) {
          autoEnteredPipRef.current = false;
        }
      }
    );
    pipManagerRef.current = manager;
    // Immediately pre-prime the PiP <video autoPictureInPicture> element so tab/app switches work
    manager.warmUp(true, false);

    // Unlock silent audio keepalive on first user gesture for mobile Chrome/Safari auto-PiP
    const handleFirstGesture = () => {
      pipManagerRef.current?.warmUp(autoPopoutOnLeaveRef.current, true);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      manager.destroy();
      pipManagerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const autoPopoutOnLeaveRef = useRef(autoPopoutOnLeave);
  useEffect(() => {
    autoPopoutOnLeaveRef.current = autoPopoutOnLeave;
    pipManagerRef.current?.setAutoPipEnabled(autoPopoutOnLeave);
  }, [autoPopoutOnLeave]);

  // Keep OS PiP snapshot synced live every second & on media changes
  useEffect(() => {
    const pushSnapshot = () => {
      pipManagerRef.current?.updateSnapshot({
        meetingTitle: roomDoc?.title || joinConfig.meeting.title,
        meetingCode: joinConfig.meeting.meetingCode,
        participantCount: allMembers.length,
        micEnabled,
        cameraEnabled,
        activeLabel: pipActiveTile.label,
        activeStream: pipActiveTile.stream,
        mirror: pipActiveTile.mirror,
        isPresenting: pipActiveTile.isPresenting,
        elapsedText: formatDuration(Math.floor((Date.now() - joinedAtRef.current) / 1000)),
      });
    };
    pushSnapshot();
    const timer = window.setInterval(pushSnapshot, 1000);
    return () => window.clearInterval(timer);
  }, [
    roomDoc?.title,
    joinConfig.meeting.title,
    joinConfig.meeting.meetingCode,
    allMembers.length,
    micEnabled,
    cameraEnabled,
    pipActiveTile,
  ]);

  // Bind live video stream reliably to the in-app floating pop-up preview (re-binds whenever video tracks change)
  const pipStreamTrackKey = pipActiveTile.stream
    ? `${pipActiveTile.stream.id}:${getLiveVideoTracks(pipActiveTile.stream)
        .map((t) => t.id)
        .join(',')}`
    : '';

  useEffect(() => {
    const el = miniVideoRef.current;
    if (!el) return;
    if (isMinimized && pipActiveTile.stream && pipStreamTrackKey) {
      if (el.srcObject !== pipActiveTile.stream) {
        el.srcObject = pipActiveTile.stream;
      }
      const tryPlay = () => {
        el.play().catch(() => {});
      };
      tryPlay();
      el.addEventListener('loadedmetadata', tryPlay);
      return () => {
        el.removeEventListener('loadedmetadata', tryPlay);
      };
    } else if (el.srcObject) {
      detachVideoElement(el);
    }
  }, [isMinimized, pipActiveTile.stream, pipStreamTrackKey]);

  // Keep PiP manager action callbacks fresh (prevents stale onMinimizedChange closures)
  useEffect(() => {
    pipManagerRef.current?.updateActions({
      onToggleMic: () => void toggleMicRef.current(),
      onToggleCamera: () => void toggleCameraRef.current(),
      onReturnToTab: () => onMinimizedChange?.(false),
      onLeaveCall: () => void finishAndExitRef.current(false),
    });
  }, [onMinimizedChange]);

  // Clamp draggable floating pop-up position inside viewport when window resizes
  useEffect(() => {
    if (!isMinimized || !miniPos) return;
    const handleResize = () => {
      setMiniPos((prev) => {
        if (!prev) return prev;
        const maxX = Math.max(8, window.innerWidth - 260);
        const maxY = Math.max(8, window.innerHeight - 240);
        return {
          x: Math.max(8, Math.min(maxX, prev.x)),
          y: Math.max(8, Math.min(maxY, prev.y)),
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMinimized, miniPos]);

  // Automatic Picture-in-Picture when user switches browser tabs or leaves the app on mobile
  useEffect(() => {
    pipManagerRef.current?.setAutoPipEnabled(autoPopoutOnLeave);
    if (!autoPopoutOnLeave) return;

    let desktopFallbackTimer: number | null = null;

    const tryAutoPip = async () => {
      if (leaveExecutedRef.current || !pipManagerRef.current || pipManagerRef.current.isActive()) {
        return;
      }
      const mode = await pipManagerRef.current.open({
        preferDocumentPip: !isMobileBrowser(),
        fromAutoTrigger: true,
      });
      if (mode) {
        autoEnteredPipRef.current = true;
      }
    };

    const handleBackgroundLeave = () => {
      if (desktopFallbackTimer !== null) {
        window.clearTimeout(desktopFallbackTimer);
        desktopFallbackTimer = null;
      }
      if (isMobileBrowser()) {
        void tryAutoPip();
      } else {
        desktopFallbackTimer = window.setTimeout(() => {
          desktopFallbackTimer = null;
          if (document.visibilityState === 'hidden') {
            void tryAutoPip();
          }
        }, 120);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        handleBackgroundLeave();
      } else if (document.visibilityState === 'visible') {
        if (desktopFallbackTimer !== null) {
          window.clearTimeout(desktopFallbackTimer);
          desktopFallbackTimer = null;
        }
        const activeMode = pipManagerRef.current?.getActiveMode();
        if (autoEnteredPipRef.current || activeMode === 'fullscreen') {
          autoEnteredPipRef.current = false;
          void pipManagerRef.current?.close();
        }
        pipManagerRef.current?.warmUp(true, false);
      }
    };

    const handlePageHide = () => {
      if (isMobileBrowser()) {
        void tryAutoPip();
      }
    };

    const handleWindowBlur = () => {
      if (isMobileBrowser()) {
        void tryAutoPip();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      if (desktopFallbackTimer !== null) {
        window.clearTimeout(desktopFallbackTimer);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [autoPopoutOnLeave]);

  const handleOpenOsPopout = async () => {
    if (!pipManagerRef.current) {
      if (onMinimizedChange) {
        onMinimizedChange(!isMinimized);
      }
      return;
    }
    if (pipManagerRef.current.isActive()) {
      await pipManagerRef.current.close();
      return;
    }
    // Invoke open() immediately on the user click gesture (no preceding warmUp) so Document PiP
    // and requestPictureInPicture always retain fresh user activation.
    const mode = await pipManagerRef.current.open({ preferDocumentPip: !isMobileBrowser() });
    if (mode) {
      if (isMinimized) {
        onMinimizedChange?.(false);
      }
      pushToast('Pop-up window active', 'success');
    } else if (onMinimizedChange) {
      onMinimizedChange(true);
      pushToast('Floating pop-up screen active', 'success');
    } else {
      pushToast('Pop-up screen unavailable in this browser frame', 'info');
    }
  };

  const handleMinimizeToPopup = () => {
    setLeaveMenuOpen(false);
    setMoreOpen(false);
    setPresentMenuOpen(false);
    if (pipManagerRef.current?.isActive()) {
      void pipManagerRef.current.close();
    }
    if (onMinimizedChange) {
      onMinimizedChange(true);
    } else {
      void handleOpenOsPopout();
    }
  };

  const handleMiniPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const headerEl = e.currentTarget;
    const container = headerEl.parentElement;
    const rect = container?.getBoundingClientRect();
    if (!rect) return;
    const boxW = rect.width;
    const boxH = rect.height;
    try {
      headerEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture restriction
    }
    dragOffsetRef.current = {
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
    };
    const handleMove = (ev: PointerEvent) => {
      if (!dragOffsetRef.current) return;
      const nextX = Math.max(8, Math.min(window.innerWidth - boxW - 8, ev.clientX - dragOffsetRef.current.dx));
      const nextY = Math.max(8, Math.min(window.innerHeight - boxH - 8, ev.clientY - dragOffsetRef.current.dy));
      setMiniPos({ x: nextX, y: nextY });
    };
    const handleUp = () => {
      dragOffsetRef.current = null;
      try {
        headerEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <>
      {/* Floating In-App Pop-Up Screen when minimized */}
      {isMinimized && (
        <div
          style={
            miniPos
              ? { left: `${miniPos.x}px`, top: `${miniPos.y}px` }
              : { right: '14px', bottom: '14px' }
          }
          className="fixed z-50 w-[236px] sm:w-[348px] rounded-2xl border border-white/15 bg-[#0b1326]/95 backdrop-blur-2xl shadow-2xl shadow-black/60 overflow-hidden text-white select-none"
        >
          {/* Draggable Pop-Up Header */}
          <div
            onPointerDown={handleMiniPointerDown}
            className="flex items-center justify-between gap-2 px-3 py-2 bg-[#090d16]/90 border-b border-white/10 cursor-move touch-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-xs font-semibold truncate">
                {roomDoc?.title || joinConfig.meeting.title}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {isAnyOsPipSupported() && (
                <button
                  type="button"
                  onClick={() => void handleOpenOsPopout()}
                  title="Pop out to browser window (PiP)"
                  className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onMinimizedChange?.(false)}
                title="Expand meeting to full screen"
                className="p-1.5 rounded-lg text-[#93c5fd] hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Live Video / Presentation / Avatar Stage */}
          <div
            onDoubleClick={() => onMinimizedChange?.(false)}
            className={`relative aspect-video w-full flex items-center justify-center overflow-hidden ${
              pipActiveTile.isPresenting
                ? 'bg-[#050811]'
                : 'bg-gradient-to-b from-[#13203d] to-[#090d16]'
            }`}
          >
            {pipActiveTile.stream ? (
              <video
                ref={miniVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full ${
                  pipActiveTile.isPresenting
                    ? 'object-contain bg-[#050811]'
                    : `object-cover ${pipActiveTile.mirror ? '-scale-x-100' : ''}`
                }`}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 px-3">
                <ParticipantAvatar
                  name={pipActiveTile.label}
                  avatarUrl={pipActiveTile.avatarUrl}
                  defaultAvatar={pipActiveTile.defaultAvatar}
                  size="md"
                />
                <span className="text-xs font-medium text-slate-300 truncate max-w-[200px]">
                  {pipActiveTile.label}
                </span>
              </div>
            )}
            {pipActiveTile.isPresenting && (
              <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-[#090d16]/80 border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-white pointer-events-none">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Presenting
              </span>
            )}
            {allMembers.length > 0 && (
              <span
                title={`${allMembers.length} in call`}
                className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#090d16]/80 border border-white/15 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums pointer-events-none"
              >
                <Users className="h-3 w-3 text-[#93c5fd]" />
                {allMembers.length}
              </span>
            )}
          </div>

          {/* Bottom-Only Pop-Up Controls: Mute, Call Decline, Camera */}
          <div className="flex items-center justify-center gap-3.5 px-3 py-2.5 bg-[#0b1326] border-t border-white/8">
            <button
              type="button"
              onClick={toggleMic}
              title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                micEnabled ? 'bg-white/12 hover:bg-white/20 text-white' : 'bg-[#ef4444] text-white'
              }`}
            >
              {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => finishAndExit(false)}
              title="Decline / Leave call"
              aria-label="Leave call"
              className="flex h-9 w-11 items-center justify-center rounded-full bg-[#ef4444] hover:bg-rose-600 text-white transition-colors cursor-pointer"
            >
              <PhoneOff className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleCamera}
              title={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
              aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                cameraEnabled ? 'bg-white/12 hover:bg-white/20 text-white' : 'bg-[#ef4444] text-white'
              }`}
            >
              {cameraEnabled ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        className={
          isMinimized
            ? 'fixed inset-0 -z-50 opacity-0 pointer-events-none h-dvh w-screen overflow-hidden'
            : 'h-dvh w-screen overflow-hidden bg-[#090d16] text-[#dae2fd] flex flex-col select-none'
        }
      >
      {/* Dedicated remote screen-share audio playback (never plays local presenter's own tab audio) */}
      {remoteScreenAudio.map((entry) => (
        <RemoteScreenAudioItem
          key={`${entry.userId}-${entry.trackId}`}
          entry={entry}
          muted={screenAudioMutedLocally}
          speakerDeviceId={joinConfig.speakerDeviceId}
          onAutoplayBlocked={handleAutoplayBlocked}
        />
      ))}

      {/* Top Translucent Meeting Header */}
      <header className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 border-b border-white/8 bg-[#0b1326]/85 backdrop-blur-xl shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
            {roomDoc?.title || joinConfig.meeting.title}
          </h1>
          <span className="hidden sm:inline text-white/25" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="hidden sm:inline-flex items-center gap-1.5 font-mono text-xs text-[#b4c5ff] hover:text-white cursor-pointer"
          >
            <span>{joinConfig.meeting.meetingCode}</span>
            {copiedCode ? <Check className="h-3.5 w-3.5 text-[#10b981]" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          {currentBreakout !== 'main' && (
            <span className="text-xs font-medium text-[#d2bbff] capitalize">
              · {currentBreakout} breakout
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {(localRecordingState !== 'idle' || activeRecordingEgressId) && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200">
              <span
                className={`h-2 w-2 rounded-full ${
                  localRecordingState === 'paused'
                    ? 'bg-amber-400'
                    : localRecordingState === 'saving'
                      ? 'bg-sky-400 animate-ping'
                      : 'bg-rose-500 animate-pulse'
                }`}
              />
              <span className="tabular-nums">
                {localRecordingState === 'saving'
                  ? 'Saving...'
                  : localRecordingState === 'paused'
                    ? `PAUSED ${formatDuration(recordingElapsed)}`
                    : `REC ${formatDuration(recordingElapsed)}`}
              </span>
              {(localRecordingState === 'recording' || localRecordingState === 'paused') && (
                <>
                  <button
                    type="button"
                    onClick={handlePauseResumeRecording}
                    title={localRecordingState === 'paused' ? 'Resume recording' : 'Pause recording'}
                    className="ml-1 rounded-full bg-white/10 hover:bg-white/20 p-1 text-white cursor-pointer"
                  >
                    {localRecordingState === 'paused' ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Pause className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => stopAndSaveRecording(false)}
                    title="Stop and save recording"
                    className="rounded-full bg-rose-600 hover:bg-rose-700 p-1 text-white cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                  </button>
                </>
              )}
            </div>
          )}
          {showConnectionIndicators && connectionQuality && (
            <span
              title={`Connection quality: ${QUALITY_LABELS[connectionQuality]}`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-300"
            >
              <span className={`h-2 w-2 rounded-full ${QUALITY_DOT_COLORS[connectionQuality]}`} />
              <span>{QUALITY_LABELS[connectionQuality]}</span>
            </span>
          )}
          <span className="hidden lg:inline text-xs text-slate-400">
            {joinConfig.livekit?.configured ? 'LiveKit SFU' : 'WebRTC P2P'}
          </span>
          <MeetingTimer joinedAt={joinedAtRef.current} />
          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'grid' ? 'speaker' : 'grid'))}
            title={layoutMode === 'grid' ? 'Switch to Speaker View' : 'Switch to Grid View'}
            className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleOpenOsPopout()}
            title={osPipActive ? 'Close Pop-Up Window' : 'Open Pop-Up Screen (PiP)'}
            className={`inline-flex items-center gap-1.5 rounded-full px-2 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              osPipActive
                ? 'bg-[#2563eb]/25 border border-[#2563eb]/50 text-[#93c5fd]'
                : 'bg-white/8 hover:bg-white/15 text-slate-200'
            }`}
          >
            <PictureInPicture2 className="h-3.5 w-3.5 text-[#93c5fd] shrink-0" />
            <span className="hidden min-[420px]:inline whitespace-nowrap">{osPipActive ? 'In Pop-Up' : 'Pop-Up'}</span>
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Toggle Fullscreen"
            className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Non-blocking temporary connection interruption banner (does not remove participant) */}
      {(connectionQuality === 'reconnecting' || isOffline) && (
        <div className="bg-amber-950/90 border-b border-amber-500/30 px-4 py-1.5 flex items-center justify-center gap-2 text-xs text-amber-100 shrink-0">
          <WifiOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span>Connection interrupted — reconnecting automatically while keeping your call active...</span>
        </div>
      )}

      {/* Center Stage + Collapsible 360px Sidebar */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Video Stage */}
        <main className="flex-1 min-w-0 p-2 sm:p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] flex flex-col justify-center overflow-hidden relative">
          {activeScreenTile ? (
            <div
              ref={presentationStageRef}
              className={
                presentationFullscreen
                  ? 'fixed inset-0 z-[75] bg-[#060913] p-2 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col gap-2 min-h-0'
                  : 'h-full flex flex-col lg:flex-row gap-2 sm:gap-3 min-h-0'
              }
            >
              <div className="flex-1 min-h-0 flex flex-col gap-1.5 sm:gap-2">
                {/* Presenter / Viewer Screen-Share Control Bar */}
                {screenStream ? (
                  <div className="rounded-xl bg-[#0b1326]/92 backdrop-blur-xl border border-[#2563eb]/40 px-2.5 sm:px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-white shrink-0 shadow-lg">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#10b981] animate-pulse shrink-0" />
                      <span className="font-semibold shrink-0">
                        {screenCapabilities.isMobile ? 'Sharing screen' : 'You are presenting'}
                      </span>
                      <span className="text-white/25 hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      {screenAudioAvailable ? (
                        <button
                          type="button"
                          onClick={() => void handleTogglePresenterScreenAudio()}
                          title={
                            screenAudioMutedByPresenter
                              ? 'Unmute shared screen audio'
                              : 'Mute shared screen audio'
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium transition-colors cursor-pointer ${
                            screenAudioMutedByPresenter
                              ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-400/30'
                              : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-400/25'
                          }`}
                        >
                          {screenAudioMutedByPresenter ? (
                            <>
                              <VolumeX className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden xs:inline">Audio muted</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden xs:inline">Audio on</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="inline-flex items-center gap-1 text-amber-300/95 truncate">
                            <VolumeX className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate hidden sm:inline">Video only (no screen audio)</span>
                            <span className="truncate sm:hidden">No audio</span>
                          </span>
                          {screenCapabilities.supportsAudioCapture && !slideState && (
                            <button
                              type="button"
                              onClick={() => {
                                setIncludeScreenAudio(true);
                                void startScreenShareWithOptions(true);
                              }}
                              className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-[#2563eb]/25 hover:bg-[#2563eb]/40 border border-[#60a5fa]/35 px-2 py-0.5 text-[11px] font-semibold text-blue-100 shrink-0 cursor-pointer"
                            >
                              <Volume2 className="h-3 w-3" />
                              <span>Share audio</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                      {slideState && slideState.total > 0 && (
                        <div className="inline-flex items-center gap-1 rounded-lg bg-white/10 border border-white/15 px-1.5 py-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              if (imageDeckRef.current) {
                                setSlideState(imageDeckRef.current.prevSlide());
                              }
                            }}
                            disabled={slideState.total <= 1}
                            aria-label="Previous slide"
                            className="p-1 rounded hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <span className="px-1 font-mono tabular-nums text-white">
                            {slideState.index + 1} / {slideState.total}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (imageDeckRef.current) {
                                setSlideState(imageDeckRef.current.nextSlide());
                              }
                            }}
                            disabled={slideState.total <= 1}
                            aria-label="Next slide"
                            className="p-1 rounded hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      {/* Slides vs Video Presenter Mode Toggle */}
                      <div
                        role="group"
                        aria-label="Presentation optimization mode"
                        className="inline-flex items-center rounded-lg bg-white/8 border border-white/10 p-0.5 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => handlePresenterModeChange('slides')}
                          className={`px-2 sm:px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            presenterMode === 'slides'
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Detail
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePresenterModeChange('video')}
                          className={`px-2 sm:px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            presenterMode === 'video'
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Motion
                        </button>
                      </div>

                      {connectionQuality && (
                        <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-300">
                          <Wifi className="h-3.5 w-3.5 text-slate-400" />
                          <span>{QUALITY_LABELS[connectionQuality]}</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleTogglePresentationFullscreen()}
                        aria-label={presentationFullscreen ? 'Exit full screen' : 'Full screen'}
                        title={presentationFullscreen ? 'Exit full screen' : 'Full screen'}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/18 text-white transition-colors cursor-pointer"
                      >
                        {presentationFullscreen ? (
                          <Minimize2 className="h-3.5 w-3.5" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void stopScreenShare()}
                        className="min-h-[34px] rounded-lg bg-[#ef4444] hover:bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer shadow-sm"
                      >
                        Stop Presenting
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0b1326]/90 backdrop-blur-xl border border-white/12 px-2.5 sm:px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200 shrink-0 shadow-lg">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <MonitorUp className="h-3.5 w-3.5 text-[#b4c5ff] shrink-0" />
                      <span className="font-semibold text-white truncate">
                        {activeScreenTile.displayName} is presenting
                      </span>
                      {activeScreenTile.isFounder && <FounderBadge variant="meeting" size="xs" />}
                      <span className="text-white/25 hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      {activeRemoteScreenHasAudio ? (
                        <span className="hidden sm:inline-flex items-center gap-1 text-emerald-300">
                          <Volume2 className="h-3.5 w-3.5 shrink-0" />
                          <span>{screenAudioMutedLocally ? 'Shared audio muted' : 'Shared audio active'}</span>
                        </span>
                      ) : (
                        <span className="hidden sm:inline-flex items-center gap-1 text-slate-400">
                          <VolumeX className="h-3.5 w-3.5 shrink-0" />
                          <span>Video only</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                      {autoplayBlocked && (
                        <button
                          type="button"
                          onClick={handleUnlockPresentationAudio}
                          className="min-h-[32px] rounded-lg bg-[#2563eb] hover:bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Enable audio
                        </button>
                      )}
                      {activeRemoteScreenHasAudio && (
                        <button
                          type="button"
                          onClick={() => setScreenAudioMutedLocally((m) => !m)}
                          className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                        >
                          {screenAudioMutedLocally ? (
                            <>
                              <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                              <span className="hidden sm:inline">Unmute</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="hidden sm:inline">Mute</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTogglePresentationFullscreen()}
                        className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/18 px-2.5 py-1 text-[11px] font-medium text-white transition-colors cursor-pointer"
                      >
                        {presentationFullscreen ? (
                          <>
                            <Minimize2 className="h-3.5 w-3.5" />
                            <span>Exit Full Screen</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Full Screen</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex-1 min-h-0 relative">
                  <StreamVideoTile
                    tileId={activeScreenTile.id}
                    stream={activeScreenTile.stream}
                    muted
                    displayName={activeScreenTile.displayName}
                    isFounder={activeScreenTile.isFounder}
                    isMuted={false}
                    cameraEnabled
                    isActiveSpeaker={false}
                    isPinned={false}
                    isScreenShare
                    isFullscreen={presentationFullscreen}
                    onToggleFullscreen={() => void handleTogglePresentationFullscreen()}
                  />
                </div>
              </div>
              {!presentationFullscreen && (
                <div className="flex lg:flex-col gap-2 lg:gap-2.5 lg:w-60 overflow-x-auto lg:overflow-y-auto shrink-0 pb-0.5 lg:pb-0">
                  {visibleParticipants.map((tile) => (
                    <div key={tile.id} className="w-32 sm:w-44 lg:w-full aspect-video shrink-0">
                      <StreamVideoTile
                        tileId={tile.id}
                        userId={tile.userId}
                        stream={tile.stream}
                        muted={tile.id === userId}
                        speakerDeviceId={joinConfig.speakerDeviceId}
                        mirror={tile.mirror}
                        displayName={tile.displayName}
                        avatarUrl={tile.avatarUrl}
                        defaultAvatar={tile.defaultAvatar}
                        role={tile.role}
                        isFounder={tile.isFounder}
                        isMuted={tile.isMuted}
                        cameraEnabled={tile.cameraEnabled}
                        isPresenting={tile.isPresenting}
                        isReconnecting={tile.isReconnecting}
                        isCompact
                        handRaised={tile.handRaised}
                        isActiveSpeaker={tile.isActiveSpeaker}
                        isPinned={pinnedId === tile.id}
                        reaction={tile.reaction}
                        onTogglePin={handleTogglePin}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : spotlightTile ? (
            <div className="h-full flex flex-col lg:flex-row gap-3 min-h-0">
              <div className="flex-1 min-h-0">
                <StreamVideoTile
                  tileId={spotlightTile.id}
                  userId={spotlightTile.userId}
                  stream={spotlightTile.stream}
                  muted={spotlightTile.id === userId}
                  speakerDeviceId={joinConfig.speakerDeviceId}
                  mirror={spotlightTile.mirror}
                  displayName={spotlightTile.displayName}
                  avatarUrl={spotlightTile.avatarUrl}
                  defaultAvatar={spotlightTile.defaultAvatar}
                  role={spotlightTile.role}
                  isFounder={spotlightTile.isFounder}
                  isMuted={spotlightTile.isMuted}
                  cameraEnabled={spotlightTile.cameraEnabled}
                  isPresenting={spotlightTile.isPresenting}
                  isReconnecting={spotlightTile.isReconnecting}
                  handRaised={spotlightTile.handRaised}
                  isActiveSpeaker={spotlightTile.isActiveSpeaker}
                  isPinned={pinnedId === spotlightTile.id}
                  reaction={spotlightTile.reaction}
                  onTogglePin={handleTogglePin}
                />
              </div>
              {visibleParticipants.length > 1 && (
                <div className="flex lg:flex-col gap-2.5 lg:w-60 overflow-auto shrink-0">
                  {visibleParticipants
                    .filter((t) => t.id !== spotlightTile.id)
                    .map((tile) => (
                      <div key={tile.id} className="w-44 lg:w-full aspect-video shrink-0">
                        <StreamVideoTile
                          tileId={tile.id}
                          userId={tile.userId}
                          stream={tile.stream}
                          muted={tile.id === userId}
                          speakerDeviceId={joinConfig.speakerDeviceId}
                          mirror={tile.mirror}
                          displayName={tile.displayName}
                          avatarUrl={tile.avatarUrl}
                          defaultAvatar={tile.defaultAvatar}
                          role={tile.role}
                          isFounder={tile.isFounder}
                          isMuted={tile.isMuted}
                          cameraEnabled={tile.cameraEnabled}
                          isPresenting={tile.isPresenting}
                          isReconnecting={tile.isReconnecting}
                          isCompact
                          handRaised={tile.handRaised}
                          isActiveSpeaker={tile.isActiveSpeaker}
                          isPinned={pinnedId === tile.id}
                          reaction={tile.reaction}
                          onTogglePin={handleTogglePin}
                        />
                      </div>
                    ))}
                </div>
              )}
            </div>
          ) : (
            <div className={`grid ${gridColsClass} gap-3.5 w-full h-full max-h-[82vh] auto-rows-fr`}>
              {visibleParticipants.map((tile) => (
                <StreamVideoTile
                  key={tile.id}
                  tileId={tile.id}
                  userId={tile.userId}
                  stream={tile.stream}
                  muted={tile.id === userId}
                  speakerDeviceId={joinConfig.speakerDeviceId}
                  mirror={tile.mirror}
                  displayName={tile.displayName}
                  avatarUrl={tile.avatarUrl}
                  defaultAvatar={tile.defaultAvatar}
                  role={tile.role}
                  isFounder={tile.isFounder}
                  isMuted={tile.isMuted}
                  cameraEnabled={tile.cameraEnabled}
                  isPresenting={tile.isPresenting}
                  isReconnecting={tile.isReconnecting}
                  isCompact={visibleParticipants.length >= 6}
                  handRaised={tile.handRaised}
                  isActiveSpeaker={tile.isActiveSpeaker}
                  isPinned={pinnedId === tile.id}
                  reaction={tile.reaction}
                  onTogglePin={handleTogglePin}
                />
              ))}
            </div>
          )}

          {/* Live Captions Banner */}
          {captionsEnabled && (
            <div className="absolute bottom-24 left-1/2 -translate-x-1/2 max-w-2xl w-[90%] rounded-xl bg-black/75 backdrop-blur-md border border-white/10 px-4 py-2.5 text-center text-sm text-white">
              {captionLine || 'Listening for speech...'}
            </div>
          )}

          {/* Waiting Room Host / Co-Host Floating Admission Card (instant Admit / Deny) */}
          {isHostOrCoHost && allWaitingRequests.length > 0 && (
            <div className="absolute top-4 right-4 z-30 w-[min(92vw,340px)] rounded-2xl bg-[#0f172a]/95 backdrop-blur-xl border border-[#2563eb]/45 shadow-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                  Waiting to join ({allWaitingRequests.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarTab('participants')}
                  className="text-[11px] font-medium text-[#93c5fd] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {allWaitingRequests.slice(0, 3).map((req) => (
                  <div
                    key={req.userId}
                    className="rounded-xl bg-white/6 border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ParticipantAvatar
                        name={req.displayName}
                        userId={req.userId}
                        avatarUrl={req.avatarUrl}
                        size="xs"
                      />
                      <span className="text-xs font-medium text-white truncate">
                        {req.displayName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={resolvingWaitingId === req.userId}
                        onClick={() =>
                          handleResolveWaitingRoom(req.userId, 'admitted', req.displayName)
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[#10b981] hover:bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                      >
                        <UserCheck className="h-3 w-3" />
                        Admit
                      </button>
                      <button
                        type="button"
                        disabled={resolvingWaitingId === req.userId}
                        onClick={() =>
                          handleResolveWaitingRoom(req.userId, 'denied', req.displayName)
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 hover:bg-rose-500/30 px-2 py-1 text-[11px] font-semibold text-rose-300 disabled:opacity-50 cursor-pointer"
                      >
                        <UserX className="h-3 w-3" />
                        Deny
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>

        {/* Docked 360px Right Sidebar (Full Drawer on Mobile) */}
        {sidebarTab && (
          <aside className="fixed inset-0 z-40 h-dvh md:h-auto md:static md:w-[360px] md:shrink-0 bg-white dark:bg-[#131b2e] text-slate-900 dark:text-[#dae2fd] border-l border-slate-200 dark:border-white/10 flex flex-col pb-[env(safe-area-inset-bottom)] md:pb-0">
            <div className="h-14 px-4 border-b border-slate-200 dark:border-white/8 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1">
                {(
                  [
                    ['participants', 'People'],
                    ['chat', 'Chat'],
                    ['activities', 'Activities'],
                    ['info', 'Info'],
                  ] as Array<[Exclude<SidebarTab, null>, string]>
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => {
                      setSidebarTab(tabId);
                      if (tabId === 'chat') setUnreadChat(0);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      sidebarTab === tabId
                        ? 'bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff]'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSidebarTab(null)}
                aria-label="Close sidebar"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* SCREEN 9: MEETING CHAT */}
            {sidebarTab === 'chat' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                      Messages sent here are visible to everyone in the call and archived to
                      Meeting History.
                    </div>
                  ) : (
                    messages.map((msg) => {
                      if (msg.messageType === 'system') {
                        return (
                          <div key={msg.id} className="flex items-center justify-center py-1">
                            <span className="text-[11px] text-slate-600 dark:text-slate-400 text-center">
                              {msg.body} ·{' '}
                              <span className="tabular-nums">
                                {msg.createdAt.toLocaleTimeString(undefined, {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </span>
                          </div>
                        );
                      }
                      const isMe = msg.senderId === userId;
                      const senderLive = liveProfiles[msg.senderId];
                      const senderMember = allMembers.find((m) => m.userId === msg.senderId);
                      const resolvedSenderName = isMe
                        ? 'You'
                        : senderLive?.displayName || senderMember?.displayName || msg.senderName;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                            {!isMe && (
                              <ParticipantAvatar
                                name={resolvedSenderName}
                                userId={msg.senderId}
                                avatarUrl={senderLive?.avatarUrl || senderMember?.avatarUrl}
                                defaultAvatar={senderLive?.defaultAvatar || senderMember?.defaultAvatar}
                                size="xs"
                              />
                            )}
                            <span className="font-medium">{resolvedSenderName}</span>
                            <span className="tabular-nums">
                              {msg.createdAt.toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div
                            className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                              isMe
                                ? 'bg-gradient-to-r from-[#2563eb] to-[#7c3aed] text-white'
                                : 'bg-slate-100 dark:bg-[#1e293b] text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {msg.body}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {showEmojiRow && (
                  <div className="px-4 py-2 border-t border-slate-200 dark:border-white/8 flex items-center justify-between">
                    {CHAT_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setChatInput((v) => `${v}${em}`)}
                        className="text-base hover:scale-125 transition-transform cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleSendChat}
                  className="p-3 border-t border-slate-200 dark:border-white/8 flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setShowEmojiRow((v) => !v)}
                    aria-label="Insert emoji"
                    className="p-2 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    disabled={!roomPerms.allowChat && !isHostOrCoHost}
                    placeholder={
                      !roomPerms.allowChat && !isHostOrCoHost
                        ? 'Chat disabled by host'
                        : 'Send a message...'
                    }
                    className="flex-1 rounded-full border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2563eb] text-white hover:bg-blue-600 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            )}

            {/* SCREEN 10: PARTICIPANTS & WAITING ROOM */}
            {sidebarTab === 'participants' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* Waiting Room Queue */}
                {isHostOrCoHost && allWaitingRequests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff]">
                      Waiting Room ({allWaitingRequests.length})
                    </p>
                    <div className="space-y-2">
                      {allWaitingRequests.map((req) => (
                        <div
                          key={req.userId}
                          className="rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/10 p-3 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ParticipantAvatar
                              name={req.displayName}
                              userId={req.userId}
                              avatarUrl={req.avatarUrl}
                              size="xs"
                            />
                            <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {req.displayName}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={resolvingWaitingId === req.userId}
                              onClick={() =>
                                handleResolveWaitingRoom(req.userId, 'admitted', req.displayName)
                              }
                              className="rounded-full bg-[#10b981] hover:bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                            >
                              Admit
                            </button>
                            <button
                              type="button"
                              disabled={resolvingWaitingId === req.userId}
                              onClick={() =>
                                handleResolveWaitingRoom(req.userId, 'denied', req.displayName)
                              }
                              className="rounded-full bg-rose-500/20 hover:bg-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-500 dark:text-rose-300 disabled:opacity-50 cursor-pointer"
                            >
                              Deny
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active Roster */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    In Call ({allMembers.length})
                  </p>
                  <div className="space-y-2">
                    {allMembers.map((p) => {
                      const canManageParticipant =
                        isHostOrCoHost && p.userId !== userId && p.role !== 'host';
                      const micLocked = p.micAllowed === false;
                      const camLocked = p.cameraAllowed === false;
                      const participantCanPresent =
                        p.role === 'host' || p.role === 'co_host'
                          ? true
                          : p.screenShareAllowed === true
                            ? true
                            : p.screenShareAllowed === false
                              ? false
                              : roomPerms.allowScreenShare;
                      const screenLocked = !participantCanPresent;
                      const micBusy = mediaControlBusyKey === `${p.userId}:mic`;
                      const camBusy = mediaControlBusyKey === `${p.userId}:cam`;
                      const screenBusy = mediaControlBusyKey === `${p.userId}:screen`;
                      const qualityPreset = p.qualityMode
                        ? getQualityModeOption(p.qualityMode)
                        : null;

                      return (
                        <div
                          key={p.userId}
                          className="rounded-xl border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0b1326]/50 p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={p.displayName || 'Participant'}
                                userId={p.userId}
                                avatarUrl={p.avatarUrl}
                                defaultAvatar={p.defaultAvatar}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                  <span className="truncate">
                                    {p.displayName} {p.userId === userId ? '(You)' : ''}
                                  </span>
                                  {p.isFounder && <FounderBadge variant="profile" size="xs" label="FOUNDER" />}
                                  {p.handRaised && (
                                    <Hand className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />
                                  )}
                                  {p.isScreenSharing && (
                                    <MonitorUp className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap mt-0.5">
                                  <span className="capitalize">
                                    {p.role === 'co_host' ? 'Co-Host' : p.role}
                                  </span>
                                  {isHostOrCoHost && qualityPreset && (
                                    <span
                                      title={`Processing Quality: ${qualityPreset.label} (${qualityPreset.maxWidth}×${qualityPreset.maxHeight} · ${qualityPreset.targetFps}fps)`}
                                      className="inline-flex items-center rounded-md bg-[#2563eb]/15 border border-[#2563eb]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#2563eb] dark:text-[#93c5fd]"
                                    >
                                      Quality: {qualityPreset.badge}
                                    </span>
                                  )}
                                  {micLocked && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-500">
                                      · Mic locked
                                    </span>
                                  )}
                                  {camLocked && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-500">
                                      · Cam locked
                                    </span>
                                  )}
                                  {p.role === 'participant' && screenLocked && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-500">
                                      · Screen denied
                                    </span>
                                  )}
                                  {p.role === 'participant' &&
                                    !roomPerms.allowScreenShare &&
                                    p.screenShareAllowed === true && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-500">
                                        · Present allowed
                                      </span>
                                    )}
                                </p>
                              </div>
                            </div>

                            {/* Live passive media status indicators */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                title={
                                  micLocked
                                    ? 'Microphone muted & locked by host'
                                    : p.isMuted
                                      ? 'Microphone muted'
                                      : 'Microphone active'
                                }
                                className="inline-flex items-center"
                              >
                                {p.isMuted ? (
                                  <MicOff className="h-3.5 w-3.5 text-rose-500" />
                                ) : (
                                  <Mic className="h-3.5 w-3.5 text-emerald-500" />
                                )}
                              </span>
                              <span
                                title={
                                  camLocked
                                    ? 'Camera off & locked by host'
                                    : p.cameraEnabled
                                      ? 'Camera active'
                                      : 'Camera off'
                                }
                                className="inline-flex items-center"
                              >
                                {p.cameraEnabled ? (
                                  <Camera className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <CameraOff className="h-3.5 w-3.5 text-slate-500" />
                                )}
                              </span>
                            </div>
                          </div>

                          {/* Host / Co-Host interactive media & screen-present permission controls */}
                          {canManageParticipant && (
                            <div className="pt-2 border-t border-slate-200/80 dark:border-white/8 flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  disabled={micBusy}
                                  title={
                                    micLocked
                                      ? 'Allow participant to turn on their microphone'
                                      : 'Mute participant and disable microphone access'
                                  }
                                  onClick={() =>
                                    handleHostMediaControl(
                                      p,
                                      micLocked
                                        ? { micAllowed: true }
                                        : { micAllowed: false, muteNow: true }
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                    micLocked
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/25'
                                      : 'bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 border border-rose-500/20'
                                  }`}
                                >
                                  {micLocked ? (
                                    <>
                                      <Mic className="h-3 w-3" />
                                      Allow Mic
                                    </>
                                  ) : (
                                    <>
                                      <MicOff className="h-3 w-3" />
                                      Mute &amp; Lock
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={camBusy}
                                  title={
                                    camLocked
                                      ? 'Allow participant to turn on their camera'
                                      : 'Turn off participant camera and disable camera access'
                                  }
                                  onClick={() =>
                                    handleHostMediaControl(
                                      p,
                                      camLocked
                                        ? { cameraAllowed: true }
                                        : { cameraAllowed: false, turnOffCameraNow: true }
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                    camLocked
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/25'
                                      : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-rose-500/15 hover:text-rose-400 border border-slate-300/60 dark:border-white/10'
                                  }`}
                                >
                                  {camLocked ? (
                                    <>
                                      <Camera className="h-3 w-3" />
                                      Allow Cam
                                    </>
                                  ) : (
                                    <>
                                      <CameraOff className="h-3 w-3" />
                                      Lock Cam
                                    </>
                                  )}
                                </button>

                                {p.role === 'participant' && (
                                  <button
                                    type="button"
                                    disabled={screenBusy}
                                    title={
                                      screenLocked
                                        ? 'Give participant access to present their screen'
                                        : 'Deny participant access to present their screen'
                                    }
                                    onClick={() =>
                                      handleHostMediaControl(
                                        p,
                                        screenLocked
                                          ? { screenShareAllowed: true }
                                          : { screenShareAllowed: false, stopScreenShareNow: true }
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                      screenLocked
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/25'
                                        : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-rose-500/20 hover:text-rose-500 border border-amber-500/25'
                                    }`}
                                  >
                                    {screenLocked ? (
                                      <>
                                        <MonitorUp className="h-3 w-3" />
                                        Allow Present
                                      </>
                                    ) : (
                                      <>
                                        <MonitorOff className="h-3 w-3" />
                                        Deny Present
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                {isHost && (
                                  <>
                                    <button
                                      type="button"
                                      title={
                                        p.role === 'co_host' ? 'Remove Co-Host' : 'Make Co-Host'
                                      }
                                      onClick={() => handleToggleCoHost(p)}
                                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-amber-500 cursor-pointer"
                                    >
                                      <Crown className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Transfer Host role"
                                      onClick={() => setConfirmTransferTarget(p)}
                                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-[#2563eb] dark:text-[#b4c5ff] cursor-pointer"
                                    >
                                      <ArrowRightLeft className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  title="Remove participant"
                                  onClick={() => setConfirmRemoveTarget(p)}
                                  className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                                >
                                  <UserMinus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ACTIVITIES TAB (AI Voice, Whiteboard, Polls, Q&A, Breakouts) */}
            {sidebarTab === 'activities' && (
              <div className="flex-1 min-h-0">
                <MeetingActivitiesPanel
                  meetingId={joinConfig.meeting.id}
                  meetingTitle={joinConfig.meeting.title}
                  roomId={roomId}
                  userId={userId}
                  displayName={joinConfig.displayName}
                  isHost={isHost}
                  isHostOrCoHost={isHostOrCoHost}
                  currentBreakout={currentBreakout}
                  transcriptText={transcriptLines.join('\n')}
                  chatMessages={messages}
                  participants={allMembers}
                  onBreakoutChange={setCurrentBreakout}
                />
              </div>
            )}

            {/* MEETING INFO & HOST CONTROLS TAB */}
            {sidebarTab === 'info' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Joining Details
                  </p>
                  <div className="rounded-xl border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0b1326]/60 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-white/8">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Meeting ID
                        </p>
                        <p className="font-mono text-sm font-semibold tracking-wider text-slate-900 dark:text-white select-all">
                          {joinConfig.meeting.meetingCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyMeetingId}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:bg-blue-50 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        {copiedMeetingId ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedMeetingId ? 'Copied' : 'Copy ID'}
                      </button>
                    </div>
                    <p className="font-mono text-xs text-slate-700 dark:text-slate-200 break-all">
                      {window.location.origin}/?join={joinConfig.meeting.meetingCode}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline cursor-pointer"
                    >
                      {copiedCode ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedCode ? 'Joining link copied' : 'Copy joining link'}
                    </button>
                  </div>
                </div>

                <form onSubmit={handleInviteEmail} className="space-y-2.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                    <Mail className="h-3.5 w-3.5" />
                    Invite by email
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="flex-1 rounded-full border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-1.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sendingInvite}
                      className="rounded-full bg-[#2563eb] hover:bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
                    >
                      {sendingInvite ? 'Sending...' : 'Send'}
                    </button>
                  </div>

                  {lastInviteDelivery && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] space-y-1.5 ${
                        lastInviteDelivery.accepted ?? lastInviteDelivery.sent
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate">
                          <span className="font-semibold">{lastInviteDelivery.email}</span>
                          {' · '}
                          {lastInviteDelivery.duplicate
                            ? 'Duplicate prevented'
                            : lastInviteDelivery.accepted ?? lastInviteDelivery.sent
                              ? 'Accepted by Resend'
                              : lastInviteDelivery.inAppDelivered
                                ? 'Sent in MeetUp'
                                : 'Email not sent'}
                        </p>
                        {!(lastInviteDelivery.accepted ?? lastInviteDelivery.sent) && (
                          <a
                            href={lastInviteDelivery.mailtoUrl}
                            className="inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-600 shrink-0"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Email App
                          </a>
                        )}
                      </div>
                      {!(lastInviteDelivery.accepted ?? lastInviteDelivery.sent) &&
                        lastInviteDelivery.note && (
                          <p className="text-[10px] leading-snug opacity-90">
                            {lastInviteDelivery.note}
                          </p>
                        )}
                    </div>
                  )}
                </form>

                {isHostOrCoHost && (
                  <div className="space-y-3 border-t border-slate-200 dark:border-white/8 pt-4">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-[#2563eb]" />
                      Host Security & Permissions
                    </p>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b1326]/45 px-3.5 py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {roomPerms.isLocked ? (
                          <Lock className="h-4 w-4 text-amber-500 shrink-0" />
                        ) : (
                          <Unlock className="h-4 w-4 text-emerald-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                            Lock meeting entry
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {roomPerms.isLocked ? 'Locked · approval required' : 'Open to invited guests'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={roomPerms.isLocked}
                        aria-label="Lock meeting entry"
                        onClick={handleToggleLock}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          roomPerms.isLocked
                            ? 'bg-amber-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            roomPerms.isLocked ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b1326]/45 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          Waiting room
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {roomPerms.isPrivate
                            ? 'Guests wait for host approval'
                            : 'Guests enter directly'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={roomPerms.isPrivate}
                        aria-label="Waiting room"
                        onClick={handleToggleWaitingRoom}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          roomPerms.isPrivate
                            ? 'bg-[#2563eb]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            roomPerms.isPrivate ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b1326]/45 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          Allow participant chat
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {roomPerms.allowChat ? 'Everyone can send messages' : 'Host & co-hosts only'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={roomPerms.allowChat}
                        aria-label="Allow participant chat"
                        onClick={() => handleToggleRoomPerm('allowChat')}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          roomPerms.allowChat
                            ? 'bg-[#2563eb]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            roomPerms.allowChat ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b1326]/45 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          Allow participant screen share
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {roomPerms.allowScreenShare
                            ? 'Participants can present'
                            : 'Host & co-hosts only'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={roomPerms.allowScreenShare}
                        aria-label="Allow participant screen share"
                        onClick={() => handleToggleRoomPerm('allowScreenShare')}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          roomPerms.allowScreenShare
                            ? 'bg-[#2563eb]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            roomPerms.allowScreenShare ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {isHost && (
                      <button
                        type="button"
                        onClick={() => setConfirmEndOpen(true)}
                        className="w-full rounded-full bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                      >
                        End Meeting for Everyone
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Floating Center-Anchored Frosted Glass Control Bar Dock (respects mobile bottom safe area) */}
      <div className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 max-w-[96vw] flex flex-col items-center">
        {/* Non-blocking AI model warm-up notice when effects panel is collapsed */}
        {cameraEnabled && effectsStatus.state === 'loading' && !effectsOpen && (
          <div className="mb-2.5 inline-flex items-center gap-2 rounded-full bg-[#0f172a]/90 backdrop-blur-xl border border-[#2563eb]/40 px-3.5 py-1.5 text-xs font-medium text-blue-100 shadow-lg">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60a5fa]" />
            <span>{effectsStatus.message || 'Preparing AI Background Effects...'}</span>
          </div>
        )}

        {/* Responsive In-Call Visual Effects Panel (Popover on Desktop, Compact Sheet Above Controls on Mobile) */}
        {effectsOpen && (
          <div className="mb-2.5 w-[min(94vw,430px)]">
            <VisualEffectsPanel
              config={visualEffects}
              status={effectsStatus}
              cameraEnabled={cameraEnabled}
              variant="meeting"
              onChange={setVisualEffects}
              onRetry={handleRetryVisualEffects}
              onClose={() => setEffectsOpen(false)}
            />
          </div>
        )}

        {/* Present Screen Options Sheet / Popover (Device- & Capability-Aware) */}
        {presentMenuOpen && !screenStream && canLocalUserPresent && (
          <div className="mb-2.5 mx-auto w-[min(94vw,356px)] max-h-[68dvh] overflow-y-auto rounded-2xl glass-dock border border-white/15 p-4 space-y-3.5 text-xs text-white shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {screenCapabilities.isMobile ? (
                  <Smartphone className="h-4 w-4 text-[#93c5fd] shrink-0" />
                ) : (
                  <MonitorUp className="h-4 w-4 text-[#93c5fd] shrink-0" />
                )}
                <div className="min-w-0">
                  <span className="font-semibold text-sm block truncate">
                    {screenCapabilities.isMobile ? 'Present Phone Screen' : 'Present Screen'}
                  </span>
                  <span className="text-[10px] text-slate-300 block truncate">
                    {screenCapabilities.platformLabel}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPresentMenuOpen(false);
                  setScreenShareError(null);
                }}
                aria-label="Close present options"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {screenCapabilities.canCaptureScreen ? (
              <>
                {screenCapabilities.supportsAudioCapture ? (
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/6 px-3 py-2.5 cursor-pointer hover:bg-white/10 transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {includeScreenAudio ? (
                        <Volume2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">Include shared audio</p>
                        <p className="text-[10px] text-slate-300 mt-0.5 leading-snug">
                          {screenCapabilities.isMobile
                            ? 'Shared when supported by your Android OS version (microphone stays active).'
                            : 'Share browser tab or system sound alongside your microphone.'}
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={includeScreenAudio}
                      onChange={(e) => setIncludeScreenAudio(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-500 text-[#2563eb] focus:ring-[#2563eb] shrink-0"
                    />
                  </label>
                ) : (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-100 leading-relaxed">
                    <p className="font-semibold text-amber-200">Video-only screen sharing</p>
                    <p className="mt-0.5 text-amber-100/85">{screenCapabilities.audioGuidance}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Content optimization
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePresenterModeChange('slides')}
                      className={`min-h-[46px] rounded-xl px-2.5 py-2 text-left border transition-colors cursor-pointer ${
                        presenterMode === 'slides'
                          ? 'border-[#2563eb] bg-[#2563eb]/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <p className="text-xs font-semibold">Text &amp; Slides</p>
                      <p className="text-[10px] text-slate-300 mt-0.5">Sharp detail</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePresenterModeChange('video')}
                      className={`min-h-[46px] rounded-xl px-2.5 py-2 text-left border transition-colors cursor-pointer ${
                        presenterMode === 'video'
                          ? 'border-[#2563eb] bg-[#2563eb]/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <p className="text-xs font-semibold">Video &amp; Motion</p>
                      <p className="text-[10px] text-slate-300 mt-0.5">
                        {screenCapabilities.isMobile ? 'Smooth 20fps' : 'Smooth 30fps'}
                      </p>
                    </button>
                  </div>
                </div>

                {screenShareError && (
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-100 leading-relaxed">
                    {screenShareError}
                  </div>
                )}

                <div className="space-y-2 pt-0.5">
                  <button
                    type="button"
                    disabled={screenShareStarting}
                    onClick={() => void startScreenShareWithOptions(includeScreenAudio)}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] hover:bg-blue-600 disabled:opacity-60 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer shadow-md"
                  >
                    {screenShareStarting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Waiting for permission...</span>
                      </>
                    ) : (
                      <>
                        <MonitorUp className="h-4 w-4" />
                        <span>
                          {screenCapabilities.isMobile
                            ? 'Share Phone Screen'
                            : includeScreenAudio && screenCapabilities.supportsAudioCapture
                              ? 'Start Presenting with Audio'
                              : 'Start Presenting Screen'}
                        </span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPresentMenuOpen(false);
                      setMobileShareModalOpen(true);
                    }}
                    className="w-full min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl bg-white/8 hover:bg-white/14 px-3 py-2 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-[#93c5fd]" />
                    <span>Present Image Slides (Slide Deck)</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/12 px-3 py-2.5 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-200">
                    Browser screen sharing is not supported here
                  </p>
                  <p className="text-[11px] text-amber-100/90 leading-relaxed">
                    {screenCapabilities.unsupportedReason}
                  </p>
                </div>

                {screenCapabilities.guidance.length > 0 && (
                  <ul className="space-y-1.5 text-[11px] text-slate-200 leading-relaxed list-disc pl-4">
                    {screenCapabilities.guidance.map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                )}

                <div className="pt-1 border-t border-white/10 space-y-2">
                  <p className="text-[10px] text-slate-400">
                    Alternative presentation tool (does not capture your phone screen):
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPresentMenuOpen(false);
                      setMobileShareModalOpen(true);
                    }}
                    className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/16 border border-white/12 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <ImageIcon className="h-4 w-4 text-[#93c5fd]" />
                    <span>Present Image Slides</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Reactions Popover */}
        {reactionsOpen && (
          <div className="mb-2.5 mx-auto w-fit flex items-center gap-2 rounded-full glass-dock border border-white/15 px-4 py-2">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => sendReaction(emoji)}
                className="text-xl hover:scale-125 transition-transform cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* More Options Popover */}
        {moreOpen && (
          <div className="mb-2.5 mx-auto w-[min(92vw,312px)] max-h-[66dvh] overflow-y-auto rounded-2xl glass-dock border border-white/15 p-3.5 sm:p-4 space-y-2.5 text-xs text-white">
            <div className="flex items-center justify-between pb-1 border-b border-white/10">
              <span className="font-semibold text-sm">More Options</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close more options"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mobile & tablet quick access for secondary meeting actions */}
            <div className="grid grid-cols-2 gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setCaptionsEnabled((v) => !v);
                  setMoreOpen(false);
                }}
                className={`min-h-[42px] flex items-center gap-2 rounded-xl px-3 py-2 font-medium transition-colors cursor-pointer md:hidden ${
                  captionsEnabled
                    ? 'bg-[#2563eb] text-white'
                    : 'bg-white/8 hover:bg-white/15 text-white'
                }`}
              >
                <Subtitles className="h-4 w-4 shrink-0" />
                <span className="truncate">{captionsEnabled ? 'Captions On' : 'Captions'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleHandRaise();
                  setMoreOpen(false);
                }}
                className={`min-h-[42px] flex items-center gap-2 rounded-xl px-3 py-2 font-medium transition-colors cursor-pointer md:hidden ${
                  handRaised
                    ? 'bg-[#2563eb] text-white'
                    : 'bg-white/8 hover:bg-white/15 text-white'
                }`}
              >
                <Hand className="h-4 w-4 shrink-0" />
                <span className="truncate">{handRaised ? 'Lower Hand' : 'Raise Hand'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setReactionsOpen(true);
                }}
                className="min-h-[42px] flex items-center gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
              >
                <Smile className="h-4 w-4 text-[#93c5fd] shrink-0" />
                <span className="truncate">Reactions</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setSidebarTab((t) => (t === 'activities' ? null : 'activities'));
                }}
                className={`min-h-[42px] flex items-center gap-2 rounded-xl px-3 py-2 font-medium transition-colors cursor-pointer md:hidden ${
                  sidebarTab === 'activities'
                    ? 'bg-[#7c3aed] text-white'
                    : 'bg-white/8 hover:bg-white/15 text-white'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <span className="truncate">AI &amp; Tools</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setSidebarTab((t) => (t === 'info' ? null : 'info'));
                }}
                className={`min-h-[42px] flex items-center gap-2 rounded-xl px-3 py-2 font-medium transition-colors cursor-pointer ${
                  sidebarTab === 'info'
                    ? 'bg-[#2563eb] text-white'
                    : 'bg-white/8 hover:bg-white/15 text-white'
                }`}
              >
                <Info className="h-4 w-4 text-[#93c5fd] shrink-0" />
                <span className="truncate">Meeting Info</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                setEffectsOpen(true);
              }}
              className="w-full min-h-[42px] flex items-center justify-between gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Wand2 className="h-4 w-4 text-[#93c5fd] shrink-0" />
                <span className="truncate">Visual Effects</span>
              </span>
              <span className="text-[11px] text-slate-300 truncate max-w-[110px]">
                {getActiveEffectLabel(visualEffects)}
              </span>
            </button>

            <button
              type="button"
              disabled={localRecordingState === 'saving'}
              onClick={handleToggleRecording}
              className="w-full min-h-[42px] flex items-center justify-between gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium disabled:opacity-50 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Disc
                  className={`h-4 w-4 ${
                    localRecordingState !== 'idle' || activeRecordingEgressId
                      ? 'text-rose-500 animate-pulse'
                      : 'text-slate-300'
                  }`}
                />
                {localRecordingState === 'saving'
                  ? 'Saving Recording...'
                  : localRecordingState !== 'idle' || activeRecordingEgressId
                    ? 'Stop & Save Recording'
                    : 'Record Meeting Session'}
              </span>
              {localRecordingState !== 'idle' && localRecordingState !== 'saving' && (
                <span className="font-mono text-[11px] text-rose-300 tabular-nums">
                  {formatDuration(recordingElapsed)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                void handleOpenOsPopout();
              }}
              className="w-full min-h-[42px] flex items-center justify-between gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <PictureInPicture2 className="h-4 w-4 text-[#93c5fd]" />
                {osPipActive ? 'Close Pop-Up Window' : 'Pop-Up Window (PiP)'}
              </span>
              {osPipActive && <span className="text-[10px] text-emerald-400 font-semibold">Active</span>}
            </button>

            <button
              type="button"
              onClick={handleMinimizeToPopup}
              className="w-full min-h-[42px] flex items-center gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
            >
              <Minimize2 className="h-4 w-4 text-[#93c5fd]" />
              Minimize to Pop-Up Screen
            </button>

            <label className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 cursor-pointer">
              <span className="text-[11px] text-slate-200">Auto Pop-Up when leaving tab</span>
              <input
                type="checkbox"
                checked={autoPopoutOnLeave}
                onChange={(e) => setAutoPopoutOnLeave(e.target.checked)}
                className="rounded border-slate-500 text-[#2563eb] focus:ring-[#2563eb]"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                setMobileShareModalOpen(true);
              }}
              className="w-full min-h-[42px] flex items-center gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
            >
              <ImageIcon className="h-4 w-4 text-[#93c5fd]" />
              Present Image Slides
            </button>

            {devices.cameras.length > 0 && (
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Switch camera</label>
                <select
                  value={cameraDeviceId}
                  onChange={(e) => switchHardware(e.target.value, micDeviceId)}
                  className="w-full rounded-lg bg-[#0b1326] border border-white/15 px-2.5 py-2 text-xs"
                >
                  {devices.cameras.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {devices.microphones.length > 0 && (
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Switch microphone</label>
                <select
                  value={micDeviceId}
                  onChange={(e) => switchHardware(cameraDeviceId, e.target.value)}
                  className="w-full rounded-lg bg-[#0b1326] border border-white/15 px-2.5 py-2 text-xs"
                >
                  {devices.microphones.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Leave / End Call Choice Popover (Host Only) */}
        {leaveMenuOpen && isHost && (
          <div className="mb-2.5 ml-auto w-60 rounded-2xl glass-dock border border-white/15 p-2 space-y-1 text-xs">
            <button
              type="button"
              onClick={() => finishAndExit(false)}
              className="w-full min-h-[42px] rounded-xl px-3 py-2.5 text-left font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              Leave call only
            </button>
            <button
              type="button"
              onClick={() => {
                setLeaveMenuOpen(false);
                setConfirmEndOpen(true);
              }}
              className="w-full min-h-[42px] rounded-xl bg-rose-600 px-3 py-2.5 text-left font-semibold text-white hover:bg-rose-700 cursor-pointer"
            >
              End meeting for everyone
            </button>
          </div>
        )}

        {/* Simplified Responsive Meeting Control Bar */}
        <div
          role="toolbar"
          aria-label="Meeting controls"
          className="glass-dock rounded-2xl sm:rounded-full border border-white/12 px-2 py-1.5 sm:px-3.5 sm:py-2 flex items-center gap-1 sm:gap-1.5 max-w-full"
        >
          {/* 1. Microphone */}
          <button
            type="button"
            onClick={toggleMic}
            title={
              !micAllowedByHost && !isHost
                ? 'Microphone locked by host'
                : micEnabled
                  ? 'Mute microphone'
                  : 'Unmute microphone'
            }
            aria-label={
              !micAllowedByHost && !isHost
                ? 'Microphone locked by host'
                : micEnabled
                  ? 'Mute microphone'
                  : 'Unmute microphone'
            }
            aria-pressed={!micEnabled}
            className={`relative flex h-11 w-11 sm:h-12 sm:w-auto sm:min-w-[54px] sm:px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer ${
              !micAllowedByHost && !isHost
                ? 'bg-[#ef4444]/85 text-white ring-2 ring-amber-400/80'
                : micEnabled
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'bg-[#ef4444] text-white hover:bg-rose-600'
            }`}
          >
            {micEnabled ? <Mic className="h-[18px] w-[18px]" /> : <MicOff className="h-[18px] w-[18px]" />}
            <span className="hidden sm:block text-[10px] font-medium leading-none">
              {micEnabled ? 'Mic' : 'Muted'}
            </span>
            {!micAllowedByHost && !isHost && (
              <span
                className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow"
                aria-hidden="true"
              >
                <Lock className="h-2.5 w-2.5" />
              </span>
            )}
          </button>

          {/* 2. Camera */}
          <button
            type="button"
            onClick={toggleCamera}
            title={
              !cameraAllowedByHost && !isHost
                ? 'Camera locked by host'
                : cameraEnabled
                  ? 'Turn camera off'
                  : 'Turn camera on'
            }
            aria-label={
              !cameraAllowedByHost && !isHost
                ? 'Camera locked by host'
                : cameraEnabled
                  ? 'Turn camera off'
                  : 'Turn camera on'
            }
            aria-pressed={!cameraEnabled}
            className={`relative flex h-11 w-11 sm:h-12 sm:w-auto sm:min-w-[54px] sm:px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer ${
              !cameraAllowedByHost && !isHost
                ? 'bg-[#ef4444]/85 text-white ring-2 ring-amber-400/80'
                : cameraEnabled
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'bg-[#ef4444] text-white hover:bg-rose-600'
            }`}
          >
            {cameraEnabled ? <Camera className="h-[18px] w-[18px]" /> : <CameraOff className="h-[18px] w-[18px]" />}
            <span className="hidden sm:block text-[10px] font-medium leading-none">
              {cameraEnabled ? 'Camera' : 'Cam off'}
            </span>
            {!cameraAllowedByHost && !isHost && (
              <span
                className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow"
                aria-hidden="true"
              >
                <Lock className="h-2.5 w-2.5" />
              </span>
            )}
          </button>

          {/* 3. Present Screen */}
          <button
            type="button"
            onClick={() => void toggleScreenShare()}
            disabled={screenShareStarting}
            title={
              !canLocalUserPresent
                ? 'Screen presenting denied by host'
                : screenStream
                  ? 'Stop presenting screen'
                  : screenCapabilities.canCaptureScreen
                    ? 'Present screen'
                    : 'Present screen (browser capability info)'
            }
            aria-label={
              !canLocalUserPresent
                ? 'Screen presenting denied by host'
                : screenStream
                  ? 'Stop presenting screen'
                  : 'Present screen'
            }
            className={`relative flex h-11 sm:h-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer disabled:opacity-60 ${
              screenStream
                ? 'px-3 sm:min-w-[60px] bg-[#ef4444] hover:bg-rose-600 text-white'
                : !canLocalUserPresent
                  ? 'w-11 sm:w-auto sm:min-w-[58px] sm:px-2.5 bg-[#ef4444]/80 text-white ring-2 ring-amber-400/80'
                  : presentMenuOpen
                    ? 'w-11 sm:w-auto sm:min-w-[58px] sm:px-2.5 bg-[#2563eb] text-white'
                    : 'w-11 sm:w-auto sm:min-w-[58px] sm:px-2.5 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {screenShareStarting ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" />
            ) : !canLocalUserPresent ? (
              <MonitorOff className="h-[18px] w-[18px]" />
            ) : screenStream ? (
              <MonitorOff className="h-[18px] w-[18px]" />
            ) : (
              <MonitorUp className="h-[18px] w-[18px]" />
            )}
            <span className={screenStream ? 'text-[10px] font-semibold leading-none' : 'hidden sm:block text-[10px] font-medium leading-none'}>
              {screenStream ? 'Stop' : 'Present'}
            </span>
            {!canLocalUserPresent && (
              <span
                className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow"
                aria-hidden="true"
              >
                <Lock className="h-2.5 w-2.5" />
              </span>
            )}
          </button>

          {/* Secondary Desktop Controls (also available in More Options on mobile) */}
          <button
            type="button"
            onClick={() => {
              setEffectsOpen((v) => !v);
              setMoreOpen(false);
              setReactionsOpen(false);
              setLeaveMenuOpen(false);
              setPresentMenuOpen(false);
            }}
            aria-label="Visual Effects"
            title={
              cameraEnabled && isVisualEffectsActive(visualEffects)
                ? `Visual Effects (${getActiveEffectLabel(visualEffects)})`
                : 'Visual Effects & Virtual Backgrounds'
            }
            className={`hidden lg:flex relative h-12 min-w-[54px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              effectsOpen || (cameraEnabled && isVisualEffectsActive(visualEffects))
                ? 'bg-[#2563eb] text-white hover:bg-blue-600'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Wand2 className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">Effects</span>
            {cameraEnabled && isVisualEffectsActive(visualEffects) && !effectsOpen && (
              <span
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-300 ring-2 ring-[#2563eb]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => setCaptionsEnabled((v) => !v)}
            title="Toggle Live Captions"
            aria-label={captionsEnabled ? 'Disable live captions' : 'Enable live captions'}
            aria-pressed={captionsEnabled}
            className={`hidden md:flex h-12 min-w-[58px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              captionsEnabled ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Subtitles className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">Captions</span>
          </button>

          <button
            type="button"
            onClick={toggleHandRaise}
            title={handRaised ? 'Lower hand' : 'Raise hand'}
            aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
            aria-pressed={handRaised}
            className={`hidden md:flex h-12 min-w-[52px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              handRaised ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Hand className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">Hand</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setReactionsOpen((v) => !v);
              setEffectsOpen(false);
              setMoreOpen(false);
              setLeaveMenuOpen(false);
              setPresentMenuOpen(false);
            }}
            title="Send Reaction"
            aria-label="Send reaction"
            className={`hidden lg:flex h-12 min-w-[52px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              reactionsOpen ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Smile className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">React</span>
          </button>

          <div className="hidden sm:block h-7 w-px bg-white/15 mx-0.5 shrink-0" />

          {/* 4. Participants */}
          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'participants' ? null : 'participants'))}
            title={`Participants (${allMembers.length})`}
            aria-label={`Participants (${allMembers.length})`}
            className={`relative flex h-11 w-11 sm:h-12 sm:w-auto sm:min-w-[54px] sm:px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer ${
              sidebarTab === 'participants'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Users className="h-[18px] w-[18px]" />
            <span className="hidden sm:block text-[10px] font-medium leading-none">People</span>
            {isHostOrCoHost && allWaitingRequests.length > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white tabular-nums">
                {allWaitingRequests.length}
              </span>
            ) : (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-slate-700 border border-white/15 px-1 text-[10px] font-semibold text-white tabular-nums">
                {allMembers.length}
              </span>
            )}
          </button>

          {/* 5. Chat */}
          <button
            type="button"
            onClick={() => {
              setSidebarTab((t) => (t === 'chat' ? null : 'chat'));
              setUnreadChat(0);
            }}
            title="Meeting Chat"
            aria-label={unreadChat > 0 ? `Meeting chat (${unreadChat} unread)` : 'Meeting chat'}
            className={`relative flex h-11 w-11 sm:h-12 sm:w-auto sm:min-w-[52px] sm:px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer ${
              sidebarTab === 'chat'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MessageSquare className="h-[18px] w-[18px]" />
            <span className="hidden sm:block text-[10px] font-medium leading-none">Chat</span>
            {unreadChat > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563eb] px-1 text-[10px] font-bold text-white tabular-nums">
                {unreadChat}
              </span>
            )}
          </button>

          {/* AI & Activities (Desktop) */}
          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'activities' ? null : 'activities'))}
            title="Activities & AI Co-Pilot"
            aria-label="Activities and AI Co-Pilot"
            className={`hidden md:flex h-12 min-w-[52px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              sidebarTab === 'activities'
                ? 'bg-[#7c3aed] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Sparkles className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">AI</span>
          </button>

          {/* Meeting Info (Wide Desktop) */}
          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'info' ? null : 'info'))}
            title="Meeting Info & Security"
            aria-label="Meeting info and security"
            className={`hidden xl:flex h-12 min-w-[52px] px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer ${
              sidebarTab === 'info'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Info className="h-[18px] w-[18px]" />
            <span className="text-[10px] font-medium leading-none">Info</span>
          </button>

          {/* 6. More Options */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen((v) => !v);
              setEffectsOpen(false);
              setReactionsOpen(false);
              setLeaveMenuOpen(false);
              setPresentMenuOpen(false);
            }}
            title="More Options"
            aria-label="More options"
            aria-expanded={moreOpen}
            className={`relative flex h-11 w-11 sm:h-12 sm:w-auto sm:min-w-[52px] sm:px-2.5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:rounded-2xl transition-colors cursor-pointer ${
              moreOpen ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
            <span className="hidden sm:block text-[10px] font-medium leading-none">More</span>
            {(captionsEnabled || handRaised || localRecordingState !== 'idle' || activeRecordingEgressId) && !moreOpen && (
              <span
                className="md:hidden absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
            )}
          </button>

          {/* 7. Leave Meeting */}
          <button
            type="button"
            onClick={() => {
              if (isHost) {
                setLeaveMenuOpen((v) => !v);
                setEffectsOpen(false);
                setMoreOpen(false);
                setReactionsOpen(false);
                setPresentMenuOpen(false);
              } else {
                void finishAndExit(false);
              }
            }}
            title="Leave Meeting"
            aria-label="Leave meeting"
            className="ml-0.5 sm:ml-1 flex h-11 sm:h-12 px-3.5 sm:px-4 shrink-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-full bg-[#ef4444] text-white font-semibold text-xs hover:bg-rose-600 transition-colors cursor-pointer"
          >
            <PhoneOff className="h-4 w-4 shrink-0" />
            <span className="hidden min-[420px]:inline">Leave</span>
          </button>
        </div>
      </div>

      {/* Confirmation Dialogs for Destructive Host Controls */}
      <ConfirmDialog
        open={confirmEndOpen}
        title="End meeting for everyone?"
        description="All active participants will be disconnected and this room will be marked as ended. You can still review notes and recordings in History."
        confirmLabel="End for Everyone"
        cancelLabel="Stay in Call"
        variant="danger"
        busy={hostActionBusy}
        onConfirm={handleEndForEveryone}
        onCancel={() => setConfirmEndOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmRemoveTarget)}
        title="Remove participant?"
        description={
          confirmRemoveTarget
            ? `${confirmRemoveTarget.displayName} will be disconnected from this meeting immediately.`
            : ''
        }
        confirmLabel="Remove Participant"
        cancelLabel="Cancel"
        variant="danger"
        busy={hostActionBusy}
        onConfirm={() => {
          if (confirmRemoveTarget) return handleRemoveParticipant(confirmRemoveTarget);
        }}
        onCancel={() => setConfirmRemoveTarget(null)}
      />

      {/* Hidden file picker for Mobile / Slide Image Deck Presentation */}
      <input
        ref={mobileSlideInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        onChange={handleMobileSlideFilesSelected}
        className="hidden"
      />

      {/* Image Slide Deck Presentation Modal (Explicitly Separate from Screen Capture) */}
      {mobileShareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#131b2e] p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Present Image Slides
                </h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Share a deck of PNG, JPG, or WebP slide images directly to everyone in the meeting room.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileShareModalOpen(false)}
                aria-label="Close slide deck options"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={mobileShareBusy}
              onClick={() => mobileSlideInputRef.current?.click()}
              className="w-full flex items-center gap-3.5 rounded-xl border border-[#2563eb]/40 bg-[#2563eb]/15 hover:bg-[#2563eb]/25 px-4 py-3.5 text-left transition-colors disabled:opacity-50 cursor-pointer"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2563eb] text-white">
                <ImageIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Choose Slides or Photos</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pick 1–25 images from your device and step through them live with Previous / Next controls.
                </p>
              </div>
            </button>

            {mobileShareBusy && (
              <div className="flex items-center justify-center gap-2 text-xs text-slate-300 pt-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60a5fa]" />
                <span>Loading slides...</span>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTransferTarget)}
        title="Transfer host role?"
        description={
          confirmTransferTarget
            ? `${confirmTransferTarget.displayName} will become the meeting host with full security, waiting room, and recording controls. You will remain in the call as a participant.`
            : ''
        }
        confirmLabel="Transfer Host"
        cancelLabel="Cancel"
        variant="primary"
        busy={hostActionBusy}
        onConfirm={() => {
          if (confirmTransferTarget) return handleTransferHost(confirmTransferTarget);
        }}
        onCancel={() => setConfirmTransferTarget(null)}
      />
    </div>
    </>
  );
}
