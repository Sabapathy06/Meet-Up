import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CameraOff,
  Check,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  SunMedium,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BlurIntensity,
  EffectsQualityMode,
  VirtualBackgroundId,
  VisualEffectsConfig,
  VisualEffectsStatus,
} from '../types/connectmeet';
import {
  BLUR_INTENSITY_OPTIONS,
  BUILT_IN_VIRTUAL_BACKGROUNDS,
  createDefaultVisualEffectsConfig,
  getActiveEffectLabel,
  isVisualEffectsActive,
  QUALITY_MODE_OPTIONS,
  validateAndLoadCustomBackgroundFile,
} from '../lib/visualEffectsCatalog';

type EffectsTab = 'blur' | 'backgrounds' | 'upload' | 'appearance';

interface VisualEffectsPanelProps {
  config: VisualEffectsConfig;
  status: VisualEffectsStatus;
  cameraEnabled: boolean;
  variant?: 'lobby' | 'meeting';
  onChange: (next: VisualEffectsConfig) => void;
  onRetry?: () => void;
  onClose?: () => void;
}

export function VisualEffectsPanel({
  config,
  status,
  cameraEnabled,
  variant = 'meeting',
  onChange,
  onRetry,
  onClose,
}: VisualEffectsPanelProps) {
  const [activeTab, setActiveTab] = useState<EffectsTab>(() => {
    if (config.mode === 'custom') return 'upload';
    if (config.mode === 'blur') return 'blur';
    return 'backgrounds';
  });
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isMeeting = variant === 'meeting';
  const hasActiveEffect = isVisualEffectsActive(config);
  const activeLabel = getActiveEffectLabel(config);
  const disabledByCamera = !cameraEnabled;

  const handleSelectOriginal = () => {
    onChange({
      ...config,
      mode: 'none',
      softLighting: false,
    });
  };

  const handleSelectBlur = (blurIntensity: BlurIntensity) => {
    if (disabledByCamera) return;
    onChange({
      ...config,
      mode: 'blur',
      blurIntensity,
    });
  };

  const handleSelectVirtual = (virtualBackgroundId: VirtualBackgroundId) => {
    if (disabledByCamera) return;
    onChange({
      ...config,
      mode: 'virtual',
      virtualBackgroundId,
    });
  };

  const handleSelectCustom = () => {
    if (disabledByCamera || !config.customBackgroundUrl) return;
    onChange({
      ...config,
      mode: 'custom',
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setUploadBusy(true);
    try {
      const { url, name } = await validateAndLoadCustomBackgroundFile(file);
      onChange({
        ...config,
        mode: cameraEnabled ? 'custom' : config.mode,
        customBackgroundUrl: url,
        customBackgroundName: name,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load image file.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleRemoveCustom = () => {
    setUploadError(null);
    onChange({
      ...config,
      mode: config.mode === 'custom' ? 'none' : config.mode,
      customBackgroundUrl: null,
      customBackgroundName: null,
    });
  };

  const handleResetAll = () => {
    setUploadError(null);
    const defaults = createDefaultVisualEffectsConfig();
    onChange({
      ...defaults,
      customBackgroundUrl: config.customBackgroundUrl,
      customBackgroundName: config.customBackgroundName,
    });
  };

  const handleQualityChange = (qualityMode: EffectsQualityMode) => {
    onChange({
      ...config,
      qualityMode,
    });
  };

  const panelSurface = isMeeting
    ? 'bg-[#0f172a]/96 backdrop-blur-2xl border border-white/15 text-[#dae2fd] shadow-2xl shadow-black/60'
    : 'surface-card text-[#0f2350] dark:text-[#dae2fd]';

  const subtleBorder = isMeeting
    ? 'border-white/10'
    : 'border-[#0f2350]/10 dark:border-white/10';

  const mutedText = isMeeting
    ? 'text-slate-400'
    : 'text-slate-500 dark:text-slate-400';

  const headingText = isMeeting
    ? 'text-white'
    : 'text-[#0f2350] dark:text-white';

  const tabBarBg = isMeeting
    ? 'bg-white/6 border border-white/10'
    : 'bg-slate-100/90 dark:bg-white/6 border border-[#0f2350]/8 dark:border-white/10';

  return (
    <div className={`rounded-2xl overflow-hidden flex flex-col ${panelSurface}`}>
      {/* Header */}
      <div className={`px-4 py-3 border-b ${subtleBorder} flex items-center justify-between gap-3 shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd] shrink-0">
            <Wand2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className={`text-sm font-semibold leading-tight truncate ${headingText}`}>
              Visual Effects
            </h3>
            <p className={`text-[11px] truncate ${mutedText}`}>
              Active: <span className="font-medium text-[#2563eb] dark:text-[#93c5fd]">{activeLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasActiveEffect && (
            <button
              type="button"
              onClick={handleResetAll}
              title="Reset to original camera"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isMeeting
                  ? 'bg-white/8 hover:bg-white/15 text-slate-200'
                  : 'border border-[#0f2350]/12 dark:border-white/12 hover:bg-slate-100 dark:hover:bg-white/8 text-slate-700 dark:text-slate-200'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close visual effects panel"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isMeeting
                  ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Camera-OFF notice (strictly keeps camera off; never auto-activates) */}
      {disabledByCamera && (
        <div
          className={`mx-4 mt-3 rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
            isMeeting
              ? 'border-amber-400/30 bg-amber-500/10 text-amber-200'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'
          }`}
        >
          <CameraOff className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Camera is turned off</p>
            <p className="text-[11px] opacity-90 mt-0.5">
              Turn on your camera to apply blur or virtual backgrounds. Your profile avatar stays visible while camera is off.
            </p>
          </div>
        </div>
      )}

      {/* AI Loading Indicator */}
      {cameraEnabled && status.state === 'loading' && (
        <div
          className={`mx-4 mt-3 rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${
            isMeeting
              ? 'border-[#2563eb]/35 bg-[#2563eb]/15 text-blue-100'
              : 'border-[#2563eb]/30 bg-[#2563eb]/10 text-[#1d4ed8] dark:text-blue-200'
          }`}
        >
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span className="font-medium">
            {status.message || 'Preparing AI Background Effects...'}
          </span>
        </div>
      )}

      {/* Error / Unsupported Notice with Retry + Original fallback */}
      {cameraEnabled && (status.state === 'error' || status.state === 'unsupported') && (
        <div
          className={`mx-4 mt-3 rounded-xl border px-3.5 py-2.5 space-y-2 text-xs ${
            isMeeting
              ? 'border-rose-400/35 bg-rose-500/12 text-rose-100'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
            <p className="leading-relaxed">
              {status.message || 'AI background processing encountered an issue. Showing original camera feed.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pl-6">
            {status.state === 'error' && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] hover:bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Retry AI Effects
              </button>
            )}
            <button
              type="button"
              onClick={handleSelectOriginal}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                isMeeting
                  ? 'bg-white/10 hover:bg-white/15 text-white'
                  : 'bg-slate-200/80 dark:bg-white/10 text-slate-800 dark:text-white'
              }`}
            >
              Use Original
            </button>
          </div>
        </div>
      )}

      {/* Category Tabs */}
      <div className="px-4 pt-3 shrink-0">
        <div className={`grid grid-cols-4 gap-1 rounded-xl p-1 text-[11px] font-semibold ${tabBarBg}`}>
          {(
            [
              ['backgrounds', 'Backgrounds', ImageIcon],
              ['blur', 'Blur', Sparkles],
              ['upload', 'Upload', Upload],
              ['appearance', 'Adjust', SlidersHorizontal],
            ] as const
          ).map(([tabId, label, Icon]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 transition-colors cursor-pointer ${
                activeTab === tabId
                  ? 'bg-[#2563eb] text-white shadow-xs'
                  : isMeeting
                    ? 'text-slate-300 hover:text-white hover:bg-white/6'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        className={`p-4 overflow-y-auto space-y-4 ${
          isMeeting ? 'max-h-[46vh] sm:max-h-[380px]' : 'max-h-[360px]'
        }`}
      >
        {/* Quick Original Camera Option (always 1 click away on Background & Blur tabs) */}
        {(activeTab === 'backgrounds' || activeTab === 'blur') && (
          <button
            type="button"
            onClick={handleSelectOriginal}
            className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
              config.mode === 'none'
                ? 'border-[#2563eb] bg-[#2563eb]/12'
                : isMeeting
                  ? 'border-white/10 bg-white/4 hover:bg-white/8'
                  : 'border-[#0f2350]/10 dark:border-white/10 bg-slate-50/80 dark:bg-white/4 hover:bg-slate-100 dark:hover:bg-white/8'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-lg shrink-0 ${
                  config.mode === 'none'
                    ? 'bg-[#2563eb] text-white'
                    : isMeeting
                      ? 'bg-white/10 text-slate-300'
                      : 'bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Ban className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className={`text-xs font-semibold ${headingText}`}>None (Original Camera)</p>
                <p className={`text-[11px] truncate ${mutedText}`}>
                  Disable background blur and virtual replacement
                </p>
              </div>
            </div>
            {config.mode === 'none' && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2563eb] text-white shrink-0">
                <Check className="h-3 w-3" />
              </span>
            )}
          </button>
        )}

        {/* TAB 1: VIRTUAL BACKGROUNDS (10 built-in options) */}
        {activeTab === 'backgrounds' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {BUILT_IN_VIRTUAL_BACKGROUNDS.map((bg) => {
              const selected = config.mode === 'virtual' && config.virtualBackgroundId === bg.id;
              return (
                <button
                  key={bg.id}
                  type="button"
                  disabled={disabledByCamera}
                  onClick={() => handleSelectVirtual(bg.id)}
                  className={`group relative aspect-video overflow-hidden rounded-xl border text-left transition-all ${
                    disabledByCamera
                      ? 'opacity-45 cursor-not-allowed'
                      : 'cursor-pointer hover:scale-[1.015]'
                  } ${
                    selected
                      ? 'border-[#2563eb] ring-2 ring-[#2563eb]/60'
                      : isMeeting
                        ? 'border-white/12 hover:border-white/30'
                        : 'border-[#0f2350]/12 dark:border-white/12 hover:border-[#2563eb]/50'
                  }`}
                >
                  {bg.kind === 'image' && bg.url ? (
                    <img
                      src={bg.url}
                      alt={bg.label}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className="h-full w-full"
                      style={{ background: bg.previewCss }}
                      aria-hidden="true"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 py-1.5">
                    <p className="text-[11px] font-medium text-white truncate">{bg.label}</p>
                  </div>
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2563eb] text-white shadow">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 2: BACKGROUND BLUR */}
        {activeTab === 'blur' && (
          <div className="space-y-2.5">
            {BLUR_INTENSITY_OPTIONS.map((opt) => {
              const selected = config.mode === 'blur' && config.blurIntensity === opt.id;
              const previewBlurClass =
                opt.id === 'light'
                  ? 'blur-[2px]'
                  : opt.id === 'standard'
                    ? 'blur-[5px]'
                    : 'blur-[9px]';
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabledByCamera}
                  onClick={() => handleSelectBlur(opt.id)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                    disabledByCamera ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    selected
                      ? 'border-[#2563eb] bg-[#2563eb]/12'
                      : isMeeting
                        ? 'border-white/10 bg-white/4 hover:bg-white/8'
                        : 'border-[#0f2350]/10 dark:border-white/10 bg-slate-50/70 dark:bg-white/4 hover:bg-slate-100 dark:hover:bg-white/8'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative h-10 w-16 overflow-hidden rounded-lg border border-white/15 bg-slate-900 shrink-0">
                      <div
                        className={`h-full w-full bg-gradient-to-br from-sky-500/70 via-indigo-600/70 to-violet-700/70 ${previewBlurClass}`}
                      />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="h-4 w-4 rounded-full bg-white/90 shadow-xs" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className={`text-xs font-semibold ${headingText}`}>{opt.label}</p>
                      <p className={`text-[11px] truncate ${mutedText}`}>{opt.description}</p>
                    </div>
                  </div>
                  {selected && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2563eb] text-white shrink-0">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 3: CUSTOM BACKGROUND UPLOAD */}
        {activeTab === 'upload' && (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            {config.customBackgroundUrl ? (
              <div
                className={`rounded-xl border overflow-hidden ${
                  config.mode === 'custom'
                    ? 'border-[#2563eb] ring-1 ring-[#2563eb]/50'
                    : subtleBorder
                }`}
              >
                <div className="relative aspect-video bg-slate-950">
                  <img
                    src={config.customBackgroundUrl}
                    alt={config.customBackgroundName || 'Custom background'}
                    className="h-full w-full object-cover"
                  />
                  {config.mode === 'custom' && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white shadow">
                      <Check className="h-3 w-3" />
                      Applied
                    </span>
                  )}
                </div>
                <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-xs font-medium truncate max-w-[180px] ${headingText}`}>
                    {config.customBackgroundName || 'Custom Background'}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {config.mode !== 'custom' && (
                      <button
                        type="button"
                        disabled={disabledByCamera}
                        onClick={handleSelectCustom}
                        className="rounded-lg bg-[#2563eb] hover:bg-blue-600 disabled:opacity-45 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        Apply
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={uploadBusy}
                      onClick={() => fileInputRef.current?.click()}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                        isMeeting
                          ? 'bg-white/10 hover:bg-white/15 text-white'
                          : 'border border-[#0f2350]/12 dark:border-white/12 hover:bg-slate-100 dark:hover:bg-white/8 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveCustom}
                      title="Remove custom image"
                      className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadBusy}
                onClick={() => fileInputRef.current?.click()}
                className={`w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors cursor-pointer ${
                  isMeeting
                    ? 'border-white/15 hover:border-[#2563eb]/60 bg-white/3 hover:bg-white/6'
                    : 'border-slate-300 dark:border-white/15 hover:border-[#2563eb] bg-slate-50/70 dark:bg-white/3'
                }`}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd]">
                  {uploadBusy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Upload className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <p className={`text-xs font-semibold ${headingText}`}>
                    {uploadBusy ? 'Processing image...' : 'Upload Custom Background'}
                  </p>
                  <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                    JPG, JPEG, PNG, or WebP · Max 10 MB · Recommended 16:9
                  </p>
                </div>
              </button>
            )}

            {uploadError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 flex items-start gap-2 text-xs text-rose-500 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: APPEARANCE ENHANCEMENTS & QUALITY MODE */}
        {activeTab === 'appearance' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
                Natural Enhancements
              </p>

              <label
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  disabledByCamera ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                } ${subtleBorder} ${isMeeting ? 'bg-white/4' : 'bg-slate-50/70 dark:bg-white/4'}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <SunMedium className="h-4 w-4 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold ${headingText}`}>Soft Lighting Enhancement</p>
                    <p className={`text-[11px] ${mutedText}`}>
                      Gentle exposure balance for dim rooms
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={disabledByCamera}
                  checked={config.softLighting}
                  onChange={(e) => onChange({ ...config, softLighting: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                />
              </label>

              <label
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  disabledByCamera ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                } ${subtleBorder} ${isMeeting ? 'bg-white/4' : 'bg-slate-50/70 dark:bg-white/4'}`}
              >
                <div className="min-w-0">
                  <p className={`text-xs font-semibold ${headingText}`}>
                    Background Color Correction
                  </p>
                  <p className={`text-[11px] ${mutedText}`}>
                    Subtle contrast & tone balance behind you
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={disabledByCamera}
                  checked={config.backgroundColorCorrection}
                  onChange={(e) =>
                    onChange({ ...config, backgroundColorCorrection: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                />
              </label>

              <label
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  disabledByCamera ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                } ${subtleBorder} ${isMeeting ? 'bg-white/4' : 'bg-slate-50/70 dark:bg-white/4'}`}
              >
                <div className="min-w-0">
                  <p className={`text-xs font-semibold ${headingText}`}>Natural Edge Smoothing</p>
                  <p className={`text-[11px] ${mutedText}`}>
                    Refines hair & shoulder cutout edges
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={disabledByCamera}
                  checked={config.edgeEnhancement}
                  onChange={(e) => onChange({ ...config, edgeEnhancement: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
                  Processing Quality
                </p>
                <span className="text-[10px] font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                  {QUALITY_MODE_OPTIONS.find((q) => q.id === config.qualityMode)?.badge || '720p HD'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {QUALITY_MODE_OPTIONS.map((opt) => {
                  const selected = config.qualityMode === opt.id;
                  const isHighRes = opt.maxHeight >= 1080;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleQualityChange(opt.id)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#2563eb] bg-[#2563eb]/15 ring-1 ring-[#2563eb]/40'
                          : isMeeting
                            ? 'border-white/10 bg-white/4 hover:bg-white/8'
                            : 'border-[#0f2350]/10 dark:border-white/10 bg-slate-50/70 dark:bg-white/4 hover:bg-slate-100 dark:hover:bg-white/8'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <p className={`text-xs font-semibold ${headingText}`}>{opt.label}</p>
                        {isHighRes && (
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${
                              selected
                                ? 'bg-[#2563eb] text-white'
                                : 'bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd]'
                            }`}
                          >
                            {opt.maxHeight === 2160
                              ? '4K'
                              : opt.maxHeight === 1440
                                ? '2K'
                                : 'FHD'}
                          </span>
                        )}
                      </div>
                      <p className={`text-[10px] leading-snug mt-0.5 ${mutedText}`}>
                        {opt.maxHeight}p · {opt.targetFps}fps
                      </p>
                    </button>
                  );
                })}
              </div>
              <p className={`text-[11px] ${mutedText}`}>
                {QUALITY_MODE_OPTIONS.find((q) => q.id === config.qualityMode)?.description}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
