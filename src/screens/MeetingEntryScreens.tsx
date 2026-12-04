import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  Mail,
  Shield,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { ensureFirestoreRoom } from '../lib/roomRealtime';
import type { AppScreen, MeetingRecord } from '../types/connectmeet';

interface NewMeetingScreenProps {
  onNavigate: (screen: AppScreen) => void;
  onEnterLobby: (meeting: MeetingRecord) => void;
}

export function NewMeetingScreen({ onNavigate, onEnterLobby }: NewMeetingScreenProps) {
  const { pushToast, settings } = useApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(
    Boolean(settings?.privacyPreferences?.waitingRoomByDefault)
  );
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [createdForLater, setCreatedForLater] = useState<MeetingRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastInviteDelivery, setLastInviteDelivery] = useState<{
    email: string;
    sent: boolean;
    inAppDelivered: boolean;
    mailtoUrl: string;
    note: string;
  } | null>(null);

  const createInstant = async () => {
    setSubmitting(true);
    try {
      const res = await api.createMeeting({
        title: title.trim() || 'Instant Meeting',
        description: description.trim(),
        isPrivate,
        passcode: passcode.trim() || undefined,
        status: 'active',
      });
      await ensureFirestoreRoom(res.meeting).catch(() => {});
      onEnterLobby(res.meeting);
    } catch (err) {
      pushToast('Failed to start instant meeting', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const createForLater = async () => {
    setSubmitting(true);
    try {
      const res = await api.createMeeting({
        title: title.trim() || 'Team Sync Meeting',
        description: description.trim(),
        isPrivate,
        passcode: passcode.trim() || undefined,
        status: 'active',
      });
      await ensureFirestoreRoom(res.meeting).catch(() => {});
      setCreatedForLater(res.meeting);
      pushToast('Shareable meeting link generated', 'success');
    } catch (err) {
      pushToast('Failed to create meeting link', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async (code: string) => {
    const url = `${window.location.origin}/?join=${code}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    pushToast('Meeting link copied to clipboard', 'success');
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyId = async (code: string) => {
    await navigator.clipboard.writeText(code).catch(() => {});
    pushToast('Meeting ID copied to clipboard', 'success');
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = inviteEmail.trim();
    if (!createdForLater || !targetEmail) return;
    setSendingInvite(true);
    setLastInviteDelivery(null);
    try {
      const res = await api.sendInvitation(createdForLater.id, targetEmail);
      setLastInviteDelivery({
        email: targetEmail,
        sent: res.delivery.sent,
        inAppDelivered: res.delivery.inAppDelivered,
        mailtoUrl: res.delivery.mailtoUrl,
        note: res.delivery.note,
      });
      if (res.delivery.sent) {
        pushToast('Invite sent', 'success', targetEmail);
      } else if (res.delivery.inAppDelivered) {
        pushToast('Invite sent in Meet-Up', 'success', targetEmail);
      } else {
        pushToast('Invite saved', 'info', 'Open Email App to send.');
      }
      setInviteEmail('');
    } catch (err) {
      pushToast('Invitation failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingInvite(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6 sm:space-y-8 min-w-0">
      <div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0f2350] dark:text-white mb-1">
          Start or Prepare a Meeting
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Choose how you want to launch your room, configure optional waiting-room privacy, and
          share your unique meeting code.
        </p>
      </div>

      {/* Shared Room Configuration */}
      <div className="rounded-2xl surface-card p-4 sm:p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Meeting title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Q4 Product Architecture Review"
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Optional room passcode
            </label>
            <input
              type="text"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Leave blank for open link access"
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Agenda or description (optional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Topics, deliverables, or links to review during the call"
            className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
          />
        </div>

        <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
            className="rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
          />
          <Shield className="h-4 w-4 text-[#2563eb]" />
          <span>Enable waiting room (guests must ask host to join)</span>
        </label>
      </div>

      {/* Three Meeting Options */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-2xl surface-card surface-card-interactive p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff] mb-4">
              <Video className="h-5 w-5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
              1. Create an instant meeting
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
              Generate a live room immediately and proceed straight to the camera & audio lobby.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={createInstant}
            className="w-full rounded-full bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {submitting ? 'Creating...' : 'Start Instant Meeting'}
          </button>
        </div>

        <div className="rounded-2xl surface-card surface-card-interactive p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 dark:bg-[#7c3aed]/15 text-[#0891b2] dark:text-[#d2bbff] mb-4">
              <Link2 className="h-5 w-5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
              2. Create a meeting for later
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
              Reserve a unique meeting ID and shareable join link you can send to attendees now.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={createForLater}
            className="w-full rounded-full border border-[#0f2350]/12 dark:border-white/15 bg-white dark:bg-[#171f33] px-4 py-2.5 text-xs font-semibold text-[#0f2350] dark:text-white hover:bg-[#f1f5fb] dark:hover:bg-[#222a3d] transition-colors disabled:opacity-60 cursor-pointer"
          >
            Generate Link
          </button>
        </div>

        <div className="rounded-2xl surface-card surface-card-interactive p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3] mb-4">
              <Calendar className="h-5 w-5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
              3. Schedule in calendar
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
              Pick a future date, duration, timezone, recurrence rule, and batch email invites.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('schedule')}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/15 bg-white dark:bg-[#171f33] px-4 py-2.5 text-xs font-semibold text-[#0f2350] dark:text-white hover:bg-[#f1f5fb] dark:hover:bg-[#222a3d] transition-colors cursor-pointer"
          >
            Open Scheduler
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Created for Later Result Card */}
      {createdForLater && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-[#131b2e] p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-emerald-600 dark:text-[#4edea3] mb-0.5">
                Meeting Link Ready
              </p>
              <h4 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {createdForLater.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => handleCopyId(createdForLater.meetingCode)}
              title="Copy Meeting ID"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-white/12 bg-white/80 dark:bg-[#0b1326]/70 px-3 py-1.5 font-mono text-sm font-semibold tracking-wider text-slate-800 dark:text-slate-100 hover:border-[#2563eb] transition-colors cursor-pointer"
            >
              <span>{createdForLater.meetingCode}</span>
              <Copy className="h-3.5 w-3.5 text-[#2563eb] dark:text-[#b4c5ff]" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              readOnly
              value={`${window.location.origin}/?join=${createdForLater.meetingCode}`}
              className="flex-1 rounded-xl border border-slate-300 dark:border-white/12 bg-white dark:bg-[#0b1326]/70 px-3.5 py-2 text-xs font-mono text-slate-700 dark:text-slate-200"
            />
            <button
              type="button"
              onClick={() => handleCopy(createdForLater.meetingCode)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-600 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
          </div>

          <form onSubmit={handleSendInvite} className="space-y-2.5 pt-1">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Invite participant by email..."
                  className="w-full rounded-full border border-slate-300 dark:border-white/12 bg-white dark:bg-[#0b1326]/70 pl-10 pr-4 py-2 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={sendingInvite}
                className="rounded-full border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
              >
                {sendingInvite ? 'Sending...' : 'Send Invite'}
              </button>
            </div>
            {lastInviteDelivery && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                  lastInviteDelivery.sent
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-100'
                }`}
              >
                <span className="truncate">
                  <strong>{lastInviteDelivery.email}</strong>
                  {' · '}
                  {lastInviteDelivery.sent
                    ? 'Sent'
                    : lastInviteDelivery.inAppDelivered
                      ? 'Sent in Meet-Up'
                      : 'Ready'}
                </span>
                {!lastInviteDelivery.sent && (
                  <a
                    href={lastInviteDelivery.mailtoUrl}
                    className="inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-600 shrink-0"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Email App
                  </a>
                )}
              </div>
            )}
          </form>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/8">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
            >
              Return to Dashboard
            </button>
            <button
              type="button"
              onClick={() => onEnterLobby(createdForLater)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] hover:underline cursor-pointer"
            >
              Enter Lobby Now
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface JoinMeetingScreenProps {
  initialCode?: string;
  onEnterLobby: (meeting: MeetingRecord, passcode?: string) => void;
}

export function JoinMeetingScreen({ initialCode = '', onEnterLobby }: JoinMeetingScreenProps) {
  const { t } = useApp();
  const [input, setInput] = useState(initialCode);
  const [passcode, setPasscode] = useState('');
  const [validating, setValidating] = useState(false);
  const [meeting, setMeeting] = useState<MeetingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const extractCode = (raw: string): string => {
    // Strip invisible zero-width characters & normalize typographic dashes/spaces
    const cleaned = raw
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .trim();
    if (!cleaned) return '';

    // 1. Extract ?join=<code> from full or partial URLs (even embedded in message text)
    const joinQueryMatch = cleaned.match(/[?&]join=([a-zA-Z0-9_-]+)/i);
    if (joinQueryMatch?.[1]) {
      return joinQueryMatch[1].trim().toLowerCase();
    }

    // 2. Parse explicit http(s) URL if pasted
    const urlMatch = cleaned.match(/https?:\/\/[^\s]+/i);
    if (urlMatch?.[0]) {
      try {
        const u = new URL(urlMatch[0]);
        const param = u.searchParams.get('join');
        if (param) return param.trim().toLowerCase();
        const segs = u.pathname.split('/').filter(Boolean);
        if (segs.length > 0) return segs[segs.length - 1].trim().toLowerCase();
      } catch {
        // Fall through
      }
    }

    // 3. Extract 3-4-3 code pattern (accepts hyphens, spaces, underscores, or "ID: xxx-xxxx-xxx")
    const dashedMatch = cleaned.match(/\b([a-zA-Z0-9]{3})[\s\-_]+([a-zA-Z0-9]{4})[\s\-_]+([a-zA-Z0-9]{3})\b/);
    if (dashedMatch) {
      return `${dashedMatch[1]}-${dashedMatch[2]}-${dashedMatch[3]}`.toLowerCase();
    }

    // 4. Strip common prefixes like "ID:" or "Meeting ID:"
    const withoutPrefix = cleaned.replace(/^(?:meeting\s*(?:id|code)|id|code)\s*[:#-]?\s*/i, '').trim();

    // 5. Format 10 contiguous letters without hyphens into 3-4-3
    const compact = withoutPrefix.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
    if (/^[a-z]{10}$/.test(compact)) {
      return `${compact.slice(0, 3)}-${compact.slice(3, 7)}-${compact.slice(7, 10)}`;
    }

    return withoutPrefix.toLowerCase();
  };

  const validateCode = async (rawValue: string) => {
    const code = extractCode(rawValue);
    if (!code) {
      setError('Enter a meeting ID or paste an invite link.');
      return;
    }
    setValidating(true);
    setError(null);
    setMeeting(null);
    try {
      const res = await api.lookupMeeting(code);
      setMeeting(res.meeting);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Meeting could not be found.');
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    if (initialCode) {
      setInput(initialCode);
      validateCode(initialCode);
    }
  }, [initialCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    validateCode(input);
  };

  return (
    <div className="max-w-2xl space-y-5 sm:space-y-6 min-w-0">
      <div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0f2350] dark:text-white mb-1">
          {t('nav.joinMeeting')}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Enter a MeetUp meeting code (e.g. <span className="font-mono">abc-defg-hij</span>)
          or paste a full invite link to validate room details before entering.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl surface-card p-4 sm:p-6 space-y-4"
      >
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            {t('meeting.meetingIdOrLink')}
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="abc-defg-hij or https://..."
              className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm font-mono text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
            />
            <button
              type="submit"
              disabled={validating}
              className="min-h-[44px] rounded-full bg-[#2563eb] px-6 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {validating ? 'Checking...' : t('meeting.validateMeeting')}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}
      </form>

      {meeting && (
        <div className="rounded-2xl surface-card p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#2563eb] dark:text-[#b4c5ff] mb-1 break-words">
                Verified Meeting · <span className="font-mono">{meeting.meetingCode}</span>
              </p>
              <h3 className="font-display text-lg sm:text-xl font-semibold text-[#0f2350] dark:text-white break-words">
                {meeting.title}
              </h3>
              {meeting.description && (
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 break-words">
                  {meeting.description}
                </p>
              )}
            </div>
            <span
              className={`text-xs font-semibold capitalize shrink-0 ${
                meeting.status === 'ended'
                  ? 'text-rose-500'
                  : 'text-emerald-600 dark:text-[#4edea3]'
              }`}
            >
              {meeting.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>Host: {meeting.hostName || 'MeetUp Host'}</span>
            <span aria-hidden="true">·</span>
            <span>{meeting.isPrivate ? 'Waiting room enabled' : 'Direct entry'}</span>
            {meeting.isLocked && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-500 font-medium">Room locked</span>
              </>
            )}
          </div>

          {meeting.requiresPasscode && (
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <Lock className="h-3.5 w-3.5" />
                Room passcode required
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter meeting passcode"
                className="w-full sm:max-w-xs min-h-[42px] rounded-xl border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#0b1326]/70 px-4 py-2 text-sm text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          )}

          <div className="pt-2 flex items-center justify-end">
            <button
              type="button"
              disabled={meeting.status === 'ended'}
              onClick={() => onEnterLobby(meeting, passcode.trim() || undefined)}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-[#2563eb] px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {meeting.status === 'ended' ? 'Meeting Ended' : 'Continue to Pre-Join Lobby'}
              {meeting.status !== 'ended' && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
