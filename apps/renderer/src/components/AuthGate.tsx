import { useAIDockStore } from '../code/ai-store'
import { useAgentStore } from '../code/agent-store'
import { useRef } from 'react'
import { PrivacyNotice } from './PrivacyNotice'
import { BrandMark } from './BrandMark'
import { allowsSignupEmail, type AuthCredentials, type AuthNotice } from '@openassist/shared-contracts'
import { ArrowLeft, ArrowRight, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import {
  authErrorText,
  authNoticeText,
  authNoticeTone,
  EMAIL_RESEND_COOLDOWN_SECONDS,
  isRateLimited
} from '../auth-messages'
import { DOMAIN_AUTH_FLOWS_ENABLED } from '../feature-flags'
import { fill } from '../fill-template'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { markStartup } from '../startup-trace'
import { useShellStore } from '../store'
import { useAuth } from '../useAuth'
import { setMotionPreference, useReducedMotion } from '../motion/useMotionMode'
import { OnboardingGate } from './Onboarding'

/**
 * The auth surfaces the user can move between. Password sign-in/up plus three
 * code-based (OTP) surfaces that work without the hosted sign-in website: email
 * confirmation by code, and a password reset finished by code — both verified
 * straight against Supabase's Auth REST API, so they work before the sign-in
 * domain's certificate is live. Google + link-based flows stay behind
 * DOMAIN_AUTH_FLOWS_ENABLED.
 */
type Mode = 'sign-in' | 'sign-up' | 'confirm-email' | 'reset-request' | 'reset-confirm'
type LocalizedText = Record<keyof typeof en, string>

/**
 * The gate shown before the app opens. Renders a splash while auth status is
 * loading, the sign-in/sign-up screen when signed out, and its children (the
 * real app) once signed in. When Supabase is not configured, it degrades to a
 * "continue offline" path so a local-first build is never bricked by missing
 * credentials.
 *
 * All auth calls run in the main process; this component only holds the email
 * and password in local state long enough to submit them, and never logs or
 * persists them. Supabase sends every auth email (confirmation, reset) itself.
 */
export function AuthGate({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { status, ready, offlineOnly } = useAuth()
  const account = status?.state === 'signed-in' ? status.user.id : null
  const previousAccount = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!ready) return
    const previous = previousAccount.current
    previousAccount.current = account
    if (previous === undefined || previous === account) return
    void useAIDockStore.getState().resetForWorkspace(true)
    void useAgentStore.getState().resetForWorkspace(true)
  }, [account, ready])
  const [bypassOffline, setBypassOffline] = useState(false)
  const language = useShellStore((state) => state.language)
  const hydrated = useShellStore((state) => state.hydrated)
  const hydrate = useShellStore((state) => state.hydrate)
  const text = language === 'en' ? en : hi
  const reduced = useReducedMotion()
  const [motionLoaded, setMotionLoaded] = useState(false)
  const [introFinished, setIntroFinished] = useState(false)
  useEffect(() => {
    let active = true
    void window.desktopApi.app.getSettings().then(result => {
      if (active && result.ok) setMotionPreference(result.data.motionPreference)
    }).catch(() => undefined).finally(() => { if (active) setMotionLoaded(true) })
    // Count time already spent loading the renderer. A slow startup shouldn't
    // incur another fixed delay once auth is ready. Reduced motion skips it.
    const timer = window.setTimeout(() => setIntroFinished(true), Math.max(0, 750 - performance.now()))
    return () => { active = false; window.clearTimeout(timer) }
  }, [])

  // The gate renders before the app, so hydrate the persisted preferences here
  // too — otherwise a saved Hindi UI would flash English on the login screen.
  useEffect(() => {
    if (!hydrated) void hydrate()
  }, [hydrated, hydrate])

  if (!ready || (!introFinished && !(motionLoaded && reduced))) {
    return <AuthSplash text={text} motion={motionLoaded && !reduced} ready={ready} />
  }

  if (status?.state === 'signed-in') {
    return <OnboardingGate key={status.user.id} auth={status}>{children}</OnboardingGate>
  }

  if (bypassOffline) {
    return <>{children}</>
  }

  return (
    <AuthScreen
      offlineOnly={offlineOnly}
      connecting={status?.state === 'connecting'}
      notice={status?.state === 'signed-out' ? status.notice : undefined}
      onContinueOffline={() => setBypassOffline(true)}
      text={text}
    />
  )
}

