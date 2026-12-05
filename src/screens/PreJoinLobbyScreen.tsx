import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  Volume2,
  Wand2,
} from 'lucide-react';
import { ConnectMeetLogo } from '../components/BrandLogo';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { VisualEffectsPanel } from '../components/VisualEffectsPanel';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  acquireLocalMedia,
  acquireScreenShareStream,
  createAudioLevelMonitor,
  detachVideoElement,
  enumerateMediaDevices,
  getLiveVideoTracks,
  getScreenShareCapabilities,
  type MediaDevicesSnapshot,
} from '../lib/mediaEngine';
import {
  ensureFirestoreRoom,
  requestWaitingRoomEntry,
  subscribeOwnWaitingStatus,
} from '../lib/roomRealtime';
import {
  createDefaultVisualEffectsConfig,
  getActiveEffectLabel,
  isVisualEffectsActive,
} from '../lib/visualEffectsCatalog';
import { StandaloneVideoEffectsPipeline } from '../lib/visualEffectsEngine';
import type {
  LobbyJoinConfig,
  MeetingRecord,
  VisualEffectsConfig,
  VisualEffectsStatus,
} from '../types/connectmeet';

interface PreJoinLobbyScreenProps {
  meeting: MeetingRecord;
  initialPasscode?: string;
  onBack: () => void;
  onJoinReady: (config: LobbyJoinConfig) => void;
}

