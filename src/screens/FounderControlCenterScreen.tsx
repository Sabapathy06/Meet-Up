import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bug,
  Calendar,
  CheckCircle2,
  Compass,
  Crown,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  LayoutDashboard,
  Lightbulb,
  Linkedin,
  Loader2,
  Mail,
  MessageSquarePlus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { AdminEmailPanel } from '../components/AdminEmailPanel';
import { AdminActiveBadge, FounderBadge } from '../components/FounderBadge';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  FeatureRequestsScreen,
  ReleaseNotesScreen,
  RoadmapScreen,
} from './CommunityProductScreens';
import { FeedbackCenterScreen } from './FeedbackCenterScreen';
import type {
  AdminOverviewResponse,
  AppScreen,
  CreatorProfileData,
} from '../types/connectmeet';

type ControlTab =
  | 'overview'
  | 'feedback'
  | 'features'
  | 'roadmap'
  | 'releases'
  | 'creator'
  | 'system';

interface FounderControlCenterScreenProps {
  onNavigate: (screen: AppScreen) => void;
}

const TABS: Array<{
  id: ControlTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'feedback', label: 'Feedback', icon: MessageSquarePlus },
  { id: 'features', label: 'Feature Requests', icon: Lightbulb },
  { id: 'roadmap', label: 'Roadmap', icon: Compass },
  { id: 'releases', label: 'Release Notes', icon: Sparkles },
  { id: 'creator', label: 'Creator Profile', icon: UserCheck },
  { id: 'system', label: 'System & Email', icon: Activity },
];

