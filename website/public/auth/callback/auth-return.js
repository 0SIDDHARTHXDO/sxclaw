// SXCLAW auth website — pure logic shared by the callback and reset pages.
//
// Supabase Auth sends the browser here after Google sign-in and after an email
// link (confirm sign-up, change email, reset password). This module only READS
// that return URL and decides what to show; it never trusts it for navigation:
// the only places a page ever sends the browser are the fixed SXCLAW app scheme
// (axiom://auth-callback, with nothing but a validated code / error code and our
// own flow name) and this site's own /auth/reset page. So there is no open
// redirect, and tokens in a URL fragment are never forwarded anywhere.
//
// No dependencies, no DOM access: unit-tested in auth-site/auth-return.test.mjs.

export const APP_CALLBACK = 'axiom://auth-callback'

/**
 * Loopback receiver port the app advertises on its redirect URL (`&port=`).
 * When present, the page hands the code to the running app over 127.0.0.1
 * first, because the `axiom://` link does nothing at all on a machine where the
 * protocol is not registered — which is what left users stuck on this page.
 * @param {string} href
 * @returns {number | null}
 */
export function readLoopbackPort(href) {
  const raw = new URL(href).searchParams.get('port')
  if (raw === null || !/^\d{2,5}$/.test(raw)) return null
  const port = Number(raw)
  return port >= 1024 && port <= 65535 ? port : null
}

/** Flows whose one-time code the desktop app redeems (it holds the PKCE verifier). */
const APP_FLOWS = new Set(['google', 'signup', 'email_change'])
/** Supabase auth codes are UUIDs; accept a conservative URL-safe superset. */
const CODE_PATTERN = /^[A-Za-z0-9._~-]{8,256}$/
/** Supabase error codes are short snake_case identifiers. */
const ERROR_CODE_PATTERN = /^[a-z0-9_]{1,64}$/
const IMPLICIT_TYPES = new Set(['signup', 'email_change', 'recovery', 'invite', 'magiclink'])

/**
 * Classifies a return URL. Query parameters come from PKCE redirects; the
 * fragment carries implicit-flow tokens and Supabase's error copy.
 * @param {string} href
 */
export function readAuthReturn(href) {
  const url = new URL(href)
  const query = url.searchParams
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''))
  const pick = (key) => query.get(key) ?? fragment.get(key)
  const rawFlow = query.get('flow')
  const flow = rawFlow !== null && APP_FLOWS.has(rawFlow) ? rawFlow : null

  const rawError = pick('error_code') ?? pick('error')
  if (rawError !== null || pick('error_description') !== null) {
    // Turn the hook rejection into a fixed code. Never forward URL-supplied prose.
    if (flow === 'google' && pick('error_description')?.startsWith('SXCLAW signup requires ')) {
      return { kind: 'error', flow, errorCode: 'signup_email_restricted' }
    }
    const errorCode = rawError !== null && ERROR_CODE_PATTERN.test(rawError) ? rawError : 'unknown'
    return { kind: 'error', flow, errorCode }
  }

  if (fragment.get('access_token') !== null) {
    const type = fragment.get('type')
    return { kind: 'implicit', flow, type: type !== null && IMPLICIT_TYPES.has(type) ? type : null }
  }

  const code = query.get('code')
  if (code !== null) {
    return CODE_PATTERN.test(code) ? { kind: 'code', flow, code } : { kind: 'invalid', flow }
  }

  // "Secure email change": the first of the two links confirms one address and
  // returns with a message asking for the other. We never display that text.
  if (pick('message') !== null) return { kind: 'partial', flow }

  return { kind: 'empty', flow }
}

/**
 * The app link for a return, or null when the app has nothing to do with it.
 * Carries only a validated code or error code plus our own flow name.
 */
export function appLinkFor(result) {
  const params = new URLSearchParams()
  if (result.flow !== null) params.set('flow', result.flow)
  if (result.kind === 'code') params.set('code', result.code)
  else if (result.kind === 'error') params.set('error', result.errorCode)
  else return null
  return `${APP_CALLBACK}?${params.toString()}`
}

