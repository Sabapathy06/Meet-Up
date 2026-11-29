/**
 * Meet-Up Built-In Browser Session Recorder
 * Composites the active screen share or live participant video grid onto a 1280x720 canvas
 * and mixes local microphone + remote participant + remote screen audio tracks via WebAudio
 * into a standard MediaRecorder WebM/MP4 video recording.
 */

export interface RecordingAudioSource {
  id: string;
  stream: MediaStream | null;
}

export interface RecordingVideoSource {
  id: string;
  label: string;
  stream: MediaStream | null;
  isScreenShare?: boolean;
  mirror?: boolean;
}

export interface RecordingSourcesSnapshot {
  meetingTitle: string;
  meetingCode: string;
  videoSources: RecordingVideoSource[];
  audioSources: RecordingAudioSource[];
}

export interface CompletedSessionRecording {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
}

const CANVAS_W = 1280;
const CANVAS_H = 720;
const RECORD_FPS = 24;

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function isBrowserRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

export class MeetingSessionRecorder {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private connectedAudioTracks = new Map<string, MediaStreamAudioSourceNode>();
  private videoEls = new Map<string, { trackId: string; el: HTMLVideoElement }>();
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private rafId = 0;
  private lastDrawAt = 0;
  private startedAt = 0;
  private pausedAccumMs = 0;
  private pausedSince = 0;
  private isPaused = false;
  private stopped = false;
  private mimeType = 'video/webm';
  private getSnapshot: () => RecordingSourcesSnapshot;
  private onTick?: (elapsedSeconds: number) => void;
  private tickTimer = 0;

