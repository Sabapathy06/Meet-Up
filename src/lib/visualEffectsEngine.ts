import { FilesetResolver, ImageSegmenter, type ImageSegmenterResult } from '@mediapipe/tasks-vision';
import {
  Track,
  type TrackProcessor,
  type VideoProcessorOptions,
} from 'livekit-client';
import type { VisualEffectsConfig, VisualEffectsStatus } from '../types/connectmeet';
import {
  BLUR_INTENSITY_OPTIONS,
  BUILT_IN_VIRTUAL_BACKGROUNDS,
  hasWebGlSupport,
  isVisualEffectsActive,
  needsBackgroundSegmentation,
  QUALITY_MODE_OPTIONS,
} from './visualEffectsCatalog';

export interface VisualEffectsSupportCheck {
  supported: boolean;
  webgl: boolean;
  reason: string | null;
}

export function checkVisualEffectsSupport(): VisualEffectsSupportCheck {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { supported: false, webgl: false, reason: 'Browser environment unavailable.' };
  }
  if (typeof WebAssembly !== 'object') {
    return {
      supported: false,
      webgl: false,
      reason: 'WebAssembly is required for AI background segmentation in this browser.',
    };
  }
  const testCanvas = document.createElement('canvas');
  if (typeof testCanvas.captureStream !== 'function') {
    return {
      supported: false,
      webgl: false,
      reason: 'This browser does not support real-time canvas video track capture.',
    };
  }
  const ctx = testCanvas.getContext('2d');
  if (!ctx) {
    return {
      supported: false,
      webgl: false,
      reason: '2D canvas rendering context is unavailable in this browser.',
    };
  }
  return { supported: true, webgl: hasWebGlSupport(), reason: null };
}

interface CachedSegmenterHandle {
  segmenter: ImageSegmenter;
  delegate: 'GPU' | 'CPU';
  personMaskIndex: number;
  invertSingleMask: boolean;
}

const LOCAL_WASM_ROOT = '/mediapipe/wasm';
const CDN_WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm';
const LOCAL_MODEL_URL = '/models/selfie_segmenter_landscape.tflite';
const REMOTE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite';

let cachedSegmenter: CachedSegmenterHandle | null = null;
let segmenterInitPromise: Promise<CachedSegmenterHandle> | null = null;
let lastMonotonicTimestampMs = 0;

function nextMonotonicTimestampMs(): number {
  const now = Math.round(performance.now());
  const next = now > lastMonotonicTimestampMs ? now : lastMonotonicTimestampMs + 1;
  lastMonotonicTimestampMs = next;
  return next;
}

export function resetSegmenterCache(): void {
  if (cachedSegmenter) {
    try {
      cachedSegmenter.segmenter.close();
    } catch {
      // Ignore close error
    }
    cachedSegmenter = null;
  }
  segmenterInitPromise = null;
}

function resolveMaskMapping(segmenter: ImageSegmenter): {
  personMaskIndex: number;
  invertSingleMask: boolean;
} {
  let labels: string[] = [];
  try {
    labels = segmenter.getLabels().map((l) => l.toLowerCase());
  } catch {
    labels = [];
  }

  if (labels.length >= 2) {
    const personIdx = labels.findIndex((l) => /selfie|person|foreground/.test(l));
    return {
      personMaskIndex: personIdx >= 0 ? personIdx : 1,
      invertSingleMask: false,
    };
  }

  if (labels.length === 1 && /background/.test(labels[0])) {
    return { personMaskIndex: 0, invertSingleMask: true };
  }

  // Default for selfie_segmenter_landscape (single 'selfie' channel: 1.0 = person, 0.0 = background)
  return { personMaskIndex: 0, invertSingleMask: false };
}

