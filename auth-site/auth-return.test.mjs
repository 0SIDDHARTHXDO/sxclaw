import { describe, expect, it } from 'vitest'
import {
  appLinkFor,
  describeDelivered,
  describeReturn,
  passwordUpdateError,
  PASSWORD_UPDATED_LINK,
  readAuthReturn,
  readLoopbackPort,
  readRecovery,
  validateNewPassword
} from './public/assets/auth-return.js'
import { assertPublishableKey, supabaseOrigin } from './build.mjs'

const SITE = 'https://sidhuop.dpdns.org'

describe('readAuthReturn / appLinkFor — the callback page', () => {
  it('explains the signup policy without relaying raw provider text to the desktop', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google#error=access_denied&error_description=SXCLAW+signup+requires+private-text`)
    expect(describeReturn(result).body).toContain('@gmail.com')
    expect(appLinkFor(result)).toBe('axiom://auth-callback?flow=google&error=signup_email_restricted')
  })
  it('hands a Google PKCE code to the app with only the code and our flow name', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google&code=6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11`)
    expect(result).toEqual({ kind: 'code', flow: 'google', code: '6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11' })
    expect(appLinkFor(result)).toBe('axiom://auth-callback?flow=google&code=6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11')
    expect(describeReturn(result).openApp).toBe(true)
  })

  it('never forwards anything but the fixed app scheme — extra parameters are dropped', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=signup&code=abcdef123456&redirect_to=https://evil.example&next=//evil.example`)
    const link = appLinkFor(result)
    expect(link).toBe('axiom://auth-callback?flow=signup&code=abcdef123456')
    expect(link).not.toContain('evil')
  })

  it('ignores an unknown flow name instead of passing it on', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=javascript:alert(1)&code=abcdef123456`)
    expect(result.flow).toBeNull()
    expect(appLinkFor(result)).toBe('axiom://auth-callback?code=abcdef123456')
  })

  it('rejects a malformed code rather than forwarding it', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google&code=${encodeURIComponent('<script>')}`)
    expect(result.kind).toBe('invalid')
    expect(appLinkFor(result)).toBeNull()
  })

  it('maps a cancelled Google consent and tells the waiting app', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google&error=access_denied&error_description=The+user+denied`)
    expect(result).toEqual({ kind: 'error', flow: 'google', errorCode: 'access_denied' })
    expect(describeReturn(result).title).toMatch(/cancelled/i)
    expect(describeReturn(result).openApp).toBe(true)
    expect(appLinkFor(result)).toBe('axiom://auth-callback?flow=google&error=access_denied')
  })

  it('prefers Supabase\'s precise error_code (e.g. an expired email link) and never shows its raw text', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=signup#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=`)
    expect(result).toEqual({ kind: 'error', flow: 'signup', errorCode: 'otp_expired' })
    const view = describeReturn(result)
    expect(view.title).toMatch(/expired/i)
    expect(view.body).not.toMatch(/invalid or has expired/)
    expect(view.openApp).toBe(false)
  })

  it('sanitises an attacker-supplied error code', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?error=${encodeURIComponent('"><img src=x>')}`)
    expect(result.errorCode).toBe('unknown')
  })

  it('never forwards implicit-flow tokens found in the fragment', () => {
    const result = readAuthReturn(`${SITE}/auth/callback#access_token=secret-token&refresh_token=r&type=signup`)
    expect(result).toEqual({ kind: 'implicit', flow: null, type: 'signup' })
    expect(appLinkFor(result)).toBeNull()
    expect(JSON.stringify(result)).not.toContain('secret-token')
  })

  it('recognises the first half of a secure email change', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=email_change&message=Confirmation+link+accepted`)
    expect(result.kind).toBe('partial')
    expect(describeReturn(result).title).toMatch(/one more step/i)
  })

  it('explains a bare visit', () => {
    expect(readAuthReturn(`${SITE}/auth/callback`).kind).toBe('empty')
  })
})

describe('loopback delivery — the path that works without the axiom:// handler', () => {
  it('reads the port the app advertises and ignores anything else', () => {
    expect(readLoopbackPort(`${SITE}/auth/callback?flow=google&code=abcdef123456&port=47832`)).toBe(47832)
    expect(readLoopbackPort(`${SITE}/auth/callback?flow=google`)).toBeNull()
    expect(readLoopbackPort(`${SITE}/auth/callback?port=0`)).toBeNull()
    expect(readLoopbackPort(`${SITE}/auth/callback?port=99999`)).toBeNull()
    expect(readLoopbackPort(`${SITE}/auth/callback?port=${encodeURIComponent('80);alert(1')}`)).toBeNull()
  })

  it('says the app is signing in once the code was accepted', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google&code=6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11`)
    const view = describeDelivered(result)
    expect(view.tone).toBe('success')
    expect(view.title).toMatch(/Signed in to SXCLAW/)
    // No stale "click Open" instruction once delivery actually happened.
    expect(view.body).not.toMatch(/choose Open/i)
  })

  it('keeps the flow-specific wording for a confirmed email', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=email_change&code=abcdef123456`)
    expect(describeDelivered(result).title).toMatch(/Email change confirmed/)
  })

  it('shows the same explanation for an error delivered over loopback', () => {
    const result = readAuthReturn(`${SITE}/auth/callback?flow=google&error=access_denied`)
    expect(describeDelivered(result)).toEqual(expect.objectContaining({ title: expect.stringMatching(/cancelled/i) }))
  })
})

describe('readRecovery — the reset page', () => {
  it('accepts a live recovery token from the fragment', () => {
    const href = `${SITE}/auth/reset#access_token=tok&expires_at=2000&refresh_token=r&token_type=bearer&type=recovery`
    expect(readRecovery(href, 1000)).toEqual({ kind: 'ready', accessToken: 'tok' })
  })

  it('treats an already-expired token as an expired link', () => {
    const href = `${SITE}/auth/reset#access_token=tok&expires_at=900&type=recovery`
    expect(readRecovery(href, 1000)).toEqual({ kind: 'error', errorCode: 'otp_expired' })
  })

  it('refuses tokens that are not for password recovery', () => {
    expect(readRecovery(`${SITE}/auth/reset#access_token=tok&type=signup`, 1000)).toEqual({ kind: 'missing' })
    expect(readRecovery(`${SITE}/auth/reset`, 1000)).toEqual({ kind: 'missing' })
  })

  it('surfaces Supabase\'s expired-link error', () => {
    expect(readRecovery(`${SITE}/auth/reset#error=access_denied&error_code=otp_expired`, 1000)).toEqual({ kind: 'error', errorCode: 'otp_expired' })
  })
})