function AuthSplash({ text, motion, ready }: { text: LocalizedText; motion: boolean; ready: boolean }): React.JSX.Element {
  markStartup('auth-splash')
  return (
    <div className="auth-splash launch-screen" data-animate={motion} role="status" aria-live="polite">
      <div className="launch-mark"><BrandMark /></div>
      <strong>SXCLAW</strong>
      <span className="launch-status"><i className="launch-spinner" aria-hidden="true"/>{ready ? text.workspaceOpening : text.authSplashStarting}</span>
    </div>
  )
}

interface AuthScreenProps {
  readonly offlineOnly: boolean
  readonly connecting: boolean
  /** Why the main process put the user here (email link, Google, expired session). */
  readonly notice: AuthNotice | undefined
  readonly onContinueOffline: () => void
  readonly text: LocalizedText
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Supabase email codes are 6–10 digits; matches the shared-contracts schema. */

function AuthScreen({ offlineOnly, connecting, notice, onContinueOffline, text }: AuthScreenProps): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('sign-in')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [username, setUsername] = useState('')
  const [signupMethod, setSignupMethod] = useState<'link' | 'code'>('link')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [noticeDismissed, setNoticeDismissed] = useState(false)
  // Seconds until another auth email may be requested (Supabase's per-address
  // minimum). Ticks down to zero; the resend control is disabled while positive.
  const [cooldown, setCooldown] = useState(0)

  // A fresh notice from the main process (e.g. the email link just confirmed
  // the account) is shown again even if an earlier one was dismissed.
  useEffect(() => {
    setNoticeDismissed(false)
  }, [notice])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setInterval(() => setCooldown((seconds) => (seconds <= 1 ? 0 : seconds - 1)), 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  const switchMode = (next: Mode): void => {
    setCode('')
    setMode(next)
    setError(null)
    setInfo(null)
    setNoticeDismissed(true)
  }

  const clearMessages = (): void => {
    setError(null)
    setInfo(null)
    setNoticeDismissed(true)
  }

  const showFailure = (code: string): void => {
    setError(authErrorText(code, text))
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    clearMessages()

    const trimmed = email.trim()
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError(text.authInvalidEmail)
      return
    }

    if (mode === 'sign-up' && !allowsSignupEmail(trimmed)) {
      showFailure('signup-email-restricted')
      return
    }

    if (password.length < 8) {
      setError(text.authPasswordMin)
      return
    }

    if (mode === 'sign-up' && !username.trim()) {
      setError(text.signupNameRequired)
      return
    }
    const credentials: AuthCredentials = { email: trimmed, password }
    setBusy(true)
    try {
      const result =
        mode === 'sign-in'
          ? await window.desktopApi.auth.signInWithPassword(credentials)
          : await window.desktopApi.auth.signUpWithPassword({ ...credentials, username: username.trim(), signupMethod })
      if (result.ok) {
        if (result.data.state !== 'signed-in') {
          setPassword('')
          setCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
          setMode('confirm-email')
        }
      } else {
        showFailure(result.error.code)
      }
    } catch {
      setError(text.authGenericError)
    } finally {
      setBusy(false)
    }
  }