async function createSegmenterWithFallbacks(): Promise<CachedSegmenterHandle> {
  const support = checkVisualEffectsSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Visual effects are not supported in this browser.');
  }

  let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
  try {
    vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);
  } catch {
    vision = await FilesetResolver.forVisionTasks(CDN_WASM_ROOT);
  }

  const modelCandidates = [LOCAL_MODEL_URL, REMOTE_MODEL_URL];
  const delegateCandidates: Array<'GPU' | 'CPU'> = support.webgl ? ['GPU', 'CPU'] : ['CPU'];

  let lastError: unknown = null;

  for (const modelAssetPath of modelCandidates) {
    for (const delegate of delegateCandidates) {
      try {
        const segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath,
            delegate,
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });

        const { personMaskIndex, invertSingleMask } = resolveMaskMapping(segmenter);
        return {
          segmenter,
          delegate,
          personMaskIndex,
          invertSingleMask,
        };
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw new Error(
    lastError instanceof Error
      ? `AI segmentation engine failed to initialize: ${lastError.message}`
      : 'AI segmentation engine failed to initialize on this device.'
  );
}

export async function getOrCreateImageSegmenter(): Promise<CachedSegmenterHandle> {
  if (cachedSegmenter) return cachedSegmenter;
  if (!segmenterInitPromise) {
    segmenterInitPromise = createSegmenterWithFallbacks()
      .then((handle) => {
        cachedSegmenter = handle;
        return handle;
      })
      .catch((err) => {
        segmenterInitPromise = null;
        throw err;
      });
  }
  return segmenterInitPromise;
}

// Preloaded image cache so switching virtual/custom backgrounds is instant with zero flicker
const bgImageCache = new Map<string, HTMLImageElement>();
const bgImagePending = new Map<string, Promise<HTMLImageElement | null>>();

function getCachedBackgroundImage(url: string): HTMLImageElement | null {
  const existing = bgImageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return existing;
  }

  if (!bgImagePending.has(url)) {
    const p = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (!url.startsWith('data:') && !url.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        bgImageCache.set(url, img);
        bgImagePending.delete(url);
        resolve(img);
      };
      img.onerror = () => {
        bgImagePending.delete(url);
        resolve(null);
      };
      img.src = url;
    });
    bgImagePending.set(url, p);
  }
  return null;
}

export function preloadVirtualBackgroundImage(url: string | null | undefined): void {
  if (!url) return;
  getCachedBackgroundImage(url);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dstW: number,
  dstH: number
): void {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW <= 0 || srcH <= 0) return;

  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);
}

