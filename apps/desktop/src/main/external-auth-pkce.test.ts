import { describe, expect, it } from 'vitest'
import {
  codeChallengeS256,
  createPkcePair,
  ExternalAuthError,
  validateAuthorizationResponse,
  validateDiscovery,
  validateIssuer,
  validateLoopbackRedirect
} from './external-auth-pkce'

const codeOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(ExternalAuthError)
    return (error as ExternalAuthError).code
  }
  throw new Error('Expected an ExternalAuthError.')
}

describe('external OAuth foundations', () => {
  it('matches the RFC 7636 S256 test vector', () => {
    expect(codeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    const pair = createPkcePair()
    expect(pair.method).toBe('S256')
    expect(pair.verifier.length).toBeGreaterThanOrEqual(43)
    expect(codeChallengeS256(pair.verifier)).toBe(pair.challenge)
    expect(codeOf(() => codeChallengeS256('too-short'))).toBe('E-AUTH-PKCE-VERIFIER')
  })

  it('refuses state mismatch, provider errors and a missing code', () => {
    expect(validateAuthorizationResponse({ state: 'state-1234567890', expectedState: 'state-1234567890', code: 'abc', error: null }))
      .toEqual({ code: 'abc' })
    expect(codeOf(() => validateAuthorizationResponse({ state: 'other-state-123', expectedState: 'state-1234567890', code: 'abc', error: null })))
      .toBe('E-AUTH-OAUTH-STATE')
    expect(codeOf(() => validateAuthorizationResponse({ state: 'state-1234567890', expectedState: 'state-1234567890', code: null, error: 'access_denied' })))
      .toBe('E-AUTH-OAUTH-PROVIDER')
    expect(codeOf(() => validateAuthorizationResponse({ state: 'state-1234567890', expectedState: 'state-1234567890', code: null, error: null })))
      .toBe('E-AUTH-OAUTH-CODE')
  })

  it('accepts only HTTPS issuers or an explicit loopback fixture, and loopback redirects', () => {
    expect(validateIssuer('https://accounts.example.com').protocol).toBe('https:')
    expect(codeOf(() => validateIssuer('http://accounts.example.com'))).toBe('E-AUTH-OAUTH-ISSUER')
    expect(validateIssuer('http://127.0.0.1:5555', { allowLoopbackHttp: true }).port).toBe('5555')
    expect(codeOf(() => validateIssuer('https://user:pass@accounts.example.com'))).toBe('E-AUTH-OAUTH-ISSUER')
    expect(validateLoopbackRedirect('http://127.0.0.1:43123/callback').port).toBe('43123')
    expect(codeOf(() => validateLoopbackRedirect('https://app.example.com/callback'))).toBe('E-AUTH-OAUTH-REDIRECT')
    expect(codeOf(() => validateLoopbackRedirect('http://127.0.0.1/callback'))).toBe('E-AUTH-OAUTH-REDIRECT')
  })

  it('validates discovery issuer echo, S256 support and endpoints', () => {
    const discovery = validateDiscovery({
      issuer: 'https://accounts.example.com',
      authorization_endpoint: 'https://accounts.example.com/authorize',
      token_endpoint: 'https://accounts.example.com/token',
      jwks_uri: 'https://accounts.example.com/jwks',
      code_challenge_methods_supported: ['S256']
    }, 'https://accounts.example.com')
    expect(discovery.tokenEndpoint).toBe('https://accounts.example.com/token')
    expect(codeOf(() => validateDiscovery({
      issuer: 'https://accounts.example.com',
      authorization_endpoint: 'https://accounts.example.com/authorize',
      token_endpoint: 'https://accounts.example.com/token',
      code_challenge_methods_supported: ['plain']
    }, 'https://accounts.example.com'))).toBe('E-AUTH-OAUTH-PKCE')
    expect(codeOf(() => validateDiscovery({
      issuer: 'https://evil.example.com',
      authorization_endpoint: 'https://evil.example.com/authorize',
      token_endpoint: 'https://evil.example.com/token',
      code_challenge_methods_supported: ['S256']
    }, 'https://accounts.example.com'))).toBe('E-AUTH-OAUTH-ISSUER')
  })
})
