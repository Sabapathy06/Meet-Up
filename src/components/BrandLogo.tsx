import React, { useState } from 'react';

interface ConnectMeetLogoProps {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export function ConnectMeetLogo({
  compact = false,
  size = 'md',
  showTagline = false,
}: ConnectMeetLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const iconBoxClass =
    size === 'lg'
      ? 'h-11 w-11 rounded-xl p-1'
      : size === 'sm'
        ? 'h-8 w-8 rounded-lg p-0.5'
        : 'h-9 w-9 rounded-xl p-0.5';

  const wordmarkClass =
    size === 'lg'
      ? 'text-xl'
      : size === 'sm'
        ? 'text-base'
        : 'text-[19px]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`inline-flex items-center justify-center bg-white ring-1 ring-[#0f2350]/10 dark:ring-white/15 shadow-xs shrink-0 overflow-hidden ${iconBoxClass}`}
      >
        {!imgFailed ? (
          <img
            src="/meetup-icon.png"
            alt="MeetUp logo"
            width={size === 'lg' ? 44 : size === 'sm' ? 32 : 36}
            height={size === 'lg' ? 44 : size === 'sm' ? 32 : 36}
            decoding="async"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-contain"
          />
        ) : (
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="h-full w-full"
          >
            <defs>
              <linearGradient id="cmBrandGrad" x1="3" y1="3" x2="29" y2="29" gradientUnits="userSpaceOnUse">
                <stop stopColor="#2563EB" />
                <stop offset="1" stopColor="#0891B2" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="28" height="28" rx="9" fill="url(#cmBrandGrad)" />
            <rect x="7.5" y="10.5" width="11.5" height="11" rx="3" fill="white" fillOpacity="0.96" />
            <path
              d="M20.5 13.7L24.7 11.2C25.35 10.8 26.2 11.27 26.2 12.04V19.96C26.2 20.73 25.35 21.2 24.7 20.8L20.5 18.3V13.7Z"
              fill="#DBEAFE"
            />
          </svg>
        )}
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span
            className={`font-display ${wordmarkClass} font-extrabold tracking-tight text-[#0f2350] dark:text-white`}
          >
            Meet-Up
          </span>
          {showTagline && (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Video Conferencing & Collaboration
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export const VIRTUAL_BACKGROUNDS = [
  {
    id: 'office' as const,
    label: 'Modern Office',
    url: '/src/assets/images/bg_virtual_office_1795618382356.jpg',
  },
  {
    id: 'skyline' as const,
    label: 'Twilight Skyline',
    url: '/src/assets/images/bg_virtual_skyline_1795618399409.jpg',
  },
  {
    id: 'studio' as const,
    label: 'Acoustic Studio',
    url: '/src/assets/images/bg_virtual_studio_1795618384365.jpg',
  },
];

export const HERO_CONFERENCE_IMAGE = '/src/assets/images/hero_conference_room_1795618388105.jpg';

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}
