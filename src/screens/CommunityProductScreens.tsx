import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowBigUp,
  Bug,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Edit3,
  Lightbulb,
  Loader2,
  Megaphone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PublicPageLayout } from '../components/PublicPageLayout';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type {
  AppScreen,
  FeatureRequestCategory,
  FeatureRequestRecord,
  FeatureRequestStatus,
  ReleaseNoteRecord,
  RoadmapItemRecord,
  RoadmapStatus,
} from '../types/connectmeet';

interface CommunityScreenProps {
  embeddedInWorkspace?: boolean;
  compactUserView?: boolean;
  onNavigate: (screen: AppScreen) => void;
}

const FEATURE_CATEGORIES: Array<{ value: FeatureRequestCategory; label: string }> = [
  { value: 'meetings', label: 'Video Meetings' },
  { value: 'ai_assistant', label: 'AI Assistant' },
  { value: 'collaboration', label: 'Collaboration' },
  { value: 'scheduling', label: 'Scheduling' },
  { value: 'mobile', label: 'Mobile Experience' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'other', label: 'Other' },
];

const FEATURE_STATUS_META: Record<FeatureRequestStatus, { label: string; className: string }> = {
  under_review: {
    label: 'Under Review',
    className:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25',
  },
  planned: {
    label: 'Planned',
    className:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/25',
  },
  in_development: {
    label: 'In Development',
    className:
      'bg-blue-50 text-blue-800 border-blue-200 dark:bg-[#2563eb]/20 dark:text-[#93c5fd] dark:border-[#60a5fa]/30',
  },
  released: {
    label: 'Released',
    className:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/25',
  },
};

const ROADMAP_STATUS_META: Record<
  RoadmapStatus,
  { label: string; subtitle: string; badgeClass: string; dotClass: string }
> = {
  in_progress: {
    label: 'In Progress',
    subtitle: 'Actively being engineered right now',
    badgeClass:
      'bg-blue-50 text-blue-800 border-blue-200 dark:bg-[#2563eb]/20 dark:text-[#93c5fd] dark:border-[#60a5fa]/30',
    dotClass: 'bg-[#2563eb]',
  },
  under_testing: {
    label: 'Under Testing',
    subtitle: 'Undergoing validation and polish before release',
    badgeClass:
      'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-400/25',
    dotClass: 'bg-cyan-500',
  },
  planned: {
    label: 'Planned',
    subtitle: 'Scoped and queued for upcoming milestones',
    badgeClass:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/25',
    dotClass: 'bg-violet-500',
  },
  exploring: {
    label: 'Exploring',
    subtitle: 'Gathering community input and technical research',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25',
    dotClass: 'bg-amber-500',
  },
  released: {
    label: 'Released',
    subtitle: 'Live in MeetUp today',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/25',
    dotClass: 'bg-emerald-500',
  },
};

const ROADMAP_ORDER: RoadmapStatus[] = [
  'in_progress',
  'under_testing',
  'planned',
  'exploring',
  'released',
];

