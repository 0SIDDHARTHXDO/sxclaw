/**
 * External OAuth/OIDC broker foundations (Session N, Phase N6).
 *
 * This module is deliberately NOT an integration. It provides the small,
 * testable protocol pieces a future registered-client flow must use:
 * PKCE S256, state matching, issuer/endpoint validation and a loopback redirect
 * check. No client id, secret, issuer or token exists here. The current product
 * authentication remains the local `sxclaw.local` provider.
 */

import { createHash, randomBytes } from 'node:crypto'

export class ExternalAuthError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ExternalAuthError'
    this.code = code
  }
}

const BASE64URL = /^[A-Za-z0-9_-]+$/u
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0:0:0:0:0:0:0:1'])

/** RFC 7636 allows 43..128 characters from the unreserved set. */
export const createCodeVerifier = (): string => randomBytes(48).toString('base64url').slice(0, 64)

export const codeChallengeS256 = (verifier: string): string => {
  if (verifier.length < 43 || verifier.length > 128 || !BASE64URL.test(verifier)) {
    throw new ExternalAuthError('E-AUTH-PKCE-VERIFIER', 'The PKCE verifier must be 43–128 unreserved characters.')
  }
  return createHash('sha256').update(verifier, 'ascii').digest('base64url')
}

export interface PkcePair {
  readonly verifier: string
  readonly challenge: string
  readonly method: 'S256'
}

export const createPkcePair = (verifier = createCodeVerifier()): PkcePair => ({
  verifier,
  challenge: codeChallengeS256(verifier),
  method: 'S256'
})

/**
 * Validate the authorization response BEFORE any token request.
 *
 * `error` is the provider's `error` parameter. A response that carries both a
 * code and an error is refused; state is compared byte-for-byte.
 */
export const validateAuthorizationResponse = (input: {
  readonly state: string | null
  readonly expectedState: string
  readonly code: string | null
  readonly error: string | null
}): { readonly code: string } => {
  if (input.expectedState.length < 16) {
    throw new ExternalAuthError('E-AUTH-OAUTH-STATE', 'The expected OAuth state was not generated correctly.')
  }
  if (input.state !== input.expectedState) {
    throw new ExternalAuthError('E-AUTH-OAUTH-STATE', 'The authorization response state did not match; the sign-in was refused.')
  }
  if (input.error !== null) {
    throw new ExternalAuthError('E-AUTH-OAUTH-PROVIDER', `The provider refused authorization: ${input.error.slice(0, 120)}.`)
  }
  if (input.code === null || input.code.length === 0 || input.code.length > 4_096) {
    throw new ExternalAuthError('E-AUTH-OAUTH-CODE', 'The provider returned no authorization code.')
  }
  return { code: input.code }
}

/**
 * An issuer must be HTTPS with no credentials, query or fragment. HTTP is only
 * accepted for an explicit loopback fixture (`127.0.0.1`/`localhost`), never for
 * a real provider.
 */
export const validateIssuer = (issuer: string, options: { readonly allowLoopbackHttp?: boolean } = {}): URL => {
  let parsed: URL
  try { parsed = new URL(issuer) } catch {
    throw new ExternalAuthError('E-AUTH-OAUTH-ISSUER', 'The OAuth issuer is not a valid URL.')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new ExternalAuthError('E-AUTH-OAUTH-ISSUER', 'Credentials in the issuer URL are not accepted.')
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new ExternalAuthError('E-AUTH-OAUTH-ISSUER', 'The issuer URL must not contain a query or fragment.')
  }
  if (parsed.protocol !== 'https:') {
    const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
    if (parsed.protocol !== 'http:' || options.allowLoopbackHttp !== true || !LOOPBACK_HOSTS.has(host)) {
      throw new ExternalAuthError('E-AUTH-OAUTH-ISSUER', 'Only an HTTPS issuer (or an explicit loopback fixture) is accepted.')
    }
  }
  return parsed
}

/** Redirect must come back to a loopback HTTP origin on an explicit port. */
export const validateLoopbackRedirect = (redirectUri: string): URL => {
  let parsed: URL
  try { parsed = new URL(redirectUri) } catch {
    throw new ExternalAuthError('E-AUTH-OAUTH-REDIRECT', 'The redirect URI is not a valid URL.')
  }
  const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(host)) {
    throw new ExternalAuthError('E-AUTH-OAUTH-REDIRECT', 'The redirect must target a loopback HTTP address.')
  }
  if (parsed.port === '') {
    throw new ExternalAuthError('E-AUTH-OAUTH-REDIRECT', 'The redirect must use an explicit loopback port.')
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') {
    throw new ExternalAuthError('E-AUTH-OAUTH-REDIRECT', 'The redirect URI contains unsupported components.')
  }
  return parsed
}

/**
 * Minimal OpenID discovery validation. It insists on an issuer echo and S256
 * support, so a caller can never silently fall back to plain PKCE or a different
 * tenant than the one it asked for.
 */
export interface ValidatedDiscovery {
  readonly issuer: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly jwksUri: string
}

export const validateDiscovery = (
  document: Record<string, unknown>,
  expectedIssuer: string,
  options: { readonly allowLoopbackHttp?: boolean } = {}
): ValidatedDiscovery => {
  const issuer = validateIssuer(expectedIssuer, options)
  if (document['issuer'] !== issuer.toString() && document['issuer'] !== expectedIssuer) {
    throw new ExternalAuthError('E-AUTH-OAUTH-ISSUER', 'The discovery document belongs to a different issuer.')
  }
  const methods = Array.isArray(document['code_challenge_methods_supported'])
    ? document['code_challenge_methods_supported']
    : []
  if (!methods.includes('S256')) {
    throw new ExternalAuthError('E-AUTH-OAUTH-PKCE', 'The provider does not advertise PKCE S256.')
  }
  const endpoint = (name: string, required: boolean): string => {
    const value = document[name]
    if (typeof value !== 'string' || value.length === 0 || value.length > 2_048) {
      if (required) throw new ExternalAuthError('E-AUTH-OAUTH-DISCOVERY', `Discovery is missing ${name}.`)
      return ''
    }
    validateIssuer(value, options)
    return value
  }
  return {
    issuer: issuer.toString(),
    authorizationEndpoint: endpoint('authorization_endpoint', true),
    tokenEndpoint: endpoint('token_endpoint', true),
    jwksUri: endpoint('jwks_uri', false)
  }
}
