import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Calendar,
  ChevronDown,
  Clock,
  Crown,
  Film,
  Home,
  Info,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  PlusCircle,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { ConnectMeetLogo } from './BrandLogo';
import { FounderBadge } from './FounderBadge';
import { GeminiChatDrawer } from './GeminiChatDrawer';
import { NotificationCenter } from './NotificationCenter';
import { ParticipantAvatar } from './ParticipantAvatar';
import { ProfileVerificationBadges } from './VerifiedBadge';
import { useApp } from '../context/AppContext';
import type { TranslationKey } from '../lib/i18n';
import type { AppScreen } from '../types/connectmeet';

interface WorkspaceLayoutProps {
  activeScreen: AppScreen;
  title: string;
  onNavigate: (screen: AppScreen) => void;
  onOpenNotificationsHistory?: () => void;
  onQuickJoinCode?: (code: string) => void;
  onSignedOut?: () => void;
  children: React.ReactNode;
}

const PRIMARY_NAV_ITEMS: Array<{
  screen: AppScreen;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { screen: 'dashboard', labelKey: 'nav.dashboard', icon: Home },
  { screen: 'new-meeting', labelKey: 'nav.newMeeting', icon: PlusCircle },
  { screen: 'join-meeting', labelKey: 'nav.joinMeeting', icon: LogIn },
  { screen: 'schedule', labelKey: 'nav.schedule', icon: Calendar },
  { screen: 'history', labelKey: 'nav.history', icon: Clock },
  { screen: 'recordings', labelKey: 'nav.recordings', icon: Film },
];

const SUPPORT_NAV_ITEMS: Array<{
  screen: AppScreen;
  label: string;
  matchScreens: AppScreen[];
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    screen: 'feedback',
    label: 'Feedback & Support',
    matchScreens: ['feedback'],
    icon: MessageSquarePlus,
  },
  {
    screen: 'whats-new',
    label: "What's New",
    matchScreens: ['whats-new', 'release-notes', 'roadmap', 'feature-requests'],
    icon: Sparkles,
  },
  {
    screen: 'about',
    label: 'About MeetUp',
    matchScreens: ['about'],
    icon: Info,
  },
];

