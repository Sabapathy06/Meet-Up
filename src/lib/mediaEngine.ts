import {
  AudioPresets,
  ConnectionQuality,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  TrackEvent,
  type LocalVideoTrack,
  type TrackPublishOptions,
} from 'livekit-client';
import type {
  ConnectionQualityLevel,
  EffectsQualityMode,
  PresenterMode,
  VisualEffectsConfig,
  VisualEffectsStatus,
} from '../types/connectmeet';
import { sendWebRtcSignal, subscribeIncomingWebRtcSignals } from './roomRealtime';
import { getQualityModeOption, isVisualEffectsActive } from './visualEffectsCatalog';
import { MeetUpLiveKitVideoProcessor } from './visualEffectsEngine';

export interface MediaDevicesSnapshot {
  cameras: MediaDeviceInfo[];
  microphones: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
}

export type ScreenSharePlatform =
  | 'android'
  | 'ios'
  | 'ipados'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'unknown';

export type ScreenShareFormFactor = 'phone' | 'tablet' | 'desktop';

export type ScreenShareBrowser =
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'safari'
  | 'samsung'
  | 'opera'
  | 'webview'
  | 'other';

export interface ScreenShareCapabilities {
  platform: ScreenSharePlatform;
  formFactor: ScreenShareFormFactor;
  browser: ScreenShareBrowser;
  isMobile: boolean;
  isSecureContext: boolean;
  isEmbeddedFrame: boolean;
  hasGetDisplayMedia: boolean;
  canCaptureScreen: boolean;
  supportsAudioCapture: boolean;
  audioGuidance: string;
  platformLabel: string;
  unsupportedReason: string | null;
  guidance: string[];
}

export interface ScreenShareCaptureResult {
  stream: MediaStream | null;
  hasAudio: boolean;
  error: string | null;
  cancelled: boolean;
  audioUnsupportedNote?: string | null;
}

export interface PublishedScreenShareHandle {
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
}

export interface RemoteStreamEntry {
  userId: string;
  stream: MediaStream;
  isScreenShare: boolean;
}

export interface RemoteScreenAudioEntry {
  userId: string;
  stream: MediaStream;
  trackId: string;
}

export interface LiveKitRemoteParticipant {
  userId: string;
  displayName: string;
  isFounder?: boolean;
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  connectionQuality?: ConnectionQualityLevel | null;
  joinedAt: number;
}

export async function enumerateMediaDevices(): Promise<MediaDevicesSnapshot> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], microphones: [], speakers: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: devices.filter((d) => d.kind === 'videoinput'),
    microphones: devices.filter((d) => d.kind === 'audioinput'),
    speakers: devices.filter((d) => d.kind === 'audiooutput'),
  };
}

export async function acquireLocalMedia(opts: {
  video: boolean;
  audio: boolean;
  cameraDeviceId?: string;
  micDeviceId?: string;
  qualityMode?: EffectsQualityMode;
}): Promise<{ stream: MediaStream | null; error: string | null }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      stream: null,
      error: 'Camera and microphone access requires a secure browser context (HTTPS or localhost).',
    };
  }
  if (!opts.video && !opts.audio) {
    return { stream: null, error: null };
  }

  const preset = getQualityModeOption(opts.qualityMode);
  const audioConstraints: boolean | MediaTrackConstraints = opts.audio
    ? opts.micDeviceId && opts.micDeviceId !== 'default'
      ? {
          deviceId: { ideal: opts.micDeviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }
      : { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    : false;

  const videoConstraints: boolean | MediaTrackConstraints = opts.video
    ? {
        ...(opts.cameraDeviceId && opts.cameraDeviceId !== 'default'
          ? { deviceId: { ideal: opts.cameraDeviceId } }
          : {}),
        width: { ideal: preset.maxWidth },
        height: { ideal: preset.maxHeight },
        frameRate: { ideal: preset.targetFps, max: 30 },
      }
    : false;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: audioConstraints,
    });
    return { stream, error: null };
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name || '';
    if (opts.video && (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError')) {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          video:
            opts.cameraDeviceId && opts.cameraDeviceId !== 'default'
              ? { deviceId: { ideal: opts.cameraDeviceId } }
              : true,
          audio: audioConstraints,
        });
        return { stream: fallbackStream, error: null };
      } catch {
        // Fall through to standard error handling
      }
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        stream: null,
        error: 'Camera or microphone permission was denied. Allow access in your browser address bar and retry.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        stream: null,
        error: 'No camera or microphone hardware was detected on this device.',
      };
    }
    return {
      stream: null,
      error: err instanceof Error ? err.message : 'Unable to access camera or microphone.',
    };
  }
}

/**
 * Dynamically apply a participant's chosen camera processing quality (360p through 2160p 4K)
 * to the active LiveKit or WebRTC camera track without disconnecting the call.
 */
export async function applyCameraQualityConstraints(
  room: Room | null,
  fallbackStream: MediaStream | null,
  qualityMode: EffectsQualityMode,
  cameraDeviceId?: string
): Promise<void> {
  const preset = getQualityModeOption(qualityMode);

  if (room) {
    const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const camTrack = camPub?.track as LocalVideoTrack | undefined;
    if (camTrack && room.localParticipant.isCameraEnabled) {
      try {
        await camTrack.mediaStreamTrack.applyConstraints({
          width: { ideal: preset.maxWidth },
          height: { ideal: preset.maxHeight },
          frameRate: { ideal: preset.targetFps, max: 30 },
        });
      } catch {
        try {
          await camTrack.restartTrack({
            ...(cameraDeviceId && cameraDeviceId !== 'default'
              ? { deviceId: cameraDeviceId }
              : {}),
            resolution: {
              width: preset.maxWidth,
              height: preset.maxHeight,
              frameRate: preset.targetFps,
            },
          });
        } catch {
          // Hardware camera stays at its highest supported resolution
        }
      }
      // Adjust RTP sender maxBitrate for crisp 1080p/1440p/2160p delivery
      try {
        const sender = (camTrack as unknown as { sender?: RTCRtpSender }).sender;
        if (sender && typeof sender.getParameters === 'function') {
          const params = sender.getParameters();
          if (params.encodings && params.encodings.length > 0) {
            params.encodings[0].maxBitrate = preset.maxBitrate;
            params.encodings[0].maxFramerate = preset.targetFps;
            await sender.setParameters(params);
          }
        }
      } catch {
        // Ignore browser-managed sender encoding errors
      }
    }
    return;
  }

  const videoTrack = fallbackStream?.getVideoTracks().find((t) => t.readyState === 'live');
  if (videoTrack) {
    try {
      await videoTrack.applyConstraints({
        width: { ideal: preset.maxWidth },
        height: { ideal: preset.maxHeight },
        frameRate: { ideal: preset.targetFps, max: 30 },
      });
    } catch {
      // Camera stays at its best supported resolution
    }
  }
}

function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const sw = window.screen?.width || window.innerWidth || 0;
  const sh = window.screen?.height || window.innerHeight || 0;
  return sh > sw;
}

function getScreenVideoConstraints(
  mode: PresenterMode,
  degraded = false,
  mobile = isMobileBrowser()
): MediaTrackConstraints {
  if (mobile) {
    // Respect natural portrait or landscape mobile screen geometry so portrait phones are never clipped or overconstrained
    const portrait = isPortraitViewport();
    const longEdge = degraded ? (mode === 'video' ? 960 : 1080) : mode === 'video' ? 1280 : 1440;
    const shortEdge = degraded ? (mode === 'video' ? 540 : 608) : mode === 'video' ? 720 : 810;
    const maxFps = degraded ? (mode === 'video' ? 15 : 8) : mode === 'video' ? 24 : 15;
    const idealFps = degraded ? (mode === 'video' ? 12 : 6) : mode === 'video' ? 20 : 12;

    return {
      width: portrait ? { ideal: shortEdge, max: 1440 } : { ideal: longEdge, max: 1920 },
      height: portrait ? { ideal: longEdge, max: 2560 } : { ideal: shortEdge, max: 1440 },
      frameRate: { ideal: idealFps, max: maxFps },
    };
  }

  if (degraded) {
    return mode === 'video'
      ? {
          width: { ideal: 960, max: 1280 },
          height: { ideal: 540, max: 720 },
          frameRate: { ideal: 15, max: 18 },
        }
      : {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 8, max: 10 },
        };
  }

  return mode === 'video'
    ? {
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 },
      }
    : {
        width: { ideal: 1920, max: 1920 },
        height: { ideal: 1080, max: 1080 },
        frameRate: { ideal: 15, max: 20 },
      };
}