/** The fixed app link the reset page offers after a successful password change. */
export const PASSWORD_UPDATED_LINK = `${APP_CALLBACK}?flow=password_updated`

const ERROR_COPY = {
  signup_email_restricted: {
    title: 'Choose a personal account',
    body: 'For a new account, choose a personal @gmail.com address in Google or sign up in SXCLAW with an @outlook.com, @hotmail.com, @live.com or @msn.com address. Use your address without a +tag.'
  },
  access_denied: {
    title: 'Sign-in was cancelled',
    body: 'Google sign-in was cancelled before it finished. Go back to SXCLAW and try again whenever you’re ready.'
  },
  otp_expired: {
    title: 'This link has expired',
    body: 'Email links from SXCLAW work for a limited time. Open SXCLAW and request a new one.'
  },
  flow_state_expired: {
    title: 'This link can no longer be used',
    body: 'It took too long to come back from sign-in. Go back to SXCLAW and start again.'
  },
  flow_state_not_found: {
    title: 'This link can no longer be used',
    body: 'This sign-in link was already used or has expired. Go back to SXCLAW and start again.'
  },
  bad_code_verifier: {
    title: 'This link can no longer be used',
    body: 'This sign-in link belongs to a different sign-in attempt. Go back to SXCLAW and start again.'
  },
  email_address_not_authorized: {
    title: 'We couldn’t email that address',
    body: 'SXCLAW can’t send email to that address yet. Try a different address in SXCLAW.'
  },
  server_error: {
    title: 'Something went wrong on our side',
    body: 'SXCLAW sign-in hit a temporary problem. Please try again in a moment.'
  },
  unexpected_failure: {
    title: 'Something went wrong on our side',
    body: 'SXCLAW sign-in hit a temporary problem. Please try again in a moment.'
  }
}

const GENERIC_ERROR = {
  title: 'Sign-in couldn’t be completed',
  body: 'Something interrupted sign-in. Go back to SXCLAW and try again.'
}

/**
 * What the callback page shows for a return, and whether it opens the app
 * by itself. `tone` is one of success | info | warning.
 */
export function describeReturn(result) {
  switch (result.kind) {
    case 'code':
      if (result.flow === 'signup') {
        return {
          tone: 'success',
          title: 'Email confirmed',
          body: 'Your SXCLAW account is active. We’re opening SXCLAW to sign you in. If it doesn’t open — or you’re on a different device — go back to SXCLAW and sign in with your email and password.',
          openApp: true
        }
      }
      if (result.flow === 'email_change') {
        return {
          tone: 'success',
          title: 'Email change confirmed',
          body: 'Your SXCLAW sign-in email is updated. We’re letting SXCLAW know; you can close this tab.',
          openApp: true
        }
      }
      return {
        tone: 'info',
        title: 'Signing you in to SXCLAW…',
        body: 'Your browser will ask to open SXCLAW — choose Open. After that you can close this tab.',
        openApp: true
      }
    case 'error': {
      const copy = ERROR_COPY[result.errorCode] ?? GENERIC_ERROR
      // A waiting Google sign-in in the app is told right away so its button resets.
      return { tone: 'warning', title: copy.title, body: copy.body, openApp: result.flow === 'google' }
    }
    case 'implicit':
      if (result.type === 'email_change') {
        return { tone: 'success', title: 'Email address updated', body: 'Your SXCLAW sign-in email is updated. You can close this tab.', openApp: false }
      }
      return { tone: 'success', title: 'Email confirmed', body: 'Your SXCLAW account is active. Go back to SXCLAW and sign in.', openApp: false }
    case 'partial':
      return {
        tone: 'info',
        title: 'One more step',
        body: 'We’ve confirmed this address. Now open the confirmation link we sent to your other email address to finish changing it.',
        openApp: false
      }
    case 'invalid':
      return { tone: 'warning', title: 'This link isn’t valid', body: 'This link looks damaged or incomplete. Go back to SXCLAW and try again.', openApp: false }
    default:
      return {
        tone: 'info',
        title: 'Nothing to finish here',
        body: 'This page completes SXCLAW sign-in and email links. Open SXCLAW to sign in.',
        openApp: false
      }
  }
}

