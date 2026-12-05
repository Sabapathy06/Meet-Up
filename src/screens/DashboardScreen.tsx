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
  MessageSquarePlus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  UserCheck,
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
  const [egressConfigured, setEgressConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quickCode, setQuickCode] = useState('');
  const [copiedPersonal, setCopiedPersonal] = useState(false);
  const [startingInstant, setStartingInstant] = useState(false);
  const [startingPersonal, setStartingPersonal] = useState(false);
  const [nowTime, setNowTime] = useState(new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTime(new Date()), 1000);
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
      setEgressConfigured(recRes.egressConfigured);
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
    if (!quickCode.trim()) {
      onNavigate('join-meeting');
      return;
    }
    onQuickJoinCode(quickCode.trim());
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

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      {/* Greeting, Summary Line & Live Clock */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-semibold text-[#0891b2] dark:text-[#b4c5ff]">
            {nowTime.toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white tracking-tight break-words">
              {isFounder
                ? 'Welcome back, Sabapathy!'
                : t('dashboard.welcomeBack', { name: displayName.split(' ')[0] })}
            </h2>
            {isFounder && <FounderBadge variant="profile" size="sm" />}
          </div>
          {!loading && !loadError && (
            <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums leading-relaxed">
              {upcomingSchedules.length} upcoming · {history.length} past{' '}
              {history.length === 1 ? 'session' : 'sessions'} · {recordings.length}{' '}
              {recordings.length === 1 ? 'recording' : 'recordings'} · {aiNotesHistory.length} AI{' '}
              {aiNotesHistory.length === 1 ? 'note' : 'notes'}
            </p>
          )}
        </div>
        <div className="font-mono text-xl sm:text-2xl font-semibold text-[#0f2350]/85 dark:text-slate-200 tabular-nums shrink-0">
          {nowTime.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>

      {/* Personalized Founder Welcome Banner (dismissible for session; never shown to ordinary users) */}
      {isFounder && !founderWelcomeDismissed && (
        <section
          aria-label="Founder welcome"
          className="relative rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-50/90 via-white to-blue-50/80 dark:from-[#1b1f36] dark:via-[#121a30] dark:to-[#0f172a] p-5 sm:p-6 shadow-sm"
        >
          <button
            type="button"
            onClick={dismissFounderWelcome}
            aria-label="Dismiss welcome card"
            className="absolute top-3.5 right-3.5 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pr-8">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-600 dark:text-amber-300">
                <Crown className="h-5 w-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <FounderBadge
                    variant="admin"
                    size="sm"
                    label="MeetUp Founder & Administrator"
                  />
                  <AdminActiveBadge />
                </div>
                <p className="font-display text-base sm:text-lg font-bold text-[#0f2350] dark:text-white">
                  Welcome back, Sabapathy!
                </p>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  You&apos;re signed in as the Founder &amp; Administrator of MeetUp. Full platform
                  management, feedback triage, and your verified meeting Founder badge are active.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('founder-center')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
              >
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                Open Founder Control Center
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('feedback')}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-3.5 py-2.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/8 transition-colors cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-[#2563eb] dark:text-[#93c5fd]" />
                Feedback Queue
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Compact Control Center quick bar when Founder dismissed welcome card */}
      {(isFounder || isAdmin) && founderWelcomeDismissed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-amber-50/50 dark:bg-amber-500/8 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <FounderBadge
              variant="admin"
              size="sm"
              label={isFounder ? 'MeetUp Founder & Administrator' : 'MeetUp Administrator'}
            />
            <AdminActiveBadge />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('founder-center')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
          >
            Founder Control Center
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Error Recovery Banner */}
      {loadError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* 4 Primary Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. New Instant Meeting */}
        <div className="rounded-2xl border border-blue-500/20 bg-gradient-to-br from-[#2563eb] via-[#1d4ed8] to-[#0891b2] p-5 text-white shadow-lg shadow-blue-600/20 dark:shadow-none flex flex-col justify-between gap-4">
          <button
            type="button"
            disabled={startingInstant}
            onClick={handleNewInstantMeeting}
            className="text-left focus-visible:outline-none cursor-pointer disabled:opacity-75"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/18 ring-1 ring-white/20 mb-4">
              {startingInstant ? (
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              ) : (
                <Video className="h-5 w-5 text-white" />
              )}
            </div>
            <h3 className="font-display text-base font-semibold mb-1">
              {startingInstant ? t('dashboard.launchingRoom') : t('dashboard.newInstantMeeting')}
            </h3>
            <p className="text-xs text-blue-50/90 leading-relaxed">
              {t('dashboard.newInstantDesc')}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('new-meeting')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-100 hover:text-white transition-colors w-fit cursor-pointer"
          >
            {t('dashboard.customRoomOptions')}
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {/* 2. Join Meeting */}
        <button
          type="button"
          onClick={() => onNavigate('join-meeting')}
          className="text-left rounded-2xl surface-card surface-card-interactive p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 dark:bg-[#7c3aed]/15 text-[#0891b2] dark:text-[#d2bbff] mb-4">
              <KeyRound className="h-5 w-5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1">
              {t('dashboard.joinMeeting')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('dashboard.joinMeetingDesc')}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff]">
            {t('dashboard.enterCodeOrLink')}
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>

        {/* 3. Schedule Meeting */}
        <button
          type="button"
          onClick={() => onNavigate('schedule')}
          className="text-left rounded-2xl surface-card surface-card-interactive p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3] mb-4">
              <Calendar className="h-5 w-5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1">
              {t('dashboard.scheduleMeeting')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('dashboard.scheduleMeetingDesc')}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff]">
            {t('dashboard.openScheduler')}
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>

        {/* 4. Personal Meeting Room */}
        <button
          type="button"
          disabled={startingPersonal}
          onClick={handleStartPersonalRoom}
          className="text-left rounded-2xl surface-card surface-card-interactive p-5 flex flex-col justify-between gap-4 cursor-pointer disabled:opacity-70"
        >
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff] mb-4">
              {startingPersonal ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <UserCheck className="h-5 w-5" />
              )}
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1">
              {startingPersonal ? t('dashboard.openingRoom') : t('dashboard.personalRoom')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('dashboard.personalRoomId')}{' '}
              <span className="font-mono text-[#2563eb] dark:text-[#b4c5ff]">{personalCode}</span>
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff]">
            {t('dashboard.startPersonalRoom')}
            <Play className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>

      {/* Quick Join + Personal Room Link Utility Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form
          onSubmit={handleQuickJoin}
          className="lg:col-span-6 rounded-2xl surface-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 min-w-0"
        >
          <div className="flex items-center gap-2.5 flex-1 min-w-0 min-h-[38px]">
            <KeyRound className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
              placeholder={t('dashboard.quickJoinPlaceholder')}
              aria-label={t('meeting.meetingIdOrLink')}
              className="flex-1 min-w-0 bg-transparent text-xs font-mono text-[#0f2350] dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] sm:min-h-[36px] rounded-full bg-[#0f2350] dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('dashboard.joinNow')}
          </button>
        </form>

        <div className="lg:col-span-6 rounded-2xl surface-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Link2 className="h-4 w-4 text-[#2563eb] dark:text-[#b4c5ff] shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('dashboard.personalMeetingLink')}
              </p>
              <p className="font-mono text-xs font-medium text-[#0f2350] dark:text-white truncate">
                {personalLink}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyPersonal}
              className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-transparent px-3.5 py-1.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#f1f5fb] dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPersonal ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedPersonal ? t('dashboard.copied') : t('dashboard.copy')}
            </button>
            <button
              type="button"
              disabled={startingPersonal}
              onClick={handleStartPersonalRoom}
              className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {t('dashboard.start')}
            </button>
          </div>
        </div>
      </div>

      {/* Row 1: Upcoming Meetings + Recent Meetings & History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <section className="lg:col-span-7 rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
              {t('dashboard.upcomingMeetings')}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('nav.schedule')}
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : upcomingSchedules.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Calendar className="h-6 w-6 mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No upcoming scheduled meetings
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 max-w-sm mx-auto">
                Schedule your next team standup or client walkthrough with shareable join links and email invitations.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
              >
                {t('dashboard.scheduleMeeting')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {upcomingSchedules.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors"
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
                      <span className="font-mono text-[#2563eb] dark:text-[#b4c5ff]">
                        {item.meetingCode}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          .writeText(`${window.location.origin}/?join=${item.meetingCode}`)
                          .catch(() => {});
                        pushToast('Meeting link copied', 'success');
                      }}
                      className="min-h-[36px] rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Copy Link
                    </button>
                    <button
                      type="button"
                      onClick={() => handleJoinScheduled(item.meetingCode)}
                      className="min-h-[36px] rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
              {t('dashboard.recentMeetings')}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('dashboard.viewAll')}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-12 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : history.length === 0 && recentMeetings.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Clock className="h-6 w-6 mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No past sessions yet
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Meetings you create or join appear here with duration and recaps.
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
                  className="px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors"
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
                      className="min-h-[34px] rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb] hover:text-[#2563eb] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Rejoin
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate('history')}
                      className="min-h-[34px] px-2 text-xs font-semibold text-slate-600 hover:text-[#0f2350] dark:text-slate-400 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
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

      {/* Row 2: AI Meeting Notes + Recent Recordings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <section className="lg:col-span-7 rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-4 w-4 text-[#7c3aed] dark:text-[#d2bbff] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
                AI Meeting Notes
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              All notes
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : aiNotesHistory.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <Sparkles className="h-6 w-6 mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No AI meeting notes saved yet
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                After any meeting with live captions, chat messages, or manual notes, generate a structured summary in History or right when the call ends.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {aiNotesHistory.slice(0, 4).map((item) => {
                const actionCount = item.aiSummary?.actionItems?.length || 0;
                const decisionCount = item.aiSummary?.decisionsMade?.length || 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate('history')}
                    className="w-full text-left px-4 sm:px-6 py-4 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                        {item.meetingTitle}
                      </p>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {new Date(item.joinedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                      {item.aiSummary?.executiveSummary}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                      {decisionCount} {decisionCount === 1 ? 'decision' : 'decisions'} ·{' '}
                      {actionCount} action {actionCount === 1 ? 'item' : 'items'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl surface-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-[#0f2350]/8 dark:border-white/8">
            <div className="flex items-center gap-2 min-w-0">
              <Film className="h-4 w-4 text-[#0891b2] dark:text-[#b4c5ff] shrink-0" />
              <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white truncate">
                Recent Recordings
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('recordings')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Library
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-4 sm:p-6 space-y-3">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : recordings.length === 0 ? (
            <div className="px-4 sm:px-6 py-10 text-center">
              <Film className="h-6 w-6 mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                No cloud recordings yet
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {egressConfigured
                  ? 'Start a LiveKit Cloud Recording from the More Options menu inside any hosted meeting.'
                  : 'Connect LiveKit Egress with cloud storage to capture and replay MP4 meeting recordings.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {recordings.slice(0, 4).map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onNavigate('recordings')}
                  className="w-full text-left px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f6f9fe] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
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
      </div>
    </div>
  );
}
