import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bot,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Crown,
  Download,
  Edit3,
  Film,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MessageSquare,
  Mic,
  Moon,
  Palette,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sliders,
  Star,
  Sun,
  Trash2,
  Upload,
  User,
  Video,
  X,
} from 'lucide-react';
import { AdminEmailPanel } from '../components/AdminEmailPanel';
import { ConnectMeetLogo, formatDuration } from '../components/BrandLogo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { AdminActiveBadge, FounderBadge } from '../components/FounderBadge';
import {
  DEFAULT_AVATAR_PRESETS,
  ParticipantAvatar,
  getInitials,
} from '../components/ParticipantAvatar';
import { ProfileVerificationBadges } from '../components/VerifiedBadge';

const COUNTRY_DIAL_CODES: Array<{ code: string; label: string }> = [
  { code: '+91', label: 'IN (+91)' },
  { code: '+1', label: 'US/CA (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+61', label: 'AU (+61)' },
  { code: '+65', label: 'SG (+65)' },
  { code: '+971', label: 'AE (+971)' },
  { code: '+49', label: 'DE (+49)' },
  { code: '+33', label: 'FR (+33)' },
  { code: '+81', label: 'JP (+81)' },
  { code: '+82', label: 'KR (+82)' },
  { code: '+55', label: 'BR (+55)' },
  { code: '+27', label: 'ZA (+27)' },
  { code: '+234', label: 'NG (+234)' },
  { code: '+62', label: 'ID (+62)' },
  { code: '+63', label: 'PH (+63)' },
  { code: '+60', label: 'MY (+60)' },
  { code: '+31', label: 'NL (+31)' },
  { code: '+34', label: 'ES (+34)' },
  { code: '+39', label: 'IT (+39)' },
  { code: '+52', label: 'MX (+52)' },
  { code: '+92', label: 'PK (+92)' },
  { code: '+880', label: 'BD (+880)' },
  { code: '+94', label: 'LK (+94)' },
  { code: '+977', label: 'NP (+977)' },
];

function splitPhoneE164(phone?: string | null): { countryCode: string; localNumber: string } {
  const cleaned = (phone || '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return { countryCode: '+91', localNumber: '' };
  // Match longest dial code first (e.g. +971 before +9)
  const sorted = [...COUNTRY_DIAL_CODES].sort((a, b) => b.code.length - a.code.length);
  for (const item of sorted) {
    if (cleaned.startsWith(item.code)) {
      return {
        countryCode: item.code,
        localNumber: cleaned.slice(item.code.length),
      };
    }
  }
  return { countryCode: '+91', localNumber: cleaned.replace(/^\+/, '') };
}
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  LANGUAGE_OPTIONS,
  normalizeLanguageCode,
  type SupportedLanguage,
  type TranslationKey,
} from '../lib/i18n';
import { enumerateMediaDevices, type MediaDevicesSnapshot } from '../lib/mediaEngine';
import type {
  AiPreferences,
  AppScreen,
  EndedMeetingSummary,
  MeetingHistoryRecord,
  MeetingPreferences,
  MeetingRecord,
  RecordingRecord,
} from '../types/connectmeet';

function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^(https?:\/\/|\/)/i.test(url.trim());
}

/* ============================================================================
 * SCREEN 12: MEETING HISTORY
 * ========================================================================== */