/**
 * What the page shows once the app confirmed it received the code over
 * loopback: the sign-in is genuinely under way, so this is not "click to open
 * the app" copy any more. `appSignedIn` is false when the app took the code but
 * could not complete the sign-in — the page must not claim success then.
 */
export function describeDelivered(result, appSignedIn = true) {
  if (!appSignedIn) {
    return {
      tone: 'warning',
      title: 'SXCLAW couldn’t finish signing in',
      body: 'The SXCLAW window is open — it explains what went wrong. Try again from there whenever you’re ready.'
    }
  }
  if (result.kind === 'code' && result.flow === 'signup') {
    return {
      tone: 'success',
      title: 'Email confirmed',
      body: 'Your SXCLAW account is active and SXCLAW is signing you in on this computer. You can close this tab.'
    }
  }
  if (result.kind === 'code' && result.flow === 'email_change') {
    return {
      tone: 'success',
      title: 'Email change confirmed',
      body: 'Your SXCLAW sign-in email is updated. You can close this tab.'
    }
  }
  if (result.kind === 'code') {
    return {
      tone: 'success',
      title: 'Signed in to SXCLAW',
      body: 'SXCLAW is signing you in on this computer. You can close this tab.'
    }
  }
  // Errors keep the explanation they already had; only the delivery differs.
  const view = describeReturn(result)
  return { tone: view.tone, title: view.title, body: view.body }
}

/**
 * Reads a password-recovery return (implicit flow: tokens in the fragment).
 * @param {string} href
 * @param {number} nowSeconds
 */
export function readRecovery(href, nowSeconds) {
  const result = readAuthReturn(href)
  if (result.kind === 'error') return { kind: 'error', errorCode: result.errorCode }
  const fragment = new URLSearchParams(new URL(href).hash.replace(/^#/, ''))
  const accessToken = fragment.get('access_token')
  if (accessToken === null || fragment.get('type') !== 'recovery') return { kind: 'missing' }
  const expiresAt = Number(fragment.get('expires_at'))
  if (Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt <= nowSeconds) return { kind: 'error', errorCode: 'otp_expired' }
  return { kind: 'ready', accessToken }
}

/** Supabase stores bcrypt hashes, which ignore anything past 72 bytes. */
const MAX_PASSWORD_BYTES = 72

/** Client-side checks before asking Supabase (which stays authoritative). */
export function validateNewPassword(password, confirmation) {
  if (password.length < 8) return 'Use at least 8 characters.'
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return 'Use at most 72 characters.'
  if (password !== confirmation) return 'The two passwords don’t match.'
  return null
}

/**
 * Turns a failed "update password" response into the sentence to show.
 * @param {number} status
 * @param {string | null} code Supabase error code (header or body), if any
 */
export function passwordUpdateError(status, code) {
  if (code === 'same_password') return { message: 'Choose a password that’s different from your current one.', retry: true }
  if (code === 'weak_password') return { message: 'That password is too weak. Use a longer mix of letters, numbers and symbols.', retry: true }
  if (status === 429 || code === 'over_request_rate_limit') return { message: 'Too many attempts. Wait a minute and try again.', retry: true }
  if (status === 401 || status === 403 || code === 'bad_jwt' || code === 'session_not_found' || code === 'user_not_found') {
    return { message: 'This reset link has expired. Open SXCLAW and request a new one.', retry: false }
  }
  if (status >= 500) return { message: 'SXCLAW sign-in hit a temporary problem. Please try again.', retry: true }
  return { message: 'Your password couldn’t be updated. Please try again.', retry: true }
}