function drawProceduralAbstractGradient(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#0b1326');
  base.addColorStop(0.5, '#152347');
  base.addColorStop(1, '#1b1838');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const glow1 = ctx.createRadialGradient(w * 0.18, h * 0.22, 0, w * 0.18, h * 0.22, w * 0.48);
  glow1.addColorStop(0, 'rgba(56, 189, 248, 0.56)');
  glow1.addColorStop(0.55, 'rgba(37, 99, 235, 0.22)');
  glow1.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, w, h);

  const glow2 = ctx.createRadialGradient(w * 0.84, h * 0.26, 0, w * 0.84, h * 0.26, w * 0.5);
  glow2.addColorStop(0, 'rgba(139, 92, 246, 0.62)');
  glow2.addColorStop(0.55, 'rgba(99, 102, 241, 0.22)');
  glow2.addColorStop(1, 'rgba(99, 102, 241, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, w, h);

  const glow3 = ctx.createRadialGradient(w * 0.52, h * 0.88, 0, w * 0.52, h * 0.88, w * 0.52);
  glow3.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
  glow3.addColorStop(0.6, 'rgba(37, 99, 235, 0.14)');
  glow3.addColorStop(1, 'rgba(11, 19, 38, 0)');
  ctx.fillStyle = glow3;
  ctx.fillRect(0, 0, w, h);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Core real-time AI segmentation + canvas compositing engine.
 * Works identically for LiveKit TrackProcessor and Standalone MediaStream pipelines.
 */
export class BackgroundCompositor {
  private outputCanvas: HTMLCanvasElement;
  private outputCtx: CanvasRenderingContext2D;
  private fgCanvas: HTMLCanvasElement;
  private fgCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private maskImageData: ImageData | null = null;
  private smoothedMask: Float32Array | null = null;
  private hasValidMask = false;

  private config: VisualEffectsConfig;
  private onStatusChange?: (status: VisualEffectsStatus) => void;
  private sourceVideo: HTMLVideoElement | null = null;
  private running = false;
  private rafId: number | null = null;
  private timerId: number | null = null;
  private frameCounter = 0;
  private lastDrawMs = 0;
  private segmenterHandle: CachedSegmenterHandle | null = null;
  private modelLoading = false;
  private modelFailed = false;
  private consecutiveSegErrors = 0;
  private statusKey = '';
  private capturedStream: MediaStream | null = null;
  private capturedTrack: MediaStreamTrack | null = null;

  constructor(
    initialConfig: VisualEffectsConfig,
    onStatusChange?: (status: VisualEffectsStatus) => void
  ) {
    this.config = { ...initialConfig };
    this.onStatusChange = onStatusChange;

    this.outputCanvas = document.createElement('canvas');
    this.outputCanvas.width = 640;
    this.outputCanvas.height = 360;
    const outCtx = this.outputCanvas.getContext('2d', { alpha: false });
    if (!outCtx) {
      throw new Error('Could not initialize 2D output canvas context.');
    }
    this.outputCtx = outCtx;

    this.fgCanvas = document.createElement('canvas');
    this.fgCanvas.width = 640;
    this.fgCanvas.height = 360;
    const fgCtx = this.fgCanvas.getContext('2d');
    if (!fgCtx) {
      throw new Error('Could not initialize 2D foreground canvas context.');
    }
    this.fgCtx = fgCtx;

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = 256;
    this.maskCanvas.height = 144;
    const maskCtx = this.maskCanvas.getContext('2d');
    if (!maskCtx) {
      throw new Error('Could not initialize 2D mask canvas context.');
    }
    this.maskCtx = maskCtx;

    this.preloadActiveBackground();
  }

  private emitStatus(status: VisualEffectsStatus): void {
    const key = `${status.state}|${status.delegate ?? ''}|${status.message ?? ''}`;
    if (key === this.statusKey) return;
    this.statusKey = key;
    this.onStatusChange?.(status);
  }

  private preloadActiveBackground(): void {
    if (this.config.mode === 'virtual') {
      const bg = BUILT_IN_VIRTUAL_BACKGROUNDS.find((b) => b.id === this.config.virtualBackgroundId);
      if (bg?.kind === 'image' && bg.url) {
        preloadVirtualBackgroundImage(bg.url);
      }
    } else if (this.config.mode === 'custom' && this.config.customBackgroundUrl) {
      preloadVirtualBackgroundImage(this.config.customBackgroundUrl);
    }
  }

  getQualityPreset() {
    return (
      QUALITY_MODE_OPTIONS.find((q) => q.id === this.config.qualityMode) || QUALITY_MODE_OPTIONS[1]
    );
  }

  ensureCapturedTrack(): MediaStreamTrack {
    if (this.capturedTrack && this.capturedTrack.readyState === 'live') {
      return this.capturedTrack;
    }
    const fps = this.getQualityPreset().targetFps;
    this.capturedStream = this.outputCanvas.captureStream(fps);
    const track = this.capturedStream.getVideoTracks()[0];
    if (!track) {
      throw new Error('Canvas captureStream did not produce a video track.');
    }
    try {
      if ('contentHint' in track) {
        track.contentHint = 'motion';
      }
    } catch {
      // Ignore contentHint assignment failure
    }
    this.capturedTrack = track;
    return track;
  }

  setSourceVideo(videoEl: HTMLVideoElement | null): void {
    this.sourceVideo = videoEl;
    this.smoothedMask = null;
    this.hasValidMask = false;
  }

  updateConfig(nextConfig: VisualEffectsConfig): void {
    this.config = { ...nextConfig };
    this.preloadActiveBackground();
    if (needsBackgroundSegmentation(this.config)) {
      this.ensureModelLoaded();
    } else if (this.config.softLighting) {
      this.emitStatus({ state: 'ready', delegate: this.segmenterHandle?.delegate ?? null, message: null });
    } else {
      this.emitStatus({ state: 'idle', delegate: this.segmenterHandle?.delegate ?? null, message: null });
    }
  }

  retryModel(): void {
    resetSegmenterCache();
    this.segmenterHandle = null;
    this.modelFailed = false;
    this.modelLoading = false;
    this.consecutiveSegErrors = 0;
    this.smoothedMask = null;
    this.hasValidMask = false;
    this.ensureModelLoaded();
  }

  private ensureModelLoaded(): void {
    if (!needsBackgroundSegmentation(this.config)) return;
    if (this.segmenterHandle) {
      this.emitStatus({
        state: 'ready',
        delegate: this.segmenterHandle.delegate,
        message: null,
      });
      return;
    }
    if (this.modelLoading || this.modelFailed) return;

    const support = checkVisualEffectsSupport();
    if (!support.supported) {
      this.modelFailed = true;
      this.emitStatus({
        state: 'unsupported',
        delegate: null,
        message: support.reason || 'Your browser does not support AI visual effects.',
      });
      return;
    }

    this.modelLoading = true;
    this.emitStatus({
      state: 'loading',
      delegate: null,
      message: 'Preparing AI Background Effects...',
    });

    getOrCreateImageSegmenter()
      .then((handle) => {
        this.modelLoading = false;
        if (!this.running) return;
        this.segmenterHandle = handle;
        this.modelFailed = false;
        this.consecutiveSegErrors = 0;
        this.emitStatus({
          state: 'ready',
          delegate: handle.delegate,
          message: null,
        });
      })
      .catch((err) => {
        this.modelLoading = false;
        this.modelFailed = true;
        this.emitStatus({
          state: 'error',
          delegate: null,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to load AI background model. Showing original camera feed.',
        });
      });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.ensureModelLoaded();
    this.scheduleNextTick();
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  destroy(): void {
    this.stop();
    this.sourceVideo = null;
    this.smoothedMask = null;
    this.maskImageData = null;
    this.hasValidMask = false;
    if (this.capturedTrack) {
      try {
        this.capturedTrack.stop();
      } catch {
        // Ignore
      }
      this.capturedTrack = null;
    }
    this.capturedStream = null;
  }

  private scheduleNextTick(): void {
    if (!this.running) return;
    const preset = this.getQualityPreset();
    const minFrameMs = Math.max(16, Math.floor(1000 / preset.targetFps));

    if (typeof document !== 'undefined' && document.hidden) {
      // Keep outgoing video alive even when user switches tabs during a call
      this.timerId = window.setTimeout(() => {
        this.timerId = null;
        this.tick();
      }, Math.max(50, minFrameMs));
    } else {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.tick();
      });
    }
  }

  private tick(): void {
    if (!this.running) return;

    const preset = this.getQualityPreset();
    const minFrameMs = Math.max(16, Math.floor(1000 / preset.targetFps));
    const now = performance.now();

    if (now - this.lastDrawMs >= minFrameMs - 2) {
      this.lastDrawMs = now;
      this.renderFrame();
    }

    this.scheduleNextTick();
  }

  private syncCanvasDimensions(videoW: number, videoH: number): { w: number; h: number } {
    const preset = this.getQualityPreset();
    // Respect preset resolution up to 3840x2160; allow gentle upscaling only when user explicitly
    // chose 1080p/1440p/2160p so virtual backgrounds & composited overlays render at full target clarity.
    const downScale = Math.min(1, preset.maxWidth / videoW, preset.maxHeight / videoH);
    const targetScale =
      preset.maxHeight >= 1080
        ? Math.min(preset.maxWidth / videoW, preset.maxHeight / videoH)
        : downScale;
    const clampedScale = Math.min(targetScale, 2);
    const w = Math.max(160, Math.min(preset.maxWidth, Math.round((videoW * clampedScale) / 2) * 2));
    const h = Math.max(90, Math.min(preset.maxHeight, Math.round((videoH * clampedScale) / 2) * 2));

    if (this.outputCanvas.width !== w || this.outputCanvas.height !== h) {
      this.outputCanvas.width = w;
      this.outputCanvas.height = h;
      this.fgCanvas.width = w;
      this.fgCanvas.height = h;
      this.outputCtx.imageSmoothingEnabled = true;
      this.outputCtx.imageSmoothingQuality = 'high';
      this.fgCtx.imageSmoothingEnabled = true;
      this.fgCtx.imageSmoothingQuality = 'high';
    }
    return { w, h };
  }

  private drawRawFallback(video: HTMLVideoElement, w: number, h: number): void {
    this.outputCtx.save();
    this.outputCtx.filter = this.config.softLighting
      ? 'brightness(1.06) contrast(1.03) saturate(1.03)'
      : 'none';
    this.outputCtx.drawImage(video, 0, 0, w, h);
    this.outputCtx.restore();
  }

  private updateSegmentationMask(video: HTMLVideoElement): boolean {
    if (!this.segmenterHandle) return this.hasValidMask;

    const preset = this.getQualityPreset();
    this.frameCounter += 1;

    // In Performance mode, reuse temporal mask on alternate frames to halve CPU/GPU load
    if (this.hasValidMask && preset.segmentInterval > 1 && this.frameCounter % preset.segmentInterval !== 0) {
      return true;
    }

    let result: ImageSegmenterResult | null = null;
    try {
      const ts = nextMonotonicTimestampMs();
      result = this.segmenterHandle.segmenter.segmentForVideo(video, ts);
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) {
        return this.hasValidMask;
      }

      const maskIndex =
        masks.length >= 2
          ? Math.min(this.segmenterHandle.personMaskIndex, masks.length - 1)
          : 0;
      const mask = masks[maskIndex];
      const maskW = mask.width;
      const maskH = mask.height;
      const raw = mask.getAsFloat32Array();
      const pixelCount = maskW * maskH;

      if (this.maskCanvas.width !== maskW || this.maskCanvas.height !== maskH) {
        this.maskCanvas.width = maskW;
        this.maskCanvas.height = maskH;
        this.maskImageData = null;
        this.smoothedMask = null;
      }

      if (!this.maskImageData) {
        this.maskImageData = this.maskCtx.createImageData(maskW, maskH);
      }
      if (!this.smoothedMask || this.smoothedMask.length !== pixelCount) {
        this.smoothedMask = new Float32Array(pixelCount);
        for (let i = 0; i < pixelCount; i += 1) {
          const v = this.segmenterHandle.invertSingleMask && masks.length === 1 ? 1 - raw[i] : raw[i];
          this.smoothedMask[i] = v;
        }
      } else {
        const alpha = preset.temporalAlpha;
        const invert = this.segmenterHandle.invertSingleMask && masks.length === 1;
        for (let i = 0; i < pixelCount; i += 1) {
          const sample = invert ? 1 - raw[i] : raw[i];
          // Adaptive temporal blend: react faster on large motion so hands/head don't ghost
          const prev = this.smoothedMask[i];
          const diff = Math.abs(sample - prev);
          const adaptiveAlpha = diff > 0.35 ? Math.min(0.9, alpha + 0.2) : alpha;
          this.smoothedMask[i] = prev * (1 - adaptiveAlpha) + sample * adaptiveAlpha;
        }
      }

      // Convert refined probability mask to smooth alpha channel (preserves natural hair & shoulders)
      const data = this.maskImageData.data;
      const edgeLow = this.config.edgeEnhancement ? 0.28 : 0.22;
      const edgeHigh = this.config.edgeEnhancement ? 0.72 : 0.78;
      for (let i = 0; i < pixelCount; i += 1) {
        const prob = this.smoothedMask[i];
        const refined = smoothstep(edgeLow, edgeHigh, prob);
        const offset = i * 4;
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(refined * 255);
      }

      this.maskCtx.putImageData(this.maskImageData, 0, 0);
      this.hasValidMask = true;
      this.consecutiveSegErrors = 0;
      return true;
    } catch (err) {
      this.consecutiveSegErrors += 1;
      if (this.consecutiveSegErrors >= 8) {
        this.modelFailed = true;
        this.emitStatus({
          state: 'error',
          delegate: this.segmenterHandle?.delegate ?? null,
          message:
            err instanceof Error
              ? `Background processing interrupted: ${err.message}`
              : 'Background processing was interrupted. Showing original camera feed.',
        });
      }
      return false;
    } finally {
      if (result) {
        try {
          result.close();
        } catch {
          // Ignore MediaPipe result cleanup error
        }
      }
    }
  }

  private drawBackgroundLayer(video: HTMLVideoElement, w: number, h: number): void {
    const ctx = this.outputCtx;
    const bgCorrectionFilter = this.config.backgroundColorCorrection
      ? 'brightness(0.95) contrast(1.04) saturate(1.06)'
      : 'none';

    if (this.config.mode === 'blur') {
      const blurOpt =
        BLUR_INTENSITY_OPTIONS.find((b) => b.id === this.config.blurIntensity) ||
        BLUR_INTENSITY_OPTIONS[1];
      // Scale blur proportionally to output resolution so 360p vs 720p look visually consistent
      const scaledBlurPx = Math.max(4, Math.round((blurOpt.px * w) / 960));
      // Slight 1.06x overscan hides dark canvas border bleed caused by Gaussian blur
      const padX = Math.round(w * 0.03);
      const padY = Math.round(h * 0.03);

      ctx.save();
      ctx.filter =
        bgCorrectionFilter !== 'none'
          ? `blur(${scaledBlurPx}px) ${bgCorrectionFilter}`
          : `blur(${scaledBlurPx}px)`;
      ctx.drawImage(video, -padX, -padY, w + padX * 2, h + padY * 2);
      ctx.restore();
      return;
    }

    if (this.config.mode === 'virtual') {
      const bg = BUILT_IN_VIRTUAL_BACKGROUNDS.find((b) => b.id === this.config.virtualBackgroundId);
      if (bg?.kind === 'procedural') {
        ctx.save();
        ctx.filter = bgCorrectionFilter;
        drawProceduralAbstractGradient(ctx, w, h);
        ctx.restore();
        return;
      }

      if (bg?.url) {
        const img = getCachedBackgroundImage(bg.url);
        if (img) {
          ctx.save();
          ctx.filter = bgCorrectionFilter;
          drawCoverImage(ctx, img, w, h);
          ctx.restore();
          return;
        }
      }

      // While virtual image is still decoding for the first frame, fall back smoothly to soft blur
      ctx.save();
      ctx.filter = 'blur(12px)';
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
      return;
    }

    if (this.config.mode === 'custom' && this.config.customBackgroundUrl) {
      const img = getCachedBackgroundImage(this.config.customBackgroundUrl);
      if (img) {
        ctx.save();
        ctx.filter = bgCorrectionFilter;
        drawCoverImage(ctx, img, w, h);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.filter = 'blur(12px)';
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
      return;
    }

    ctx.drawImage(video, 0, 0, w, h);
  }

  private renderFrame(): void {
    const video = this.sourceVideo;
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }

    const { w, h } = this.syncCanvasDimensions(video.videoWidth, video.videoHeight);

    // If no background segmentation is requested (Original or Soft-Lighting-only), bypass AI cleanly
    if (!needsBackgroundSegmentation(this.config)) {
      this.drawRawFallback(video, w, h);
      return;
    }

    // While AI model is loading or if it failed, always render raw camera (NEVER a black screen)
    if (!this.segmenterHandle || this.modelFailed) {
      this.drawRawFallback(video, w, h);
      return;
    }

    const maskReady = this.updateSegmentationMask(video);
    if (!maskReady) {
      this.drawRawFallback(video, w, h);
      return;
    }

    const preset = this.getQualityPreset();

    // 1. Render background layer (blurred live video or virtual/custom image)
    this.drawBackgroundLayer(video, w, h);

    // 2. Render segmented person foreground onto scratch canvas with smooth feathered mask
    const fgCtx = this.fgCtx;
    fgCtx.save();
    fgCtx.globalCompositeOperation = 'source-over';
    fgCtx.clearRect(0, 0, w, h);
    fgCtx.filter = this.config.softLighting
      ? 'brightness(1.06) contrast(1.03) saturate(1.03)'
      : 'none';
    fgCtx.drawImage(video, 0, 0, w, h);

    fgCtx.globalCompositeOperation = 'destination-in';
    const featherPx = this.config.edgeEnhancement
      ? preset.maskFeatherPx
      : Math.max(1.2, preset.maskFeatherPx * 0.6);
    fgCtx.filter = `blur(${featherPx}px)`;
    fgCtx.drawImage(this.maskCanvas, 0, 0, w, h);
    fgCtx.restore();

    // 3. Composite crisp person cleanly over background
    this.outputCtx.save();
    this.outputCtx.globalCompositeOperation = 'source-over';
    this.outputCtx.filter = 'none';
    this.outputCtx.drawImage(this.fgCanvas, 0, 0, w, h);
    this.outputCtx.restore();
  }
}

