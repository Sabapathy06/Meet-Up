import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Copy,
  Edit3,
  ExternalLink,
  Info,
  Mail,
  Play,
  Repeat,
  Shield,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { ensureFirestoreRoom } from '../lib/roomRealtime';
import type { MeetingRecord, ScheduledMeetingRecord } from '../types/connectmeet';

interface ScheduleScreenProps {
  onEnterLobby: (meeting: MeetingRecord) => void;
}

const TIMEZONES = [
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Convert a wall-clock date/time in a specific IANA timezone into a UTC ISO string.
 */
function zonedDateTimeToIso(dateStr: string, timeStr: string, timeZone: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) {
    return new Date(`${dateStr}T${timeStr}`).toISOString();
  }
  try {
    const desiredUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const getZoneOffsetMs = (utcMs: number) => {
      const parts = fmt.formatToParts(new Date(utcMs));
      const num = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
      const hour = num('hour') === 24 ? 0 : num('hour');
      const asUtc = Date.UTC(num('year'), num('month') - 1, num('day'), hour, num('minute'), num('second'));
      return asUtc - utcMs;
    };
    const firstPass = desiredUtcMs - getZoneOffsetMs(desiredUtcMs);
    const refined = desiredUtcMs - getZoneOffsetMs(firstPass);
    return new Date(refined).toISOString();
  } catch {
    return new Date(`${dateStr}T${timeStr}`).toISOString();
  }
}

/**
 * Extract wall-clock YYYY-MM-DD and HH:mm in a target IANA timezone for editing.
 */
function isoToZonedDateTime(iso: string, timeZone: string): { date: string; time: string } {
  const d = new Date(iso);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const val = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hour = val('hour') === '24' ? '00' : val('hour');
    return {
      date: `${val('year')}-${val('month')}-${val('day')}`,
      time: `${hour}:${val('minute')}`,
    };
  } catch {
    return {
      date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
      time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    };
  }
}