function formatShortDate(dateStr: string): string {
  try {
    const normalized = dateStr.length === 10 ? `${dateStr}T12:00:00Z` : dateStr;
    return new Date(normalized).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

/* ========================================================================== */
/*  1. FEATURE REQUESTS & COMMUNITY VOTING                                    */
/* ========================================================================== */
export function FeatureRequestsScreen({
  embeddedInWorkspace = false,
  onNavigate,
}: CommunityScreenProps) {
  const { firebaseUser, isAdmin, pushToast } = useApp();
  const isAuthenticated = Boolean(firebaseUser);

  const [requests, setRequests] = useState<FeatureRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sort, setSort] = useState<'popular' | 'recent'>('popular');
  const [statusFilter, setStatusFilter] = useState<'all' | FeatureRequestStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [votingIds, setVotingIds] = useState<Record<string, boolean>>({});

  // New suggestion modal/drawer
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState<FeatureRequestCategory>('meetings');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeatureRequestRecord | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listFeatureRequests({
        sort,
        status: statusFilter,
        category: categoryFilter,
        search,
      });
      setRequests(res.requests);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load feature requests.');
    } finally {
      setLoading(false);
    }
  }, [sort, statusFilter, categoryFilter, search]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleToggleVote = async (item: FeatureRequestRecord) => {
    if (!isAuthenticated) {
      pushToast('Sign in to vote', 'info', 'Create or sign in to your MeetUp account to upvote ideas.');
      onNavigate('login');
      return;
    }
    if (votingIds[item.id]) return;

    setVotingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const res = await api.toggleFeatureVote(item.id);
      setRequests((prev) =>
        prev.map((r) =>
          r.id === item.id ? { ...r, voteCount: res.voteCount, hasVoted: res.hasVoted } : r
        )
      );
    } catch (err: unknown) {
      pushToast('Vote failed', 'error', err instanceof Error ? err.message : 'Could not record vote.');
    } finally {
      setVotingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onNavigate('login');
      return;
    }
    setCreateError(null);
    if (newTitle.trim().length < 4 || newDesc.trim().length < 12) {
      setCreateError('Please enter a title (min 4 chars) and a clear description (min 12 chars).');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createFeatureRequest({
        title: newTitle.trim(),
        description: newDesc.trim(),
        category: newCategory,
      });
      setRequests((prev) => [res.request, ...prev]);
      setNewTitle('');
      setNewDesc('');
      setComposerOpen(false);
      pushToast('Feature request published', 'success', 'Your idea is now live for community voting.');
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Unable to submit feature request.');
    } finally {
      setCreating(false);
    }
  };

  const handleAdminStatusChange = async (id: string, status: FeatureRequestStatus) => {
    try {
      const res = await api.updateAdminFeatureRequest(id, { status });
      setRequests((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: res.request.status } : r))
      );
      pushToast('Status updated', 'success', `Feature status changed to ${FEATURE_STATUS_META[status].label}.`);
    } catch (err: unknown) {
      pushToast('Update failed', 'error', err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleAdminDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteAdminFeatureRequest(target.id);
      setRequests((prev) => prev.filter((r) => r.id !== target.id));
      pushToast('Feature request removed', 'info');
    } catch (err: unknown) {
      pushToast('Delete failed', 'error', err instanceof Error ? err.message : 'Could not delete item.');
    }
  };

  const content = (
    <div className={embeddedInWorkspace ? 'space-y-6' : 'mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-16 space-y-6'}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2563eb] dark:text-[#93c5fd] mb-2">
            <Lightbulb className="h-4 w-4" />
            Community Voting
          </div>
          <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white">
            Feature Requests
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
            Suggest improvements for MeetUp and upvote the ideas you want prioritized next. Each
            account can cast one vote per request.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!isAuthenticated) {
                pushToast('Sign in required', 'info', 'Sign in to suggest a new feature request.');
                onNavigate('login');
                return;
              }
              setComposerOpen((o) => !o);
            }}
            className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
          >
            {composerOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {composerOpen ? 'Close Form' : 'Suggest a Feature'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('roadmap')}
            className="rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
          >
            View Roadmap
          </button>
        </div>
      </div>

      {/* New Feature Composer */}
      {composerOpen && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl surface-card p-5 sm:p-6 space-y-4 border border-[#2563eb]/30"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
              Propose a New MeetUp Feature
            </h2>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                Feature Title *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Export AI meeting summaries to Google Docs"
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as FeatureRequestCategory)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
              >
                {FEATURE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
              Why would this help? *
            </label>
            <textarea
              required
              rows={3}
              maxLength={2500}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Explain the use case and how you envision it working inside MeetUp..."
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          {createError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{createError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 cursor-pointer"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Publish Feature Request
            </button>
          </div>
        </form>
      )}

      {/* Filter & Sort Controls */}
      <div className="rounded-2xl surface-card p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search feature requests..."
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] pl-9 pr-3 py-2 text-xs sm:text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Sort feature requests"
              value={sort}
              onChange={(e) => setSort(e.target.value as 'popular' | 'recent')}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs font-medium text-[#0f2350] dark:text-white"
            >
              <option value="popular">Most Popular</option>
              <option value="recent">Recently Submitted</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs font-medium text-[#0f2350] dark:text-white"
            >
              <option value="all">All Categories</option>
              {FEATURE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {(
            [
              { value: 'all', label: 'All Statuses' },
              { value: 'under_review', label: 'Under Review' },
              { value: 'planned', label: 'Planned' },
              { value: 'in_development', label: 'In Development' },
              { value: 'released', label: 'Released' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2563eb] text-white'
                    : 'bg-slate-100/80 dark:bg-white/6 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 rounded-2xl surface-card animate-pulse" />
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl surface-card p-10 text-center">
          <Lightbulb className="h-8 w-8 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
            No matching feature requests
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Try clearing your filters or suggest the first idea in this category.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((item) => {
            const statusMeta = FEATURE_STATUS_META[item.status] || FEATURE_STATUS_META.under_review;
            const catLabel =
              FEATURE_CATEGORIES.find((c) => c.value === item.category)?.label || 'Platform';
            const busy = Boolean(votingIds[item.id]);
            return (
              <article
                key={item.id}
                className="rounded-2xl surface-card p-4 sm:p-5 flex items-start gap-4"
              >
                {/* Upvote Column */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleVote(item)}
                  aria-pressed={item.hasVoted}
                  aria-label={item.hasVoted ? `Remove vote for ${item.title}` : `Upvote ${item.title}`}
                  className={`flex flex-col items-center justify-center min-w-[58px] rounded-xl border px-2.5 py-2.5 transition-all shrink-0 cursor-pointer disabled:opacity-60 ${
                    item.hasVoted
                      ? 'border-[#2563eb] bg-blue-50 text-[#1d4ed8] dark:bg-[#2563eb]/25 dark:text-[#93c5fd] dark:border-[#60a5fa]/50'
                      : 'border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] text-slate-700 dark:text-slate-200 hover:border-[#2563eb]/50'
                  }`}
                >
                  <ArrowBigUp
                    className={`h-5 w-5 ${item.hasVoted ? 'fill-current' : ''}`}
                  />
                  <span className="font-display text-sm font-bold tabular-nums leading-none mt-0.5">
                    {item.voteCount}
                  </span>
                </button>

                {/* Main Details */}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#0f2350] dark:text-white leading-snug">
                      {item.title}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {item.description}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 dark:bg-white/8 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-200">
                        {catLabel}
                      </span>
                      <span>Suggested by {item.authorName}</span>
                      <span>·</span>
                      <span>{formatShortDate(item.createdAt)}</span>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Change status for ${item.title}`}
                          value={item.status}
                          onChange={(e) =>
                            void handleAdminStatusChange(
                              item.id,
                              e.target.value as FeatureRequestStatus
                            )
                          }
                          className="rounded-lg border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-2 py-1 text-[11px] font-medium text-[#0f2350] dark:text-slate-200"
                        >
                          <option value="under_review">Under Review</option>
                          <option value="planned">Planned</option>
                          <option value="in_development">In Development</option>
                          <option value="released">Released</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          aria-label="Delete feature request"
                          className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Feature Request?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.title}" and its associated votes permanently?`
            : ''
        }
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleAdminDelete()}
      />
    </div>
  );

  if (embeddedInWorkspace) return content;

  return (
    <PublicPageLayout
      activeScreen="feature-requests"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {content}
    </PublicPageLayout>
  );
}

/* ========================================================================== */
/*  2. PUBLIC PRODUCT ROADMAP                                                 */
/* ========================================================================== */
export function RoadmapScreen({
  embeddedInWorkspace = false,
  onNavigate,
}: CommunityScreenProps) {
  const { firebaseUser, isAdmin, pushToast } = useApp();
  const isAuthenticated = Boolean(firebaseUser);

  const [items, setItems] = useState<RoadmapItemRecord[]>([]);
  const [featureOptions, setFeatureOptions] = useState<FeatureRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | RoadmapStatus>('all');
  const [votingIds, setVotingIds] = useState<Record<string, boolean>>({});

  // Admin editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RoadmapItemRecord | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formStatus, setFormStatus] = useState<RoadmapStatus>('planned');
  const [formCategory, setFormCategory] = useState('Platform');
  const [formTimeline, setFormTimeline] = useState('');
  const [formLinkedFeatureId, setFormLinkedFeatureId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RoadmapItemRecord | null>(null);

  const loadRoadmap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listRoadmap();
      setItems(res.items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load product roadmap.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoadmap();
  }, [loadRoadmap]);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .listFeatureRequests({ sort: 'popular' })
      .then((res) => setFeatureOptions(res.requests))
      .catch(() => {});
  }, [isAdmin]);

  const openCreateForm = () => {
    setEditingItem(null);
    setFormTitle('');
    setFormDesc('');
    setFormStatus('planned');
    setFormCategory('Platform');
    setFormTimeline('Upcoming');
    setFormLinkedFeatureId('');
    setEditorOpen(true);
  };

  const openEditForm = (item: RoadmapItemRecord) => {
    setEditingItem(item);
    setFormTitle(item.title);
    setFormDesc(item.description);
    setFormStatus(item.status);
    setFormCategory(item.category);
    setFormTimeline(item.targetTimeline || '');
    setFormLinkedFeatureId(item.linkedFeatureRequestId || '');
    setEditorOpen(true);
  };

  const handleSaveRoadmap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        title: formTitle.trim(),
        description: formDesc.trim(),
        status: formStatus,
        category: formCategory.trim() || 'Platform',
        targetTimeline: formTimeline.trim() || null,
        linkedFeatureRequestId: formLinkedFeatureId || null,
      };
      if (editingItem) {
        await api.updateRoadmapItem(editingItem.id, payload);
        pushToast('Roadmap item updated', 'success');
      } else {
        await api.createRoadmapItem(payload);
        pushToast('Roadmap item added', 'success');
      }
      setEditorOpen(false);
      await loadRoadmap();
    } catch (err: unknown) {
      pushToast('Save failed', 'error', err instanceof Error ? err.message : 'Unable to save roadmap item.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRoadmap = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteRoadmapItem(target.id);
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      pushToast('Roadmap item deleted', 'info');
    } catch (err: unknown) {
      pushToast('Delete failed', 'error', err instanceof Error ? err.message : 'Unable to delete item.');
    }
  };

  const handleVoteLinkedFeature = async (item: RoadmapItemRecord) => {
    if (!item.linkedFeatureRequestId) return;
    if (!isAuthenticated) {
      pushToast('Sign in to vote', 'info', 'Sign in to vote on linked MeetUp roadmap items.');
      onNavigate('login');
      return;
    }
    const fid = item.linkedFeatureRequestId;
    if (votingIds[fid]) return;
    setVotingIds((prev) => ({ ...prev, [fid]: true }));
    try {
      const res = await api.toggleFeatureVote(fid);
      setItems((prev) =>
        prev.map((row) =>
          row.linkedFeatureRequestId === fid
            ? { ...row, voteCount: res.voteCount, hasVoted: res.hasVoted }
            : row
        )
      );
    } catch (err: unknown) {
      pushToast('Vote failed', 'error', err instanceof Error ? err.message : 'Could not update vote.');
    } finally {
      setVotingIds((prev) => {
        const next = { ...prev };
        delete next[fid];
        return next;
      });
    }
  };

  const grouped = useMemo(() => {
    const map: Record<RoadmapStatus, RoadmapItemRecord[]> = {
      in_progress: [],
      under_testing: [],
      planned: [],
      exploring: [],
      released: [],
    };
    for (const item of items) {
      if (item.status in map) map[item.status].push(item);
    }
    return map;
  }, [items]);

  const visibleStatuses =
    statusFilter === 'all' ? ROADMAP_ORDER : [statusFilter];

  const content = (
    <div className={embeddedInWorkspace ? 'space-y-6' : 'mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-16 space-y-6'}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2563eb] dark:text-[#93c5fd] mb-2">
            <Compass className="h-4 w-4" />
            Product Direction
          </div>
          <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white">
            MeetUp Product Roadmap
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
            A transparent look at what is live in MeetUp today, what is actively in development, and
            what we are exploring next.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Roadmap Item
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('feature-requests')}
            className="rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
          >
            Suggest &amp; Vote
          </button>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-[#2563eb] text-white'
              : 'border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] text-slate-600 dark:text-slate-300'
          }`}
        >
          All Stages ({items.length})
        </button>
        {ROADMAP_ORDER.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              statusFilter === st
                ? 'bg-[#2563eb] text-white'
                : 'border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] text-slate-600 dark:text-slate-300'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${ROADMAP_STATUS_META[st].dotClass}`} />
            {ROADMAP_STATUS_META[st].label} ({grouped[st].length})
          </button>
        ))}
      </div>

      {/* Admin Create/Edit Panel */}
      {isAdmin && editorOpen && (
        <form
          onSubmit={handleSaveRoadmap}
          className="rounded-2xl surface-card p-5 sm:p-6 space-y-4 border border-[#2563eb]/35"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
              {editingItem ? 'Edit Roadmap Item' : 'Add Roadmap Item'}
            </h2>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Title *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Stage *
              </label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as RoadmapStatus)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
              >
                {ROADMAP_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {ROADMAP_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Category
              </label>
              <input
                type="text"
                maxLength={60}
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                placeholder="Core Meetings, AI Assistant, Scheduling..."
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Timeline Label (Optional)
              </label>
              <input
                type="text"
                maxLength={40}
                value={formTimeline}
                onChange={(e) => setFormTimeline(e.target.value)}
                placeholder="Live Now, Next Update, Upcoming..."
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
              Link to Community Feature Request (Optional — enables voting on this card)
            </label>
            <select
              value={formLinkedFeatureId}
              onChange={(e) => setFormLinkedFeatureId(e.target.value)}
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
            >
              <option value="">None</option>
              {featureOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} ({f.voteCount} votes)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
              Description *
            </label>
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingItem ? 'Update Item' : 'Create Item'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 rounded-2xl surface-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {visibleStatuses.map((statusKey) => {
            const stageItems = grouped[statusKey];
            const meta = ROADMAP_STATUS_META[statusKey];
            if (statusFilter === 'all' && stageItems.length === 0) return null;
            return (
              <section key={statusKey} className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${meta.dotClass}`} />
                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#0f2350] dark:text-white">
                      {meta.label}
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      — {meta.subtitle}
                    </span>
                  </div>
                </div>

                {stageItems.length === 0 ? (
                  <div className="rounded-2xl surface-card p-6 text-xs text-slate-500 dark:text-slate-400">
                    No roadmap items currently in {meta.label}.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {stageItems.map((item) => (
                      <article
                        key={item.id}
                        className="rounded-2xl surface-card p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded-md bg-slate-100 dark:bg-white/8 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                {item.category}
                              </span>
                              {item.targetTimeline && (
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  {item.targetTimeline}
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                            {item.title}
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#0f2350]/6 dark:border-white/6">
                          {item.linkedFeatureRequestId ? (
                            <button
                              type="button"
                              disabled={Boolean(votingIds[item.linkedFeatureRequestId])}
                              onClick={() => void handleVoteLinkedFeature(item)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                item.hasVoted
                                  ? 'border-[#2563eb] bg-blue-50 text-[#1d4ed8] dark:bg-[#2563eb]/20 dark:text-[#93c5fd]'
                                  : 'border-[#0f2350]/12 dark:border-white/12 text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb]'
                              }`}
                            >
                              <ArrowBigUp className={`h-4 w-4 ${item.hasVoted ? 'fill-current' : ''}`} />
                              {item.hasVoted ? 'Upvoted' : 'Upvote'} ({item.voteCount ?? 0})
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              Updated {formatShortDate(item.updatedAt)}
                            </span>
                          )}

                          {isAdmin && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                aria-label="Delete roadmap item"
                                className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Roadmap Item?"
        description={deleteTarget ? `Remove "${deleteTarget.title}" from the MeetUp Roadmap?` : ''}
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteRoadmap()}
      />
    </div>
  );

  if (embeddedInWorkspace) return content;

  return (
    <PublicPageLayout
      activeScreen="roadmap"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {content}
    </PublicPageLayout>
  );
}

/* ========================================================================== */
/*  3. RELEASE NOTES & ANNOUNCEMENTS                                          */
/* ========================================================================== */
function linesToArray(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

export function ReleaseNotesScreen({
  embeddedInWorkspace = false,
  compactUserView = false,
  onNavigate,
}: CommunityScreenProps) {
  const { firebaseUser, isAdmin, pushToast, refreshSiteConfig } = useApp();
  const isAuthenticated = Boolean(firebaseUser);

  const [releases, setReleases] = useState<ReleaseNoteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ReleaseNoteRecord | null>(null);
  const [version, setVersion] = useState('');
  const [title, setTitle] = useState('');
  const [releaseDate, setReleaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState('');
  const [newFeaturesText, setNewFeaturesText] = useState('');
  const [improvementsText, setImprovementsText] = useState('');
  const [bugFixesText, setBugFixesText] = useState('');
  const [announcementsText, setAnnouncementsText] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [showWhatsNewOnPublish, setShowWhatsNewOnPublish] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ReleaseNoteRecord | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const loadReleases = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = isAdmin ? await api.listAdminReleaseNotes() : await api.listReleaseNotes();
      setReleases(res.releases);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load release notes.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const openCreate = () => {
    setEditing(null);
    setVersion('');
    setTitle('');
    setReleaseDate(new Date().toISOString().slice(0, 10));
    setSummary('');
    setNewFeaturesText('');
    setImprovementsText('');
    setBugFixesText('');
    setAnnouncementsText('');
    setIsPublished(true);
    setShowWhatsNewOnPublish(true);
    setEditorOpen(true);
  };

  const openEdit = (rel: ReleaseNoteRecord) => {
    setEditing(rel);
    setVersion(rel.version);
    setTitle(rel.title);
    setReleaseDate(rel.releaseDate);
    setSummary(rel.summary);
    setNewFeaturesText(rel.newFeatures.join('\n'));
    setImprovementsText(rel.improvements.join('\n'));
    setBugFixesText(rel.bugFixes.join('\n'));
    setAnnouncementsText(rel.announcements.join('\n'));
    setIsPublished(rel.isPublished);
    setShowWhatsNewOnPublish(false);
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        version: version.trim(),
        title: title.trim(),
        releaseDate: releaseDate.trim(),
        summary: summary.trim(),
        newFeatures: linesToArray(newFeaturesText),
        improvements: linesToArray(improvementsText),
        bugFixes: linesToArray(bugFixesText),
        announcements: linesToArray(announcementsText),
        isPublished,
      };
      if (editing) {
        await api.updateReleaseNote(editing.id, payload);
        pushToast('Release note updated', 'success');
      } else {
        await api.createReleaseNote({
          ...payload,
          showWhatsNew: isPublished && showWhatsNewOnPublish,
        });
        await refreshSiteConfig();
        pushToast('Release note published', 'success');
      }
      setEditorOpen(false);
      await loadReleases();
    } catch (err: unknown) {
      pushToast('Save failed', 'error', err instanceof Error ? err.message : 'Could not save release note.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteReleaseNote(target.id);
      setReleases((prev) => prev.filter((r) => r.id !== target.id));
      pushToast('Release note deleted', 'info');
    } catch (err: unknown) {
      pushToast('Delete failed', 'error', err instanceof Error ? err.message : 'Could not delete release note.');
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const useMinimalCards = compactUserView || !isAdmin;

  const content = (
    <div className={embeddedInWorkspace ? 'space-y-5' : 'mx-auto max-w-4xl px-4 sm:px-6 pt-10 pb-16 space-y-6'}>
      {compactUserView ? (
        isAdmin && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Post Update
            </button>
          </div>
        )
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white">
              Release Notes
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Recent updates and improvements to MeetUp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Publish Release Note
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('feedback')}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
            >
              Share Feedback
            </button>
          </div>
        </div>
      )}

      {/* Admin Publish/Edit Form */}
      {isAdmin && editorOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl surface-card p-5 sm:p-6 space-y-4 border border-[#2563eb]/35"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
              {editing ? `Edit Release ${editing.version}` : 'Publish New Release Note'}
            </h2>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Version *
              </label>
              <input
                type="text"
                required
                placeholder="v2.5.0"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Release Date *
              </label>
              <input
                type="date"
                required
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                Published
              </label>
              {!editing && isPublished && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showWhatsNewOnPublish}
                    onChange={(e) => setShowWhatsNewOnPublish(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Show What&apos;s New to users
                </label>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
              Release Headline *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Faster Meetings & Improved AI Assistant"
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
              Short Summary
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="One-sentence summary of this update..."
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                New Features (one per line)
              </label>
              <textarea
                rows={3}
                value={newFeaturesText}
                onChange={(e) => setNewFeaturesText(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Improvements (one per line)
              </label>
              <textarea
                rows={3}
                value={improvementsText}
                onChange={(e) => setImprovementsText(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Bug Fixes (one per line)
              </label>
              <textarea
                rows={3}
                value={bugFixesText}
                onChange={(e) => setBugFixesText(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                Announcements (one per line)
              </label>
              <textarea
                rows={3}
                value={announcementsText}
                onChange={(e) => setAnnouncementsText(e.target.value)}
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? 'Save Release' : 'Publish Release'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="h-32 rounded-2xl surface-card animate-pulse" />
          ))}
        </div>
      ) : releases.length === 0 ? (
        <div className="rounded-2xl surface-card p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No updates published yet.
        </div>
      ) : useMinimalCards ? (
        <div className="space-y-4">
          {releases.map((rel, idx) => {
            const primaryHighlights = [
              ...rel.announcements,
              ...rel.newFeatures,
              ...rel.improvements,
            ];
            const visibleHighlights = primaryHighlights.slice(0, 3);
            const extraHighlights = primaryHighlights.slice(3);
            const hasMore = extraHighlights.length > 0 || rel.bugFixes.length > 0;
            const isExpanded = Boolean(expandedIds[rel.id]);

            return (
              <article key={rel.id} className="rounded-2xl surface-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-mono text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                        {rel.version}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <Calendar className="h-3 w-3" />
                        {formatShortDate(rel.releaseDate)}
                      </span>
                      {idx === 0 && rel.isPublished && (
                        <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Latest
                        </span>
                      )}
                      {!rel.isPublished && (
                        <span className="rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          Draft
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#0f2350] dark:text-white">
                      {rel.title}
                    </h2>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(rel)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(rel)}
                        aria-label="Delete release note"
                        className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {rel.summary && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {rel.summary}
                  </p>
                )}

                {visibleHighlights.length > 0 && (
                  <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200 pt-0.5">
                    {visibleHighlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <CheckCircle2 className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {hasMore && (
                  <div className="pt-1">
                    {isExpanded && (
                      <div className="space-y-2.5 pb-3 border-t border-[#0f2350]/8 dark:border-white/8 pt-3 mt-1">
                        {extraHighlights.length > 0 && (
                          <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
                            {extraHighlights.map((item) => (
                              <li key={item} className="flex items-start gap-2">
                                <CheckCircle2 className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd] shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {rel.bugFixes.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                              Fixes
                            </p>
                            <ul className="space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                              {rel.bugFixes.map((item) => (
                                <li key={item} className="flex items-start gap-2">
                                  <span className="mt-2 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpanded(rel.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          Show less <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Show more details <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {releases.map((rel, idx) => (
            <article key={rel.id} className="rounded-2xl surface-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="rounded-md bg-blue-50 dark:bg-[#2563eb]/20 px-2 py-0.5 font-mono text-xs font-bold text-[#1d4ed8] dark:text-[#93c5fd]">
                      {rel.version}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatShortDate(rel.releaseDate)}
                    </span>
                    {idx === 0 && rel.isPublished && (
                      <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Latest
                      </span>
                    )}
                    {!rel.isPublished && (
                      <span className="rounded-md bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        Draft
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white">
                    {rel.title}
                  </h2>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(rel)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(rel)}
                      aria-label="Delete release note"
                      className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {rel.summary && (
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {rel.summary}
                </p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
                {rel.newFeatures.length > 0 && (
                  <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-[#0f2350]/8 dark:border-white/8 p-3.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#1d4ed8] dark:text-[#93c5fd] mb-2">
                      <Sparkles className="h-3.5 w-3.5" />
                      New Features
                    </h3>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {rel.newFeatures.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#2563eb] dark:text-[#93c5fd] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {rel.improvements.length > 0 && (
                  <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-[#0f2350]/8 dark:border-white/8 p-3.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-2">
                      <Wrench className="h-3.5 w-3.5" />
                      Improvements
                    </h3>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {rel.improvements.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {rel.bugFixes.length > 0 && (
                  <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-[#0f2350]/8 dark:border-white/8 p-3.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      <Bug className="h-3.5 w-3.5" />
                      Bug Fixes
                    </h3>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {rel.bugFixes.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {rel.announcements.length > 0 && (
                  <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-[#0f2350]/8 dark:border-white/8 p-3.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 mb-2">
                      <Megaphone className="h-3.5 w-3.5" />
                      Announcements
                    </h3>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {rel.announcements.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Release Note?"
        description={
          deleteTarget
            ? `Permanently delete release note ${deleteTarget.version} ("${deleteTarget.title}")?`
            : ''
        }
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );

  if (embeddedInWorkspace) return content;

  return (
    <PublicPageLayout
      activeScreen="release-notes"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {content}
    </PublicPageLayout>
  );
}
