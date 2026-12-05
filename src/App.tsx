/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Info, X, AlertCircle } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { AppProvider, useApp } from './context/AppContext';
import { AuthScreens } from './screens/AuthScreens';
import { DashboardScreen } from './screens/DashboardScreen';
import { LandingScreen } from './screens/LandingScreen';
import {
  getPublicScreenFromPath,
  isPublicScreen,
  PUBLIC_ROUTES,
} from './seo/publicRoutes';
import { useDocumentSeo } from './seo/useDocumentSeo';
import type {
  AppScreen,
  EndedMeetingSummary,
  LobbyJoinConfig,
  MeetingRecord,
} from './types/connectmeet';

const FeaturesPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.FeaturesPage }))
);
const AboutPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.AboutPage }))
);
const FaqPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.FaqPage }))
);
const ContactPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.ContactPage }))
);
const PrivacyPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.PrivacyPage }))
);
const TermsPage = lazy(() =>
  import('./screens/PublicPages').then((m) => ({ default: m.TermsPage }))
);
const FeedbackCenterScreen = lazy(() =>
  import('./screens/FeedbackCenterScreen').then((m) => ({ default: m.FeedbackCenterScreen }))
);
const WhatsNewScreen = lazy(() =>
  import('./screens/WhatsNewScreen').then((m) => ({ default: m.WhatsNewScreen }))
);

const ActiveMeetingScreen = lazy(() =>
  import('./screens/ActiveMeetingScreen').then((m) => ({ default: m.ActiveMeetingScreen }))
);
const PreJoinLobbyScreen = lazy(() =>
  import('./screens/PreJoinLobbyScreen').then((m) => ({ default: m.PreJoinLobbyScreen }))
);
const ScheduleScreen = lazy(() =>
  import('./screens/ScheduleScreen').then((m) => ({ default: m.ScheduleScreen }))
);
const NewMeetingScreen = lazy(() =>
  import('./screens/MeetingEntryScreens').then((m) => ({ default: m.NewMeetingScreen }))
);
const JoinMeetingScreen = lazy(() =>
  import('./screens/MeetingEntryScreens').then((m) => ({ default: m.JoinMeetingScreen }))
);
const HistoryScreen = lazy(() =>
  import('./screens/HistoryRecordingsSettingsScreens').then((m) => ({ default: m.HistoryScreen }))
);
const RecordingsScreen = lazy(() =>
  import('./screens/HistoryRecordingsSettingsScreens').then((m) => ({ default: m.RecordingsScreen }))
);
const SettingsScreen = lazy(() =>
  import('./screens/HistoryRecordingsSettingsScreens').then((m) => ({ default: m.SettingsScreen }))
);
const MeetingEndedScreen = lazy(() =>
  import('./screens/HistoryRecordingsSettingsScreens').then((m) => ({
    default: m.MeetingEndedScreen,
  }))
);
const FounderControlCenterScreen = lazy(() =>
  import('./screens/FounderControlCenterScreen').then((m) => ({
    default: m.FounderControlCenterScreen,
  }))
);

function ScreenLoadingFallback({ fullScreen = false }: { fullScreen?: boolean }) {
  return (
    <div
      className={
        fullScreen
          ? 'min-h-screen meetup-canvas flex items-center justify-center'
          : 'flex min-h-[280px] items-center justify-center'
      }
    >
      <div className="h-7 w-7 rounded-full border-2 border-[#2563eb] border-t-transparent animate-spin" />
    </div>
  );
}

const PROTECTED_SCREENS = new Set<AppScreen>([
  'dashboard',
  'new-meeting',
  'join-meeting',
  'lobby',
  'active-meeting',
  'schedule',
  'history',
  'recordings',
  'settings',
  'founder-center',
  'meeting-ended',
]);

function getInitialScreenFromUrl(): AppScreen {
  if (typeof window === 'undefined') return 'landing';
  return getPublicScreenFromPath(window.location.pathname) ?? 'landing';
}

