import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  BellOff,
  CalendarClock,
  Check,
  CheckCheck,
  Film,
  History,
  LogIn,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { TranslationKey } from '../lib/i18n';
import type { AppScreen, NotificationRecord } from '../types/connectmeet';

interface NotificationCenterProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  notifications: NotificationRecord[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onMarkRead?: (id: number) => Promise<void>;
  onDeleteNotification?: (id: number) => Promise<void>;
  onClearAll?: () => Promise<void>;
  onOpenHistory?: () => void;
  onNavigate: (screen: AppScreen) => void;
  onQuickJoinCode?: (code: string) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

interface PanelPosition {
  mode: 'mobile' | 'floating';
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getNotificationMeta(type: string): {
  icon: React.ComponentType<{ className?: string }>;
  iconContainerClass: string;
  targetScreen: AppScreen;
} {
  const normalized = (type || '').toLowerCase();
  if (normalized === 'invite') {
    return {
      icon: Video,
      iconContainerClass:
        'bg-blue-50 text-[#2563eb] dark:bg-[#2563eb]/20 dark:text-[#93c5fd]',
      targetScreen: 'schedule',
    };
  }
  if (normalized === 'reminder') {
    return {
      icon: CalendarClock,
      iconContainerClass:
        'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
      targetScreen: 'schedule',
    };
  }
  if (normalized === 'recording') {
    return {
      icon: Film,
      iconContainerClass:
        'bg-cyan-50 text-[#0891b2] dark:bg-cyan-500/20 dark:text-cyan-300',
      targetScreen: 'recordings',
    };
  }
  if (normalized === 'security' || normalized === 'alert') {
    return {
      icon: ShieldAlert,
      iconContainerClass:
        'bg-rose-50 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300',
      targetScreen: 'settings',
    };
  }
  return {
    icon: Bell,
    iconContainerClass:
      'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
    targetScreen: 'dashboard',
  };
}

export function NotificationCenter({
  open,
  onClose,
  anchorRef,
  notifications,
  loading,
  error,
  onRefresh,
  onMarkAllRead,
  onMarkRead,
  onDeleteNotification,
  onClearAll,
  onOpenHistory,
  onNavigate,
  onQuickJoinCode,
  t,
}: NotificationCenterProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [position, setPosition] = useState<PanelPosition>({
    mode: 'floating',
    top: 68,
    left: 12,
    width: 360,
    maxHeight: 460,
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const computePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = anchorRef.current?.getBoundingClientRect();

    if (vw < 768) {
      const margin = 10;
      const top = rect ? Math.max(60, Math.min(Math.round(rect.bottom + 8), 78)) : 64;
      const width = Math.max(240, vw - margin * 2);
      const maxHeight = Math.max(220, Math.min(480, vh - top - 16));
      setPosition({
        mode: 'mobile',
        top,
        left: margin,
        width,
        maxHeight,
      });
      return;
    }

    const margin = 12;
    const preferredWidth = vw < 1024 ? 368 : 396;
    const width = Math.min(preferredWidth, vw - margin * 2);
    const anchorRight = rect ? rect.right : vw - margin;
    const anchorBottom = rect ? rect.bottom : 60;
    const desiredLeft = anchorRight - width;
    const left = Math.round(Math.max(margin, Math.min(desiredLeft, vw - width - margin)));
    const top = Math.round(Math.max(62, Math.min(anchorBottom + 10, vh - 220)));
    const maxHeight = Math.max(240, Math.min(480, vh - top - 16));

    setPosition({
      mode: 'floating',
      top,
      left,
      width,
      maxHeight,
    });
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => computePosition();
    window.addEventListener('resize', handleReposition, { passive: true });
    window.addEventListener('scroll', handleReposition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, computePosition]);

  // Lock background page scroll on mobile while Notification Center overlay is open
  useEffect(() => {
    if (!open || position.mode !== 'mobile') return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [open, position.mode]);

  // Escape key dismissal + return focus to bell trigger
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        window.requestAnimationFrame(() => {
          anchorRef.current?.focus();
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, anchorRef]);

  // Move focus cleanly into dialog on open for keyboard accessibility
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      panelRef.current?.focus({ preventScroll: true });
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleMarkAll = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleClearAll = async () => {
    if (!onClearAll || clearingAll || notifications.length === 0) return;
    setClearingAll(true);
    try {
      await onClearAll();
    } finally {
      setClearingAll(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const isMobile = position.mode === 'mobile';

  return createPortal(
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={
          isMobile
            ? 'fixed inset-0 z-[80] bg-[#090d16]/50 backdrop-blur-[2px] transition-opacity'
            : 'fixed inset-0 z-[80] bg-transparent'
        }
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={isMobile ? 'true' : undefined}
        aria-label={t('header.notifications')}
        style={{
          top: `${position.top}px`,
          left: `${position.left}px`,
          width: `${position.width}px`,
          maxHeight: `${position.maxHeight}px`,
        }}
        className="fixed z-[90] flex flex-col rounded-2xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] text-[#0f2350] dark:text-[#dae2fd] shadow-xl shadow-slate-900/15 dark:shadow-black/55 overflow-hidden outline-none animate-overlay-enter"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#0f2350]/8 dark:border-white/8 shrink-0">
          <div className="min-w-0 flex items-baseline gap-2">
            <h2 className="font-display text-sm font-semibold text-[#0f2350] dark:text-white truncate">
              {t('header.notifications')}
            </h2>
            {unreadCount > 0 && (
              <span className="text-xs font-medium text-[#2563eb] dark:text-[#93c5fd] tabular-nums whitespace-nowrap shrink-0">
                {unreadCount} unread
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAll()}
                title={t('header.markAllRead')}
                aria-label={t('header.markAllRead')}
                className="inline-flex items-center gap-1 min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50 dark:hover:bg-[#2563eb]/15 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
              >
                <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden min-[380px]:inline">Mark all read</span>
              </button>
            )}

            {notifications.length > 0 && onClearAll && (
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => void handleClearAll()}
                title="Clear all notifications"
                aria-label="Clear all notifications"
                className="inline-flex items-center gap-1 min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden min-[420px]:inline">Clear all</span>
              </button>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefresh()}
              title={t('header.refresh')}
              aria-label={t('header.refresh')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#2563eb] dark:hover:text-[#93c5fd] hover:bg-slate-100 dark:hover:bg-white/8 transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Close notifications"
              aria-label="Close notifications"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-white/6">
          {loading && notifications.length === 0 ? (
            <div className="p-4 space-y-3" aria-busy="true" aria-label="Loading notifications">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex items-start gap-3 animate-pulse">
                  <div className="h-9 w-9 rounded-xl bg-slate-200/80 dark:bg-white/10 shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2 pt-0.5">
                    <div className="h-3.5 w-3/4 rounded bg-slate-200/80 dark:bg-white/10" />
                    <div className="h-3 w-full rounded bg-slate-100 dark:bg-white/6" />
                  </div>
                </div>
              ))}
            </div>
          ) : error && notifications.length === 0 ? (
            <div className="px-5 py-7 text-center space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                  Could not load notifications
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  {error}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try again
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#edf2f9] dark:bg-white/8 text-[#2563eb] dark:text-[#93c5fd]">
                <BellOff className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                You&apos;re all caught up
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Meeting invitations, reminders, and updates will appear here.
              </p>
            </div>
          ) : (
            <>
              {error && (
                <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-500/12 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-200">
                  <span className="min-w-0 truncate">{error}</span>
                  <button
                    type="button"
                    onClick={() => void onRefresh()}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {notifications.map((n) => {
                const codeMatch =
                  n.message.match(/ID:\s*([a-z0-9-]{6,24})/i) ||
                  n.message.match(/[?&]join=([a-z0-9-]{6,24})/i);
                const inviteCode = codeMatch ? codeMatch[1] : null;
                const meta = getNotificationMeta(n.notificationType);
                const Icon = meta.icon;
                const relTime = formatRelativeTime(n.createdAt);
                const fullDate = new Date(n.createdAt).toLocaleString();

                return (
                  <div
                    key={n.id}
                    className={`px-4 py-3 transition-colors hover:bg-[#f4f7fc] dark:hover:bg-white/[0.04] ${
                      n.isRead ? 'bg-transparent' : 'bg-blue-50/50 dark:bg-[#2563eb]/[0.1]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.isRead && onMarkRead) {
                            void onMarkRead(n.id);
                          }
                          onClose();
                          if (inviteCode && onQuickJoinCode) {
                            onQuickJoinCode(inviteCode);
                          } else {
                            onNavigate(meta.targetScreen);
                          }
                        }}
                        className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded-lg"
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconContainerClass}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs sm:text-[13px] leading-snug break-words ${
                                n.isRead
                                  ? 'font-medium text-slate-700 dark:text-slate-200'
                                  : 'font-semibold text-[#0f2350] dark:text-white'
                              }`}
                            >
                              {!n.isRead && (
                                <span className="sr-only">Unread: </span>
                              )}
                              {n.title}
                            </p>
                            <time
                              dateTime={n.createdAt}
                              title={fullDate}
                              className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0"
                            >
                              {relTime}
                            </time>
                          </div>

                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                            {n.message}
                          </p>
                        </div>
                      </button>

                      {/* Quick Per-Item Actions */}
                      <div className="flex items-center gap-0.5 shrink-0">
                        {!n.isRead && onMarkRead && (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(n.id)}
                            title="Mark as read"
                            aria-label={`Mark "${n.title}" as read`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-[#2563eb] dark:hover:text-[#93c5fd] hover:bg-blue-50 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {onDeleteNotification && (
                          <button
                            type="button"
                            onClick={() => void onDeleteNotification(n.id)}
                            title="Dismiss notification"
                            aria-label={`Dismiss "${n.title}"`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {inviteCode && onQuickJoinCode && (
                      <div className="mt-2.5 pl-11">
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead && onMarkRead) {
                              void onMarkRead(n.id);
                            }
                            onClose();
                            onQuickJoinCode(inviteCode);
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
                        >
                          <LogIn className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('header.joinMeetingCode', { code: inviteCode })}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Footer: Notification History & Preferences shortcut */}
        <div className="border-t border-[#0f2350]/8 dark:border-white/8 px-3 py-2 bg-slate-50/70 dark:bg-[#0e162a]/80 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenHistory) {
                onOpenHistory();
              } else {
                onNavigate('settings');
              }
            }}
            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
          >
            <History className="h-3.5 w-3.5" />
            Notification history &amp; preferences
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
