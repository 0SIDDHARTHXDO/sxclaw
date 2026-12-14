import type { AuthNotice } from '@openassist/shared-contracts'
import type { en } from './locales/en'

type LocaleKey = keyof typeof en
type LocalizedText = Record<LocaleKey, string>

/**
 * Stable auth error codes from the main process → the localized sentence the
 * user sees. The main process never sends Supabase's raw text for these, and
 * the renderer never shows it: every known failure reads as SXCLAW, in the
 * user's language.
 */
const ERROR_KEYS: Readonly<Record<string, LocaleKey>> = {
  'invalid-credentials': 'authErrInvalidCredentials',
  'email-not-confirmed': 'authErrEmailNotConfirmed',
  'rate-limited': 'authErrRateLimited',
  'weak-password': 'authErrWeakPassword',
  'invalid-otp': 'authErrInvalidOtp',
  'otp-expired': 'authErrOtpExpired',
  'email-in-use': 'authErrEmailInUse',
  'invalid-email': 'authInvalidEmail',
  'signup-email-restricted': 'authSignupEmailRestricted',
  'same-email': 'authErrSameEmail',
  'email-not-allowed': 'authErrEmailNotAllowed',
  'email-send-failed': 'authErrEmailSend',
  'signup-disabled': 'authErrSignupDisabled',
  'invalid-api-key': 'authErrInvalidApiKey',
  'session-expired': 'authErrSessionExpired',
  'not-signed-in': 'authErrNotSignedIn',
  'reset-unavailable': 'authErrResetUnavailable',
  'network': 'authErrNetwork',
  'not-configured': 'authErrNotConfigured',
  'invalid-input': 'authPasswordMin'
}

/** Localized text for an auth failure; unknown codes get the generic sentence. */
export function authErrorText(code: string, text: LocalizedText): string {
  const key = ERROR_KEYS[code]
  return key === undefined ? text.authGenericError : text[key]
}

/** Whether a failure means the address still needs its confirmation email. */
export function needsEmailConfirmation(code: string): boolean {
  return code === 'email-not-confirmed'
}

/** Whether Supabase asked us to slow down (start the resend cooldown). */
export function isRateLimited(code: string): boolean {
  return code === 'rate-limited'
}

const NOTICE_KEYS: Readonly<Record<AuthNotice, LocaleKey>> = {
  'email-confirmed': 'authNoticeEmailConfirmed',
  'password-updated': 'authNoticePasswordUpdated',
  'link-expired': 'authNoticeLinkExpired',
  'link-invalid': 'authNoticeLinkInvalid',
  'google-cancelled': 'authNoticeGoogleCancelled',
  'google-failed': 'authNoticeGoogleFailed',
  'signup-email-restricted': 'authSignupEmailRestricted',
  'session-expired': 'authErrSessionExpired'
}

/** How a notice should look: good news, a neutral heads-up, or a problem. */
export type NoticeTone = 'success' | 'info' | 'warning'

const NOTICE_TONES: Readonly<Record<AuthNotice, NoticeTone>> = {
  'email-confirmed': 'success',
  'password-updated': 'success',
  'link-expired': 'warning',
  'link-invalid': 'warning',
  'google-cancelled': 'info',
  'google-failed': 'warning',
  'signup-email-restricted': 'warning',
  'session-expired': 'warning'
}

export function authNoticeText(notice: AuthNotice, text: LocalizedText): string {
  return text[NOTICE_KEYS[notice]]
}

export function authNoticeTone(notice: AuthNotice): NoticeTone {
  return NOTICE_TONES[notice]
}

/** Seconds a user waits between auth emails — Supabase's own per-address minimum. */
export const EMAIL_RESEND_COOLDOWN_SECONDS = 60
