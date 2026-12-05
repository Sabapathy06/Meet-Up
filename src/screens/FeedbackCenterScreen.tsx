import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  Gauge,
  ImagePlus,
  Lightbulb,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Palette,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FounderBadge } from '../components/FounderBadge';
import { PublicPageLayout } from '../components/PublicPageLayout';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type {
  AdminFeedbackMetrics,
  AppScreen,
  FeedbackCategory,
  FeedbackStatus,
  FeedbackSubmissionRecord,
} from '../types/connectmeet';

interface FeedbackCenterScreenProps {
  embeddedInWorkspace?: boolean;
  initialTab?: 'submit' | 'mine' | 'admin';
  onNavigate: (screen: AppScreen) => void;
}

const CATEGORY_OPTIONS: Array<{
  value: FeedbackCategory;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: 'general',
    label: 'General Feedback',
    hint: 'Overall impressions & ideas',
    icon: MessageSquare,
  },
  {
    value: 'bug_report',
    label: 'Bug Report',
    hint: 'Something is broken or unexpected',
    icon: Bug,
  },
  {
    value: 'feature_request',
    label: 'Feature Request',
    hint: 'Suggest a new capability',
    icon: Lightbulb,
  },
  {
    value: 'ui_ux',
    label: 'UI/UX Suggestion',
    hint: 'Layout, clarity, or usability',
    icon: Palette,
  },
  {
    value: 'performance',
    label: 'Performance Issue',
    hint: 'Speed, audio/video lag, or load time',
    icon: Gauge,
  },
  {
    value: 'other',
    label: 'Other',
    hint: 'Anything else on your mind',
    icon: Sparkles,
  },
];

const STATUS_META: Record<FeedbackStatus, { label: string; badgeClass: string }> = {
  submitted: {
    label: 'Submitted',
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/10 dark:text-slate-200 dark:border-white/15',
  },
  under_review: {
    label: 'Under Review',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25',
  },
  planned: {
    label: 'Planned',
    badgeClass:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/25',
  },
  in_progress: {
    label: 'In Progress',
    badgeClass:
      'bg-blue-50 text-blue-800 border-blue-200 dark:bg-[#2563eb]/20 dark:text-[#93c5fd] dark:border-[#60a5fa]/30',
  },
  resolved: {
    label: 'Resolved',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/25',
  },
  closed: {
    label: 'Closed',
    badgeClass:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/8 dark:text-slate-400 dark:border-white/10',
  },
};

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024;

function getCategoryLabel(category: FeedbackCategory): string {
  return CATEGORY_OPTIONS.find((c) => c.value === category)?.label || 'General Feedback';
}