  const confirmCode = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy || !/^\d{6,10}$/u.test(code)) return
    clearMessages()
    setBusy(true)
    try {
      const result = await window.desktopApi.auth.verifyEmailOtp({ email: email.trim(), token: code })
      if (!result.ok) showFailure(result.error.code)
    } catch {
      setError(text.authGenericError)
    } finally {
      setBusy(false)
    }
  }

  const resend = async (): Promise<void> => {
    if (busy || cooldown > 0) return
    clearMessages()
    const trimmed = email.trim()
    setBusy(true)
    try {
      // Same email either way: the confirmation code for a pending sign-up, or a
      // fresh reset code while finishing a password reset.
      const result =
        mode === 'reset-confirm'
          ? await window.desktopApi.auth.startPasswordReset({ email: trimmed })
          : await window.desktopApi.auth.resendConfirmation({ email: trimmed })
      if (result.ok) {
        setCode('')
        setInfo(fill(mode === 'reset-confirm' ? text.authResetCodeSent : text.authConfirmResent, { email: trimmed }))
        setCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
      } else {
        showFailure(result.error.code)
        if (isRateLimited(result.error.code)) setCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
      }
    } catch {
      setError(text.authGenericError)
    } finally {
      setBusy(false)
    }
  }

  const submitResetRequest = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    clearMessages()
    const trimmed = email.trim()
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError(text.authInvalidEmail)
      return
    }
    setBusy(true)
    try {
      // Answers the same whether or not the address has an account, so it can't
      // be used to discover who has signed up — move on to the code screen either
      // way. Only a real transport error (network, rate limit) surfaces here.
      const result = await window.desktopApi.auth.startPasswordReset({ email: trimmed })
      if (result.ok) {
        setInfo(fill(text.authResetCodeSent, { email: trimmed }))
        setPassword('')
        setCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
        setMode('reset-confirm')
      } else {
        showFailure(result.error.code)
      }
    } catch {
      setError(text.authGenericError)
    } finally {
      setBusy(false)
    }
  }

  const visibleNotice = notice !== undefined && !noticeDismissed ? notice : undefined
  const trimmedEmail = email.trim()
  const isPasswordMode = mode === 'sign-in' || mode === 'sign-up'
  const heading =
    mode === 'sign-up' ? text.authCreateAccount
      : mode === 'confirm-email' ? text.authVerifyTitle
        : mode === 'reset-request' ? text.authResetCodeTitle
          : mode === 'reset-confirm' ? text.authResetConfirmTitle
            : text.authWelcomeBack
  const subheading =
    mode === 'sign-up' ? text.authSignUpSub
      : mode === 'confirm-email' ? fill(signupMethod === 'code' ? text.authVerifySub : text.signupLinkSent, { email: trimmedEmail })
        : mode === 'reset-request' ? text.authResetCodeSub
          : mode === 'reset-confirm' ? fill(text.authResetConfirmSub, { email: trimmedEmail })
            : text.authSignInSub
  const submitLabel = mode === 'sign-up' ? text.authSubmitSignUp : text.authSubmitSignIn

  const messages = (
    <>
      {error !== null && <p className="auth-error" role="alert">{error}</p>}
      {info !== null && <p className="auth-notice" role="status">{info}</p>}
    </>
  )

  const emailField = (
    <label className="auth-field">
      <span>{text.authEmailLabel}</span>
      <div className="auth-input">
        <Mail size={16} />
        <input
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder={mode === 'sign-up' ? 'you@gmail.com' : 'you@example.com'}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy}
          required
        />
      </div>
    </label>
  )

  const backLink = (
    <button type="button" className="auth-link" disabled={busy} onClick={() => switchMode('sign-in')}>
      <ArrowLeft size={14} /> {text.authBackToSignIn}
    </button>
  )

  const resendRow = (
    <div className="auth-form-actions">
      <button type="button" className="auth-link" disabled={busy || cooldown > 0} onClick={() => void resend()}>
        {cooldown > 0 ? fill(text.authWaitSeconds, { seconds: String(cooldown) }) : mode === 'confirm-email' ? text.authResendConfirmation : text.authResendLink}
      </button>
      {backLink}
    </div>
  )

  markStartup('auth-gate-interactive')
  return (
    <div className="auth-screen">
      <aside className="auth-aside" aria-hidden="true">
        <svg className="auth-contours" viewBox="0 0 800 240" preserveAspectRatio="none" fill="none" focusable="false">
          {Array.from({ length: 28 }, (_, line) => (
            <path key={line} d={`M-5 ${30 + line * 7} C230 ${310 - line * 6} 450 ${-105 + line * 13} 805 ${154 - line * 4}`} />
          ))}
        </svg>
        <div className="auth-aside-inner">
          <div className="auth-brand-orb lg"><BrandMark /></div>
          <h1>SXCLAW</h1>
          <p>{text.authAsideTagline}</p>
          <ul className="auth-points">
            <li><ShieldCheck size={15} /> {text.authPoint1}</li>
            <li><Lock size={15} /> {text.authPoint2}</li>
            <li><ArrowRight size={15} /> {text.authPoint3}</li>
          </ul>
          <span className="auth-made-by">Designed by Siddharth</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <header className="auth-card-head">
            <h2>{heading}</h2>
            <p>{subheading}</p>
          </header>

          {visibleNotice !== undefined && (
            <p
              className="auth-banner"
              data-tone={authNoticeTone(visibleNotice)}
              role={authNoticeTone(visibleNotice) === 'warning' ? 'alert' : 'status'}
            >
              {authNoticeText(visibleNotice, text)}
            </p>
          )}

          {offlineOnly ? (
            <div className="auth-offline-note" role="note">
              <p>{text.authOfflineNote}</p>
              <button type="button" className="auth-primary" onClick={onContinueOffline}>
                {text.authContinueOffline} <ArrowRight size={16} />
              </button>
            </div>
          ) : isPasswordMode ? (
            <>
                <>
                  {/* Stays clickable while the browser round-trip is open: clicking
                      again restarts it (tab closed, browser never came back). Only an
                      in-flight email request disables it. It always goes through
                      Supabase's real Google OAuth — there is no local shortcut.
                      While DOMAIN_AUTH_FLOWS_ENABLED is false the hosted sign-in
                      domain isn't reachable yet, so the button is shown disabled with
                      an "available once online" note and email/password is the path. */}
                  <button
                    type="button"
                    className="auth-google-primary"
                    disabled={busy || !DOMAIN_AUTH_FLOWS_ENABLED}
                    aria-disabled={!DOMAIN_AUTH_FLOWS_ENABLED}
                    title={!DOMAIN_AUTH_FLOWS_ENABLED ? text.authGoogleSoonHint : undefined}
                    onClick={() => {
                      if (!DOMAIN_AUTH_FLOWS_ENABLED) return
                      clearMessages()
                      void window.desktopApi.auth.signInWithGoogle()
                    }}
                  >
                    {DOMAIN_AUTH_FLOWS_ENABLED && connecting && !busy ? <Loader2 size={18} className="spin" /> : <GoogleMark size={18} />}
                    {!DOMAIN_AUTH_FLOWS_ENABLED
                      ? text.authGoogleSoon
                      : connecting && !busy
                        ? text.authGoogleConnecting
                        : text.authGoogleContinue}
                  </button>
                  {!DOMAIN_AUTH_FLOWS_ENABLED ? (
                    <p className="auth-google-hint" role="note">{text.authGoogleSoonHint}</p>
                  ) : connecting && !busy ? (
                    <p className="auth-google-hint" role="status">{text.authGoogleRetryHint}</p>
                  ) : null}

                  <div className="auth-divider"><span>{text.authOrEmail}</span></div>

                  <div className="auth-tabs" role="tablist" aria-label={text.authTabsLabel}>
                    <button
                      role="tab"
                      aria-selected={mode === 'sign-in'}
                      data-active={mode === 'sign-in'}
                      onClick={() => switchMode('sign-in')}
                    >
                      {text.authTabSignIn}
                    </button>
                    <button
                      role="tab"
                      aria-selected={mode === 'sign-up'}
                      data-active={mode === 'sign-up'}
                      onClick={() => switchMode('sign-up')}
                    >
                      {text.authTabSignUp}
                    </button>
                  </div>
                </>

              <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
                {mode === 'sign-up' && (
                  <>
                    <label className="auth-field">
                      <span>{text.signupUsername}</span>
                      <div className="auth-input"><input autoComplete="nickname" value={username} disabled={busy}
                        maxLength={80} required onChange={event => setUsername(event.target.value)} /></div>
                    </label>
                    <fieldset className="signup-method" disabled={busy}>
                      <legend>{text.signupVerifyWith}</legend>
                      <label><input type="radio" name="signup-method" checked={signupMethod === 'link'}
                        onChange={() => setSignupMethod('link')} />{text.signupLink}</label>
                      <label><input type="radio" name="signup-method" checked={signupMethod === 'code'}
                        onChange={() => setSignupMethod('code')} />{text.signupCode}</label>
                    </fieldset>
                  </>
                )}
                {emailField}

                <label className="auth-field">
                  <span>{text.authPasswordLabel}</span>
                  <div className="auth-input">
                    <Lock size={16} />
                    <input
                      type="password"
                      autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                      placeholder={mode === 'sign-up' ? text.authPasswordPlaceholderNew : text.authPasswordPlaceholderExisting}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      disabled={busy}
                      minLength={8}
                      required
                    />
                  </div>
                </label>

                {mode === 'sign-in' && (
                  <button
                    type="button"
                    className="auth-link auth-link-end"
                    disabled={busy}
                    onClick={() => switchMode('reset-request')}
                  >
                    {text.authForgotPassword}
                  </button>
                )}

                {messages}

                <button type="submit" className="auth-secondary" disabled={busy}>
                  {busy ? <Loader2 size={16} className="spin" /> : null}
                  {submitLabel}
                  {!busy ? <ArrowRight size={16} /> : null}
                </button>
              </form>

              <p className="auth-fineprint">
                {text.authFineprint}
              </p>
            </>
          ) : mode === 'reset-request' ? (
                        <form className="auth-form" onSubmit={(event) => void submitResetRequest(event)} noValidate>
              {emailField}
              {messages}
              <button type="submit" className="auth-primary" disabled={busy}>
                {busy ? <Loader2 size={16} className="spin" /> : <Mail size={16} />}
                {text.authResetCodeSubmit}
              </button>
              <div className="auth-form-actions auth-form-actions-center">{backLink}</div>
            </form>
          ) : (
            <div className="auth-form">
              {mode === 'confirm-email' && signupMethod === 'code' && (
                <form className="auth-form" onSubmit={confirmCode}>
                  <label className="auth-field">
                    <span>{text.authOtpLabel}</span>
                    <div className="auth-input">
                      <input autoFocus type="text" inputMode="numeric" autoComplete="one-time-code"
                        value={code} disabled={busy}
                        onChange={event => setCode(event.target.value.replace(/\D/gu, '').slice(0, 10))} />
                    </div>
                  </label>
                  <button className="auth-primary" type="submit" disabled={busy || code.length < 6}>
                    {text.authVerifySubmit}
                  </button>
                </form>
              )}
              {messages}
              {resendRow}
            </div>
          )}

          {/* LOCAL-FIRST ESCAPE: offline stays reachable on every auth screen, not
              only when hosted auth is unconfigured. The local-first promise ("chats,
              memory and keys stay on your machine") must never depend on a hosted
              endpoint being up. Styled quiet: sign-in remains the primary path. */}
          {!offlineOnly && (
            <div className="auth-offline-escape">
              <button type="button" className="auth-link" disabled={busy} onClick={onContinueOffline}>
                {text.authContinueOffline} <ArrowRight size={14} />
              </button>
            </div>
          )}
        <PrivacyNotice label={text.privacyPolicy} close={text.titleBarClose} />
        </div>
      </main>
    </div>
  )
}

function GoogleMark({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}