/**
 * Official LiveKit TrackProcessor implementation so outgoing camera tracks published
 * to LiveKit carry the real AI-segmented blur/virtual background for BOTH local and remote users.
 */
export class MeetUpLiveKitVideoProcessor
  implements TrackProcessor<Track.Kind.Video, VideoProcessorOptions>
{
  name = 'meetup-ai-visual-effects';
  processedTrack?: MediaStreamTrack;

  private compositor: BackgroundCompositor | null = null;
  private config: VisualEffectsConfig;
  private onStatusChange?: (status: VisualEffectsStatus) => void;

  constructor(
    initialConfig: VisualEffectsConfig,
    onStatusChange?: (status: VisualEffectsStatus) => void
  ) {
    this.config = { ...initialConfig };
    this.onStatusChange = onStatusChange;
  }

  async init(opts: VideoProcessorOptions): Promise<void> {
    if (this.compositor) {
      this.compositor.destroy();
    }
    this.compositor = new BackgroundCompositor(this.config, this.onStatusChange);
    // LiveKit attaches opts.track to opts.element right AFTER init() resolves,
    // so capture the output canvas track synchronously and start polling readyState.
    this.processedTrack = this.compositor.ensureCapturedTrack();
    this.compositor.setSourceVideo((opts.element as HTMLVideoElement | undefined) ?? null);
    this.compositor.start();
  }

  async restart(opts: VideoProcessorOptions): Promise<void> {
    if (!this.compositor) {
      await this.init(opts);
      return;
    }
    this.compositor.setSourceVideo((opts.element as HTMLVideoElement | undefined) ?? null);
    this.processedTrack = this.compositor.ensureCapturedTrack();
    this.compositor.start();
  }

  updateConfig(nextConfig: VisualEffectsConfig): void {
    this.config = { ...nextConfig };
    this.compositor?.updateConfig(nextConfig);
  }

  retry(): void {
    this.compositor?.retryModel();
  }

  async destroy(): Promise<void> {
    if (this.compositor) {
      this.compositor.destroy();
      this.compositor = null;
    }
    this.processedTrack = undefined;
  }
}