function detectDeviceSummary(): string {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return '';
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/')) browser = 'Safari';

  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os} · Viewport ${window.innerWidth}×${window.innerHeight}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function AuthenticatedScreenshotPreview({ url }: { url: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const loadImage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const blob = await api.fetchAuthenticatedMediaBlob(url);
      const nextUrl = URL.createObjectURL(blob);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load attachment.');
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    void loadImage();
    return () => {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [loadImage]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[#0f2350]/10 dark:border-white/10 p-3 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" />
        Loading attached screenshot...
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
        {error || 'Attachment unavailable.'}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-slate-100 dark:bg-[#091020]">
        <img
          src={blobUrl}
          alt="Attached feedback screenshot"
          className={`w-full object-contain transition-all ${expanded ? 'max-h-[540px]' : 'max-h-52'}`}
        />
      </div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
      >
        <Eye className="h-3.5 w-3.5" />
        {expanded ? 'Collapse preview' : 'Expand screenshot'}
      </button>
    </div>
  );
}

export function FeedbackCenterScreen({
  embeddedInWorkspace = false,
  initialTab = 'submit',
  onNavigate,
}: FeedbackCenterScreenProps) {
  const { firebaseUser, isAdmin, isFounder, whatsNewEnabled, pushToast } = useApp();
  const isAuthenticated = Boolean(firebaseUser);

  const [activeTab, setActiveTab] = useState<'submit' | 'mine' | 'admin'>(() =>
    initialTab === 'admin' && isAdmin ? 'admin' : initialTab === 'mine' && isAuthenticated ? 'mine' : 'submit'
  );

  useEffect(() => {
    if (initialTab === 'admin' && isAdmin) {
      setActiveTab('admin');
    } else if (!isAdmin && activeTab === 'admin') {
      setActiveTab('submit');
    }
  }, [initialTab, isAdmin, activeTab]);

  // Form state
  const [category, setCategory] = useState<FeedbackCategory>('general');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [deviceInfo, setDeviceInfo] = useState('');
  const [includeDeviceInfo, setIncludeDeviceInfo] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [uploadingShot, setUploadingShot] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<{
    feedback: FeedbackSubmissionRecord;
    emailSent: boolean;
  } | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [showAdditionalDetails, setShowAdditionalDetails] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // User history state
  const [mySubmissions, setMySubmissions] = useState<FeedbackSubmissionRecord[]>([]);
  const [myLoading, setMyLoading] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);

  // Admin dashboard state
  const [adminMetrics, setAdminMetrics] = useState<AdminFeedbackMetrics | null>(null);
  const [adminItems, setAdminItems] = useState<FeedbackSubmissionRecord[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSearch, setAdminSearch] = useState('');
  const [adminCategory, setAdminCategory] = useState<string>('all');
  const [adminStatus, setAdminStatus] = useState<string>('all');
  const [adminSort, setAdminSort] = useState<string>('newest');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<FeedbackStatus>('submitted');
  const [editImportant, setEditImportant] = useState(false);
  const [editInternalNotes, setEditInternalNotes] = useState('');
  const [editAdminResponse, setEditAdminResponse] = useState('');
  const [notifySubmitter, setNotifySubmitter] = useState(true);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FeedbackSubmissionRecord | null>(null);

  useEffect(() => {
    if (category === 'bug_report' || category === 'performance') {
      setShowAdditionalDetails(true);
      if (!deviceInfo) {
        setIncludeDeviceInfo(true);
        setDeviceInfo(detectDeviceSummary());
      }
    }
  }, [category, deviceInfo]);

  useEffect(() => {
    return () => {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    };
  }, [screenshotPreview]);

  const loadMySubmissions = useCallback(async () => {
    if (!isAuthenticated) return;
    setMyLoading(true);
    setMyError(null);
    try {
      const res = await api.getMyFeedback();
      setMySubmissions(res.submissions);
    } catch (err: unknown) {
      setMyError(err instanceof Error ? err.message : 'Unable to load your submissions.');
    } finally {
      setMyLoading(false);
    }
  }, [isAuthenticated]);

  const loadAdminFeedback = useCallback(async () => {
    if (!isAdmin) return;
    setAdminLoading(true);
    setAdminError(null);
    try {
      const res = await api.getAdminFeedback({
        category: adminCategory,
        status: adminStatus,
        search: adminSearch,
        sort: adminSort,
      });
      setAdminMetrics(res.metrics);
      setAdminItems(res.submissions);
      setSelectedId((prev) => {
        if (prev && res.submissions.some((item) => item.id === prev)) return prev;
        return res.submissions[0]?.id ?? null;
      });
    } catch (err: unknown) {
      setAdminError(err instanceof Error ? err.message : 'Unable to load feedback management data.');
    } finally {
      setAdminLoading(false);
    }
  }, [isAdmin, adminCategory, adminStatus, adminSearch, adminSort]);

  useEffect(() => {
    if (activeTab === 'mine' && isAuthenticated) {
      void loadMySubmissions();
    }
  }, [activeTab, isAuthenticated, loadMySubmissions]);

  useEffect(() => {
    if (activeTab === 'admin' && isAdmin) {
      void loadAdminFeedback();
    }
  }, [activeTab, isAdmin, loadAdminFeedback]);

  const selectedAdminItem = useMemo(
    () => adminItems.find((item) => item.id === selectedId) || null,
    [adminItems, selectedId]
  );

  useEffect(() => {
    if (!selectedAdminItem) return;
    setEditStatus(selectedAdminItem.status);
    setEditImportant(Boolean(selectedAdminItem.isImportant));
    setEditInternalNotes(selectedAdminItem.internalNotes || '');
    setEditAdminResponse(selectedAdminItem.adminResponse || '');
    setNotifySubmitter(Boolean(!selectedAdminItem.isAnonymous && selectedAdminItem.userEmail));
  }, [selectedAdminItem]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setFormError('Only PNG, JPG, and WebP images are supported for screenshots.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setFormError('Screenshot must be 3 MB or smaller.');
      e.target.value = '';
      return;
    }

    setUploadingShot(true);
    try {
      const res = await api.uploadFeedbackScreenshot(file);
      const localUrl = URL.createObjectURL(file);
      setScreenshotPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return localUrl;
      });
      setScreenshotUrl(res.screenshotUrl);
      setScreenshotName(`${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to upload screenshot.');
    } finally {
      setUploadingShot(false);
      e.target.value = '';
    }
  };

  const clearScreenshot = () => {
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshotPreview(null);
    setScreenshotUrl(null);
    setScreenshotName(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || uploadingShot) return;
    setFormError(null);

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 3) {
      setFormError('Please enter a feedback title of at least 3 characters.');
      return;
    }
    if (cleanDesc.length < 10) {
      setFormError('Please share a detailed description of at least 10 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitProductFeedback({
        category,
        title: cleanTitle,
        description: cleanDesc,
        rating,
        screenshotUrl,
        deviceInfo: includeDeviceInfo ? deviceInfo.trim() || detectDeviceSummary() : null,
        isAnonymous: !isAuthenticated ? true : isAnonymous,
      });

      setSubmittedRecord({
        feedback: res.feedback,
        emailSent: res.emailConfirmationSent,
      });
      pushToast('Feedback submitted', 'success', `Reference ID: ${res.feedback.referenceId}`);
      setTitle('');
      setDescription('');
      setRating(null);
      clearScreenshot();
      if (isAuthenticated && !isAnonymous) {
        void loadMySubmissions();
      }
      if (isAdmin) {
        void loadAdminFeedback();
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit feedback right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyRef = async (refId: string) => {
    try {
      await navigator.clipboard.writeText(refId);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAdminSave = async () => {
    if (!selectedAdminItem || savingAdmin) return;
    setSavingAdmin(true);
    try {
      const res = await api.updateAdminFeedback(selectedAdminItem.id, {
        status: editStatus,
        isImportant: editImportant,
        internalNotes: editInternalNotes,
        adminResponse: editAdminResponse.trim() || null,
        notifyUser: notifySubmitter && !selectedAdminItem.isAnonymous && Boolean(selectedAdminItem.userEmail),
      });
      setAdminItems((prev) =>
        prev.map((item) => (item.id === res.submission.id ? res.submission : item))
      );
      pushToast(
        'Feedback updated',
        'success',
        res.emailNotificationSent
          ? 'Saved changes and emailed an update to the submitter.'
          : 'Saved feedback status and response.'
      );
      void loadAdminFeedback();
    } catch (err: unknown) {
      pushToast('Update failed', 'error', err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleAdminDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteAdminFeedback(target.id);
      setAdminItems((prev) => prev.filter((item) => item.id !== target.id));
      if (selectedId === target.id) setSelectedId(null);
      pushToast('Feedback removed', 'info', `Deleted submission ${target.referenceId}.`);
      void loadAdminFeedback();
    } catch (err: unknown) {
      pushToast('Delete failed', 'error', err instanceof Error ? err.message : 'Unable to delete feedback.');
    }
  };

  const content = (
    <div className={embeddedInWorkspace ? 'space-y-6' : 'mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-16'}>
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white">
            Feedback &amp; Support
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
            Share feedback, report a bug, or suggest an improvement. Every submission receives a tracking ID.
          </p>
        </div>

        {(whatsNewEnabled || isAdmin || isFounder) && (
          <button
            type="button"
            onClick={() => onNavigate('whats-new')}
            className="min-h-[38px] inline-flex items-center justify-center rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            What&apos;s New
          </button>
        )}
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Feedback Center views"
        className="flex flex-wrap items-center gap-2 border-b border-[#0f2350]/10 dark:border-white/10 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'submit'}
          onClick={() => setActiveTab('submit')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'submit'
              ? 'bg-[#2563eb] text-white shadow-sm shadow-blue-600/20'
              : 'text-slate-600 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/6'
          }`}
        >
          <Send className="h-4 w-4" />
          Submit Feedback
        </button>

        {isAuthenticated && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mine'}
            onClick={() => setActiveTab('mine')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'mine'
                ? 'bg-[#2563eb] text-white shadow-sm shadow-blue-600/20'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/6'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            My Submissions
            {mySubmissions.length > 0 && (
              <span className="rounded-full bg-white/20 dark:bg-white/15 px-1.5 py-0.5 text-[11px] tabular-nums">
                {mySubmissions.length}
              </span>
            )}
          </button>
        )}

        {isAdmin && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'admin'}
            onClick={() => setActiveTab('admin')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'admin'
                ? 'bg-[#2563eb] text-white shadow-sm shadow-blue-600/20'
                : 'border border-amber-300/60 dark:border-amber-400/30 bg-amber-50/70 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Admin Feedback Dashboard
          </button>
        )}
      </div>

      {/* TAB 1: SUBMIT FEEDBACK */}
      {activeTab === 'submit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 rounded-2xl surface-card p-5 sm:p-7">
            {submittedRecord ? (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/75 dark:bg-emerald-950/35 p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-lg font-bold text-emerald-950 dark:text-emerald-100">
                      Thank you — your feedback has been received
                    </h2>
                    <p className="text-sm text-emerald-900/85 dark:text-emerald-200/85 mt-1 leading-relaxed">
                      We logged your{' '}
                      <span className="font-semibold">
                        {getCategoryLabel(submittedRecord.feedback.category)}
                      </span>{' '}
                      submission in MeetUp. Keep your reference ID below for tracking.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 dark:border-emerald-500/25 bg-white/80 dark:bg-[#0d1527]/90 px-4 py-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Feedback Reference ID
                    </p>
                    <p className="font-mono text-base font-bold text-[#0f2350] dark:text-white mt-0.5">
                      {submittedRecord.feedback.referenceId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyRef(submittedRecord.feedback.referenceId)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {copiedRef ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedRef ? 'Copied' : 'Copy ID'}
                  </button>
                </div>

                {submittedRecord.emailSent && (
                  <p className="text-xs text-emerald-800 dark:text-emerald-300">
                    A confirmation email was sent from MeetUp to your account email address.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setSubmittedRecord(null)}
                    className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
                  >
                    Submit Another Feedback
                  </button>
                  {isAuthenticated && !submittedRecord.feedback.isAnonymous && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedRecord(null);
                        setActiveTab('mine');
                      }}
                      className="rounded-xl border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-xs font-semibold text-[#0f2350] dark:text-white hover:bg-slate-50 dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
                    >
                      View My Submissions
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                {/* Category Selector */}
                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-2">
                    Category <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CATEGORY_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const selected = category === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setCategory(opt.value)}
                          className={`min-h-[44px] flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                            selected
                              ? 'border-[#2563eb] bg-blue-50/80 dark:bg-[#2563eb]/20 text-[#1d4ed8] dark:text-white'
                              : 'border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#0d1527] text-slate-700 dark:text-slate-200 hover:border-[#2563eb]/40'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              selected ? 'text-[#2563eb] dark:text-[#93c5fd]' : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold leading-tight truncate">
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="feedback-title"
                      className="text-xs font-semibold text-[#0f2350] dark:text-slate-200"
                    >
                      Title <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">{title.length}/140</span>
                  </div>
                  <input
                    id="feedback-title"
                    type="text"
                    required
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Short summary of your feedback or issue"
                    className="min-h-[44px] w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                  />
                </div>

                {/* Description */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="feedback-description"
                      className="text-xs font-semibold text-[#0f2350] dark:text-slate-200"
                    >
                      Description <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {description.length}/4000
                    </span>
                  </div>
                  <textarea
                    id="feedback-description"
                    required
                    rows={4}
                    maxLength={4000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={
                      category === 'bug_report'
                        ? 'What happened, what did you expect, and how can we reproduce it?'
                        : 'Share details or ideas that would make MeetUp better...'
                    }
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                  />
                </div>

                {/* Expandable Additional Details (Optional) */}
                <div className="border-t border-[#0f2350]/8 dark:border-white/8 pt-4">
                  <button
                    type="button"
                    aria-expanded={showAdditionalDetails}
                    onClick={() => setShowAdditionalDetails((v) => !v)}
                    className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-white/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                  >
                    <span>
                      Additional details (optional)
                      {(rating || screenshotPreview || includeDeviceInfo || isAnonymous) && (
                        <span className="ml-2 font-normal text-[#2563eb] dark:text-[#93c5fd]">
                          · Added
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform ${
                        showAdditionalDetails ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showAdditionalDetails && (
                    <div className="mt-4 space-y-4">
                      {/* Optional Rating + Screenshot */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              Rating
                            </span>
                            {rating && (
                              <button
                                type="button"
                                onClick={() => setRating(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1" role="radiogroup" aria-label="Optional rating">
                            {[1, 2, 3, 4, 5].map((star) => {
                              const active = (hoverRating ?? rating ?? 0) >= star;
                              return (
                                <button
                                  key={star}
                                  type="button"
                                  onMouseEnter={() => setHoverRating(star)}
                                  onMouseLeave={() => setHoverRating(null)}
                                  onClick={() => setRating(star)}
                                  aria-label={`Rate ${star} out of 5 stars`}
                                  className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-white/6 transition-colors cursor-pointer"
                                >
                                  <Star
                                    className={`h-5 w-5 ${
                                      active
                                        ? 'fill-amber-400 text-amber-400'
                                        : 'text-slate-300 dark:text-slate-600'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                            {rating && (
                              <span className="ml-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300 tabular-nums">
                                {rating}/5
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Screenshot Upload */}
                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                            Screenshot (PNG, JPG, WebP · max 3 MB)
                          </span>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleFileChange}
                            className="hidden"
                          />
                          {screenshotPreview ? (
                            <div className="flex items-center gap-3 rounded-xl border border-[#0f2350]/10 dark:border-white/10 p-2">
                              <img
                                src={screenshotPreview}
                                alt="Uploaded screenshot preview"
                                className="h-10 w-10 rounded-lg object-cover shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-[#0f2350] dark:text-white truncate">
                                  {screenshotName || 'Screenshot attached'}
                                </p>
                                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                  Attached
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={clearScreenshot}
                                aria-label="Remove screenshot"
                                className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={uploadingShot}
                              onClick={() => fileInputRef.current?.click()}
                              className="min-h-[40px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#0f2350]/20 dark:border-white/20 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb] transition-colors disabled:opacity-60 cursor-pointer"
                            >
                              {uploadingShot ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" />
                                  Uploading...
                                </>
                              ) : (
                                <>
                                  <ImagePlus className="h-4 w-4 text-[#2563eb] dark:text-[#93c5fd]" />
                                  Attach image
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Device Info & Anonymous Options */}
                      <div className="space-y-3 pt-1">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeDeviceInfo}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setIncludeDeviceInfo(checked);
                              if (checked && !deviceInfo) {
                                setDeviceInfo(detectDeviceSummary());
                              }
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                          />
                          <span className="text-xs text-slate-700 dark:text-slate-300">
                            Include browser &amp; device info (helps diagnose bugs)
                          </span>
                        </label>

                        {includeDeviceInfo && (
                          <input
                            type="text"
                            maxLength={320}
                            value={deviceInfo}
                            onChange={(e) => setDeviceInfo(e.target.value)}
                            placeholder="Browser, OS, and viewport size"
                            className="min-h-[38px] w-full rounded-lg border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-slate-200 font-mono focus:border-[#2563eb] focus:outline-none"
                          />
                        )}

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!isAuthenticated ? true : isAnonymous}
                            disabled={!isAuthenticated}
                            onChange={(e) => setIsAnonymous(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb] disabled:opacity-60"
                          />
                          <span className="text-xs text-slate-700 dark:text-slate-300">
                            Submit anonymously{' '}
                            {!isAuthenticated && '(required while signed out)'}
                          </span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Fields marked with <span className="text-rose-500">*</span> are required.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || uploadingShot}
                    className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting Feedback...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        Submit Feedback
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Right Helpful Sidebar */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl surface-card p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                How MeetUp handles your feedback
              </h2>
              <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Every report receives a unique Reference ID for transparent tracking.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Signed-in users can view live status updates and team replies under{' '}
                    <strong>My Submissions</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Anonymous submissions never store your name, email, or account identifier.
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl surface-card p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                Explore MeetUp Community
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Want to see if your idea is already being voted on or scheduled for an upcoming release?
              </p>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('feature-requests')}
                  className="w-full text-left rounded-xl border border-[#0f2350]/10 dark:border-white/10 px-3.5 py-2.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50/70 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer"
                >
                  Browse Feature Requests &amp; Vote →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('roadmap')}
                  className="w-full text-left rounded-xl border border-[#0f2350]/10 dark:border-white/10 px-3.5 py-2.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50/70 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer"
                >
                  View MeetUp Product Roadmap →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('release-notes')}
                  className="w-full text-left rounded-xl border border-[#0f2350]/10 dark:border-white/10 px-3.5 py-2.5 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50/70 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer"
                >
                  Read Latest Release Notes →
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: MY SUBMISSIONS */}
      {activeTab === 'mine' && isAuthenticated && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white">
              Your Submitted Feedback
            </h2>
            <button
              type="button"
              onClick={() => void loadMySubmissions()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${myLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {myError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 p-4 text-xs text-rose-700 dark:text-rose-300">
              {myError}
            </div>
          )}

          {myLoading && mySubmissions.length === 0 ? (
            <div className="space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-28 rounded-2xl surface-card animate-pulse" />
              ))}
            </div>
          ) : mySubmissions.length === 0 ? (
            <div className="rounded-2xl surface-card p-8 text-center">
              <MessageSquarePlus className="h-8 w-8 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                No tracked submissions yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Non-anonymous feedback you submit while signed in appears here with live status
                updates and team responses.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('submit')}
                className="mt-4 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] cursor-pointer"
              >
                Submit Feedback
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {mySubmissions.map((item) => {
                const statusInfo = STATUS_META[item.status] || STATUS_META.submitted;
                return (
                  <article key={item.id} className="rounded-2xl surface-card p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-mono text-[11px] font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                            {item.referenceId}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {getCategoryLabel(item.category)}
                          </span>
                          <span className="text-[11px] text-slate-400">·</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDate(item.createdAt)}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                          {item.title}
                        </h3>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${statusInfo.badgeClass}`}
                      >
                        {statusInfo.label}
                      </span>
                    </div>

                    <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {item.description}
                    </p>

                    {item.rating && (
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= item.rating!
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        ))}
                      </div>
                    )}

                    {item.screenshotUrl && (
                      <div className="max-w-sm">
                        <AuthenticatedScreenshotPreview url={item.screenshotUrl} />
                      </div>
                    )}

                    {item.adminResponse && (
                      <div className="rounded-xl border border-blue-200/80 dark:border-[#60a5fa]/30 bg-blue-50/70 dark:bg-[#2563eb]/15 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2563eb] dark:text-[#93c5fd] mb-1">
                          MeetUp Team Response
                        </p>
                        <p className="text-xs sm:text-sm text-[#0f2350] dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                          {item.adminResponse}
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ADMIN FEEDBACK MANAGEMENT DASHBOARD (STRICTLY ADMIN-ONLY) */}
      {activeTab === 'admin' && isAdmin && (
        <div className="space-y-6">
          {/* KPI Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl surface-card p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Feedback
              </p>
              <p className="font-display text-2xl font-bold text-[#0f2350] dark:text-white mt-1 tabular-nums">
                {adminMetrics?.total ?? 0}
              </p>
            </div>
            <div className="rounded-2xl surface-card p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                New / Unreviewed
              </p>
              <p className="font-display text-2xl font-bold text-[#2563eb] dark:text-[#93c5fd] mt-1 tabular-nums">
                {adminMetrics?.newSubmissions ?? 0}
              </p>
            </div>
            <div className="rounded-2xl surface-card p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Open Bug Reports
              </p>
              <p className="font-display text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                {adminMetrics?.openBugs ?? 0}
              </p>
            </div>
            <div className="rounded-2xl surface-card p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Feature Requests
              </p>
              <p className="font-display text-2xl font-bold text-violet-600 dark:text-violet-300 mt-1 tabular-nums">
                {adminMetrics?.featureRequests ?? 0}
              </p>
            </div>
            <div className="rounded-2xl surface-card p-4 col-span-2 sm:col-span-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg Rating
              </p>
              <p className="font-display text-2xl font-bold text-amber-600 dark:text-amber-300 mt-1 tabular-nums">
                {adminMetrics?.averageRating !== null && adminMetrics?.averageRating !== undefined
                  ? `${adminMetrics.averageRating} / 5`
                  : '—'}
              </p>
              <p className="text-[11px] text-slate-400">
                {adminMetrics?.ratedCount ?? 0} rated
              </p>
            </div>
          </div>

          {/* Category Breakdown */}
          {adminMetrics && (
            <div className="rounded-2xl surface-card p-4">
              <p className="text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-3">
                Category Breakdown
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {CATEGORY_OPTIONS.map((opt) => (
                  <div
                    key={opt.value}
                    className="rounded-xl border border-[#0f2350]/8 dark:border-white/8 bg-slate-50/70 dark:bg-[#0b1326]/70 px-3 py-2"
                  >
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {opt.label}
                    </p>
                    <p className="font-display text-base font-bold text-[#0f2350] dark:text-white tabular-nums mt-0.5">
                      {adminMetrics.categoryBreakdown[opt.value] ?? 0}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter Toolbar */}
          <div className="rounded-2xl surface-card p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <div className="relative flex-1 min-w-0">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={adminSearch}
                onChange={(e) => setAdminSearch(e.target.value)}
                placeholder="Search title, reference ID, description, or user..."
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] pl-9 pr-3 py-2 text-xs sm:text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by category"
                value={adminCategory}
                onChange={(e) => setAdminCategory(e.target.value)}
                className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              >
                <option value="all">All Categories</option>
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by status"
                value={adminStatus}
                onChange={(e) => setAdminStatus(e.target.value)}
                className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              >
                <option value="all">All Statuses</option>
                {(Object.keys(STATUS_META) as FeedbackStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_META[st].label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort feedback"
                value={adminSort}
                onChange={(e) => setAdminSort(e.target.value)}
                className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="important">Important First</option>
                <option value="rating_high">Highest Rated</option>
                <option value="rating_low">Lowest Rated</option>
                <option value="status">By Status</option>
              </select>

              <button
                type="button"
                onClick={() => void loadAdminFeedback()}
                aria-label="Refresh feedback list"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${adminLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {adminError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/35 p-4 text-xs text-rose-700 dark:text-rose-300">
              {adminError}
            </div>
          )}

          {/* Split List & Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto pr-0.5">
              {adminLoading && adminItems.length === 0 ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-24 rounded-2xl surface-card animate-pulse" />
                  ))}
                </div>
              ) : adminItems.length === 0 ? (
                <div className="rounded-2xl surface-card p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No feedback submissions match your current filters.
                </div>
              ) : (
                adminItems.map((item) => {
                  const active = item.id === selectedId;
                  const statusInfo = STATUS_META[item.status] || STATUS_META.submitted;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full text-left rounded-2xl border p-4 transition-all cursor-pointer ${
                        active
                          ? 'border-[#2563eb] bg-blue-50/75 dark:bg-[#2563eb]/18 ring-1 ring-[#2563eb]/25'
                          : 'border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] hover:border-[#2563eb]/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {item.isImportant && (
                            <Bookmark className="h-3.5 w-3.5 fill-amber-400 text-amber-500 shrink-0" />
                          )}
                          <span className="font-mono text-[11px] font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                            {item.referenceId}
                          </span>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${statusInfo.badgeClass}`}
                        >
                          {statusInfo.label}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#0f2350] dark:text-white line-clamp-1">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                        {item.description}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[#0f2350]/6 dark:border-white/6 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{getCategoryLabel(item.category)}</span>
                        <span>{item.isAnonymous ? 'Anonymous' : item.userName || 'User'}</span>
                        {item.rating && <span className="text-amber-500 font-semibold">★ {item.rating}</span>}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Detail Panel */}
            <div className="lg:col-span-7 rounded-2xl surface-card p-5 sm:p-6">
              {!selectedAdminItem ? (
                <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
                  Select a feedback submission on the left to inspect details, update status, or
                  reply.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#0f2350]/8 dark:border-white/8 pb-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                        <span className="font-mono font-bold text-[#2563eb] dark:text-[#93c5fd]">
                          {selectedAdminItem.referenceId}
                        </span>
                        <span>·</span>
                        <span>{getCategoryLabel(selectedAdminItem.category)}</span>
                        <span>·</span>
                        <span>{formatDate(selectedAdminItem.createdAt)}</span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#0f2350] dark:text-white">
                        {selectedAdminItem.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Submitted by:{' '}
                        <strong className="text-[#0f2350] dark:text-slate-200">
                          {selectedAdminItem.isAnonymous
                            ? 'Anonymous'
                            : `${selectedAdminItem.userName || 'MeetUp User'}${
                                selectedAdminItem.userEmail ? ` (${selectedAdminItem.userEmail})` : ''
                              }`}
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditImportant((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          editImportant
                            ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200'
                            : 'border-[#0f2350]/12 dark:border-white/12 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/6'
                        }`}
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${editImportant ? 'fill-current' : ''}`} />
                        {editImportant ? 'Important' : 'Mark Important'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(selectedAdminItem)}
                        aria-label="Delete feedback submission"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Feedback Body */}
                  <div className="space-y-3">
                    <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed rounded-xl bg-slate-50/80 dark:bg-[#0b1326]/80 p-4 border border-[#0f2350]/8 dark:border-white/8">
                      {selectedAdminItem.description}
                    </p>

                    <div className="flex flex-wrap gap-3 text-xs">
                      {selectedAdminItem.rating && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 px-3 py-1.5 text-amber-800 dark:text-amber-200 font-semibold">
                          <Star className="h-3.5 w-3.5 fill-current" />
                          Rating: {selectedAdminItem.rating} / 5
                        </div>
                      )}
                      {selectedAdminItem.deviceInfo && (
                        <div className="rounded-lg bg-slate-100 dark:bg-white/8 px-3 py-1.5 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                          {selectedAdminItem.deviceInfo}
                        </div>
                      )}
                    </div>

                    {selectedAdminItem.screenshotUrl && (
                      <div>
                        <p className="text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5">
                          Attached Screenshot
                        </p>
                        <AuthenticatedScreenshotPreview url={selectedAdminItem.screenshotUrl} />
                      </div>
                    )}
                  </div>

                  {/* Admin Triage Controls */}
                  <div className="space-y-4 border-t border-[#0f2350]/8 dark:border-white/8 pt-4">
                    <div>
                      <label
                        htmlFor="admin-feedback-status"
                        className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                      >
                        Workflow Status
                      </label>
                      <select
                        id="admin-feedback-status"
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as FeedbackStatus)}
                        className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white"
                      >
                        {(Object.keys(STATUS_META) as FeedbackStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="rounded-xl border border-amber-400/25 bg-amber-50/40 dark:bg-amber-500/8 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="admin-internal-notes"
                          className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200"
                        >
                          Internal Admin Note (Private — Administrators Only)
                        </label>
                        {isFounder && <FounderBadge variant="profile" size="xs" label="Private" />}
                      </div>
                      <textarea
                        id="admin-internal-notes"
                        rows={2}
                        maxLength={3000}
                        value={editInternalNotes}
                        onChange={(e) => setEditInternalNotes(e.target.value)}
                        placeholder="Add private triage notes, root cause observations, or release target (never visible to users)..."
                        className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2 text-xs sm:text-sm text-[#0f2350] dark:text-white"
                      />
                    </div>

                    <div className="rounded-xl border border-blue-400/25 bg-blue-50/40 dark:bg-[#2563eb]/10 p-3.5">
                      <label
                        htmlFor="admin-public-reply"
                        className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                      >
                        Public Response to Submitter (Visible only to submitter &amp; administrators)
                      </label>
                      <textarea
                        id="admin-public-reply"
                        rows={3}
                        maxLength={3000}
                        value={editAdminResponse}
                        onChange={(e) => setEditAdminResponse(e.target.value)}
                        placeholder="Write a helpful status update or resolution message for the user..."
                        className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2 text-xs sm:text-sm text-[#0f2350] dark:text-white"
                      />
                    </div>

                    {!selectedAdminItem.isAnonymous && selectedAdminItem.userEmail && (
                      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifySubmitter}
                          onChange={(e) => setNotifySubmitter(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                        />
                        Send status update email via MeetUp Resend service when saving
                      </label>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingAdmin}
                        onClick={() => void handleAdminSave()}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {savingAdmin ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="h-4 w-4" />
                        )}
                        {savingAdmin ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Feedback Submission?"
        description={
          deleteTarget
            ? `Permanently delete submission ${deleteTarget.referenceId} ("${deleteTarget.title}")? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleAdminDelete()}
      />
    </div>
  );

  if (embeddedInWorkspace) {
    return content;
  }

  return (
    <PublicPageLayout
      activeScreen="feedback"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {content}
    </PublicPageLayout>
  );
}
