const MEETUP_SITE_URL = 'https://meet-up.ai.studio';
const MEETUP_LOGO_URL = `${MEETUP_SITE_URL}/meetup-icon.png`;

export interface RenderedEmailTemplate {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeaderText(value: string, maxLen = 160): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeHttpUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatDateTimeInTimezone(
  dateInput: Date | string,
  timezone?: string
): { formatted: string; timezoneLabel: string } {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return { formatted: String(dateInput), timezoneLabel: timezone || 'UTC' };
  }

  const tz = (timezone || 'UTC').trim() || 'UTC';
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date);
    return { formatted, timezoneLabel: tz };
  } catch {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date);
    return { formatted, timezoneLabel: 'UTC' };
  }
}

interface LayoutOptions {
  preheader: string;
  badgeText: string;
  badgeTone?: 'blue' | 'emerald' | 'amber' | 'rose';
  heading: string;
  introHtml: string;
  detailsRows?: Array<{ label: string; value: string; monospace?: boolean }>;
  bodyNoteHtml?: string;
  ctaLabel?: string;
  ctaUrl?: string | null;
  secondaryNote?: string;
  footerReason: string;
}

function renderMeetUpEmailLayout(opts: LayoutOptions): string {
  const safePreheader = escapeHtml(opts.preheader);
  const safeHeading = escapeHtml(opts.heading);
  const safeBadge = escapeHtml(opts.badgeText);
  const safeFooterReason = escapeHtml(opts.footerReason);
  const safeCtaUrl = opts.ctaUrl ? sanitizeHttpUrl(opts.ctaUrl) : null;

  const badgeColors: Record<NonNullable<LayoutOptions['badgeTone']>, { bg: string; fg: string }> = {
    blue: { bg: '#dbeafe', fg: '#1d4ed8' },
    emerald: { bg: '#d1fae5', fg: '#047857' },
    amber: { bg: '#fef3c7', fg: '#b45309' },
    rose: { bg: '#ffe4e6', fg: '#be123c' },
  };
  const badgeStyle = badgeColors[opts.badgeTone || 'blue'];

  const detailsHtml =
    opts.detailsRows && opts.detailsRows.length > 0
      ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; border-collapse: separate; border-spacing: 0; background: #f8fafd; border: 1px solid #e2e8f0; border-radius: 12px;">
          ${opts.detailsRows
            .map(
              (row, index) => `
              <tr>
                <td style="padding: 12px 16px; ${index > 0 ? 'border-top: 1px solid #e2e8f0;' : ''} width: 34%; font-size: 13px; font-weight: 600; color: #475569; vertical-align: top;">
                  ${escapeHtml(row.label)}
                </td>
                <td style="padding: 12px 16px; ${index > 0 ? 'border-top: 1px solid #e2e8f0;' : ''} font-size: 14px; color: #0f172a; ${row.monospace ? "font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.03em; font-weight: 600; color: #1d4ed8;" : ''} vertical-align: top; word-break: break-word;">
                  ${escapeHtml(row.value)}
                </td>
              </tr>`
            )
            .join('')}
        </table>`
      : '';

  const ctaHtml =
    safeCtaUrl && opts.ctaLabel
      ? `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0 12px;">
          <tr>
            <td style="border-radius: 999px; background: #2563eb;">
              <a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 13px 28px; font-size: 14px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 999px;">
                ${escapeHtml(opts.ctaLabel)}
              </a>
            </td>
          </tr>
        </table>
        <p style="margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: #64748b; word-break: break-all;">
          Direct link: <a href="${escapeHtml(safeCtaUrl)}" style="color: #2563eb; text-decoration: underline;">${escapeHtml(safeCtaUrl)}</a>
        </p>`
      : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeading}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
      ${safePreheader}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
            <tr>
              <td style="background: #0b1326; padding: 22px 28px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align: middle;">
                      <img src="${MEETUP_LOGO_URL}" alt="MeetUp" width="32" height="32" style="display: inline-block; vertical-align: middle; border-radius: 8px; margin-right: 10px;" />
                      <span style="display: inline-block; vertical-align: middle; font-size: 18px; font-weight: 700; color: #ffffff; letter-spacing: -0.01em;">MeetUp</span>
                    </td>
                    <td align="right" style="vertical-align: middle;">
                      <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; background: ${badgeStyle.bg}; color: ${badgeStyle.fg};">
                        ${safeBadge}
                      </span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 28px;">
                <h1 style="margin: 0 0 12px; font-size: 22px; line-height: 1.3; font-weight: 700; color: #0f172a;">
                  ${safeHeading}
                </h1>
                <div style="margin: 0; font-size: 15px; line-height: 1.6; color: #334155;">
                  ${opts.introHtml}
                </div>
                ${detailsHtml}
                ${opts.bodyNoteHtml ? `<div style="margin: 16px 0 0; font-size: 14px; line-height: 1.6; color: #475569;">${opts.bodyNoteHtml}</div>` : ''}
                ${ctaHtml}
                ${opts.secondaryNote ? `<p style="margin: 18px 0 0; font-size: 12px; line-height: 1.5; color: #64748b;">${escapeHtml(opts.secondaryNote)}</p>` : ''}
              </td>
            </tr>
            <tr>
              <td style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 28px; font-size: 12px; line-height: 1.6; color: #64748b;">
                <p style="margin: 0 0 6px;">${safeFooterReason}</p>
                <p style="margin: 0;">
                  <a href="${MEETUP_SITE_URL}/" style="color: #2563eb; text-decoration: none; font-weight: 600;">MeetUp</a>
                  &nbsp;&middot;&nbsp;
                  <a href="${MEETUP_SITE_URL}/contact" style="color: #64748b; text-decoration: underline;">Contact Support</a>
                  &nbsp;&middot;&nbsp;
                  <a href="${MEETUP_SITE_URL}/privacy" style="color: #64748b; text-decoration: underline;">Privacy Policy</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildMeetingInvitationTemplate(input: {
  senderName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt?: Date | string;
  timezone?: string;
  durationMinutes?: number;
  description?: string;
}): RenderedEmailTemplate {
  const cleanTitle = sanitizeHeaderText(input.meetingTitle, 140) || 'MeetUp Session';
  const cleanSender = sanitizeHeaderText(input.senderName, 100) || 'A MeetUp host';
  const cleanCode = sanitizeHeaderText(input.meetingCode, 40);
  const cleanDescription = (input.description || '').trim().slice(0, 1000);
  const safeJoinUrl = sanitizeHttpUrl(input.joinUrl);

  const timeInfo = input.scheduledAt
    ? formatDateTimeInTimezone(input.scheduledAt, input.timezone)
    : null;

  const detailsRows: Array<{ label: string; value: string; monospace?: boolean }> = [
    { label: 'Meeting', value: cleanTitle },
    { label: 'Host', value: cleanSender },
  ];

  if (timeInfo) {
    detailsRows.push({
      label: 'Date & Time',
      value: input.durationMinutes
        ? `${timeInfo.formatted} (${input.durationMinutes} min)`
        : timeInfo.formatted,
    });
    detailsRows.push({ label: 'Time Zone', value: timeInfo.timezoneLabel });
  } else {
    detailsRows.push({ label: 'When', value: 'Live now — join anytime while active' });
  }

  detailsRows.push({ label: 'Meeting ID', value: cleanCode, monospace: true });

  if (cleanDescription) {
    detailsRows.push({ label: 'Agenda', value: cleanDescription });
  }

  const subject = `MeetUp Invitation: ${cleanTitle}`;
  const html = renderMeetUpEmailLayout({
    preheader: `${cleanSender} invited you to join ${cleanTitle} on MeetUp.`,
    badgeText: timeInfo ? 'Scheduled Invite' : 'Live Meeting Invite',
    badgeTone: 'blue',
    heading: `You're invited to ${cleanTitle}`,
    introHtml: `<p style="margin: 0;"><strong>${escapeHtml(cleanSender)}</strong> invited you to join an online meeting on MeetUp.</p>`,
    detailsRows,
    ctaLabel: 'Join Meeting',
    ctaUrl: safeJoinUrl,
    secondaryNote:
      'If the host configured a waiting room or passcode, you will be prompted when joining.',
    footerReason: 'You received this email because a MeetUp participant invited you to a meeting.',
  });

  const textLines = [
    `MeetUp Invitation: ${cleanTitle}`,
    '',
    `${cleanSender} invited you to join "${cleanTitle}" on MeetUp.`,
    '',
    `Host: ${cleanSender}`,
    timeInfo
      ? `Date & Time: ${timeInfo.formatted}${input.durationMinutes ? ` (${input.durationMinutes} min)` : ''}`
      : 'When: Live now',
    timeInfo ? `Time Zone: ${timeInfo.timezoneLabel}` : '',
    `Meeting ID: ${cleanCode}`,
    cleanDescription ? `Agenda: ${cleanDescription}` : '',
    '',
    safeJoinUrl ? `Join Meeting: ${safeJoinUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

export function buildMeetingConfirmationTemplate(input: {
  hostName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt: Date | string;
  timezone: string;
  durationMinutes: number;
  inviteeCount: number;
  description?: string;
}): RenderedEmailTemplate {
  const cleanTitle = sanitizeHeaderText(input.meetingTitle, 140) || 'Scheduled Meeting';
  const cleanHost = sanitizeHeaderText(input.hostName, 100) || 'Host';
  const cleanCode = sanitizeHeaderText(input.meetingCode, 40);
  const cleanDescription = (input.description || '').trim().slice(0, 1000);
  const safeJoinUrl = sanitizeHttpUrl(input.joinUrl);
  const timeInfo = formatDateTimeInTimezone(input.scheduledAt, input.timezone);

  const detailsRows: Array<{ label: string; value: string; monospace?: boolean }> = [
    { label: 'Meeting', value: cleanTitle },
    { label: 'Date & Time', value: `${timeInfo.formatted} (${input.durationMinutes} min)` },
    { label: 'Time Zone', value: timeInfo.timezoneLabel },
    { label: 'Meeting ID', value: cleanCode, monospace: true },
    {
      label: 'Invited Guests',
      value:
        input.inviteeCount > 0
          ? `${input.inviteeCount} participant${input.inviteeCount === 1 ? '' : 's'} invited`
          : 'No email invitees added yet',
    },
  ];
  if (cleanDescription) {
    detailsRows.push({ label: 'Agenda', value: cleanDescription });
  }

  const subject = `MeetUp Meeting Scheduled: ${cleanTitle}`;
  const html = renderMeetUpEmailLayout({
    preheader: `Your MeetUp session "${cleanTitle}" is scheduled for ${timeInfo.formatted}.`,
    badgeText: 'Confirmed',
    badgeTone: 'emerald',
    heading: `Meeting scheduled: ${cleanTitle}`,
    introHtml: `<p style="margin: 0;">Hi ${escapeHtml(cleanHost)}, your MeetUp session is confirmed and ready to share.</p>`,
    detailsRows,
    ctaLabel: 'Open Meeting Room',
    ctaUrl: safeJoinUrl,
    footerReason: 'You received this confirmation because you scheduled a meeting on MeetUp.',
  });

  const textLines = [
    `MeetUp Meeting Scheduled: ${cleanTitle}`,
    '',
    `Hi ${cleanHost}, your MeetUp session is confirmed.`,
    `Date & Time: ${timeInfo.formatted} (${input.durationMinutes} min)`,
    `Time Zone: ${timeInfo.timezoneLabel}`,
    `Meeting ID: ${cleanCode}`,
    cleanDescription ? `Agenda: ${cleanDescription}` : '',
    safeJoinUrl ? `Join Meeting: ${safeJoinUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildMeetingReminderTemplate(input: {
  hostName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  scheduledAt: Date | string;
  timezone: string;
  durationMinutes: number;
  minutesBefore: number;
}): RenderedEmailTemplate {
  const cleanTitle = sanitizeHeaderText(input.meetingTitle, 140) || 'Upcoming Meeting';
  const cleanHost = sanitizeHeaderText(input.hostName, 100) || 'MeetUp Host';
  const cleanCode = sanitizeHeaderText(input.meetingCode, 40);
  const safeJoinUrl = sanitizeHttpUrl(input.joinUrl);
  const timeInfo = formatDateTimeInTimezone(input.scheduledAt, input.timezone);

  const subject = `MeetUp Reminder: ${cleanTitle} starts in ~${input.minutesBefore} min`;
  const html = renderMeetUpEmailLayout({
    preheader: `Your MeetUp session "${cleanTitle}" starts soon (${timeInfo.formatted}).`,
    badgeText: 'Meeting Reminder',
    badgeTone: 'amber',
    heading: `${cleanTitle} starts soon`,
    introHtml: `<p style="margin: 0;">Your scheduled MeetUp session hosted by <strong>${escapeHtml(cleanHost)}</strong> is coming up shortly.</p>`,
    detailsRows: [
      { label: 'Meeting', value: cleanTitle },
      { label: 'Host', value: cleanHost },
      { label: 'Start Time', value: `${timeInfo.formatted} (${input.durationMinutes} min)` },
      { label: 'Time Zone', value: timeInfo.timezoneLabel },
      { label: 'Meeting ID', value: cleanCode, monospace: true },
    ],
    ctaLabel: 'Join Meeting Now',
    ctaUrl: safeJoinUrl,
    footerReason:
      'You received this reminder because you are the host or an invited participant for this scheduled MeetUp session.',
  });

  const textLines = [
    `MeetUp Reminder: ${cleanTitle} starts soon`,
    '',
    `Host: ${cleanHost}`,
    `Start Time: ${timeInfo.formatted} (${input.durationMinutes} min)`,
    `Time Zone: ${timeInfo.timezoneLabel}`,
    `Meeting ID: ${cleanCode}`,
    safeJoinUrl ? `Join Meeting: ${safeJoinUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildMeetingRescheduledTemplate(input: {
  hostName: string;
  meetingTitle: string;
  meetingCode: string;
  joinUrl: string;
  previousScheduledAt?: Date | string;
  newScheduledAt: Date | string;
  timezone: string;
  durationMinutes: number;
  description?: string;
}): RenderedEmailTemplate {
  const cleanTitle = sanitizeHeaderText(input.meetingTitle, 140) || 'Scheduled Meeting';
  const cleanHost = sanitizeHeaderText(input.hostName, 100) || 'MeetUp Host';
  const cleanCode = sanitizeHeaderText(input.meetingCode, 40);
  const safeJoinUrl = sanitizeHttpUrl(input.joinUrl);
  const newTime = formatDateTimeInTimezone(input.newScheduledAt, input.timezone);
  const prevTime = input.previousScheduledAt
    ? formatDateTimeInTimezone(input.previousScheduledAt, input.timezone)
    : null;

  const detailsRows: Array<{ label: string; value: string; monospace?: boolean }> = [
    { label: 'Meeting', value: cleanTitle },
    { label: 'Host', value: cleanHost },
    { label: 'Updated Time', value: `${newTime.formatted} (${input.durationMinutes} min)` },
    { label: 'Time Zone', value: newTime.timezoneLabel },
  ];
  if (prevTime) {
    detailsRows.push({ label: 'Previous Time', value: prevTime.formatted });
  }
  detailsRows.push({ label: 'Meeting ID', value: cleanCode, monospace: true });
  if (input.description?.trim()) {
    detailsRows.push({ label: 'Agenda', value: input.description.trim().slice(0, 1000) });
  }

  const subject = `MeetUp Schedule Updated: ${cleanTitle}`;
  const html = renderMeetUpEmailLayout({
    preheader: `${cleanHost} updated the MeetUp schedule for "${cleanTitle}" to ${newTime.formatted}.`,
    badgeText: 'Rescheduled',
    badgeTone: 'amber',
    heading: `Meeting updated: ${cleanTitle}`,
    introHtml: `<p style="margin: 0;"><strong>${escapeHtml(cleanHost)}</strong> updated the details for this scheduled MeetUp session.</p>`,
    detailsRows,
    ctaLabel: 'View / Join Meeting',
    ctaUrl: safeJoinUrl,
    footerReason:
      'You received this update because you were invited to this scheduled MeetUp session.',
  });

  const textLines = [
    `MeetUp Schedule Updated: ${cleanTitle}`,
    '',
    `${cleanHost} updated the schedule for "${cleanTitle}".`,
    `Updated Time: ${newTime.formatted} (${input.durationMinutes} min)`,
    `Time Zone: ${newTime.timezoneLabel}`,
    prevTime ? `Previous Time: ${prevTime.formatted}` : '',
    `Meeting ID: ${cleanCode}`,
    safeJoinUrl ? `Join Meeting: ${safeJoinUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildMeetingCanceledTemplate(input: {
  hostName: string;
  meetingTitle: string;
  meetingCode: string;
  scheduledAt: Date | string;
  timezone: string;
}): RenderedEmailTemplate {
  const cleanTitle = sanitizeHeaderText(input.meetingTitle, 140) || 'Scheduled Meeting';
  const cleanHost = sanitizeHeaderText(input.hostName, 100) || 'MeetUp Host';
  const cleanCode = sanitizeHeaderText(input.meetingCode, 40);
  const timeInfo = formatDateTimeInTimezone(input.scheduledAt, input.timezone);

  const subject = `MeetUp Meeting Canceled: ${cleanTitle}`;
  const html = renderMeetUpEmailLayout({
    preheader: `${cleanHost} canceled the MeetUp session "${cleanTitle}" originally scheduled for ${timeInfo.formatted}.`,
    badgeText: 'Meeting Canceled',
    badgeTone: 'rose',
    heading: `Meeting canceled: ${cleanTitle}`,
    introHtml: `<p style="margin: 0;"><strong>${escapeHtml(cleanHost)}</strong> canceled the scheduled MeetUp session below. No action is required.</p>`,
    detailsRows: [
      { label: 'Meeting', value: cleanTitle },
      { label: 'Host', value: cleanHost },
      { label: 'Original Time', value: timeInfo.formatted },
      { label: 'Time Zone', value: timeInfo.timezoneLabel },
      { label: 'Meeting ID', value: cleanCode, monospace: true },
    ],
    footerReason:
      'You received this notice because you were invited to a MeetUp session that has been canceled.',
  });

  const textLines = [
    `MeetUp Meeting Canceled: ${cleanTitle}`,
    '',
    `${cleanHost} canceled "${cleanTitle}".`,
    `Original Time: ${timeInfo.formatted} (${timeInfo.timezoneLabel})`,
    `Meeting ID: ${cleanCode}`,
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

export function buildAdminTestEmailTemplate(input: {
  triggeredByEmail: string;
  senderAddress: string;
  testingDomain: boolean;
  sentAtIso: string;
}): RenderedEmailTemplate {
  const subject = 'MeetUp Email Delivery Diagnostics Test';
  const html = renderMeetUpEmailLayout({
    preheader: 'Verification test message sent from MeetUp server-side Resend integration.',
    badgeText: input.testingDomain ? 'Resend Testing Mode' : 'Production Sender',
    badgeTone: input.testingDomain ? 'amber' : 'emerald',
    heading: 'MeetUp Email Configuration Test',
    introHtml: `<p style="margin: 0;">This diagnostic email confirms that MeetUp's backend Resend integration accepted a send request.</p>`,
    detailsRows: [
      { label: 'Configured Sender', value: input.senderAddress },
      {
        label: 'Environment Mode',
        value: input.testingDomain
          ? 'Development / Testing (onboarding@resend.dev)'
          : 'Custom Domain Sender',
      },
      { label: 'Triggered By', value: input.triggeredByEmail },
      { label: 'Requested At (UTC)', value: input.sentAtIso },
    ],
    bodyNoteHtml: input.testingDomain
      ? '<p style="margin: 0;"><strong>Note:</strong> Because Resend is currently using <code style="font-family: monospace;">onboarding@resend.dev</code>, emails can only be sent to your verified Resend account email. Verify a custom domain in Resend before enabling email delivery to all MeetUp users.</p>'
      : '<p style="margin: 0;">Ensure Resend webhooks are connected to <code style="font-family: monospace;">/api/webhooks/resend</code> so delivery, bounce, and suppression events update automatically.</p>',
    ctaLabel: 'Open MeetUp',
    ctaUrl: `${MEETUP_SITE_URL}/`,
    footerReason: 'Sent from the MeetUp Administrator Email Testing Console.',
  });

  const textLines = [
    'MeetUp Email Delivery Diagnostics Test',
    '',
    'This diagnostic email confirms that MeetUp accepted a send request via Resend.',
    `Configured Sender: ${input.senderAddress}`,
    `Mode: ${input.testingDomain ? 'Testing (onboarding@resend.dev)' : 'Custom Domain Sender'}`,
    `Triggered By: ${input.triggeredByEmail}`,
    `Requested At (UTC): ${input.sentAtIso}`,
    input.testingDomain
      ? 'Note: Testing sender onboarding@resend.dev only sends to permitted Resend account recipients. A verified custom domain is required for production delivery.'
      : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildContactInquiryTemplate(input: {
  referenceId: string;
  senderName: string;
  senderEmail: string;
  topic: string;
  message: string;
}): RenderedEmailTemplate {
  const cleanTopic = sanitizeHeaderText(input.topic, 80) || 'General Question';
  const cleanName = sanitizeHeaderText(input.senderName, 80) || 'Visitor';
  const cleanEmail = sanitizeHeaderText(input.senderEmail, 120);
  const cleanRef = sanitizeHeaderText(input.referenceId, 40);
  const cleanMessage = input.message.trim().slice(0, 2000);

  const subject = `[MeetUp Contact ${cleanRef}] ${cleanTopic}`;
  const html = renderMeetUpEmailLayout({
    preheader: `New contact message from ${cleanName} (${cleanTopic}).`,
    badgeText: 'Contact Inquiry',
    badgeTone: 'blue',
    heading: `New MeetUp Contact Message (${cleanRef})`,
    introHtml: `<p style="margin: 0;">A visitor submitted an inquiry on the MeetUp contact page.</p>`,
    detailsRows: [
      { label: 'Reference ID', value: cleanRef, monospace: true },
      { label: 'Topic', value: cleanTopic },
      { label: 'Name', value: cleanName },
      { label: 'Reply Email', value: cleanEmail },
    ],
    bodyNoteHtml: `<div style="padding: 14px 16px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0; white-space: pre-wrap; color: #0f172a;">${escapeHtml(cleanMessage)}</div>`,
    footerReason: 'Sent internally to the MeetUp support inbox from the public /contact form.',
  });

  const textLines = [
    `New MeetUp Contact Message (${cleanRef})`,
    `Topic: ${cleanTopic}`,
    `Name: ${cleanName}`,
    `Reply Email: ${cleanEmail}`,
    '',
    cleanMessage,
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

export function buildFeedbackReceivedTemplate(input: {
  referenceId: string;
  userName: string;
  categoryLabel: string;
  title: string;
  feedbackUrl?: string;
}): RenderedEmailTemplate {
  const cleanRef = sanitizeHeaderText(input.referenceId, 40);
  const cleanName = sanitizeHeaderText(input.userName, 80) || 'there';
  const cleanCategory = sanitizeHeaderText(input.categoryLabel, 60) || 'General Feedback';
  const cleanTitle = sanitizeHeaderText(input.title, 140) || 'Your MeetUp Feedback';
  const safeUrl =
    (input.feedbackUrl ? sanitizeHttpUrl(input.feedbackUrl) : null) ||
    `${MEETUP_SITE_URL}/feedback`;

  const subject = `MeetUp Feedback Received (${cleanRef}): ${cleanTitle}`;
  const html = renderMeetUpEmailLayout({
    preheader: `Thanks for sharing feedback with MeetUp. Reference ID: ${cleanRef}.`,
    badgeText: 'Feedback Received',
    badgeTone: 'emerald',
    heading: 'Thank you for your feedback',
    introHtml: `<p style="margin: 0;">Hi ${escapeHtml(cleanName)}, we received your submission in the <strong>MeetUp Feedback Center</strong>. Our team reviews every report and suggestion carefully.</p>`,
    detailsRows: [
      { label: 'Reference ID', value: cleanRef, monospace: true },
      { label: 'Category', value: cleanCategory },
      { label: 'Subject', value: cleanTitle },
      { label: 'Current Status', value: 'Submitted' },
    ],
    ctaLabel: 'Open Feedback Center',
    ctaUrl: safeUrl,
    footerReason: 'You received this confirmation because you submitted feedback on MeetUp.',
  });

  const textLines = [
    `MeetUp Feedback Received (${cleanRef})`,
    '',
    `Hi ${cleanName},`,
    'Thank you for sharing feedback with MeetUp.',
    `Reference ID: ${cleanRef}`,
    `Category: ${cleanCategory}`,
    `Subject: ${cleanTitle}`,
    'Status: Submitted',
    safeUrl ? `View Feedback Center: ${safeUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildFeedbackStatusUpdateTemplate(input: {
  referenceId: string;
  userName: string;
  title: string;
  statusLabel: string;
  adminResponse?: string | null;
  feedbackUrl?: string;
}): RenderedEmailTemplate {
  const cleanRef = sanitizeHeaderText(input.referenceId, 40);
  const cleanName = sanitizeHeaderText(input.userName, 80) || 'there';
  const cleanTitle = sanitizeHeaderText(input.title, 140) || 'Your MeetUp Feedback';
  const cleanStatus = sanitizeHeaderText(input.statusLabel, 40) || 'Under Review';
  const cleanReply = input.adminResponse?.trim().slice(0, 1500) || '';
  const safeUrl =
    (input.feedbackUrl ? sanitizeHttpUrl(input.feedbackUrl) : null) ||
    `${MEETUP_SITE_URL}/feedback`;

  const subject = `MeetUp Feedback Update (${cleanRef}): ${cleanStatus}`;
  const html = renderMeetUpEmailLayout({
    preheader: `Your MeetUp feedback (${cleanRef}) status is now ${cleanStatus}.`,
    badgeText: cleanStatus,
    badgeTone: cleanStatus === 'Resolved' ? 'emerald' : 'blue',
    heading: `Update on your feedback (${cleanRef})`,
    introHtml: `<p style="margin: 0;">Hi ${escapeHtml(cleanName)}, there is an update on your submission to the <strong>MeetUp Feedback Center</strong>.</p>`,
    detailsRows: [
      { label: 'Reference ID', value: cleanRef, monospace: true },
      { label: 'Subject', value: cleanTitle },
      { label: 'Updated Status', value: cleanStatus },
    ],
    bodyNoteHtml: cleanReply
      ? `<div style="padding: 14px 16px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0; white-space: pre-wrap; color: #0f172a;"><strong>MeetUp Team Response:</strong><br/>${escapeHtml(cleanReply)}</div>`
      : undefined,
    ctaLabel: 'View in MeetUp',
    ctaUrl: safeUrl,
    footerReason: 'You received this update because you submitted feedback on MeetUp.',
  });

  const textLines = [
    `MeetUp Feedback Update (${cleanRef})`,
    '',
    `Hi ${cleanName},`,
    `Your MeetUp feedback "${cleanTitle}" is now marked as: ${cleanStatus}.`,
    cleanReply ? `\nMeetUp Team Response:\n${cleanReply}` : '',
    safeUrl ? `\nView in MeetUp: ${safeUrl}` : '',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join('\n') };
}

export function buildVerificationOtpEmailTemplate(input: {
  recipientName: string;
  code: string;
  purpose: 'email' | 'phone';
  targetLabel: string;
  expiresMinutes: number;
}): RenderedEmailTemplate {
  const cleanName = sanitizeHeaderText(input.recipientName, 80) || 'there';
  const cleanCode = input.code.replace(/\D/g, '').slice(0, 6);
  const cleanTarget = sanitizeHeaderText(input.targetLabel, 120);
  const isEmail = input.purpose === 'email';

  const subject = isEmail
    ? `Your MeetUp email verification code: ${cleanCode}`
    : `Your MeetUp phone confirmation code: ${cleanCode}`;

  const heading = isEmail
    ? 'Verify your email address'
    : 'Confirm your phone number';

  const introHtml = isEmail
    ? `<p style="margin: 0;">Hi ${escapeHtml(cleanName)}, enter the 6-digit verification code below in MeetUp Profile Settings to verify your email address.</p>`
    : `<p style="margin: 0;">Hi ${escapeHtml(cleanName)}, enter the 6-digit verification code below in MeetUp Profile Settings to confirm and save your phone number (<strong>${escapeHtml(cleanTarget)}</strong>).</p>`;

  const codeBoxHtml = `
    <div style="margin: 18px 0; padding: 18px 20px; border-radius: 14px; background: #eff6ff; border: 1px solid #bfdbfe; text-align: center;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #1d4ed8; margin-bottom: 6px;">
        One-Time Verification Code
      </div>
      <div style="font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 800; letter-spacing: 0.24em; color: #0f172a;">
        ${escapeHtml(cleanCode)}
      </div>
      <div style="font-size: 12px; color: #475569; margin-top: 8px;">
        Expires in ${input.expiresMinutes} minutes &middot; Single use only
      </div>
    </div>`;

  const html = renderMeetUpEmailLayout({
    preheader: `Your MeetUp verification code is ${cleanCode}. It expires in ${input.expiresMinutes} minutes.`,
    badgeText: isEmail ? 'Email Verification' : 'Phone Confirmation',
    badgeTone: 'blue',
    heading,
    introHtml,
    detailsRows: [
      { label: isEmail ? 'Email Address' : 'Phone Number', value: cleanTarget, monospace: !isEmail },
      { label: 'Code Validity', value: `${input.expiresMinutes} minutes` },
    ],
    bodyNoteHtml: codeBoxHtml,
    secondaryNote:
      'If you did not request this verification code, you can safely ignore this message. Never share your OTP code with anyone.',
    footerReason: 'Sent by MeetUp Account Security for profile verification.',
  });

  const textLines = [
    subject,
    '',
    `Hi ${cleanName},`,
    isEmail
      ? `Use this 6-digit code to verify your MeetUp email address (${cleanTarget}):`
      : `Use this 6-digit code to confirm and save your MeetUp phone number (${cleanTarget}):`,
    '',
    `Verification Code: ${cleanCode}`,
    `Valid for: ${input.expiresMinutes} minutes (single use only)`,
    '',
    'If you did not request this code, please ignore this email.',
    '',
    `MeetUp — ${MEETUP_SITE_URL}/`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