export function FounderControlCenterScreen({ onNavigate }: FounderControlCenterScreenProps) {
  const {
    isAdmin,
    isFounder,
    whatsNewEnabled,
    whatsNewUpdating,
    setWhatsNewEnabled,
    pushToast,
  } = useApp();
  const [activeTab, setActiveTab] = useState<ControlTab>('overview');

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [dispatchingReminders, setDispatchingReminders] = useState(false);

  // Creator profile state
  const [creator, setCreator] = useState<CreatorProfileData | null>(null);
  const [creatorDraft, setCreatorDraft] = useState({
    fullName: 'Sabapathy S S',
    designation: 'Founder & Creator of MeetUp',
    shortBio: '',
    technicalInterests: '',
    visionText: '',
    creatorMessage: '',
    portfolioUrl: '',
    linkedinUrl: '',
    photoUrl: '',
  });
  const [loadingCreator, setLoadingCreator] = useState(false);
  const [savingCreator, setSavingCreator] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removePhotoRequested, setRemovePhotoRequested] = useState(false);
  const [photoImgFailed, setPhotoImgFailed] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const loadOverview = useCallback(async () => {
    if (!isAdmin && !isFounder) return;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const data = await api.getAdminOverview();
      setOverview(data);
    } catch (err: unknown) {
      setOverviewError(
        err instanceof Error ? err.message : 'Unable to load Founder Control Center overview.'
      );
    } finally {
      setLoadingOverview(false);
    }
  }, [isAdmin, isFounder]);

  const loadCreator = useCallback(async () => {
    setLoadingCreator(true);
    try {
      const res = await api.getCreatorProfile();
      setCreator(res.creator);
      setCreatorDraft({
        fullName: res.creator.fullName,
        designation: res.creator.designation,
        shortBio: res.creator.shortBio,
        technicalInterests: res.creator.technicalInterests.join(', '),
        visionText: res.creator.visionText,
        creatorMessage: res.creator.creatorMessage,
        portfolioUrl: res.creator.portfolioUrl,
        linkedinUrl: res.creator.linkedinUrl,
        photoUrl: res.creator.photoUrl || '',
      });
      setRemovePhotoRequested(false);
      setPhotoImgFailed(false);
    } catch (err: unknown) {
      pushToast(
        'Could not load creator profile',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoadingCreator(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (isAdmin || isFounder) {
      void loadOverview();
    }
  }, [isAdmin, isFounder, loadOverview]);

  useEffect(() => {
    if (activeTab === 'creator' && !creator && (isAdmin || isFounder)) {
      void loadCreator();
    }
  }, [activeTab, creator, isAdmin, isFounder, loadCreator]);

  const handleDispatchReminders = async () => {
    if (dispatchingReminders) return;
    setDispatchingReminders(true);
    try {
      const res = await api.dispatchMeetingReminders();
      pushToast(
        'Reminder check completed',
        'success',
        `Checked ${res.checked} upcoming meetings · ${res.remindersSent} sent · ${res.failures} failed`
      );
      void loadOverview();
    } catch (err: unknown) {
      pushToast(
        'Reminder dispatch failed',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDispatchingReminders(false);
    }
  };

  const handleCreatorPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const res = await api.uploadCreatorPhoto(file);
      setCreator(res.creator);
      setCreatorDraft((prev) => ({ ...prev, photoUrl: res.photoUrl }));
      setRemovePhotoRequested(false);
      setPhotoImgFailed(false);
      pushToast('Creator profile photo saved permanently', 'success');
    } catch (err: unknown) {
      pushToast(
        'Photo upload failed',
        'error',
        err instanceof Error ? err.message : 'Unable to upload photo.'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSaveCreatorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreator) return;
    setSavingCreator(true);
    try {
      const trimmedPhoto = creatorDraft.photoUrl.trim();
      const res = await api.updateCreatorProfile({
        fullName: creatorDraft.fullName.trim(),
        designation: creatorDraft.designation.trim(),
        shortBio: creatorDraft.shortBio.trim(),
        technicalInterests: creatorDraft.technicalInterests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        visionText: creatorDraft.visionText.trim(),
        creatorMessage: creatorDraft.creatorMessage.trim(),
        portfolioUrl: creatorDraft.portfolioUrl.trim(),
        linkedinUrl: creatorDraft.linkedinUrl.trim(),
        ...(removePhotoRequested
          ? { removePhoto: true }
          : trimmedPhoto
            ? { photoUrl: trimmedPhoto }
            : {}),
      });
      setCreator(res.creator);
      setCreatorDraft((prev) => ({ ...prev, photoUrl: res.creator.photoUrl || '' }));
      setRemovePhotoRequested(false);
      pushToast('Public Creator Profile updated', 'success');
    } catch (err: unknown) {
      pushToast(
        'Save failed',
        'error',
        err instanceof Error ? err.message : 'Unable to save creator profile.'
      );
    } finally {
      setSavingCreator(false);
    }
  };

  // Defense-in-depth UI access guard (backend enforces requireAdmin on all routes)
  if (!isAdmin && !isFounder) {
    return (
      <div className="max-w-xl mx-auto py-12">
        <div className="rounded-3xl surface-card p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-500">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white">
            Administrator Access Required
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            The MeetUp Founder Control Center is restricted to verified platform administrators.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const m = overview?.metrics;
  const h = overview?.health;

  return (
    <div className="space-y-6 min-w-0">
      {/* Header Banner */}
      <section className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-50/80 via-white to-blue-50/70 dark:from-[#171d32] dark:via-[#11192e] dark:to-[#0f172a] p-5 sm:p-7 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <FounderBadge
                variant="admin"
                size="md"
                label={isFounder ? 'MeetUp Founder & Administrator' : 'MeetUp Administrator'}
              />
              <AdminActiveBadge />
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white tracking-tight flex items-center gap-2.5">
              <Crown className="h-6 w-6 text-amber-500 dark:text-amber-300 shrink-0" />
              <span>Founder Control Center</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Manage MeetUp feedback, feature requests, product roadmap, release notes, public
              creator profile, and real-time email &amp; system diagnostics from one protected console.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loadingOverview}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/8 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              Refresh Metrics
            </button>
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              View Public About Page
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Founder Control Center sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 rounded-2xl surface-card p-1.5"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(id)}
              className={`min-h-[38px] inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#2563eb] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/6 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
              {id === 'feedback' && m && m.newFeedback > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {m.newFeedback}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB A: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {overviewError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-200"
            >
              <span>{overviewError}</span>
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {loadingOverview && !overview ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <div key={n} className="h-28 rounded-2xl surface-card animate-pulse" />
              ))}
            </div>
          ) : (
            m && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-2xl surface-card p-5">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Registered Users</span>
                      <Users className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd]" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.totalUsers}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {m.activeParticipantsNow} in live calls ({m.activeRoomsNow}{' '}
                      {m.activeRoomsNow === 1 ? 'room' : 'rooms'})
                    </p>
                  </div>

                  <div className="rounded-2xl surface-card p-5">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Meetings Created</span>
                      <Video className="h-4 w-4 text-cyan-600 dark:text-cyan-300" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.totalMeetings}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {m.scheduledMeetings} scheduled · {m.activeMeetingsInDb} active records
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('feedback')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Feedback Submissions</span>
                      <MessageSquarePlus className="h-4 w-4 text-violet-600 dark:text-violet-300" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.totalFeedback}
                    </p>
                    <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-300 font-medium tabular-nums">
                      {m.newFeedback} new · {m.pendingBugReports} open{' '}
                      {m.pendingBugReports === 1 ? 'bug' : 'bugs'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('features')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Feature Requests</span>
                      <Lightbulb className="h-4 w-4 text-amber-500" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.totalFeatureRequests}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {m.totalFeatureVotes} total community votes
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('roadmap')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Roadmap Items</span>
                      <Compass className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.roadmapItems}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Manage stages &amp; milestones
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('releases')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Release Notes</span>
                      <Sparkles className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd]" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.releaseNotes}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Publish changelog updates
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('system')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Email Delivery</span>
                      <Mail className="h-4 w-4 text-sky-600 dark:text-sky-300" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.emailsDeliveredOrAccepted}
                      <span className="text-sm font-normal text-slate-400"> / {m.emailsTotal}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {m.emailsFailed} failed or bounced
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('feedback')}
                    className="text-left rounded-2xl surface-card surface-card-interactive p-5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">Open Bug Reports</span>
                      <Bug className="h-4 w-4 text-rose-500" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold text-[#0f2350] dark:text-white tabular-nums">
                      {m.pendingBugReports}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Unresolved user bug reports
                    </p>
                  </button>
                </div>

                {/* What's New Public Visibility Control */}
                <section className="rounded-2xl surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        whatsNewEnabled
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-500 dark:bg-white/8 dark:text-slate-400'
                      }`}
                    >
                      {whatsNewEnabled ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-[#0f2350] dark:text-white">
                          What&apos;s New Section Visibility
                        </h3>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            whatsNewEnabled
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-white/8 dark:text-slate-300'
                          }`}
                        >
                          {whatsNewEnabled ? 'Visible to Users' : 'Hidden from Users'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        Show What&apos;s New in navigation only when you publish a MeetUp update. Turn it off anytime to keep the app clean.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={whatsNewUpdating}
                      onClick={() => void setWhatsNewEnabled(!whatsNewEnabled)}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                        whatsNewEnabled
                          ? 'border border-[#0f2350]/14 dark:border-white/14 bg-white dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1e2942]'
                          : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                      }`}
                    >
                      {whatsNewUpdating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {whatsNewEnabled ? 'Hide from Users' : 'Show to Users'}
                    </button>
                  </div>
                </section>

                {/* Recent Feedback & Service Health Row */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <section className="lg:col-span-7 rounded-2xl surface-card overflow-hidden">
                    <div className="px-5 py-4 border-b border-[#0f2350]/8 dark:border-white/8 flex items-center justify-between gap-3">
                      <h3 className="font-display text-sm font-bold text-[#0f2350] dark:text-white">
                        Latest Feedback Activity
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('feedback')}
                        className="text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
                      >
                        Open Feedback Dashboard →
                      </button>
                    </div>
                    {overview.recentFeedback.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        No feedback submissions recorded yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#0f2350]/6 dark:divide-white/6">
                        {overview.recentFeedback.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveTab('feedback')}
                            className="w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                                  {item.referenceId}
                                </span>
                                <span className="capitalize">
                                  {item.category.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate mt-0.5">
                                {item.title}
                              </p>
                            </div>
                            <span className="rounded-md border border-[#0f2350]/10 dark:border-white/12 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600 dark:text-slate-300 shrink-0">
                              {item.status.replace(/_/g, ' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="lg:col-span-5 rounded-2xl surface-card p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-bold text-[#0f2350] dark:text-white flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-emerald-500" />
                        Platform Health Snapshot
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('system')}
                        className="text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
                      >
                        Full Diagnostics
                      </button>
                    </div>

                    {h && (
                      <div className="space-y-2.5 text-xs">
                        <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5">
                          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-2">
                            <Database className="h-3.5 w-3.5 text-[#2563eb]" />
                            PostgreSQL Database
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Connected
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5">
                          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-2">
                            <Video className="h-3.5 w-3.5 text-[#2563eb]" />
                            Media Transport
                          </span>
                          <span className="font-semibold text-[#0f2350] dark:text-white">
                            {h.livekitConfigured ? 'LiveKit SFU Active' : 'WebRTC Fallback'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5">
                          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-2">
                            <Mail className="h-3.5 w-3.5 text-[#2563eb]" />
                            Resend Email Service
                          </span>
                          <span
                            className={`font-semibold ${
                              h.resendConfigured
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-300'
                            }`}
                          >
                            {h.resendConfigured
                              ? h.resendMode === 'production'
                                ? 'Custom Domain'
                                : 'Testing Mode'
                              : 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5">
                          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-2">
                            <Sparkles className="h-3.5 w-3.5 text-[#2563eb]" />
                            AI Meeting Assistant
                          </span>
                          <span className="font-semibold text-[#0f2350] dark:text-white">
                            {h.geminiConfigured ? 'Configured' : 'Unavailable'}
                          </span>
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* TAB B: FEEDBACK MANAGEMENT */}
      {activeTab === 'feedback' && (
        <FeedbackCenterScreen embeddedInWorkspace initialTab="admin" onNavigate={onNavigate} />
      )}

      {/* TAB C: FEATURE REQUESTS */}
      {activeTab === 'features' && (
        <FeatureRequestsScreen embeddedInWorkspace onNavigate={onNavigate} />
      )}

      {/* TAB D: PRODUCT ROADMAP */}
      {activeTab === 'roadmap' && <RoadmapScreen embeddedInWorkspace onNavigate={onNavigate} />}

      {/* TAB E: RELEASE NOTES */}
      {activeTab === 'releases' && (
        <div className="space-y-5">
          <div className="rounded-2xl surface-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
                Public What&apos;s New Status:{' '}
                <span className={whatsNewEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                  {whatsNewEnabled ? 'Visible to all users' : 'Hidden from regular users'}
                </span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Enable when announcing a new web update; hide when no recent announcement is active.
              </p>
            </div>
            <button
              type="button"
              disabled={whatsNewUpdating}
              onClick={() => void setWhatsNewEnabled(!whatsNewEnabled)}
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 shrink-0 cursor-pointer ${
                whatsNewEnabled
                  ? 'border border-[#0f2350]/14 dark:border-white/14 bg-white dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1e2942]'
                  : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
              }`}
            >
              {whatsNewUpdating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {whatsNewEnabled ? 'Hide What\'s New' : 'Show What\'s New'}
            </button>
          </div>
          <ReleaseNotesScreen embeddedInWorkspace onNavigate={onNavigate} />
        </div>
      )}

      {/* TAB F: CREATOR PROFILE */}
      {activeTab === 'creator' && (
        <section className="rounded-2xl surface-card overflow-hidden">
          <div className="border-b border-[#0f2350]/8 dark:border-white/8 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                Public Creator Profile Settings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Updates the Meet the Creator section on the public About MeetUp page. Private admin
                emails and internal notes are never displayed publicly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
            >
              Preview About Page
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>

          {loadingCreator ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" />
              Loading creator profile...
            </div>
          ) : (
            <form onSubmit={handleSaveCreatorProfile} className="p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-[#0f2350]/8 dark:border-white/8">
                <div className="h-20 w-20 rounded-2xl overflow-hidden border border-[#0f2350]/12 dark:border-white/15 bg-gradient-to-br from-[#2563eb] to-[#0891b2] flex items-center justify-center shrink-0">
                  {creatorDraft.photoUrl && !photoImgFailed ? (
                    <img
                      src={creatorDraft.photoUrl}
                      alt={creatorDraft.fullName}
                      onError={() => setPhotoImgFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-2xl font-bold text-white">SS</span>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                      {creatorDraft.fullName || 'Sabapathy S S'}
                    </p>
                    <FounderBadge variant="profile" size="xs" label="Founder & Creator" />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleCreatorPhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2350]/14 dark:border-white/15 px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/6 disabled:opacity-60 cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {uploadingPhoto ? 'Uploading...' : 'Upload Creator Photo'}
                    </button>
                    {creatorDraft.photoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatorDraft((p) => ({ ...p, photoUrl: '' }));
                          setRemovePhotoRequested(true);
                          setPhotoImgFailed(false);
                        }}
                        className="rounded-xl px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                      >
                        Remove Photo
                      </button>
                    )}
                  </div>
                  {photoImgFailed && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Previous photo was uploaded before permanent database storage. Please upload your photo once to save it permanently.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                    Public Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={creatorDraft.fullName}
                    onChange={(e) => setCreatorDraft((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                    Public Designation
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={creatorDraft.designation}
                    onChange={(e) =>
                      setCreatorDraft((p) => ({ ...p, designation: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5 flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-[#2563eb]" />
                    Portfolio URL (HTTPS)
                  </label>
                  <input
                    type="url"
                    required
                    value={creatorDraft.portfolioUrl}
                    onChange={(e) =>
                      setCreatorDraft((p) => ({ ...p, portfolioUrl: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5 flex items-center gap-1.5">
                    <Linkedin className="h-3.5 w-3.5 text-[#0a66c2]" />
                    LinkedIn URL (HTTPS)
                  </label>
                  <input
                    type="url"
                    required
                    value={creatorDraft.linkedinUrl}
                    onChange={(e) =>
                      setCreatorDraft((p) => ({ ...p, linkedinUrl: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                  Creator Message (Quote on About MeetUp)
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={creatorDraft.creatorMessage}
                  onChange={(e) =>
                    setCreatorDraft((p) => ({ ...p, creatorMessage: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                  Short Bio
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={creatorDraft.shortBio}
                  onChange={(e) => setCreatorDraft((p) => ({ ...p, shortBio: e.target.value }))}
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                  Product Vision
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={creatorDraft.visionText}
                  onChange={(e) => setCreatorDraft((p) => ({ ...p, visionText: e.target.value }))}
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                  Focus &amp; Technical Interests (comma-separated)
                </label>
                <input
                  type="text"
                  value={creatorDraft.technicalInterests}
                  onChange={(e) =>
                    setCreatorDraft((p) => ({ ...p, technicalInterests: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingCreator}
                  className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {savingCreator ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {savingCreator ? 'Saving...' : 'Save Creator Profile'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* TAB G: SYSTEM MONITORING & RESEND EMAIL */}
      {activeTab === 'system' && (
        <div className="space-y-6">
          <section className="rounded-2xl surface-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#2563eb]" />
                Scheduled Meeting Reminder Dispatcher
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Runs automatically every 60 seconds. Trigger an immediate check for due reminders.
              </p>
            </div>
            <button
              type="button"
              disabled={dispatchingReminders}
              onClick={() => void handleDispatchReminders()}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[#2563eb]/30 bg-[#2563eb]/10 px-4 py-2 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:bg-[#2563eb]/18 disabled:opacity-60 transition-colors shrink-0 cursor-pointer"
            >
              {dispatchingReminders ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {dispatchingReminders ? 'Checking Reminders...' : 'Run Reminder Dispatch Now'}
            </button>
          </section>

          {h && !h.webhookSecretConfigured && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Webhook signature verification is not yet configured.</strong> Set{' '}
                <code className="font-mono">RESEND_WEBHOOK_SECRET</code> on the server to verify
                live delivery webhook events from Resend.
              </span>
            </div>
          )}

          <AdminEmailPanel />
        </div>
      )}
    </div>
  );
}
