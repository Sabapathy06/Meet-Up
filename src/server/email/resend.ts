import { Resend } from 'resend';

export const OFFICIAL_SENDER_DISPLAY_NAME = 'MeetUp';
export const DEFAULT_TESTING_FROM_EMAIL = `${OFFICIAL_SENDER_DISPLAY_NAME} <onboarding@resend.dev>`;
export const FOUNDER_NAME = 'Sabapathy S S';
export const FOUNDER_EMAIL = 'sabapathysiva2006@gmail.com';
const DEFAULT_OWNER_ADMIN_EMAIL = FOUNDER_EMAIL;

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export type ResendErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'UNVERIFIED_DOMAIN'
  | 'INVALID_SENDER'
  | 'INVALID_RECIPIENT'
  | 'API_PERMISSION_DENIED'
  | 'RECIPIENT_SUPPRESSED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'TEMPORARY_PROVIDER_FAILURE'
  | 'PROVIDER_ERROR'
  | 'SERVICE_UNAVAILABLE';

export interface ParsedSenderAddress {
  valid: boolean;
  formatted: string;
  displayName: string;
  email: string;
  domain: string;
  isTestingDomain: boolean;
  error?: string;
}

export interface ResendConfigSummary {
  configured: boolean;
  apiKeyFormatValid: boolean;
  fromAddress: string;
  senderEmail: string;
  senderDomain: string;
  senderValid: boolean;
  testingDomain: boolean;
  productionReady: boolean;
  webhookSecretConfigured: boolean;
  mode: 'unconfigured' | 'testing' | 'production';
  issues: string[];
}

export interface ClassifiedResendError {
  code: ResendErrorCode;
  message: string;
  providerMessage: string;
  retryable: boolean;
  httpStatus?: number;
  testingDomainRestricted: boolean;
}

export function isValidEmailAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\r\n<>]/.test(trimmed)) return false;
  return EMAIL_RE.test(trimmed);
}

export function normalizeEmailAddress(value: string): string {
  return value.trim().toLowerCase();
}