export function applyTrackContentHint(videoTrack: MediaStreamTrack | undefined, mode: PresenterMode) {
  if (!videoTrack) return;
  try {
    if ('contentHint' in videoTrack) {
      videoTrack.contentHint = mode === 'video' ? 'motion' : 'detail';
    }
  } catch {
    // Some browsers expose contentHint read-only or unsupported
  }
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ requests desktop Safari UA ("Macintosh") with multi-touch support
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1) {
    return true;
  }
  return false;
}

/**
 * Accurately detects real OS, form factor, browser engine, HTTPS security context,
 * and native getDisplayMedia + screen audio capability.
 */
export function getScreenShareCapabilities(): ScreenShareCapabilities {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      platform: 'unknown',
      formFactor: 'desktop',
      browser: 'other',
      isMobile: false,
      isSecureContext: false,
      isEmbeddedFrame: false,
      hasGetDisplayMedia: false,
      canCaptureScreen: false,
      supportsAudioCapture: false,
      audioGuidance: 'Screen audio requires a supported desktop or Android browser.',
      platformLabel: 'Browser',
      unsupportedReason: 'Screen sharing is only available inside an active browser session.',
      guidance: ['Open MeetUp in a modern browser over HTTPS to present your screen.'],
    };
  }

  const ua = navigator.userAgent || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;
  const isIpadDesktopUa = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isIpad = /iPad/i.test(ua) || isIpadDesktopUa;
  const isIphoneOrIpod = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIpad;
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  const platform: ScreenSharePlatform = isAndroid
    ? 'android'
    : isIpad
      ? 'ipados'
      : isIphoneOrIpod
        ? 'ios'
        : isWindows
          ? 'windows'
          : isMac
            ? 'macos'
            : isLinux
              ? 'linux'
              : 'unknown';

  const isTabletAndroid = isAndroid && !/Mobile/i.test(ua);
  const formFactor: ScreenShareFormFactor =
    isIpad || isTabletAndroid
      ? 'tablet'
      : isAndroid || isIphoneOrIpod || /Mobile/i.test(ua)
        ? 'phone'
        : 'desktop';

  const isMobile = formFactor !== 'desktop';

  // Detect browser / in-app WebView accurately
  const isInAppWebView =
    /\bwv\b|; wv\)|FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter|Snapchat/i.test(ua) ||
    ((isIphoneOrIpod || isIpad) && !/Safari/i.test(ua) && /AppleWebKit/i.test(ua));
  const browser: ScreenShareBrowser = isInAppWebView
    ? 'webview'
    : /SamsungBrowser/i.test(ua)
      ? 'samsung'
      : /EdgA|EdgiOS|Edg\//i.test(ua)
        ? 'edge'
        : /OPR|Opera/i.test(ua)
          ? 'opera'
          : /Firefox|FxiOS/i.test(ua)
            ? 'firefox'
            : /Chrome|CriOS/i.test(ua)
              ? 'chrome'
              : /Safari/i.test(ua)
                ? 'safari'
                : 'other';

  const isSecureContext = Boolean(
    window.isSecureContext ||
      window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
  );

  let isEmbeddedFrame = false;
  try {
    isEmbeddedFrame = window.self !== window.top;
  } catch {
    isEmbeddedFrame = true;
  }

  const hasGetDisplayMedia = Boolean(
    navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );

  const canCaptureScreen = isSecureContext && hasGetDisplayMedia;

  // Audio capture during screen sharing varies significantly across OS & browsers
  const supportsAudioCapture =
    canCaptureScreen &&
    ((!isMobile && (browser === 'chrome' || browser === 'edge' || browser === 'opera')) ||
      (platform === 'android' && (browser === 'chrome' || browser === 'edge')));

  const platformLabel =
    platform === 'android'
      ? formFactor === 'tablet'
        ? 'Android Tablet'
        : 'Android Phone'
      : platform === 'ios'
        ? 'iPhone (iOS)'
        : platform === 'ipados'
          ? 'iPad (iPadOS)'
          : platform === 'windows'
            ? 'Windows Desktop'
            : platform === 'macos'
              ? 'macOS Desktop'
              : platform === 'linux'
                ? 'Linux Desktop'
                : 'Browser';

  const audioGuidance =
    platform === 'android'
      ? 'Android mobile browsers may only share screen video without system audio depending on your Android version. Your microphone stays active independently.'
      : browser === 'safari' || browser === 'firefox'
        ? 'This browser shares screen video only. System/tab audio capture is not supported here, while your microphone continues working normally.'
        : 'Select a browser tab or screen and enable "Share audio" in the browser picker to include presentation sound.';

  let unsupportedReason: string | null = null;
  const guidance: string[] = [];

  if (!isSecureContext) {
    unsupportedReason =
      'Screen sharing requires a secure HTTPS connection. This meeting is currently loaded over an insecure connection.';
    guidance.push('Open MeetUp using its HTTPS URL and rejoin the meeting.');
  } else if (!hasGetDisplayMedia) {
    if (platform === 'ios' || platform === 'ipados') {
      unsupportedReason = `${platformLabel} web browsers (including Safari, Chrome, and Edge on iOS/iPadOS) do not expose the browser screen-capture API (getDisplayMedia) needed to share your phone or iPad screen.`;
      guidance.push(
        'Full-device iPhone/iPad screen broadcasting requires a native iOS MeetUp app built with Apple ReplayKit Broadcast Upload Extension.'
      );
      guidance.push(
        'To share a live screen right now, join this MeetUp room from a Windows/Mac desktop browser or a supported Android Chrome browser.'
      );
      guidance.push(
        'All other meeting features (camera, microphone, chat, polls, whiteboard, and viewing shared screens) work normally on your device.'
      );
    } else if (platform === 'android') {
      if (browser === 'webview') {
        unsupportedReason =
          'This in-app browser does not support Android screen capture (getDisplayMedia).';
        guidance.push('Tap the menu icon and choose "Open in Chrome" to join MeetUp directly.');
        guidance.push(
          'Screen sharing on Android web requires a modern Chromium browser (Chrome 114+ or Microsoft Edge) or a native Android app using MediaProjection.'
        );
      } else {
        unsupportedReason =
          'Your current Android browser does not expose the browser screen-capture API (getDisplayMedia).';
        guidance.push(
          'Update Google Chrome or Microsoft Edge for Android to the latest version and rejoin MeetUp over HTTPS.'
        );
        guidance.push(
          'Note: Some Android browser builds restrict full-device screen sharing in web tabs; full-device capture across all Android devices requires a native MeetUp Android app using MediaProjection.'
        );
      }
    } else {
      unsupportedReason =
        'Your current browser does not support screen capture (navigator.mediaDevices.getDisplayMedia).';
      guidance.push(
        'Use the latest version of Chrome, Edge, Firefox, or desktop Safari over HTTPS to present your screen.'
      );
    }
  }

  return {
    platform,
    formFactor,
    browser,
    isMobile,
    isSecureContext,
    isEmbeddedFrame,
    hasGetDisplayMedia,
    canCaptureScreen,
    supportsAudioCapture,
    audioGuidance,
    platformLabel,
    unsupportedReason,
    guidance,
  };
}

export function isDisplayMediaSupported(): boolean {
  return getScreenShareCapabilities().canCaptureScreen;
}

/**
 * Mobile presentation alternative #1: Share Rear / Document Camera (whiteboard, desk, or screen).
 */
export async function acquireRearCameraShareStream(): Promise<ScreenShareCaptureResult> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      stream: null,
      hasAudio: false,
      error: 'Camera presentation requires a secure HTTPS browser context.',
      cancelled: false,
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 24, max: 30 },
      },
      audio: false,
    });
    const videoTrack = stream.getVideoTracks()[0];
    applyTrackContentHint(videoTrack, 'detail' === 'detail' ? 'slides' : 'video');
    return { stream, hasAudio: false, error: null, cancelled: false };
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        stream: null,
        hasAudio: false,
        error: 'Camera permission was denied. Allow camera access in your mobile browser and try again.',
        cancelled: false,
      };
    }
    return {
      stream: null,
      hasAudio: false,
      error: err instanceof Error ? err.message : 'Unable to start rear camera presentation.',
      cancelled: false,
    };
  }
}