export function HistoryScreen({
  onEnterLobby,
}: {
  onEnterLobby: (meeting: MeetingRecord) => void;
}) {
  const { pushToast } = useApp();
  const [history, setHistory] = useState<MeetingHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [queryText, setQueryText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'ended'>('all');
  const [selected, setSelected] = useState<MeetingHistoryRecord | null>(null);
  const [archivedMessages, setArchivedMessages] = useState<
    Array<{ id: number; senderName: string; message: string; createdAt: string }>
  >([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const activeSelectionIdRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .listHistory()
      .then((res) => setHistory(Array.isArray(res?.history) ? res.history : []))
      .catch((err) =>
        pushToast('Failed to load meeting history', 'error', err instanceof Error ? err.message : undefined)
      )
      .finally(() => setLoading(false));
  }, [pushToast]);

  const handleSelectRow = async (item: MeetingHistoryRecord) => {
    if (selected?.id === item.id) {
      activeSelectionIdRef.current = null;
      setSelected(null);
      setArchivedMessages([]);
      setLoadingMessages(false);
      return;
    }
    activeSelectionIdRef.current = item.id;
    setSelected(item);
    setArchivedMessages([]);
    setLoadingMessages(true);
    try {
      const msgRes = await api.listMeetingMessages(item.meetingId);
      if (activeSelectionIdRef.current === item.id) {
        setArchivedMessages(Array.isArray(msgRes?.messages) ? msgRes.messages : []);
      }
    } catch {
      if (activeSelectionIdRef.current === item.id) {
        setArchivedMessages([]);
      }
    } finally {
      if (activeSelectionIdRef.current === item.id) {
        setLoadingMessages(false);
      }
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      pushToast('Meeting code copied', 'success');
    } catch {
      pushToast('Could not copy meeting code', 'error');
    }
  };

  const statusCounts = {
    all: history.length,
    active: history.filter((h) => h.meetingStatus === 'active').length,
    ended: history.filter((h) => h.meetingStatus === 'ended').length,
  };

  const filtered = history.filter((h) => {
    if (statusFilter !== 'all' && h.meetingStatus !== statusFilter) return false;
    if (!queryText.trim()) return true;
    const q = queryText.toLowerCase();
    return (
      h.meetingTitle.toLowerCase().includes(q) ||
      h.meetingCode.toLowerCase().includes(q) ||
      h.hostName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="relative flex-1 w-full sm:max-w-md min-w-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search by title, code, or host..."
            className="w-full min-h-[42px] rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] pl-10 pr-4 py-2 text-sm text-[#0f2350] dark:text-white shadow-2xs dark:shadow-none focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
          />
        </div>

        <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 rounded-xl bg-[#e9eff8] dark:bg-[#131b2e] p-1 border border-[#0f2350]/8 dark:border-white/8">
          {(['all', 'active', 'ended'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`min-h-[34px] rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white dark:bg-[#2563eb] text-[#0f2350] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              {tab} <span className="tabular-nums opacity-75">({statusCounts[tab]})</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl surface-card overflow-hidden min-w-0">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Clock className="h-7 w-7 mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No matching meetings found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Join or host a call to view attendance and chat history here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/6">
            {filtered.map((item) => {
              const isSelected = selected?.id === item.id;
              return (
                <div key={item.id} className="min-w-0">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => void handleSelectRow(item)}
                    className={`w-full text-left px-4 sm:px-5 py-4 flex items-center justify-between gap-3 sm:gap-4 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#2563eb]/[0.08] dark:bg-[#2563eb]/14'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.meetingTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {new Date(item.joinedAt).toLocaleString()} · {formatDuration(item.duration)}{' '}
                        · {item.participantCount}{' '}
                        {item.participantCount === 1 ? 'participant' : 'participants'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="font-mono text-xs text-[#2563eb] dark:text-[#b4c5ff]">
                          {item.meetingCode}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize mt-0.5">
                          {item.meetingStatus}
                        </p>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
                          isSelected ? 'rotate-180 text-[#2563eb] dark:text-[#93c5fd]' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                  </button>

                  {/* Inline Meeting Details (expands directly below the selected meeting) */}
                  {isSelected && selected && (
                    <div className="border-t border-[#0f2350]/8 dark:border-white/8 bg-[#f8fafd] dark:bg-[#0e1629]/80 px-4 sm:px-6 py-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                            {selected.meetingTitle}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            Host: {selected.hostName} · Duration: {formatDuration(selected.duration)}{' '}
                            · {selected.participantCount}{' '}
                            {selected.participantCount === 1 ? 'participant' : 'participants'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(selected.meetingCode)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/15 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer whitespace-nowrap"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy Code
                          </button>
                          {selected.meetingStatus !== 'ended' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.lookupMeeting(selected.meetingCode);
                                  onEnterLobby(res.meeting);
                                } catch (err) {
                                  pushToast(
                                    'Could not rejoin meeting',
                                    'error',
                                    err instanceof Error ? err.message : undefined
                                  );
                                }
                              }}
                              className="rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 cursor-pointer whitespace-nowrap"
                            >
                              Rejoin
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-slate-200/80 dark:border-white/8 pt-4 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Joined</p>
                          <p className="font-medium text-slate-900 dark:text-white mt-0.5 tabular-nums">
                            {new Date(selected.joinedAt).toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Meeting Code</p>
                          <p className="font-mono font-medium text-[#2563eb] dark:text-[#b4c5ff] mt-0.5">
                            {selected.meetingCode}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Status</p>
                          <p className="font-medium text-slate-900 dark:text-white capitalize mt-0.5">
                            {selected.meetingStatus}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Duration</p>
                          <p className="font-medium text-slate-900 dark:text-white mt-0.5 tabular-nums">
                            {formatDuration(selected.duration)}
                          </p>
                        </div>
                      </div>

                      {/* Archived Chat Messages */}
                      <div className="border-t border-slate-200/80 dark:border-white/8 pt-4">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white mb-2 tabular-nums">
                          Archived Chat ({loadingMessages ? '...' : archivedMessages.length})
                        </p>
                        {loadingMessages ? (
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Loading chat archive...
                          </div>
                        ) : archivedMessages.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No chat messages were recorded in this session.
                          </p>
                        ) : (
                          <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                            {archivedMessages.map((m) => (
                              <div key={m.id} className="text-xs">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {m.senderName}:{' '}
                                </span>
                                <span className="text-slate-600 dark:text-slate-300">
                                  {m.message}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * SCREEN 13: RECORDINGS (LiveKit Egress Cloud Recording Management)
 * ========================================================================== */
export function RecordingsScreen() {
  const { pushToast } = useApp();
  const [recordings, setRecordings] = useState<RecordingRecord[]>([]);
  const [egressConfigured, setEgressConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState<RecordingRecord | null>(null);
  const [playingMediaUrl, setPlayingMediaUrl] = useState<string | null>(null);
  const [loadingMediaId, setLoadingMediaId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'processing' | 'recording' | 'failed'>('all');
  const [deleteTarget, setDeleteTarget] = useState<RecordingRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const blobUrlRef = useRef<string | null>(null);

  const revokeActiveBlobUrl = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  useEffect(() => {
    api
      .listRecordings()
      .then((res) => {
        setRecordings(res.recordings);
        setEgressConfigured(res.egressConfigured);
      })
      .catch((err) =>
        pushToast('Failed to load recordings', 'error', err instanceof Error ? err.message : undefined)
      )
      .finally(() => setLoading(false));

    return () => {
      revokeActiveBlobUrl();
    };
  }, [pushToast]);

  const handleClosePlayer = () => {
    revokeActiveBlobUrl();
    setPlaying(null);
    setPlayingMediaUrl(null);
  };

  const handlePlayRecording = async (rec: RecordingRecord) => {
    if (!rec.recordingUrl || !isSafeMediaUrl(rec.recordingUrl)) return;
    if (rec.recordingUrl.startsWith('/api/')) {
      setLoadingMediaId(rec.id);
      try {
        const blob = await api.fetchAuthenticatedMediaBlob(rec.recordingUrl);
        revokeActiveBlobUrl();
        const objectUrl = URL.createObjectURL(blob);
        blobUrlRef.current = objectUrl;
        setPlaying(rec);
        setPlayingMediaUrl(objectUrl);
      } catch (err) {
        pushToast(
          'Unable to play recording',
          'error',
          err instanceof Error ? err.message : undefined
        );
      } finally {
        setLoadingMediaId(null);
      }
    } else {
      revokeActiveBlobUrl();
      setPlaying(rec);
      setPlayingMediaUrl(rec.recordingUrl);
    }
  };

  const handleDownloadRecording = async (rec: RecordingRecord) => {
    if (!rec.recordingUrl || !isSafeMediaUrl(rec.recordingUrl)) return;
    const safeSlug = (rec.title || rec.meetingCode || 'recording')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);

    if (rec.recordingUrl.startsWith('/api/')) {
      setDownloadingId(rec.id);
      try {
        const blob = await api.fetchAuthenticatedMediaBlob(rec.recordingUrl);
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `${safeSlug || 'meetup-recording'}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
      } catch (err) {
        pushToast(
          'Download failed',
          'error',
          err instanceof Error ? err.message : undefined
        );
      } finally {
        setDownloadingId(null);
      }
    } else {
      const a = document.createElement('a');
      a.href = rec.recordingUrl;
      a.download = `${safeSlug || 'meetup-recording'}.mp4`;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteRecording(deleteTarget.id);
      setRecordings((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      if (playing?.id === deleteTarget.id) handleClosePlayer();
      setDeleteTarget(null);
      pushToast('Recording deleted', 'info');
    } catch (err) {
      pushToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setDeleting(false);
    }
  };

  const statusCounts = {
    all: recordings.length,
    ready: recordings.filter((r) => r.status === 'ready').length,
    processing: recordings.filter((r) => r.status === 'processing').length,
    recording: recordings.filter((r) => r.status === 'recording').length,
    failed: recordings.filter((r) => r.status === 'failed').length,
  };

  const filteredRecordings = recordings.filter((rec) => {
    if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      rec.title.toLowerCase().includes(q) ||
      rec.meetingTitle.toLowerCase().includes(q) ||
      rec.meetingCode.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#2563eb]/25 bg-[#2563eb]/8 p-5">
        <h3 className="font-display text-sm font-semibold text-[#0f2350] dark:text-[#b4c5ff] mb-1">
          Built-In Meeting Session Recording Ready
        </h3>
        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          Open <span className="font-semibold">More Controls (…) → Record Meeting Session</span>{' '}
          inside any active call to capture meeting video, screen shares, and audio. Completed
          sessions save directly here for streaming playback and download
          {egressConfigured ? ' alongside LiveKit Egress archives.' : '.'}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="relative flex-1 w-full sm:max-w-md min-w-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search recordings by title or meeting code..."
            className="w-full min-h-[42px] rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] pl-10 pr-4 py-2 text-sm text-[#0f2350] dark:text-white shadow-2xs dark:shadow-none focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
          />
        </div>

        <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-[#e9eff8] dark:bg-[#131b2e] p-1 border border-[#0f2350]/8 dark:border-white/8">
          {(['all', 'ready', 'processing', 'recording', 'failed'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold capitalize whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white dark:bg-[#2563eb] text-[#0f2350] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              {tab} <span className="tabular-nums opacity-75">({statusCounts[tab]})</span>
            </button>
          ))}
        </div>
      </div>

      {playing && playingMediaUrl && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#131b2e] p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                {playing.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {new Date(playing.createdAt).toLocaleString()} · {formatDuration(playing.duration)} ·{' '}
                <span className="font-mono">{playing.meetingCode}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleClosePlayer}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              Close player
            </button>
          </div>
          <video
            controls
            autoPlay
            playsInline
            src={playingMediaUrl}
            className="w-full max-h-[420px] rounded-xl bg-black"
          />
        </div>
      )}

      <div className="rounded-2xl surface-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : filteredRecordings.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Film className="h-8 w-8 mx-auto text-slate-400 mb-3" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
              {recordings.length === 0 ? 'No recordings yet' : 'No matching recordings'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {recordings.length === 0
                ? 'Start a recording during any meeting via More Controls (…) → Record Meeting Session. Saved sessions appear here automatically for playback and download.'
                : 'Try clearing your search query or switching the status filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/6">
            {filteredRecordings.map((rec) => {
              const safeUrl = isSafeMediaUrl(rec.recordingUrl);
              const isLoadingPlay = loadingMediaId === rec.id;
              const isDownloading = downloadingId === rec.id;
              return (
                <div
                  key={rec.id}
                  className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {rec.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums break-words">
                      {new Date(rec.createdAt).toLocaleString()} · {formatDuration(rec.duration)} ·{' '}
                      <span className="capitalize">{rec.status}</span> ·{' '}
                      <span className="font-mono">{rec.meetingCode}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {safeUrl && rec.recordingUrl && (
                      <>
                        <button
                          type="button"
                          disabled={isLoadingPlay}
                          onClick={() => handlePlayRecording(rec)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {isLoadingPlay ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Play className="h-3 w-3" />
                          )}
                          {isLoadingPlay ? 'Loading...' : 'Play'}
                        </button>
                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() => handleDownloadRecording(rec)}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          Download
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(rec)}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete recording?"
        description={
          deleteTarget
            ? `This permanently removes "${deleteTarget.title}" from your recordings archive.`
            : ''
        }
        confirmLabel="Delete Recording"
        variant="danger"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

/* ============================================================================
 * SCREEN 14: USER SETTINGS
 * ========================================================================== */
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;
const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,30}$/;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

type SettingsSectionId =
  | 'profile'
  | 'account'
  | 'devices'
  | 'appearance'
  | 'notifications'
  | 'meeting'
  | 'privacy'
  | 'ai'
  | 'email-delivery';

const SETTINGS_NAV_ITEMS: Array<{
  id: SettingsSectionId;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'profile', labelKey: 'settings.tab.profile', descKey: 'settings.tab.profileDesc', icon: User },
  { id: 'account', labelKey: 'settings.tab.account', descKey: 'settings.tab.accountDesc', icon: KeyRound },
  { id: 'devices', labelKey: 'settings.tab.devices', descKey: 'settings.tab.devicesDesc', icon: Video },
  { id: 'appearance', labelKey: 'settings.tab.appearance', descKey: 'settings.tab.appearanceDesc', icon: Palette },
  { id: 'notifications', labelKey: 'settings.tab.notifications', descKey: 'settings.tab.notificationsDesc', icon: Bell },
  { id: 'meeting', labelKey: 'settings.tab.meeting', descKey: 'settings.tab.meetingDesc', icon: Sliders },
  { id: 'privacy', labelKey: 'settings.tab.privacy', descKey: 'settings.tab.privacyDesc', icon: Lock },
  { id: 'ai', labelKey: 'settings.tab.ai', descKey: 'settings.tab.aiDesc', icon: Bot },
];

const DEFAULT_MEETING_PREFS: MeetingPreferences = {
  defaultLayout: 'grid',
  defaultPresenterMode: 'slides',
  autoCaptionsOnJoin: false,
  showConnectionIndicators: true,
};

const DEFAULT_AI_PREFS: AiPreferences = {
  defaultAssistantRole: 'meeting_coach',
  defaultAssistantSpeed: 'balanced',
  recapVoice: 'Kore',
  requireConsentPrompt: true,
};

export function SettingsScreen({
  initialSection,
  initialSectionSeq,
  onSignedOut,
  onQuickJoinCode,
  onNavigate,
}: {
  initialSection?: SettingsSectionId;
  initialSectionSeq?: number;
  onSignedOut?: () => void;
  onQuickJoinCode?: (code: string) => void;
  onNavigate?: (screen: AppScreen) => void;
}) {
  const {
    profile,
    settings,
    isAdmin,
    isFounder,
    firebaseUser,
    theme,
    setTheme,
    language: activeLanguage,
    setLanguage: setAppLanguage,
    t,
    notifications,
    refreshNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    deleteNotification,
    clearAllNotifications,
    refreshProfile,
    applyProfileUpdate,
    requestPasswordReset,
    resendVerificationEmail,
    logout,
    pushToast,
  } = useApp();
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSection || 'profile'
  );

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection, initialSectionSeq]);
  const [signingOut, setSigningOut] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [copiedPersonalLink, setCopiedPersonalLink] = useState(false);

  // --- Profile state ---
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [displayName, setDisplayName] = useState(profile?.displayName || profile?.fullName || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatarUrl || null);
  const [defaultAvatar, setDefaultAvatar] = useState<string | null>(profile?.defaultAvatar || null);

  // --- Profile photo upload & preview state ---
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [pendingPhotoPreviewUrl, setPendingPhotoPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // --- Email & Phone Verification state ---
  const initialSplitPhone = splitPhoneE164(profile?.phoneNumber);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpNotice, setEmailOtpNotice] = useState<string | null>(null);
  const [emailOtpError, setEmailOtpError] = useState<string | null>(null);
  const [emailOtpBusy, setEmailOtpBusy] = useState(false);
  const [emailCooldownSec, setEmailCooldownSec] = useState(0);

  const [phoneCountryCode, setPhoneCountryCode] = useState(initialSplitPhone.countryCode);
  const [phoneLocalNumber, setPhoneLocalNumber] = useState(initialSplitPhone.localNumber);
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneSavedNotice, setPhoneSavedNotice] = useState<string | null>(null);
  const [changingPhone, setChangingPhone] = useState(false);
  const [phoneOtpTarget, setPhoneOtpTarget] = useState<string | null>(null);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneOtpNotice, setPhoneOtpNotice] = useState<string | null>(null);
  const [phoneOtpError, setPhoneOtpError] = useState<string | null>(null);
  const [phoneOtpBusy, setPhoneOtpBusy] = useState(false);
  const [phoneCooldownSec, setPhoneCooldownSec] = useState(0);
  const [smsProviderConfigured, setSmsProviderConfigured] = useState(false);
  const [emailProviderConfigured, setEmailProviderConfigured] = useState(true);

  // --- Workspace settings state (preserved & extended) ---
  const [language, setLanguage] = useState<SupportedLanguage>(
    normalizeLanguageCode(settings?.language || activeLanguage)
  );
  const [cameraPref, setCameraPref] = useState(settings?.cameraPreference || 'default');
  const [micPref, setMicPref] = useState(settings?.microphonePreference || 'default');
  const [speakerPref, setSpeakerPref] = useState(settings?.speakerPreference || 'default');
  const [notifPrefs, setNotifPrefs] = useState(
    settings?.notificationPreferences || {
      emailInvites: true,
      meetingReminders: true,
      chatSounds: true,
      recordingReady: true,
    }
  );
  const [privacyPrefs, setPrivacyPrefs] = useState(
    settings?.privacyPreferences || {
      autoMuteOnJoin: false,
      autoCamOffOnJoin: false,
      waitingRoomByDefault: false,
    }
  );
  const [meetingPrefs, setMeetingPrefs] = useState<MeetingPreferences>(
    settings?.meetingPreferences || DEFAULT_MEETING_PREFS
  );
  const [aiPrefs, setAiPrefs] = useState<AiPreferences>(
    settings?.aiPreferences || DEFAULT_AI_PREFS
  );
  const [devices, setDevices] = useState<MediaDevicesSnapshot>({
    cameras: [],
    microphones: [],
    speakers: [],
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Sync profile fields from context when not actively editing
  useEffect(() => {
    if (profile && !isEditingProfile) {
      setFullName(profile.fullName);
      setDisplayName(profile.displayName || profile.fullName);
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setAvatarUrl(profile.avatarUrl || null);
      setDefaultAvatar(profile.defaultAvatar || null);
    }
    if (profile && !changingPhone && !phoneOtpTarget) {
      const split = splitPhoneE164(profile.phoneNumber);
      setPhoneCountryCode(split.countryCode);
      setPhoneLocalNumber(split.localNumber);
    }
  }, [profile, isEditingProfile, changingPhone, phoneOtpTarget]);

  // Load server-authoritative verification status (SMS/Email provider availability + active cooldowns)
  useEffect(() => {
    if (activeSection !== 'profile') return;
    let active = true;
    api
      .getVerificationStatus()
      .then((status) => {
        if (!active) return;
        setSmsProviderConfigured(Boolean(status.smsProviderConfigured));
        setEmailProviderConfigured(Boolean(status.emailProviderConfigured));
        setEmailCooldownSec(Math.max(0, status.emailCooldownSeconds || 0));
        setPhoneCooldownSec(Math.max(0, status.phoneCooldownSeconds || 0));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSection]);

  // Countdown tick for 60-second resend cooldowns
  useEffect(() => {
    if (emailCooldownSec <= 0 && phoneCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setEmailCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
      setPhoneCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailCooldownSec > 0, phoneCooldownSec > 0]);

  useEffect(() => {
    if (settings) {
      setLanguage(normalizeLanguageCode(settings.language));
      setCameraPref(settings.cameraPreference);
      setMicPref(settings.microphonePreference);
      setSpeakerPref(settings.speakerPreference);
      setNotifPrefs(settings.notificationPreferences);
      setPrivacyPrefs(settings.privacyPreferences);
      if (settings.meetingPreferences) {
        setMeetingPrefs({ ...DEFAULT_MEETING_PREFS, ...settings.meetingPreferences });
      }
      if (settings.aiPreferences) {
        setAiPrefs({ ...DEFAULT_AI_PREFS, ...settings.aiPreferences });
      }
    }
  }, [settings]);

  useEffect(() => {
    if (activeSection === 'notifications') {
      void refreshNotifications();
    }
  }, [activeSection, refreshNotifications]);

  useEffect(() => {
    enumerateMediaDevices().then(setDevices).catch(() => {});
  }, []);

  // Revoke object URL on change or unmount to avoid memory leaks
  useEffect(() => {
    return () => {
      if (pendingPhotoPreviewUrl) {
        URL.revokeObjectURL(pendingPhotoPreviewUrl);
      }
    };
  }, [pendingPhotoPreviewUrl]);

  const clearPendingPhoto = () => {
    if (pendingPhotoPreviewUrl) {
      URL.revokeObjectURL(pendingPhotoPreviewUrl);
    }
    setPendingPhotoFile(null);
    setPendingPhotoPreviewUrl(null);
    setUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setProfileStatus(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const mimeValid = ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase());
    const extValid = ALLOWED_IMAGE_EXT_RE.test(file.name);
    if (!mimeValid && !extValid) {
      setProfileStatus({
        type: 'error',
        message: 'Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP file.',
      });
      e.target.value = '';
      return;
    }

    if (file.size > MAX_PROFILE_PHOTO_BYTES) {
      setProfileStatus({
        type: 'error',
        message: `Image is too large (${formatFileSize(file.size)}). Maximum allowed size is 5 MB.`,
      });
      e.target.value = '';
      return;
    }

    if (pendingPhotoPreviewUrl) {
      URL.revokeObjectURL(pendingPhotoPreviewUrl);
    }
    const objectUrl = URL.createObjectURL(file);
    setPendingPhotoFile(file);
    setPendingPhotoPreviewUrl(objectUrl);
    setUploadProgress(null);
  };

  const handleUploadPendingPhoto = async (): Promise<boolean> => {
    if (!pendingPhotoFile) return true;
    setPhotoBusy(true);
    setUploadProgress(5);
    setProfileStatus(null);
    try {
      const res = await api.uploadProfilePhoto(pendingPhotoFile, (pct) => {
        setUploadProgress(pct);
      });
      applyProfileUpdate(res.profile);
      setAvatarUrl(res.profile.avatarUrl);
      clearPendingPhoto();
      setProfileStatus({
        type: 'success',
        message: 'Profile photo uploaded and synced to your meetings.',
      });
      pushToast('Profile photo updated', 'success');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload profile photo.';
      setProfileStatus({ type: 'error', message: msg });
      setUploadProgress(null);
      pushToast('Photo upload failed', 'error', msg);
      return false;
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    setProfileStatus(null);
    if (pendingPhotoFile && !avatarUrl) {
      clearPendingPhoto();
      return;
    }
    setPhotoBusy(true);
    try {
      clearPendingPhoto();
      if (avatarUrl) {
        const res = await api.deleteProfilePhoto();
        applyProfileUpdate(res.profile);
        setAvatarUrl(null);
      }
      setProfileStatus({
        type: 'success',
        message: 'Profile photo removed. Your default avatar or initials will appear in meetings.',
      });
      pushToast('Profile photo removed', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not remove profile photo.';
      setProfileStatus({ type: 'error', message: msg });
      pushToast('Could not remove photo', 'error', msg);
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleResetToDefaultAvatar = async () => {
    setProfileStatus(null);
    setPhotoBusy(true);
    try {
      clearPendingPhoto();
      if (avatarUrl) {
        const delRes = await api.deleteProfilePhoto();
        applyProfileUpdate(delRes.profile);
        setAvatarUrl(null);
      }
      const fallbackPreset = defaultAvatar || DEFAULT_AVATAR_PRESETS[0].id;
      const res = await api.updateProfile({ defaultAvatar: fallbackPreset });
      applyProfileUpdate(res.profile);
      setDefaultAvatar(res.profile.defaultAvatar);
      setProfileStatus({
        type: 'success',
        message: 'Reset to default avatar. Active meetings updated immediately.',
      });
      pushToast('Switched to default avatar', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reset avatar.';
      setProfileStatus({ type: 'error', message: msg });
      pushToast('Reset failed', 'error', msg);
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSelectDefaultAvatarPreset = async (presetId: string | null) => {
    setDefaultAvatar(presetId);
    setProfileStatus(null);
    // If not in form edit mode, persist default avatar selection right away for instant feedback
    if (!isEditingProfile) {
      setPhotoBusy(true);
      try {
        const res = await api.updateProfile({ defaultAvatar: presetId });
        applyProfileUpdate(res.profile);
        setProfileStatus({
          type: 'success',
          message: presetId
            ? 'Default avatar style saved.'
            : 'Switched fallback to generated initials avatar.',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not save default avatar.';
        setProfileStatus({ type: 'error', message: msg });
      } finally {
        setPhotoBusy(false);
      }
    }
  };

  const handleCancelProfileEdits = () => {
    clearPendingPhoto();
    setProfileStatus(null);
    if (profile) {
      setFullName(profile.fullName);
      setDisplayName(profile.displayName || profile.fullName);
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setAvatarUrl(profile.avatarUrl || null);
      setDefaultAvatar(profile.defaultAvatar || null);
    }
    setIsEditingProfile(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileStatus(null);

    const trimmedFullName = fullName.trim();
    const trimmedDisplayName = (displayName.trim() || trimmedFullName).trim();
    const trimmedUsername = username.trim().replace(/^@+/, '');
    const trimmedBio = bio.trim();

    if (!trimmedFullName) {
      setProfileStatus({ type: 'error', message: 'Full name cannot be empty.' });
      return;
    }
    if (trimmedFullName.length > 80 || trimmedDisplayName.length > 80) {
      setProfileStatus({
        type: 'error',
        message: 'Full name and display name must be 80 characters or fewer.',
      });
      return;
    }
    if (trimmedUsername && !USERNAME_PATTERN.test(trimmedUsername)) {
      setProfileStatus({
        type: 'error',
        message: 'Username must be 3–30 characters using only letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }
    if (trimmedBio.length > 240) {
      setProfileStatus({ type: 'error', message: 'Bio must be 240 characters or fewer.' });
      return;
    }

    setSavingProfile(true);
    try {
      // Upload any pending photo preview first so both photo + details save seamlessly
      if (pendingPhotoFile) {
        const uploaded = await handleUploadPendingPhoto();
        if (!uploaded) {
          setSavingProfile(false);
          return;
        }
      }

      const res = await api.updateProfile({
        fullName: trimmedFullName,
        displayName: trimmedDisplayName,
        username: trimmedUsername || null,
        bio: trimmedBio,
        defaultAvatar,
      });
      applyProfileUpdate(res.profile);
      setFullName(res.profile.fullName);
      setDisplayName(res.profile.displayName || res.profile.fullName);
      setUsername(res.profile.username || '');
      setBio(res.profile.bio || '');
      setAvatarUrl(res.profile.avatarUrl);
      setDefaultAvatar(res.profile.defaultAvatar);
      setIsEditingProfile(false);
      setProfileStatus({
        type: 'success',
        message: 'Profile changes saved and synced across active meetings.',
      });
      pushToast('Profile updated', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save profile changes.';
      setProfileStatus({ type: 'error', message: msg });
      pushToast('Could not save profile', 'error', msg);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRequestEmailOtp = async () => {
    if (emailOtpBusy || emailCooldownSec > 0) return;
    setEmailOtpBusy(true);
    setEmailOtpError(null);
    setEmailOtpNotice(null);
    try {
      const res = await api.requestEmailVerificationOtp();
      if (res.alreadyVerified && res.profile) {
        applyProfileUpdate(res.profile);
        setEmailOtpSent(false);
        pushToast('Email already verified', 'success');
        return;
      }
      setEmailOtpSent(true);
      setEmailOtpCode('');
      setEmailOtpNotice(res.notice);
      setEmailCooldownSec(res.cooldownSeconds ?? 60);
      pushToast('Verification code sent', 'success', res.notice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send email OTP.';
      const waitMatch = msg.match(/wait\s+(\d+)\s+second/i);
      if (waitMatch?.[1]) {
        setEmailCooldownSec(Math.max(1, Number(waitMatch[1])));
      }
      setEmailOtpError(msg);
      pushToast('Could not send email OTP', 'error', msg);
    } finally {
      setEmailOtpBusy(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailOtpBusy) return;
    const cleanCode = emailOtpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setEmailOtpError('Enter the 6-digit verification code.');
      return;
    }
    setEmailOtpBusy(true);
    setEmailOtpError(null);
    try {
      const res = await api.verifyEmailOtp(cleanCode);
      applyProfileUpdate(res.profile);
      setEmailOtpSent(false);
      setEmailOtpCode('');
      setEmailOtpNotice(null);
      setEmailCooldownSec(0);
      pushToast('Email verified', 'success', 'Your Email Verified badge is now active on your profile.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid verification code.';
      setEmailOtpError(msg);
    } finally {
      setEmailOtpBusy(false);
    }
  };

  const buildNormalizedPhoneInput = (): string | null => {
    const digitsOnly = phoneLocalNumber.replace(/\D/g, '');
    if (!digitsOnly) return null;
    const combined = `${phoneCountryCode}${digitsOnly}`;
    if (!/^\+[1-9]\d{7,14}$/.test(combined)) {
      return null;
    }
    return combined;
  };

  const handleSavePhoneNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPhone) return;
    setPhoneOtpError(null);
    setPhoneSavedNotice(null);

    const digitsOnly = phoneLocalNumber.replace(/\D/g, '');
    if (!digitsOnly) {
      setPhoneOtpError('Enter your mobile number before saving.');
      return;
    }
    const e164 = buildNormalizedPhoneInput();
    if (!e164) {
      setPhoneOtpError(
        'Enter a valid international mobile number (8–15 digits including country code).'
      );
      return;
    }

    setSavingPhone(true);
    try {
      const res = await api.savePhoneNumber(e164);
      applyProfileUpdate(res.profile);
      setSmsProviderConfigured(Boolean(res.smsProviderConfigured));
      setChangingPhone(false);
      setPhoneOtpTarget(null);
      setPhoneSavedNotice(res.notice);
      pushToast('Mobile number saved', 'success', res.notice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save mobile number.';
      setPhoneOtpError(msg);
      pushToast('Could not save mobile number', 'error', msg);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleRemovePhoneNumber = async () => {
    if (savingPhone) return;
    setSavingPhone(true);
    setPhoneOtpError(null);
    setPhoneSavedNotice(null);
    try {
      const res = await api.savePhoneNumber(null);
      applyProfileUpdate(res.profile);
      setPhoneLocalNumber('');
      setChangingPhone(false);
      setPhoneOtpTarget(null);
      setPhoneSavedNotice(res.notice);
      pushToast('Mobile number removed', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to remove mobile number.';
      setPhoneOtpError(msg);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleRequestPhoneOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (phoneOtpBusy || phoneCooldownSec > 0 || !smsProviderConfigured) return;
    const e164 = buildNormalizedPhoneInput() || profile?.phoneNumber || null;
    if (!e164) {
      setPhoneOtpError('Enter and save a valid international mobile number first.');
      return;
    }
    setPhoneOtpBusy(true);
    setPhoneOtpError(null);
    setPhoneOtpNotice(null);
    try {
      const res = await api.requestPhoneVerificationOtp(e164);
      if (res.alreadyVerified && res.profile) {
        applyProfileUpdate(res.profile);
        setChangingPhone(false);
        setPhoneOtpTarget(null);
        pushToast('Phone number already verified', 'success');
        return;
      }
      setPhoneOtpTarget(res.normalizedPhone || e164);
      setPhoneOtpCode('');
      setPhoneOtpNotice(res.notice);
      setPhoneCooldownSec(res.cooldownSeconds ?? 60);
      pushToast('SMS verification code sent', 'success', res.notice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send SMS OTP.';
      const waitMatch = msg.match(/wait\s+(\d+)\s+second/i);
      if (waitMatch?.[1]) {
        setPhoneCooldownSec(Math.max(1, Number(waitMatch[1])));
      }
      setPhoneOtpError(msg);
      pushToast('SMS verification unavailable', 'error', msg);
    } finally {
      setPhoneOtpBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneOtpBusy || !phoneOtpTarget) return;
    const cleanCode = phoneOtpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setPhoneOtpError('Enter the 6-digit SMS verification code.');
      return;
    }
    setPhoneOtpBusy(true);
    setPhoneOtpError(null);
    try {
      const res = await api.verifyPhoneOtp(phoneOtpTarget, cleanCode);
      applyProfileUpdate(res.profile);
      const split = splitPhoneE164(res.profile.phoneNumber);
      setPhoneCountryCode(split.countryCode);
      setPhoneLocalNumber(split.localNumber);
      setPhoneOtpTarget(null);
      setPhoneOtpCode('');
      setPhoneOtpNotice(null);
      setPhoneCooldownSec(0);
      setChangingPhone(false);
      pushToast('Mobile number verified', 'success', 'Your Phone Verified badge is now active.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid verification code.';
      setPhoneOtpError(msg);
    } finally {
      setPhoneOtpBusy(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      setAppLanguage(language);
      await api.updateSettings({
        theme,
        language,
        cameraPreference: cameraPref,
        microphonePreference: micPref,
        speakerPreference: speakerPref,
        notificationPreferences: notifPrefs,
        privacyPreferences: privacyPrefs,
        meetingPreferences: meetingPrefs,
        aiPreferences: aiPrefs,
      });
      await refreshProfile();
      pushToast(t('settings.preferencesSaved'), 'success');
    } catch (err) {
      pushToast('Could not save preferences', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleCopyPersonalLink = async () => {
    if (!profile?.personalMeetingCode) return;
    const url = `${window.location.origin}/?join=${encodeURIComponent(profile.personalMeetingCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPersonalLink(true);
      pushToast('Personal meeting link copied', 'success');
      window.setTimeout(() => setCopiedPersonalLink(false), 2000);
    } catch {
      pushToast('Could not copy personal link', 'error');
    }
  };

  // Effective preview values (react immediately to edits & pending local photo preview)
  const previewAvatarUrl = pendingPhotoPreviewUrl || avatarUrl;
  const previewName = displayName.trim() || fullName.trim() || profile?.fullName || 'MeetUp User';
  const previewEmail = profile?.email || firebaseUser?.email || '';
  const previewUsername = username.trim().replace(/^@+/, '');
  const previewInitials = getInitials(previewName);
  const avatarTierLabel = previewAvatarUrl
    ? pendingPhotoPreviewUrl
      ? 'Unsaved photo preview'
      : 'Uploaded profile photo'
    : defaultAvatar
      ? `Default avatar · ${DEFAULT_AVATAR_PRESETS.find((p) => p.id === defaultAvatar)?.label || 'Preset'}`
      : `Generated initials (${previewInitials})`;

  return (
    <div className="max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start min-w-0">
      {/* Settings Section Navigation */}
      <aside className="lg:col-span-3 lg:sticky lg:top-20 min-w-0">
        <nav
          aria-label="Settings sections"
          className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 rounded-2xl surface-card p-2"
        >
          {SETTINGS_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`min-h-[40px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors cursor-pointer shrink-0 lg:w-full ${
                  active
                    ? 'bg-[#2563eb] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-white' : 'text-slate-400 dark:text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold whitespace-nowrap">{t(item.labelKey)}</p>
                  <p
                    className={`hidden lg:block text-[11px] truncate ${
                      active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t(item.descKey)}
                  </p>
                </div>
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveSection('email-delivery')}
              className={`min-h-[40px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors cursor-pointer shrink-0 lg:w-full ${
                activeSection === 'email-delivery'
                  ? 'bg-[#2563eb] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
              }`}
            >
              <Mail
                className={`h-4 w-4 shrink-0 ${
                  activeSection === 'email-delivery'
                    ? 'text-white'
                    : 'text-slate-400 dark:text-slate-400'
                }`}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold whitespace-nowrap">Email Delivery</p>
                <p
                  className={`hidden lg:block text-[11px] truncate ${
                    activeSection === 'email-delivery'
                      ? 'text-blue-100'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Admin Resend & webhooks
                </p>
              </div>
            </button>
          )}
          {(isAdmin || isFounder) && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('founder-center')}
              className="min-h-[40px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors cursor-pointer shrink-0 lg:w-full text-amber-800 dark:text-amber-200 hover:bg-amber-500/10"
            >
              <Crown className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
              <div className="min-w-0">
                <p className="text-xs font-semibold whitespace-nowrap">Founder Control Center</p>
                <p className="hidden lg:block text-[11px] truncate text-slate-500 dark:text-slate-400">
                  Admin hub & platform controls
                </p>
              </div>
            </button>
          )}
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('feedback')}
              className="min-h-[40px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors cursor-pointer shrink-0 lg:w-full text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05] lg:mt-2 lg:border-t lg:border-[#0f2350]/8 dark:lg:border-white/8 lg:pt-3"
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[#2563eb] dark:text-[#93c5fd]" />
              <div className="min-w-0">
                <p className="text-xs font-semibold whitespace-nowrap">Feedback Center</p>
                <p className="hidden lg:block text-[11px] truncate text-slate-500 dark:text-slate-400">
                  {isAdmin ? 'Submit or manage feedback' : 'Report bugs & share ideas'}
                </p>
              </div>
            </button>
          )}
        </nav>
      </aside>

      {/* Active Settings Content Panel */}
      <div className="lg:col-span-9 space-y-6 min-w-0">
        {/* ====================================================================
         * 1. DEDICATED PROFILE SECTION
         * ================================================================== */}
        {activeSection === 'profile' && (
          <section
            id="settings-profile"
            className="rounded-2xl surface-card overflow-hidden"
          >
        {/* Header bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563eb]/12 text-[#2563eb] dark:text-[#b4c5ff]">
              <User className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                  Profile
                </h3>
                <ProfileVerificationBadges
                  emailVerified={profile?.emailVerified}
                  phoneVerified={profile?.phoneVerified}
                  size="xs"
                />
                {isFounder && <FounderBadge variant="admin" size="xs" label="MeetUp Founder" />}
                {isAdmin && <AdminActiveBadge />}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage how your name, photo, and avatar appear when your camera is off in meetings.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isEditingProfile ? (
              <button
                type="button"
                onClick={() => {
                  setProfileStatus(null);
                  setIsEditingProfile(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#2563eb]/30 bg-[#2563eb]/10 px-4 py-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:bg-[#2563eb]/18 transition-colors cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Profile
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelProfileEdits}
                disabled={savingProfile || photoBusy}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Cancel Changes
              </button>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Inline Feedback Banner */}
          {profileStatus && (
            <div
              role="status"
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
                profileStatus.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {profileStatus.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{profileStatus.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setProfileStatus(null)}
                aria-label="Dismiss message"
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Top Grid: Profile Photo & Default Avatar Controls + Live Meeting Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* A. Profile Picture & Default Avatar Controls */}
            <div className="lg:col-span-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <div className="relative shrink-0 self-start">
                  <ParticipantAvatar
                    name={previewName}
                    userId={profile?.id}
                    avatarUrl={previewAvatarUrl}
                    defaultAvatar={defaultAvatar}
                    size="2xl"
                    className="ring-2 ring-[#2563eb]/25"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    title="Change Profile Photo"
                    className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-lg ring-2 ring-white dark:ring-[#131b2e] hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={handlePhotoFileChange}
                    className="hidden"
                  />
                </div>

                <div className="space-y-2.5 flex-1 min-w-0">
                  <div>
                    <h4 className="text-sm font-semibold text-[#0f2350] dark:text-white">
                      Profile Picture
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      JPG, JPEG, PNG, or WebP up to 5 MB. Shown immediately when your camera is off.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={photoBusy}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {avatarUrl || pendingPhotoPreviewUrl ? 'Change Photo' : 'Upload Photo'}
                    </button>

                    {(avatarUrl || pendingPhotoPreviewUrl) && (
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        disabled={photoBusy}
                        className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove Photo
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleResetToDefaultAvatar}
                      disabled={photoBusy}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset to Default Avatar
                    </button>
                  </div>
                </div>
              </div>

              {/* Pending Image Preview Confirmation & Progress Bar */}
              {pendingPhotoFile && pendingPhotoPreviewUrl && (
                <div className="rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/6 dark:bg-[#2563eb]/10 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={pendingPhotoPreviewUrl}
                        alt="Selected preview"
                        className="h-11 w-11 rounded-full object-cover ring-2 ring-[#2563eb]/40 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#0f2350] dark:text-white">
                          Ready to upload: {pendingPhotoFile.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatFileSize(pendingPhotoFile.size)} · Preview updated live
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={clearPendingPhoto}
                        disabled={photoBusy}
                        className="rounded-full border border-slate-300 dark:border-white/15 px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={handleUploadPendingPhoto}
                        disabled={photoBusy}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {photoBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        {photoBusy ? 'Uploading...' : 'Save Photo'}
                      </button>
                    </div>
                  </div>

                  {uploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-medium text-[#2563eb] dark:text-[#b4c5ff]">
                        <span>Uploading image...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-[#2563eb] transition-all duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Default Avatar Picker */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Default Avatar Style
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {previewAvatarUrl
                      ? 'Active when profile photo is removed'
                      : 'Active in meetings right now'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {DEFAULT_AVATAR_PRESETS.map((preset) => {
                    const selected = defaultAvatar === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectDefaultAvatarPreset(preset.id)}
                        disabled={photoBusy}
                        title={preset.label}
                        className={`group relative flex flex-col items-center gap-1 rounded-xl border p-2 transition-all cursor-pointer ${
                          selected
                            ? 'border-[#2563eb] bg-[#2563eb]/10 ring-2 ring-[#2563eb]/20'
                            : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        <ParticipantAvatar
                          name={previewName}
                          userId={profile?.id}
                          avatarUrl={null}
                          defaultAvatar={preset.id}
                          size="sm"
                        />
                        <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                          {preset.label.split(' ')[0]}
                        </span>
                        {selected && (
                          <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#2563eb] text-white">
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {/* Generated Initials option */}
                  <button
                    type="button"
                    onClick={() => handleSelectDefaultAvatarPreset(null)}
                    disabled={photoBusy}
                    title="Generated initials avatar"
                    className={`group relative flex flex-col items-center gap-1 rounded-xl border p-2 transition-all cursor-pointer ${
                      defaultAvatar === null
                        ? 'border-[#2563eb] bg-[#2563eb]/10 ring-2 ring-[#2563eb]/20'
                        : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    <ParticipantAvatar
                      name={previewName}
                      userId={profile?.id}
                      avatarUrl={null}
                      defaultAvatar={null}
                      size="sm"
                    />
                    <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                      Initials
                    </span>
                    {defaultAvatar === null && (
                      <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#2563eb] text-white">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* D. Live Meeting Tile Preview */}
            <div className="lg:col-span-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Meeting Preview (Camera Off)
                </span>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  Live preview
                </span>
              </div>

              <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-[#0e1526] ring-1 ring-slate-900/15 dark:ring-white/12 shadow-lg">
                {/* Ambient Luminous Immersion backdrop */}
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(37,99,235,0.22),transparent_68%)]" />

                {/* Top-right Camera Off indicator */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-full bg-slate-950/70 backdrop-blur-md px-2.5 py-1 text-[10px] font-medium text-slate-300 ring-1 ring-white/10">
                  <CameraOff className="h-3 w-3 text-slate-400" />
                  Camera off
                </div>

                {/* Centered Avatar & Name */}
                <div className="relative flex h-full flex-col items-center justify-center gap-2.5 px-4 pb-6 text-center">
                  <ParticipantAvatar
                    name={previewName}
                    userId={profile?.id}
                    avatarUrl={previewAvatarUrl}
                    defaultAvatar={defaultAvatar}
                    size="xl"
                  />
                  <div className="max-w-full">
                    <div className="flex items-center justify-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-white">
                        {previewName}
                      </p>
                      <ProfileVerificationBadges
                        emailVerified={profile?.emailVerified}
                        phoneVerified={profile?.phoneVerified}
                        iconOnly
                        size="xs"
                      />
                    </div>
                    {previewUsername && (
                      <p className="truncate text-[11px] text-slate-400">
                        @{previewUsername}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom meeting tile badge */}
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                  <div className="inline-flex max-w-[75%] items-center gap-1.5 rounded-full bg-slate-950/75 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-white ring-1 ring-white/10">
                    <Mic className="h-3 w-3 shrink-0 text-emerald-400" />
                    <span className="truncate">{previewName} (You)</span>
                  </div>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    {previewInitials}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-slate-100/80 dark:bg-[#0b1326]/70 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                <span className="truncate font-medium">{avatarTierLabel}</span>
                {bio.trim() && (
                  <span className="truncate max-w-[48%] text-slate-400 italic">
                    “{bio.trim()}”
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* B. Personal Information Form */}
          <form
            onSubmit={handleSaveProfile}
            className="border-t border-slate-200/80 dark:border-white/8 pt-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[#0f2350] dark:text-white">
                Personal Information
              </h4>
              {!isEditingProfile && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Click “Edit Profile” to update your details
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="profile-full-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="profile-full-name"
                  type="text"
                  required
                  maxLength={80}
                  disabled={!isEditingProfile}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Display Name (shown in meetings)
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={80}
                  disabled={!isEditingProfile}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How teammates see you in calls"
                  className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 disabled:opacity-75 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Email Address ({profile?.emailVerified ? 'Verified' : 'Pending Verification'})
                </label>
                <input
                  id="profile-email"
                  type="email"
                  disabled
                  value={previewEmail}
                  className="w-full rounded-xl border border-[#0f2350]/8 dark:border-white/8 bg-[#edf2f9] dark:bg-[#0b1326]/40 px-4 py-2.5 text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-username"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Username
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                    @
                  </span>
                  <input
                    id="profile-username"
                    type="text"
                    maxLength={30}
                    disabled={!isEditingProfile}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))}
                    placeholder="your.handle"
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 pl-8 pr-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 disabled:opacity-75 disabled:cursor-not-allowed"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  3–30 characters: letters, numbers, dots, underscores, or hyphens.
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="profile-bio"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Bio / About Me (optional)
                </label>
                <span className="text-[11px] text-slate-400">
                  {bio.length}/240
                </span>
              </div>
              <textarea
                id="profile-bio"
                rows={3}
                maxLength={240}
                disabled={!isEditingProfile}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Role, team, or a short intro for meeting participants..."
                className="w-full resize-none rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </div>

            {isEditingProfile && (
              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCancelProfileEdits}
                  disabled={savingProfile || photoBusy}
                  className="rounded-full border border-slate-300 dark:border-white/15 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel Changes
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || photoBusy}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {savingProfile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {savingProfile ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            )}
          </form>

          {/* C. Verification Section (Separate Email OTP & Mobile Number Management) */}
          <div className="border-t border-slate-200/80 dark:border-white/8 pt-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-[#0f2350] dark:text-white">
                    Verification
                  </h4>
                  <ProfileVerificationBadges
                    emailVerified={profile?.emailVerified}
                    phoneVerified={profile?.phoneVerified}
                    size="xs"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Email and mobile verification statuses are managed independently and verified on the server.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Email OTP Verification Card */}
              <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-[#f8fafd] dark:bg-[#0b1326]/65 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb] dark:text-[#93c5fd]">
                      <Mail className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
                        Email Address
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {previewEmail || 'No email linked'}
                      </p>
                    </div>
                  </div>
                  {profile?.emailVerified ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Not Verified
                    </span>
                  )}
                </div>

                {profile?.emailVerified ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    Your email address is verified. The Email Verified badge is active on your profile.
                  </p>
                ) : !emailOtpSent ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={emailOtpBusy || !previewEmail || !emailProviderConfigured || emailCooldownSec > 0}
                      onClick={handleRequestEmailOtp}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {emailOtpBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="h-3.5 w-3.5" />
                      )}
                      {emailOtpBusy
                        ? 'Sending OTP...'
                        : emailCooldownSec > 0
                          ? `Wait ${emailCooldownSec}s to resend`
                          : 'Send Email OTP'}
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Sends a 6-digit verification code to your email (valid for 10 minutes).
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleVerifyEmailOtp} className="space-y-2.5">
                    {emailOtpNotice && (
                      <p className="rounded-lg bg-blue-500/10 border border-blue-500/20 px-3 py-2 text-[11px] text-[#1d4ed8] dark:text-[#bfdbfe] leading-relaxed">
                        {emailOtpNotice}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={emailOtpCode}
                        onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit OTP"
                        aria-label="Email verification code"
                        className="flex-1 min-w-0 rounded-xl border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-3 py-2 font-mono text-sm tracking-[0.2em] text-center text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={emailOtpBusy || emailOtpCode.length !== 6}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer shrink-0"
                      >
                        {emailOtpBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        Verify Email
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        disabled={emailOtpBusy || emailCooldownSec > 0}
                        onClick={handleRequestEmailOtp}
                        className="font-medium text-[#2563eb] dark:text-[#93c5fd] hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer"
                      >
                        {emailCooldownSec > 0 ? `Resend OTP in ${emailCooldownSec}s` : 'Resend OTP'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEmailOtpSent(false);
                          setEmailOtpCode('');
                          setEmailOtpError(null);
                          setEmailOtpNotice(null);
                        }}
                        className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {emailOtpError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 leading-relaxed">
                    {emailOtpError}
                  </p>
                )}
              </div>

              {/* Mobile Number Collection & Verification Card */}
              <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-[#f8fafd] dark:bg-[#0b1326]/65 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb] dark:text-[#93c5fd]">
                      <Phone className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
                        Mobile Number
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                        {profile?.phoneNumber || 'Not saved yet'}
                      </p>
                    </div>
                  </div>
                  {profile?.phoneVerified ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Not Verified
                    </span>
                  )}
                </div>

                {!phoneOtpTarget ? (
                  <form onSubmit={handleSavePhoneNumber} className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <select
                        value={phoneCountryCode}
                        onChange={(e) => {
                          setPhoneCountryCode(e.target.value);
                          setPhoneOtpError(null);
                          setPhoneSavedNotice(null);
                        }}
                        aria-label="Country calling code"
                        className="w-[106px] shrink-0 rounded-xl border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-2.5 py-2 text-xs font-medium text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
                      >
                        {COUNTRY_DIAL_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phoneLocalNumber}
                        onChange={(e) => {
                          setPhoneLocalNumber(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 15));
                          setPhoneOtpError(null);
                          setPhoneSavedNotice(null);
                        }}
                        placeholder="98765 43210"
                        aria-label="Mobile number"
                        className="flex-1 min-w-0 rounded-xl border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs font-mono text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={savingPhone || !phoneLocalNumber.trim()}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {savingPhone ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        {savingPhone ? 'Saving...' : 'Save Number'}
                      </button>

                      {smsProviderConfigured && profile?.phoneNumber && !profile?.phoneVerified && (
                        <button
                          type="button"
                          disabled={phoneOtpBusy || phoneCooldownSec > 0}
                          onClick={() => handleRequestPhoneOtp()}
                          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-[#2563eb]/35 bg-[#2563eb]/10 px-3 py-1.5 text-xs font-semibold text-[#1d4ed8] dark:text-[#93c5fd] hover:bg-[#2563eb]/15 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {phoneOtpBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          {phoneCooldownSec > 0 ? `Wait ${phoneCooldownSec}s` : 'Send SMS OTP'}
                        </button>
                      )}

                      {profile?.phoneNumber && (
                        <button
                          type="button"
                          disabled={savingPhone}
                          onClick={handleRemovePhoneNumber}
                          className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 ml-auto cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    {!smsProviderConfigured ? (
                      <div className="rounded-lg border border-slate-200/90 dark:border-white/10 bg-slate-100/75 dark:bg-white/[0.03] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        SMS verification is temporarily unavailable. You can save your mobile number now; it will remain <span className="font-semibold">Not Verified</span> until an SMS provider is configured.
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        SMS OTP verification codes expire after 5 minutes.
                      </p>
                    )}

                    {phoneSavedNotice && (
                      <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        {phoneSavedNotice}
                      </p>
                    )}
                  </form>
                ) : (
                  <form onSubmit={handleVerifyPhoneOtp} className="space-y-2.5">
                    {phoneOtpNotice && (
                      <p className="rounded-lg bg-blue-500/10 border border-blue-500/20 px-3 py-2 text-[11px] text-[#1d4ed8] dark:text-[#bfdbfe] leading-relaxed">
                        {phoneOtpNotice}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={phoneOtpCode}
                        onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit OTP"
                        aria-label="Phone verification code"
                        className="flex-1 min-w-0 rounded-xl border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-3 py-2 font-mono text-sm tracking-[0.2em] text-center text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={phoneOtpBusy || phoneOtpCode.length !== 6}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer shrink-0"
                      >
                        {phoneOtpBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        Verify Phone
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        disabled={phoneOtpBusy || phoneCooldownSec > 0}
                        onClick={() => handleRequestPhoneOtp()}
                        className="font-medium text-[#2563eb] dark:text-[#93c5fd] hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer"
                      >
                        {phoneCooldownSec > 0 ? `Resend OTP in ${phoneCooldownSec}s` : 'Resend OTP'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneOtpTarget(null);
                          setPhoneOtpCode('');
                          setPhoneOtpNotice(null);
                          setPhoneOtpError(null);
                        }}
                        className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                      >
                        Edit number
                      </button>
                    </div>
                  </form>
                )}

                {phoneOtpError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 leading-relaxed">
                    {phoneOtpError}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
          </section>
        )}

        {/* ====================================================================
         * 2. ACCOUNT & SECURITY
         * ================================================================== */}
        {activeSection === 'account' && (
          <section className="rounded-2xl surface-card overflow-hidden">
            <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                  Account & Security
                </h3>
                <ProfileVerificationBadges
                  emailVerified={profile?.emailVerified}
                  phoneVerified={profile?.phoneVerified}
                  size="xs"
                />
                {isFounder && (
                  <FounderBadge variant="admin" size="xs" label="Founder & Administrator" />
                )}
                {isAdmin && <AdminActiveBadge />}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Review your authentication method, personal meeting room link, and active session.
              </p>
            </div>
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {profile?.emailVerified ? 'Verified Email' : 'Account Email'}
                  </p>
                  <p className="text-sm font-semibold text-[#0f2350] dark:text-white mt-1 truncate">
                    {previewEmail || 'Not available'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    Sign-in provider: {firebaseUser?.providerData?.[0]?.providerId || 'google.com'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-4 flex flex-col justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Personal Meeting Code
                    </p>
                    <p className="font-mono text-sm font-semibold text-[#2563eb] dark:text-[#b4c5ff] mt-1">
                      {profile?.personalMeetingCode || 'Generating...'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!profile?.personalMeetingCode}
                    onClick={handleCopyPersonalLink}
                    className="self-start inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/15 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {copiedPersonalLink ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedPersonalLink ? 'Link Copied' : 'Copy Personal Link'}
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-white/8 pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                    Password & Session Controls
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Request a password reset email or sign out of MeetUp on this device.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {firebaseUser && !firebaseUser.emailVerified && (
                    <button
                      type="button"
                      disabled={resendingVerification}
                      onClick={async () => {
                        setResendingVerification(true);
                        try {
                          await resendVerificationEmail();
                          pushToast(
                            'Verification email requested',
                            'success',
                            'Check your inbox and spam folder for the Firebase verification link.'
                          );
                        } catch (err) {
                          pushToast(
                            'Could not send verification email',
                            'error',
                            err instanceof Error ? err.message : undefined
                          );
                        } finally {
                          setResendingVerification(false);
                        }
                      }}
                      className="rounded-full border border-amber-400/50 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {resendingVerification ? 'Sending...' : 'Resend Verification Email'}
                    </button>
                  )}
                  {profile?.email && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await requestPasswordReset(profile.email);
                          pushToast('Password reset email requested', 'info');
                        } catch (err) {
                          pushToast(
                            'Could not send reset email',
                            'error',
                            err instanceof Error ? err.message : undefined
                          );
                        }
                      }}
                      className="rounded-full border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Send Password Reset
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={async () => {
                      setSigningOut(true);
                      try {
                        await logout();
                        onSignedOut?.();
                      } finally {
                        setSigningOut(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut ? 'Signing out...' : 'Sign Out'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ====================================================================
         * ADMIN-ONLY: EMAIL DELIVERY DIAGNOSTICS & WEBHOOK LOGS
         * ================================================================== */}
        {activeSection === 'email-delivery' && isAdmin && <AdminEmailPanel />}

        {/* ====================================================================
         * 3–8. WORKSPACE PREFERENCES FORM
         * ================================================================== */}
        {activeSection !== 'profile' &&
          activeSection !== 'account' &&
          activeSection !== 'email-delivery' && (
          <form onSubmit={handleSavePreferences} className="space-y-6">
            {/* 3. Audio & Video Devices */}
            {activeSection === 'devices' && (
              <section className="rounded-2xl surface-card overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                      Audio & Video Devices
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Detected {devices.cameras.length} camera(s) · {devices.microphones.length}{' '}
                      microphone(s) · {devices.speakers.length} speaker(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      enumerateMediaDevices()
                        .then((snap) => {
                          setDevices(snap);
                          pushToast('Hardware devices refreshed', 'info');
                        })
                        .catch(() => {})
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/15 px-3.5 py-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh Devices
                  </button>
                </div>
                <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Default Camera
                    </label>
                    <select
                      value={cameraPref}
                      onChange={(e) => setCameraPref(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="default">System Default</option>
                      {devices.cameras.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Camera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Default Microphone
                    </label>
                    <select
                      value={micPref}
                      onChange={(e) => setMicPref(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="default">System Default</option>
                      {devices.microphones.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Default Speaker
                    </label>
                    <select
                      value={speakerPref}
                      onChange={(e) => setSpeakerPref(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="default">System Default</option>
                      {devices.speakers.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Speaker ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>
            )}

            {/* 4. Appearance */}
            {activeSection === 'appearance' && (
              <section className="rounded-2xl surface-card overflow-hidden">
                <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                    {t('settings.appearanceTitle')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('settings.appearanceSubtitle')}
                  </p>
                </div>
                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      {t('settings.workspaceTheme')}
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setTheme('dark')}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-semibold transition-all cursor-pointer ${
                          theme === 'dark'
                            ? 'border-[#2563eb] bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff] ring-2 ring-[#2563eb]/20'
                            : 'border-[#0f2350]/12 dark:border-white/10 bg-[#f8fafd] dark:bg-transparent text-slate-700 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/5'
                        }`}
                      >
                        <Moon className="h-4 w-4" />
                        {t('settings.luminousDark')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTheme('light')}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-semibold transition-all cursor-pointer ${
                          theme === 'light'
                            ? 'border-[#2563eb] bg-blue-50 text-[#1d4ed8] ring-2 ring-[#2563eb]/20'
                            : 'border-[#0f2350]/12 dark:border-white/10 bg-[#f8fafd] dark:bg-transparent text-slate-700 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-white/5'
                        }`}
                      >
                        <Sun className="h-4 w-4 text-amber-500" />
                        {t('settings.dayLight')}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      {t('settings.interfaceLanguage')}
                    </label>
                    <select
                      value={language}
                      onChange={(e) => {
                        const nextLang = normalizeLanguageCode(e.target.value);
                        setLanguage(nextLang);
                        setAppLanguage(nextLang);
                      }}
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>
            )}

            {/* 5. Notifications */}
            {activeSection === 'notifications' && (
              <div className="space-y-6">
                <section className="rounded-2xl surface-card overflow-hidden">
                  <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                    <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                      {t('settings.notificationsTitle')}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('settings.notificationsSubtitle')}
                    </p>
                  </div>
                  <div className="p-6 divide-y divide-slate-100 dark:divide-white/6">
                    {(
                      [
                        ['emailInvites', t('settings.emailInvites'), t('settings.emailInvitesDesc')],
                        ['meetingReminders', t('settings.meetingReminders'), t('settings.meetingRemindersDesc')],
                        ['chatSounds', t('settings.chatSounds'), t('settings.chatSoundsDesc')],
                        ['recordingReady', t('settings.recordingReady'), t('settings.recordingReadyDesc')],
                      ] as const
                    ).map(([key, title, desc]) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0 cursor-pointer"
                      >
                        <div>
                          <p className="text-sm font-medium text-[#0f2350] dark:text-white">{title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{desc}</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={notifPrefs[key]}
                          onChange={(e) => setNotifPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                        />
                      </label>
                    ))}
                  </div>
                </section>

                {/* Live Recent Notifications & Meeting Invites Inbox */}
                <section className="rounded-2xl surface-card overflow-hidden">
                  <div className="border-b border-slate-200/80 dark:border-white/8 px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                        {t('settings.recentNotificationsTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('settings.recentNotificationsSubtitle')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void refreshNotifications()}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('header.refresh')}
                      </button>
                      {notifications.some((n) => !n.isRead) && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="min-h-[36px] px-2 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline cursor-pointer"
                        >
                          {t('header.markAllRead')}
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void clearAllNotifications()}
                          className="min-h-[36px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Clear all
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-white/6 max-h-96 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-6 py-8 text-center">
                        <Bell className="h-6 w-6 mx-auto text-[#2563eb] dark:text-[#93c5fd] mb-2 opacity-80" />
                        <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                          You&apos;re all caught up!
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          You don&apos;t have any new notifications.
                        </p>
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const codeMatch =
                          n.message.match(/ID:\s*([a-z0-9-]{6,24})/i) ||
                          n.message.match(/[?&]join=([a-z0-9-]{6,24})/i);
                        const inviteCode = codeMatch ? codeMatch[1] : null;
                        return (
                          <div
                            key={n.id}
                            className={`px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              n.isRead ? '' : 'bg-blue-50/50 dark:bg-[#2563eb]/10'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-xs font-semibold text-[#0f2350] dark:text-white truncate">
                                  {n.title}
                                </p>
                                <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                                  {new Date(n.createdAt).toLocaleString(undefined, {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                                {n.message}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {inviteCode && onQuickJoinCode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!n.isRead) void markNotificationRead(n.id);
                                    onQuickJoinCode(inviteCode);
                                  }}
                                  className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <LogIn className="h-3.5 w-3.5" />
                                  {t('header.joinMeetingCode', { code: inviteCode })}
                                </button>
                              )}
                              {!n.isRead && (
                                <button
                                  type="button"
                                  onClick={() => void markNotificationRead(n.id)}
                                  title="Mark as read"
                                  aria-label={`Mark "${n.title}" as read`}
                                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-2.5 py-1 text-xs font-medium text-[#2563eb] dark:text-[#93c5fd] hover:bg-blue-50 dark:hover:bg-[#2563eb]/15 transition-colors cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Read
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void deleteNotification(n.id)}
                                title="Dismiss notification"
                                aria-label={`Dismiss "${n.title}"`}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* 6. Meeting Preferences */}
            {activeSection === 'meeting' && (
              <section className="rounded-2xl surface-card overflow-hidden">
                <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                    Meeting Preferences
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure your default room layout, presenter mode, captions, and network indicators.
                  </p>
                </div>
                <div className="p-6 space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Default Video Layout
                      </label>
                      <select
                        value={meetingPrefs.defaultLayout}
                        onChange={(e) =>
                          setMeetingPrefs((p) => ({
                            ...p,
                            defaultLayout: e.target.value === 'speaker' ? 'speaker' : 'grid',
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                      >
                        <option value="grid">Gallery Grid</option>
                        <option value="speaker">Active Speaker Focus</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Default Screen-Share Optimization
                      </label>
                      <select
                        value={meetingPrefs.defaultPresenterMode}
                        onChange={(e) =>
                          setMeetingPrefs((p) => ({
                            ...p,
                            defaultPresenterMode: e.target.value === 'video' ? 'video' : 'slides',
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                      >
                        <option value="slides">Sharp Text & Slides</option>
                        <option value="video">Smooth Motion & Video</option>
                      </select>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-white/6 border-t border-slate-200/80 dark:border-white/8 pt-4">
                    <label className="flex items-center justify-between gap-4 py-3 first:pt-0 cursor-pointer">
                      <div>
                        <p className="text-sm font-medium text-[#0f2350] dark:text-white">
                          Auto-enable live captions on join
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Start browser speech captions automatically when entering an active room.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={meetingPrefs.autoCaptionsOnJoin}
                        onChange={(e) =>
                          setMeetingPrefs((p) => ({ ...p, autoCaptionsOnJoin: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-4 py-3 last:pb-0 cursor-pointer">
                      <div>
                        <p className="text-sm font-medium text-[#0f2350] dark:text-white">
                          Show connection quality indicators
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Display real-time network health bars in the meeting top bar.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={meetingPrefs.showConnectionIndicators}
                        onChange={(e) =>
                          setMeetingPrefs((p) => ({
                            ...p,
                            showConnectionIndicators: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                    </label>
                  </div>
                </div>
              </section>
            )}

            {/* 7. Privacy */}
            {activeSection === 'privacy' && (
              <section className="rounded-2xl surface-card overflow-hidden">
                <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                    Privacy Defaults
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Control your microphone, camera, and admission defaults when joining or hosting.
                  </p>
                </div>
                <div className="p-6 divide-y divide-slate-100 dark:divide-white/6">
                  {(
                    [
                      [
                        'autoMuteOnJoin',
                        'Mute microphone when entering lobby',
                        'Join pre-join previews with your microphone muted by default.',
                      ],
                      [
                        'autoCamOffOnJoin',
                        'Turn camera off when entering lobby',
                        'Display your profile photo or avatar until you manually turn video on.',
                      ],
                      [
                        'waitingRoomByDefault',
                        'Enable waiting room on new meetings',
                        'Require host approval before guests enter newly created meetings.',
                      ],
                    ] as const
                  ).map(([key, title, desc]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0 cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-medium text-[#0f2350] dark:text-white">{title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={privacyPrefs[key]}
                        onChange={(e) =>
                          setPrivacyPrefs((p) => ({ ...p, [key]: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                    </label>
                  ))}
                </div>
              </section>
            )}

            {/* 8. AI Preferences */}
            {activeSection === 'ai' && (
              <section className="rounded-2xl surface-card overflow-hidden">
                <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-5">
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
                    MeetUp AI Assistant
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure how MeetUp AI Assistant responds during your sessions.
                  </p>
                </div>
                <div className="p-6 space-y-4">
                  <div className="max-w-sm">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Response Speed
                    </label>
                    <select
                      value={aiPrefs.defaultAssistantSpeed}
                      onChange={(e) =>
                        setAiPrefs((p) => ({
                          ...p,
                          defaultAssistantSpeed: e.target.value === 'fast' ? 'fast' : 'balanced',
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="balanced">Balanced (Recommended)</option>
                      <option value="fast">Fast Replies</option>
                    </select>
                  </div>
                </div>
              </section>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPrefs}
                className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {savingPrefs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {savingPrefs ? t('settings.savingPreferences') : t('settings.savePreferences')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * SCREEN 15: MEETING ENDED
 * ========================================================================== */
export function MeetingEndedScreen({
  ended,
  onNavigate,
  onRejoin,
}: {
  ended: EndedMeetingSummary;
  onNavigate: (screen: AppScreen) => void;
  onRejoin: (meeting: MeetingRecord) => void;
}) {
  const { pushToast } = useApp();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);

  const handleFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ended.historyId) {
      setFeedbackSent(true);
      pushToast('Thank you for your feedback', 'success');
      return;
    }
    try {
      await api.submitFeedback(ended.historyId, rating, comment);
      setFeedbackSent(true);
      pushToast('Feedback saved', 'success');
    } catch (err) {
      pushToast('Could not submit feedback', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="min-h-screen meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl surface-card p-8 space-y-6">
        <div className="flex justify-center">
          <ConnectMeetLogo size="sm" />
        </div>
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0f2350] dark:text-white">
            {ended.endedByHost ? 'Meeting ended for everyone' : 'You left the meeting'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {ended.meeting.title} · Duration:{' '}
            <span className="font-mono tabular-nums font-semibold">
              {formatDuration(ended.durationSeconds)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="rounded-full bg-[#2563eb] px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-600 transition-colors cursor-pointer"
          >
            Return to Dashboard
          </button>
          {!ended.endedByHost && (
            <button
              type="button"
              onClick={() => onRejoin(ended.meeting)}
              className="rounded-full border border-slate-300 dark:border-white/15 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Rejoin Call
            </button>
          )}
        </div>

        {/* Call Quality Feedback */}
        <div className="border-t border-slate-200 dark:border-white/8 pt-5">
          {feedbackSent ? (
            <p className="text-center text-xs text-emerald-600 dark:text-[#4edea3] font-medium">
              Thank you—your call quality rating has been recorded.
            </p>
          ) : (
            <form onSubmit={handleFeedback} className="space-y-3">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 text-center">
                How was your audio and video quality?
              </p>
              <div className="flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`Rate ${star} stars`}
                    className="p-1 cursor-pointer"
                  >
                    <Star
                      className={`h-6 w-6 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional feedback..."
                  className="flex-1 rounded-full border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-4 py-2 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-full border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  Submit
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