describe('password rules and errors', () => {
  it('validates before calling Supabase', () => {
    expect(validateNewPassword('short', 'short')).toMatch(/8 characters/)
    expect(validateNewPassword('long-enough-1', 'different-1')).toMatch(/match/)
    expect(validateNewPassword('x'.repeat(73), 'x'.repeat(73))).toMatch(/72/)
    expect(validateNewPassword('long-enough-1', 'long-enough-1')).toBeNull()
  })

  it('maps Supabase update failures to plain sentences', () => {
    expect(passwordUpdateError(422, 'same_password').message).toMatch(/different/)
    expect(passwordUpdateError(422, 'weak_password').message).toMatch(/weak/)
    expect(passwordUpdateError(429, null).message).toMatch(/Too many/)
    expect(passwordUpdateError(401, null)).toEqual(expect.objectContaining({ retry: false }))
    expect(passwordUpdateError(403, 'session_not_found').message).toMatch(/expired/)
  })

  it('offers only the fixed "password updated" app link', () => {
    expect(PASSWORD_UPDATED_LINK).toBe('axiom://auth-callback?flow=password_updated')
  })
})

describe('build guards — only public configuration can ship', () => {
  const jwt = (role) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`

  it('accepts publishable and anon keys', () => {
    expect(() => assertPublishableKey('sb_publishable_abcdefghijklmnopqrstuv')).not.toThrow()
    expect(() => assertPublishableKey(jwt('anon'))).not.toThrow()
  })

  it('refuses secret and service_role keys', () => {
    expect(() => assertPublishableKey('sb_secret_abcdefghijklmnopqrstuvwxyz')).toThrow(/SECRET/)
    expect(() => assertPublishableKey(jwt('service_role'))).toThrow(/service_role/)
    expect(() => assertPublishableKey('')).toThrow()
  })

  it('requires an https Supabase URL', () => {
    expect(supabaseOrigin('https://abc.supabase.co/')).toBe('https://abc.supabase.co')
    expect(() => supabaseOrigin('http://abc.supabase.co')).toThrow(/https/)
  })
})
