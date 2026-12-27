import { randomBytes, createHash } from 'node:crypto'
import { shell } from 'electron'
import {
  allowsSignupEmail,
  authStatusResultSchema,
  authUserSchema,
  type AuthActionResult,
  type AuthNotice,
  type AuthPasswordResult,
  type AuthStatus,
  type AuthStatusResult,
  type AuthUser
} from '@openassist/shared-contracts'
import type { OpenAssistDatabase } from '@openassist/database'
import {
  createSecretReference,
  SecretStoreError,
  EncryptedFileSecretStore
} from '@openassist/secure-storage'

const AUTH_REFRESH_TOKEN_REF = 'auth-supabase-refresh-token'
const AUTH_USER_KEY = 'auth.user'
/** How long a Google browser round-trip may take before the button unsticks. */
const PKCE_TTL_MS = 5 * 60 * 1000
/**
 * Supabase refuses to exchange a PKCE code once the flow is older than its
 * flow-state expiry (300 s by default, counted from when the flow was created,
 * i.e. the sign-up or change request). An email link clicked later still
 * confirms the address on Supabase's side; only the automatic sign-in lapses.
 * A little grace covers clock skew; after that we stop offering the verifier.
 */
const EMAIL_PKCE_TTL_MS = 6 * 60 * 1000
/** No auth request may hang startup or a form forever. */
const REQUEST_TIMEOUT_MS = 15_000
/** Refresh the access token this long before Supabase says it expires. */
const ACCESS_TOKEN_SKEW_MS = 60_000
/** Retry cadence for a session restore that failed for a transient reason. */
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [30_000, 120_000, 600_000]
/** Opt in to Supabase Auth's structured `{ code, message }` error bodies. */
const SUPABASE_API_VERSION = '2024-01-01'

/** The PKCE flows whose code returns through the deep link. */
type FlowKind = 'google' | 'signup' | 'email_change'
const FLOW_KINDS: readonly FlowKind[] = ['google', 'signup', 'email_change']

/**
 * What one callback did, which the loopback receiver reports to the website so
 * the page can say "signed in" only when this app really signed the user in.
 * `handled` means the app acted (signed out, failed, or just confirmed an email).
 */
export type AuthCallbackOutcome = 'signed-in' | 'handled' | 'ignored'

export interface AuthServiceOptions {
  readonly database: OpenAssistDatabase
  readonly secretStore: EncryptedFileSecretStore
  readonly supabaseUrl: string
  readonly supabaseAnonKey: string
  /** The app's own custom-protocol callback, e.g. `axiom://auth-callback`. */
  readonly redirectUri: string
  /**
   * The public SXCLAW auth website origin (e.g. `https://www.sxclawai.com`).
   * When set, Supabase returns the browser to `<site>/auth/callback` (a branded
   * page that hands the one-time code to this app) and password-reset links to
   * `<site>/auth/reset`. When absent, redirects go straight to `redirectUri`
   * and password reset is unavailable.
   */
  readonly googleReturnOrigin?: string
  readonly siteUrl?: string
  /**
   * Port of the loopback receiver (see auth-loopback.ts). When together with
   * `siteUrl`, the callback URL tells the website where to deliver the code
   * over 127.0.0.1, so sign-in completes even on a machine where the
   * `axiom://` protocol handler is missing or refused by the browser.
   */
  readonly navigationTicket?: string
  readonly loopbackPort?: number | null
  readonly onStatusChange: (result: AuthStatusResult) => void
  readonly fetchImpl?: typeof fetch
  readonly generatePkce?: () => { verifier: string; challenge: string }
  /** Injected for tests; defaults to 5 minutes. */
  readonly googleTimeoutMs?: number
  /** Injected for tests; defaults to 30 s, 2 min, then every 10 min. */
  readonly retryDelaysMs?: readonly number[]
}

interface PendingPkce {
  readonly verifier: string
  readonly createdAt: number
  readonly ttlMs: number
}

interface SupabaseUserPayload {
  readonly id: string
  readonly email?: string | null
  readonly new_email?: string | null
  readonly user_metadata?: {
    readonly full_name?: string
    readonly name?: string
    readonly avatar_url?: string
    readonly picture?: string
  }
}

interface SupabaseSessionResponse {
  readonly access_token: string
  readonly refresh_token: string
  readonly expires_in?: number
  readonly expires_at?: number
  readonly user: SupabaseUserPayload
}

type RefreshOutcome =
  | { readonly kind: 'ok'; readonly session: SupabaseSessionResponse }
  /** The server refused the refresh token: the session is over. */
  | { readonly kind: 'rejected' }
  /** Offline, timed out, rate limited, or a server fault: try again later. */
  | { readonly kind: 'transient' }

interface AuthFailure {
  readonly code: string
  readonly message: string
}

