import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Copy,
  Crown,
  Disc,
  Hand,
  Info,
  LayoutGrid,
  Lock,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  PhoneOff,
  Pin,
  PinOff,
  Send,
  Shield,
  Smile,
  Sparkles,
  Subtitles,
  Unlock,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { Room as LiveKitRoom } from 'livekit-client';
import { formatDuration, VIRTUAL_BACKGROUNDS } from '../components/BrandLogo';
import { MeetingActivitiesPanel } from '../components/MeetingActivitiesPanel';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  acquireLocalMedia,
  acquireScreenShareStream,
  applyScreenShareMode,
  buildLiveKitLocalStream,
  connectLiveKitRoom,
  createAudioLevelMonitor,
  enumerateMediaDevices,
  publishLiveKitScreenShare,
  switchLiveKitDevice,
  unpublishLiveKitScreenShare,
  WebRtcMeshManager,
  type LiveKitRemoteParticipant,
  type MediaDevicesSnapshot,
  type PublishedScreenShareHandle,
  type RemoteScreenAudioEntry,
  type RemoteStreamEntry,
} from '../lib/mediaEngine';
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
  subscribeWaitingRoom,
  updateFirestoreRoom,
  updateOwnPresence,
} from '../lib/roomRealtime';
import type {
  BackgroundEffect,
  ConnectionQualityLevel,
  EndedMeetingSummary,
  LobbyJoinConfig,
  PresenterMode,
  RoomChatMessage,
  RoomDoc,
  RoomPresence,
  WaitingRoomRequest,
} from '../types/connectmeet';

interface ActiveMeetingScreenProps {
  joinConfig: LobbyJoinConfig;
  onMeetingEnded: (summary: EndedMeetingSummary) => void;
}

type SidebarTab = 'chat' | 'participants' | 'info' | 'activities' | null;

interface ServerSessionParticipant {
  userId: string;
  displayName: string;
  role: 'host' | 'co_host' | 'participant';
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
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
  stream,
  muted,
  mirror,
  speakerDeviceId,
  displayName,
  role,
  isMuted,
  cameraEnabled,
  handRaised,
  isActiveSpeaker,
  isPinned,
  isScreenShare,
  reaction,
  backgroundEffect,
  onTogglePin,
}: {
  tileId: string;
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  speakerDeviceId?: string;
  displayName: string;
  role?: string;
  isMuted: boolean;
  cameraEnabled: boolean;
  handRaised?: boolean;
  isActiveSpeaker: boolean;
  isPinned: boolean;
  isScreenShare?: boolean;
  reaction?: string;
  backgroundEffect?: BackgroundEffect;
  onTogglePin?: (tileId: string) => void;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const hasVideo = Boolean(
    stream &&
      stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (cameraEnabled || isScreenShare)
  );
  const virtualBg = !isScreenShare
    ? VIRTUAL_BACKGROUNDS.find((b) => b.id === backgroundEffect)
    : undefined;

  useEffect(() => {
    const el = videoElRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (
      !muted &&
      speakerDeviceId &&
      speakerDeviceId !== 'default' &&
      'setSinkId' in el &&
      typeof (el as HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
        'function'
    ) {
      (el as HTMLVideoElement & { setSinkId: (id: string) => Promise<void> })
        .setSinkId(speakerDeviceId)
        .catch(() => {});
    }
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream, hasVideo, muted, speakerDeviceId]);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el || hasVideo) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (
      !muted &&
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
    if (stream && !muted) {
      el.play().catch(() => {});
    }
  }, [stream, hasVideo, muted, speakerDeviceId]);

  return (
    <div
      className={`group relative h-full w-full overflow-hidden rounded-2xl bg-[#131b2e] border transition-all duration-150 ${
        isActiveSpeaker
          ? 'border-[#10b981] active-speaker-ring'
          : 'border-white/10'
      }`}
    >
      {virtualBg && (
        <img
          src={virtualBg.url}
          alt={virtualBg.label}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-85"
        />
      )}

      {hasVideo ? (
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          muted={muted}
          className={`relative z-10 h-full w-full ${
            isScreenShare ? 'object-contain bg-black' : 'object-cover'
          } ${mirror && !isScreenShare ? 'scale-x-[-1]' : ''} ${
            !isScreenShare && backgroundEffect === 'blur' ? 'blur-[2px]' : ''
          }`}
        />
      ) : (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center bg-[#131b2e]/90 p-4">
          <div className="flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#7c3aed] text-xl sm:text-2xl font-bold text-white shadow-lg">
            {displayName.slice(0, 2).toUpperCase()}
          </div>
          {stream && stream.getAudioTracks().length > 0 && (
            <audio ref={audioElRef} autoPlay playsInline muted={muted} />
          )}
        </div>
      )}

      {/* Floating reaction burst */}
      {reaction && (
        <div className="absolute top-3 left-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15 text-xl animate-bounce">
          {reaction}
        </div>
      )}

      {/* Top right indicators (hand raise + pin toggle) */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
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
        <div className="inline-flex items-center gap-2 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/10 px-3 py-1 text-xs font-medium text-white max-w-[80%]">
          {isMuted ? (
            <MicOff className="h-3.5 w-3.5 text-[#ef4444] shrink-0" />
          ) : (
            <Mic className={`h-3.5 w-3.5 shrink-0 ${isActiveSpeaker ? 'text-[#10b981]' : 'text-slate-300'}`} />
          )}
          <span className="truncate">
            {isScreenShare ? `${displayName} (Presenting)` : displayName}
          </span>
          {role === 'host' && <Crown className="h-3 w-3 text-amber-400 shrink-0" />}
        </div>
      </div>
    </div>
  );
});