/**
 * Standalone MediaStream visual effects pipeline for Pre-Join Lobby and WebRTC P2P fallback.
 * Bypasses processing completely when effects are OFF so raw camera stays untouched.
 */
export class StandaloneVideoEffectsPipeline {
  private compositor: BackgroundCompositor | null = null;
  private hiddenVideo: HTMLVideoElement | null = null;
  private rawStream: MediaStream | null = null;
  private config: VisualEffectsConfig;
  private onStatusChange?: (status: VisualEffectsStatus) => void;
  private outputStream: MediaStream | null = null;

  constructor(
    initialConfig: VisualEffectsConfig,
    onStatusChange?: (status: VisualEffectsStatus) => void
  ) {
    this.config = { ...initialConfig };
    this.onStatusChange = onStatusChange;
  }

  private teardownCompositor(): void {
    if (this.compositor) {
      this.compositor.destroy();
      this.compositor = null;
    }
    if (this.hiddenVideo) {
      try {
        this.hiddenVideo.pause();
        this.hiddenVideo.srcObject = null;
      } catch {
        // Ignore
      }
      this.hiddenVideo = null;
    }
    this.outputStream = null;
  }

  setInputStream(rawStream: MediaStream | null): MediaStream | null {
    this.rawStream = rawStream;
    return this.sync();
  }