/**
 * User-facing fallbacks for each stable error code. The renderer localizes by
 * `code`; these English sentences are only what a caller without a
 * translation would show. Server text is never passed through for known codes.
 */
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  'invalid-credentials': 'Incorrect email or password.',
  'email-not-confirmed': 'Confirm your email address first — check your inbox for the SXCLAW confirmation link.',
  'rate-limited': 'Too many attempts. Please wait a minute and try again.',
  'weak-password': 'Choose a stronger password.',
  'email-in-use': 'That email address is already used by another account.',
  'invalid-email': 'Enter a valid email address.',
  'signup-email-restricted': 'Use a gmail.com, outlook.com, hotmail.com, live.com or msn.com address without a +tag.',
  'same-email': 'That is already your email address.',
  'email-not-allowed': 'Emails to this address are not allowed by the sign-in service yet.',
  'email-send-failed': 'The sign-in service could not send your confirmation email. This is a service setup problem, not your password.',
  'signup-disabled': 'New sign-ups are currently disabled.',
  'invalid-api-key': 'The sign-in service rejected this app\'s access key (Invalid API key). This is an app setup problem, not your password.',
  'session-expired': 'Your session has ended. Please sign in again.',
  'not-signed-in': 'Sign in first.',
  'reset-unavailable': 'Password reset is not available in this build.',
  'invalid-otp': 'That code is incorrect. Check the latest email and try again.',
  'otp-expired': 'That code has expired. Request a new one and try again.',
  'network': 'Could not reach the sign-in service. Check your connection.',
  'not-configured': 'Sign-in is not configured yet.'
}

function failure(code: string, message?: string): AuthFailure {
  return { code, message: FAILURE_MESSAGES[code] ?? message ?? 'Something went wrong. Please try again.' }
}

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function toAuthUser(payload: SupabaseUserPayload): AuthUser {
  const metadata = payload.user_metadata ?? {}
  return {
    id: payload.id,
    email: payload.email ?? null,
    name: metadata.full_name ?? metadata.name ?? null,
    avatarUrl: metadata.avatar_url ?? metadata.picture ?? null
  }
}

function isSession(value: unknown): value is SupabaseSessionResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<SupabaseSessionResponse>
  return typeof candidate.access_token === 'string'
    && candidate.access_token.trim().length > 0
    && typeof candidate.refresh_token === 'string'
    && candidate.refresh_token.trim().length > 0
    && typeof candidate.user === 'object'
    && candidate.user !== null
    && typeof candidate.user.id === 'string'
    && candidate.user.id.trim().length > 0
    && authUserSchema.safeParse(toAuthUser(candidate.user)).success
}

function isFlowKind(value: string | null): value is FlowKind {
  return value !== null && (FLOW_KINDS as readonly string[]).includes(value)
}

/**
 * Supabase Auth for the desktop app: Google (Authorization Code + PKCE through
 * the system browser), email + password, sign-up confirmation, password-reset
 * requests, and email change. Everything runs in the main process against the
 * Supabase Auth REST API with the project's publishable key; the renderer only
 * ever sees status and public profile fields. Supabase sends every auth email
 * itself (through the project's SMTP settings) — this app never talks to SMTP.
 *
 * What persists: the refresh token (encrypted via the OS keychain-backed secret
 * store) and the public profile. The access token lives in memory only. Supabase
 * rotates refresh tokens, so every refresh persists the new one immediately —
 * replaying a spent token would make Supabase revoke the whole session.
 *
 * Supabase does not round-trip a client `state` parameter: callbacks carry just
 * `code` (plus the `flow` hint from our own redirect URL). What binds a code to
 * a flow this app started is the PKCE verifier, which never leaves this process
 * — a code issued for anyone else's challenge fails the exchange. So a callback
 * is only acted on while a flow is pending here, and only a successful exchange
 * signs the user in.
 */
export class AuthService {
  readonly #database: OpenAssistDatabase
  readonly #secretStore: EncryptedFileSecretStore
  readonly #supabaseUrl: string
  readonly #supabaseAnonKey: string
  readonly #redirectUri: string
  readonly #siteUrl: string | null
  readonly #googleReturnOrigin: string | undefined
  readonly #navigationTicket: string | undefined
  readonly #loopbackPort: number | null
  readonly #onStatusChange: (result: AuthStatusResult) => void
  readonly #fetch: typeof fetch
  readonly #generatePkce: () => { verifier: string; challenge: string }
  readonly #googleTimeoutMs: number
  readonly #retryDelaysMs: readonly number[]
  readonly #exchanging = new Map<string, Promise<AuthCallbackOutcome>>()
  readonly #pending = new Map<FlowKind, PendingPkce>()
  #googleTimer: ReturnType<typeof setTimeout> | undefined
  #retryTimer: ReturnType<typeof setTimeout> | undefined
  #access: { readonly token: string; readonly expiresAt: number } | undefined
  #refreshing: Promise<RefreshOutcome> | undefined
  // A response belongs to the sign-in attempt that started it. Changing accounts
  // or signing out retires outstanding requests, including background refresh.
  #sessionEpoch = 0
  #vaultWrites: Promise<void> = Promise.resolve()

