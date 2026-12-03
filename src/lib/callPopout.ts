export interface CallPipSnapshot {
  meetingTitle: string;
  meetingCode: string;
  participantCount: number;
  micEnabled: boolean;
  cameraEnabled: boolean;
  activeLabel: string;
  activeStream: MediaStream | null;
  mirror: boolean;
  isPresenting?: boolean;
  elapsedText: string;
}

export interface CallPipActions {
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onReturnToTab: () => void;
  onLeaveCall: () => void;
}

export type CallPipMode = 'document' | 'video' | 'fullscreen';

interface DocumentPictureInPictureAPI {
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }) => Promise<Window>;
  window?: Window | null;
}

interface ExtendedHTMLVideoElement extends HTMLVideoElement {
  autoPictureInPicture?: boolean;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
  webkitEnterFullscreen?: () => void;
  webkitRequestFullscreen?: () => Promise<void> | void;
}

type ExtendedMediaSession = Omit<MediaSession, 'setMicrophoneActive' | 'setCameraActive'> & {
  setMicrophoneActive?: (active: boolean) => Promise<void> | void;
  setCameraActive?: (active: boolean) => Promise<void> | void;
};

function getDocumentPipApi(): DocumentPictureInPictureAPI | null {
  if (typeof window === 'undefined') return null;
  // Document Picture-in-Picture is restricted to top-level browsing contexts.
  // Skipping inside iframes preserves the user gesture for Standard Video PiP or in-app floating pop-up.
  try {
    if (window.self !== window.top) return null;
  } catch {
    return null;
  }
  const api = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureAPI })
    .documentPictureInPicture;
  if (api && typeof api.requestWindow === 'function') {
    return api;
  }
  return null;
}

function waitForVideoMetadata(video: HTMLVideoElement, timeoutMs = 1200): Promise<void> {
  if (video.readyState >= 1 && video.videoWidth > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', done);
      video.removeEventListener('canplay', done);
      video.removeEventListener('playing', done);
      resolve();
    };
    const timer = window.setTimeout(done, timeoutMs);
    video.addEventListener('loadedmetadata', done, { once: true });
    video.addEventListener('canplay', done, { once: true });
    video.addEventListener('playing', done, { once: true });
  });
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function isIOSBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function supportsStandardVideoPip(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.pictureInPictureEnabled &&
      typeof HTMLVideoElement !== 'undefined' &&
      'requestPictureInPicture' in HTMLVideoElement.prototype
  );
}

function supportsWebKitVideoPip(video?: ExtendedHTMLVideoElement | null): boolean {
  if (typeof HTMLVideoElement === 'undefined') return false;
  if (video && typeof video.webkitSupportsPresentationMode === 'function') {
    try {
      return video.webkitSupportsPresentationMode('picture-in-picture');
    } catch {
      return false;
    }
  }
  const proto = HTMLVideoElement.prototype as unknown as ExtendedHTMLVideoElement;
  return typeof proto.webkitSetPresentationMode === 'function';
}

export function isVideoPipSupported(): boolean {
  return supportsStandardVideoPip() || supportsWebKitVideoPip();
}

export function isAnyOsPipSupported(): boolean {
  return Boolean(getDocumentPipApi() || isVideoPipSupported());
}

/**
 * Creates a lightweight background-resistant Web Worker ticker so canvas.captureStream()
 * continues pushing live video frames even after the user switches apps or goes to the mobile Home screen.
 */
