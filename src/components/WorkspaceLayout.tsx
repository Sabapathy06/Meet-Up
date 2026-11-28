import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  ChevronDown,
  Clock,
  Film,
  Home,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PlusCircle,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { ConnectMeetLogo } from './BrandLogo';
import { GeminiChatDrawer } from './GeminiChatDrawer';
import { useApp } from '../context/AppContext';
import type { AppScreen } from '../types/connectmeet';

interface WorkspaceLayoutProps {
  activeScreen: AppScreen;
  title: string;
  onNavigate: (screen: AppScreen) => void;
  onSignedOut?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ screen: AppScreen; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { screen: 'dashboard', label: 'Dashboard', icon: Home },
  { screen: 'new-meeting', label: 'New Meeting', icon: PlusCircle },
  { screen: 'join-meeting', label: 'Join Meeting', icon: LogIn },
  { screen: 'schedule', label: 'Schedule', icon: Calendar },
  { screen: 'history', label: 'History', icon: Clock },
  { screen: 'recordings', label: 'Recordings', icon: Film },
  { screen: 'settings', label: 'Settings', icon: Settings },
];

export function WorkspaceLayout({
  activeScreen,
  title,
  onNavigate,
  onSignedOut,
  children,
}: WorkspaceLayoutProps) {
  const {
    profile,
    firebaseUser,
    theme,
    toggleTheme,
    notifications,
    markAllNotificationsRead,
    logout,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const displayName = profile?.fullName || firebaseUser?.displayName || 'MeetUp User';
  const email = profile?.email || firebaseUser?.email || '';
  const initials = displayName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleNav = (screen: AppScreen) => {
    onNavigate(screen);
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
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

  return (
    <div className="min-h-screen meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#0f2350]/8 dark:border-white/8 bg-white/95 dark:bg-[#0e162a] shadow-[1px_0_24px_-16px_rgba(15,35,80,0.12)] dark:shadow-none">
        <div className="flex items-center h-16 px-6 border-b border-[#0f2350]/8 dark:border-white/8">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded-lg"
          >
            <ConnectMeetLogo />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ screen, label, icon: Icon }) => {
            const active = activeScreen === screen;
            return (
              <button
                key={screen}
                type="button"
                onClick={() => handleNav(screen)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50/95 text-[#1d4ed8] font-semibold ring-1 ring-blue-600/15 shadow-2xs dark:bg-[#2563eb]/20 dark:text-[#b4c5ff] dark:ring-0 dark:shadow-none'
                    : 'font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#2563eb] dark:text-[#b4c5ff]' : 'text-slate-400 dark:text-slate-400'}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#0f2350]/8 dark:border-white/8 p-4">
          <button
            type="button"
            onClick={() => handleNav('settings')}
            className="w-full flex items-center gap-3 rounded-xl p-2 text-left hover:bg-[#f1f5fb] dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover ring-1 ring-[#0f2350]/10 dark:ring-white/15 shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#0891b2] text-xs font-bold text-white shadow-xs shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                {displayName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{email}</p>
            </div>
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="mt-2 w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            {signingOut ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0f2350]/35 dark:bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#0e162a] border-r border-[#0f2350]/10 dark:border-white/10 shadow-2xl flex flex-col h-full">
            <div className="flex items-center justify-between h-16 px-5 border-b border-[#0f2350]/8 dark:border-white/8">
              <ConnectMeetLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-2 rounded-lg text-slate-500 hover:text-[#0f2350] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map(({ screen, label, icon: Icon }) => {
                const active = activeScreen === screen;
                return (
                  <button
                    key={screen}
                    type="button"
                    onClick={() => handleNav(screen)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 text-[#1d4ed8] font-semibold ring-1 ring-blue-600/15 dark:bg-[#2563eb]/20 dark:text-[#b4c5ff] dark:ring-0'
                        : 'font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-[#0f2350]/8 dark:border-white/8 p-4">
              <div className="flex items-center gap-3 px-2 py-1.5 mb-2">
                {profile?.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full object-cover ring-1 ring-[#0f2350]/10 dark:ring-white/15 shrink-0"
                  />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#0891b2] text-xs font-bold text-white shrink-0">
                    {initials}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                    {displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{email}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                {signingOut ? 'Signing out...' : 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 border-b border-[#0f2350]/8 dark:border-white/8 bg-white/80 dark:bg-[#0b1326]/85 backdrop-blur-xl px-5 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-[#f1f5fb] dark:hover:bg-white/5 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-lg font-bold text-[#0f2350] dark:text-white truncate">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setProfileMenuOpen(false);
                setChatOpen(true);
              }}
              aria-label="Open MeetUp Assistant"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/10 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 shadow-2xs dark:shadow-none hover:border-[#2563eb]/35 hover:bg-blue-50/50 dark:hover:bg-[#1e2942] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#2563eb] dark:text-[#b4c5ff]" />
              <span className="hidden sm:inline">Assistant</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 shadow-2xs dark:shadow-none hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-[#0f2350]" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setNotifOpen((o) => !o);
                }}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-200 shadow-2xs dark:shadow-none hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563eb] px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 z-20 w-80 rounded-2xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] shadow-xl shadow-slate-900/10 dark:shadow-black/40 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#0f2350]/8 dark:border-white/8">
                      <span className="text-sm font-semibold text-[#0f2350] dark:text-white">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead()}
                          className="text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No notifications yet.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 ${n.isRead ? 'opacity-70' : 'bg-blue-50/60 dark:bg-[#2563eb]/10'}`}
                          >
                            <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
                              {n.title}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                              {n.message}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleNav('new-meeting')}
              className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              New Meeting
            </button>

            {/* User Profile Dropdown Menu with Sign Out */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setProfileMenuOpen((o) => !o);
                }}
                aria-label="Open account menu"
                aria-expanded={profileMenuOpen}
                className="inline-flex items-center gap-2 rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] pl-1.5 pr-2.5 py-1 text-xs font-semibold text-[#0f2350] dark:text-slate-200 shadow-2xs dark:shadow-none hover:bg-[#f1f5fb] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
              >
                {profile?.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover ring-1 ring-[#0f2350]/10 dark:ring-white/15 shrink-0"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#0891b2] text-[11px] font-bold text-white shrink-0">
                    {initials}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {displayName.split(' ')[0]}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              </button>

              {profileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setProfileMenuOpen(false)} />
                  <div className="absolute right-0 mt-2 z-20 w-60 rounded-2xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] shadow-xl shadow-slate-900/10 dark:shadow-black/40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#0f2350]/8 dark:border-white/8">
                      <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                        {displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {email}
                      </p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => handleNav('settings')}
                        className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-white/6 transition-colors cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5 text-slate-400" />
                        Account Settings
                      </button>
                      <button
                        type="button"
                        disabled={signingOut}
                        onClick={handleSignOut}
                        className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {signingOut ? 'Signing out...' : 'Sign Out'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-5 lg:px-8 py-8">{children}</main>
      </div>

      {/* Multi-Turn Gemini Assistant Drawer */}
      <GeminiChatDrawer open={chatOpen} onClose={() => setChatOpen(false)} />
    </div>
  );
}
