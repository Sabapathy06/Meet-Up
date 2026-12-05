import React, { useEffect, useState } from 'react';

export interface DefaultAvatarPreset {
  id: string;
  label: string;
  gradient: string;
  accent: string;
  ring: string;
  pattern: 'orbit' | 'wave' | 'prism' | 'pulse' | 'aurora' | 'crest';
}

export const DEFAULT_AVATAR_PRESETS: DefaultAvatarPreset[] = [
  {
    id: 'aurora-blue',
    label: 'Aurora Blue',
    gradient: 'from-[#2563eb] via-[#1d4ed8] to-[#0891b2]',
    accent: '#93c5fd',
    ring: 'ring-blue-400/40',
    pattern: 'aurora',
  },
  {
    id: 'emerald-pulse',
    label: 'Emerald Pulse',
    gradient: 'from-[#059669] via-[#10b981] to-[#0d9488]',
    accent: '#a7f3d0',
    ring: 'ring-emerald-400/40',
    pattern: 'pulse',
  },
  {
    id: 'violet-orbit',
    label: 'Violet Orbit',
    gradient: 'from-[#6d28d9] via-[#7c3aed] to-[#4f46e5]',
    accent: '#ddd6fe',
    ring: 'ring-violet-400/40',
    pattern: 'orbit',
  },
  {
    id: 'amber-glow',
    label: 'Amber Glow',
    gradient: 'from-[#d97706] via-[#f59e0b] to-[#ea580c]',
    accent: '#fde68a',
    ring: 'ring-amber-400/40',
    pattern: 'crest',
  },
  {
    id: 'rose-prism',
    label: 'Rose Prism',
    gradient: 'from-[#e11d48] via-[#ec4899] to-[#9333ea]',
    accent: '#fbcfe8',
    ring: 'ring-rose-400/40',
    pattern: 'prism',
  },
  {
    id: 'cyan-wave',
    label: 'Cyan Wave',
    gradient: 'from-[#0284c7] via-[#06b6d4] to-[#14b8a6]',
    accent: '#cffafe',
    ring: 'ring-cyan-400/40',
    pattern: 'wave',
  },
];

const INITIALS_GRADIENTS = [
  'from-[#2563eb] to-[#7c3aed]',
  'from-[#0891b2] to-[#2563eb]',
  'from-[#059669] to-[#0891b2]',
  'from-[#7c3aed] to-[#db2777]',
  'from-[#d97706] to-[#e11d48]',
  'from-[#4f46e5] to-[#06b6d4]',
];

export function getInitials(name?: string | null): string {
  const cleaned = (name || '')
    .replace(/\(You\)/gi, '')
    .trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function pickInitialsGradient(seed?: string | null): string {
  const key = seed || 'meetup';
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return INITIALS_GRADIENTS[hash % INITIALS_GRADIENTS.length];
}

export function getDefaultAvatarPreset(id?: string | null): DefaultAvatarPreset | null {
  if (!id) return null;
  return DEFAULT_AVATAR_PRESETS.find((p) => p.id === id) || null;
}

function PresetGlyph({ preset }: { preset: DefaultAvatarPreset }) {
  switch (preset.pattern) {
    case 'orbit':
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="22" fill="none" stroke={preset.accent} strokeOpacity="0.28" strokeWidth="2" />
          <ellipse cx="32" cy="32" rx="24" ry="10" fill="none" stroke={preset.accent} strokeOpacity="0.45" strokeWidth="2" transform="rotate(-24 32 32)" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
        </svg>
      );
    case 'pulse':
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="24" fill="none" stroke={preset.accent} strokeOpacity="0.25" strokeWidth="1.5" strokeDasharray="4 4" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
          <circle cx="48" cy="18" r="3.5" fill={preset.accent} fillOpacity="0.85" />
        </svg>
      );
    case 'prism':
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <polygon points="32,6 56,48 8,48" fill="none" stroke={preset.accent} strokeOpacity="0.3" strokeWidth="2" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
        </svg>
      );
    case 'wave':
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <path d="M6 22 Q20 12 32 22 T58 22" fill="none" stroke={preset.accent} strokeOpacity="0.35" strokeWidth="2.5" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
        </svg>
      );
    case 'crest':
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <path d="M12 18 L32 8 L52 18" fill="none" stroke={preset.accent} strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
        </svg>
      );
    case 'aurora':
    default:
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <path d="M8 16 C22 6, 42 26, 56 14" fill="none" stroke={preset.accent} strokeOpacity="0.4" strokeWidth="3" strokeLinecap="round" />
          <circle cx="32" cy="24" r="9" fill="white" fillOpacity="0.92" />
          <path d="M16 50c2.5-8.5 9.2-13 16-13s13.5 4.5 16 13" fill="white" fillOpacity="0.88" />
        </svg>
      );
  }
}