  #beginSessionChange(): number {
    this.#clearRetryTimer()
    this.#refreshing = undefined
    return ++this.#sessionEpoch
  }

  #queueVaultWrite(write: () => Promise<void>): Promise<void> {
    const result = this.#vaultWrites.then(write)
    this.#vaultWrites = result.catch(() => undefined)
    return result
  }
  #status: AuthStatus = { state: 'signed-out' }
  #signupUserId: string | null = null

  constructor(options: AuthServiceOptions) {
    this.#database = options.database
    this.#secretStore = options.secretStore
    this.#supabaseUrl = options.supabaseUrl.replace(/\/+$/, '')
    this.#supabaseAnonKey = options.supabaseAnonKey
    this.#redirectUri = options.redirectUri
    this.#siteUrl = options.siteUrl === undefined ? null : options.siteUrl.replace(/\/+$/, '')
    this.#navigationTicket = options.navigationTicket
    this.#googleReturnOrigin = options.googleReturnOrigin
    this.#loopbackPort = typeof options.loopbackPort === 'number' ? options.loopbackPort : null
    this.#onStatusChange = options.onStatusChange
    this.#fetch = options.fetchImpl ?? fetch
    this.#googleTimeoutMs = options.googleTimeoutMs ?? PKCE_TTL_MS
    this.#retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
    this.#generatePkce = options.generatePkce ?? (() => {
      const verifier = base64Url(randomBytes(32))
      const challenge = base64Url(createHash('sha256').update(verifier).digest())
      return { verifier, challenge }
    })
  }

  status(): AuthStatusResult {
    return authStatusResultSchema.parse({ ok: true, data: this.#status })
  }

  /** The signed-in account's id, or null when signed out. Used to key on-device
   * per-account data (e.g. the local profile) without exposing tokens. */
  currentUserId(): string | null {
    return this.#status.state === 'signed-in' ? this.#status.user.id : null
  }

  // A missing local profile on a new PC does not imply a new Supabase account.
  // Only explicit email registration events open the optional profile form.
  isSignupSession(): boolean {
    return this.#signupUserId !== null && this.#signupUserId === this.currentUserId()
  }

  /** The signed-in account's display name/email, for seeding a new profile. */
  currentDisplayName(): string | null {
    if (this.#status.state !== 'signed-in') return null
    return this.#status.user.name ?? this.#status.user.email
  }

  /**
   * Restores a persisted session on app startup by refreshing the token. Only a
   * server that REJECTS the refresh token ends the session; being offline, a
   * timeout, or a Supabase outage keeps the user signed in with the saved
   * profile (this is a local-first app) and retries the refresh in the
   * background, so nobody is logged out for launching without Wi-Fi.
   */
  async restore(): Promise<void> {
    let savedUser: AuthUser | undefined
    try {
      savedUser = this.#database.settings.get(AUTH_USER_KEY, authUserSchema)
    } catch {
      savedUser = undefined
    }
    if (savedUser === undefined) return

    const epoch = this.#sessionEpoch
    const outcome = await this.#refreshSession()
    if (epoch !== this.#sessionEpoch) return
    if (outcome.kind === 'ok') {
      this.#setSignedIn(outcome.session)
    } else if (outcome.kind === 'rejected') {
      await this.#endSession('session-expired')
    } else {
      this.#setStatus({ state: 'signed-in', user: savedUser })
      this.#scheduleRefreshRetry(0)
    }
  }

  /**
   * Opens Google sign-in in the system browser. Clicking again while a flow is
   * pending restarts it with a fresh verifier (the user closed the tab, or the
   * browser never came back), and an abandoned flow times out to signed-out so
   * the button can never stay stuck on "connecting".
   */
  async signInWithGoogle(): Promise<AuthStatusResult> {
    this.#beginSessionChange()
    const { verifier, challenge } = this.#generatePkce()
    const pending: PendingPkce = { verifier, createdAt: Date.now(), ttlMs: this.#googleTimeoutMs }
    this.#pending.set('google', pending)
    this.#setStatus({ state: 'connecting' })
    this.#clearGoogleTimer()
    this.#googleTimer = setTimeout(() => {
      if (this.#pending.get('google') !== pending) return
      this.#pending.delete('google')
      if (this.#status.state === 'connecting') this.#setStatus({ state: 'signed-out' })
    }, this.#googleTimeoutMs)
    this.#googleTimer.unref?.()

    const authorizeUrl = new URL(`${this.#supabaseUrl}/auth/v1/authorize`)
    authorizeUrl.searchParams.set('provider', 'google')
    authorizeUrl.searchParams.set('redirect_to', this.#callbackUrl('google'))
    authorizeUrl.searchParams.set('code_challenge', challenge)
    authorizeUrl.searchParams.set('code_challenge_method', 's256')

    try {
      await shell.openExternal(authorizeUrl.toString())
    } catch {
      if (this.#pending.get('google') === pending) {
        this.#cancelGoogle()
        this.#setStatus({ state: 'signed-out', notice: 'google-failed' })
      }
    }
    return this.status()
  }

  /**
   * Handles `axiom://auth-callback?…` — from the SXCLAW website's callback page
   * (which forwards only a validated `code`/`error` and our own `flow` hint) or,
   * without a website, straight from Supabase. Anything arriving while no
   * matching flow is pending cannot sign the user in or out.
   */
  async handleDeepLink(url: string): Promise<void> {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return
    }
    await this.#acceptCallback(parsed.searchParams)
  }

  /**
   * Handles a callback the website delivered over loopback HTTP instead of the
   * `axiom://` link (see auth-loopback.ts). Same validation as the deep link —
   * the payload is re-encoded into our own callback parameters first. Returns
   * true when a pending flow consumed it, so the page can say the app is
   * signing in rather than telling the user to click the app link.
   */
  async handleLoopbackDelivery(delivery: {
    readonly flow: string | null
    readonly code: string | null
    readonly error: string | null
  }): Promise<AuthCallbackOutcome> {
    const query = new URLSearchParams()
    if (delivery.flow !== null) query.set('flow', delivery.flow)
    if (delivery.code !== null) query.set('code', delivery.code)
    else if (delivery.error !== null) query.set('error', delivery.error)
    return this.#acceptCallback(query)
  }

  /** The single place a callback is interpreted, for both delivery channels. */
  async #acceptCallback(query: URLSearchParams): Promise<AuthCallbackOutcome> {
    const flowHint = query.get('flow')

    // The reset page finished a password change in the browser; point the user
    // at the sign-in form. Purely informational — changes no session.
    if (flowHint === 'password_updated') {
      if (this.#status.state !== 'signed-in') this.#setStatus({ state: 'signed-out', notice: 'password-updated' })
      return 'handled'
    }

    const flow = isFlowKind(flowHint) ? flowHint : null
    const errorCode = query.get('error_code') ?? query.get('error')
    if (errorCode !== null || query.get('error_description') !== null) {
      return this.#handleCallbackError(flow, errorCode)
    }

    const code = query.get('code')
    if (code === null || code.length === 0 || code.length > 256) return 'ignored'

    const exchangeKey = JSON.stringify([flow, code])
    const existing = this.#exchanging.get(exchangeKey)
    if (existing) return existing
    const exchange = this.#redeemCallback(flow, code)
    this.#exchanging.set(exchangeKey, exchange)
    try { return await exchange } finally { this.#exchanging.delete(exchangeKey) }
  }

  async #redeemCallback(flow: FlowKind | null, code: string): Promise<AuthCallbackOutcome> {
    this.#prunePending()
    const kinds = flow === null ? FLOW_KINDS : [flow]
    for (const kind of kinds) {
      const pending = this.#pending.get(kind)
      if (pending === undefined) continue
      let session: SupabaseSessionResponse
      try {
        session = await this.#exchangeCode(code, pending.verifier)
      } catch {
        continue
      }
      if (this.#pending.get(kind) !== pending) return 'ignored'
      this.#pending.delete(kind)
      try {
        const epoch = this.#beginSessionChange()
        if (!await this.#persistSession(session, epoch) || epoch !== this.#sessionEpoch) return 'ignored'
        this.#setSignedIn(session, kind === 'signup')
      } catch {
        this.#setStatus({ state: 'signed-out' })
        return 'handled'
      }
      return 'signed-in'
    }

    // Nothing pending could redeem the code. What that means depends on the flow.
    if (flow === 'signup') {
      // Supabase only issues this code after it confirmed the address, so the
      // account is ready even though the one-time sign-in lapsed (app restarted,
      // or the link was clicked after Supabase's 5-minute exchange window).
      this.#pending.delete('signup')
      if (this.#status.state !== 'signed-in') this.#setStatus({ state: 'signed-out', notice: 'email-confirmed' })
    } else if (flow === 'email_change') {
      this.#pending.delete('email_change')
      if (this.#status.state === 'signed-in') await this.#syncUserFromServer()
    } else if (this.#pending.has('google') || flow === 'google') {
      this.#cancelGoogle()
      if (this.#status.state === 'connecting') this.#setStatus({ state: 'signed-out', notice: 'google-failed' })
    }
    return 'handled'
  }

  /**
   * Email + password sign-in via Supabase's password grant. The password is
   * forwarded to Supabase over HTTPS and never persisted, logged, or returned
   * to the renderer — only the resulting refresh token (encrypted) and public
   * profile are stored, exactly like the Google flow.
   */
  async signInWithPassword(email: string, password: string): Promise<AuthPasswordResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    // Choosing email abandons any Google round-trip still open in the browser,
    // so a late Google callback cannot swap the account underneath the user.
    this.#cancelGoogle()
    const epoch = this.#beginSessionChange()
    this.#setStatus({ state: 'connecting' })
    let response: Response
    try {
      response = await this.#post('/token?grant_type=password', { email, password })
    } catch {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: await this.#failureFrom(response, 'invalid-credentials') }
    }
    const session: unknown = await response.json().catch(() => null)
    if (!isSession(session)) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('unknown') }
    }
    if (!await this.#persistSession(session, epoch) || epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
    this.#setSignedIn(session)
    return { ok: true, data: { state: 'signed-in', user: toAuthUser(session.user) } }
  }

  /**
   * Email + password sign-up. Depending on the project's confirmation setting,
   * Supabase either returns a session immediately (auto-confirm) or returns a
   * user with no session, meaning Supabase emailed a confirmation link. Both are
   * success; the second carries a `notice` so the form can say "check inbox".
   * An address that already has an account gets the same "check your inbox"
   * answer (Supabase obfuscates it), so sign-up cannot be used to probe emails.
   *
   * The confirmation link returns through `<site>/auth/callback?flow=signup`
   * and carries a PKCE code rather than tokens, so SXCLAW signs the user in if
   * the link is opened within Supabase's exchange window on this computer.
   */
  async signUpWithPassword(email: string, password: string, username?: string, signupMethod?: 'link' | 'code'): Promise<AuthPasswordResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    if (!allowsSignupEmail(email)) return { ok: false, error: failure('signup-email-restricted') }
    this.#cancelGoogle()
    const epoch = this.#beginSessionChange()
    this.#setStatus({ state: 'connecting' })
    const { verifier, challenge } = this.#generatePkce()
    let response: Response
    try {
      response = await this.#post(`/signup?redirect_to=${encodeURIComponent(this.#callbackUrl('signup'))}`, {
        email: email.trim(),
        password,
        ...(username || signupMethod ? { data: { full_name: username, signup_method: signupMethod ?? 'link' } } : {}),
        code_challenge: challenge,
        code_challenge_method: 's256'
      })
    } catch {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: await this.#failureFrom(response, 'unknown') }
    }
    const payload: unknown = await response.json().catch(() => null)
    if (epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
    // Session present => auto-confirm is on; sign the user straight in.
    if (isSession(payload)) {
      if (!await this.#persistSession(payload, epoch) || epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
      this.#setSignedIn(payload, true)
      return { ok: true, data: { state: 'signed-in', user: toAuthUser(payload.user) } }
    }
    // No session => Supabase sent a confirmation email. Stay signed-out.
    this.#pending.set('signup', { verifier, createdAt: Date.now(), ttlMs: EMAIL_PKCE_TTL_MS })
    this.#setStatus({ state: 'signed-out' })
    return {
      ok: true,
      data: { state: 'signed-out' },
      notice: 'Account created. Check your inbox to confirm your email, then sign in.'
    }
  }

  /**
   * Asks Supabase to send the sign-up confirmation email again. Supabase answers
   * the same way for unknown or already-confirmed addresses, and so do we.
   */
  async resendConfirmation(email: string): Promise<AuthActionResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    const { verifier, challenge } = this.#generatePkce()
    let response: Response
    try {
      response = await this.#post(`/resend?redirect_to=${encodeURIComponent(this.#callbackUrl('signup'))}`, {
        type: 'signup',
        email,
        code_challenge: challenge,
        code_challenge_method: 's256'
      })
    } catch {
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) return { ok: false, error: await this.#failureFrom(response, 'unknown') }
    this.#pending.set('signup', { verifier, createdAt: Date.now(), ttlMs: EMAIL_PKCE_TTL_MS })
    return { ok: true }
  }

  /**
   * Asks Supabase to email a password-reset link. The link opens the SXCLAW
   * website's reset page, where the new password is set — deliberately in the
   * browser, so the link works from any device (a phone, another computer),
   * not only from the machine that asked. Supabase replies identically whether
   * or not the address has an account, and so does this method.
   */
  async requestPasswordReset(email: string): Promise<AuthActionResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    const resetUrl = this.#resetUrl()
    if (resetUrl === null) return { ok: false, error: failure('reset-unavailable') }
    let response: Response
    try {
      response = await this.#post(`/recover?redirect_to=${encodeURIComponent(resetUrl)}`, { email })
    } catch {
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) return { ok: false, error: await this.#failureFrom(response, 'unknown') }
    return { ok: true }
  }

  /**
   * Confirms a sign-up with the numeric code Supabase emailed, instead of the
   * confirmation link. This is the path a desktop user takes when the hosted
   * callback page is not reachable: the code is checked straight against the
   * Supabase Auth REST API (`/verify`, type `signup`) and, on success, returns a
   * session and signs the user in. No browser round-trip and no site domain are
   * involved, so it works even before the sign-in website's certificate is live.
   */
  async verifyEmailOtp(email: string, token: string): Promise<AuthPasswordResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    // Choosing the code abandons any Google round-trip still open in the browser.
    this.#cancelGoogle()
    const epoch = this.#beginSessionChange()
    this.#setStatus({ state: 'connecting' })
    let response: Response
    try {
      response = await this.#post('/verify', { type: 'signup', email, token })
    } catch {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: await this.#failureFrom(response, 'invalid-otp') }
    }
    const session: unknown = await response.json().catch(() => null)
    if (!isSession(session)) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('invalid-otp') }
    }
    if (!await this.#persistSession(session, epoch) || epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
    this.#setSignedIn(session, true)
    return { ok: true, data: { state: 'signed-in', user: toAuthUser(session.user) } }
  }

  /**
   * Emails a password-reset code (Supabase `/recover`) without routing through
   * the sign-in website, so the reset can be finished with a code typed into the
   * app (see `confirmPasswordReset`) rather than a link opened in a browser —
   * the flow that works before the site's certificate is live. Like every email
   * action, the answer is identical whether or not the address has an account,
   * so it cannot be used to discover who has signed up.
   */
  async startPasswordReset(email: string): Promise<AuthActionResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    let response: Response
    try {
      const resetUrl = this.#resetUrl()
      const path = resetUrl ? '/recover?redirect_to=' + encodeURIComponent(resetUrl + '/') : '/recover'
      response = await this.#post(path, { email })
    } catch {
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) return { ok: false, error: await this.#failureFrom(response, 'unknown') }
    return { ok: true }
  }

  /**
   * Completes a password reset with the code from `startPasswordReset`: the code
   * is verified (`/verify`, type `recovery`) to obtain a short-lived session,
   * whose access token then authorizes setting the new password (`PUT /user`).
   * On success the user is signed in with the new password. The whole exchange
   * is REST-only — no browser and no site domain.
   */
  async confirmPasswordReset(email: string, token: string, password: string): Promise<AuthPasswordResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    this.#cancelGoogle()
    const epoch = this.#beginSessionChange()
    this.#setStatus({ state: 'connecting' })
    let verifyResponse: Response
    try {
      verifyResponse = await this.#post('/verify', { type: 'recovery', email, token })
    } catch {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('network') }
    }
    if (!verifyResponse.ok) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: await this.#failureFrom(verifyResponse, 'invalid-otp') }
    }
    const session: unknown = await verifyResponse.json().catch(() => null)
    if (!isSession(session)) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('invalid-otp') }
    }
    if (epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
    let updateResponse: Response
    try {
      updateResponse = await this.#request('PUT', '/user', { password }, session.access_token)
    } catch {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: failure('network') }
    }
    if (!updateResponse.ok) {
      if (epoch === this.#sessionEpoch) this.#setStatus({ state: 'signed-out' })
      return { ok: false, error: await this.#failureFrom(updateResponse, 'weak-password') }
    }
    if (!await this.#persistSession(session, epoch) || epoch !== this.#sessionEpoch) return { ok: false, error: failure('session-expired') }
    this.#setSignedIn(session)
    return { ok: true, data: { state: 'signed-in', user: toAuthUser(session.user) } }
  }

  /**
   * Starts changing the signed-in account's email, authorized by the signed-in
   * user's own access token, checked by Supabase — the renderer's word is never
   * enough. Supabase emails the confirmation link (to the new address, and to
   * the current one too when "Secure email change" is on); the address only
   * changes once confirmed. Returns the address now pending confirmation.
   */
  async changeEmail(newEmail: string): Promise<AuthActionResult> {
    if (!this.#configured()) return { ok: false, error: failure('not-configured') }
    if (this.#status.state !== 'signed-in') return { ok: false, error: failure('not-signed-in') }
    const epoch = this.#sessionEpoch
    const email = newEmail.trim()
    if ((this.#status.user.email ?? '').toLowerCase() === email.toLowerCase()) {
      return { ok: false, error: failure('same-email') }
    }
    let accessToken: string
    try {
      accessToken = await this.#accessToken()
    } catch (error) {
      return { ok: false, error: error instanceof AuthActionError ? failure(error.code) : failure('network') }
    }
    const { verifier, challenge } = this.#generatePkce()
    let response: Response
    try {
      response = await this.#request(
        'PUT',
        `/user?redirect_to=${encodeURIComponent(this.#callbackUrl('email_change'))}`,
        { email, code_challenge: challenge, code_challenge_method: 's256' },
        accessToken
      )
    } catch {
      return { ok: false, error: failure('network') }
    }
    if (!response.ok) {
      const mapped = await this.#failureFrom(response, 'unknown')
      if (epoch === this.#sessionEpoch && mapped.code === 'session-expired') await this.#endSession('session-expired')
      return { ok: false, error: mapped }
    }
    const user = (await response.json().catch(() => null)) as SupabaseUserPayload | null
    if (epoch !== this.#sessionEpoch || (user?.id && user.id !== this.currentUserId())) {
      return { ok: false, error: failure('session-expired') }
    }
    if (user !== null && typeof user.id === 'string' && (user.email ?? '').toLowerCase() === email.toLowerCase()) {
      // The project confirms changes without email: the address changed already.
      this.#database.settings.set(AUTH_USER_KEY, toAuthUser(user))
      this.#setStatus({ state: 'signed-in', user: toAuthUser(user) })
      return { ok: true }
    }
    this.#pending.set('email_change', { verifier, createdAt: Date.now(), ttlMs: EMAIL_PKCE_TTL_MS })
    return { ok: true, pendingEmail: user?.new_email ?? email }
  }

  /**
   * Signs out: revokes this device's session on Supabase (best effort — being
   * offline must not trap the user signed in), then forgets it locally.
   */
  async signOut(requireLocalCleanup = false): Promise<AuthStatusResult> {
    this.#cancelGoogle()
    this.#pending.clear()
    this.#clearRetryTimer()
    const accessToken = this.#access !== undefined && this.#access.expiresAt - ACCESS_TOKEN_SKEW_MS > Date.now()
      ? this.#access.token
      : undefined
    const cleared = this.#clearPersistedSession(requireLocalCleanup)
    this.#setStatus({ state: 'signed-out' })
    await cleared
    if (accessToken !== undefined) {
      try {
        await this.#request('POST', '/logout?scope=local', undefined, accessToken, 5_000)
      } catch {
        // Offline or already revoked: the local session is cleared regardless.
      }
    }
    return this.status()
  }

  #handleCallbackError(flow: FlowKind | null, errorCode: string | null): AuthCallbackOutcome {
    if (flow === 'google' || (flow === null && this.#pending.has('google'))) {
      if (!this.#pending.has('google')) return 'ignored'
      this.#cancelGoogle()
      if (this.#status.state === 'connecting') {
        const notice = errorCode === 'signup_email_restricted' ? 'signup-email-restricted'
          : errorCode === 'access_denied' ? 'google-cancelled' : 'google-failed'
        this.#setStatus({ state: 'signed-out', notice })
      }
      return 'handled'
    }
    if (flow === 'signup' && this.#status.state !== 'signed-in') {
      this.#setStatus({ state: 'signed-out', notice: errorCode === 'otp_expired' ? 'link-expired' : 'link-invalid' })
      return 'handled'
    }
    return 'ignored'
    // email_change errors are explained on the website page; the signed-in
    // account is unchanged, so there is nothing to update here.
  }

  /** Returns a valid access token, refreshing (and rotating) when needed. */
  async #accessToken(): Promise<string> {
    if (this.#access !== undefined && this.#access.expiresAt - ACCESS_TOKEN_SKEW_MS > Date.now()) {
      return this.#access.token
    }
    const epoch = this.#sessionEpoch
    const outcome = await this.#refreshSession()
    if (epoch !== this.#sessionEpoch) throw new AuthActionError('session-expired')
    if (outcome.kind === 'ok') {
      this.#setSignedIn(outcome.session)
      return outcome.session.access_token
    }
    if (outcome.kind === 'rejected') {
      await this.#endSession('session-expired')
      throw new AuthActionError('session-expired')
    }
    throw new AuthActionError('network')
  }

  /** Picks up server-side profile changes (e.g. a confirmed email change). */
  async #syncUserFromServer(): Promise<void> {
    const epoch = this.#sessionEpoch
    const outcome = await this.#refreshSession()
    if (epoch !== this.#sessionEpoch) return
    if (outcome.kind === 'ok') this.#setSignedIn(outcome.session)
    else if (outcome.kind === 'rejected') await this.#endSession('session-expired')
  }

  /**
   * Exchanges the stored refresh token for a new session. Single-flight: two
   * callers must never spend the same rotating token twice. The new refresh
   * token is persisted before anyone can use the result.
   */
  #refreshSession(): Promise<RefreshOutcome> {
    if (this.#refreshing !== undefined) return this.#refreshing
    const epoch = this.#sessionEpoch
    const run = async (): Promise<RefreshOutcome> => {
      let refreshToken: string
      try {
        refreshToken = await this.#secretStore.get(createSecretReference(AUTH_REFRESH_TOKEN_REF))
      } catch {
        return { kind: 'rejected' }
      }
      let response: Response
      try {
        response = await this.#post('/token?grant_type=refresh_token', { refresh_token: refreshToken })
      } catch {
        return { kind: 'transient' }
      }
      if (!response.ok) {
        return response.status === 429 || response.status >= 500 ? { kind: 'transient' } : { kind: 'rejected' }
      }
      const session: unknown = await response.json().catch(() => null)
      if (!isSession(session) || epoch !== this.#sessionEpoch) return { kind: 'transient' }
      const owner = this.#database.settings.get(AUTH_USER_KEY, authUserSchema)
      if (!owner || session.user.id !== owner.id) return { kind: 'rejected' }
      if (!await this.#persistSession(session, epoch)) return { kind: 'transient' }
      return { kind: 'ok', session }
    }
    this.#refreshing = run().finally(() => {
      if (epoch === this.#sessionEpoch) this.#refreshing = undefined
    })
    return this.#refreshing
  }

  #scheduleRefreshRetry(attempt: number): void {
    this.#clearRetryTimer()
    const delays = this.#retryDelaysMs
    const delay = delays[Math.min(attempt, delays.length - 1)]
    if (delay === undefined) return
    this.#retryTimer = setTimeout(() => {
      void (async () => {
        if (this.#status.state !== 'signed-in') return
        const epoch = this.#sessionEpoch
        const outcome = await this.#refreshSession()
        if (epoch !== this.#sessionEpoch) return
        if (outcome.kind === 'ok') this.#setSignedIn(outcome.session)
        else if (outcome.kind === 'rejected') await this.#endSession('session-expired')
        else this.#scheduleRefreshRetry(attempt + 1)
      })()
    }, delay)
    this.#retryTimer.unref?.()
  }

  async #exchangeCode(code: string, verifier: string): Promise<SupabaseSessionResponse> {
    const response = await this.#post('/token?grant_type=pkce', { auth_code: code, code_verifier: verifier })
    if (!response.ok) throw new Error(`Supabase token exchange failed with status ${response.status}`)
    const session: unknown = await response.json()
    if (!isSession(session)) throw new Error('Supabase token exchange returned no session')
    return session
  }

  #post(path: string, body: unknown): Promise<Response> {
    return this.#request('POST', path, body)
  }

  #request(
    method: 'POST' | 'PUT',
    path: string,
    body: unknown,
    accessToken?: string,
    timeoutMs: number = REQUEST_TIMEOUT_MS
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: this.#supabaseAnonKey,
      'X-Supabase-Api-Version': SUPABASE_API_VERSION
    }
    if (accessToken !== undefined) headers.Authorization = `Bearer ${accessToken}`
    return this.#fetch(`${this.#supabaseUrl}/auth/v1${path}`, {
      method,
      redirect: 'error',
      cache: 'no-store',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs)
    })
  }

  /**
   * Turns a failed Supabase response into a stable, user-presentable failure.
   * Supabase Auth identifies errors by `x-sb-error-code` / `{ code }` (API
   * version 2024-01-01) or the older `{ error_code | error, msg |
   * error_description }`; the API gateway in front of it answers `{ message }`
   * (e.g. "Invalid API key"). The raw body is never echoed wholesale, and the
   * submitted password is never in it.
   */
  async #failureFrom(response: Response, fallbackCode: string): Promise<AuthFailure> {
    let serverCode = response.headers.get('x-sb-error-code')
    let serverMessage: string | null = null
    try {
      const body = (await response.json()) as Record<string, unknown>
      const bodyCode = [body.code, body.error_code, body.error].find((value) => typeof value === 'string')
      if (serverCode === null && typeof bodyCode === 'string') serverCode = bodyCode
      const message = [body.message, body.msg, body.error_description].find((value) => typeof value === 'string')
      if (typeof message === 'string') serverMessage = message.slice(0, 200)
    } catch {
      // Non-JSON body — classify by status alone.
    }

    if (response.status === 401 && /api key/i.test(serverMessage ?? '')) return failure('invalid-api-key')
    if (response.status === 429) return failure('rate-limited')
    if (serverMessage?.startsWith('SXCLAW signup requires ')) return failure('signup-email-restricted')
    switch (serverCode) {
      case 'invalid_credentials':
      case 'invalid_grant':
        return failure('invalid-credentials')
      case 'email_not_confirmed':
        return failure('email-not-confirmed')
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return failure('rate-limited')
      case 'otp_expired':
        return failure('otp-expired')
      case 'weak_password':
        return failure('weak-password')
      case 'email_exists':
      case 'user_already_exists':
      case 'identity_already_exists':
        return failure('email-in-use')
      case 'email_address_invalid':
        return failure('invalid-email')
      case 'email_address_not_authorized':
        return failure('email-not-allowed')
      case 'signup_disabled':
      case 'email_provider_disabled':
        return failure('signup-disabled')
      case 'error_sending_confirmation_email':
      case 'error_sending_recovery_email':
      case 'error_sending_magic_link_email':
      case 'error_sending_email':
      case 'email_send_failed':
        return failure('email-send-failed')
      case 'bad_jwt':
      case 'no_authorization':
      case 'session_not_found':
      case 'user_not_found':
        return failure('session-expired')
      default:
        break
    }
    // Supabase reports a failed transactional email as an opaque
    // `unexpected_failure` (HTTP 500) whose message names the email it could not
    // send ("Error sending confirmation email"). Surface that as its own
    // actionable code instead of the generic "something went wrong", so the user
    // learns it is a sign-in-service setup problem, not their password.
    if (/sending\b.*\bemail/i.test(serverMessage ?? '')) return failure('email-send-failed')
    if (response.status === 401 || response.status === 403) return failure('session-expired')
    if (fallbackCode === 'invalid-credentials' && response.status === 400) return failure('invalid-credentials')
    return failure(fallbackCode === 'unknown' ? `http-${response.status}` : fallbackCode, serverMessage ?? undefined)
  }

  /**
   * Where Supabase returns the browser. With the website configured this is its
   * `/auth/callback` page, carrying our flow hint and — when the loopback
   * receiver is up — the port it is listening on, so the page can hand the code
   * straight to this process even if the OS will not open `axiom://`.
   */
  #callbackUrl(flow: FlowKind): string {
    if ((flow === 'google' || (flow === 'signup' && this.#navigationTicket && this.#loopbackPort !== null)) && this.#googleReturnOrigin) {
      const url = new URL('/auth/callback/', this.#googleReturnOrigin)
      url.searchParams.set('flow', flow)
      if (this.#loopbackPort !== null) url.searchParams.set('port', String(this.#loopbackPort))
      if (this.#loopbackPort !== null && this.#navigationTicket) url.searchParams.set('ticket', this.#navigationTicket)
      return url.href
    }
    if (this.#siteUrl === null) return this.#redirectUri
    const port = this.#loopbackPort === null ? '' : `&port=${String(this.#loopbackPort)}`
    return `${this.#siteUrl}/auth/callback?flow=${flow}${port}`
  }

  #resetUrl(): string | null {
    return this.#siteUrl === null ? null : `${this.#siteUrl}/auth/reset`
  }

  #configured(): boolean {
    return this.#supabaseUrl.length > 0 && this.#supabaseAnonKey.length > 0
  }

  #prunePending(): void {
    const now = Date.now()
    for (const [kind, pending] of this.#pending) {
      if (now - pending.createdAt > pending.ttlMs) this.#pending.delete(kind)
    }
  }

  #cancelGoogle(): void {
    this.#pending.delete('google')
    this.#clearGoogleTimer()
  }

  #clearGoogleTimer(): void {
    if (this.#googleTimer !== undefined) clearTimeout(this.#googleTimer)
    this.#googleTimer = undefined
  }

  #clearRetryTimer(): void {
    if (this.#retryTimer !== undefined) clearTimeout(this.#retryTimer)
    this.#retryTimer = undefined
  }

  async #persistSession(session: SupabaseSessionResponse, epoch: number): Promise<boolean> {
    await this.#queueVaultWrite(async () => {
      if (epoch !== this.#sessionEpoch) return
      const ref = createSecretReference(AUTH_REFRESH_TOKEN_REF)
      await this.#secretStore.set(ref, session.refresh_token)
      // A newer login or logout can supersede a slow OS vault write. Clean it
      // up while still holding the queue, before the next session can persist.
      if (epoch !== this.#sessionEpoch) {
        this.#access = undefined
        try { this.#database.settings.set(AUTH_USER_KEY, null) }
        finally { await this.#secretStore.delete(ref) }
        return
      }
      try {
        this.#database.settings.set(AUTH_USER_KEY, toAuthUser(session.user))
      } catch (error) {
        this.#access = undefined
        await this.#secretStore.delete(ref)
        throw error
      }
      const expiresAt = typeof session.expires_at === 'number'
        ? session.expires_at * 1000
        : Date.now() + (typeof session.expires_in === 'number' ? session.expires_in * 1000 : 0)
      this.#access = { token: session.access_token, expiresAt }
    })
    return epoch === this.#sessionEpoch
  }

  async #clearPersistedSession(requireLocalCleanup = false): Promise<void> {
    this.#beginSessionChange()
    this.#access = undefined
    this.#database.settings.set(AUTH_USER_KEY, null)
    await this.#queueVaultWrite(async () => {
      try { await this.#secretStore.delete(createSecretReference(AUTH_REFRESH_TOKEN_REF)) }
      catch (error) {
        if (requireLocalCleanup && !(error instanceof SecretStoreError && error.code === 'SECRET_MISSING')) throw error
      }
    })
  }

  /** Ends the session because the server said so, and tells the user why. */
  async #endSession(notice: AuthNotice): Promise<void> {
    this.#clearRetryTimer()
    const cleared = this.#clearPersistedSession()
    this.#setStatus({ state: 'signed-out', notice })
    await cleared
  }

  #setSignedIn(session: SupabaseSessionResponse, signup = false): void {
    this.#signupUserId = signup ? session.user.id : null
    // Once signed in, no browser or email flow may still switch the account.
    this.#cancelGoogle()
    this.#pending.delete('signup')
    this.#clearRetryTimer()
    this.#setStatus({ state: 'signed-in', user: toAuthUser(session.user) })
  }

  #setStatus(status: AuthStatus): void {
    if (status.state !== 'signed-in') this.#signupUserId = null
    this.#status = status
    this.#onStatusChange(authStatusResultSchema.parse({ ok: true, data: status }))
  }
}

/** A failure with a stable code, thrown inside the service and mapped at the edge. */
class AuthActionError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'AuthActionError'
    this.code = code
  }
}
