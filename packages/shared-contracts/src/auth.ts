import { z } from 'zod'

// Creation only. Existing accounts must still be able to log in and recover.
// Mirror the Supabase Before User Created hook, including its ban on +tags.
const signupDomains = new Set(['gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com'])

export function allowsSignupEmail(email: string): boolean {
  const parts = email.trim().split('@')
  const [local, domain] = parts
  return parts.length === 2 && !!local && !!domain &&
    /^[A-Za-z0-9_'-]+(?:\.[A-Za-z0-9_'-]+)*$/.test(local) &&
    /^[A-Za-z.]+$/.test(domain) && signupDomains.has(domain.toLowerCase())
}

/**
 * Auth-only integration with Supabase. Chat/session data stays in local SQLite;
 * this schema only ever carries a signed-in user's public profile plus session
 * lifecycle state. No access/refresh tokens are ever sent to the renderer.
 */

export const authUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  avatarUrl: z.string().min(1).nullable()
})

/**
 * Why the user is looking at the sign-in screen, when something outside the
 * form put them there: a browser round-trip or an email link finished (or
 * failed), or a saved session was rejected by the server. The renderer maps
 * each code to its own localized, SXCLAW-branded sentence; no server text is
 * ever shown verbatim.
 */
export const authNoticeSchema = z.enum([
  'email-confirmed',
  'password-updated',
  'link-expired',
  'link-invalid',
  'google-cancelled',
  'google-failed',
  'signup-email-restricted',
  'session-expired'
])

export const authStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('signed-out'), notice: authNoticeSchema.optional() }),
  z.object({ state: z.literal('connecting') }),
  z.object({ state: z.literal('signed-in'), user: authUserSchema })
])

export const authStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: authStatusSchema }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1), message: z.string().min(1) })
  })
])

/**
 * Email/password credentials for sign-in and sign-up. Validated at the IPC
 * boundary (preload) so a malformed payload never reaches the network call.
 * The password is only ever forwarded to Supabase over HTTPS from the main
 * process — it is never persisted, logged, or sent back to the renderer.
 */
export const authCredentialsSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
  username: z.string().trim().min(1).max(80).optional(),
  signupMethod: z.enum(['link', 'code']).optional()
})

/**
 * Result of a password sign-in/sign-up. Carries the new auth status on success,
 * or a user-presentable error code + message on failure (e.g. bad credentials,
 * email already registered, or "check your inbox to confirm"). Distinct from
 * authStatusResultSchema because these flows must surface *why* they failed to
 * the sign-in form, not just flip back to signed-out.
 */
export const authPasswordResultSchema = z.discriminatedUnion('ok', [
  // Success. `notice` is present when a sign-up completed but still needs email
  // confirmation before a session exists (data stays signed-out and the form
  // shows a "check your inbox" message); absent when the user is now signed in.
  z.object({
    ok: z.literal(true),
    data: authStatusSchema,
    notice: z.string().min(1).optional()
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1), message: z.string().min(1) })
  })
])

/**
 * A single email address for the email-only auth actions (resend confirmation,
 * password-reset request, change email). Same bounds as the credentials email.
 */
export const authEmailInputSchema = z.object({
  email: z.string().trim().email().max(320)
}).strict()

/**
 * A one-time code the user typed from a Supabase auth email, with the address it
 * was sent to. Supabase issues 6–10 digit numeric codes; the app verifies them
 * straight against the Auth REST API, so this flow never depends on the hosted
 * sign-in website being reachable. `token` is validated here so a malformed code
 * never reaches the network call.
 */
export const authOtpVerifySchema = z.object({
  email: z.string().trim().email().max(320),
  token: z.string().trim().regex(/^\d{6,10}$/u, 'Enter the numeric code from your email.')
}).strict()

/**
 * Finishing a password reset from a code: the recovery code, the address it was
 * sent to, and the new password (same bounds as sign-in). The password is only
 * ever forwarded to Supabase over HTTPS from the main process.
 */
export const authPasswordResetConfirmSchema = z.object({
  email: z.string().trim().email().max(320),
  token: z.string().trim().regex(/^\d{6,10}$/u, 'Enter the numeric code from your email.'),
  password: z.string().min(8).max(128)
}).strict()