export type ParticipantAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'tile' | 'compact-tile';

const SIZE_CLASSES: Record<ParticipantAvatarSize, { box: string; text: string }> = {
  xs: { box: 'h-6 w-6', text: 'text-[10px]' },
  sm: { box: 'h-8 w-8', text: 'text-[11px]' },
  md: { box: 'h-9 w-9', text: 'text-xs' },
  lg: { box: 'h-14 w-14', text: 'text-lg' },
  xl: { box: 'h-20 w-20', text: 'text-2xl' },
  '2xl': { box: 'h-24 w-24', text: 'text-3xl' },
  tile: { box: 'h-16 w-16 sm:h-20 sm:w-20 md:h-24 md:w-24', text: 'text-xl sm:text-2xl md:text-3xl' },
  'compact-tile': { box: 'h-12 w-12 sm:h-14 sm:w-14', text: 'text-sm sm:text-base' },
};

export interface ParticipantAvatarProps {
  name: string;
  userId?: string;
  avatarUrl?: string | null;
  defaultAvatar?: string | null;
  size?: ParticipantAvatarSize;
  isActiveSpeaker?: boolean;
  className?: string;
}

/**
 * Reusable circular participant avatar with 3-tier display priority:
 * 1. User's uploaded/linked profile photo (with graceful onError fallback)
 * 2. User's selected default avatar preset
 * 3. Generated initials avatar with deterministic accessible gradient
 */
export const ParticipantAvatar = React.memo(function ParticipantAvatar({
  name,
  userId,
  avatarUrl,
  defaultAvatar,
  size = 'md',
  isActiveSpeaker = false,
  className = '',
}: ParticipantAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setImgFailed(false);
    setRetryCount(0);
  }, [avatarUrl]);

  const sizeStyle = SIZE_CLASSES[size];
  const cleanUrl = avatarUrl && avatarUrl.trim() ? avatarUrl.trim() : null;
  const effectiveSrc =
    cleanUrl && retryCount > 0 && cleanUrl.startsWith('/api/uploads/')
      ? `${cleanUrl}${cleanUrl.includes('?') ? '&' : '?'}r=${retryCount}`
      : cleanUrl;
  const preset = getDefaultAvatarPreset(defaultAvatar);
  const initials = getInitials(name);
  const initialsGradient = pickInitialsGradient(userId || name);

  const ringClass = isActiveSpeaker
    ? 'ring-2 ring-[#10b981] ring-offset-2 ring-offset-[#131b2e]'
    : 'ring-1 ring-white/15';

  const handleImgError = () => {
    if (cleanUrl && cleanUrl.startsWith('/api/uploads/') && retryCount < 1) {
      window.setTimeout(() => {
        setRetryCount((prev) => prev + 1);
      }, 900);
      return;
    }
    setImgFailed(true);
  };

  // Priority 1: Uploaded / linked profile photo
  if (effectiveSrc && !imgFailed) {
    return (
      <div
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-800 shadow-md ${sizeStyle.box} ${ringClass} ${className}`}
      >
        <img
          src={effectiveSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={handleImgError}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Priority 2: Selected default avatar preset
  if (preset) {
    return (
      <div
        aria-label={name}
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${preset.gradient} shadow-md ${sizeStyle.box} ${
          isActiveSpeaker ? 'ring-2 ring-[#10b981] ring-offset-2 ring-offset-[#131b2e]' : `ring-1 ${preset.ring}`
        } ${className}`}
      >
        <PresetGlyph preset={preset} />
      </div>
    );
  }

  // Priority 3: Generated initials avatar
  return (
    <div
      aria-label={name}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${initialsGradient} font-bold tracking-tight text-white shadow-md select-none ${sizeStyle.box} ${sizeStyle.text} ${ringClass} ${className}`}
    >
      {initials}
    </div>
  );
});