function createBackgroundTicker(onTick: () => void, intervalMs: number): () => void {
  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const code = `let t = setInterval(() => postMessage(0), ${Math.max(33, Math.round(intervalMs))}); self.onmessage = () => clearInterval(t);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      worker.onmessage = () => onTick();
      return () => {
        try {
          worker.postMessage('stop');
          worker.terminate();
        } catch {
          // Ignore cleanup errors
        }
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignore
        }
      };
    } catch {
      // Fall back to window.setInterval below
    }
  }

  const timer = window.setInterval(onTick, intervalMs);
  return () => window.clearInterval(timer);
}

const MIC_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
const MIC_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" x2="22" y1="2" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
const CAM_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>`;
const CAM_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196"/><path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2"/><path d="m2 2 20 20"/></svg>`;
const HANGUP_SVG = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="22" x2="2" y1="2" y2="22"/></svg>`;
const USERS_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;

/**
 * Manages a live Picture-in-Picture pop-up window for an active Meet-Up call on Desktop & Mobile.
 * - Desktop: Prefers interactive Document PiP with clean bottom-only controls (Mute, Decline, Camera),
 *   centered presentation view, and right-corner member count; falls back to uncluttered Video PiP.
 * - Mobile (Android Chrome & iOS Safari): Keeps an unoccluded, Web-Worker-driven <video autoPictureInPicture>
 *   stream paired with an inaudible 1Hz infrasonic audio keepalive track + MediaSession conferencing controls
 *   so Android Chrome & iOS Safari treat the call as an active audible video session eligible for OS-level
 *   floating PiP over the Home Screen and other mobile apps.
 */
export class CallPipManager {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private pipVideo: ExtendedHTMLVideoElement | null = null;
  private directIosVideo: ExtendedHTMLVideoElement | null = null;
  private sourceVideo: HTMLVideoElement | null = null;
  private currentSourceStreamId: string | null = null;
  private keepaliveAudioCtx: AudioContext | null = null;
  private keepaliveAudioTrack: MediaStreamTrack | null = null;
  private stopTickerFn: (() => void) | null = null;
  private renderIntervalMs = 0;
  private docPipWindow: Window | null = null;
  private docPipVideoEl: HTMLVideoElement | null = null;
  private snapshot: CallPipSnapshot;
  private actions: CallPipActions;
  private onStateChange: (
    active: boolean,
    mode: CallPipMode | null,
    meta?: { viaBackground?: boolean }
  ) => void;
  private activeMode: CallPipMode | null = null;
  private autoPipEnabled = true;
  private gestureUnlocked = false;
  private opening = false;
  private destroyed = false;

  constructor(
    initialSnapshot: CallPipSnapshot,
    actions: CallPipActions,
    onStateChange: (
      active: boolean,
      mode: CallPipMode | null,
      meta?: { viaBackground?: boolean }
    ) => void
  ) {
    this.snapshot = initialSnapshot;
    this.actions = actions;
    this.onStateChange = onStateChange;
    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', this.handleFullscreenChange);
      document.addEventListener('webkitfullscreenchange', this.handleFullscreenChange);
    }
  }

  public updateSnapshot(next: CallPipSnapshot) {
    this.snapshot = next;
    this.syncSourceVideo();
    this.updateDocumentPipUi();
    this.syncMediaSessionMetadata();
  }

  public updateActions(next: CallPipActions) {
    this.actions = next;
  }

  public isActive(): boolean {
    return this.activeMode !== null;
  }

  public getActiveMode(): CallPipMode | null {
    return this.activeMode;
  }

  public setAutoPipEnabled(enabled: boolean) {
    this.autoPipEnabled = enabled;
    if (this.pipVideo) {
      this.pipVideo.autoPictureInPicture = enabled;
      if (enabled) {
        this.pipVideo.setAttribute('autopictureinpicture', '');
      } else {
        this.pipVideo.removeAttribute('autopictureinpicture');
      }
    }
    this.registerMediaSessionHandlers();
  }

  private getIdleRenderIntervalMs(): number {
    // Keep mobile smoothly fed (~15fps) at all times so OS PiP heuristics never mark the video stalled
    return isMobileBrowser() ? 66 : 500;
  }

  /**
   * Pre-primes the Canvas stream, unoccluded <video autoPictureInPicture>, infrasonic keepalive audio track,
   * Web Worker frame ticker, and MediaSession handlers so automatic OS PiP on tab/app/Home switch is ready.
   */
  public warmUp(autoPipEnabled = this.autoPipEnabled, fromUserGesture = false) {
    if (this.destroyed || typeof document === 'undefined') return;
    this.autoPipEnabled = autoPipEnabled;
    const video = this.ensureCanvasElements();
    if (!video) return;

    this.setAutoPipEnabled(autoPipEnabled);
    this.startRenderLoop(
      this.activeMode === 'video' || this.activeMode === 'fullscreen'
        ? 50
        : this.getIdleRenderIntervalMs()
    );

    if (fromUserGesture) {
      this.gestureUnlocked = true;
      this.attachInfrasonicAudioKeepalive();
    }

    if (video.paused) {
      if (this.gestureUnlocked && this.keepaliveAudioTrack) {
        video.muted = false;
      }
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(() => {});
      });
    } else if (this.gestureUnlocked && this.keepaliveAudioTrack && video.muted) {
      // Unmute strictly with our inaudible 1Hz infrasonic track attached so Android Chrome's
      // AudioMonitor & iOS AudioSession recognize an active media playback session for OS-level PiP.
      video.muted = false;
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(() => {});
      });
    }

    this.registerMediaSessionHandlers();
    this.syncMediaSessionMetadata();
  }

  private handleFullscreenChange = () => {
    if (!this.pipVideo) return;
    const fsEl =
      document.fullscreenElement ||
      (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
    if (fsEl === this.pipVideo) {
      this.applyFullscreenVideoStyles(true);
      this.activeMode = 'fullscreen';
      this.startRenderLoop(50);
      this.onStateChange(true, 'fullscreen', { viaBackground: false });
    } else if (this.activeMode === 'fullscreen') {
      this.applyFullscreenVideoStyles(false);
      this.activeMode = null;
      this.startRenderLoop(this.getIdleRenderIntervalMs());
      this.onStateChange(false, null);
    }
  };

  private applyFullscreenVideoStyles(isFs: boolean) {
    if (!this.pipVideo) return;
    if (isFs) {
      this.pipVideo.style.top = '0';
      this.pipVideo.style.left = '0';
      this.pipVideo.style.width = '100vw';
      this.pipVideo.style.height = '100vh';
      this.pipVideo.style.opacity = '1';
      this.pipVideo.style.pointerEvents = 'auto';
      this.pipVideo.style.zIndex = '99999';
      this.pipVideo.style.background = '#090d16';
      this.pipVideo.style.objectFit = 'contain';
    } else {
      // Unoccluded (z-index: 1), non-trivial viewport dimensions (240x135), strictly non-zero opacity (0.005)
      // so Blink's MediaVideoVisibilityTracker & iOS WebKit treat it as visible for OS PiP while remaining
      // visually imperceptible and non-interactive (pointer-events: none).
      this.pipVideo.style.top = '56px';
      this.pipVideo.style.left = '0';
      this.pipVideo.style.width = '240px';
      this.pipVideo.style.height = '135px';
      this.pipVideo.style.opacity = '0.005';
      this.pipVideo.style.pointerEvents = 'none';
      this.pipVideo.style.zIndex = '1';
      this.pipVideo.style.background = 'transparent';
      this.pipVideo.style.objectFit = 'cover';
    }
  }

  /**
   * Generates a 1 Hz infrasonic sine wave at tiny amplitude (gain 0.002).
   * - Completely inaudible to human ears (20x below human hearing & unproducible by phone speakers).
   * - Registers non-zero RMS PCM energy so Chromium's AudioMonitor & Android Chrome's
   *   FullscreenVideoPictureInPictureController / MediaSession recognize an active media session
   *   even when the user's mic is muted or nobody is speaking.
   */
  private attachInfrasonicAudioKeepalive() {
    if (this.destroyed || typeof window === 'undefined' || !this.pipVideo) return;
    try {
      if (!this.keepaliveAudioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 1; // 1 Hz infrasonic — 100% inaudible
        const gain = ctx.createGain();
        gain.gain.value = 0.002; // Non-zero PCM energy for Chromium/Android audibility check
        const dest = ctx.createMediaStreamDestination();
        osc.connect(gain);
        gain.connect(dest);
        osc.start();
        this.keepaliveAudioCtx = ctx;
        this.keepaliveAudioTrack = dest.stream.getAudioTracks()[0] || null;
      }

      if (this.keepaliveAudioCtx.state === 'suspended') {
        this.keepaliveAudioCtx.resume().catch(() => {});
      }

      const stream = this.pipVideo.srcObject as MediaStream | null;
      if (stream && this.keepaliveAudioTrack && stream.getAudioTracks().length === 0) {
        stream.addTrack(this.keepaliveAudioTrack);
      }
    } catch {
      // Non-fatal if AudioContext is restricted
    }
  }

  private syncMediaSessionMetadata() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession as ExtendedMediaSession;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: this.snapshot.meetingTitle || 'Meet-Up Call',
          artist: `Meet-Up · ${this.snapshot.participantCount} in call`,
          album: this.snapshot.activeLabel || 'Live Meeting',
        });
      }
      ms.playbackState = 'playing';
      if (typeof ms.setMicrophoneActive === 'function') {
        void Promise.resolve(ms.setMicrophoneActive(this.snapshot.micEnabled)).catch(() => {});
      }
      if (typeof ms.setCameraActive === 'function') {
        void Promise.resolve(ms.setCameraActive(this.snapshot.cameraEnabled)).catch(() => {});
      }
    } catch {
      // Browser does not support all MediaSession fields
    }
  }

  private registerMediaSessionHandlers() {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setActionHandler !== 'function'
    ) {
      return;
    }

    const ms = navigator.mediaSession;
    const safeSet = (action: string, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action as MediaSessionAction, handler);
      } catch {
        // Unsupported action on this browser
      }
    };

    safeSet('play', () => {
      this.pipVideo?.play().catch(() => {});
      this.syncMediaSessionMetadata();
    });
    safeSet('pause', () => {
      // Keep live meeting stream alive if OS sends a soft pause while switching apps
      if (this.pipVideo && this.pipVideo.paused && !this.destroyed) {
        this.pipVideo.play().catch(() => {});
      }
    });
    safeSet('togglemicrophone', () => {
      this.actions.onToggleMic();
    });
    safeSet('togglecamera', () => {
      this.actions.onToggleCamera();
    });
    safeSet('hangup', () => {
      this.actions.onLeaveCall();
    });
    safeSet(
      'enterpictureinpicture',
      this.autoPipEnabled
        ? () => {
            void this.open({ preferDocumentPip: !isMobileBrowser(), fromAutoTrigger: true });
          }
        : null
    );
  }

  private clearMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const actions = [
      'play',
      'pause',
      'enterpictureinpicture',
      'togglemicrophone',
      'togglecamera',
      'hangup',
    ];
    actions.forEach((action) => {
      try {
        ms.setActionHandler(action as MediaSessionAction, null);
      } catch {
        // Ignore
      }
    });
    try {
      ms.playbackState = 'none';
    } catch {
      // Ignore
    }
  }

  private ensureCanvasElements(): ExtendedHTMLVideoElement | null {
    if (this.destroyed || typeof document === 'undefined') return null;

    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 640;
      this.canvas.height = 360;
      this.ctx = this.canvas.getContext('2d');
    }

    if (!this.sourceVideo) {
      const srcVid = document.createElement('video');
      srcVid.muted = true;
      srcVid.playsInline = true;
      srcVid.autoplay = true;
      srcVid.setAttribute('playsinline', '');
      srcVid.setAttribute('webkit-playsinline', '');
      srcVid.setAttribute('aria-hidden', 'true');
      // Mounting sourceVideo in the DOM prevents Chrome/Safari from throttling video frame decoding
      // when the main tab is backgrounded or minimized.
      srcVid.style.position = 'fixed';
      srcVid.style.top = '-2px';
      srcVid.style.left = '-2px';
      srcVid.style.width = '2px';
      srcVid.style.height = '2px';
      srcVid.style.opacity = '0.001';
      srcVid.style.pointerEvents = 'none';
      srcVid.style.zIndex = '-1';
      document.body.appendChild(srcVid);
      this.sourceVideo = srcVid;
    }

    if (!this.pipVideo) {
      const video = document.createElement('video') as ExtendedHTMLVideoElement;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.disablePictureInPicture = false;
      video.autoPictureInPicture = this.autoPipEnabled;
      if (this.autoPipEnabled) {
        video.setAttribute('autopictureinpicture', '');
      }
      video.style.position = 'fixed';
      document.body.appendChild(video);
      this.pipVideo = video;
      this.applyFullscreenVideoStyles(false);

      // Tapping pipVideo while in Android Fullscreen-to-PiP staging exits fullscreen cleanly back to Meet-Up
      video.addEventListener('click', () => {
        if (this.activeMode === 'fullscreen') {
          void this.close();
        }
      });

      video.addEventListener('enterpictureinpicture', () => {
        const viaBackground = document.visibilityState === 'hidden';
        this.activeMode = 'video';
        this.startRenderLoop(50);
        this.onStateChange(true, 'video', { viaBackground });
      });

      video.addEventListener('leavepictureinpicture', () => {
        if (this.activeMode === 'video') {
          this.activeMode = null;
          this.startRenderLoop(this.getIdleRenderIntervalMs());
          this.onStateChange(false, null);
        }
      });

      // iOS Safari native OS PiP lifecycle event
      video.addEventListener('webkitpresentationmodechanged', () => {
        const mode = video.webkitPresentationMode;
        if (mode === 'picture-in-picture') {
          const viaBackground = document.visibilityState === 'hidden';
          this.activeMode = 'video';
          this.startRenderLoop(50);
          this.onStateChange(true, 'video', { viaBackground });
        } else if (this.activeMode === 'video') {
          this.activeMode = null;
          this.startRenderLoop(this.getIdleRenderIntervalMs());
          this.onStateChange(false, null);
        }
      });
    }

    this.syncSourceVideo();

    if (!this.pipVideo.srcObject && typeof this.canvas.captureStream === 'function') {
      this.drawFrame();
      const captured = this.canvas.captureStream(20);
      if (this.keepaliveAudioTrack && captured.getAudioTracks().length === 0) {
        captured.addTrack(this.keepaliveAudioTrack);
      }
      this.pipVideo.srcObject = captured;
    }

    return this.pipVideo;
  }

  private ensureDirectIosVideo(): ExtendedHTMLVideoElement | null {
    if (this.destroyed || typeof document === 'undefined') return null;
    if (!this.directIosVideo) {
      const video = document.createElement('video') as ExtendedHTMLVideoElement;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.disablePictureInPicture = false;
      video.autoPictureInPicture = this.autoPipEnabled;
      video.style.position = 'fixed';
      video.style.top = '56px';
      video.style.left = '0';
      video.style.width = '240px';
      video.style.height = '135px';
      video.style.opacity = '0.005';
      video.style.pointerEvents = 'none';
      video.style.zIndex = '1';
      document.body.appendChild(video);
      this.directIosVideo = video;

      video.addEventListener('webkitpresentationmodechanged', () => {
        const mode = video.webkitPresentationMode;
        if (mode === 'picture-in-picture') {
          const viaBackground = document.visibilityState === 'hidden';
          this.activeMode = 'video';
          this.onStateChange(true, 'video', { viaBackground });
        } else if (this.activeMode === 'video') {
          this.activeMode = null;
          this.onStateChange(false, null);
        }
      });
    }
    return this.directIosVideo;
  }

  private getStreamVideoSignature(stream: MediaStream | null): string | null {
    if (!stream) return null;
    const liveTracks = stream
      .getVideoTracks()
      .filter((t) => t.readyState === 'live' && t.enabled);
    if (liveTracks.length === 0) return null;
    return `${stream.id}:${liveTracks.map((t) => t.id).join(',')}`;
  }

  private syncSourceVideo() {
    const stream = this.snapshot.activeStream;
    const nextSig = this.getStreamVideoSignature(stream);
    const liveStream = nextSig ? stream : null;

    if (this.sourceVideo) {
      if (this.currentSourceStreamId !== nextSig) {
        this.currentSourceStreamId = nextSig;
        this.sourceVideo.srcObject = liveStream;
        if (liveStream) {
          this.sourceVideo.play().catch(() => {});
        }
      } else if (liveStream && this.sourceVideo.paused) {
        this.sourceVideo.play().catch(() => {});
      }
    }
    if (this.directIosVideo && liveStream) {
      if (this.directIosVideo.srcObject !== liveStream) {
        this.directIosVideo.srcObject = liveStream;
        this.directIosVideo.play().catch(() => {});
      }
    }
    if (this.docPipVideoEl) {
      if (liveStream) {
        if (this.docPipVideoEl.srcObject !== liveStream) {
          this.docPipVideoEl.srcObject = liveStream;
        }
        if (this.docPipVideoEl.paused) {
          this.docPipVideoEl.play().catch(() => {});
        }
      } else if (this.docPipVideoEl.srcObject) {
        this.docPipVideoEl.srcObject = null;
      }
      const isPresenting = Boolean(this.snapshot.isPresenting);
      this.docPipVideoEl.style.objectFit = isPresenting ? 'contain' : 'cover';
      this.docPipVideoEl.style.transform =
        !isPresenting && this.snapshot.mirror ? 'scaleX(-1)' : 'none';
    }
  }

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  private drawFrame = () => {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const isPresenting = Boolean(this.snapshot.isPresenting);

    if (isPresenting) {
      ctx.fillStyle = '#050811';
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 24, w / 2, h / 2, Math.max(w, h) * 0.72);
      grad.addColorStop(0, '#13203d');
      grad.addColorStop(1, '#090d16');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    const hasLiveTrack = Boolean(this.getStreamVideoSignature(this.snapshot.activeStream));
    if (hasLiveTrack && this.sourceVideo && this.sourceVideo.paused) {
      this.sourceVideo.play().catch(() => {});
    }
    const hasLiveVideo =
      hasLiveTrack &&
      this.sourceVideo &&
      this.sourceVideo.readyState >= 2 &&
      this.sourceVideo.videoWidth > 0;

    if (hasLiveVideo && this.sourceVideo) {
      const vw = this.sourceVideo.videoWidth;
      const vh = this.sourceVideo.videoHeight;
      // Presentations ALWAYS render centered with contain scaling (zero cropping);
      // Camera feeds fill the frame cleanly with cover scaling.
      const scale = isPresenting ? Math.min(w / vw, h / vh) : Math.max(w / vw, h / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;

      ctx.save();
      if (!isPresenting && this.snapshot.mirror) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(this.sourceVideo, dx, dy, dw, dh);
      ctx.restore();
    } else {
      const initials = (this.snapshot.activeLabel || 'M')
        .split(/\s+/)
        .map((p) => p[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase();

      ctx.beginPath();
      ctx.arc(w / 2, h / 2 - 14, 52, 0, Math.PI * 2);
      ctx.fillStyle = '#2563eb';
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 34px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials || 'M', w / 2, h / 2 - 14);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(this.snapshot.activeLabel.slice(0, 28), w / 2, h / 2 + 56);
    }

    const bottomOffset = this.activeMode === 'fullscreen' ? 56 : 14;

    // Subtle "Presenting" badge in bottom-left when a screen share is centered
    if (isPresenting) {
      const labelText = `Presenting`;
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      const textW = ctx.measureText(labelText).width;
      const pillW = textW + 30;
      const pillH = 26;
      const px = 14;
      const py = h - bottomOffset - pillH;
      this.drawRoundedRect(ctx, px, py, pillW, pillH, 13);
      ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px + 12, py + pillH / 2, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, px + 21, py + pillH / 2 + 0.5);
    }

    // Member count badge in the right corner (bottom-right avoids Chrome's top-right PiP hover buttons)
    const memberCount = Math.max(0, this.snapshot.participantCount || 0);
    if (memberCount > 0) {
      const countText = `${memberCount}`;
      ctx.font = '700 13px ui-monospace, system-ui, -apple-system, sans-serif';
      const textW = ctx.measureText(countText).width;
      const pillW = Math.max(46, textW + 32);
      const pillH = 26;
      const px = w - 14 - pillW;
      const py = h - bottomOffset - pillH;

      this.drawRoundedRect(ctx, px, py, pillW, pillH, 13);
      ctx.fillStyle = 'rgba(9, 13, 22, 0.8)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const iconCx = px + 14;
      const iconCy = py + pillH / 2;
      ctx.fillStyle = '#93c5fd';
      ctx.beginPath();
      ctx.arc(iconCx, iconCy - 3.2, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(iconCx, iconCy + 5.2, 5.2, Math.PI * 1.12, Math.PI * 1.88);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(countText, px + 24, py + pillH / 2 + 0.5);
    }

    // Subtle hint strictly while in Android Fullscreen-to-PiP staging view
    if (this.activeMode === 'fullscreen') {
      ctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
      ctx.fillRect(0, h - 46, w, 46);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        'Press Home or switch apps to float over any app · Tap to return',
        w / 2,
        h - 23
      );
    }
  };

  private startRenderLoop(intervalMs = 50) {
    if (this.destroyed) return;
    if (this.stopTickerFn && this.renderIntervalMs === intervalMs) return;
    this.stopRenderLoop();
    this.renderIntervalMs = intervalMs;
    this.drawFrame();
    this.stopTickerFn = createBackgroundTicker(this.drawFrame, intervalMs);
  }

  private stopRenderLoop() {
    if (this.stopTickerFn) {
      this.stopTickerFn();
      this.stopTickerFn = null;
    }
    this.renderIntervalMs = 0;
  }

  private updateDocumentPipUi() {
    const win = this.docPipWindow;
    if (!win || win.closed) return;
    const doc = win.document;

    doc.title = `Meet-Up · ${this.snapshot.meetingTitle}`;

    const isPresenting = Boolean(this.snapshot.isPresenting);
    const hasLiveStream = Boolean(this.getStreamVideoSignature(this.snapshot.activeStream));

    const stageEl = doc.getElementById('mu-pip-stage');
    if (stageEl) {
      stageEl.style.background = isPresenting
        ? '#050811'
        : 'radial-gradient(circle at 50% 45%,#13203d,#090d16 78%)';
    }

    const labelEl = doc.getElementById('mu-pip-label');
    if (labelEl) labelEl.textContent = this.snapshot.activeLabel;

    const membersBadge = doc.getElementById('mu-pip-members');
    const membersCountEl = doc.getElementById('mu-pip-members-count');
    if (membersBadge && membersCountEl) {
      const count = Math.max(0, this.snapshot.participantCount || 0);
      membersBadge.style.display = count > 0 ? 'inline-flex' : 'none';
      membersCountEl.textContent = String(count);
    }

    const presentingBadge = doc.getElementById('mu-pip-presenting');
    if (presentingBadge) {
      presentingBadge.style.display = isPresenting ? 'inline-flex' : 'none';
    }

    const avatarEl = doc.getElementById('mu-pip-avatar');
    const videoEl = this.docPipVideoEl;
    if (avatarEl && videoEl) {
      if (hasLiveStream) {
        videoEl.style.display = 'block';
        videoEl.style.objectFit = isPresenting ? 'contain' : 'cover';
        videoEl.style.transform = !isPresenting && this.snapshot.mirror ? 'scaleX(-1)' : 'none';
        avatarEl.style.display = 'none';
      } else {
        videoEl.style.display = 'none';
        avatarEl.style.display = 'flex';
        const initialsEl = doc.getElementById('mu-pip-initials');
        if (initialsEl) {
          initialsEl.textContent =
            (this.snapshot.activeLabel || 'M')
              .split(/\s+/)
              .map((p) => p[0] || '')
              .join('')
              .slice(0, 2)
              .toUpperCase() || 'M';
        }
      }
    }

    const micBtn = doc.getElementById('mu-pip-mic');
    if (micBtn) {
      micBtn.innerHTML = this.snapshot.micEnabled ? MIC_ON_SVG : MIC_OFF_SVG;
      micBtn.title = this.snapshot.micEnabled ? 'Mute microphone' : 'Unmute microphone';
      micBtn.setAttribute('aria-label', micBtn.title);
      micBtn.style.background = this.snapshot.micEnabled ? 'rgba(255,255,255,0.14)' : '#ef4444';
    }

    const camBtn = doc.getElementById('mu-pip-cam');
    if (camBtn) {
      camBtn.innerHTML = this.snapshot.cameraEnabled ? CAM_ON_SVG : CAM_OFF_SVG;
      camBtn.title = this.snapshot.cameraEnabled ? 'Turn camera off' : 'Turn camera on';
      camBtn.setAttribute('aria-label', camBtn.title);
      camBtn.style.background = this.snapshot.cameraEnabled ? 'rgba(255,255,255,0.14)' : '#ef4444';
    }
  }

  public async open(
    options: boolean | { preferDocumentPip?: boolean; fromAutoTrigger?: boolean } = true
  ): Promise<CallPipMode | null> {
    if (this.destroyed || this.opening) return this.activeMode;

    const preferDocumentPip =
      typeof options === 'boolean' ? options : options.preferDocumentPip !== false;
    const fromAutoTrigger = typeof options === 'boolean' ? false : Boolean(options.fromAutoTrigger);

    this.opening = true;
    try {
      // 1. Desktop interactive Document Picture-in-Picture (invoked FIRST to preserve user gesture)
      const docPip = preferDocumentPip && !isMobileBrowser() ? getDocumentPipApi() : null;
      if (docPip) {
        try {
          if (this.docPipWindow && !this.docPipWindow.closed) {
            this.docPipWindow.focus();
            return 'document';
          }
          const pipWin = await docPip.requestWindow({ width: 360, height: 268 });
          this.docPipWindow = pipWin;
          this.activeMode = 'document';

          const doc = pipWin.document;
          doc.title = `Meet-Up · ${this.snapshot.meetingTitle}`;
          doc.body.style.margin = '0';
          doc.body.style.background = '#090d16';
          doc.body.style.color = '#ffffff';
          doc.body.style.fontFamily =
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          doc.body.style.display = 'flex';
          doc.body.style.flexDirection = 'column';
          doc.body.style.height = '100vh';
          doc.body.style.overflow = 'hidden';

          doc.body.innerHTML = `
            <div id="mu-pip-stage" style="position:relative;flex:1;background:radial-gradient(circle at 50% 45%,#13203d,#090d16 78%);display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;" title="Double-click to return to call">
              <video id="mu-pip-video" autoplay muted playsinline style="width:100%;height:100%;object-fit:cover;display:none;"></video>
              <div id="mu-pip-avatar" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:12px;">
                <div id="mu-pip-initials" style="width:62px;height:62px;border-radius:999px;background:#2563eb;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#ffffff;"></div>
                <span id="mu-pip-label" style="font-size:13px;color:#cbd5e1;font-weight:600;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
              </div>
              <div style="position:absolute;top:8px;left:8px;display:flex;align-items:center;gap:6px;">
                <button id="mu-pip-return" type="button" title="Return to full meeting" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;background:rgba(15,23,42,0.86);border:1px solid rgba(255,255,255,0.18);font-size:11px;font-weight:600;color:#e2e8f0;cursor:pointer;">
                  <span>Back to call</span>
                </button>
                <div id="mu-pip-presenting" style="display:none;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;background:rgba(9,13,22,0.78);border:1px solid rgba(255,255,255,0.14);font-size:11px;font-weight:600;color:#f8fafc;pointer-events:none;">
                  <span style="width:6px;height:6px;border-radius:999px;background:#10b981;"></span>
                  <span>Presenting</span>
                </div>
              </div>
              <div id="mu-pip-members" style="position:absolute;top:8px;right:8px;display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;background:rgba(9,13,22,0.78);border:1px solid rgba(255,255,255,0.16);font-size:11px;font-weight:700;color:#ffffff;font-variant-numeric:tabular-nums;pointer-events:none;">
                <span style="color:#93c5fd;display:inline-flex;align-items:center;">${USERS_SVG}</span>
                <span id="mu-pip-members-count">1</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 14px;background:#0b1326;border-top:1px solid rgba(255,255,255,0.08);">
              <button id="mu-pip-mic" type="button" style="width:40px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;"></button>
              <button id="mu-pip-leave" type="button" title="Leave call" aria-label="Leave call" style="width:46px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;background:#ef4444;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;">${HANGUP_SVG}</button>
              <button id="mu-pip-cam" type="button" style="width:40px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;"></button>
            </div>
          `;

          const pipVideoEl = doc.getElementById('mu-pip-video') as HTMLVideoElement | null;
          if (pipVideoEl) {
            pipVideoEl.muted = true;
            pipVideoEl.playsInline = true;
            pipVideoEl.autoplay = true;
            pipVideoEl.addEventListener('loadedmetadata', () => {
              pipVideoEl.play().catch(() => {});
            });
          }
          this.docPipVideoEl = pipVideoEl;
          this.syncSourceVideo();
          this.updateDocumentPipUi();

          const returnToCall = () => {
            window.focus();
            this.actions.onReturnToTab();
            void this.close();
          };
          doc.getElementById('mu-pip-return')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            returnToCall();
          });
          doc.getElementById('mu-pip-stage')?.addEventListener('dblclick', returnToCall);
          doc.getElementById('mu-pip-mic')?.addEventListener('click', () => {
            this.actions.onToggleMic();
          });
          doc.getElementById('mu-pip-cam')?.addEventListener('click', () => {
            this.actions.onToggleCamera();
          });
          doc.getElementById('mu-pip-leave')?.addEventListener('click', () => {
            void this.close();
            this.actions.onLeaveCall();
          });

          pipWin.addEventListener('pagehide', () => {
            this.docPipWindow = null;
            this.docPipVideoEl = null;
            if (this.activeMode === 'document') {
              this.activeMode = null;
              this.onStateChange(false, null);
            }
          });

          this.onStateChange(true, 'document', { viaBackground: fromAutoTrigger });
          return 'document';
        } catch {
          // Fall through immediately to pre-warmed Standard Video PiP
        }
      }

      // 2. Standard HTML5 Video PiP (Desktop iframe fallback, Desktop Safari/Edge/Chrome, Android Chrome/Edge)
      const video = this.ensureCanvasElements();
      if (!video) return null;

      if (!fromAutoTrigger) {
        this.gestureUnlocked = true;
        this.attachInfrasonicAudioKeepalive();
      }
      this.startRenderLoop(50);
      this.drawFrame();

      if (this.gestureUnlocked && this.keepaliveAudioTrack) {
        video.muted = false;
      }

      if (video.paused || video.readyState < 2) {
        await video.play().catch(() => {
          video.muted = true;
          return video.play().catch(() => {});
        });
      }

      // Wait briefly for canvas stream metadata so requestPictureInPicture never throws InvalidStateError
      await waitForVideoMetadata(video, 1200);

      if (supportsStandardVideoPip()) {
        try {
          if (document.pictureInPictureElement !== video) {
            await video.requestPictureInPicture();
          }
          this.activeMode = 'video';
          this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
          return 'video';
        } catch {
          // Retry once with muted video in case browser rejected audible keepalive track
          try {
            video.muted = true;
            await video.play().catch(() => {});
            await waitForVideoMetadata(video, 600);
            if (document.pictureInPictureElement !== video) {
              await video.requestPictureInPicture();
            }
            this.activeMode = 'video';
            this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
            return 'video';
          } catch {
            // Try iOS WebKit PiP below or return null for clean in-app floating pop-up
          }
        }
      }

      // 3. iOS Safari WebKit Picture-in-Picture (floating window over Home & all iOS apps)
      if (supportsWebKitVideoPip(video) && typeof video.webkitSetPresentationMode === 'function') {
        try {
          if (video.webkitPresentationMode !== 'picture-in-picture') {
            video.webkitSetPresentationMode('picture-in-picture');
          }
          this.activeMode = 'video';
          this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
          return 'video';
        } catch {
          // If iOS Safari rejects canvas.captureStream(), try direct live MediaStream video element
        }
      }

      if (isIOSBrowser() && this.snapshot.activeStream) {
        const directVideo = this.ensureDirectIosVideo();
        if (directVideo && typeof directVideo.webkitSetPresentationMode === 'function') {
          try {
            if (directVideo.srcObject !== this.snapshot.activeStream) {
              directVideo.srcObject = this.snapshot.activeStream;
            }
            if (directVideo.paused) {
              await directVideo.play().catch(() => {});
            }
            await waitForVideoMetadata(directVideo, 800);
            if (directVideo.webkitPresentationMode !== 'picture-in-picture') {
              directVideo.webkitSetPresentationMode('picture-in-picture');
            }
            this.activeMode = 'video';
            this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
            return 'video';
          } catch {
            // Ignore if blocked without gesture
          }
        }
      }

      this.startRenderLoop(this.getIdleRenderIntervalMs());
      return null;
    } finally {
      this.opening = false;
    }
  }

  public async close() {
    if (this.docPipWindow && !this.docPipWindow.closed) {
      try {
        this.docPipWindow.close();
      } catch {
        // Ignore close error
      }
    }
    this.docPipWindow = null;
    this.docPipVideoEl = null;

    if (typeof document !== 'undefined' && document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => {});
    }

    for (const vid of [this.pipVideo, this.directIosVideo]) {
      if (
        vid &&
        vid.webkitPresentationMode === 'picture-in-picture' &&
        typeof vid.webkitSetPresentationMode === 'function'
      ) {
        try {
          vid.webkitSetPresentationMode('inline');
        } catch {
          // Ignore
        }
      }
    }

    if (typeof document !== 'undefined') {
      const fsEl =
        document.fullscreenElement ||
        (document as unknown as { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      if (fsEl && fsEl === this.pipVideo) {
        await document.exitFullscreen?.().catch(() => {});
        this.applyFullscreenVideoStyles(false);
      }
    }

    if (!this.destroyed) {
      this.startRenderLoop(this.getIdleRenderIntervalMs());
    } else {
      this.stopRenderLoop();
    }

    if (this.activeMode !== null) {
      this.activeMode = null;
      this.onStateChange(false, null);
    }
  }

  public destroy() {
    this.destroyed = true;
    this.stopRenderLoop();
    this.clearMediaSession();
    if (typeof document !== 'undefined') {
      document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', this.handleFullscreenChange);
    }
    void this.close();
    if (this.keepaliveAudioTrack) {
      try {
        this.keepaliveAudioTrack.stop();
      } catch {
        // Ignore
      }
      this.keepaliveAudioTrack = null;
    }
    if (this.keepaliveAudioCtx) {
      this.keepaliveAudioCtx.close().catch(() => {});
      this.keepaliveAudioCtx = null;
    }
    if (this.pipVideo) {
      this.pipVideo.srcObject = null;
      this.pipVideo.remove();
      this.pipVideo = null;
    }
    if (this.directIosVideo) {
      this.directIosVideo.srcObject = null;
      this.directIosVideo.remove();
      this.directIosVideo = null;
    }
    if (this.sourceVideo) {
      this.sourceVideo.srcObject = null;
      this.sourceVideo.remove();
      this.sourceVideo = null;
    }
    this.canvas = null;
    this.ctx = null;
  }
}
