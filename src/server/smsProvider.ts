/**
 * Provider-independent SMS verification interface.
 *
 * MeetUp intentionally operates without mandatory paid SMS services (such as Twilio).
 * When no SMS provider is registered, phone numbers can still be validated and saved
 * on user profiles in an Unverified state, while SMS OTP dispatch reports cleanly that
 * SMS verification is temporarily unavailable—never generating fake OTPs or simulating
 * SMS delivery.
 */

export interface SmsSendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
}

export interface SmsVerificationProvider {
  readonly name: string;
  isConfigured(): boolean;
  sendOtpSms(input: {
    toPhoneE164: string;
    code: string;
    expiresMinutes: number;
  }): Promise<SmsSendResult>;
}

export interface SmsProviderStatus {
  configured: boolean;
  providerName: string | null;
}

let activeSmsProvider: SmsVerificationProvider | null = null;

/**
 * Registers an authorized SMS provider implementation at application startup.
 * Pass `null` to clear any registered provider.
 */
export function registerSmsVerificationProvider(
  provider: SmsVerificationProvider | null
): void {
  activeSmsProvider = provider;
}

/**
 * Returns the currently active, properly configured SMS provider, or `null`
 * when SMS delivery is not configured.
 */
export function getActiveSmsProvider(): SmsVerificationProvider | null {
  if (!activeSmsProvider) return null;
  try {
    return activeSmsProvider.isConfigured() ? activeSmsProvider : null;
  } catch {
    return null;
  }
}

/**
 * Safe status summary exposed to authenticated verification status endpoints.
 */
export function getSmsProviderStatus(): SmsProviderStatus {
  const provider = getActiveSmsProvider();
  return {
    configured: Boolean(provider),
    providerName: provider ? provider.name : null,
  };
}