export function maskEmailAddress(email: string): string {
  const clean = email.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function parseSenderAddress(raw?: string | null): ParsedSenderAddress {
  const candidate = (raw || '').trim() || DEFAULT_TESTING_FROM_EMAIL;
  if (/[\r\n]/.test(candidate)) {
    return {
      valid: false,
      formatted: candidate,
      displayName: '',
      email: '',
      domain: '',
      isTestingDomain: false,
      error: 'Sender address contains invalid line-break characters.',
    };
  }

  let displayName = '';
  let emailPart = candidate;

  const angleMatch = candidate.match(/^(.*)<([^<>]+)>$/);
  if (angleMatch) {
    displayName = angleMatch[1].trim().replace(/^["']|["']$/g, '');
    emailPart = angleMatch[2].trim();
  }

  if (!isValidEmailAddress(emailPart)) {
    return {
      valid: false,
      formatted: candidate,
      displayName,
      email: emailPart,
      domain: '',
      isTestingDomain: false,
      error: `RESEND_FROM_EMAIL ("${candidate}") is not a valid sender address. Expected "MeetUp <onboarding@resend.dev>" or "MeetUp <notifications@yourdomain.com>".`,
    };
  }

  const normalizedEmail = emailPart.toLowerCase();
  const domain = normalizedEmail.split('@')[1] || '';
  const isTestingDomain = domain === 'resend.dev' || domain.endsWith('.resend.dev');
  // Always enforce the official "MeetUp" sender display name while preserving the configured address
  const officialDisplayName = OFFICIAL_SENDER_DISPLAY_NAME;
  const formatted = `${officialDisplayName} <${normalizedEmail}>`;

  return {
    valid: true,
    formatted,
    displayName: officialDisplayName,
    email: normalizedEmail,
    domain,
    isTestingDomain,
  };
}

export function getResendApiKey(override?: string): string {
  const raw = override !== undefined ? override : process.env.RESEND_API_KEY || '';
  return raw.trim();
}

export function getResendFromEmail(override?: string): string {
  const raw = override !== undefined ? override : process.env.RESEND_FROM_EMAIL || '';
  return raw.trim() || DEFAULT_TESTING_FROM_EMAIL;
}

export function getResendWebhookSecret(override?: string): string {
  const raw = override !== undefined ? override : process.env.RESEND_WEBHOOK_SECRET || '';
  return raw.trim();
}

export function getResendConfigSummary(overrides?: {
  apiKey?: string;
  fromEmail?: string;
  webhookSecret?: string;
}): ResendConfigSummary {
  const apiKey = getResendApiKey(overrides?.apiKey);
  const configured = apiKey.length > 0;
  const apiKeyFormatValid = configured && /^re_[a-zA-Z0-9_-]{8,}$/.test(apiKey);
  const parsedFrom = parseSenderAddress(getResendFromEmail(overrides?.fromEmail));
  const webhookSecretConfigured = getResendWebhookSecret(overrides?.webhookSecret).length > 0;

  const issues: string[] = [];
  if (!configured) {
    issues.push('RESEND_API_KEY is not configured in server environment variables.');
  } else if (!apiKeyFormatValid) {
    issues.push('RESEND_API_KEY does not match the expected Resend key prefix (re_...).');
  }
  if (!parsedFrom.valid && parsedFrom.error) {
    issues.push(parsedFrom.error);
  }
  if (parsedFrom.valid && parsedFrom.isTestingDomain) {
    issues.push(
      'Using Resend testing sender (onboarding@resend.dev). Resend only allows sending to your own verified Resend account email until a custom domain is verified.'
    );
  }
  if (parsedFrom.valid && parsedFrom.domain === 'meet-up.ai.studio') {
    issues.push(
      'meet-up.ai.studio is not automatically verified for email sending in Resend. Verify a custom domain you control or use onboarding@resend.dev for permitted testing.'
    );
  }
  if (!webhookSecretConfigured) {
    issues.push(
      'RESEND_WEBHOOK_SECRET is not set. Configure a Resend webhook signing secret to track delivered, delayed, bounced, and suppressed statuses automatically.'
    );
  }

  const mode: ResendConfigSummary['mode'] = !configured
    ? 'unconfigured'
    : parsedFrom.isTestingDomain
      ? 'testing'
      : 'production';

  const productionReady =
    configured &&
    apiKeyFormatValid &&
    parsedFrom.valid &&
    !parsedFrom.isTestingDomain &&
    parsedFrom.domain !== 'meet-up.ai.studio';

  return {
    configured,
    apiKeyFormatValid,
    fromAddress: parsedFrom.formatted,
    senderEmail: parsedFrom.email,
    senderDomain: parsedFrom.domain,
    senderValid: parsedFrom.valid,
    testingDomain: parsedFrom.isTestingDomain,
    productionReady,
    webhookSecretConfigured,
    mode,
    issues,
  };
}

export function createResendClient(apiKeyOverride?: string): Resend {
  const apiKey = getResendApiKey(apiKeyOverride);
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is missing from server configuration.');
  }
  return new Resend(apiKey);
}

export function classifyResendError(
  rawError: unknown,
  senderAddress?: string
): ClassifiedResendError {
  const parsedSender = parseSenderAddress(senderAddress || getResendFromEmail());
  const errObj =
    rawError && typeof rawError === 'object'
      ? (rawError as {
          name?: string;
          message?: string;
          statusCode?: number;
          status?: number;
          code?: string;
        })
      : null;

  const providerMessage =
    (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
    (typeof rawError === 'string' && rawError.trim()) ||
    'Unknown email provider error.';
  const statusCode =
    typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj?.status === 'number'
        ? errObj.status
        : undefined;
  const errName = (errObj?.name || '').toLowerCase();
  const lowerMsg = providerMessage.toLowerCase();

  // Timeout or transient network failure
  if (
    errName === 'aborterror' ||
    /timeout|timed out|etimedout|econnreset|enotfound|eai_again|fetch failed|network/i.test(
      lowerMsg
    )
  ) {
    return {
      code: 'TEMPORARY_PROVIDER_FAILURE',
      message: 'Email provider did not respond in time. Please try again shortly.',
      providerMessage,
      retryable: true,
      httpStatus: statusCode || 504,
      testingDomainRestricted: false,
    };
  }

  // Missing API key
  if (lowerMsg.includes('missing api key') || lowerMsg.includes('resend_api_key is missing')) {
    return {
      code: 'MISSING_API_KEY',
      message: 'Email delivery is not configured: RESEND_API_KEY is missing on the server.',
      providerMessage,
      retryable: false,
      httpStatus: 503,
      testingDomainRestricted: false,
    };
  }

  // Invalid API key
  if (
    statusCode === 401 ||
    errName === 'invalid_api_key' ||
    /api key is invalid|invalid api key|unauthorized/i.test(lowerMsg)
  ) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Resend rejected the server API key. Verify RESEND_API_KEY in server secrets and ensure it has Sending access.',
      providerMessage,
      retryable: false,
      httpStatus: 401,
      testingDomainRestricted: false,
    };
  }

  // Testing domain / unverified sender domain
  if (
    /only send testing emails to your own email address|verify a domain|domain is not verified|not verified/i.test(
      lowerMsg
    )
  ) {
    const isTesting =
      parsedSender.isTestingDomain || /testing emails|onboarding@resend\.dev/i.test(lowerMsg);
    return {
      code: 'UNVERIFIED_DOMAIN',
      message: isTesting
        ? 'Resend testing sender (onboarding@resend.dev) can only deliver to your own verified Resend account email. Verify a custom domain in Resend to send emails to external recipients.'
        : `The sending domain "${parsedSender.domain || 'configured domain'}" is not verified in Resend. Verify the domain and DNS records in your Resend dashboard before sending.`,
      providerMessage,
      retryable: false,
      httpStatus: statusCode || 403,
      testingDomainRestricted: isTesting,
    };
  }

  // API key permission denied
  if (
    statusCode === 403 ||
    /restricted to only send|permission|forbidden|not authorized/i.test(lowerMsg)
  ) {
    return {
      code: 'API_PERMISSION_DENIED',
      message:
        'The configured Resend API key lacks permission to send from this address. Check the key scope in Resend.',
      providerMessage,
      retryable: false,
      httpStatus: 403,
      testingDomainRestricted: parsedSender.isTestingDomain,
    };
  }

  // Suppressed recipient
  if (/suppress|bounced|complained|unsubscribed|blocklist/i.test(lowerMsg)) {
    return {
      code: 'RECIPIENT_SUPPRESSED',
      message:
        'This recipient address is currently suppressed by the email provider (previous bounce or complaint).',
      providerMessage,
      retryable: false,
      httpStatus: statusCode || 422,
      testingDomainRestricted: false,
    };
  }

  // Invalid sender
  if (/invalid.*`?from`?|from.*address|sender.*invalid/i.test(lowerMsg)) {
    return {
      code: 'INVALID_SENDER',
      message:
        'The configured RESEND_FROM_EMAIL sender address is invalid. Update RESEND_FROM_EMAIL to a valid format.',
      providerMessage,
      retryable: false,
      httpStatus: statusCode || 422,
      testingDomainRestricted: false,
    };
  }

  // Invalid recipient
  if (/invalid.*`?to`?|recipient.*invalid|invalid email/i.test(lowerMsg)) {
    return {
      code: 'INVALID_RECIPIENT',
      message: 'The recipient email address is invalid. Check the address and try again.',
      providerMessage,
      retryable: false,
      httpStatus: statusCode || 400,
      testingDomainRestricted: false,
    };
  }

  // Rate limit exceeded
  if (
    statusCode === 429 ||
    errName === 'rate_limit_exceeded' ||
    /rate limit|too many requests|quota/i.test(lowerMsg)
  ) {
    return {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Resend rate limit reached. Please wait a moment and try again.',
      providerMessage,
      retryable: true,
      httpStatus: 429,
      testingDomainRestricted: false,
    };
  }

  // Server 5xx temporary provider failures
  if (statusCode !== undefined && statusCode >= 500) {
    return {
      code: 'TEMPORARY_PROVIDER_FAILURE',
      message: 'Resend is experiencing a temporary service issue. Please try again shortly.',
      providerMessage,
      retryable: true,
      httpStatus: statusCode,
      testingDomainRestricted: false,
    };
  }

  return {
    code: 'PROVIDER_ERROR',
    message: `Email provider rejected the request: ${providerMessage.slice(0, 220)}`,
    providerMessage,
    retryable: false,
    httpStatus: statusCode || 400,
    testingDomainRestricted: parsedSender.isTestingDomain,
  };
}

export interface VerifiedResendWebhookEvent {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    subject?: string;
    bounce?: { message?: string; type?: string; subType?: string };
    suppressed?: { message?: string; type?: string };
    failed?: { reason?: string };
    [key: string]: unknown;
  };
}