function ToastContainer() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-3 right-3 sm:top-4 sm:right-4 z-[95] flex flex-col gap-2 max-w-[calc(100vw-24px)] sm:max-w-sm w-full pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-xl border px-4 py-3 shadow-lg backdrop-blur-xl flex items-start gap-2.5 text-xs ${
            t.variant === 'error'
              ? 'border-rose-200 bg-rose-50/95 text-rose-950 shadow-rose-900/10 dark:border-rose-500/40 dark:bg-rose-950/90 dark:text-rose-100'
              : t.variant === 'success'
                ? 'border-emerald-200 bg-emerald-50/95 text-emerald-950 shadow-emerald-900/10 dark:border-emerald-500/40 dark:bg-emerald-950/90 dark:text-emerald-100'
                : 'border-[#0f2350]/12 bg-white/95 text-[#0f2350] shadow-slate-900/10 dark:border-white/15 dark:bg-[#131b2e]/95 dark:text-[#dae2fd]'
          }`}
        >
          {t.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          ) : t.variant === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="h-4 w-4 text-[#2563eb] dark:text-[#b4c5ff] shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="font-semibold">{t.title}</p>
            {t.description && (
              <p className="text-slate-600 dark:text-inherit dark:opacity-85 mt-0.5 leading-relaxed">
                {t.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="opacity-65 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function ConnectMeetRouter() {
  const { firebaseUser, authLoading, isAdmin, isFounder, pushToast, t } = useApp();
  const [screen, setScreen] = useState<AppScreen>(getInitialScreenFromUrl);
  const [pendingJoinCode, setPendingJoinCode] = useState<string>('');
  const [refreshLeaveNotice, setRefreshLeaveNotice] = useState<{ title?: string } | null>(null);
  const [lobbyMeeting, setLobbyMeeting] = useState<MeetingRecord | null>(null);
  const [lobbyPasscode, setLobbyPasscode] = useState<string>('');
  const [activeJoinConfig, setActiveJoinConfig] = useState<LobbyJoinConfig | null>(null);
  const [isCallMinimized, setIsCallMinimized] = useState(false);
  const [endedSummary, setEndedSummary] = useState<EndedMeetingSummary | null>(null);
  const [settingsSectionRequest, setSettingsSectionRequest] = useState<{
    section: 'profile' | 'notifications';
    seq: number;
  } | null>(null);

  useDocumentSeo(screen);

  // Keep browser Back/Forward navigation synchronized with public SEO routes
  useEffect(() => {
    const handlePopState = () => {
      const publicScreen = getPublicScreenFromPath(window.location.pathname);
      if (publicScreen) {
        setScreen(publicScreen);
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Detect post-refresh leave flag first (prevent auto-rejoining previous meeting) or ?join=<code> deep link
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('meetup_refresh_leave');
      if (raw) {
        sessionStorage.removeItem('meetup_refresh_leave');
        const parsed = JSON.parse(raw) as { title?: string; at?: number };
        setRefreshLeaveNotice({ title: parsed.title });
        // Strip ?join=<code> so a page refresh never automatically re-enters the previous call
        if (window.location.search.includes('join=')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        return;
      }
    } catch {
      // Ignore storage errors
    }

    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      setPendingJoinCode(joinParam.trim());
    }
  }, []);

  // Direct authenticated users after refresh-leave to Dashboard with brief notice, or handle ?join links
  useEffect(() => {
    if (authLoading) return;
    if (firebaseUser && refreshLeaveNotice) {
      const title = refreshLeaveNotice.title;
      setRefreshLeaveNotice(null);
      setPendingJoinCode('');
      setActiveJoinConfig(null);
      setLobbyMeeting(null);
      setScreen('dashboard');
      pushToast(
        'You left the meeting',
        'info',
        title
          ? `Your session in "${title}" ended when the page refreshed.`
          : 'Your active call session ended when the page refreshed.'
      );
      return;
    }
    if (firebaseUser && pendingJoinCode && (screen === 'landing' || screen === 'login' || screen === 'register')) {
      setScreen('join-meeting');
    } else if (firebaseUser && (screen === 'login' || screen === 'register')) {
      setScreen('dashboard');
    } else if (!firebaseUser && PROTECTED_SCREENS.has(screen)) {
      setScreen('login');
    } else if (firebaseUser && screen === 'founder-center' && !isAdmin && !isFounder) {
      setScreen('dashboard');
    }
  }, [firebaseUser, authLoading, isAdmin, isFounder, pendingJoinCode, refreshLeaveNotice, screen, pushToast]);

  const navigate = useCallback(
    (next: AppScreen) => {
      if (!firebaseUser && PROTECTED_SCREENS.has(next)) {
        setScreen('login');
        return;
      }
      if (next === 'founder-center' && !isAdmin && !isFounder) {
        setScreen('dashboard');
        return;
      }
      setScreen(next);
      if (isPublicScreen(next)) {
        const targetPath = PUBLIC_ROUTES[next].path;
        if (window.location.pathname !== targetPath || window.location.search) {
          window.history.pushState({}, '', targetPath);
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [firebaseUser, isAdmin, isFounder]
  );

  const handleQuickJoinCode = (code: string) => {
    setPendingJoinCode(code);
    if (firebaseUser) {
      setScreen('join-meeting');
    } else {
      setScreen('login');
    }
  };

  const handleEnterLobby = (meeting: MeetingRecord, passcode?: string) => {
    setLobbyMeeting(meeting);
    setLobbyPasscode(passcode || '');
    setScreen('lobby');
  };

  // Render all public SEO pages immediately without blocking on Firebase Auth hydration
  if (screen === 'landing') {
    return (
      <LandingScreen
        isAuthenticated={Boolean(firebaseUser)}
        onNavigate={navigate}
        onQuickJoinCode={handleQuickJoinCode}
      />
    );
  }

  const COMMUNITY_DUAL_SCREENS = new Set<AppScreen>([
    'feedback',
    'whats-new',
    'feature-requests',
    'roadmap',
    'release-notes',
    'about',
  ]);

  if (isPublicScreen(screen) && !(firebaseUser && COMMUNITY_DUAL_SCREENS.has(screen))) {
    const isAuth = Boolean(firebaseUser);
    return (
      <Suspense fallback={<ScreenLoadingFallback fullScreen />}>
        {screen === 'features' && <FeaturesPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'about' && <AboutPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'faq' && <FaqPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'contact' && <ContactPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'privacy' && <PrivacyPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'terms' && <TermsPage isAuthenticated={isAuth} onNavigate={navigate} />}
        {screen === 'feedback' && <FeedbackCenterScreen onNavigate={navigate} />}
        {screen === 'whats-new' && <WhatsNewScreen initialTab="release-notes" onNavigate={navigate} />}
        {screen === 'feature-requests' && (
          <WhatsNewScreen initialTab="feature-requests" onNavigate={navigate} />
        )}
        {screen === 'roadmap' && <WhatsNewScreen initialTab="roadmap" onNavigate={navigate} />}
        {screen === 'release-notes' && (
          <WhatsNewScreen initialTab="release-notes" onNavigate={navigate} />
        )}
      </Suspense>
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen meetup-canvas flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-2 border-[#2563eb] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (screen === 'login' || screen === 'register') {
    return (
      <AuthScreens
        mode={screen}
        onNavigate={navigate}
        onAuthenticated={() => {
          setScreen(pendingJoinCode ? 'join-meeting' : 'dashboard');
        }}
      />
    );
  }

  if (screen === 'lobby' && lobbyMeeting) {
    return (
      <Suspense fallback={<ScreenLoadingFallback fullScreen />}>
        <PreJoinLobbyScreen
          meeting={lobbyMeeting}
          initialPasscode={lobbyPasscode}
          onBack={() => setScreen('dashboard')}
          onJoinReady={(config) => {
            setActiveJoinConfig(config);
            setIsCallMinimized(false);
            setScreen('active-meeting');
          }}
        />
      </Suspense>
    );
  }

  const showFullScreenMeeting =
    screen === 'active-meeting' && Boolean(activeJoinConfig) && !isCallMinimized;

  if (screen === 'meeting-ended' && endedSummary) {
    return (
      <Suspense fallback={<ScreenLoadingFallback fullScreen />}>
        <MeetingEndedScreen
          ended={endedSummary}
          onNavigate={(next) => {
            setEndedSummary(null);
            navigate(next);
          }}
          onRejoin={(meeting) => {
            setEndedSummary(null);
            handleEnterLobby(meeting);
          }}
        />
      </Suspense>
    );
  }

  // Authenticated Workspace Shell (Dashboard, New Meeting, Join, Schedule, History, Recordings, Settings, Community)
  const screenTitles: Record<string, string> = {
    dashboard: t('title.dashboard'),
    'new-meeting': t('title.newMeeting'),
    'join-meeting': t('title.joinMeeting'),
    schedule: t('title.schedule'),
    history: t('title.history'),
    recordings: t('title.recordings'),
    settings: t('title.settings'),
    feedback: 'Feedback & Support',
    'whats-new': "What's New",
    'feature-requests': "What's New",
    roadmap: "What's New",
    'release-notes': "What's New",
    about: 'About MeetUp',
    'founder-center': 'Founder Control Center',
  };

  const handleOpenNotificationsHistory = () => {
    setSettingsSectionRequest((prev) => ({
      section: 'notifications',
      seq: (prev?.seq ?? 0) + 1,
    }));
    navigate('settings');
  };

  const handleSignedOut = () => {
    setPendingJoinCode('');
    setLobbyMeeting(null);
    setLobbyPasscode('');
    setActiveJoinConfig(null);
    setIsCallMinimized(false);
    setEndedSummary(null);
    setScreen('login');
  };

  return (
    <>
      {!showFullScreenMeeting && (
        <WorkspaceLayout
          activeScreen={screen}
          title={screenTitles[screen] || 'MeetUp'}
          onNavigate={navigate}
          onOpenNotificationsHistory={handleOpenNotificationsHistory}
          onQuickJoinCode={handleQuickJoinCode}
          onSignedOut={handleSignedOut}
        >
          <Suspense fallback={<ScreenLoadingFallback />}>
            {screen === 'dashboard' && (
              <DashboardScreen
                onNavigate={navigate}
                onEnterLobby={handleEnterLobby}
                onQuickJoinCode={handleQuickJoinCode}
              />
            )}
            {screen === 'new-meeting' && (
              <NewMeetingScreen onNavigate={navigate} onEnterLobby={handleEnterLobby} />
            )}
            {screen === 'join-meeting' && (
              <JoinMeetingScreen
                initialCode={pendingJoinCode}
                onEnterLobby={(m, pass) => {
                  setPendingJoinCode('');
                  handleEnterLobby(m, pass);
                }}
              />
            )}
            {screen === 'schedule' && <ScheduleScreen onEnterLobby={handleEnterLobby} />}
            {screen === 'history' && <HistoryScreen onEnterLobby={handleEnterLobby} />}
            {screen === 'recordings' && <RecordingsScreen />}
            {screen === 'settings' && (
              <SettingsScreen
                initialSection={settingsSectionRequest?.section}
                initialSectionSeq={settingsSectionRequest?.seq}
                onSignedOut={handleSignedOut}
                onQuickJoinCode={handleQuickJoinCode}
                onNavigate={navigate}
              />
            )}
            {screen === 'feedback' && (
              <FeedbackCenterScreen embeddedInWorkspace onNavigate={navigate} />
            )}
            {screen === 'whats-new' && (
              <WhatsNewScreen embeddedInWorkspace initialTab="release-notes" onNavigate={navigate} />
            )}
            {screen === 'feature-requests' && (
              <WhatsNewScreen
                embeddedInWorkspace
                initialTab="feature-requests"
                onNavigate={navigate}
              />
            )}
            {screen === 'roadmap' && (
              <WhatsNewScreen embeddedInWorkspace initialTab="roadmap" onNavigate={navigate} />
            )}
            {screen === 'release-notes' && (
              <WhatsNewScreen embeddedInWorkspace initialTab="release-notes" onNavigate={navigate} />
            )}
            {screen === 'about' && (
              <AboutPage embeddedInWorkspace isAuthenticated onNavigate={navigate} />
            )}
            {screen === 'founder-center' && (isAdmin || isFounder) && (
              <FounderControlCenterScreen onNavigate={navigate} />
            )}
          </Suspense>
        </WorkspaceLayout>
      )}
      {activeJoinConfig && (
        <Suspense fallback={<ScreenLoadingFallback fullScreen={!isCallMinimized} />}>
          <ActiveMeetingScreen
            key={activeJoinConfig.meeting.id}
            joinConfig={activeJoinConfig}
            isMinimized={isCallMinimized}
            onMinimizedChange={(minimized) => {
              setIsCallMinimized(minimized);
              if (minimized && screen === 'active-meeting') {
                setScreen('dashboard');
              } else if (!minimized) {
                setScreen('active-meeting');
              }
            }}
            onMeetingEnded={(summary) => {
              setActiveJoinConfig(null);
              setIsCallMinimized(false);
              setEndedSummary(summary);
              setScreen('meeting-ended');
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <ToastContainer />
        <ConnectMeetRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
