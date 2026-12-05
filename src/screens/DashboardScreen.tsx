import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Copy,
  Crown,
  Film,
  KeyRound,
  Link2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { formatDuration } from '../components/BrandLogo';
import { AdminActiveBadge, FounderBadge } from '../components/FounderBadge';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { ensureFirestoreRoom } from '../lib/roomRealtime';
import type {
  AppScreen,
  MeetingHistoryRecord,
  MeetingRecord,
  RecordingRecord,
  ScheduledMeetingRecord,
} from '../types/connectmeet';

interface DashboardScreenProps {
  onNavigate: (screen: AppScreen) => void;
  onEnterLobby: (meeting: MeetingRecord) => void;
  onQuickJoinCode: (code: string) => void;
}

export function DashboardScreen({
  onNavigate,
  onEnterLobby,
  onQuickJoinCode,
}: DashboardScreenProps) {
  const {
    profile,
    settings,
    firebaseUser,
    isAdmin,
    isFounder,
    founderWelcomeDismissed,
    dismissFounderWelcome,
    pushToast,
    t,
  } = useApp();

  const [schedules, setSchedules] = useState<ScheduledMeetingRecord[]>([]);
  const [history, setHistory] = useState<MeetingHistoryRecord[]>([]);
  const [recentMeetings, setRecentMeetings] = useState<MeetingRecord[]>([]);
  const [recordings, setRecordings] = useState<RecordingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quickCode, setQuickCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedPersonal, setCopiedPersonal] = useState(false);
  const [startingInstant, setStartingInstant] = useState(false);
  const [startingPersonal, setStartingPersonal] = useState(false);
  const [recapTab, setRecapTab] = useState<'notes' | 'recordings'>('notes');
  const [nowTime, setNowTime] = useState(() => new Date());

  // Update clock every 30s (minutes only) to avoid unnecessary per-second re-renders
  useEffect(() => {
    const timer = window.setInterval(() => setNowTime(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [schedRes, histRes, meetRes, recRes] = await Promise.all([
        api.listSchedules(),
        api.listHistory(),
        api.listMeetings(),
        api.listRecordings(),
      ]);
      setSchedules(schedRes.schedules);
      setHistory(histRes.history);
      setRecentMeetings(meetRes.meetings);
      setRecordings(recRes.recordings);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load dashboard workspace data.';
      setLoadError(msg);
      pushToast('Could not load dashboard data', 'error', msg);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const displayName =
    profile?.displayName || profile?.fullName || firebaseUser?.displayName || 'there';
  const personalCode = profile?.personalMeetingCode || 'personal-room';
  const personalLink = `${window.location.origin}/?join=${personalCode}`;

  const handleCopyPersonal = async () => {
    await navigator.clipboard.writeText(personalLink).catch(() => {});
    setCopiedPersonal(true);
    pushToast('Personal meeting link copied', 'success');
    window.setTimeout(() => setCopiedPersonal(false), 2000);
  };

  const handleNewInstantMeeting = async () => {
    if (startingInstant) return;
    setStartingInstant(true);
    try {
      const created = await api.createMeeting({
        title: `${displayName.split(' ')[0]}'s Instant Meeting`,
        isPrivate: Boolean(settings?.privacyPreferences?.waitingRoomByDefault),
      });
      await ensureFirestoreRoom(created.meeting).catch(() => {});
      onEnterLobby(created.meeting);
    } catch (err) {
      pushToast(
        'Unable to create instant meeting',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setStartingInstant(false);
    }
  };

  const handleStartPersonalRoom = async () => {
    if (startingPersonal) return;
    setStartingPersonal(true);
    try {
      try {
        const existing = await api.lookupMeeting(personalCode);
        if (existing.meeting.status !== 'ended') {
          await ensureFirestoreRoom(existing.meeting).catch(() => {});
          onEnterLobby(existing.meeting);
          return;
        }
      } catch {
        // Create personal room if it does not exist yet
      }
      const created = await api.createMeeting({
        title: `${displayName}'s Personal Room`,
        description: 'Always-ready personal meeting room',
        meetingCode: personalCode,
        isPrivate: Boolean(settings?.privacyPreferences?.waitingRoomByDefault),
      });
      await ensureFirestoreRoom(created.meeting).catch(() => {});
      onEnterLobby(created.meeting);
    } catch (err) {
      pushToast(
        'Unable to open personal room',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setStartingPersonal(false);
    }
  };

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim();
    if (!cleaned) {
      setJoinError('Enter a meeting code or paste an invite link.');
      return;
    }
    setJoinError(null);
    onQuickJoinCode(cleaned);
  };

  const handleJoinScheduled = async (code: string) => {
    try {
      const res = await api.lookupMeeting(code);
      await ensureFirestoreRoom(res.meeting).catch(() => {});
      onEnterLobby(res.meeting);
    } catch (err) {
      pushToast('Unable to open meeting', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const upcomingSchedules = schedules.filter(
    (s) => new Date(s.scheduledAt).getTime() >= Date.now() - 3600_000
  );
  const aiNotesHistory = history.filter((h) => Boolean(h.aiSummary?.executiveSummary));
  const hasRecapsOrRecordings = aiNotesHistory.length > 0 || recordings.length > 0;

  return (
    <div className="space-y-6 sm:space-y-7 min-w-0">
      {/* 1. Simple Personalized Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {nowTime.toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white tracking-tight break-words">
              {isFounder
                ? 'Welcome back, Sabapathy!'
                : t('dashboard.welcomeBack', { name: displayName.split(' ')[0] })}
            </h2>
            {isFounder && <FounderBadge variant="profile" size="sm" />}
            {isAdmin && <AdminActiveBadge />}
          </div>
          {!loading && !loadError && (
            <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {upcomingSchedules.length} upcoming{' '}
              {upcomingSchedules.length === 1 ? 'meeting' : 'meetings'} · {history.length} past{' '}
              {history.length === 1 ? 'session' : 'sessions'}
              {recordings.length > 0 &&
                ` · ${recordings.length} ${recordings.length === 1 ? 'recording' : 'recordings'}`}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {(isFounder || isAdmin) && (
            <button
              type="button"
              onClick={() => onNavigate('founder-center')}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-50/80 dark:bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
            >
              <Crown className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300 shrink-0" />
              Founder Control Center
            </button>
          )}
          <div className="font-mono text-lg sm:text-xl font-semibold text-[#0f2350]/80 dark:text-slate-300 tabular-nums">
            {nowTime.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </div>

      {/* Subtle, Dismissible Founder Session Banner (verified Founder only; never shown to ordinary users) */}
      {isFounder && !founderWelcomeDismissed && (
        <div
          role="region"
          aria-label="Founder session status"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-50/60 dark:bg-amber-500/8 px-4 py-3 text-xs text-slate-700 dark:text-slate-200"
        >
          <p className="min-w-0 leading-relaxed">
            Signed in as <strong className="font-semibold text-[#0f2350] dark:text-white">MeetUp Founder &amp; Administrator</strong>. Your verified meeting Founder badge and admin controls are active.
          </p>
          <button
            type="button"
            onClick={dismissFounderWelcome}
            aria-label="Dismiss founder notice"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-[#0f2350] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Error Recovery Banner */}
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Unable to refresh workspace data</p>
              <p className="opacity-90 mt-0.5">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* 2. Primary Actions: Start Meeting & Join Meeting */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* Primary CTA 1: Start Meeting */}
        <section className="lg:col-span-6 rounded-2xl border border-[#2563eb]/20 bg-[#2563eb] p-5 sm:p-6 text-white flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <Video className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            <h3 className="font-display text-xl font-bold tracking-tight">Start a Meeting</h3>
            <p className="text-sm text-blue-100 leading-relaxed max-w-md">
              Open an HD video room immediately with a shareable invite link, or schedule one for later.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                disabled={startingInstant}
                onClick={handleNewInstantMeeting}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#1d4ed8] hover:bg-blue-50 transition-colors disabled:opacity-75 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#2563eb]"
              >
                {startingInstant ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Video className="h-4 w-4" />
                )}
                {startingInstant ? t('dashboard.launchingRoom') : 'Start Instant Meeting'}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/22 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Calendar className="h-4 w-4" />
                Schedule
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('new-meeting')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100 hover:text-white transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('dashboard.customRoomOptions')}
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </section>

        {/* Primary CTA 2: Join Meeting + Personal Room */}
        <section className="lg:col-span-6 rounded-2xl surface-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd]">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#0f2350] dark:text-white">
                  {t('dashboard.joinMeeting')}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Enter a meeting code or paste a MeetUp invite link.
                </p>
              </div>
            </div>

            <form onSubmit={handleQuickJoin} className="space-y-1.5" noValidate>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={quickCode}
                  onChange={(e) => {
                    setQuickCode(e.target.value);
                    if (joinError) setJoinError(null);
                  }}
                  placeholder={t('dashboard.quickJoinPlaceholder')}
                  aria-label={t('meeting.meetingIdOrLink')}
                  aria-invalid={Boolean(joinError)}
                  className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-slate-50/70 dark:bg-[#0b1326] px-3.5 py-2.5 text-sm font-mono text-[#0f2350] dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
                />
                <button
                  type="submit"
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0f2350] dark:bg-white px-5 py-2.5 text-sm font-semibold text-white dark:text-[#0f2350] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                >
                  {t('dashboard.joinNow')}
                </button>
              </div>
              {joinError && (
                <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                  {joinError}
                </p>
              )}
            </form>
          </div>

          {/* Personal Meeting Room Compact Strip */}
          <div className="pt-4 border-t border-[#0f2350]/8 dark:border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link2 className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t('dashboard.personalRoom')}
                </p>
                <p className="font-mono text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                  {personalCode}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyPersonal}
                className="min-h-[38px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-white/6 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedPersonal ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedPersonal ? t('dashboard.copied') : 'Copy link'}
              </button>
              <button
                type="button"
                disabled={startingPersonal}
                onClick={handleStartPersonalRoom}
                className="min-h-[38px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563eb]/10 dark:bg-[#2563eb]/20 px-3 py-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-[#2563eb]/18 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {startingPersonal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {t('dashboard.start')}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 3. Upcoming Meetings & Recent Meetings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
              {t('dashboard.upcomingMeetings')}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="min-h-[34px] inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('nav.schedule')}
            </button>
          </div>

          {loading ? (
            <div className="p-5 space-y-3" aria-busy="true">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : upcomingSchedules.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <Calendar className="h-6 w-6 mx-auto text-slate-400 mb-2.5" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No upcoming meetings
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 max-w-xs mx-auto leading-relaxed">
                Plan your next meeting with a join link and optional email invitations.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="min-h-[40px] rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
              >
                {t('dashboard.scheduleMeeting')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {upcomingSchedules.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums break-words">
                      {new Date(item.scheduledAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {item.duration} min ·{' '}
                      <span className="font-mono text-[#2563eb] dark:text-[#93c5fd]">
                        {item.meetingCode}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          .writeText(`${window.location.origin}/?join=${item.meetingCode}`)
                          .catch(() => {});
                        pushToast('Meeting link copied', 'success');
                      }}
                      className="min-h-[38px] rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/6 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Copy Link
                    </button>
                    <button
                      type="button"
                      onClick={() => handleJoinScheduled(item.meetingCode)}
                      className="min-h-[38px] rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
              {t('dashboard.recentMeetings')}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[34px] inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              History
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-5 space-y-3" aria-busy="true">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-12 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : history.length === 0 && recentMeetings.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <Clock className="h-6 w-6 mx-auto text-slate-400 mb-2.5" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No past meetings yet
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                Your completed calls, durations, and AI summaries will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {(history.length > 0
                ? history.slice(0, 5).map((h) => ({
                    key: `h-${h.id}`,
                    title: h.meetingTitle,
                    code: h.meetingCode,
                    meta: `${new Date(h.joinedAt).toLocaleDateString()} · ${formatDuration(h.duration)} · ${h.participantCount} ${h.participantCount === 1 ? 'participant' : 'participants'}`,
                    canJoin: h.meetingStatus !== 'ended',
                  }))
                : recentMeetings.slice(0, 5).map((m) => ({
                    key: `m-${m.id}`,
                    title: m.title,
                    code: m.meetingCode,
                    meta: `${new Date(m.createdAt).toLocaleDateString()} · ${m.status}`,
                    canJoin: m.status !== 'ended',
                  }))
              ).map((row) => (
                <div
                  key={row.key}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                      {row.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums break-words">
                      {row.meta}
                    </p>
                  </div>
                  {row.canJoin ? (
                    <button
                      type="button"
                      onClick={() => handleJoinScheduled(row.code)}
                      className="min-h-[36px] rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-3 py-1 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb] hover:text-[#2563eb] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Rejoin
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate('history')}
                      className="min-h-[36px] px-2 text-xs font-semibold text-slate-600 hover:text-[#0f2350] dark:text-slate-400 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Details
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 4. Compact AI Notes & Recordings Section (only expanded when user has items; clean shortcuts otherwise) */}
      {!loading && hasRecapsOrRecordings ? (
        <section className="rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#0f2350]/8 dark:border-white/8">
            <div
              role="tablist"
              aria-label="Meeting recaps and recordings"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0e162a] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={recapTab === 'notes'}
                onClick={() => setRecapTab('notes')}
                className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  recapTab === 'notes'
                    ? 'bg-white dark:bg-[#1a2540] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                AI Notes ({aiNotesHistory.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={recapTab === 'recordings'}
                onClick={() => setRecapTab('recordings')}
                className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  recapTab === 'recordings'
                    ? 'bg-white dark:bg-[#1a2540] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                Recordings ({recordings.length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(recapTab === 'notes' ? 'history' : 'recordings')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline whitespace-nowrap cursor-pointer"
            >
              {recapTab === 'notes' ? 'All meeting history' : 'Open recordings library'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recapTab === 'notes' ? (
            aiNotesHistory.length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-600 dark:text-slate-400">
                No AI meeting summaries saved yet. Generate one from any session in Meeting History.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/6">
                {aiNotesHistory.slice(0, 3).map((item) => {
                  const actionCount = item.aiSummary?.actionItems?.length || 0;
                  const decisionCount = item.aiSummary?.decisionsMade?.length || 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate('history')}
                      className="w-full text-left px-5 py-3.5 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                          {item.meetingTitle}
                        </p>
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {new Date(item.joinedAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                        {item.aiSummary?.executiveSummary}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {decisionCount} {decisionCount === 1 ? 'decision' : 'decisions'} · {actionCount}{' '}
                        action {actionCount === 1 ? 'item' : 'items'}
                      </p>
                    </button>
                  );
                })}
              </div>
            )
          ) : recordings.length === 0 ? (
            <div className="px-5 py-6 text-xs text-slate-600 dark:text-slate-400">
              No recordings saved yet. Record hosted calls from the More Options menu inside a meeting.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {recordings.slice(0, 3).map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onNavigate('recordings')}
                  className="w-full text-left px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                      {rec.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                      {new Date(rec.createdAt).toLocaleDateString()} · {formatDuration(rec.duration)}{' '}
                      · <span className="capitalize">{rec.status}</span>
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        !loading && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[38px] inline-flex items-center gap-2 rounded-xl surface-card px-4 py-2 font-semibold text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb]/40 transition-colors cursor-pointer"
            >
              <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
              Meeting History
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recordings')}
              className="min-h-[38px] inline-flex items-center gap-2 rounded-xl surface-card px-4 py-2 font-semibold text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb]/40 transition-colors cursor-pointer"
            >
              <Film className="h-4 w-4 text-slate-400" aria-hidden="true" />
              Recordings Library
            </button>
          </div>
        )
      )}
    </div>
  );
}