export function WorkspaceLayout({
  activeScreen,
  title,
  onNavigate,
  onOpenNotificationsHistory,
  onQuickJoinCode,
  onSignedOut,
  children,
}: WorkspaceLayoutProps) {
  const {
    profile,
    firebaseUser,
    isAdmin,
    isFounder,
    whatsNewEnabled,
    theme,
    toggleTheme,
    t,
    notifications,
    notificationsLoading,
    notificationsError,
    refreshNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    deleteNotification,
    clearAllNotifications,
    logout,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);
  const [profileMenuPos, setProfileMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 64,
    left: 12,
    width: 256,
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const displayName =
    profile?.displayName || profile?.fullName || firebaseUser?.displayName || 'MeetUp User';
  const email = profile?.email || firebaseUser?.email || '';

  const computeProfileMenuPosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const width = Math.min(260, vw - margin * 2);
    const rect = profileButtonRef.current?.getBoundingClientRect();
    const anchorRight = rect ? rect.right : vw - margin;
    const anchorBottom = rect ? rect.bottom : 60;
    const left = Math.round(Math.max(margin, Math.min(anchorRight - width, vw - width - margin)));
    const top = Math.round(Math.max(60, Math.min(anchorBottom + 10, vh - 200)));
    setProfileMenuPos({ top, left, width });
  }, []);

  useLayoutEffect(() => {
    if (!profileMenuOpen) return;
    computeProfileMenuPosition();
  }, [profileMenuOpen, computeProfileMenuPosition]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onReposition = () => computeProfileMenuPosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setProfileMenuOpen(false);
        window.requestAnimationFrame(() => profileButtonRef.current?.focus());
      }
    };
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen, computeProfileMenuPosition]);

  // Mobile navigation drawer Escape dismissal + background scroll lock
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleNav = (screen: AppScreen) => {
    onNavigate(screen);
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
    setNotifOpen(false);
  };

  const handleOpenNotifHistory = () => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
    setNotifOpen(false);
    if (onOpenNotificationsHistory) {
      onOpenNotificationsHistory();
    } else {
      onNavigate('settings');
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
    setChatOpen(false);
    try {
      await logout();
      if (onSignedOut) {
        onSignedOut();
      } else {
        onNavigate('login');
      }
    } finally {
      setSigningOut(false);
    }
  };

  const renderNavSections = (isMobileDrawer: boolean) => (
    <>
      <div className="space-y-1">
        {PRIMARY_NAV_ITEMS.map(({ screen, labelKey, icon: Icon }) => {
          const active = activeScreen === screen;
          return (
            <button
              key={screen}
              type="button"
              onClick={() => handleNav(screen)}
              aria-current={active ? 'page' : undefined}
              className={`w-full ${
                isMobileDrawer ? 'min-h-[44px]' : 'min-h-[40px]'
              } flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                active
                  ? 'bg-blue-50 text-[#1d4ed8] font-semibold dark:bg-[#2563eb]/20 dark:text-[#b4c5ff]'
                  : 'font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-[#2563eb] dark:text-[#b4c5ff]' : 'text-slate-400 dark:text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{t(labelKey)}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleOpenNotifHistory}
          className={`w-full ${
            isMobileDrawer ? 'min-h-[44px]' : 'min-h-[40px]'
          } flex items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5 hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <Bell className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-400" aria-hidden="true" />
            <span className="truncate">{t('header.notifications')}</span>
          </span>
          {unreadCount > 0 && (
            <span className="text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] tabular-nums shrink-0">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </div>

      <div className="pt-4 mt-4 border-t border-[#0f2350]/8 dark:border-white/8">
        <p className="px-3.5 pb-1.5 text-xs font-medium text-slate-400 dark:text-slate-500">
          Support &amp; Updates
        </p>
        <div className="space-y-1">
          {SUPPORT_NAV_ITEMS.filter(
            ({ screen }) => screen !== 'whats-new' || whatsNewEnabled || isAdmin || isFounder
          ).map(({ screen, label, matchScreens, icon: Icon }) => {
            const active = matchScreens.includes(activeScreen);
            const showHiddenTag = screen === 'whats-new' && !whatsNewEnabled && (isAdmin || isFounder);
            return (
              <button
                key={screen}
                type="button"
                onClick={() => handleNav(screen)}
                aria-current={active ? 'page' : undefined}
                className={`w-full ${
                  isMobileDrawer ? 'min-h-[44px]' : 'min-h-[38px]'
                } flex items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-sm transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                  active
                    ? 'bg-blue-50 text-[#1d4ed8] font-semibold dark:bg-[#2563eb]/20 dark:text-[#b4c5ff]'
                    : 'font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#2563eb] dark:text-[#b4c5ff]' : 'text-slate-400 dark:text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </span>
                {showHiddenTag && (
                  <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
                    Hidden
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {(isAdmin || isFounder) && (
        <div className="pt-4 mt-4 border-t border-[#0f2350]/8 dark:border-white/8">
          <p className="px-3.5 pb-1.5 text-xs font-medium text-amber-700 dark:text-amber-300/80">
            Administration
          </p>
          <button
            type="button"
            onClick={() => handleNav('founder-center')}
            aria-current={activeScreen === 'founder-center' ? 'page' : undefined}
            className={`w-full ${
              isMobileDrawer ? 'min-h-[44px]' : 'min-h-[40px]'
            } flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
              activeScreen === 'founder-center'
                ? 'bg-amber-50 text-amber-900 font-semibold dark:bg-amber-500/20 dark:text-amber-200'
                : 'font-medium text-slate-700 dark:text-slate-200 hover:bg-amber-50/70 dark:hover:bg-amber-500/10'
            }`}
          >
            <Crown className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-300" aria-hidden="true" />
            <span className="truncate">Founder Control Center</span>
          </button>
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-dvh meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex overflow-x-clip">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-[#2563eb] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#0f2350]/8 dark:border-white/8 bg-white dark:bg-[#0e162a]">
        <div className="flex items-center h-16 px-5 border-b border-[#0f2350]/8 dark:border-white/8 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded-lg"
          >
            <ConnectMeetLogo />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 px-3 py-4 overflow-y-auto">
          {renderNavSections(false)}
        </nav>

        <div className="border-t border-[#0f2350]/8 dark:border-white/8 p-3.5 shrink-0 space-y-1">
          <button
            type="button"
            onClick={() => handleNav('settings')}
            aria-current={activeScreen === 'settings' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 rounded-xl p-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
              activeScreen === 'settings'
                ? 'bg-blue-50 dark:bg-[#2563eb]/20'
                : 'hover:bg-[#f1f5fb] dark:hover:bg-white/5'
            }`}
          >
            <ParticipantAvatar
              name={displayName}
              userId={profile?.id || firebaseUser?.uid}
              avatarUrl={profile?.avatarUrl}
              defaultAvatar={profile?.defaultAvatar}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                  {displayName}
                </p>
                <ProfileVerificationBadges
                  emailVerified={profile?.emailVerified}
                  phoneVerified={profile?.phoneVerified}
                  iconOnly
                  size="xs"
                />
                {isFounder && <FounderBadge variant="profile" size="xs" />}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t('nav.settings')}
              </p>
            </div>
            <Settings className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {signingOut ? t('header.signingOut') : t('header.signOut')}
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] lg:hidden flex"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <div
              className="fixed inset-0 bg-[#0f2350]/45 dark:bg-black/65 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#0e162a] border-r border-[#0f2350]/10 dark:border-white/10 shadow-2xl flex flex-col h-dvh">
              <div className="flex items-center justify-between h-14 px-4 border-b border-[#0f2350]/8 dark:border-white/8 shrink-0">
                <ConnectMeetLogo size="sm" />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:text-[#0f2350] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/8 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav
                aria-label="Mobile workspace navigation"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3"
              >
                {renderNavSections(true)}
              </nav>
              <div className="border-t border-[#0f2350]/8 dark:border-white/8 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] shrink-0 space-y-1">
                <button
                  type="button"
                  onClick={() => handleNav('settings')}
                  className="w-full min-h-[44px] flex items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-[#f1f5fb] dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <ParticipantAvatar
                    name={displayName}
                    userId={profile?.id || firebaseUser?.uid}
                    avatarUrl={profile?.avatarUrl}
                    defaultAvatar={profile?.defaultAvatar}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                        {displayName}
                      </p>
                      <ProfileVerificationBadges
                        emailVerified={profile?.emailVerified}
                        phoneVerified={profile?.phoneVerified}
                        iconOnly
                        size="xs"
                      />
                      {isFounder && <FounderBadge variant="profile" size="xs" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {email}
                    </p>
                  </div>
                  <Settings className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleSignOut}
                  className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {signingOut ? t('header.signingOut') : t('header.signOut')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 w-full">
        <header className="sticky top-0 z-30 h-14 sm:h-16 border-b border-[#0f2350]/8 dark:border-white/8 bg-white/92 dark:bg-[#0b1326]/92 backdrop-blur-md px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setProfileMenuOpen(false);
                setMobileMenuOpen(true);
              }}
              aria-label="Open navigation menu"
              className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-bold text-[#0f2350] dark:text-white truncate">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setProfileMenuOpen(false);
                setChatOpen(true);
              }}
              aria-label="Open MeetUp AI Assistant"
              title="MeetUp AI Assistant"
              className="inline-flex h-10 w-10 sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] sm:px-3 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <MessageSquare className="h-4 w-4 text-[#2563eb] dark:text-[#b4c5ff]" aria-hidden="true" />
              <span className="hidden md:inline">{t('header.assistant')}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? t('header.switchToDayLight') : t('header.switchToLuminousDark')}
              aria-label={
                theme === 'dark' ? t('header.switchToDayLight') : t('header.switchToLuminousDark')
              }
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-[#0f2350]" />
              )}
            </button>

            {/* Notification Bell Trigger */}
            <button
              ref={bellButtonRef}
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                setNotifOpen((o) => {
                  const next = !o;
                  if (next) {
                    void refreshNotifications();
                  }
                  return next;
                });
              }}
              aria-label={
                unreadCount > 0
                  ? `${t('header.notifications')} (${unreadCount} unread)`
                  : t('header.notifications')
              }
              aria-expanded={notifOpen}
              aria-haspopup="dialog"
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                notifOpen
                  ? 'border-[#2563eb]/45 bg-blue-50 text-[#2563eb] dark:border-[#60a5fa]/45 dark:bg-[#2563eb]/20 dark:text-[#b4c5ff]'
                  : 'border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942]'
              }`}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563eb] px-1 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {/* User Profile Trigger */}
            <button
              ref={profileButtonRef}
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setProfileMenuOpen((o) => !o);
              }}
              aria-label="Open account menu"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              className="inline-flex h-10 items-center gap-1.5 sm:gap-2 rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] px-1.5 sm:pl-2 sm:pr-2.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <ParticipantAvatar
                name={displayName}
                userId={profile?.id || firebaseUser?.uid}
                avatarUrl={profile?.avatarUrl}
                defaultAvatar={profile?.defaultAvatar}
                size="sm"
                className="h-7 w-7"
              />
              <span className="hidden sm:inline max-w-[110px] truncate">
                {displayName.split(' ')[0]}
              </span>
              <ProfileVerificationBadges
                emailVerified={profile?.emailVerified}
                phoneVerified={profile?.phoneVerified}
                iconOnly
                size="xs"
                className="hidden sm:inline-flex"
              />
              <ChevronDown className="hidden min-[360px]:block h-3.5 w-3.5 text-slate-400 shrink-0" />
            </button>
          </div>
        </header>

        <main
          id="workspace-main"
          className="flex-1 mx-auto w-full max-w-6xl min-w-0 px-3.5 sm:px-6 lg:px-8 py-5 sm:py-7 pb-[max(2rem,env(safe-area-inset-bottom))]"
        >
          {children}
        </main>
      </div>

      {/* Portal-rendered Responsive Notification Center */}
      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        anchorRef={bellButtonRef}
        notifications={notifications}
        loading={notificationsLoading}
        error={notificationsError}
        onRefresh={refreshNotifications}
        onMarkAllRead={markAllNotificationsRead}
        onMarkRead={markNotificationRead}
        onDeleteNotification={deleteNotification}
        onClearAll={clearAllNotifications}
        onOpenHistory={handleOpenNotifHistory}
        onNavigate={handleNav}
        onQuickJoinCode={onQuickJoinCode}
        t={t}
      />

      {/* Portal-rendered Viewport-Safe Profile Menu */}
      {profileMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[80]"
              onClick={() => setProfileMenuOpen(false)}
            />
            <div
              role="menu"
              aria-label="Account menu"
              style={{
                top: `${profileMenuPos.top}px`,
                left: `${profileMenuPos.left}px`,
                width: `${profileMenuPos.width}px`,
              }}
              className="fixed z-[90] rounded-2xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] shadow-xl shadow-slate-900/15 dark:shadow-black/55 overflow-hidden animate-overlay-enter"
            >
              <div className="px-4 py-3 border-b border-[#0f2350]/8 dark:border-white/8">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                    {displayName}
                  </p>
                  <ProfileVerificationBadges
                    emailVerified={profile?.emailVerified}
                    phoneVerified={profile?.phoneVerified}
                    size="xs"
                  />
                  {isFounder && <FounderBadge variant="profile" size="xs" />}
                </div>
                {profile?.username && (
                  <p className="text-[11px] font-mono text-[#2563eb] dark:text-[#b4c5ff] truncate mt-0.5">
                    @{profile.username}
                  </p>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {email}
                </p>
                {isFounder && (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-1">
                    Founder &amp; Administrator
                  </p>
                )}
              </div>
              <div className="p-1.5 space-y-0.5">
                {(isAdmin || isFounder) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleNav('founder-center')}
                    className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-500/15 transition-colors cursor-pointer"
                  >
                    <Crown className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" />
                    Founder Control Center
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleNav('settings')}
                  className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-white/6 transition-colors cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-400" />
                  {t('header.profileSettings')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={signingOut}
                  onClick={handleSignOut}
                  className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {signingOut ? t('header.signingOut') : t('header.signOut')}
                </button>
              </div>
            </div>
          </>,
          document.body
        )}

      {/* MeetUp AI Assistant Drawer */}
      <GeminiChatDrawer open={chatOpen} onClose={() => setChatOpen(false)} />
    </div>
  );
}