/**
 * Result of an email-only auth action. Success says nothing about whether the
 * address has an account (resend and reset deliberately answer the same way
 * either way, so the form cannot be used to discover accounts). A change-email
 * success carries the address now awaiting confirmation. Failures carry a
 * stable `code` the renderer localizes (e.g. `rate-limited`, `email-in-use`).
 */
export const authActionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), pendingEmail: z.string().min(1).optional() }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1), message: z.string().min(1) })
  })
])

/**
 * The interest areas offered during onboarding. Kept as a closed enum so the
 * UI, storage, and any future personalization all agree on the exact set. This
 * is a local personalization signal only — it never leaves the device.
 */
export const profileInterestSchema = z.enum([
  'coding',
  'ai',
  'apis',
  'automation',
  'design',
  'research',
  'writing',
  'data',
  'business',
  'other'
])

/**
 * The accent palette a user picks to theme SXCLAW. Each id maps to a curated
 * Aperture-tuned hue family in the renderer's CSS (`:root[data-accent="…"]`);
 * `volt` is the default blue the app ships with. Kept a closed enum so storage,
 * the picker UI, and the CSS all agree on the exact set. Local personalization
 * only — it never leaves the device.
 */
export const profileAccentSchema = z.enum([
  'volt',
  'iris',
  'aurora',
  'cyan',
  'ember',
  'rose',
  'slate'
])

/**
 * A user's local profile, captured at sign-up and editable later. This is
 * stored in local SQLite keyed to the signed-in account and is NEVER sent to
 * Supabase or any server — it is purely on-device personalization. The date of
 * birth is a plain `YYYY-MM-DD` string (no time, no timezone) so it round-trips
 * without drift; age is always derived, never stored.
 *
 * `onboardingComplete` is the single source of truth for whether the one-time
 * "tell us about yourself" step still needs to run after a first sign-in.
 *
 * `accent` defaults to `volt` so profiles written before the appearance feature
 * existed migrate transparently on their next read (the default is applied by
 * the parse, so no stored row ever fails validation for lacking the field).
 */
export const userProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u, 'Date of birth must be YYYY-MM-DD.')
    .nullable(),
  interests: z.array(profileInterestSchema).max(10),
  headline: z.string().trim().max(120).nullable(),
  accent: profileAccentSchema.default('volt'),
  onboardingComplete: z.boolean()
})

/** Partial update to a profile; every field optional, same validation rules. */
export const userProfilePatchSchema = z
  .object({
    expectedUserId: z.string().min(1).nullable(),
    displayName: z.string().trim().min(1).max(80),
    dateOfBirth: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/u, 'Date of birth must be YYYY-MM-DD.')
      .nullable(),
    interests: z.array(profileInterestSchema).max(10),
    headline: z.string().trim().max(120).nullable(),
    accent: profileAccentSchema,
    onboardingComplete: z.boolean()
  })
  .partial()
  .strict()

export const userProfileResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: userProfileSchema, ownerId: z.string().min(1).nullable().optional(), offerSetup: z.boolean().optional() }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string().min(1), message: z.string().min(1) })
  })
])

export type AuthUser = z.infer<typeof authUserSchema>
export type AuthStatus = z.infer<typeof authStatusSchema>
export type AuthStatusResult = z.infer<typeof authStatusResultSchema>
export type AuthCredentials = z.infer<typeof authCredentialsSchema>
export type AuthPasswordResult = z.infer<typeof authPasswordResultSchema>
export type AuthNotice = z.infer<typeof authNoticeSchema>
export type AuthEmailInput = z.infer<typeof authEmailInputSchema>
export type AuthOtpVerifyInput = z.infer<typeof authOtpVerifySchema>
export type AuthPasswordResetConfirmInput = z.infer<typeof authPasswordResetConfirmSchema>
export type AuthActionResult = z.infer<typeof authActionResultSchema>
export type ProfileInterest = z.infer<typeof profileInterestSchema>
export type ProfileAccent = z.infer<typeof profileAccentSchema>
export type UserProfile = z.infer<typeof userProfileSchema>
export type UserProfilePatch = z.infer<typeof userProfilePatchSchema>
export type UserProfileResult = z.infer<typeof userProfileResultSchema>