export function ScheduleScreen({ onEnterLobby }: ScheduleScreenProps) {
  const { pushToast, integrations, settings, refreshNotifications } = useApp();
  const uniqueTimezones = useMemo(() => Array.from(new Set(TIMEZONES)), []);

  const defaultDate = new Date(Date.now() + 3600_000);
  const initialDateStr = `${defaultDate.getFullYear()}-${pad2(defaultDate.getMonth() + 1)}-${pad2(defaultDate.getDate())}`;
  const initialTimeStr = `${pad2(defaultDate.getHours())}:00`;

  const [schedules, setSchedules] = useState<ScheduledMeetingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<'upcoming' | 'past'>('upcoming');
  const [cancelTarget, setCancelTarget] = useState<ScheduledMeetingRecord | null>(null);
  const [canceling, setCanceling] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(initialDateStr);
  const [time, setTime] = useState(initialTimeStr);
  const [duration, setDuration] = useState(60);
  const [timezone, setTimezone] = useState(uniqueTimezones[0]);
  const [recurringRule, setRecurringRule] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number>(15);
  const [isPrivate, setIsPrivate] = useState(
    Boolean(settings?.privacyPreferences?.waitingRoomByDefault)
  );
  const [passcode, setPasscode] = useState('');
  const [inviteEmailsRaw, setInviteEmailsRaw] = useState('');
  const [lastDeliveryNotes, setLastDeliveryNotes] = useState<
    Array<{
      email: string;
      status: string;
      sent?: boolean;
      accepted?: boolean;
      duplicate?: boolean;
      inAppDelivered?: boolean;
      errorMessage?: string | null;
      mailtoUrl?: string;
      note: string;
    }>
  >([]);

  const loadSchedules = async () => {
    try {
      const res = await api.listSchedules();
      setSchedules(res.schedules);
    } catch (err) {
      pushToast('Failed to load scheduled meetings', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSchedules();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setDate(initialDateStr);
    setTime(initialTimeStr);
    setDuration(60);
    setRecurringRule('none');
    setReminderMinutesBefore(15);
    setIsPrivate(Boolean(settings?.privacyPreferences?.waitingRoomByDefault));
    setPasscode('');
    setInviteEmailsRaw('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      pushToast('Enter a meeting title', 'error');
      return;
    }
    const iso = zonedDateTimeToIso(date, time, timezone);
    setSaving(true);
    setLastDeliveryNotes([]);
    try {
      if (editingId) {
        const res = await api.updateSchedule(editingId, {
          title: title.trim(),
          description: description.trim(),
          scheduledAt: iso,
          duration,
          timezone,
          recurringRule,
          reminderMinutesBefore,
        });
        const notifiedCount = (res.notifications || []).filter((n) => n.accepted).length;
        pushToast(
          'Scheduled meeting updated',
          'success',
          notifiedCount > 0
            ? `${notifiedCount} reschedule email(s) accepted by Resend.`
            : undefined
        );
      } else {
        const inviteEmails = inviteEmailsRaw
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const res = await api.createSchedule({
          title: title.trim(),
          description: description.trim(),
          scheduledAt: iso,
          duration,
          timezone,
          recurringRule,
          reminderMinutesBefore,
          isPrivate,
          passcode: passcode.trim() || undefined,
          inviteEmails,
        });
        await ensureFirestoreRoom(res.meeting).catch(() => {});
        setLastDeliveryNotes(res.invitations || []);
        const acceptedCount = res.invitations.filter(
          (i) => i.accepted || i.status === 'accepted' || i.status === 'sent' || i.status === 'delivered'
        ).length;
        const msg =
          inviteEmails.length > 0
            ? acceptedCount > 0
              ? `Meeting scheduled. ${acceptedCount} invite(s) accepted by Resend for delivery.`
              : `Meeting scheduled and ${res.invitations.length} invite(s) saved. Review email status below.`
            : `Meeting scheduled (Code: ${res.meeting.meetingCode}).`;
        pushToast('Meeting scheduled', 'success', msg);
        refreshNotifications();
      }
      resetForm();
      await loadSchedules();
    } catch (err) {
      pushToast('Could not save schedule', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item: ScheduledMeetingRecord) => {
    const tz = item.timezone || uniqueTimezones[0];
    const parts = isoToZonedDateTime(item.scheduledAt, tz);
    setEditingId(item.id);
    setTitle(item.title);
    setDescription(item.description);
    setDate(parts.date);
    setTime(parts.time);
    setDuration(item.duration);
    setTimezone(tz);
    setRecurringRule(item.recurringRule);
    setLastDeliveryNotes([]);
  };

  const handleConfirmCancelSchedule = async () => {
    if (!cancelTarget) return;
    setCanceling(true);
    try {
      await api.deleteSchedule(cancelTarget.id);
      setSchedules((prev) => prev.filter((s) => s.id !== cancelTarget.id));
      if (editingId === cancelTarget.id) resetForm();
      pushToast('Scheduled meeting canceled', 'info');
      setCancelTarget(null);
    } catch (err) {
      pushToast('Cancel failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setCanceling(false);
    }
  };

  const handleJoin = async (code: string) => {
    try {
      const res = await api.lookupMeeting(code);
      await ensureFirestoreRoom(res.meeting).catch(() => {});
      onEnterLobby(res.meeting);
    } catch (err) {
      pushToast('Unable to join room', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const cutoffMs = Date.now() - 3600_000;
  const upcomingSchedules = useMemo(
    () => schedules.filter((s) => new Date(s.scheduledAt).getTime() >= cutoffMs),
    [schedules, cutoffMs]
  );
  const pastSchedules = useMemo(
    () =>
      schedules
        .filter((s) => new Date(s.scheduledAt).getTime() < cutoffMs)
        .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime()),
    [schedules, cutoffMs]
  );
  const visibleSchedules = listFilter === 'upcoming' ? upcomingSchedules : pastSchedules;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start min-w-0">
      {/* Schedule Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-6 rounded-2xl surface-card p-4 sm:p-6 space-y-4 min-w-0"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#0f2350] dark:text-white">
            {editingId ? 'Edit Scheduled Meeting' : 'Schedule a Meeting'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-slate-500 hover:text-[#0f2350] dark:hover:text-white cursor-pointer"
            >
              Cancel edit
            </button>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Meeting title
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Weekly Engineering Sync"
            className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Description / Agenda
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Share agenda notes or preparation links"
            className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2 text-sm text-[#0f2350] dark:text-white focus:bg-white dark:focus:bg-[#0b1326] focus:border-[#2563eb] focus:outline-none resize-none"
          />
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Date
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-w-0 min-h-[42px] rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Start time
            </label>
            <input
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full min-w-0 min-h-[42px] rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Duration
            </label>
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            >
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
              <option value={45}>45 min</option>
              <option value={60}>60 min</option>
              <option value={90}>90 min</option>
              <option value={120}>2 hours</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Time zone
            </label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            >
              {uniqueTimezones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Recurrence
            </label>
            <select
              value={recurringRule}
              onChange={(e) =>
                setRecurringRule(e.target.value as 'none' | 'daily' | 'weekly' | 'monthly')
              }
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            >
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Reminder email
            </label>
            <select
              value={reminderMinutesBefore}
              onChange={(e) => setReminderMinutesBefore(Number(e.target.value))}
              className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3 py-2 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            >
              <option value={5}>5 min before</option>
              <option value={15}>15 min before</option>
              <option value={30}>30 min before</option>
              <option value={60}>60 min before</option>
            </select>
          </div>
        </div>

        {!editingId && (
          <>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <Mail className="h-3.5 w-3.5" />
                Participant email invitations (comma separated)
              </label>
              <input
                type="text"
                value={inviteEmailsRaw}
                onChange={(e) => setInviteEmailsRaw(e.target.value)}
                placeholder="alex@company.com, maya@company.com"
                className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
              {integrations && !integrations.resend.configured ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                  Invitations are saved to PostgreSQL with shareable links. Configure{' '}
                  <span className="font-mono">RESEND_API_KEY</span> in Secrets to dispatch emails
                  automatically.
                </p>
              ) : integrations?.resend.testingDomain ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 flex items-start gap-1.5">
                  <Info className="h-3.5 w-3.5 text-[#2563eb] shrink-0 mt-0.5" />
                  <span>
                    Email invites send from <span className="font-mono">onboarding@resend.dev</span>{' '}
                    (Resend testing domain). You can email your verified Resend address or share the
                    meeting link directly until a custom domain is verified.
                  </span>
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563eb]"
                />
                <Shield className="h-3.5 w-3.5 text-[#2563eb]" />
                Waiting room required
              </label>
              <input
                type="text"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Optional passcode"
                className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-3.5 py-2 text-xs text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </>
        )}

        {lastDeliveryNotes.length > 0 && (
          <div className="rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-[#f8fafd] dark:bg-[#0b1326]/60 p-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#0f2350] dark:text-white">
              Invitation Delivery Status
            </p>
            {lastDeliveryNotes.map((item) => {
              const isAccepted =
                item.accepted ||
                item.status === 'accepted' ||
                item.status === 'sent' ||
                item.status === 'delivered';
              const statusLabel = item.duplicate
                ? 'Duplicate Prevented'
                : item.status === 'delivered'
                  ? 'Delivered'
                  : item.status === 'sent'
                    ? 'Sent'
                    : isAccepted
                      ? 'Accepted by Resend'
                      : item.inAppDelivered
                        ? 'In-App Sent'
                        : 'Email Not Sent';
              return (
                <div
                  key={item.email}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed"
                >
                  <p>
                    <span className="font-mono font-medium text-[#0f2350] dark:text-white">
                      {item.email}
                    </span>{' '}
                    ·{' '}
                    <span
                      className={
                        isAccepted
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : item.inAppDelivered
                            ? 'text-[#2563eb] dark:text-[#93c5fd] font-semibold'
                            : 'text-amber-600 dark:text-amber-300 font-semibold'
                      }
                    >
                      {statusLabel}
                    </span>{' '}
                    — {item.note}
                  </p>
                  {!isAccepted && item.mailtoUrl && (
                    <a
                      href={item.mailtoUrl}
                      className="inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-600 shrink-0 w-fit"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open Email App
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-full bg-[#2563eb] px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors disabled:opacity-60 cursor-pointer"
        >
          {saving
            ? 'Saving...'
            : editingId
              ? 'Save Schedule Changes'
              : 'Save Meeting & Send Invitations'}
        </button>
      </form>

      {/* Scheduled List with Upcoming / Past Filter */}
      <div className="lg:col-span-6 rounded-2xl surface-card overflow-hidden min-w-0">
        <div className="px-4 sm:px-6 py-4 border-b border-[#0f2350]/8 dark:border-white/8 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
              Scheduled Meetings
            </h3>
          </div>
          <div
            role="tablist"
            aria-label="Filter scheduled meetings"
            className="inline-flex max-w-full items-center overflow-x-auto rounded-lg bg-[#edf2f9] dark:bg-[#0b1326] p-1 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={listFilter === 'upcoming'}
              onClick={() => setListFilter('upcoming')}
              className={`rounded-md px-3 py-1 font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                listFilter === 'upcoming'
                  ? 'bg-white dark:bg-[#2563eb] text-[#0f2350] dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              Upcoming ({upcomingSchedules.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={listFilter === 'past'}
              onClick={() => setListFilter('past')}
              className={`rounded-md px-3 py-1 font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                listFilter === 'past'
                  ? 'bg-white dark:bg-[#2563eb] text-[#0f2350] dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
              }`}
            >
              Past ({pastSchedules.length})
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-20 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : visibleSchedules.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Calendar className="h-7 w-7 mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-semibold text-[#0f2350] dark:text-slate-200">
              {listFilter === 'upcoming'
                ? 'No upcoming scheduled meetings'
                : 'No past scheduled meetings'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {listFilter === 'upcoming'
                ? 'Use the form on the left to schedule a one-time or recurring session.'
                : 'Completed scheduled meetings will appear here for reference.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/6">
            {visibleSchedules.map((item) => (
              <div key={item.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-display text-sm font-semibold text-[#0f2350] dark:text-white truncate">
                      {item.title}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {new Date(item.scheduledAt).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      · {item.duration} min · {item.timezone}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                      <span className="font-mono text-[#2563eb] dark:text-[#b4c5ff]">
                        {item.meetingCode}
                      </span>
                      {item.recurringRule !== 'none' && (
                        <span className="inline-flex items-center gap-1 capitalize">
                          · <Repeat className="h-3 w-3" />
                          {item.recurringRule}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {item.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {listFilter === 'upcoming' && (
                    <button
                      type="button"
                      onClick={() => handleJoin(item.meetingCode)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      Start / Join
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        .writeText(`${window.location.origin}/?join=${item.meetingCode}`)
                        .catch(() => {});
                      pushToast('Invite link copied', 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    Copy Link
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEdit(item)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelTarget(item)}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Cancel
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel scheduled meeting?"
        description={
          cancelTarget
            ? `This will remove "${cancelTarget.title}" from your schedule. Guests who already have the link will no longer see it as scheduled.`
            : ''
        }
        confirmLabel="Cancel Meeting"
        cancelLabel="Keep Scheduled"
        variant="danger"
        busy={canceling}
        onConfirm={handleConfirmCancelSchedule}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