  constructor(
    getSnapshot: () => RecordingSourcesSnapshot,
    onTick?: (elapsedSeconds: number) => void
  ) {
    this.getSnapshot = getSnapshot;
    this.onTick = onTick;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for meeting recording.');
    }
    this.ctx = ctx;
  }

  async start(): Promise<void> {
    if (!isBrowserRecordingSupported()) {
      throw new Error('Browser recording is not supported on this device.');
    }

    this.chunks = [];
    this.stopped = false;
    this.isPaused = false;
    this.pausedAccumMs = 0;
    this.pausedSince = 0;

    // Set up WebAudio mixer for all local & remote audio tracks
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      this.audioDest = this.audioCtx.createMediaStreamDestination();
      // Keep audio stream alive with an ultra-quiet silent oscillator so MediaRecorder audio clock never stalls
      const silentOsc = this.audioCtx.createOscillator();
      const silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0.00001;
      silentOsc.connect(silentGain);
      silentGain.connect(this.audioDest);
      silentOsc.start();
    } catch {
      this.audioCtx = null;
      this.audioDest = null;
    }

    // Draw initial frame & sync tracks before creating captureStream
    this.syncAudioTracks(this.getSnapshot().audioSources);
    this.drawFrame();

    const canvasStream = this.canvas.captureStream(RECORD_FPS);
    const mixedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (this.audioDest) {
      mixedTracks.push(...this.audioDest.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(mixedTracks);

    const chosenMime = pickSupportedRecorderMime();
    this.mimeType = chosenMime || 'video/webm';

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: 2_000_000,
      audioBitsPerSecond: 128_000,
      ...(chosenMime ? { mimeType: chosenMime } : {}),
    };

    this.mediaRecorder = new MediaRecorder(combinedStream, recorderOptions);
    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.startedAt = Date.now();
    this.mediaRecorder.start(1000);
    this.scheduleDrawLoop();

    this.tickTimer = window.setInterval(() => {
      if (!this.stopped && !this.isPaused) {
        this.syncAudioTracks(this.getSnapshot().audioSources);
        this.onTick?.(this.getElapsedSeconds());
      }
    }, 1000);
  }

  getElapsedSeconds(): number {
    if (!this.startedAt) return 0;
    const now = this.isPaused && this.pausedSince ? this.pausedSince : Date.now();
    return Math.max(0, Math.floor((now - this.startedAt - this.pausedAccumMs) / 1000));
  }

  pause(): void {
    if (this.stopped || this.isPaused || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'recording') {
      try {
        this.mediaRecorder.pause();
        this.isPaused = true;
        this.pausedSince = Date.now();
      } catch {
        // Ignore if pause unsupported
      }
    }
  }

  resume(): void {
    if (this.stopped || !this.isPaused || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'paused') {
      try {
        this.mediaRecorder.resume();
        if (this.pausedSince) {
          this.pausedAccumMs += Date.now() - this.pausedSince;
          this.pausedSince = 0;
        }
        this.isPaused = false;
      } catch {
        // Ignore if resume unsupported
      }
    }
  }

  async stop(): Promise<CompletedSessionRecording> {
    if (this.stopped) {
      return {
        blob: new Blob(this.chunks, { type: this.mimeType }),
        mimeType: this.mimeType,
        durationSeconds: this.getElapsedSeconds(),
      };
    }
    this.stopped = true;
    const finalDuration = Math.max(1, this.getElapsedSeconds());

    if (this.tickTimer) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = 0;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }

    const recorder = this.mediaRecorder;
    const blob = await new Promise<Blob>((resolve) => {
      if (!recorder || recorder.state === 'inactive') {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
        return;
      }
      recorder.onstop = () => {
        const finalType = recorder.mimeType || this.mimeType || 'video/webm';
        this.mimeType = finalType;
        resolve(new Blob(this.chunks, { type: finalType }));
      };
      try {
        recorder.requestData();
      } catch {
        // Ignore
      }
      try {
        recorder.stop();
      } catch {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
      }
    });

    this.cleanupResources();
    return {
      blob,
      mimeType: this.mimeType.split(';')[0] || 'video/webm',
      durationSeconds: finalDuration,
    };
  }

  private cleanupResources() {
    this.videoEls.forEach(({ el }) => {
      try {
        el.pause();
        el.srcObject = null;
      } catch {
        // Ignore
      }
    });
    this.videoEls.clear();

    this.connectedAudioTracks.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    });
    this.connectedAudioTracks.clear();

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.audioDest = null;
    }
    this.mediaRecorder = null;
  }

  private syncAudioTracks(sources: RecordingAudioSource[]) {
    if (!this.audioCtx || !this.audioDest) return;
    const liveTrackIds = new Set<string>();

    for (const src of sources) {
      if (!src.stream) continue;
      for (const track of src.stream.getAudioTracks()) {
        if (track.readyState !== 'live') continue;
        liveTrackIds.add(track.id);
        if (!this.connectedAudioTracks.has(track.id)) {
          try {
            const node = this.audioCtx.createMediaStreamSource(new MediaStream([track]));
            node.connect(this.audioDest);
            this.connectedAudioTracks.set(track.id, node);
          } catch {
            // Ignore audio track connection error
          }
        }
      }
    }

    for (const [trackId, node] of this.connectedAudioTracks.entries()) {
      if (!liveTrackIds.has(trackId)) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
        this.connectedAudioTracks.delete(trackId);
      }
    }
  }

  private getOrCreateVideoElement(source: RecordingVideoSource): HTMLVideoElement | null {
    const liveTrack = source.stream
      ?.getVideoTracks()
      .find((t) => t.readyState === 'live' && t.enabled && !t.muted);
    if (!liveTrack) {
      const existing = this.videoEls.get(source.id);
      if (existing) {
        existing.el.pause();
        existing.el.srcObject = null;
        this.videoEls.delete(source.id);
      }
      return null;
    }

    const existing = this.videoEls.get(source.id);
    if (existing && existing.trackId === liveTrack.id) {
      return existing.el;
    }

    if (existing) {
      existing.el.pause();
      existing.el.srcObject = null;
    }

    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.autoplay = true;
    el.srcObject = new MediaStream([liveTrack]);
    el.play().catch(() => {});
    this.videoEls.set(source.id, { trackId: liveTrack.id, el });
    return el;
  }

  private scheduleDrawLoop() {
    const minIntervalMs = 1000 / RECORD_FPS;
    const loop = (ts: number) => {
      if (this.stopped) return;
      if (!this.isPaused && ts - this.lastDrawAt >= minIntervalMs) {
        this.lastDrawAt = ts;
        this.drawFrame();
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private drawVideoFit(
    el: HTMLVideoElement,
    x: number,
    y: number,
    w: number,
    h: number,
    mode: 'cover' | 'contain',
    mirror = false
  ) {
    if (el.readyState < 2 || !el.videoWidth || !el.videoHeight) return false;
    const vw = el.videoWidth;
    const vh = el.videoHeight;
    const videoRatio = vw / vh;
    const boxRatio = w / h;

    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(x, y, w, h);
    this.ctx.clip();

    if (mode === 'contain') {
      let dw = w;
      let dh = h;
      let dx = x;
      let dy = y;
      if (videoRatio > boxRatio) {
        dh = w / videoRatio;
        dy = y + (h - dh) / 2;
      } else {
        dw = h * videoRatio;
        dx = x + (w - dw) / 2;
      }
      this.ctx.drawImage(el, dx, dy, dw, dh);
    } else {
      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (videoRatio > boxRatio) {
        sw = vh * boxRatio;
        sx = (vw - sw) / 2;
      } else {
        sh = vw / boxRatio;
        sy = (vh - sh) / 2;
      }
      if (mirror) {
        this.ctx.translate(x + w, y);
        this.ctx.scale(-1, 1);
        this.ctx.drawImage(el, sx, sy, sw, sh, 0, 0, w, h);
      } else {
        this.ctx.drawImage(el, sx, sy, sw, sh, x, y, w, h);
      }
    }

    this.ctx.restore();
    return true;
  }

  private drawTilePlaceholder(x: number, y: number, w: number, h: number, label: string) {
    const grad = this.ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#162038');
    grad.addColorStop(1, '#0d1425');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(x, y, w, h);

    const initials = label
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'M';

    const radius = Math.min(w, h) * 0.14;
    this.ctx.beginPath();
    this.ctx.arc(x + w / 2, y + h / 2 - 8, radius, 0, Math.PI * 2);
    this.ctx.fillStyle = '#2563eb';
    this.ctx.fill();

    this.ctx.fillStyle = '#ffffff';
    this.ctx.font = `600 ${Math.max(18, Math.round(radius * 0.85))}px sans-serif`;
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(initials, x + w / 2, y + h / 2 - 8);
  }

  private drawLabelBadge(x: number, y: number, label: string) {
    this.ctx.font = '600 14px sans-serif';
    const textW = Math.min(260, this.ctx.measureText(label).width);
    const padX = 12;
    const pillH = 26;
    this.ctx.fillStyle = 'rgba(11, 19, 38, 0.78)';
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, textW + padX * 2, pillH, 13);
    this.ctx.fill();
    this.ctx.fillStyle = '#ffffff';
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(label.slice(0, 32), x + padX, y + pillH / 2);
  }

  private drawFrame() {
    const snap = this.getSnapshot();
    const ctx = this.ctx;

    // Dark canvas backdrop
    ctx.fillStyle = '#0b1326';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Prune unused video elements
    const activeIds = new Set(snap.videoSources.map((s) => s.id));
    for (const [id, entry] of this.videoEls.entries()) {
      if (!activeIds.has(id)) {
        entry.el.pause();
        entry.el.srcObject = null;
        this.videoEls.delete(id);
      }
    }

    const screenSource = snap.videoSources.find((s) => s.isScreenShare && s.stream);
    const camSources = snap.videoSources.filter((s) => !s.isScreenShare);

    const pad = 16;
    const headerH = 44;
    const stageY = headerH + 8;
    const stageH = CANVAS_H - stageY - pad;
    const stageW = CANVAS_W - pad * 2;

    if (screenSource) {
      const screenEl = this.getOrCreateVideoElement(screenSource);
      const sidebarW = camSources.length > 0 ? 230 : 0;
      const mainW = sidebarW > 0 ? stageW - sidebarW - 12 : stageW;

      ctx.fillStyle = '#070d1c';
      ctx.fillRect(pad, stageY, mainW, stageH);
      if (screenEl) {
        this.drawVideoFit(screenEl, pad, stageY, mainW, stageH, 'contain', false);
      } else {
        this.drawTilePlaceholder(pad, stageY, mainW, stageH, screenSource.label);
      }
      this.drawLabelBadge(pad + 12, stageY + stageH - 38, screenSource.label);

      if (sidebarW > 0) {
        const shown = camSources.slice(0, 4);
        const tileH = Math.floor((stageH - (shown.length - 1) * 10) / shown.length);
        const sx = pad + mainW + 12;
        shown.forEach((src, i) => {
          const sy = stageY + i * (tileH + 10);
          const el = this.getOrCreateVideoElement(src);
          const drew = el ? this.drawVideoFit(el, sx, sy, sidebarW, tileH, 'cover', src.mirror) : false;
          if (!drew) {
            this.drawTilePlaceholder(sx, sy, sidebarW, tileH, src.label);
          }
          this.drawLabelBadge(sx + 8, sy + tileH - 34, src.label);
        });
      }
    } else if (camSources.length > 0) {
      const shown = camSources.slice(0, 9);
      const cols = shown.length === 1 ? 1 : shown.length <= 4 ? 2 : 3;
      const rows = Math.ceil(shown.length / cols);
      const gap = 12;
      const cellW = Math.floor((stageW - gap * (cols - 1)) / cols);
      const cellH = Math.floor((stageH - gap * (rows - 1)) / rows);

      shown.forEach((src, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = pad + col * (cellW + gap);
        const y = stageY + row * (cellH + gap);
        const el = this.getOrCreateVideoElement(src);
        const drew = el ? this.drawVideoFit(el, x, y, cellW, cellH, 'cover', src.mirror) : false;
        if (!drew) {
          this.drawTilePlaceholder(x, y, cellW, cellH, src.label);
        }
        this.drawLabelBadge(x + 12, y + cellH - 38, src.label);
      });
    } else {
      this.drawTilePlaceholder(pad, stageY, stageW, stageH, snap.meetingTitle || 'Meet-Up');
    }

    // Subtle top recording bar metadata
    ctx.fillStyle = 'rgba(11, 19, 38, 0.9)';
    ctx.fillRect(0, 0, CANVAS_W, headerH);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(24, headerH / 2, 5, 0, Math.PI * 2);
    ctx.fill();

    const elapsed = this.getElapsedSeconds();
    const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ss = String(elapsed % 60).padStart(2, '0');
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`REC ${mm}:${ss}  ·  ${snap.meetingTitle.slice(0, 56)}`, 38, headerH / 2);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 13px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`Meet-Up  ·  ${snap.meetingCode}`, CANVAS_W - 20, headerH / 2);
  }
}
