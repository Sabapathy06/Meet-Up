import React from 'react';
import { BadgeCheck, MailCheck, Smartphone } from 'lucide-react';

export type VerificationBadgeKind = 'email' | 'phone' | 'full';

interface VerifiedBadgeProps {
  kind?: VerificationBadgeKind;
  size?: 'xs' | 'sm' | 'md';
  iconOnly?: boolean;
  label?: string;
  className?: string;
}

const BADGE_COPY: Record<
  VerificationBadgeKind,
  { defaultLabel: string; tooltip: string; toneClass: string; iconToneClass: string }
> = {
  email: {
    defaultLabel: 'Email Verified',
    tooltip: 'Email Verified via OTP',
    toneClass:
      'border-emerald-500/30 dark:border-emerald-400/30 bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    iconToneClass: 'text-emerald-600 dark:text-emerald-400',
  },
  phone: {
    defaultLabel: 'Phone Verified',
    tooltip: 'Mobile Number Verified via SMS OTP',
    toneClass:
      'border-[#2563eb]/25 dark:border-[#60a5fa]/30 bg-[#2563eb]/10 dark:bg-[#2563eb]/20 text-[#1d4ed8] dark:text-[#93c5fd]',
    iconToneClass: 'text-[#2563eb] dark:text-[#60a5fa]',
  },
  full: {
    defaultLabel: 'Verified',
    tooltip: 'Verified MeetUp Account (Email & Phone Confirmed)',
    toneClass:
      'border-[#2563eb]/25 dark:border-[#60a5fa]/30 bg-[#2563eb]/10 dark:bg-[#2563eb]/20 text-[#1d4ed8] dark:text-[#93c5fd]',
    iconToneClass: 'text-[#2563eb] dark:text-[#60a5fa]',
  },
};

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  kind = 'full',
  size = 'sm',
  iconOnly = false,
  label,
  className = '',
}) => {
  const cfg = BADGE_COPY[kind];
  const resolvedLabel = label || cfg.defaultLabel;

  const iconSize =
    size === 'xs' ? 'h-3.5 w-3.5' : size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  const pillIconSize =
    size === 'xs' ? 'h-3 w-3' : size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  const renderIcon = (cls: string) => {
    if (kind === 'email') return <MailCheck className={cls} aria-hidden="true" />;
    if (kind === 'phone') return <Smartphone className={cls} aria-hidden="true" />;
    return <BadgeCheck className={cls} aria-hidden="true" />;
  };

  if (iconOnly) {
    return (
      <span
        title={cfg.tooltip}
        aria-label={cfg.tooltip}
        className={`inline-flex items-center justify-center shrink-0 ${cfg.iconToneClass} ${className}`}
      >
        {renderIcon(iconSize)}
      </span>
    );
  }

  const sizeClasses =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] gap-1'
      : size === 'md'
        ? 'px-2.5 py-1 text-xs gap-1.5'
        : 'px-2 py-0.5 text-[11px] gap-1';

  return (
    <span
      title={cfg.tooltip}
      className={`inline-flex items-center rounded-md border font-semibold shrink-0 ${cfg.toneClass} ${sizeClasses} ${className}`}
    >
      {renderIcon(`${pillIconSize} ${cfg.iconToneClass}`)}
      <span>{resolvedLabel}</span>
    </span>
  );
};

interface ProfileVerificationBadgesProps {
  emailVerified?: boolean;
  phoneVerified?: boolean;
  size?: 'xs' | 'sm' | 'md';
  iconOnly?: boolean;
  className?: string;
}

/**
 * Displays server-confirmed verification badges while keeping Email Verified
 * and Phone Verified strictly distinct.
 */
export const ProfileVerificationBadges: React.FC<ProfileVerificationBadgesProps> = ({
  emailVerified = false,
  phoneVerified = false,
  size = 'xs',
  iconOnly = false,
  className = '',
}) => {
  if (!emailVerified && !phoneVerified) return null;

  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {emailVerified && <VerifiedBadge kind="email" size={size} iconOnly={iconOnly} />}
      {phoneVerified && <VerifiedBadge kind="phone" size={size} iconOnly={iconOnly} />}
    </span>
  );
};