export function ActiveMeetingScreen({
  joinConfig,
  onMeetingEnded,
}: ActiveMeetingScreenProps) {
  const { firebaseUser, profile, pushToast } = useApp();
  const userId = firebaseUser!.uid;
  const roomId = joinConfig.meeting.roomName;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const joinedAtRef = useRef<number>(Date.now());
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(joinConfig.initialScreenStream || null);
  const publishedScreenHandleRef = useRef<PublishedScreenShareHandle | null>(null);
  const liveKitRoomRef = useRef<LiveKitRoom | null>(null);
  const meshRef = useRef<WebRtcMeshManager | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  // Lifecycle & departure deduplication refs
  const leaveExecutedRef = useRef(false);
  const knownPeersRef = useRef<Map<string, string>>(new Map());
  const notifiedLeftRef = useRef<Set<string>>(new Set());
  const presenceListRef = useRef<RoomPresence[]>([]);
  const roomDocRef = useRef<RoomDoc | null>(null);
  const sidebarTabRef = useRef<SidebarTab>(null);
  const micEnabledRef = useRef(joinConfig.micEnabled);
  const cameraEnabledRef = useRef(joinConfig.cameraEnabled);
  const presenterModeRef = useRef<PresenterMode>(joinConfig.initialPresenterMode || 'slides');

  const [roomDoc, setRoomDoc] = useState<RoomDoc | null>(null);
  const [presenceList, setPresenceList] = useState<RoomPresence[]>([]);
  const [liveKitParticipants, setLiveKitParticipants] = useState<LiveKitRemoteParticipant[]>([]);
  const [serverParticipants, setServerParticipants] = useState<ServerSessionParticipant[]>([]);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [waitingRequests, setWaitingRequests] = useState<WaitingRoomRequest[]>([]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(
    joinConfig.initialScreenStream || null
  );
  const [screenAudioAvailable, setScreenAudioAvailable] = useState<boolean>(() =>
    Boolean(joinConfig.initialScreenStream?.getAudioTracks().some((t) => t.readyState === 'live'))
  );
  const [presenterMode, setPresenterMode] = useState<PresenterMode>(
    joinConfig.initialPresenterMode || 'slides'
  );
  const [remoteStreams, setRemoteStreams] = useState<RemoteStreamEntry[]>([]);
  const [remoteScreenAudio, setRemoteScreenAudio] = useState<RemoteScreenAudioEntry[]>([]);
  const [screenAudioMutedLocally, setScreenAudioMutedLocally] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQualityLevel | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [micEnabled, setMicEnabled] = useState(joinConfig.micEnabled);
  const [cameraEnabled, setCameraEnabled] = useState(joinConfig.cameraEnabled);
  const [cameraDeviceId, setCameraDeviceId] = useState(joinConfig.cameraDeviceId);
  const [micDeviceId, setMicDeviceId] = useState(joinConfig.micDeviceId);
  const [backgroundEffect, setBackgroundEffect] = useState<BackgroundEffect>(
    joinConfig.backgroundEffect
  );
  const [handRaised, setHandRaised] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionLine, setCaptionLine] = useState('');
  const [transcriptLines, setTranscriptLines] = useState<string[]>([]);
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);
  const [localSpeaking, setLocalSpeaking] = useState(false);

  const [layoutMode, setLayoutMode] = useState<'grid' | 'speaker'>('grid');
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [leaveMenuOpen, setLeaveMenuOpen] = useState(false);
  const [currentBreakout, setCurrentBreakout] = useState('main');
  const [activeRecordingEgressId, setActiveRecordingEgressId] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState('');
  const [showEmojiRow, setShowEmojiRow] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [devices, setDevices] = useState<MediaDevicesSnapshot>({
    cameras: [],
    microphones: [],
    speakers: [],
  });

  const isHost = joinConfig.meeting.hostId === userId;
  const isCoHost = Boolean(roomDoc?.coHostIds?.includes(userId));
  const isHostOrCoHost = isHost || isCoHost;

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

  const stopAllLocalMediaAndConnections = useCallback(() => {
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore speech cleanup errors
    }
    speechRecRef.current = null;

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

  const finishAndExit = useCallback(
    async (endedByHost: boolean) => {
      if (leaveExecutedRef.current) return;
      leaveExecutedRef.current = true;

      const durationSeconds = Math.max(0, Math.floor((Date.now() - joinedAtRef.current) / 1000));
      stopAllLocalMediaAndConnections();

      await Promise.allSettled([
        leaveRoomPresence(roomId, userId),
        api.leaveMeeting(joinConfig.meeting.id, {
          historyId: joinConfig.historyId,
          durationSeconds,
        }),
      ]);

      onMeetingEnded({
        meeting: joinConfig.meeting,
        durationSeconds,
        historyId: joinConfig.historyId,
        endedByHost,
        transcriptText: transcriptLines.join('\n'),
        chatMessages: messages.map((m) => ({ senderName: m.senderName, message: m.body })),
      });
    },
    [
      joinConfig.historyId,
      joinConfig.meeting,
      messages,
      onMeetingEnded,
      roomId,
      stopAllLocalMediaAndConnections,
      transcriptLines,
      userId,
    ]
  );

  // Deduplicated handler when a remote peer leaves, refreshes, closes tab, or expires
  const handlePeerDeparted = useCallback(
    (departedUserId: string, fallbackName?: string) => {
      if (!departedUserId || departedUserId === userId || leaveExecutedRef.current) return;
      if (notifiedLeftRef.current.has(departedUserId)) return;
      notifiedLeftRef.current.add(departedUserId);

      const displayName =
        knownPeersRef.current.get(departedUserId) || fallbackName || 'A participant';
      knownPeersRef.current.delete(departedUserId);

      // Immediately remove departed user's media tiles & presence from UI
      setRemoteStreams((prev) => prev.filter((r) => r.userId !== departedUserId));
      setRemoteScreenAudio((prev) => prev.filter((r) => r.userId !== departedUserId));
      setPresenceList((prev) => prev.filter((p) => p.userId !== departedUserId));
      setLiveKitParticipants((prev) => prev.filter((p) => p.userId !== departedUserId));
      setServerParticipants((prev) => prev.filter((p) => p.userId !== departedUserId));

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

  const stopScreenShare = useCallback(() => {
    const activeStream = screenStreamRef.current;
    const publishedHandle = publishedScreenHandleRef.current;
    screenStreamRef.current = null;
    publishedScreenHandleRef.current = null;
    setScreenStream(null);
    setScreenAudioAvailable(false);

    if (liveKitRoomRef.current) {
      unpublishLiveKitScreenShare(liveKitRoomRef.current, publishedHandle).catch(() => {});
    }
    meshRef.current?.setScreenShareStream(null);

    if (activeStream) {
      activeStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    }
    updateOwnPresence(roomId, userId, { isScreenSharing: false }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !micEnabledRef.current,
        cameraEnabled: cameraEnabledRef.current,
        isScreenSharing: false,
      })
      .catch(() => {});
  }, [joinConfig.displayName, joinConfig.meeting.id, roomId, userId]);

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

  // Authenticated 15s session heartbeat + 8s active roster sync + safe stale-peer reconciliation
  useEffect(() => {
    const sendPulse = () => {
      if (leaveExecutedRef.current || !navigator.onLine) return;
      api
        .sendHeartbeat(joinConfig.meeting.id, {
          displayName: joinConfig.displayName,
          isMuted: !micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: Boolean(screenStreamRef.current),
        })
        .catch(() => {});

      const hasOwnPresence = presenceListRef.current.some((p) => p.userId === userId);
      if (!hasOwnPresence && roomDocRef.current?.status === 'active') {
        joinRoomPresence({
          roomId,
          userId,
          displayName: joinConfig.displayName,
          avatarUrl: profile?.avatarUrl || null,
          role: isHost ? 'host' : 'participant',
          isMuted: !micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          isScreenSharing: Boolean(screenStreamRef.current),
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
          const serverList = Array.isArray(res.participants) ? res.participants : [];
          setServerParticipants(serverList);
          serverList.forEach((p) => {
            if (p.userId !== userId) {
              knownPeersRef.current.set(p.userId, p.displayName);
              notifiedLeftRef.current.delete(p.userId);
            }
          });

          const activeSet = new Set(res.activeUserIds);
          const lkRoom = liveKitRoomRef.current;
          const now = Date.now();
          const inCallForMs = now - joinedAtRef.current;

          // Only evict a Firestore presence peer if they are absent from BOTH backend sessions AND LiveKit,
          // AND their Firestore heartbeat timestamp is genuinely stale (>45s old) so live peers are never dropped.
          presenceListRef.current.forEach((peer) => {
            if (peer.userId === userId) return;
            const inLiveKit = lkRoom ? lkRoom.remoteParticipants.has(peer.userId) : false;
            if (activeSet.has(peer.userId) || inLiveKit) return;

            const updatedAtMs = getFirestoreTimestampMs(peer.updatedAt);
            const isStale = updatedAtMs !== null ? now - updatedAtMs > 45_000 : inCallForMs > 45_000;
            if (isStale) {
              handlePeerDeparted(peer.userId, peer.displayName);
            }
          });
        })
        .catch(() => {});
    };

    sendPulse();
    const initialRosterTimeout = window.setTimeout(syncRoster, 1_200);
    const hbId = window.setInterval(sendPulse, 15_000);
    const rosterId = window.setInterval(syncRoster, 8_000);

    return () => {
      window.clearTimeout(initialRosterTimeout);
      window.clearInterval(hbId);
      window.clearInterval(rosterId);
    };
  }, [
    handlePeerDeparted,
    isHost,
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
      });
      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
      enumerateMediaDevices().then(setDevices).catch(() => {});

      const mesh = new WebRtcMeshManager(roomId, userId, setRemoteStreams, setConnectionQuality);
      mesh.start(stream);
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
        role: isHost ? 'host' : 'participant',
        isMuted: !joinConfig.micEnabled,
        cameraEnabled: joinConfig.cameraEnabled,
        isScreenSharing: Boolean(initialScreen),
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
            onLocalStreamChange: (lkLocalStream) => {
              if (cancelled) return;
              localStreamRef.current = lkLocalStream;
              setLocalStream(lkLocalStream);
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
                notifiedLeftRef.current.delete(identity);
              }
            },
            onParticipantDisconnected: (identity, name) => {
              handlePeerDeparted(identity, name);
            },
            onReconnecting: () => {
              pushToast('Connection interrupted', 'info', 'Reconnecting to the meeting...');
            },
            onReconnected: () => {
              pushToast('Connection restored', 'success');
            },
          });

          if (cancelled) {
            lkRoom.disconnect(true);
            return;
          }

          liveKitRoomRef.current = lkRoom;
          enumerateMediaDevices().then(setDevices).catch(() => {});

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

  // Subscribe Firestore Room, Presence, Chat, and Waiting Room
  useEffect(() => {
    const unsubRoom = subscribeRoom(roomId, (docData) => {
      setRoomDoc(docData);
      if (docData?.status === 'ended') {
        finishAndExit(true);
      }
    });

    const unsubPresence = subscribePresence(roomId, (list) => {
      const prevList = presenceListRef.current;
      presenceListRef.current = list;
      setPresenceList(list);

      const currentIds = new Set(list.map((p) => p.userId));
      list.forEach((p) => {
        if (p.userId !== userId) {
          knownPeersRef.current.set(p.userId, p.displayName);
          notifiedLeftRef.current.delete(p.userId);
        }
      });

      // Detect peers removed cleanly from Firestore presence (deduplicated with LiveKit ParticipantDisconnected)
      prevList.forEach((prevPeer) => {
        if (prevPeer.userId !== userId && !currentIds.has(prevPeer.userId)) {
          handlePeerDeparted(prevPeer.userId, prevPeer.displayName);
        }
      });

      const mine = list.find((p) => p.userId === userId);
      if (mine?.kicked) {
        pushToast('You were removed from the meeting by the host', 'error');
        finishAndExit(false);
        return;
      }
      if (mine?.muteRequested && micEnabledRef.current) {
        setMicEnabled(false);
        if (liveKitRoomRef.current) {
          liveKitRoomRef.current.localParticipant.setMicrophoneEnabled(false).catch(() => {});
        } else {
          localStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        updateOwnPresence(roomId, userId, { isMuted: true, muteRequested: false }).catch(() => {});
        pushToast('Host muted your microphone', 'info');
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
  }, [finishAndExit, handlePeerDeparted, isHost, pushToast, roomId, userId]);

  // Auto-register own Firestore presence once room becomes active (handles guests joining before host)
  useEffect(() => {
    if (leaveExecutedRef.current || roomDoc?.status !== 'active') return;
    if (presenceListRef.current.some((p) => p.userId === userId)) return;
    joinRoomPresence({
      roomId,
      userId,
      displayName: joinConfig.displayName,
      avatarUrl: profile?.avatarUrl || null,
      role: isHost ? 'host' : 'participant',
      isMuted: !micEnabledRef.current,
      cameraEnabled: cameraEnabledRef.current,
      isScreenSharing: Boolean(screenStreamRef.current),
    }).catch(() => {});
  }, [isHost, joinConfig.displayName, profile?.avatarUrl, roomDoc?.status, roomId, userId]);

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
    const next = !micEnabled;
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
    const next = !cameraEnabled;
    if (liveKitRoomRef.current) {
      try {
        const opts =
          next && cameraDeviceId && cameraDeviceId !== 'default'
            ? { deviceId: cameraDeviceId }
            : undefined;
        await liveKitRoomRef.current.localParticipant.setCameraEnabled(next, opts);
        const updatedStream = buildLiveKitLocalStream(liveKitRoomRef.current);
        localStreamRef.current = updatedStream;
        setLocalStream(updatedStream);
      } catch (err) {
        pushToast(
          'Camera unavailable',
          'error',
          err instanceof Error ? err.message : 'Unable to change camera state.'
        );
        return;
      }
    } else if (next && (!localStreamRef.current || localStreamRef.current.getVideoTracks().length === 0)) {
      const { stream, error } = await acquireLocalMedia({
        video: true,
        audio: micEnabled,
        cameraDeviceId,
        micDeviceId,
      });
      if (error || !stream) {
        pushToast('Camera unavailable', 'error', error || undefined);
        return;
      }
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      setLocalStream(stream);
      meshRef.current?.updateLocalStream(stream);
    } else {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    setCameraEnabled(next);
    updateOwnPresence(roomId, userId, { cameraEnabled: next }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !micEnabledRef.current,
        cameraEnabled: next,
        isScreenSharing: Boolean(screenStreamRef.current),
      })
      .catch(() => {});
  };

  const switchHardware = async (nextCam: string, nextMic: string) => {
    setCameraDeviceId(nextCam);
    setMicDeviceId(nextMic);
    if (liveKitRoomRef.current) {
      if (nextCam !== cameraDeviceId) {
        await switchLiveKitDevice(liveKitRoomRef.current, 'videoinput', nextCam);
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
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = stream;
    setLocalStream(stream);
    meshRef.current?.updateLocalStream(stream);
    pushToast('Media device updated', 'success');
  };

  const toggleScreenShare = async () => {
    if (roomDoc?.allowScreenShare === false && !isHostOrCoHost) {
      pushToast('Screen sharing is currently restricted by the host', 'info');
      return;
    }

    if (screenStreamRef.current) {
      stopScreenShare();
      pushToast('Screen presentation stopped', 'info');
      return;
    }

    const { stream, hasAudio, error, cancelled } = await acquireScreenShareStream(
      presenterModeRef.current
    );
    if (cancelled) {
      return;
    }
    if (error || !stream) {
      pushToast('Unable to share screen', 'error', error || 'Screen capture could not start.');
      return;
    }

    screenStreamRef.current = stream;
    setScreenStream(stream);
    attachScreenTrackListeners(stream, stopScreenShare);
    updateOwnPresence(roomId, userId, { isScreenSharing: true }).catch(() => {});
    api
      .sendHeartbeat(joinConfig.meeting.id, {
        displayName: joinConfig.displayName,
        isMuted: !micEnabledRef.current,
        cameraEnabled: cameraEnabledRef.current,
        isScreenSharing: true,
      })
      .catch(() => {});

    if (!hasAudio) {
      pushToast(
        'Screen audio unavailable',
        'info',
        'Select a browser tab and enable "Share tab audio" to share video sound.'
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
        // Reflect real published audio state (never falsely report screen audio if publish failed)
        if (!published.audioTrack) {
          setScreenAudioAvailable(false);
        }
      } catch (err) {
        console.error('LiveKit screen publish error:', err);
        pushToast(
          'Screen preview active locally',
          'error',
          'Could not publish screen track to LiveKit room.'
        );
      }
    } else if (meshRef.current) {
      meshRef.current.setScreenShareStream(stream);
    }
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
    if (roomDoc?.allowChat === false && !isHostOrCoHost) {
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

  const handleToggleLock = async () => {
    const next = !roomDoc?.isLocked;
    await updateFirestoreRoom(roomId, { isLocked: next }).catch(() => {});
    await api.updateMeeting(joinConfig.meeting.id, { isLocked: next }).catch(() => {});
    pushToast(next ? 'Meeting locked' : 'Meeting unlocked', 'info');
  };

  const handleToggleRoomPerm = async (field: 'allowChat' | 'allowScreenShare') => {
    const next = !(roomDoc?.[field] ?? true);
    await updateFirestoreRoom(roomId, { [field]: next }).catch(() => {});
    await api.updateMeeting(joinConfig.meeting.id, { [field]: next }).catch(() => {});
    pushToast('Participant permissions updated', 'info');
  };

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
    await hostUpdateParticipant(roomId, target.userId, { kicked: true }).catch(() => {});
    await api.removeParticipant(joinConfig.meeting.id, target.userId).catch(() => {});
    pushToast(`${target.displayName} removed from meeting`, 'info');
  };

  const handleEndForEveryone = async () => {
    await updateFirestoreRoom(roomId, { status: 'ended' }).catch(() => {});
    await api.updateMeeting(joinConfig.meeting.id, { status: 'ended' }).catch(() => {});
    await finishAndExit(true);
  };

  const handleToggleRecording = async () => {
    setMoreOpen(false);
    if (activeRecordingEgressId) {
      await api.stopRecording(activeRecordingEgressId).catch(() => {});
      setActiveRecordingEgressId(null);
      pushToast('Cloud recording stopped', 'info');
      return;
    }
    try {
      const res = await api.startRecording(joinConfig.meeting.id);
      setActiveRecordingEgressId(res.recording.egressId || res.recording.id);
      pushToast('LiveKit Egress cloud recording started', 'success');
    } catch (err) {
      pushToast(
        'Cloud recording unavailable',
        'error',
        err instanceof Error ? err.message : 'Configure LiveKit Egress in Secrets to record.'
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

  const handleInviteEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSendingInvite(true);
    try {
      const res = await api.sendInvitation(joinConfig.meeting.id, inviteEmail.trim());
      pushToast('Invitation sent', 'success', res.delivery.note);
      setInviteEmail('');
    } catch (err) {
      pushToast('Invite failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingInvite(false);
    }
  };

  // Authoritative unified roster merging Self + LiveKit SFU + Backend Active Sessions + Firestore Presence
  // Ensures members ALWAYS show in both video grid and People sidebar even if Firestore presence lags or fails.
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

    // 1. Always include local user with live local media state
    map.set(userId, {
      roomId,
      userId,
      displayName: joinConfig.displayName,
      avatarUrl: ownPresence?.avatarUrl || profile?.avatarUrl || undefined,
      role: isHost ? 'host' : isCoHost ? 'co_host' : 'participant',
      isMuted: !micEnabled,
      cameraEnabled,
      isScreenSharing: Boolean(screenStream),
      handRaised,
      reaction: ownPresence?.reaction,
      reactionAt: ownPresence?.reactionAt,
      breakoutRoom: currentBreakout,
      kicked: false,
      muteRequested: Boolean(ownPresence?.muteRequested),
    });

    // 2. Merge backend active sessions (LiveKit Server API / Heartbeat / Cloud SQL)
    serverParticipants.forEach((sp) => {
      if (!sp.userId || sp.userId === userId) return;
      const role: 'host' | 'co_host' | 'participant' =
        sp.userId === joinConfig.meeting.hostId
          ? 'host'
          : coHostSet.has(sp.userId)
            ? 'co_host'
            : sp.role;
      map.set(sp.userId, {
        roomId,
        userId: sp.userId,
        displayName: sp.displayName || 'Participant',
        role,
        isMuted: sp.isMuted,
        cameraEnabled: sp.cameraEnabled,
        isScreenSharing: sp.isScreenSharing,
        handRaised: false,
        breakoutRoom: 'main',
        kicked: false,
        muteRequested: false,
      });
    });

    // 3. Merge live LiveKit SFU remote participants (real-time ground truth for connected media state)
    liveKitMap.forEach((lk, peerId) => {
      const existing = map.get(peerId);
      const role: 'host' | 'co_host' | 'participant' =
        peerId === joinConfig.meeting.hostId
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
        role,
        isMuted: lk.isMuted,
        cameraEnabled: lk.cameraEnabled,
        isScreenSharing: lk.isScreenSharing,
        handRaised: existing?.handRaised || false,
        reaction: existing?.reaction,
        reactionAt: existing?.reactionAt,
        breakoutRoom: existing?.breakoutRoom || 'main',
        kicked: false,
        muteRequested: existing?.muteRequested || false,
      });
    });

    // 4. Merge any remote WebRTC media stream peers not yet listed
    remoteStreams.forEach((rs) => {
      if (!rs.userId || rs.userId === userId || map.has(rs.userId)) return;
      const hasLiveVideo = rs.stream.getVideoTracks().some((t) => t.readyState === 'live');
      const hasLiveAudio = rs.stream.getAudioTracks().some((t) => t.readyState === 'live');
      map.set(rs.userId, {
        roomId,
        userId: rs.userId,
        displayName: knownPeersRef.current.get(rs.userId) || 'Participant',
        role:
          rs.userId === joinConfig.meeting.hostId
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
      });
    });

    // 5. Merge Firestore presence (enriches reactions, hand raises, avatars, breakouts, and host controls)
    presenceList.forEach((p) => {
      if (!p.userId || p.userId === userId) return;
      if (p.kicked) {
        map.delete(p.userId);
        return;
      }
      const existing = map.get(p.userId);
      const lk = liveKitMap.get(p.userId);
      const role: 'host' | 'co_host' | 'participant' =
        p.userId === joinConfig.meeting.hostId
          ? 'host'
          : coHostSet.has(p.userId)
            ? 'co_host'
            : p.role;
      map.set(p.userId, {
        ...p,
        displayName:
          p.displayName && p.displayName.trim()
            ? p.displayName
            : existing?.displayName || 'Participant',
        role,
        // Prefer LiveKit's real-time track state when the peer is actively connected in LiveKit
        isMuted: lk ? lk.isMuted : p.isMuted,
        cameraEnabled: lk ? lk.cameraEnabled : p.cameraEnabled,
        isScreenSharing: lk ? lk.isScreenSharing : p.isScreenSharing,
        breakoutRoom: p.breakoutRoom || existing?.breakoutRoom || 'main',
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
    serverParticipants,
    remoteStreams,
    roomDoc?.coHostIds,
    roomId,
    userId,
    joinConfig.displayName,
    joinConfig.meeting.hostId,
    profile?.avatarUrl,
    isHost,
    isCoHost,
    micEnabled,
    cameraEnabled,
    screenStream,
    handRaised,
    currentBreakout,
  ]);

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
    const selfTile = {
      id: userId,
      userId,
      displayName: `${joinConfig.displayName} (You)`,
      role: isHost ? 'host' : isCoHost ? 'co_host' : 'participant',
      stream: localStream,
      isMuted: !micEnabled,
      cameraEnabled,
      handRaised,
      isActiveSpeaker: localSpeaking || activeSpeakers.includes(userId),
      isScreenShare: false,
      mirror: true,
      reaction: selfMember?.reaction,
      backgroundEffect,
    };

    const peerTiles = others.map((p) => {
      const remote = remoteStreams.find((r) => r.userId === p.userId && !r.isScreenShare);
      const hasLiveRemoteVideo = Boolean(
        remote?.stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted)
      );
      return {
        id: p.userId,
        userId: p.userId,
        displayName: p.displayName,
        role: p.role,
        stream: remote?.stream || null,
        isMuted: p.isMuted,
        cameraEnabled: p.cameraEnabled || hasLiveRemoteVideo,
        handRaised: p.handRaised,
        isActiveSpeaker: activeSpeakers.includes(p.userId),
        isScreenShare: false,
        mirror: false,
        reaction: p.reaction,
        backgroundEffect: 'none' as BackgroundEffect,
      };
    });

    return [selfTile, ...peerTiles];
  }, [
    allMembers,
    userId,
    currentBreakout,
    joinConfig.displayName,
    isHost,
    isCoHost,
    localStream,
    micEnabled,
    cameraEnabled,
    handRaised,
    localSpeaking,
    activeSpeakers,
    backgroundEffect,
    remoteStreams,
  ]);

  // Active screen share spotlight (local or remote)
  const activeScreenTile = useMemo(() => {
    if (screenStream) {
      return {
        id: 'local-screen',
        userId,
        isLocal: true,
        displayName: joinConfig.displayName,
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
        stream: remoteScreen.stream,
      };
    }
    return null;
  }, [screenStream, userId, joinConfig.displayName, remoteStreams, allMembers]);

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

  return (
    <div
      ref={containerRef}
      className="h-screen w-screen overflow-hidden bg-[#090d16] text-[#dae2fd] flex flex-col select-none"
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
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-white/8 bg-[#0b1326]/85 backdrop-blur-xl shrink-0">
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
          {activeRecordingEgressId && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              REC
            </span>
          )}
          {connectionQuality && (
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
        <main className="flex-1 min-w-0 p-4 pb-24 flex flex-col justify-center overflow-hidden relative">
          {activeScreenTile ? (
            <div className="h-full flex flex-col lg:flex-row gap-3 min-h-0">
              <div className="flex-1 min-h-0 flex flex-col gap-2">
                {/* Presenter / Viewer Screen-Share Control Bar */}
                {screenStream ? (
                  <div className="rounded-xl bg-[#0b1326]/90 backdrop-blur-xl border border-[#2563eb]/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs text-white shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-[#10b981] animate-pulse shrink-0" />
                      <span className="font-semibold shrink-0">You are presenting</span>
                      <span className="text-white/25 hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      {screenAudioAvailable ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                          <Volume2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Screen audio on</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-300 truncate">
                          <VolumeX className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            Screen audio unavailable. Select a browser tab and enable Share tab audio.
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {/* Slides vs Video Presenter Mode Toggle */}
                      <div
                        role="group"
                        aria-label="Presentation optimization mode"
                        className="inline-flex items-center rounded-lg bg-white/8 border border-white/10 p-0.5 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => handlePresenterModeChange('slides')}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            presenterMode === 'slides'
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Slides
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePresenterModeChange('video')}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            presenterMode === 'video'
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Video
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
                        onClick={stopScreenShare}
                        className="rounded-lg bg-[#ef4444] hover:bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                      >
                        Stop presenting
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0b1326]/85 backdrop-blur-xl border border-white/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <MonitorUp className="h-3.5 w-3.5 text-[#b4c5ff] shrink-0" />
                      <span className="font-medium truncate">
                        {activeScreenTile.displayName} is presenting
                      </span>
                      <span className="text-white/25" aria-hidden="true">
                        ·
                      </span>
                      {activeRemoteScreenHasAudio ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <Volume2 className="h-3.5 w-3.5 shrink-0" />
                          <span>{screenAudioMutedLocally ? 'Shared audio muted' : 'Shared audio active'}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <VolumeX className="h-3.5 w-3.5 shrink-0" />
                          <span>No shared audio</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {autoplayBlocked && (
                        <button
                          type="button"
                          onClick={handleUnlockPresentationAudio}
                          className="rounded-lg bg-[#2563eb] hover:bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Enable presentation audio
                        </button>
                      )}
                      {activeRemoteScreenHasAudio && (
                        <button
                          type="button"
                          onClick={() => setScreenAudioMutedLocally((m) => !m)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                        >
                          {screenAudioMutedLocally ? (
                            <>
                              <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                              <span>Unmute audio</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Mute audio</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex-1 min-h-0 relative">
                  <StreamVideoTile
                    tileId={activeScreenTile.id}
                    stream={activeScreenTile.stream}
                    muted
                    displayName={activeScreenTile.displayName}
                    isMuted={false}
                    cameraEnabled
                    isActiveSpeaker={false}
                    isPinned={false}
                    isScreenShare
                  />
                </div>
              </div>
              <div className="flex lg:flex-col gap-2.5 lg:w-60 overflow-auto shrink-0">
                {visibleParticipants.map((tile) => (
                  <div key={tile.id} className="w-44 lg:w-full aspect-video shrink-0">
                    <StreamVideoTile
                      tileId={tile.id}
                      stream={tile.stream}
                      muted={tile.id === userId}
                      speakerDeviceId={joinConfig.speakerDeviceId}
                      mirror={tile.mirror}
                      displayName={tile.displayName}
                      role={tile.role}
                      isMuted={tile.isMuted}
                      cameraEnabled={tile.cameraEnabled}
                      handRaised={tile.handRaised}
                      isActiveSpeaker={tile.isActiveSpeaker}
                      isPinned={pinnedId === tile.id}
                      reaction={tile.reaction}
                      backgroundEffect={tile.backgroundEffect}
                      onTogglePin={handleTogglePin}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : spotlightTile ? (
            <div className="h-full flex flex-col lg:flex-row gap-3 min-h-0">
              <div className="flex-1 min-h-0">
                <StreamVideoTile
                  tileId={spotlightTile.id}
                  stream={spotlightTile.stream}
                  muted={spotlightTile.id === userId}
                  speakerDeviceId={joinConfig.speakerDeviceId}
                  mirror={spotlightTile.mirror}
                  displayName={spotlightTile.displayName}
                  role={spotlightTile.role}
                  isMuted={spotlightTile.isMuted}
                  cameraEnabled={spotlightTile.cameraEnabled}
                  handRaised={spotlightTile.handRaised}
                  isActiveSpeaker={spotlightTile.isActiveSpeaker}
                  isPinned={pinnedId === spotlightTile.id}
                  reaction={spotlightTile.reaction}
                  backgroundEffect={spotlightTile.backgroundEffect}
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
                          stream={tile.stream}
                          muted={tile.id === userId}
                          speakerDeviceId={joinConfig.speakerDeviceId}
                          mirror={tile.mirror}
                          displayName={tile.displayName}
                          role={tile.role}
                          isMuted={tile.isMuted}
                          cameraEnabled={tile.cameraEnabled}
                          handRaised={tile.handRaised}
                          isActiveSpeaker={tile.isActiveSpeaker}
                          isPinned={pinnedId === tile.id}
                          reaction={tile.reaction}
                          backgroundEffect={tile.backgroundEffect}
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
                  stream={tile.stream}
                  muted={tile.id === userId}
                  speakerDeviceId={joinConfig.speakerDeviceId}
                  mirror={tile.mirror}
                  displayName={tile.displayName}
                  role={tile.role}
                  isMuted={tile.isMuted}
                  cameraEnabled={tile.cameraEnabled}
                  handRaised={tile.handRaised}
                  isActiveSpeaker={tile.isActiveSpeaker}
                  isPinned={pinnedId === tile.id}
                  reaction={tile.reaction}
                  backgroundEffect={tile.backgroundEffect}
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

          {/* Waiting Room Host Alert Toast */}
          {isHost && waitingRequests.length > 0 && sidebarTab !== 'participants' && (
            <button
              type="button"
              onClick={() => setSidebarTab('participants')}
              className="absolute top-4 right-4 z-30 flex items-center gap-2 rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white shadow-lg hover:bg-blue-600 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              {waitingRequests.length} waiting to join · Review
            </button>
          )}
        </main>

        {/* Docked 360px Right Sidebar (Full Drawer on Mobile) */}
        {sidebarTab && (
          <aside className="fixed inset-0 z-40 md:static md:w-[360px] md:shrink-0 bg-white dark:bg-[#131b2e] text-slate-900 dark:text-[#dae2fd] border-l border-slate-200 dark:border-white/10 flex flex-col">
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
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                            <span className="font-medium">{isMe ? 'You' : msg.senderName}</span>
                            <span className="tabular-nums">
                              {msg.createdAt.toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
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
                    disabled={roomDoc?.allowChat === false && !isHostOrCoHost}
                    placeholder={
                      roomDoc?.allowChat === false && !isHostOrCoHost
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
                {isHost && waitingRequests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff]">
                      Waiting Room ({waitingRequests.length})
                    </p>
                    <div className="space-y-2">
                      {waitingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/10 p-3 flex items-center justify-between gap-2"
                        >
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {req.displayName}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => resolveWaitingRoomRequest(roomId, req.userId, 'admitted')}
                              className="rounded-full bg-[#10b981] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              Admit
                            </button>
                            <button
                              type="button"
                              onClick={() => resolveWaitingRoomRequest(roomId, req.userId, 'denied')}
                              className="rounded-full bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-500 cursor-pointer"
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
                    {allMembers.map((p) => (
                      <div
                        key={p.userId}
                        className="rounded-xl border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0b1326]/50 p-3 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#0891b2] text-[11px] font-bold text-white">
                            {(p.displayName || 'P').slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                              <span className="truncate">
                                {p.displayName} {p.userId === userId ? '(You)' : ''}
                              </span>
                              {p.handRaised && <Hand className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />}
                              {p.isScreenSharing && (
                                <MonitorUp className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 capitalize">
                              {p.role === 'co_host' ? 'Co-Host' : p.role}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {p.isMuted ? (
                            <MicOff className="h-3.5 w-3.5 text-rose-500" />
                          ) : (
                            <Mic className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                          {p.cameraEnabled ? (
                            <Camera className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <CameraOff className="h-3.5 w-3.5 text-slate-500" />
                          )}

                          {isHostOrCoHost && p.userId !== userId && p.role !== 'host' && (
                            <>
                              <button
                                type="button"
                                title="Request mute"
                                onClick={() =>
                                  hostUpdateParticipant(roomId, p.userId, { muteRequested: true }).catch(() => {})
                                }
                                className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                              >
                                <MicOff className="h-3.5 w-3.5" />
                              </button>
                              {isHost && (
                                <button
                                  type="button"
                                  title={p.role === 'co_host' ? 'Remove Co-Host' : 'Make Co-Host'}
                                  onClick={() => handleToggleCoHost(p)}
                                  className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-amber-500 cursor-pointer"
                                >
                                  <Crown className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                title="Remove participant"
                                onClick={() => handleRemoveParticipant(p)}
                                className="p-1 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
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
                  isHostOrCoHost={isHostOrCoHost}
                  currentBreakout={currentBreakout}
                  transcriptText={transcriptLines.join('\n')}
                  chatMessages={messages}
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
                  <div className="rounded-xl border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0b1326]/60 p-3 space-y-2">
                    <p className="font-mono text-xs text-slate-700 dark:text-slate-200 break-all">
                      {window.location.origin}/?join={joinConfig.meeting.meetingCode}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy joining link
                    </button>
                  </div>
                </div>

                <form onSubmit={handleInviteEmail} className="space-y-2">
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
                      className="flex-1 rounded-full border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sendingInvite}
                      className="rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Send
                    </button>
                  </div>
                </form>

                {isHostOrCoHost && (
                  <div className="space-y-3 border-t border-slate-200 dark:border-white/8 pt-4">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-[#2563eb]" />
                      Host Security & Permissions
                    </p>

                    <button
                      type="button"
                      onClick={handleToggleLock}
                      className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-white/10 px-3.5 py-2.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        {roomDoc?.isLocked ? (
                          <Lock className="h-4 w-4 text-amber-500" />
                        ) : (
                          <Unlock className="h-4 w-4 text-emerald-500" />
                        )}
                        Lock meeting entry
                      </span>
                      <span className="font-semibold">
                        {roomDoc?.isLocked ? 'Locked' : 'Open'}
                      </span>
                    </button>

                    <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-white/10 px-3.5 py-2.5 text-xs font-medium cursor-pointer">
                      <span>Allow participant chat</span>
                      <input
                        type="checkbox"
                        checked={roomDoc?.allowChat ?? true}
                        onChange={() => handleToggleRoomPerm('allowChat')}
                        className="rounded border-slate-300 text-[#2563eb]"
                      />
                    </label>

                    <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-white/10 px-3.5 py-2.5 text-xs font-medium cursor-pointer">
                      <span>Allow participant screen share</span>
                      <input
                        type="checkbox"
                        checked={roomDoc?.allowScreenShare ?? true}
                        onChange={() => handleToggleRoomPerm('allowScreenShare')}
                        className="rounded border-slate-300 text-[#2563eb]"
                      />
                    </label>

                    {isHost && (
                      <button
                        type="button"
                        onClick={handleEndForEveryone}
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

      {/* Floating Center-Anchored Frosted Glass Control Bar Dock */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[96vw]">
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
          <div className="mb-2.5 mx-auto w-72 rounded-2xl glass-dock border border-white/15 p-4 space-y-3 text-xs text-white">
            <div className="flex items-center justify-between">
              <span className="font-semibold">More Controls</span>
              <button type="button" onClick={() => setMoreOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {isHost && (
              <button
                type="button"
                onClick={handleToggleRecording}
                className="w-full flex items-center gap-2 rounded-xl bg-white/8 hover:bg-white/15 px-3 py-2 font-medium cursor-pointer"
              >
                <Disc className={`h-4 w-4 ${activeRecordingEgressId ? 'text-rose-500' : 'text-slate-300'}`} />
                {activeRecordingEgressId ? 'Stop Cloud Recording' : 'Start LiveKit Cloud Recording'}
              </button>
            )}

            <div className="space-y-1">
              <p className="text-[11px] text-slate-400">Background effect</p>
              <div className="flex flex-wrap gap-1.5">
                {(['none', 'blur', 'office', 'skyline', 'studio'] as BackgroundEffect[]).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => setBackgroundEffect(bg)}
                    className={`rounded-full px-2.5 py-1 text-[11px] capitalize cursor-pointer ${
                      backgroundEffect === bg ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {bg}
                  </button>
                ))}
              </div>
            </div>

            {devices.cameras.length > 0 && (
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Switch camera</label>
                <select
                  value={cameraDeviceId}
                  onChange={(e) => switchHardware(e.target.value, micDeviceId)}
                  className="w-full rounded-lg bg-[#0b1326] border border-white/15 px-2 py-1.5 text-[11px]"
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
                  className="w-full rounded-lg bg-[#0b1326] border border-white/15 px-2 py-1.5 text-[11px]"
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

        {/* Host Leave / End Call Choice Popover */}
        {leaveMenuOpen && (
          <div className="mb-2.5 ml-auto w-56 rounded-2xl glass-dock border border-white/15 p-2 space-y-1 text-xs">
            <button
              type="button"
              onClick={() => finishAndExit(false)}
              className="w-full rounded-xl px-3 py-2.5 text-left font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              Leave call only
            </button>
            {isHost && (
              <button
                type="button"
                onClick={handleEndForEveryone}
                className="w-full rounded-xl bg-rose-600 px-3 py-2.5 text-left font-semibold text-white hover:bg-rose-700 cursor-pointer"
              >
                End meeting for everyone
              </button>
            )}
          </div>
        )}

        {/* Control Bar Pill */}
        <div className="glass-dock rounded-full border border-white/12 px-3 py-2 flex items-center gap-1.5 sm:gap-2.5 overflow-x-auto">
          <button
            type="button"
            onClick={toggleMic}
            title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
            className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              micEnabled ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-[#ef4444] text-white'
            }`}
          >
            {micEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={toggleCamera}
            title={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
            className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              cameraEnabled ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-[#ef4444] text-white'
            }`}
          >
            {cameraEnabled ? <Camera className="h-5 w-5" /> : <CameraOff className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={() => setCaptionsEnabled((v) => !v)}
            title="Toggle Live Captions"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              captionsEnabled ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Subtitles className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleScreenShare}
            title={screenStream ? 'Stop presenting' : 'Present screen'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              screenStream ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MonitorUp className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleHandRaise}
            title={handRaised ? 'Lower hand' : 'Raise hand'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              handRaised ? 'bg-[#2563eb] text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Hand className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setReactionsOpen((v) => !v)}
            title="Send Reaction"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <Smile className="h-4 w-4" />
          </button>

          <div className="h-6 w-px bg-white/15 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => {
              setSidebarTab((t) => (t === 'chat' ? null : 'chat'));
              setUnreadChat(0);
            }}
            title="Meeting Chat"
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              sidebarTab === 'chat'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            {unreadChat > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563eb] px-1 text-[10px] font-bold text-white tabular-nums">
                {unreadChat}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'participants' ? null : 'participants'))}
            title={`Participants (${allMembers.length})`}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              sidebarTab === 'participants'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Users className="h-4 w-4" />
            {isHost && waitingRequests.length > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white tabular-nums">
                {waitingRequests.length}
              </span>
            ) : (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-slate-700 border border-white/15 px-1 text-[10px] font-semibold text-white tabular-nums">
                {allMembers.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'activities' ? null : 'activities'))}
            title="Activities & AI Co-Pilot"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              sidebarTab === 'activities'
                ? 'bg-[#7c3aed] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Sparkles className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab((t) => (t === 'info' ? null : 'info'))}
            title="Meeting Info & Security"
            className={`hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              sidebarTab === 'info'
                ? 'bg-[#2563eb] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Info className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            title="More Options"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => (isHost ? setLeaveMenuOpen((v) => !v) : finishAndExit(false))}
            title="Leave Call"
            className="ml-1 flex h-11 sm:h-12 px-4 sm:px-5 shrink-0 items-center justify-center gap-2 rounded-full bg-[#ef4444] text-white font-semibold text-xs hover:bg-rose-600 transition-colors cursor-pointer"
          >
            <PhoneOff className="h-4 w-4" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </div>
    </div>
  );
}
