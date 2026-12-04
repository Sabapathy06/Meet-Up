import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type {
  AdminEmailConfigStatus,
  AdminEmailLogItem,
  AdminEmailLogsResponse,
  AdminEmailSendResult,
  EmailDeliveryStatus,
} from '../types/connectmeet';

const STATUS_BADGE_STYLES: Record<EmailDeliveryStatus, string> = {
  pending: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300',
  accepted: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200',
  sent: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200',
  delivered: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
  delivery_delayed: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  bounced: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
  complained: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
  suppressed: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200',
  failed: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
};

const STATUS_LABELS: Record<EmailDeliveryStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted by Provider',
  sent: 'Sent (Webhook)',
  delivered: 'Delivered (Webhook)',
  delivery_delayed: 'Delivery Delayed',
  bounced: 'Bounced',
  complained: 'Complained',
  suppressed: 'Suppressed',
  failed: 'Failed',
};

export function AdminEmailPanel() {
  const { profile, pushToast } = useApp();
  const [config, setConfig] = useState<AdminEmailConfigStatus | null>(null);
  const [logsData, setLogsData] = useState<AdminEmailLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [testRecipient, setTestRecipient] = useState(profile?.email || '');
  const [sendingTest, setSendingTest] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<AdminEmailSendResult | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [revealRecipients, setRevealRecipients] = useState(false);

  useEffect(() => {
    if (!testRecipient && profile?.email) {
      setTestRecipient(profile.email);
    }
  }, [profile?.email, testRecipient]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const [statusRes, logsRes] = await Promise.all([
          api.getAdminEmailStatus(),
          api.getAdminEmailLogs({
            limit: 50,
            status: statusFilter,
            emailType: typeFilter,
            reveal: revealRecipients,
          }),
        ]);
        setConfig(statusRes);
        setLogsData(logsRes);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load email diagnostics.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, typeFilter, revealRecipients]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = testRecipient.trim();
    if (!target) return;
    setSendingTest(true);
    setLastTestResult(null);
    try {
      const response = await api.sendAdminTestEmail(target);
      setLastTestResult(response.result);
      if (response.result.accepted) {
        pushToast(
          'Test email accepted by Resend',
          'success',
          `ID: ${response.result.providerEmailId || 'recorded'}`
        );
      } else {
        pushToast(
          'Test email rejected by provider',
          'error',
          response.result.errorMessage || undefined
        );
      }
      await loadData(true);
    } catch (err) {
      pushToast(
        'Test email request failed',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSendingTest(false);
    }
  };

  const handleCopyWebhook = () => {
    if (!config?.webhookEndpoint) return;
    navigator.clipboard.writeText(config.webhookEndpoint).catch(() => {});
    setCopiedWebhook(true);
    pushToast('Webhook URL copied', 'success');
    window.setTimeout(() => setCopiedWebhook(false), 2000);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-40 rounded-2xl surface-card animate-pulse" />
        <div className="h-64 rounded-2xl surface-card animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <section className="rounded-2xl surface-card p-6 space-y-3">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <XCircle className="h-5 w-5" />
          <h3 className="font-display text-base font-semibold">Email Diagnostics Unavailable</h3>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300">{error}</p>
        <button
          type="button"
          onClick={() => void loadData(false)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-600 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </section>
    );
  }

  const summary = logsData?.summary;
  const logs: AdminEmailLogItem[] = logsData?.logs || [];

  return (
    <div className="space-y-6">
      {/* 1. Configuration & Webhook Diagnostics */}
      <section className="rounded-2xl surface-card overflow-hidden">
        <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#2563eb]" />
              Email Provider & Webhook Status (Admin)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Server-side Resend configuration diagnostics. Secrets never leave the backend.
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {config && (
          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-3.5">
                <p className="text-[11px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                  RESEND_API_KEY
                </p>
                <p className="text-sm font-semibold mt-1 flex items-center gap-1.5 text-[#0f2350] dark:text-white">
                  {config.configured ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      Configured
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 text-rose-500 shrink-0" />
                      Missing
                    </>
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-3.5">
                <p className="text-[11px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                  Sender Mode
                </p>
                <p className="text-sm font-semibold mt-1 text-[#0f2350] dark:text-white">
                  {config.mode === 'production'
                    ? 'Custom Domain'
                    : config.mode === 'testing'
                      ? 'Testing Domain'
                      : 'Not Configured'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {config.fromAddress}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-3.5">
                <p className="text-[11px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                  Webhook Verification
                </p>
                <p className="text-sm font-semibold mt-1 flex items-center gap-1.5 text-[#0f2350] dark:text-white">
                  {config.webhookSecretConfigured ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      Secret Set
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                      Secret Unset
                    </>
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-slate-50/80 dark:bg-[#0b1326]/60 p-3.5">
                <p className="text-[11px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                  Auth Emails
                </p>
                <p className="text-sm font-semibold mt-1 text-[#0f2350] dark:text-white">
                  Firebase Auth
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Verification &amp; reset
                </p>
              </div>
            </div>

            {/* Webhook Endpoint URL */}
            <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b1326]/50 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0f2350] dark:text-white flex items-center gap-1.5">
                  <Webhook className="h-3.5 w-3.5 text-[#2563eb]" />
                  Resend Webhook Endpoint
                </p>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-white/15 px-3 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {copiedWebhook ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedWebhook ? 'Copied' : 'Copy URL'}
                </button>
              </div>
              <p className="font-mono text-xs text-[#2563eb] dark:text-[#b4c5ff] break-all">
                {config.webhookEndpoint}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Supported events: {config.supportedWebhookEvents.join(', ')}
              </p>
            </div>

            {config.issues.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Configuration Notices
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs text-amber-900/90 dark:text-amber-100/90">
                  {config.issues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Admin Test Email Console */}
      <section className="rounded-2xl surface-card overflow-hidden">
        <div className="border-b border-slate-200/80 dark:border-white/8 px-6 py-4">
          <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#2563eb]" />
            Send Diagnostic Test Email
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Verifies live Resend API acceptance. In testing mode (onboarding@resend.dev), send to your verified Resend account address.
          </p>
        </div>
        <div className="p-6 space-y-4">
          <form onSubmit={handleSendTest} className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              required
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="admin@yourdomain.com"
              className="flex-1 rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-4 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingTest}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#2563eb] hover:bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              {sendingTest ? 'Sending Test...' : 'Send Test Email'}
            </button>
          </form>

          {lastTestResult && (
            <div
              className={`rounded-xl border p-4 text-xs space-y-1.5 ${
                lastTestResult.accepted
                  ? 'border-blue-500/30 bg-blue-500/10 text-blue-900 dark:text-blue-100'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-900 dark:text-rose-100'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {lastTestResult.accepted
                    ? 'Accepted by Resend (awaiting webhook delivery confirmation)'
                    : `Failed (${lastTestResult.errorCode || 'PROVIDER_ERROR'})`}
                </span>
                <span className="font-mono text-[11px] opacity-80">
                  Attempts: {lastTestResult.attempts}
                </span>
              </div>
              {lastTestResult.providerEmailId && (
                <p className="font-mono text-[11px]">
                  Provider Email ID: {lastTestResult.providerEmailId}
                </p>
              )}
              <p className="opacity-90">
                Sender: <span className="font-mono">{lastTestResult.sender}</span>
              </p>
              {lastTestResult.errorMessage && (
                <p className="font-medium">{lastTestResult.errorMessage}</p>
              )}
              {lastTestResult.providerMessage &&
                lastTestResult.providerMessage !== lastTestResult.errorMessage && (
                  <p className="text-[11px] opacity-80">
                    Provider detail: {lastTestResult.providerMessage}
                  </p>
                )}
            </div>
          )}
        </div>
      </section>

      {/* 3. Email Delivery Logs Monitor */}
      <section className="rounded-2xl surface-card overflow-hidden min-w-0">
        <div className="border-b border-slate-200/80 dark:border-white/8 px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white">
              Recent Email Delivery Logs
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tracks provider acceptance and webhook-verified sent, delivered, delayed, bounced, and suppressed states.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-lg border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-2.5 py-1.5 text-xs text-[#0f2350] dark:text-white"
            >
              <option value="all">All statuses</option>
              <option value="accepted">Accepted</option>
              <option value="sent">Sent</option>
              <option value="delivered">Delivered</option>
              <option value="delivery_delayed">Delayed</option>
              <option value="bounced">Bounced</option>
              <option value="complained">Complained</option>
              <option value="suppressed">Suppressed</option>
              <option value="failed">Failed</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by email type"
              className="rounded-lg border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#0b1326]/70 px-2.5 py-1.5 text-xs text-[#0f2350] dark:text-white"
            >
              <option value="all">All types</option>
              <option value="meeting_invitation">Invitations</option>
              <option value="meeting_confirmation">Confirmations</option>
              <option value="meeting_reminder">Reminders</option>
              <option value="meeting_rescheduled">Rescheduled</option>
              <option value="meeting_canceled">Canceled</option>
              <option value="admin_test">Admin Tests</option>
              <option value="contact_inquiry">Contact Inquiries</option>
            </select>

            <button
              type="button"
              onClick={() => setRevealRecipients((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#0f2350]/12 dark:border-white/12 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              {revealRecipients ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealRecipients ? 'Mask Emails' : 'Reveal'}
            </button>
          </div>
        </div>

        {summary && (
          <div className="px-6 py-3 border-b border-slate-200/70 dark:border-white/6 bg-slate-50/60 dark:bg-[#0b1326]/40 flex flex-wrap gap-4 text-xs tabular-nums">
            <span className="text-slate-600 dark:text-slate-300">
              Total: <strong className="text-[#0f2350] dark:text-white">{summary.total}</strong>
            </span>
            <span className="text-blue-700 dark:text-blue-300">
              Accepted: <strong>{summary.accepted}</strong>
            </span>
            <span className="text-emerald-700 dark:text-emerald-300">
              Delivered: <strong>{summary.delivered}</strong>
            </span>
            <span className="text-amber-700 dark:text-amber-300">
              Delayed: <strong>{summary.delivery_delayed}</strong>
            </span>
            <span className="text-rose-700 dark:text-rose-300">
              Bounced/Failed: <strong>{summary.bounced + summary.failed + summary.suppressed}</strong>
            </span>
          </div>
        )}

        {logs.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No email logs recorded matching the current filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 dark:border-white/8 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Type &amp; Subject</th>
                  <th className="px-4 py-3 font-medium">Recipient</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Provider ID</th>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/6">
                {logs.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-4 py-3 max-w-[260px]">
                      <p className="font-medium text-[#0f2350] dark:text-white truncate">
                        {row.subject}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {row.emailType.replace(/_/g, ' ')}
                      </p>
                      {row.errorMessage && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 leading-snug">
                          {row.errorCode ? `[${row.errorCode}] ` : ''}
                          {row.errorMessage}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {revealRecipients && row.recipientEmail
                        ? row.recipientEmail
                        : row.recipientMasked}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE_STYLES[row.status] || STATUS_BADGE_STYLES.pending
                        }`}
                      >
                        {STATUS_LABELS[row.status] || row.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {row.providerEmailId ? row.providerEmailId.slice(0, 18) : '—'}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      <div>{new Date(row.createdAt).toLocaleString()}</div>
                      {row.lastWebhookAt && (
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          Webhook: {new Date(row.lastWebhookAt).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
