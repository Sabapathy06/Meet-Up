export interface CallPipSnapshot {
  meetingTitle: string;
  meetingCode: string;
  participantCount: number;
  micEnabled: boolean;
  cameraEnabled: boolean;
  activeLabel: string;
  activeStream: MediaStream | null;
  mirror: boolean;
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
  const api = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureAPI })
    .documentPictureInPicture;
  if (api && typeof api.requestWindow === 'function') {
    return api;
  }
  return null;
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
  return Boolean(getDocumentPipApi() || isVideoPipSupported() || isAndroidBrowser());
}

const MIC_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
const MIC_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" x2="22" y1="2" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
const CAM_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>`;
const CAM_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196"/><path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2"/><path d="m2 2 20 20"/></svg>`;
const HANGUP_SVG = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="22" x2="2" y1="2" y2="22"/></svg>`;

/**
 * Manages a live Picture-in-Picture pop-up window for an active Meet-Up call on Desktop & Mobile.
 * - Desktop: Prefers interactive Document PiP with clean bottom-only controls (Mute, Decline, Camera),
 *   falling back to pre-warmed uncluttered Video PiP with MediaSession conferencing controls.
 * - Mobile (iOS Safari & Android Chrome): Pre-primes a 320x180 Canvas-composited <video autoPictureInPicture>
 *   with a 0-gain silent audio keepalive track + MediaSession handlers so leaving the browser/app enters
 *   system-wide over-screen PiP, plus native WebKit PiP on iOS and Android fullscreen-to-OS-PiP when tapped.
 */
export class CallPipManager {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private pipVideo: ExtendedHTMLVideoElement | null = null;
  private sourceVideo: HTMLVideoElement | null = null;
  private currentSourceStreamId: string | null = null;
  private keepaliveAudioCtx: AudioContext | null = null;
  private keepaliveAudioTrack: MediaStreamTrack | null = null;
  private renderTimer: number | null = null;
  private renderIntervalMs = 1000;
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

  /**
   * Pre-primes the Canvas stream, <video autoPictureInPicture>, silent audio keepalive track,
   * and MediaSession handlers so automatic PiP on tab/app switch has readyState >= 2 immediately.
   */
  public warmUp(autoPipEnabled = this.autoPipEnabled, fromUserGesture = false) {
    if (this.destroyed || typeof document === 'undefined') return;
    this.autoPipEnabled = autoPipEnabled;
    const video = this.ensureCanvasElements();
    if (!video) return;

    this.setAutoPipEnabled(autoPipEnabled);
    this.startRenderLoop(this.activeMode === 'video' || this.activeMode === 'fullscreen' ? 50 : 1000);

    if (fromUserGesture) {
      this.gestureUnlocked = true;
      this.attachSilentAudioKeepalive();
    }

    if (video.paused) {
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(() => {});
      });
    } else if (this.gestureUnlocked && this.keepaliveAudioTrack && video.muted) {
      // Unmute strictly when our 0-gain silent track is the only audio track on pipVideo
      // so Android Chrome, Desktop Chrome, and iOS Safari treat this as an active media session.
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
      this.startRenderLoop(1000);
      this.onStateChange(false, null);
    }
  };

  private applyFullscreenVideoStyles(isFs: boolean) {
    if (!this.pipVideo) return;
    if (isFs) {
      this.pipVideo.style.width = '100vw';
      this.pipVideo.style.height = '100vh';
      this.pipVideo.style.opacity = '1';
      this.pipVideo.style.pointerEvents = 'auto';
      this.pipVideo.style.zIndex = '99999';
      this.pipVideo.style.background = '#090d16';
      this.pipVideo.style.objectFit = 'contain';
    } else {
      // Keep non-trivial 320x180 dimensions with non-zero opacity behind the app so
      // Android Chrome and iOS Safari allow OS-level PiP even when the camera is off.
      this.pipVideo.style.width = '320px';
      this.pipVideo.style.height = '180px';
      this.pipVideo.style.opacity = '0.01';
      this.pipVideo.style.pointerEvents = 'none';
      this.pipVideo.style.zIndex = '-1';
      this.pipVideo.style.background = 'transparent';
      this.pipVideo.style.objectFit = 'cover';
    }
  }

  private attachSilentAudioKeepalive() {
    if (this.destroyed || typeof window === 'undefined' || !this.pipVideo) return;
    try {
      if (!this.keepaliveAudioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        // Strictly silent (0 gain) — zero audible output, keeps OS MediaSession active on mobile
        gain.gain.value = 0;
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
    const actions = ['enterpictureinpicture', 'togglemicrophone', 'togglecamera', 'hangup'];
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
      this.sourceVideo = document.createElement('video');
      this.sourceVideo.muted = true;
      this.sourceVideo.playsInline = true;
      this.sourceVideo.autoplay = true;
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
      video.style.top = '0';
      video.style.left = '0';
      document.body.appendChild(video);
      this.pipVideo = video;
      this.applyFullscreenVideoStyles(false);

      // Tapping pipVideo while in Android Fullscreen-to-PiP mode exits fullscreen cleanly back to Meet-Up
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
          this.startRenderLoop(1000);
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
          this.startRenderLoop(1000);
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

  private syncSourceVideo() {
    const stream = this.snapshot.activeStream;
    const nextId = stream ? stream.id : null;
    if (this.sourceVideo && this.currentSourceStreamId !== nextId) {
      this.currentSourceStreamId = nextId;
      this.sourceVideo.srcObject = stream;
      if (stream) {
        this.sourceVideo.play().catch(() => {});
      }
    }
    if (this.docPipVideoEl) {
      if (stream && this.docPipVideoEl.srcObject !== stream) {
        this.docPipVideoEl.srcObject = stream;
        this.docPipVideoEl.play().catch(() => {});
      } else if (!stream && this.docPipVideoEl.srcObject) {
        this.docPipVideoEl.srcObject = null;
      }
      this.docPipVideoEl.style.transform = this.snapshot.mirror ? 'scaleX(-1)' : 'none';
    }
  }

  private drawFrame = () => {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    const grad = ctx.createRadialGradient(w / 2, h / 2, 24, w / 2, h / 2, Math.max(w, h) * 0.72);
    grad.addColorStop(0, '#13203d');
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const hasLiveVideo =
      this.sourceVideo &&
      this.snapshot.activeStream &&
      this.sourceVideo.readyState >= 2 &&
      this.sourceVideo.videoWidth > 0;

    if (hasLiveVideo && this.sourceVideo) {
      const vw = this.sourceVideo.videoWidth;
      const vh = this.sourceVideo.videoHeight;
      const scale = Math.max(w / vw, h / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;

      ctx.save();
      if (this.snapshot.mirror) {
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

    // Subtle hint strictly while in Android Fullscreen-to-PiP staging view
    if (this.activeMode === 'fullscreen') {
      ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
      ctx.fillRect(0, h - 44, w, 44);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        'Go Home or switch apps to float over any app · Tap to return',
        w / 2,
        h - 22
      );
    }
  };

  private startRenderLoop(intervalMs = 50) {
    if (this.destroyed) return;
    if (this.renderTimer !== null && this.renderIntervalMs === intervalMs) return;
    this.stopRenderLoop();
    this.renderIntervalMs = intervalMs;
    this.drawFrame();
    this.renderTimer = window.setInterval(this.drawFrame, intervalMs);
  }

  private stopRenderLoop() {
    if (this.renderTimer !== null) {
      window.clearInterval(this.renderTimer);
      this.renderTimer = null;
    }
  }

  private updateDocumentPipUi() {
    const win = this.docPipWindow;
    if (!win || win.closed) return;
    const doc = win.document;

    doc.title = `Meet-Up · ${this.snapshot.meetingTitle}`;

    const labelEl = doc.getElementById('mu-pip-label');
    if (labelEl) labelEl.textContent = this.snapshot.activeLabel;

    const avatarEl = doc.getElementById('mu-pip-avatar');
    const videoEl = this.docPipVideoEl;
    if (avatarEl && videoEl) {
      if (this.snapshot.activeStream) {
        videoEl.style.display = 'block';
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
      // 1. Desktop interactive Document Picture-in-Picture (clean bottom-only controls: Mute, Decline, Camera)
      const docPip = preferDocumentPip && !isMobileBrowser() ? getDocumentPipApi() : null;
      if (docPip) {
        try {
          if (this.docPipWindow && !this.docPipWindow.closed) {
            this.docPipWindow.focus();
            return 'document';
          }
          const pipWin = await docPip.requestWindow({ width: 340, height: 248 });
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
            </div>
            <div style="display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 14px;background:#0b1326;border-top:1px solid rgba(255,255,255,0.08);">
              <button id="mu-pip-mic" type="button" style="width:40px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;"></button>
              <button id="mu-pip-leave" type="button" title="Decline / Leave call" aria-label="Leave call" style="width:46px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;background:#ef4444;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;">${HANGUP_SVG}</button>
              <button id="mu-pip-cam" type="button" style="width:40px;height:40px;border:none;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#ffffff;cursor:pointer;transition:transform 0.12s ease,opacity 0.15s ease;"></button>
            </div>
          `;

          this.docPipVideoEl = doc.getElementById('mu-pip-video') as HTMLVideoElement | null;
          this.syncSourceVideo();
          this.updateDocumentPipUi();

          doc.getElementById('mu-pip-stage')?.addEventListener('dblclick', () => {
            window.focus();
            this.actions.onReturnToTab();
            void this.close();
          });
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
          // Fall through immediately to pre-warmed Video PiP
        }
      }

      // 2. Standard HTML5 Video PiP (Desktop iframe fallback, Desktop Safari/Edge/Chrome, supported Android browsers)
      const video = this.ensureCanvasElements();
      if (!video) return null;

      this.startRenderLoop(50);

      // Only await play() if paused or lacking metadata; otherwise request PiP synchronously
      // to preserve Chrome/Safari's transient activation token!
      if (video.paused || video.readyState < 2) {
        await video.play().catch(() => {
          video.muted = true;
          return video.play().catch(() => {});
        });
      }

      if (supportsStandardVideoPip()) {
        try {
          if (document.pictureInPictureElement !== video) {
            await video.requestPictureInPicture();
          }
          this.activeMode = 'video';
          this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
          return 'video';
        } catch {
          // Try iOS WebKit PiP or Android fullscreen-to-OS-PiP below
        }
      }

      // 3. iOS Safari WebKit Picture-in-Picture (true over-screen floating window across all iOS apps)
      if (supportsWebKitVideoPip(video) && typeof video.webkitSetPresentationMode === 'function') {
        try {
          if (video.webkitPresentationMode !== 'picture-in-picture') {
            video.webkitSetPresentationMode('picture-in-picture');
          }
          this.activeMode = 'video';
          this.onStateChange(true, 'video', { viaBackground: fromAutoTrigger });
          return 'video';
        } catch {
          // Unsupported or blocked without gesture
        }
      }

      // 4. Android Chrome over-screen OS PiP via native video fullscreen (Android shrinks fullscreen playing
      //    <video> into a system-wide floating PiP overlay over ANY app when the user goes Home or switches apps)
      if (isAndroidBrowser() && !fromAutoTrigger) {
        try {
          this.applyFullscreenVideoStyles(true);
          if (typeof video.requestFullscreen === 'function') {
            await video.requestFullscreen();
            this.activeMode = 'fullscreen';
            this.onStateChange(true, 'fullscreen', { viaBackground: false });
            return 'fullscreen';
          }
          if (typeof video.webkitRequestFullscreen === 'function') {
            await Promise.resolve(video.webkitRequestFullscreen());
            this.activeMode = 'fullscreen';
            this.onStateChange(true, 'fullscreen', { viaBackground: false });
            return 'fullscreen';
          }
        } catch {
          this.applyFullscreenVideoStyles(false);
        }
      }

      this.startRenderLoop(1000);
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

    if (
      this.pipVideo &&
      this.pipVideo.webkitPresentationMode === 'picture-in-picture' &&
      typeof this.pipVideo.webkitSetPresentationMode === 'function'
    ) {
      try {
        this.pipVideo.webkitSetPresentationMode('inline');
      } catch {
        // Ignore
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
      this.startRenderLoop(1000);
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
    if (this.sourceVideo) {
      this.sourceVideo.srcObject = null;
      this.sourceVideo = null;
    }
    this.canvas = null;
    this.ctx = null;
  }
}
