import React from 'react';
import { Crown, ShieldCheck } from 'lucide-react';

interface FounderBadgeProps {
  variant?: 'meeting' | 'profile' | 'admin';
  size?: 'xs' | 'sm' | 'md';
  label?: string;
  className?: string;
}

/**
 * Tasteful, high-contrast Founder & Administrator identity badge.
 * Only rendered from server-verified Founder status or on the official About MeetUp creator card.
 */
export function FounderBadge({
  variant = 'profile',
  size = 'sm',
  label,
  className = '',
}: FounderBadgeProps) {
  const defaultLabel =
    variant === 'meeting'
      ? 'FOUNDER'
      : variant === 'admin'
        ? 'Founder & Administrator'
        : 'Founder';

  const resolvedLabel = label ?? defaultLabel;

  const sizeClasses =
    size === 'xs'
      ? 'gap-1 px-1.5 py-0.5 text-[9px] tracking-[0.06em]'
      : size === 'md'
        ? 'gap-1.5 px-3 py-1 text-xs'
        : 'gap-1 px-2 py-0.5 text-[10px] tracking-[0.03em]';

  const iconClasses =
    size === 'xs' ? 'h-2.5 w-2.5' : size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3';

  const variantClasses =
    variant === 'meeting'
      ? 'border-amber-400/50 bg-gradient-to-r from-amber-500/25 via-amber-400/20 to-yellow-500/25 text-amber-200 shadow-xs uppercase'
      : variant === 'admin'
        ? 'border-amber-400/40 bg-amber-50 text-amber-900 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200'
        : 'border-amber-400/40 bg-amber-50/90 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200';

  return (
    <span
      title="MeetUp Founder & Administrator"
      className={`inline-flex items-center rounded-md border font-semibold whitespace-nowrap shrink-0 leading-none ${sizeClasses} ${variantClasses} ${className}`}
    >
      <Crown className={`${iconClasses} text-amber-500 dark:text-amber-300 shrink-0`} aria-hidden="true" />
      <span>{resolvedLabel}</span>
    </span>
  );
}

export function AdminActiveBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 leading-none ${className}`}
    >
      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Administrator Access Active</span>
    </span>
  );
}