export function PreJoinLobbyScreen({
  meeting,
  initialPasscode = '',
  onBack,
  onJoinReady,
}: PreJoinLobbyScreenProps) {
  const { profile, settings, firebaseUser, theme, toggleTheme, pushToast } = useApp();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const effectsPipelineRef = useRef<StandaloneVideoEffectsPipeline | null>(null);

  const isHost = firebaseUser?.uid === meeting.hostId;

  const [displayName, setDisplayName] = useState(
    profile?.displayName || profile?.fullName || firebaseUser?.displayName || 'Participant'
  );
  const [passcode, setPasscode] = useState(initialPasscode);
  const [cameraEnabled, setCameraEnabled] = useState(
    !(settings?.privacyPreferences?.autoCamOffOnJoin ?? false)
  );
  const [micEnabled, setMicEnabled] = useState(
    !(settings?.privacyPreferences?.autoMuteOnJoin ?? false)
  );
  const [cameraDeviceId, setCameraDeviceId] = useState(settings?.cameraPreference || 'default');
  const [micDeviceId, setMicDeviceId] = useState(settings?.microphonePreference || 'default');
  const [speakerDeviceId, setSpeakerDeviceId] = useState(settings?.speakerPreference || 'default');
  const [visualEffects, setVisualEffects] = useState<VisualEffectsConfig>(() =>
    createDefaultVisualEffectsConfig()
  );
  const [effectsStatus, setEffectsStatus] = useState<VisualEffectsStatus>({
    state: 'idle',
    delegate: null,
    message: null,
  });
  const [effectsPanelOpen, setEffectsPanelOpen] = useState(false);

  const [devices, setDevices] = useState<MediaDevicesSnapshot>({
    cameras: [],
    microphones: [],
    speakers: [],
  });
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [joining, setJoining] = useState(false);
  const [waitingStatus, setWaitingStatus] = useState<'idle' | 'pending' | 'denied'>('idle');
  const [pendingScreenShare, setPendingScreenShare] = useState(false);
  const [previewVideoStream, setPreviewVideoStream] = useState<MediaStream | null>(null);
  const [previewVideoTrackKey, setPreviewVideoTrackKey] = useState<string>('');
  const previewRequestIdRef = useRef(0);
  const trackCleanupRef = useRef<(() => void) | null>(null);
  const visualEffectsRef = useRef(visualEffects);

  useEffect(() => {
    visualEffectsRef.current = visualEffects;
  }, [visualEffects]);

  const setPreviewVideoRef = useCallback((node: HTMLVideoElement | null) => {
    if (!node && videoRef.current) {
      detachVideoElement(videoRef.current);
    }
    videoRef.current = node;
  }, []);

  const applyProcessedPreviewStream = useCallback((processed: MediaStream | null) => {
    const liveVideos = getLiveVideoTracks(processed);
    if (liveVideos.length > 0) {
      const nextKey = liveVideos
        .map((t) => `${t.id}:${t.readyState}:${t.enabled ? 1 : 0}:${t.muted ? 1 : 0}`)
        .join(',');
      setPreviewVideoTrackKey((prevKey) => {
        if (prevKey !== nextKey) {
          setPreviewVideoStream(new MediaStream(liveVideos));
        }
        return nextKey;
      });
    } else {
      detachVideoElement(videoRef.current);
      setPreviewVideoStream(null);
      setPreviewVideoTrackKey('');
    }
  }, []);

  const stopPreview = useCallback(() => {
    previewRequestIdRef.current += 1;
    if (trackCleanupRef.current) {
      trackCleanupRef.current();
      trackCleanupRef.current = null;
    }
    if (effectsPipelineRef.current) {
      effectsPipelineRef.current.destroy();
      effectsPipelineRef.current = null;
    }
    detachVideoElement(videoRef.current);
    setPreviewVideoStream(null);
    setPreviewVideoTrackKey('');
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const loadPreview = useCallback(async () => {
    stopPreview();
    const requestId = previewRequestIdRef.current;
    setMediaError(null);

    const { stream, error } = await acquireLocalMedia({
      video: cameraEnabled,
      audio: micEnabled,
      cameraDeviceId,
      micDeviceId,
      qualityMode: visualEffectsRef.current.qualityMode,
    });

    // Discard stale resolution if user toggled camera/device or left the lobby while awaiting
    if (requestId !== previewRequestIdRef.current) {
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }

    if (error) {
      setMediaError(error);
    }

    streamRef.current = stream;

    const pipeline = new StandaloneVideoEffectsPipeline(visualEffectsRef.current, (st) => {
      if (requestId === previewRequestIdRef.current) {
        setEffectsStatus(st);
      }
    });
    effectsPipelineRef.current = pipeline;

    const syncPreviewVideoState = () => {
      if (requestId !== previewRequestIdRef.current) return;
      const liveVideos = getLiveVideoTracks(streamRef.current);
      if (cameraEnabled && liveVideos.length > 0) {
        const videoOnlyRaw = new MediaStream(liveVideos);
        const processed = pipeline.setInputStream(videoOnlyRaw);
        applyProcessedPreviewStream(processed);
      } else {
        pipeline.setInputStream(null);
        detachVideoElement(videoRef.current);
        setPreviewVideoStream(null);
        setPreviewVideoTrackKey('');
      }
    };

    if (stream) {
      const videoTracks = stream.getVideoTracks();
      const onTrackChanged = () => syncPreviewVideoState();
      videoTracks.forEach((track) => {
        track.addEventListener('mute', onTrackChanged);
        track.addEventListener('unmute', onTrackChanged);
        track.addEventListener('ended', onTrackChanged);
      });
      stream.addEventListener('removetrack', onTrackChanged);
      stream.addEventListener('addtrack', onTrackChanged);
      trackCleanupRef.current = () => {
        videoTracks.forEach((track) => {
          track.removeEventListener('mute', onTrackChanged);
          track.removeEventListener('unmute', onTrackChanged);
          track.removeEventListener('ended', onTrackChanged);
        });
        stream.removeEventListener('removetrack', onTrackChanged);
        stream.removeEventListener('addtrack', onTrackChanged);
      };
    }

    syncPreviewVideoState();

    const devSnap = await enumerateMediaDevices().catch(() => ({
      cameras: [],
      microphones: [],
      speakers: [],
    }));
    if (requestId === previewRequestIdRef.current) {
      setDevices(devSnap);
    }
  }, [
    cameraEnabled,
    micEnabled,
    cameraDeviceId,
    micDeviceId,
    stopPreview,
    applyProcessedPreviewStream,
  ]);

  useEffect(() => {
    loadPreview();
    return () => {
      stopPreview();
    };
  }, [loadPreview, stopPreview]);

  // Live-update Visual Effects on the pre-join preview without re-acquiring the camera
  useEffect(() => {
    const pipeline = effectsPipelineRef.current;
    if (!pipeline) return;
    if (!cameraEnabled) {
      pipeline.setInputStream(null);
      return;
    }
    const processed = pipeline.updateConfig(visualEffects);
    applyProcessedPreviewStream(processed);
  }, [visualEffects, cameraEnabled, applyProcessedPreviewStream]);

  const hasLivePreviewVideo = Boolean(
    cameraEnabled && !mediaError && previewVideoStream && previewVideoTrackKey
  );

  // Synchronously bind or clear preview <video> srcObject before paint so no last-frame artifact remains
  useLayoutEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (hasLivePreviewVideo && previewVideoStream) {
      if (el.srcObject !== previewVideoStream) {
        el.srcObject = previewVideoStream;
      }
      el.play().catch(() => {});
    } else {
      detachVideoElement(el);
    }
    return () => {
      detachVideoElement(el);
    };
  }, [hasLivePreviewVideo, previewVideoStream, previewVideoTrackKey]);

  useEffect(() => {
    const cleanup = createAudioLevelMonitor(
      micEnabled ? streamRef.current : null,
      (lvl) => setAudioLevel(lvl)
    );
    return cleanup;
  }, [micEnabled, mediaError, cameraEnabled, micDeviceId, previewVideoTrackKey]);

  const admissionJoinTriggeredRef = useRef(false);

  // Listen for waiting room admission via BOTH Firestore realtime AND server-authoritative polling
  useEffect(() => {
    if (waitingStatus !== 'pending' || !firebaseUser) {
      admissionJoinTriggeredRef.current = false;
      return;
    }

    let cancelled = false;

    const handleAdmitted = () => {
      if (cancelled || admissionJoinTriggeredRef.current) return;
      admissionJoinTriggeredRef.current = true;
      void completeJoin(pendingScreenShare, true);
    };

    const handleDenied = () => {
      if (cancelled) return;
      setWaitingStatus('denied');
      pushToast('Host declined the join request', 'error');
    };

    const unsub = subscribeOwnWaitingStatus(meeting.roomName, firebaseUser.uid, (req) => {
      if (!req) return;
      if (req.status === 'admitted') {
        handleAdmitted();
      } else if (req.status === 'denied') {
        handleDenied();
      }
    });

    const pollStatus = async () => {
      if (cancelled || admissionJoinTriggeredRef.current) return;
      try {
        const res = await api.getWaitingRoomStatus(meeting.id);
        if (cancelled) return;
        if (res.status === 'admitted') {
          handleAdmitted();
        } else if (res.status === 'denied') {
          handleDenied();
        } else if (res.status === 'ended') {
          setWaitingStatus('idle');
          pushToast('Meeting ended', 'info', 'The host ended this meeting.');
        }
      } catch {
        // Retry on next interval
      }
    };

    void pollStatus();
    const timer = window.setInterval(pollStatus, 2000);

    return () => {
      cancelled = true;
      unsub();
      window.clearInterval(timer);
    };
  }, [waitingStatus, firebaseUser, meeting.id, meeting.roomName, pendingScreenShare]);

  const completeJoin = async (
    startWithScreenShare: boolean,
    admitted = false,
    initialScreenStream: MediaStream | null = null
  ) => {
    setJoining(true);
    try {
      if (isHost) {
        await ensureFirestoreRoom(meeting).catch(() => {});
      }
      const res = await api.joinMeeting(meeting.id, {
        displayName: displayName.trim() || 'Participant',
        passcode: passcode.trim() || undefined,
        isMuted: !micEnabled,
        cameraEnabled,
        admitted,
      });

      stopPreview();
      onJoinReady({
        meeting: res.meeting,
        displayName: displayName.trim() || 'Participant',
        cameraEnabled,
        micEnabled,
        cameraDeviceId,
        micDeviceId,
        speakerDeviceId,
        visualEffects,
        startWithScreenShare,
        initialScreenStream,
        initialPresenterMode: 'slides',
        passcode: passcode.trim() || undefined,
        historyId: res.historyId,
        role: res.role,
        isFounder: Boolean(res.isFounder),
        livekit: res.livekit,
      });
    } catch (err) {
      initialScreenStream?.getTracks().forEach((t) => t.stop());
      admissionJoinTriggeredRef.current = false;
      pushToast('Cannot join meeting', 'error', err instanceof Error ? err.message : undefined);
      setWaitingStatus('idle');
    } finally {
      setJoining(false);
    }
  };

  const handlePrimaryAction = async (startWithScreenShare = false) => {
    if (!displayName.trim()) {
      pushToast('Enter your display name', 'error');
      return;
    }

    const screenCaps = getScreenShareCapabilities();
    if (startWithScreenShare && !screenCaps.canCaptureScreen) {
      pushToast(
        'Browser screen sharing unavailable',
        'info',
        screenCaps.unsupportedReason ||
          'Join the call to view shared screens or use a browser that supports getDisplayMedia.'
      );
      startWithScreenShare = false;
    }

    const needsApproval = !isHost && (meeting.isPrivate || meeting.isLocked);
    if (needsApproval && waitingStatus !== 'pending') {
      if (!firebaseUser) return;
      setPendingScreenShare(startWithScreenShare);
      setWaitingStatus('pending');
      try {
        // Authoritative backend waiting room request (works even if host is still joining or email unverified)
        const serverRes = await api.requestWaitingRoom(meeting.id, {
          displayName: displayName.trim(),
        });
        // Best-effort mirror to Firestore for real-time sub-second updates
        requestWaitingRoomEntry(
          meeting.roomName,
          meeting.hostId,
          firebaseUser.uid,
          displayName.trim()
        ).catch(() => {});

        if (serverRes.request.status === 'admitted') {
          await completeJoin(startWithScreenShare, true);
          return;
        }

        pushToast(
          'Waiting for host approval',
          'info',
          'Your join request has been sent to the host.'
        );
      } catch (err) {
        setWaitingStatus('idle');
        pushToast(
          'Could not contact waiting room',
          'error',
          err instanceof Error ? err.message : undefined
        );
      }
      return;
    }

    let capturedScreen: MediaStream | null = null;
    if (startWithScreenShare) {
      // Acquire screen video + optional audio directly inside the click event to preserve browser user gesture
      const { stream, hasAudio, error, cancelled, audioUnsupportedNote } =
        await acquireScreenShareStream('slides', {
          includeAudio: screenCaps.supportsAudioCapture,
        });
      if (cancelled) {
        return;
      }
      if (error || !stream) {
        pushToast('Unable to present screen', 'error', error || 'Screen capture could not start.');
        return;
      }
      if (!hasAudio && audioUnsupportedNote) {
        pushToast('Presenting screen (video only)', 'info', audioUnsupportedNote);
      }
      capturedScreen = stream;
    }

    await completeJoin(startWithScreenShare, false, capturedScreen);
  };

  const effectActive = cameraEnabled && isVisualEffectsActive(visualEffects);
  const activeEffectLabel = getActiveEffectLabel(visualEffects);

  return (
    <div className="min-h-dvh meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-3.5 sm:px-6 py-3.5 sm:py-4 border-b border-[#0f2350]/8 dark:border-white/8 bg-white/85 dark:bg-[#0b1326]/90 backdrop-blur-xl">
        <ConnectMeetLogo />
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 shadow-2xs dark:shadow-none hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-[#0f2350]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onBack();
            }}
            className="min-h-[36px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#0f2350] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden min-[380px]:inline">Back to workspace</span>
            <span className="min-[380px]:hidden">Back</span>
          </button>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-3.5 sm:px-6 py-5 sm:py-8 lg:py-10 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 w-full items-start min-w-0">
          {/* Left: Live AI-Processed Video Preview & Controls */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[#0f2350]/12 dark:border-white/10 bg-[#0f172a] shadow-lg shadow-[#0f2350]/12 dark:shadow-none">
              {hasLivePreviewVideo ? (
                <video
                  key={previewVideoTrackKey}
                  ref={setPreviewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="relative z-10 h-full w-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="relative z-10 flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#162038] via-[#11192d] to-[#0d1425] p-6 text-center">
                  <div className="mb-3">
                    <ParticipantAvatar
                      name={displayName || 'Participant'}
                      userId={firebaseUser?.uid}
                      avatarUrl={profile?.avatarUrl}
                      defaultAvatar={profile?.defaultAvatar}
                      size="xl"
                    />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {mediaError ? 'Camera preview unavailable' : 'Camera is turned off'}
                  </p>
                  {mediaError && (
                    <p className="text-xs text-slate-300 mt-1 max-w-sm">{mediaError}</p>
                  )}
                </div>
              )}

              {/* Top-left AI Status Indicator while model initializes */}
              {cameraEnabled && effectsStatus.state === 'loading' && (
                <div className="absolute top-3.5 left-3.5 z-20 inline-flex items-center gap-2 rounded-full bg-slate-950/80 backdrop-blur-md border border-[#2563eb]/40 px-3 py-1.5 text-xs font-medium text-blue-100">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60a5fa]" />
                  <span>Preparing AI Background Effects...</span>
                </div>
              )}

              {/* Bottom Scrim & Live Mic Meter + Media Toggle Buttons */}
              <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3 sm:p-5 flex items-end justify-between gap-2 sm:gap-4">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded-full bg-slate-900/75 backdrop-blur-md px-2.5 sm:px-3 py-1 text-xs font-medium text-white border border-white/10 truncate max-w-[130px] sm:max-w-[180px]">
                    {displayName || 'Participant'}
                  </span>
                  {micEnabled && (
                    <div
                      className="flex items-end gap-0.5 h-4 px-2 py-1 rounded-full bg-slate-900/75 border border-white/10"
                      aria-label="Live microphone level"
                    >
                      {[0.12, 0.25, 0.4, 0.55].map((thresh, idx) => (
                        <span
                          key={idx}
                          className={`w-1 rounded-full transition-all duration-75 ${
                            audioLevel >= thresh ? 'bg-[#10b981]' : 'bg-white/25'
                          }`}
                          style={{
                            height: `${Math.min(100, Math.max(25, audioLevel * 180 + idx * 14))}%`,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMicEnabled((v) => !v)}
                    aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                    title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                    className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      micEnabled
                        ? 'bg-white/15 backdrop-blur-md text-white hover:bg-white/25 border border-white/15'
                        : 'bg-[#ef4444] text-white hover:bg-rose-600'
                    }`}
                  >
                    {micEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraEnabled((v) => !v)}
                    aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                    title={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                    className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      cameraEnabled
                        ? 'bg-white/15 backdrop-blur-md text-white hover:bg-white/25 border border-white/15'
                        : 'bg-[#ef4444] text-white hover:bg-rose-600'
                    }`}
                  >
                    {cameraEnabled ? (
                      <Camera className="h-5 w-5" />
                    ) : (
                      <CameraOff className="h-5 w-5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEffectsPanelOpen((v) => !v)}
                    aria-label="Visual Effects"
                    title="Visual Effects & Virtual Backgrounds"
                    className={`relative inline-flex h-11 sm:h-12 items-center gap-2 rounded-full px-3.5 sm:px-4 text-xs font-semibold transition-colors cursor-pointer ${
                      effectsPanelOpen || effectActive
                        ? 'bg-[#2563eb] text-white hover:bg-blue-600 border border-blue-400/40'
                        : 'bg-white/15 backdrop-blur-md text-white hover:bg-white/25 border border-white/15'
                    }`}
                  >
                    <Wand2 className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline">Visual Effects</span>
                    {effectActive && !effectsPanelOpen && (
                      <span className="h-2 w-2 rounded-full bg-emerald-300" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {mediaError && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>You can still join audio-only or listen-only, or retry hardware access.</span>
                </div>
                <button
                  type="button"
                  onClick={loadPreview}
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            )}

            {/* Collapsible AI Visual Effects & Virtual Backgrounds Panel */}
            {effectsPanelOpen ? (
              <VisualEffectsPanel
                config={visualEffects}
                status={effectsStatus}
                cameraEnabled={cameraEnabled}
                variant="lobby"
                onChange={setVisualEffects}
                onRetry={() => effectsPipelineRef.current?.retry()}
                onClose={() => setEffectsPanelOpen(false)}
              />
            ) : (
              <div className="rounded-2xl surface-card px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2563eb]/12 text-[#2563eb] dark:text-[#93c5fd] shrink-0">
                    <Wand2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
                      Visual Effects & Virtual Backgrounds
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {cameraEnabled
                        ? `Current effect: ${activeEffectLabel}`
                        : 'Turn on camera to preview blur or virtual backgrounds'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEffectsPanelOpen(true)}
                  className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-white/6 hover:bg-[#edf2f9] dark:hover:bg-white/12 px-3.5 py-1.5 text-xs font-semibold text-[#0f2350] dark:text-white transition-colors shrink-0 cursor-pointer"
                >
                  Configure
                </button>
              </div>
            )}

            {/* Hardware Device Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl surface-card p-3">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  <Camera className="h-3.5 w-3.5" />
                  Camera
                </label>
                <select
                  value={cameraDeviceId}
                  onChange={(e) => setCameraDeviceId(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-[#0f2350] dark:text-white focus:outline-none truncate"
                >
                  <option value="default" className="dark:bg-[#131b2e]">
                    Default Camera
                  </option>
                  {devices.cameras.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId} className="dark:bg-[#131b2e]">
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl surface-card p-3">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  <Mic className="h-3.5 w-3.5" />
                  Microphone
                </label>
                <select
                  value={micDeviceId}
                  onChange={(e) => setMicDeviceId(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-[#0f2350] dark:text-white focus:outline-none truncate"
                >
                  <option value="default" className="dark:bg-[#131b2e]">
                    Default Microphone
                  </option>
                  {devices.microphones.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId} className="dark:bg-[#131b2e]">
                      {d.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl surface-card p-3">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  <Volume2 className="h-3.5 w-3.5" />
                  Speaker
                </label>
                <select
                  value={speakerDeviceId}
                  onChange={(e) => setSpeakerDeviceId(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-[#0f2350] dark:text-white focus:outline-none truncate"
                >
                  <option value="default" className="dark:bg-[#131b2e]">
                    Default Speaker
                  </option>
                  {devices.speakers.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId} className="dark:bg-[#131b2e]">
                      {d.label || `Speaker ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Right: Meeting Details & Join Controls */}
          <div className="lg:col-span-5 rounded-2xl surface-card p-7 space-y-6">
            <div>
              <p className="text-xs font-mono font-semibold text-[#2563eb] dark:text-[#b4c5ff] mb-1">
                {meeting.meetingCode}
              </p>
              <h1 className="font-display text-2xl font-bold text-[#0f2350] dark:text-white mb-1.5">
                {meeting.title}
              </h1>
              {meeting.description && (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {meeting.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>Host: {meeting.hostName || 'Meet-Up Host'}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Shield className="h-3.5 w-3.5 text-emerald-500" />
                  {isHost
                    ? 'You are the host'
                    : meeting.isPrivate
                      ? 'Waiting room active'
                      : 'Ready to join'}
                </span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Your display name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              {!isHost && meeting.requiresPasscode && (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    <Lock className="h-3.5 w-3.5" />
                    Meeting passcode
                  </label>
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter passcode"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {waitingStatus === 'pending' ? (
              <div className="rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/10 p-4 text-center space-y-2.5">
                <Clock className="h-6 w-6 mx-auto text-[#2563eb] animate-pulse" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Waiting for host to admit you...
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  The host has been notified. You will enter automatically as soon as they approve your request.
                </p>
                <button
                  type="button"
                  onClick={() => setWaitingStatus('idle')}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                >
                  Cancel request
                </button>
              </div>
            ) : waitingStatus === 'denied' ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-center space-y-2">
                <p className="text-sm font-semibold text-rose-600 dark:text-rose-300">
                  Admission request declined
                </p>
                <button
                  type="button"
                  onClick={() => setWaitingStatus('idle')}
                  className="text-xs font-semibold underline cursor-pointer"
                >
                  Request again
                </button>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => handlePrimaryAction(false)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {joining
                    ? 'Connecting...'
                    : !isHost && (meeting.isPrivate || meeting.isLocked)
                      ? 'Ask to Join'
                      : 'Join Now'}
                </button>

                <button
                  type="button"
                  disabled={joining}
                  onClick={() => handlePrimaryAction(true)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#171f33] px-6 py-3 text-sm font-semibold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-[#222a3d] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <MonitorUp className="h-4 w-4 text-[#2563eb]" />
                  Present Screen
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