export function verifyResendWebhookSignature(
  rawBody: string,
  headers: {
    id?: string;
    timestamp?: string;
    signature?: string;
  },
  secretOverride?: string
):
  | { configured: false }
  | { configured: true; valid: false; reason: string }
  | { configured: true; valid: true; event: VerifiedResendWebhookEvent } {
  const webhookSecret = getResendWebhookSecret(secretOverride);
  if (!webhookSecret) {
    return { configured: false };
  }

  const id = (headers.id || '').trim();
  const timestamp = (headers.timestamp || '').trim();
  const signature = (headers.signature || '').trim();

  if (!id || !timestamp || !signature) {
    return {
      configured: true,
      valid: false,
      reason: 'Missing required Svix/Resend webhook signature headers.',
    };
  }

  try {
    // Resend SDK webhooks.verify validates HMAC signature + timestamp tolerance without making network calls
    const verifier = new Resend(getResendApiKey() || 're_webhook_verifier_placeholder');
    const event = verifier.webhooks.verify({
      payload: rawBody,
      headers: { id, timestamp, signature },
      webhookSecret,
    }) as unknown as VerifiedResendWebhookEvent;

    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      return {
        configured: true,
        valid: false,
        reason: 'Verified webhook payload had an unexpected structure.',
      };
    }

    return {
      configured: true,
      valid: true,
      event,
    };
  } catch (error) {
    return {
      configured: true,
      valid: false,
      reason: error instanceof Error ? error.message : 'Invalid webhook signature.',
    };
  }
}

export function getAuthorizedAdminEmails(): string[] {
  const envRaw = process.env.ADMIN_EMAILS || '';
  const configured = envRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => isValidEmailAddress(e));
  return Array.from(new Set([DEFAULT_OWNER_ADMIN_EMAIL.toLowerCase(), ...configured]));
}

export function isFounderEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === FOUNDER_EMAIL.toLowerCase();
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return getAuthorizedAdminEmails().includes(normalized);
}

export function getSupportInboxEmail(): string | null {
  const candidate = (process.env.SUPPORT_EMAIL || '').trim();
  if (isValidEmailAddress(candidate)) return candidate.toLowerCase();
  const admins = getAuthorizedAdminEmails();
  return admins[0] || null;
}