  updateConfig(nextConfig: VisualEffectsConfig): MediaStream | null {
    const wasActive = isVisualEffectsActive(this.config);
    const willBeActive = isVisualEffectsActive(nextConfig);
    this.config = { ...nextConfig };

    if (wasActive && willBeActive && this.compositor && this.outputStream) {
      this.compositor.updateConfig(nextConfig);
      return this.outputStream;
    }
    return this.sync();
  }

  retry(): void {
    this.compositor?.retryModel();
  }

  private sync(): MediaStream | null {
    const raw = this.rawStream;
    const liveVideos = raw
      ? raw.getVideoTracks().filter((t) => t.readyState === 'live' && t.enabled && !t.muted)
      : [];
    const liveAudios = raw ? raw.getAudioTracks().filter((t) => t.readyState === 'live') : [];

    // No active camera track OR no effect enabled -> cleanly bypass canvas & AI
    if (!raw || liveVideos.length === 0 || !isVisualEffectsActive(this.config)) {
      this.teardownCompositor();
      if (!isVisualEffectsActive(this.config)) {
        this.onStatusChange?.({
          state: 'idle',
          delegate: cachedSegmenter?.delegate ?? null,
          message: null,
        });
      }
      return raw;
    }

    const support = checkVisualEffectsSupport();
    if (!support.supported) {
      this.teardownCompositor();
      this.onStatusChange?.({
        state: 'unsupported',
        delegate: null,
        message: support.reason || 'AI visual effects are not supported in this browser.',
      });
      return raw;
    }

    // Build hidden video feeding the compositor from the raw camera track
    if (!this.hiddenVideo) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      this.hiddenVideo = video;
    }

    const videoOnlyRaw = new MediaStream(liveVideos);
    this.hiddenVideo.srcObject = videoOnlyRaw;
    this.hiddenVideo.play().catch(() => {});

    if (!this.compositor) {
      this.compositor = new BackgroundCompositor(this.config, this.onStatusChange);
    } else {
      this.compositor.updateConfig(this.config);
    }

    this.compositor.setSourceVideo(this.hiddenVideo);
    const processedVideoTrack = this.compositor.ensureCapturedTrack();
    this.compositor.start();

    this.outputStream = new MediaStream([processedVideoTrack, ...liveAudios]);
    return this.outputStream;
  }

  destroy(): void {
    this.teardownCompositor();
    this.rawStream = null;
  }
}