/**
 * Mobile presentation alternative #2: Present selected images/slides from device gallery
 * onto a live 1280x720 canvas stream published directly as the meeting ScreenShare track.
 */
export class ImageDeckPresenter {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private slides: Array<{ name: string; img: HTMLImageElement; objectUrl: string }> = [];
  private currentIndex = 0;
  private stream: MediaStream | null = null;
  private keepAliveTimer = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1280;
    this.canvas.height = 720;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D unavailable for slide presentation.');
    }
    this.ctx = ctx;
  }

  async loadFiles(files: FileList | File[]): Promise<{ stream: MediaStream; count: number }> {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 25);
    if (list.length === 0) {
      throw new Error('Please choose at least one image file (JPG, PNG, or WebP) to present.');
    }

    const loaded: Array<{ name: string; img: HTMLImageElement; objectUrl: string }> = [];
    for (const file of list) {
      const objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode image "${file.name}".`));
        el.src = objectUrl;
      });
      loaded.push({ name: file.name, img, objectUrl });
    }

    this.slides = loaded;
    this.currentIndex = 0;
    this.renderCurrentSlide();

    const stream = this.canvas.captureStream(12);
    const videoTrack = stream.getVideoTracks()[0];
    applyTrackContentHint(videoTrack, 'slides');
    this.stream = stream;

    // Periodic gentle repaint ensures encoders keep delivering crisp keyframes to newly joined peers
    this.keepAliveTimer = window.setInterval(() => {
      this.renderCurrentSlide();
    }, 1000);

    return { stream, count: this.slides.length };
  }

  getSlideState(): { index: number; total: number; name: string } {
    const slide = this.slides[this.currentIndex];
    return {
      index: this.currentIndex,
      total: this.slides.length,
      name: slide?.name || '',
    };
  }

  nextSlide(): { index: number; total: number; name: string } {
    if (this.slides.length > 0) {
      this.currentIndex = (this.currentIndex + 1) % this.slides.length;
      this.renderCurrentSlide();
    }
    return this.getSlideState();
  }

  prevSlide(): { index: number; total: number; name: string } {
    if (this.slides.length > 0) {
      this.currentIndex = (this.currentIndex - 1 + this.slides.length) % this.slides.length;
      this.renderCurrentSlide();
    }
    return this.getSlideState();
  }

  private renderCurrentSlide() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = '#0b1326';
    ctx.fillRect(0, 0, W, H);

    const slide = this.slides[this.currentIndex];
    if (!slide) return;

    const iw = slide.img.naturalWidth || slide.img.width;
    const ih = slide.img.naturalHeight || slide.img.height;
    if (!iw || !ih) return;

    const scale = Math.min(W / iw, H / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;
    ctx.drawImage(slide.img, dx, dy, dw, dh);
  }

  destroy() {
    if (this.keepAliveTimer) {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    for (const s of this.slides) {
      URL.revokeObjectURL(s.objectUrl);
    }
    this.slides = [];
  }
}

/**
 * Capture screen video (and optional tab/system audio where supported) via getDisplayMedia
 * without disturbing the participant's active microphone or camera tracks.
 * Tailors capture constraints for mobile phones/tablets vs desktop browsers and falls back
 * cleanly to video-only when device audio capture is unsupported by the OS/browser.
 */
export async function acquireScreenShareStream(
  mode: PresenterMode = 'slides',
  options?: { includeAudio?: boolean }
): Promise<ScreenShareCaptureResult> {
  const caps = getScreenShareCapabilities();
  if (!caps.canCaptureScreen) {
    return {
      stream: null,
      hasAudio: false,
      error:
        caps.unsupportedReason ||
        'Screen sharing is not supported in this browser or requires HTTPS.',
      cancelled: false,
    };
  }

  const requestedAudio = options?.includeAudio !== false;
  const includeAudio = requestedAudio && caps.supportsAudioCapture;
  const videoConstraints = getScreenVideoConstraints(mode, false, caps.isMobile);

  // Mobile browsers reject desktop-only Chromium hints; pass clean mobile constraints first
  const primaryOptions: DisplayMediaStreamOptions & Record<string, unknown> = caps.isMobile
    ? {
        video: videoConstraints,
        audio: includeAudio,
      }
    : {
        video: videoConstraints,
        // Disable speech-only processing on tab/system audio so shared videos stay crisp and stereo
        audio: includeAudio
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            }
          : false,
        systemAudio: includeAudio ? 'include' : 'exclude',
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      };

  let stream: MediaStream;
  let fellBackToVideoOnly = false;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(primaryOptions);
  } catch (firstErr: unknown) {
    const firstName = (firstErr as { name?: string })?.name || '';
    // Retry with simpler constraints when browser rejects Chromium hints, resolution bounds, or audio capture
    if (
      firstName === 'TypeError' ||
      firstName === 'OverconstrainedError' ||
      firstName === 'NotSupportedError' ||
      firstName === 'NotFoundError'
    ) {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: includeAudio,
        });
      } catch (secondErr: unknown) {
        const secondName = (secondErr as { name?: string })?.name || '';
        // If audio capture itself caused the failure, retry with video-only so screen sharing still works
        if (
          includeAudio &&
          (secondName === 'TypeError' ||
            secondName === 'NotSupportedError' ||
            secondName === 'NotFoundError' ||
            secondName === 'OverconstrainedError')
        ) {
          try {
            stream = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: false,
            });
            fellBackToVideoOnly = true;
          } catch (thirdErr: unknown) {
            return classifyDisplayMediaError(thirdErr, caps);
          }
        } else {
          return classifyDisplayMediaError(secondErr, caps);
        }
      }
    } else {
      return classifyDisplayMediaError(firstErr, caps);
    }
  }

  if (!requestedAudio || fellBackToVideoOnly) {
    stream.getAudioTracks().forEach((t) => {
      try {
        t.stop();
        stream.removeTrack(t);
      } catch {
        // Ignore
      }
    });
  }

  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack || videoTrack.readyState !== 'live') {
    stream.getTracks().forEach((t) => t.stop());
    return {
      stream: null,
      hasAudio: false,
      error: 'No active screen video track was returned by your browser.',
      cancelled: false,
    };
  }

  applyTrackContentHint(videoTrack, mode);
  const hasAudio =
    requestedAudio && !fellBackToVideoOnly && stream.getAudioTracks().some((t) => t.readyState === 'live');
  const audioUnsupportedNote =
    requestedAudio && !hasAudio
      ? caps.isMobile || !caps.supportsAudioCapture || fellBackToVideoOnly
        ? caps.audioGuidance
        : 'No presentation audio track was shared. Re-share a browser tab with "Share audio" enabled if you want viewers to hear media sound.'
      : null;

  return {
    stream,
    hasAudio,
    error: null,
    cancelled: false,
    audioUnsupportedNote,
  };
}

/**
 * Mute or unmute the presenter's captured screen/tab audio track live without stopping the presentation.
 */
export async function setScreenShareAudioMuted(
  room: Room | null,
  screenStream: MediaStream | null,
  muted: boolean
): Promise<boolean> {
  let changed = false;
  if (screenStream) {
    const audioTracks = screenStream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length > 0) {
      audioTracks.forEach((t) => {
        t.enabled = !muted;
      });
      changed = true;
    }
  }
  if (room) {
    const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio);
    const track = pub?.track;
    if (track) {
      try {
        if (muted) {
          await track.mute();
        } else {
          await track.unmute();
        }
        changed = true;
      } catch {
        // Track enabled flag above already applied
      }
    }
  }
  return changed;
}

function classifyDisplayMediaError(
  err: unknown,
  caps: ScreenShareCapabilities = getScreenShareCapabilities()
): ScreenShareCaptureResult {
  const domErr = err as { name?: string; message?: string };
  const name = domErr?.name || '';
  const msg = (domErr?.message || '').toLowerCase();

  if (
    msg.includes('permissions policy') ||
    msg.includes('display-capture') ||
    msg.includes('disallowed') ||
    msg.includes('feature policy')
  ) {
    return {
      stream: null,
      hasAudio: false,
      error:
        'Screen capture is blocked by the embedded preview frame. Open MeetUp in a standalone browser tab to present your screen.',
      cancelled: false,
    };
  }

  if (
    name === 'AbortError' ||
    (name === 'NotAllowedError' &&
      (msg.includes('cancel') ||
        msg.includes('denied by user') ||
        msg.includes('permission denied') ||
        msg.includes('dismiss')))
  ) {
    return { stream: null, hasAudio: false, error: null, cancelled: true };
  }

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      stream: null,
      hasAudio: false,
      error: caps.isMobile
        ? 'Screen-sharing permission was denied or blocked on your device. Approve the system screen-capture prompt or open MeetUp in a standalone browser tab.'
        : 'Screen sharing permission was blocked. Allow screen capture in your browser settings or open MeetUp in a standalone tab.',
      cancelled: false,
    };
  }

  if (name === 'NotSupportedError' || name === 'TypeError') {
    return {
      stream: null,
      hasAudio: false,
      error:
        caps.unsupportedReason ||
        'This browser does not support screen capture on your current device.',
      cancelled: false,
    };
  }

  if (name === 'NotReadableError') {
    return {
      stream: null,
      hasAudio: false,
      error: caps.isMobile
        ? 'Your mobile operating system could not capture the screen. Ensure no other screen recorder is active and try again.'
        : 'Your operating system prevented capturing this screen. Check system Screen Recording permissions and try again.',
      cancelled: false,
    };
  }

  return {
    stream: null,
    hasAudio: false,
    error: err instanceof Error ? err.message : 'Unable to start screen sharing.',
    cancelled: false,
  };
}

function buildScreenSharePublishOptions(
  mode: PresenterMode,
  degraded = false,
  mobile = isMobileBrowser()
): TrackPublishOptions {
  if (mobile) {
    // Mobile-optimized bitrate, framerate, and simulcast layers for smooth cellular/Wi-Fi sharing
    if (degraded) {
      return {
        source: Track.Source.ScreenShare,
        stream: 'screen_share',
        simulcast: true,
        screenShareEncoding:
          mode === 'video'
            ? { maxBitrate: 650_000, maxFramerate: 12, priority: 'low' }
            : { maxBitrate: 480_000, maxFramerate: 6, priority: 'low' },
        screenShareSimulcastLayers: [ScreenSharePresets.h360fps15],
        degradationPreference: mode === 'video' ? 'maintain-framerate' : 'maintain-resolution',
      };
    }

    return {
      source: Track.Source.ScreenShare,
      stream: 'screen_share',
      simulcast: true,
      screenShareEncoding:
        mode === 'video'
          ? { maxBitrate: 1_250_000, maxFramerate: 20, priority: 'medium' }
          : { maxBitrate: 900_000, maxFramerate: 12, priority: 'medium' },
      screenShareSimulcastLayers: [ScreenSharePresets.h360fps15, ScreenSharePresets.h720fps15],
      degradationPreference: mode === 'video' ? 'maintain-framerate' : 'maintain-resolution',
    };
  }

  if (degraded) {
    return {
      source: Track.Source.ScreenShare,
      stream: 'screen_share',
      simulcast: true,
      screenShareEncoding:
        mode === 'video'
          ? { maxBitrate: 900_000, maxFramerate: 15, priority: 'low' }
          : { maxBitrate: 650_000, maxFramerate: 8, priority: 'low' },
      screenShareSimulcastLayers: [ScreenSharePresets.h360fps15, ScreenSharePresets.h720fps15],
      degradationPreference: mode === 'video' ? 'maintain-framerate' : 'maintain-resolution',
    };
  }

  return {
    source: Track.Source.ScreenShare,
    stream: 'screen_share',
    simulcast: true,
    screenShareEncoding:
      mode === 'video'
        ? { maxBitrate: 2_500_000, maxFramerate: 30, priority: 'medium' }
        : { maxBitrate: 1_500_000, maxFramerate: 15, priority: 'medium' },
    screenShareSimulcastLayers:
      mode === 'video'
        ? [ScreenSharePresets.h360fps15, ScreenSharePresets.h720fps30]
        : [ScreenSharePresets.h360fps15, ScreenSharePresets.h720fps15],
    degradationPreference: mode === 'video' ? 'maintain-framerate' : 'maintain-resolution',
  };
}

/**
 * Publishes screen-share video AND screen-share audio as two independent LiveKit tracks
 * (Track.Source.ScreenShare and Track.Source.ScreenShareAudio) so microphone and camera remain untouched.
 * Automatically unpublishes any existing screen-share track first to guarantee zero duplicate tracks.
 */
export async function publishLiveKitScreenShare(
  room: Room,
  stream: MediaStream,
  mode: PresenterMode = 'slides',
  degraded = false
): Promise<PublishedScreenShareHandle> {
  // Prevent duplicate screen-share tracks from the same participant
  await unpublishLiveKitScreenShare(room, null);

  const mobile = isMobileBrowser();
  const videoTrack = stream.getVideoTracks()[0] || null;
  const audioTrack = stream.getAudioTracks().find((t) => t.readyState === 'live') || null;

  if (videoTrack) {
    applyTrackContentHint(videoTrack, mode);
    await room.localParticipant.publishTrack(
      videoTrack,
      buildScreenSharePublishOptions(mode, degraded, mobile)
    );
  }

  let publishedAudio: MediaStreamTrack | null = null;
  if (audioTrack) {
    try {
      await room.localParticipant.publishTrack(audioTrack, {
        source: Track.Source.ScreenShareAudio,
        stream: 'screen_share',
        audioPreset: AudioPresets.musicHighQualityStereo,
        dtx: false,
        red: true,
        forceStereo: true,
      });
      publishedAudio = audioTrack;
    } catch (err) {
      console.warn('Screen-share audio publish failed; continuing with video only:', err);
    }
  }

  return { videoTrack, audioTrack: publishedAudio };
}

/**
 * Dynamically adapts screen-share constraints, contentHint, and WebRTC sender encoding parameters
 * when switching Slides vs Video mode or responding to poor network quality (while prioritizing audio).
 */
export async function applyScreenShareMode(
  stream: MediaStream | null,
  room: Room | null,
  mode: PresenterMode,
  degraded = false
): Promise<void> {
  const mobile = isMobileBrowser();
  const videoTrack = stream?.getVideoTracks()[0];
  if (videoTrack && videoTrack.readyState === 'live') {
    applyTrackContentHint(videoTrack, mode);
    try {
      await videoTrack.applyConstraints(getScreenVideoConstraints(mode, degraded, mobile));
    } catch {
      // Some capture surfaces ignore runtime constraint updates
    }
  }

  if (!room) return;

  // Adjust published screen-video RTCRtpSender encoding parameters without interrupting playback
  const screenPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
  const screenSender = screenPub?.track?.sender;
  if (screenSender) {
    try {
      const params = screenSender.getParameters();
      const targetMaxBitrate = mobile
        ? degraded
          ? mode === 'video'
            ? 650_000
            : 480_000
          : mode === 'video'
            ? 1_250_000
            : 900_000
        : degraded
          ? mode === 'video'
            ? 900_000
            : 650_000
          : mode === 'video'
            ? 2_500_000
            : 1_500_000;
      const targetMaxFps = mobile
        ? degraded
          ? mode === 'video'
            ? 12
            : 6
          : mode === 'video'
            ? 20
            : 12
        : degraded
          ? mode === 'video'
            ? 15
            : 8
          : mode === 'video'
            ? 30
            : 15;

      params.degradationPreference =
        mode === 'video' ? 'maintain-framerate' : 'maintain-resolution';
      if (Array.isArray(params.encodings) && params.encodings.length > 0) {
        const highestIdx = params.encodings.length - 1;
        params.encodings = params.encodings.map((enc, idx) => ({
          ...enc,
          maxBitrate:
            idx === highestIdx
              ? targetMaxBitrate
              : Math.min(enc.maxBitrate || targetMaxBitrate, Math.round(targetMaxBitrate * 0.45)),
          maxFramerate: targetMaxFps,
          priority: degraded ? 'low' : 'medium',
        }));
      }
      await screenSender.setParameters(params);
    } catch {
      // Ignore browser/sender parameter rejection
    }
  }

  // Keep microphone and screen-share audio prioritized over video during congestion
  const audioSources = [Track.Source.Microphone, Track.Source.ScreenShareAudio];
  for (const src of audioSources) {
    const pub = room.localParticipant.getTrackPublication(src);
    const sender = pub?.track?.sender;
    if (!sender) continue;
    try {
      const params = sender.getParameters();
      if (Array.isArray(params.encodings) && params.encodings.length > 0) {
        params.encodings = params.encodings.map((enc) => ({
          ...enc,
          priority: 'high',
        }));
        await sender.setParameters(params);
      }
    } catch {
      // Ignore if sender doesn't support priority mutation
    }
  }
}

export async function unpublishLiveKitScreenShare(
  room: Room,
  handle: PublishedScreenShareHandle | null
): Promise<void> {
  if (handle?.videoTrack) {
    await room.localParticipant.unpublishTrack(handle.videoTrack, false).catch(() => {});
  }
  if (handle?.audioTrack) {
    await room.localParticipant.unpublishTrack(handle.audioTrack, false).catch(() => {});
  }
  // Ensure any lingering screen-share publications are also unpublished without touching Microphone
  const leftoverVideo = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track;
  if (leftoverVideo) {
    await room.localParticipant.unpublishTrack(leftoverVideo, false).catch(() => {});
  }
  const leftoverAudio = room.localParticipant.getTrackPublication(
    Track.Source.ScreenShareAudio
  )?.track;
  if (leftoverAudio) {
    await room.localParticipant.unpublishTrack(leftoverAudio, false).catch(() => {});
  }
}

export function createAudioLevelMonitor(
  stream: MediaStream | null,
  onLevel: (level: number) => void
): () => void {
  if (!stream || stream.getAudioTracks().length === 0) {
    onLevel(0);
    return () => {};
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    let rafId = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) sum += data[i];
      const avg = sum / data.length / 255;
      onLevel(avg);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      source.disconnect();
      ctx.close().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export function mapLiveKitQuality(q: ConnectionQuality): ConnectionQualityLevel | null {
  switch (q) {
    case ConnectionQuality.Excellent:
      return 'excellent';
    case ConnectionQuality.Good:
      return 'good';
    case ConnectionQuality.Poor:
      return 'poor';
    case ConnectionQuality.Lost:
      return 'reconnecting';
    default:
      return null;
  }
}

/**
 * Return only currently active, enabled, unmuted video tracks from a MediaStream.
 */
export function getLiveVideoTracks(
  stream: MediaStream | null,
  allowTemporarilyMuted = false
): MediaStreamTrack[] {
  if (!stream) return [];
  return stream
    .getVideoTracks()
    .filter(
      (t) => t.readyState === 'live' && t.enabled && (allowTemporarilyMuted || !t.muted)
    );
}

/**
 * Synchronously detach a MediaStream from an HTMLVideoElement and flush its decoded frame buffer
 * so no frozen last-frame artifact can remain visible.
 */
export function detachVideoElement(el: HTMLVideoElement | null): void {
  if (!el) return;
  try {
    el.pause();
    if (el.srcObject) {
      el.srcObject = null;
    }
    el.removeAttribute('src');
    el.load();
  } catch {
    // Ignore media teardown errors on detached/unmounting video elements
  }
}

/**
 * Return the active outgoing video MediaStreamTrack for a LiveKit LocalVideoTrack,
 * preferring the AI TrackProcessor's processedTrack when active so local preview matches
 * the exact video feed transmitted to remote participants.
 */
export function getEffectiveLocalVideoTrack(
  camTrack: LocalVideoTrack | undefined
): MediaStreamTrack | null {
  if (!camTrack) return null;
  const processed = camTrack.getProcessor()?.processedTrack;
  if (processed && processed.readyState === 'live') {
    return processed;
  }
  return camTrack.mediaStreamTrack || null;
}

/**
 * Build a MediaStream from LiveKit's own published local Camera + Microphone tracks
 * excluding muted or ended camera tracks so a disabled camera never leaves a frozen frame.
 */
export function buildLiveKitLocalStream(room: Room): MediaStream | null {
  const tracks: MediaStreamTrack[] = [];
  const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
  const localCamTrack = camPub?.track as LocalVideoTrack | undefined;
  const rawCamTrack = localCamTrack?.mediaStreamTrack;
  const effectiveCamTrack = getEffectiveLocalVideoTrack(localCamTrack);
  const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
  const micTrack = micPub?.track?.mediaStreamTrack;

  if (
    room.localParticipant.isCameraEnabled &&
    camPub &&
    !camPub.isMuted &&
    rawCamTrack &&
    rawCamTrack.readyState === 'live' &&
    rawCamTrack.enabled &&
    !rawCamTrack.muted &&
    effectiveCamTrack &&
    effectiveCamTrack.readyState === 'live'
  ) {
    tracks.push(effectiveCamTrack);
  }
  if (micPub && !micPub.isMuted && micTrack && micTrack.readyState === 'live') {
    tracks.push(micTrack);
  }
  return tracks.length > 0 ? new MediaStream(tracks) : null;
}

const roomEffectsQueue = new WeakMap<Room, Promise<void>>();

/**
 * Synchronize AI Visual Effects on LiveKit's published local camera track.
 * - Strictly serialized per room so rapid effect clicks never race or crash.
 * - Never turns the camera ON when cameraEnabled is false.
 * - Hot-updates existing processor config with zero track renegotiation or flicker.
 */
export function syncLiveKitVisualEffects(
  room: Room | null,
  config: VisualEffectsConfig,
  onStatusChange?: (status: VisualEffectsStatus) => void
): Promise<void> {
  if (!room) return Promise.resolve();

  const prev = roomEffectsQueue.get(room) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      // Strictly preserve camera-OFF state; never auto-activate camera
      if (!room.localParticipant.isCameraEnabled) {
        return;
      }

      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const camTrack = camPub?.track as LocalVideoTrack | undefined;
      if (!camTrack || camPub?.isMuted) {
        return;
      }

      const existingProcessor = camTrack.getProcessor();

      if (!isVisualEffectsActive(config)) {
        if (existingProcessor) {
          await camTrack.stopProcessor().catch(() => {});
        }
        onStatusChange?.({ state: 'idle', delegate: null, message: null });
        return;
      }

      if (existingProcessor instanceof MeetUpLiveKitVideoProcessor) {
        existingProcessor.updateConfig(config);
        return;
      }

      const processor = new MeetUpLiveKitVideoProcessor(config, onStatusChange);
      try {
        await camTrack.setProcessor(processor, true);
      } catch (err) {
        await processor.destroy().catch(() => {});
        onStatusChange?.({
          state: 'error',
          delegate: null,
          message:
            err instanceof Error
              ? err.message
              : 'Could not attach visual effects processor to camera track.',
        });
      }
    });

  roomEffectsQueue.set(room, next);
  return next;
}

export function retryLiveKitVisualEffects(room: Room | null): void {
  if (!room) return;
  const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
  const camTrack = camPub?.track as LocalVideoTrack | undefined;
  const processor = camTrack?.getProcessor();
  if (processor instanceof MeetUpLiveKitVideoProcessor) {
    processor.retry();
  }
}

export async function switchLiveKitDevice(
  room: Room,
  kind: 'videoinput' | 'audioinput' | 'audiooutput',
  deviceId: string
): Promise<boolean> {
  if (!deviceId || deviceId === 'default') return true;
  try {
    return await room.switchActiveDevice(kind, deviceId);
  } catch {
    return false;
  }
}

export async function connectLiveKitRoom(opts: {
  url: string;
  token: string;
  cameraEnabled: boolean;
  micEnabled: boolean;
  cameraDeviceId?: string;
  micDeviceId?: string;
  qualityMode?: EffectsQualityMode;
  onLocalStreamChange: (stream: MediaStream | null) => void;
  onLocalCameraInterrupted?: () => void;
  onLocalScreenShareEnded?: () => void;
  onRemoteStreamsChange: (streams: RemoteStreamEntry[]) => void;
  onRemoteParticipantsChange?: (participants: LiveKitRemoteParticipant[]) => void;
  onRemoteScreenAudioChange: (entries: RemoteScreenAudioEntry[]) => void;
  onActiveSpeakersChange: (speakerIds: string[]) => void;
  onConnectionQualityChange: (quality: ConnectionQualityLevel) => void;
  onConnectionStateChange: (state: string) => void;
  onParticipantConnected?: (identity: string, name?: string) => void;
  onParticipantDisconnected?: (identity: string, name?: string) => void;
  onReconnecting?: () => void;
  onReconnected?: () => void;
  onDisconnected?: (reason?: string) => void;
}): Promise<Room> {
  const initialQualityPreset = getQualityModeOption(opts.qualityMode);
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    stopLocalTrackOnUnpublish: true,
    videoCaptureDefaults: {
      resolution: {
        width: initialQualityPreset.maxWidth,
        height: initialQualityPreset.maxHeight,
        frameRate: initialQualityPreset.targetFps,
      },
    },
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    publishDefaults: {
      audioPreset: AudioPresets.speech,
      red: true,
      dtx: true,
      videoCodec: 'vp8',
      videoEncoding: {
        maxBitrate: initialQualityPreset.maxBitrate,
        maxFramerate: initialQualityPreset.targetFps,
      },
      stopMicTrackOnMute: false,
    },
  });

  // Stable caches prevent recreating MediaStream objects on unrelated events (avoids <video> resets)
  const streamCache = new Map<string, { sig: string; stream: MediaStream }>();
  const screenAudioCache = new Map<string, { trackId: string; entry: RemoteScreenAudioEntry }>();
  const watchedLocalTrackIds = new Set<string>();
  const watchedLocalLkTracks = new WeakSet<LocalVideoTrack>();
  const watchedRemoteTrackIds = new Set<string>();
  let lastLocalSig = '';

  const emitLocalStream = () => {
    const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const localCamTrack = camPub?.track as LocalVideoTrack | undefined;
    const rawCamTrack = localCamTrack?.mediaStreamTrack;
    const effectiveCamTrack = getEffectiveLocalVideoTrack(localCamTrack);
    const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const micTrack = micPub?.track?.mediaStreamTrack;
    const tracks: MediaStreamTrack[] = [];

    if (localCamTrack && !watchedLocalLkTracks.has(localCamTrack)) {
      watchedLocalLkTracks.add(localCamTrack);
      localCamTrack.on(TrackEvent.TrackProcessorUpdate, () => {
        emitLocalStream();
      });
    }

    const cameraLive = Boolean(
      room.localParticipant.isCameraEnabled &&
        camPub &&
        !camPub.isMuted &&
        rawCamTrack &&
        rawCamTrack.readyState === 'live' &&
        rawCamTrack.enabled &&
        !rawCamTrack.muted &&
        effectiveCamTrack &&
        effectiveCamTrack.readyState === 'live'
    );

    if (rawCamTrack && !watchedLocalTrackIds.has(rawCamTrack.id)) {
      watchedLocalTrackIds.add(rawCamTrack.id);
      const onLocalTrackStateChange = () => emitLocalStream();
      rawCamTrack.addEventListener('mute', onLocalTrackStateChange);
      rawCamTrack.addEventListener('unmute', onLocalTrackStateChange);
      rawCamTrack.addEventListener(
        'ended',
        () => {
          watchedLocalTrackIds.delete(rawCamTrack.id);
          rawCamTrack.removeEventListener('mute', onLocalTrackStateChange);
          rawCamTrack.removeEventListener('unmute', onLocalTrackStateChange);
          emitLocalStream();
          if (room.localParticipant.isCameraEnabled) {
            opts.onLocalCameraInterrupted?.();
          }
        },
        { once: true }
      );
    }

    if (cameraLive && effectiveCamTrack) {
      tracks.push(effectiveCamTrack);
    }

    if (micPub && !micPub.isMuted && micTrack && micTrack.readyState === 'live') {
      tracks.push(micTrack);
    }

    const sig = tracks
      .map((t) => `${t.kind}:${t.id}:${t.enabled ? 1 : 0}:${t.muted ? 1 : 0}:${t.readyState}`)
      .join('|');
    if (sig === lastLocalSig) return;
    lastLocalSig = sig;
    opts.onLocalStreamChange(tracks.length > 0 ? new MediaStream(tracks) : null);
  };

  const getOrUpdateCachedStream = (key: string, tracks: MediaStreamTrack[]): MediaStream => {
    const sig = tracks
      .map((t) => `${t.kind}:${t.id}:${t.readyState}:${t.muted ? 1 : 0}:${t.enabled ? 1 : 0}`)
      .sort()
      .join('|');
    const cached = streamCache.get(key);
    if (cached && cached.sig === sig) {
      return cached.stream;
    }
    const fresh = new MediaStream(tracks);
    streamCache.set(key, { sig, stream: fresh });
    return fresh;
  };

  let lastRemoteListSig = '';
  let lastScreenAudioSig = '';
  let lastRemoteParticipantsSig = '';

  const parseParticipantIsFounder = (rawMetadata?: string | null): boolean => {
    if (!rawMetadata || typeof rawMetadata !== 'string') return false;
    try {
      const parsed = JSON.parse(rawMetadata) as { isFounder?: unknown };
      return parsed?.isFounder === true;
    } catch {
      return false;
    }
  };

  const emitRemoteParticipants = () => {
    if (!opts.onRemoteParticipantsChange) return;
    const members: LiveKitRemoteParticipant[] = [];
    room.remoteParticipants.forEach((participant) => {
      if (!participant.identity) return;
      const camPub = participant.getTrackPublication(Track.Source.Camera);
      const camTrack = camPub?.track?.mediaStreamTrack;
      const cameraActuallyLive = Boolean(
        participant.isCameraEnabled &&
          camPub &&
          !camPub.isMuted &&
          (!camTrack || (camTrack.readyState === 'live' && camTrack.enabled && !camTrack.muted))
      );
      members.push({
        userId: participant.identity,
        displayName: (participant.name || '').trim() || 'Participant',
        isFounder: parseParticipantIsFounder(participant.metadata),
        isMuted: !participant.isMicrophoneEnabled,
        cameraEnabled: cameraActuallyLive,
        isScreenSharing: participant.isScreenShareEnabled,
        connectionQuality: mapLiveKitQuality(participant.connectionQuality),
        joinedAt: participant.joinedAt ? participant.joinedAt.getTime() : Date.now(),
      });
    });

    const sig = members
      .map(
        (m) =>
          `${m.userId}:${m.displayName}:${m.isFounder ? 1 : 0}:${m.isMuted ? 1 : 0}:${m.cameraEnabled ? 1 : 0}:${m.isScreenSharing ? 1 : 0}:${m.connectionQuality || ''}`
      )
      .sort()
      .join('|');
    if (sig === lastRemoteParticipantsSig) return;
    lastRemoteParticipantsSig = sig;
    opts.onRemoteParticipantsChange(members);
  };

  const rebuildStreams = () => {
    const list: RemoteStreamEntry[] = [];
    const screenAudioEntries: RemoteScreenAudioEntry[] = [];
    const activeStreamKeys = new Set<string>();
    const activeAudioKeys = new Set<string>();

    room.remoteParticipants.forEach((participant) => {
      const camTracks: MediaStreamTrack[] = [];
      const screenVideoTracks: MediaStreamTrack[] = [];
      let screenAudioTrack: MediaStreamTrack | null = null;

      participant.trackPublications.forEach((pub) => {
        if (!pub.isSubscribed || !pub.track?.mediaStreamTrack) return;
        const mst = pub.track.mediaStreamTrack;

        // Watch mute/unmute/ended on remote video tracks so a muted camera never freezes
        if (mst.kind === 'video' && !watchedRemoteTrackIds.has(mst.id)) {
          watchedRemoteTrackIds.add(mst.id);
          const onTrackStateChange = () => rebuildStreams();
          mst.addEventListener('mute', onTrackStateChange);
          mst.addEventListener('unmute', onTrackStateChange);
          mst.addEventListener(
            'ended',
            () => {
              watchedRemoteTrackIds.delete(mst.id);
              rebuildStreams();
            },
            { once: true }
          );
        }

        if (pub.source === Track.Source.ScreenShare) {
          if (!pub.isMuted && mst.readyState === 'live') {
            screenVideoTracks.push(mst);
          }
        } else if (pub.source === Track.Source.ScreenShareAudio) {
          if (!pub.isMuted && mst.readyState === 'live') {
            screenAudioTrack = mst;
          }
        } else if (pub.source === Track.Source.Camera || mst.kind === 'video') {
          // STRICT: Exclude muted/disabled/ended camera tracks so remote <video> never freezes
          if (
            participant.isCameraEnabled &&
            !pub.isMuted &&
            mst.readyState === 'live' &&
            mst.enabled &&
            !mst.muted
          ) {
            camTracks.push(mst);
          }
        } else if (pub.source === Track.Source.Microphone || mst.kind === 'audio') {
          // Always preserve live remote microphone audio even when camera is turned OFF
          if (!pub.isMuted && mst.readyState === 'live') {
            camTracks.push(mst);
          }
        }
      });

      if (camTracks.length > 0) {
        const key = `${participant.identity}:cam`;
        activeStreamKeys.add(key);
        list.push({
          userId: participant.identity,
          stream: getOrUpdateCachedStream(key, camTracks),
          isScreenShare: false,
        });
      }

      if (screenVideoTracks.length > 0) {
        const key = `${participant.identity}:screen`;
        activeStreamKeys.add(key);
        list.push({
          userId: participant.identity,
          stream: getOrUpdateCachedStream(key, screenVideoTracks),
          isScreenShare: true,
        });
      }

      if (screenAudioTrack) {
        const audioTrack: MediaStreamTrack = screenAudioTrack;
        const key = `${participant.identity}:screen-audio`;
        activeAudioKeys.add(key);
        const cached = screenAudioCache.get(key);
        if (cached && cached.trackId === audioTrack.id) {
          screenAudioEntries.push(cached.entry);
        } else {
          const entry: RemoteScreenAudioEntry = {
            userId: participant.identity,
            stream: new MediaStream([audioTrack]),
            trackId: audioTrack.id,
          };
          screenAudioCache.set(key, { trackId: audioTrack.id, entry });
          screenAudioEntries.push(entry);
        }
      }
    });

    // Evict stale cache entries
    for (const key of streamCache.keys()) {
      if (!activeStreamKeys.has(key)) streamCache.delete(key);
    }
    for (const key of screenAudioCache.keys()) {
      if (!activeAudioKeys.has(key)) screenAudioCache.delete(key);
    }

    const remoteListSig = list
      .map((e) => `${e.userId}:${e.isScreenShare}:${e.stream.id}:${e.stream.getTracks().map((t) => `${t.kind}:${t.id}`).join(',')}`)
      .join('|');
    if (remoteListSig !== lastRemoteListSig) {
      lastRemoteListSig = remoteListSig;
      opts.onRemoteStreamsChange(list);
    }

    const screenAudioSig = screenAudioEntries.map((e) => `${e.userId}:${e.trackId}`).join('|');
    if (screenAudioSig !== lastScreenAudioSig) {
      lastScreenAudioSig = screenAudioSig;
      opts.onRemoteScreenAudioChange(screenAudioEntries);
    }

    emitRemoteParticipants();
  };

  room.on(RoomEvent.TrackPublished, emitRemoteParticipants);
  room.on(RoomEvent.TrackUnpublished, () => {
    rebuildStreams();
  });
  room.on(RoomEvent.ParticipantNameChanged, emitRemoteParticipants);
  room.on(RoomEvent.TrackSubscribed, rebuildStreams);
  room.on(RoomEvent.TrackUnsubscribed, rebuildStreams);
  room.on(RoomEvent.TrackMuted, (_pub, participant) => {
    if (participant.identity === room.localParticipant.identity) {
      emitLocalStream();
    } else {
      rebuildStreams();
    }
  });
  room.on(RoomEvent.TrackUnmuted, (_pub, participant) => {
    if (participant.identity === room.localParticipant.identity) {
      emitLocalStream();
    } else {
      rebuildStreams();
    }
  });
  room.on(RoomEvent.LocalTrackPublished, emitLocalStream);
  room.on(RoomEvent.LocalTrackUnpublished, (pub) => {
    emitLocalStream();
    if (pub.source === Track.Source.ScreenShare) {
      opts.onLocalScreenShareEnded?.();
    }
  });
  room.on(RoomEvent.ParticipantConnected, (participant) => {
    opts.onParticipantConnected?.(participant.identity, participant.name);
    rebuildStreams();
  });
  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    opts.onParticipantDisconnected?.(participant.identity, participant.name);
    rebuildStreams();
  });
  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    opts.onActiveSpeakersChange(speakers.map((s) => s.identity));
  });
  room.on(RoomEvent.ConnectionStateChanged, (state) => {
    opts.onConnectionStateChange(String(state));
  });
  room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
    if (participant.identity === room.localParticipant.identity) {
      const mapped = mapLiveKitQuality(quality);
      if (mapped) opts.onConnectionQualityChange(mapped);
    } else {
      emitRemoteParticipants();
    }
  });
  room.on(RoomEvent.Reconnecting, () => {
    opts.onConnectionQualityChange('reconnecting');
    opts.onReconnecting?.();
  });
  room.on(RoomEvent.Reconnected, () => {
    const mapped = mapLiveKitQuality(room.localParticipant.connectionQuality) || 'good';
    opts.onConnectionQualityChange(mapped);
    opts.onReconnected?.();
    emitLocalStream();
    rebuildStreams();
  });
  room.on(RoomEvent.Disconnected, (reason) => {
    opts.onDisconnected?.(reason !== undefined ? String(reason) : undefined);
  });

  await room.connect(opts.url, opts.token);

  // Register any participants already in the room at connect time
  room.remoteParticipants.forEach((participant) => {
    opts.onParticipantConnected?.(participant.identity, participant.name);
  });

  const micCaptureOpts =
    opts.micDeviceId && opts.micDeviceId !== 'default'
      ? { deviceId: opts.micDeviceId }
      : undefined;
  const camCaptureOpts =
    opts.cameraDeviceId && opts.cameraDeviceId !== 'default'
      ? { deviceId: opts.cameraDeviceId }
      : undefined;

  await room.localParticipant.setMicrophoneEnabled(opts.micEnabled, micCaptureOpts).catch(() => {});
  await room.localParticipant.setCameraEnabled(opts.cameraEnabled, camCaptureOpts).catch(() => {});

  const initialQuality = mapLiveKitQuality(room.localParticipant.connectionQuality);
  if (initialQuality) {
    opts.onConnectionQualityChange(initialQuality);
  }
  emitLocalStream();
  rebuildStreams();
  return room;
}

// Multi-peer WebRTC Fallback Manager (signaled over Firestore)
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class WebRtcMeshManager {
  private peers = new Map<string, RTCPeerConnection>();
  private remoteStreams = new Map<string, MediaStream>();
  private remoteTracks = new Map<string, Set<MediaStreamTrack>>();
  private videoSenders = new Map<string, RTCRtpSender>();
  private screenAudioSenders = new Map<string, RTCRtpSender>();
  private unsubscribeSignals: (() => void) | null = null;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;

  constructor(
    private roomId: string,
    private userId: string,
    private onRemoteStreamsChange: (streams: RemoteStreamEntry[]) => void,
    private onConnectionQualityChange?: (quality: ConnectionQualityLevel) => void
  ) {}

  start(localStream: MediaStream | null) {
    this.localStream = localStream;
    this.unsubscribeSignals = subscribeIncomingWebRtcSignals(
      this.roomId,
      this.userId,
      (sig) => {
        this.handleSignal(sig.fromUserId, sig.signalType, sig.payload).catch((err) => {
          console.error('WebRTC signal error:', err);
        });
      }
    );
  }

  private getEffectiveOutgoingTracks(): {
    videoTrack: MediaStreamTrack | null;
    micTrack: MediaStreamTrack | null;
    screenAudioTrack: MediaStreamTrack | null;
  } {
    const screenVideo =
      this.screenStream?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) || null;
    const camVideo =
      this.localStream?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) || null;
    const micTrack = this.localStream?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const screenAudioTrack =
      this.screenStream?.getAudioTracks().find((t) => t.readyState === 'live') || null;

    return {
      videoTrack: screenVideo || camVideo,
      micTrack,
      screenAudioTrack,
    };
  }

  private async renegotiatePeer(peerId: string, pc: RTCPeerConnection) {
    if (pc.signalingState !== 'stable') return;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        await sendWebRtcSignal({
          roomId: this.roomId,
          fromUserId: this.userId,
          toUserId: peerId,
          signalType: 'offer',
          payload: JSON.stringify(pc.localDescription),
        });
      }
    } catch {
      // Ignore transient renegotiation errors
    }
  }

  private syncOutgoingTracks() {
    const { videoTrack, micTrack, screenAudioTrack } = this.getEffectiveOutgoingTracks();
    const baseTracks = [videoTrack, micTrack].filter(Boolean) as MediaStreamTrack[];
    const baseStream = baseTracks.length > 0 ? new MediaStream(baseTracks) : null;

    this.peers.forEach((pc, peerId) => {
      const senders = pc.getSenders();
      const existingScreenAudioSender = this.screenAudioSenders.get(peerId);
      let needsRenegotiate = false;

      // Sync video track — explicitly replace with null when camera turns OFF to clear frozen remote frame
      const videoSender =
        this.videoSenders.get(peerId) || senders.find((s) => s.track?.kind === 'video');
      if (videoTrack) {
        if (videoSender) {
          this.videoSenders.set(peerId, videoSender);
          videoSender.replaceTrack(videoTrack).catch(() => {});
        } else if (baseStream) {
          const added = pc.addTrack(videoTrack, baseStream);
          this.videoSenders.set(peerId, added);
          needsRenegotiate = true;
        }
      } else if (videoSender) {
        this.videoSenders.set(peerId, videoSender);
        videoSender.replaceTrack(null).catch(() => {});
      }

      // Sync microphone track (never overwrite screenAudioSender)
      const micSender = senders.find(
        (s) => s.track?.kind === 'audio' && s !== existingScreenAudioSender
      );
      if (micTrack) {
        if (micSender) {
          micSender.replaceTrack(micTrack).catch(() => {});
        } else if (baseStream) {
          pc.addTrack(micTrack, baseStream);
          needsRenegotiate = true;
        }
      }

      // Independently add/update/remove screen-share audio track alongside microphone
      if (screenAudioTrack && this.screenStream) {
        if (existingScreenAudioSender) {
          existingScreenAudioSender.replaceTrack(screenAudioTrack).catch(() => {});
        } else {
          const sender = pc.addTrack(screenAudioTrack, this.screenStream);
          this.screenAudioSenders.set(peerId, sender);
          needsRenegotiate = true;
        }
      } else if (existingScreenAudioSender) {
        try {
          pc.removeTrack(existingScreenAudioSender);
          needsRenegotiate = true;
        } catch {
          // Ignore if already removed
        }
        this.screenAudioSenders.delete(peerId);
      }

      if (needsRenegotiate) {
        this.renegotiatePeer(peerId, pc).catch(() => {});
      }
    });
  }

  updateLocalStream(nextStream: MediaStream | null) {
    this.localStream = nextStream;
    this.syncOutgoingTracks();
  }

  setScreenShareStream(nextScreenStream: MediaStream | null) {
    this.screenStream = nextScreenStream;
    this.syncOutgoingTracks();
  }

  syncPeers(participantUserIds: string[]) {
    const activeSet = new Set(participantUserIds.filter((id) => id !== this.userId));

    for (const [peerId, pc] of this.peers.entries()) {
      if (!activeSet.has(peerId)) {
        pc.close();
        this.peers.delete(peerId);
        this.remoteStreams.delete(peerId);
        this.remoteTracks.delete(peerId);
        this.videoSenders.delete(peerId);
        this.screenAudioSenders.delete(peerId);
      }
    }

    activeSet.forEach((peerId) => {
      if (!this.peers.has(peerId)) {
        const isInitiator = this.userId < peerId;
        this.createPeer(peerId, isInitiator);
      }
    });

    this.emitStreams();
  }

  private rebuildRemotePeerStream(peerId: string) {
    const trackSet = this.remoteTracks.get(peerId);
    if (!trackSet) {
      this.remoteStreams.delete(peerId);
      this.emitStreams();
      return;
    }

    const activeTracks: MediaStreamTrack[] = [];
    trackSet.forEach((track) => {
      if (track.readyState !== 'live') {
        trackSet.delete(track);
        return;
      }
      if (track.kind === 'video') {
        if (!track.muted && track.enabled) {
          activeTracks.push(track);
        }
      } else {
        activeTracks.push(track);
      }
    });

    if (activeTracks.length > 0) {
      this.remoteStreams.set(peerId, new MediaStream(activeTracks));
    } else {
      this.remoteStreams.delete(peerId);
    }
    this.emitStreams();
  }

  private createPeer(peerId: string, initiator: boolean): RTCPeerConnection {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peers.set(peerId, pc);

    const { videoTrack, micTrack, screenAudioTrack } = this.getEffectiveOutgoingTracks();
    const baseTracks = [videoTrack, micTrack].filter(Boolean) as MediaStreamTrack[];
    const baseStream = baseTracks.length > 0 ? new MediaStream(baseTracks) : null;
    if (baseStream) {
      baseTracks.forEach((track) => {
        const sender = pc.addTrack(track, baseStream);
        if (track.kind === 'video') {
          this.videoSenders.set(peerId, sender);
        }
      });
    }
    if (screenAudioTrack && this.screenStream) {
      const sender = pc.addTrack(screenAudioTrack, this.screenStream);
      this.screenAudioSenders.set(peerId, sender);
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendWebRtcSignal({
          roomId: this.roomId,
          fromUserId: this.userId,
          toUserId: peerId,
          signalType: 'ice',
          payload: JSON.stringify(event.candidate.toJSON()),
        }).catch(() => {});
      }
    };

    pc.ontrack = (event) => {
      let trackSet = this.remoteTracks.get(peerId);
      if (!trackSet) {
        trackSet = new Set<MediaStreamTrack>();
        this.remoteTracks.set(peerId, trackSet);
      }
      trackSet.add(event.track);
      const refresh = () => this.rebuildRemotePeerStream(peerId);
      event.track.onmute = refresh;
      event.track.onunmute = refresh;
      event.track.onended = () => {
        trackSet?.delete(event.track);
        this.rebuildRemotePeerStream(peerId);
      };
      this.rebuildRemotePeerStream(peerId);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.onConnectionQualityChange?.('good');
      } else if (pc.connectionState === 'disconnected') {
        this.onConnectionQualityChange?.('reconnecting');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.remoteStreams.delete(peerId);
        this.remoteTracks.delete(peerId);
        this.videoSenders.delete(peerId);
        this.screenAudioSenders.delete(peerId);
        this.emitStreams();
      }
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (pc.localDescription) {
            return sendWebRtcSignal({
              roomId: this.roomId,
              fromUserId: this.userId,
              toUserId: peerId,
              signalType: 'offer',
              payload: JSON.stringify(pc.localDescription),
            });
          }
        })
        .catch(() => {});
    }

    return pc;
  }

  private async handleSignal(
    fromUserId: string,
    signalType: 'offer' | 'answer' | 'ice',
    payload: string
  ) {
    let pc = this.peers.get(fromUserId);
    if (!pc) {
      pc = this.createPeer(fromUserId, false);
    }

    const parsed = JSON.parse(payload);
    if (signalType === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(parsed));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendWebRtcSignal({
        roomId: this.roomId,
        fromUserId: this.userId,
        toUserId: fromUserId,
        signalType: 'answer',
        payload: JSON.stringify(answer),
      });
    } else if (signalType === 'answer') {
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(parsed));
      }
    } else if (signalType === 'ice') {
      await pc.addIceCandidate(new RTCIceCandidate(parsed)).catch(() => {});
    }
  }

  private emitStreams() {
    const entries: RemoteStreamEntry[] = [];
    this.remoteStreams.forEach((stream, userId) => {
      entries.push({ userId, stream, isScreenShare: false });
    });
    this.onRemoteStreamsChange(entries);
  }

  destroy() {
    this.unsubscribeSignals?.();
    this.unsubscribeSignals = null;
    this.peers.forEach((pc) => pc.close());
    this.peers.clear();
    this.remoteStreams.clear();
    this.remoteTracks.clear();
    this.videoSenders.clear();
    this.screenAudioSenders.clear();
  }
}

// Gemini Live API PCM16 audio encoding & 24kHz gapless playback
export function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class GaplessPcmPlayer {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];

  enqueue(base64Pcm24k: string) {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ sampleRate: 24000 });
      this.nextStartTime = this.ctx.currentTime;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const binary = atob(base64Pcm24k);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i += 1) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = this.ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.ctx.destination);

    const startAt = Math.max(this.ctx.currentTime, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.activeSources.push(source);
    source.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== source);
    };
  }

  interrupt() {
    this.activeSources.forEach((s) => {
      try {
        s.stop();
      } catch {
        // Ignore
      }
    });
    this.activeSources = [];
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
  }

  close() {
    this.interrupt();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
