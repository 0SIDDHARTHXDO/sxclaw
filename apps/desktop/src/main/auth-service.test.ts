import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { createSecretReference, EncryptedFileSecretStore, type EncryptionCodec } from '@openassist/secure-storage'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthService, type AuthServiceOptions } from './auth-service'

vi.mock('electron', () => ({
  shell: { openExternal: vi.fn(async () => undefined) }
}))

class FakeCodec implements EncryptionCodec {
  isAvailable(): boolean {
    return true
  }

  encryptString(plaintext: string): Buffer {
    return Buffer.from(`enc:${plaintext}`, 'utf8')
  }

  decryptString(ciphertext: Buffer): string {
    const value = ciphertext.toString('utf8')
    if (!value.startsWith('enc:')) throw new Error('corrupt')
    return value.slice(4)
  }
}

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const REFRESH_REF = createSecretReference('auth-supabase-refresh-token')
const SITE = 'https://sxclaw.example'

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const FIXED_PKCE = { verifier: 'verifier-abc', challenge: 'challenge-abc' }

interface RecordedRequest {
  readonly url: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: Record<string, unknown> | null
}

/** A fetch fake that records every request and answers from a queue. */
function scriptedFetch(...responses: Array<() => Response>): { fetchImpl: typeof fetch; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({
      url: String(url),
      method: String(init.method),
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body === undefined ? null : JSON.parse(String(init.body)) as Record<string, unknown>
    })
    const next = responses.shift()
    if (next === undefined) throw new Error('unexpected request')
    return next()
  }) as unknown as typeof fetch
  return { fetchImpl, requests }
}

/** Distinct verifier/challenge per flow, so a test can tell which one was used. */
function countingPkce(): () => { verifier: string; challenge: string } {
  let n = 0
  return () => {
    n += 1
    return { verifier: `verifier-${n}`, challenge: `challenge-${n}` }
  }
}

function createService(fetchImpl?: typeof fetch, extra: Partial<AuthServiceOptions> = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-auth-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  const secretStore = new EncryptedFileSecretStore(join(directory, 'secrets'), new FakeCodec())
  const onStatusChange = vi.fn()
  const options: AuthServiceOptions = {
    database,
    secretStore,
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon-key',
    redirectUri: 'axiom://auth-callback',
    onStatusChange,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
    generatePkce: () => FIXED_PKCE,
    ...extra
  }
  const service = new AuthService(options)
  return { database, secretStore, service, onStatusChange, options }
}

const sessionPayload = {
  access_token: 'access-123',
  refresh_token: 'refresh-456',
  expires_in: 3600,
  user: {
    id: 'user-1',
    email: 'person@example.com',
    user_metadata: { full_name: 'Person Example', avatar_url: 'https://img/avatar.png' }
  }
}

const signedInUser = { id: 'user-1', email: 'person@example.com', name: 'Person Example', avatarUrl: 'https://img/avatar.png' }

async function signIn(service: AuthService): Promise<void> {
  const result = await service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
  expect(result.ok).toBe(true)
}

describe('AuthService', () => {
  it('retires a late password response on sign-out and does not cache or follow auth redirects', async () => {
    let respond!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { respond = resolve })
    const request = vi.fn(async (_url: unknown, _init?: RequestInit) => pending)
    const { service, secretStore } = createService(request)
    const signingIn = service.signInWithPassword('person@example.com', 'fixture')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error', cache: 'no-store' })
    await service.signOut()
    respond(jsonResponse(sessionPayload))
    expect((await signingIn).ok).toBe(false)
    expect(service.currentUserId()).toBeNull()
    expect(await secretStore.has(REFRESH_REF)).toBe(false)
  })

  it('rejects a refreshed session belonging to a different saved account', async () => {
    const request = vi.fn(async () => jsonResponse({ ...sessionPayload, user: { ...signedInUser, id: 'user-2' } }))
    const { service, secretStore, database } = createService(request)
    database.settings.set('auth.user', signedInUser)
    await secretStore.set(REFRESH_REF, 'fixture-refresh')
    await service.restore()
    expect(service.currentUserId()).toBeNull()
    expect(await secretStore.has(REFRESH_REF)).toBe(false)
  })

  it('cannot resurrect a session when a restore finishes after sign-out', async () => {
    let respond!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { respond = resolve })
    const request = vi.fn(async () => pending)
    const { service, secretStore, database } = createService(request)
    database.settings.set('auth.user', signedInUser)
    await secretStore.set(REFRESH_REF, 'fixture-refresh')
    const restoring = service.restore()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    await service.signOut()
    respond(jsonResponse(sessionPayload))
    await restoring
    expect(service.currentUserId()).toBeNull()
    expect(await secretStore.has(REFRESH_REF)).toBe(false)
  })

  it('starts signed out', () => {
    const { service } = createService()
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('opens the Google authorize URL with a PKCE challenge and enters connecting state', async () => {
    const { service, onStatusChange } = createService(async () => jsonResponse(sessionPayload))
    await service.signInWithGoogle()
    expect(onStatusChange).toHaveBeenCalledWith({ ok: true, data: { state: 'connecting' } })

    const shellModule = await import('electron')
    const openExternalMock = shellModule.shell.openExternal as unknown as { mock: { calls: unknown[][] } }
    const calledUrl = new URL(String(openExternalMock.mock.calls.at(-1)?.[0]))
    expect(calledUrl.origin + calledUrl.pathname).toBe('https://example.supabase.co/auth/v1/authorize')
    expect(calledUrl.searchParams.get('provider')).toBe('google')
    expect(calledUrl.searchParams.get('code_challenge')).toBe(FIXED_PKCE.challenge)
    expect(calledUrl.searchParams.get('code_challenge_method')).toBe('s256')
    // Without a website, Supabase returns straight to the app's own scheme.
    expect(calledUrl.searchParams.get('redirect_to')).toBe('axiom://auth-callback')
  })

  it('with the SXCLAW website configured, Google returns via <site>/auth/callback?flow=google', async () => {
    const { service } = createService(async () => jsonResponse(sessionPayload), { siteUrl: SITE })
    await service.signInWithGoogle()
    const shellModule = await import('electron')
    const openExternalMock = shellModule.shell.openExternal as unknown as { mock: { calls: unknown[][] } }
    const calledUrl = new URL(String(openExternalMock.mock.calls.at(-1)?.[0]))
    expect(calledUrl.searchParams.get('redirect_to')).toBe(`${SITE}/auth/callback?flow=google`)
  })

  it('tells the website which loopback port to deliver the code to when the receiver is up', async () => {
    const { service } = createService(async () => jsonResponse(sessionPayload), { siteUrl: SITE, loopbackPort: 47832 })
    await service.signInWithGoogle()
    const shellModule = await import('electron')
    const openExternalMock = shellModule.shell.openExternal as unknown as { mock: { calls: unknown[][] } }
    const calledUrl = new URL(String(openExternalMock.mock.calls.at(-1)?.[0]))
    expect(calledUrl.searchParams.get('redirect_to')).toBe(`${SITE}/auth/callback?flow=google&port=47832`)
  })

  it('redeems simultaneous browser and app-link deliveries once and broadcasts the signed-in session', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload))
    const origin = 'https://www.sxclawai.com'
    const { service } = createService(fetchImpl, { googleReturnOrigin: origin, loopbackPort: 47832 })
    await service.signInWithGoogle()
    const { shell } = await import('electron')
    const authorize = new URL(String(vi.mocked(shell.openExternal).mock.calls.at(-1)?.[0]))
    expect(authorize.searchParams.get('redirect_to')).toBe(origin + '/auth/callback/?flow=google&port=47832')
    const [outcome] = await Promise.all([
      service.handleLoopbackDelivery({flow:'google',code:'fixture-google-01',error:null}),
      service.handleDeepLink('axiom://auth-callback?flow=google&code=fixture-google-01')
    ])
    expect(outcome).toBe('signed-in')
    expect(requests).toHaveLength(1)
    expect(service.status()).toMatchObject({ok:true,data:{state:'signed-in'}})
  })

  it('signs in from a code delivered over loopback, exactly like the deep link', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload))
    const { service } = createService(fetchImpl, { siteUrl: SITE, loopbackPort: 47832 })
    await service.signInWithGoogle()
    await expect(service.handleLoopbackDelivery({ flow: 'google', code: 'auth-code-9', error: null })).resolves.toBe('signed-in')
    expect(service.isSignupSession()).toBe(false)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.body).toEqual({ auth_code: 'auth-code-9', code_verifier: FIXED_PKCE.verifier })
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
  })

  it('declines a loopback delivery when no flow is pending, so the page falls back to the app link', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service } = createService(fetchImpl, { siteUrl: SITE, loopbackPort: 47832 })
    await expect(service.handleLoopbackDelivery({ flow: 'google', code: 'auth-code-9', error: null })).resolves.toBe('handled')
    expect(requests).toHaveLength(0)
    // Nothing was redeemed and no button was waiting, so the gate simply stays
    // on the sign-in form instead of hanging.
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('completes sign-in from the callback Supabase really sends (code only, no state)', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload))
    const { service, secretStore, onStatusChange } = createService(fetchImpl)
    await service.signInWithGoogle()
    await service.handleDeepLink('axiom://auth-callback?flow=google&code=auth-code-1')

    // The code is exchanged with the verifier this process kept for the flow.
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe('https://example.supabase.co/auth/v1/token?grant_type=pkce')
    expect(requests[0]?.body).toEqual({ auth_code: 'auth-code-1', code_verifier: FIXED_PKCE.verifier })
    expect(requests[0]?.headers).toEqual(expect.objectContaining({ apikey: 'anon-key', 'X-Supabase-Api-Version': '2024-01-01' }))
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ ok: true, data: expect.objectContaining({ state: 'signed-in' }) })
    )
    await expect(secretStore.get(REFRESH_REF)).resolves.toBe('refresh-456')
    // Tokens never travel in a status payload (that is what reaches the renderer).
    expect(JSON.stringify(onStatusChange.mock.calls)).not.toMatch(/access-123|refresh-456/)
  })

  it('ignores a callback when no sign-in is pending — no request, no state change', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service, onStatusChange } = createService(fetchImpl)
    await service.handleDeepLink('axiom://auth-callback?code=injected-code')
    expect(requests).toHaveLength(0)
    expect(onStatusChange).not.toHaveBeenCalled()
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('stays signed out when the code fails the PKCE exchange (a code minted for someone else)', async () => {
    const { fetchImpl } = scriptedFetch(() => jsonResponse({ code: 'bad_code_verifier', message: 'x' }, 400))
    const { service, secretStore } = createService(fetchImpl)
    await service.signInWithGoogle()
    await service.handleDeepLink('axiom://auth-callback?flow=google&code=foreign-code')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'google-failed' } })
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
  })

  it('reports a cancelled Google consent as cancelled, and other provider errors as failed', async () => {
    const { service } = createService(async () => jsonResponse(sessionPayload))
    await service.signInWithGoogle()
    await service.handleDeepLink('axiom://auth-callback?flow=google&error=access_denied&error_description=denied')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'google-cancelled' } })

    await service.signInWithGoogle()
    await service.handleDeepLink('axiom://auth-callback?error_description=access_denied')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'google-failed' } })
  })

  it('never signs a signed-in user out because of a stray error link', async () => {
    const { fetchImpl } = scriptedFetch(() => jsonResponse(sessionPayload))
    const { service } = createService(fetchImpl)
    await signIn(service)
    await service.handleDeepLink('axiom://auth-callback?flow=google&error=access_denied')
    await service.handleDeepLink('axiom://auth-callback?error_description=access_denied')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
  })

  it('times an abandoned Google flow out to signed-out so the button never stays stuck', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service } = createService(fetchImpl, { googleTimeoutMs: 20 })
    await service.signInWithGoogle()
    expect(service.status()).toEqual({ ok: true, data: { state: 'connecting' } })
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
    // The expired flow no longer accepts its callback.
    await service.handleDeepLink('axiom://auth-callback?code=late-code')
    expect(requests).toHaveLength(0)
  })

  it('choosing email sign-in abandons a pending Google flow', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({ code: 'invalid_credentials', message: 'Invalid login credentials' }, 400))
    const { service } = createService(fetchImpl)
    await service.signInWithGoogle()
    await service.signInWithPassword('person@example.com', 'wrong-password')
    await service.handleDeepLink('axiom://auth-callback?code=late-google-code')
    expect(requests).toHaveLength(1)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('uses the flow hint to pick the right verifier when several flows are pending', async () => {
    const { fetchImpl, requests } = scriptedFetch(
      () => jsonResponse({ id: 'user-1', email: 'person@example.com' }),
      () => jsonResponse(sessionPayload)
    )
    const { service } = createService(fetchImpl, { generatePkce: countingPkce() })
    await service.signUpWithPassword('person@gmail.com', 'brand-new-pw') // verifier-1 (signup)
    await service.signInWithGoogle() // verifier-2 (google)
    await service.handleDeepLink('axiom://auth-callback?flow=signup&code=email-code')
    expect(service.isSignupSession()).toBe(true)
    expect(requests[1]?.body).toEqual({ auth_code: 'email-code', code_verifier: 'verifier-1' })
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
  })

  it('signs out by clearing the persisted refresh token', async () => {
    const { service, secretStore } = createService()
    await secretStore.set(REFRESH_REF, 'refresh-456')
    const result = await service.signOut()
    expect(result).toEqual({ ok: true, data: { state: 'signed-out' } })
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
  })

  it('revokes this device\'s session on Supabase when signing out', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload), () => new Response(null, { status: 204 }))
    const { service, secretStore } = createService(fetchImpl)
    await signIn(service)
    await service.signOut()
    expect(requests[1]?.url).toBe('https://example.supabase.co/auth/v1/logout?scope=local')
    expect(requests[1]?.headers.Authorization).toBe('Bearer access-123')
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('still signs out locally when the revoke request cannot reach Supabase', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse(sessionPayload))
      .mockRejectedValueOnce(new TypeError('fetch failed')) as unknown as typeof fetch
    const { service, secretStore } = createService(fetchImpl)
    await signIn(service)
    await service.signOut()
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('does nothing on restore when there is no saved user', async () => {
    const { service, onStatusChange } = createService()
    await service.restore()
    expect(onStatusChange).not.toHaveBeenCalled()
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('signs in with a password, persisting only the refresh token (never the password)', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload))
    const { service, secretStore } = createService(fetchImpl)

    const result = await service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
    expect(result).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
    await expect(secretStore.get(REFRESH_REF)).resolves.toBe('refresh-456')
    // The password left the process exactly once — in the sign-in request body.
    expect(requests.filter((request) => JSON.stringify(request.body).includes('sup3r-secret-pw'))).toHaveLength(1)
  })

  it('returns a safe, stable error and stays signed out on bad credentials', async () => {
    const fetchImpl = (async () =>
      jsonResponse({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400)) as unknown as typeof fetch
    const { service } = createService(fetchImpl)

    const result = await service.signInWithPassword('person@example.com', 'wrong-password')
    expect(result).toEqual({ ok: false, error: { code: 'invalid-credentials', message: 'Incorrect email or password.' } })
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('recognises an unconfirmed account from the header or the 2024-01-01 error body', async () => {
    const byHeader = createService((async () =>
      jsonResponse({ msg: 'Email not confirmed' }, 400, { 'x-sb-error-code': 'email_not_confirmed' })) as unknown as typeof fetch)
    const headerResult = await byHeader.service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
    expect(headerResult.ok ? null : headerResult.error.code).toBe('email-not-confirmed')

    const byBody = createService((async () =>
      jsonResponse({ code: 'email_not_confirmed', message: 'Email not confirmed' }, 400)) as unknown as typeof fetch)
    const bodyResult = await byBody.service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
    expect(bodyResult.ok ? null : bodyResult.error.code).toBe('email-not-confirmed')
  })

  it('rejects unsupported addresses before either signup method sends mail or starts a session', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service } = createService(fetchImpl)
    for (const method of ['link', 'code'] as const) {
      for (const email of [
        'a@example.com', 'a@temp-mail.org', 'a@gmail.com.evil.net', 'a@sub.gmail.com',
        'a@notgmail.com', 'a@gmaіl.com', 'a@outlook.com.', 'a@b@gmail.com', '@msn.com',
        'a+1@gmail.com', 'a+2@outlook.com', 'a..b@live.com', 'a b@hotmail.com'
      ]) {
        expect(await service.signUpWithPassword(email, 'brand-new-pw', 'Casey', method))
          .toMatchObject({ ok: false, error: { code: 'signup-email-restricted' } })
      }
    }
    expect(requests).toHaveLength(0)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it.each(['GMAIL.COM', 'Outlook.com', 'hotmail.com', 'live.com', 'msn.com'])(
    'accepts an exact %s signup and trims surrounding whitespace', async domain => {
      const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({ id: 'user-2' }))
      const { service } = createService(fetchImpl)
      const email = 'first.last@' + domain
      expect((await service.signUpWithPassword('  ' + email + ' ', 'brand-new-pw')).ok).toBe(true)
      expect(requests[0]?.body).toMatchObject({ email })
    }
  )

  it('explains a rejected Google signup without reporting a cancelled login', async () => {
    const { service } = createService()
    await service.signInWithGoogle()
    await service.handleDeepLink('axiom://auth-callback?flow=google&error=signup_email_restricted')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'signup-email-restricted' } })
  })

  it('treats a sign-up with no session as success needing email confirmation', async () => {
    const fetchImpl = (async () =>
      jsonResponse({ id: 'user-2', email: 'new@example.com' })) as unknown as typeof fetch
    const { service, secretStore } = createService(fetchImpl)

    const result = await service.signUpWithPassword('new@gmail.com', 'brand-new-pw')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.state).toBe('signed-out')
      expect(result.notice).toMatch(/confirm/i)
    }
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
  })

  it('classifies a failed confirmation email (500 unexpected_failure) as email-send-failed', async () => {
    // Supabase returns this exact shape when its email backend can't send.
    const byMessage = createService((async () =>
      jsonResponse({ code: 'unexpected_failure', message: 'Error sending confirmation email' }, 500)) as unknown as typeof fetch)
    const result = await byMessage.service.signUpWithPassword('new@gmail.com', 'brand-new-pw')
    expect(result.ok ? null : result.error.code).toBe('email-send-failed')
    expect(byMessage.service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })

    // Newer builds send an explicit code instead of only the message.
    const byCode = createService((async () =>
      jsonResponse({ code: 'error_sending_confirmation_email', message: 'x' }, 500)) as unknown as typeof fetch)
    const codeResult = await byCode.service.signUpWithPassword('new@gmail.com', 'brand-new-pw')
    expect(codeResult.ok ? null : codeResult.error.code).toBe('email-send-failed')
  })

  it.each(['code', 'link'] as const)('sends the chosen %s method and username in signup metadata', async method => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({ id: 'new-user' }))
    const { service } = createService(fetchImpl)
    await service.signUpWithPassword('person@gmail.com', 'example-password', 'Casey', method)
    expect(requests[0]?.body).toMatchObject({ data: { full_name: 'Casey', signup_method: method } })
  })

  it('redeems a signup returned to the initiating desktop without a browser app prompt', async () => {
    const ticket = '7'.repeat(64)
    const { fetchImpl, requests } = scriptedFetch(
      () => jsonResponse({ id: 'user-1', email: 'person@example.com' }),
      () => jsonResponse(sessionPayload)
    )
    const { service } = createService(fetchImpl, { siteUrl: SITE, googleReturnOrigin: SITE, navigationTicket: ticket, loopbackPort: 32009 })
    await service.signUpWithPassword('person@gmail.com', 'brand-new-pw', 'Casey', 'link')
    const link = new URL(new URL(requests[0]!.url).searchParams.get('redirect_to')!)
    expect(link.origin + link.pathname).toBe(SITE + '/auth/callback/')
    expect(Object.fromEntries(link.searchParams)).toEqual({ flow:'signup', port:'32009', ticket })
    expect(await service.handleLoopbackDelivery({ flow:'signup', code:'email-code-1', error:null })).toBe('signed-in')
    expect(service.status()).toMatchObject({ ok:true, data:{state:'signed-in'} })
  })

  it('points the confirmation link at the website with a PKCE challenge, and the link signs in', async () => {
    const { fetchImpl, requests } = scriptedFetch(
      () => jsonResponse({ id: 'user-1', email: 'person@example.com' }),
      () => jsonResponse(sessionPayload)
    )
    const { service } = createService(fetchImpl, { siteUrl: SITE })

    const result = await service.signUpWithPassword('person@gmail.com', 'brand-new-pw')
    expect(result.ok && result.notice !== undefined).toBe(true)
    const signup = new URL(requests[0]?.url ?? '')
    expect(signup.origin + signup.pathname).toBe('https://example.supabase.co/auth/v1/signup')
    // Not the project's Site URL default (localhost): the SXCLAW callback page.
    expect(signup.searchParams.get('redirect_to')).toBe(`${SITE}/auth/callback?flow=signup`)
    // The link carries a one-time code bound to this challenge, never tokens.
    expect(requests[0]?.body).toEqual(expect.objectContaining({
      code_challenge: FIXED_PKCE.challenge,
      code_challenge_method: 's256'
    }))

    await service.handleDeepLink('axiom://auth-callback?flow=signup&code=email-code-1')
    expect(requests[1]?.body).toEqual({ auth_code: 'email-code-1', code_verifier: FIXED_PKCE.verifier })
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
  })

  it('reports an email confirmed outside the exchange window as confirmed — no request made', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service } = createService(fetchImpl, { siteUrl: SITE })
    // The app restarted since sign-up, so no verifier is held for this code.
    await service.handleDeepLink('axiom://auth-callback?flow=signup&code=late-email-code')
    expect(requests).toHaveLength(0)
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'email-confirmed' } })
  })

  it('turns an expired confirmation link into a clear notice', async () => {
    const { service } = createService(undefined, { siteUrl: SITE })
    await service.handleDeepLink('axiom://auth-callback?flow=signup&error=access_denied&error_code=otp_expired')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'link-expired' } })
  })

  it('shows the password-updated notice when the reset page hands back', async () => {
    const { service } = createService(undefined, { siteUrl: SITE })
    await service.handleDeepLink('axiom://auth-callback?flow=password_updated')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'password-updated' } })
  })

  it('resends the confirmation email through Supabase with a fresh PKCE challenge', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({}))
    const { service } = createService(fetchImpl, { siteUrl: SITE })
    await expect(service.resendConfirmation('new@example.com')).resolves.toEqual({ ok: true })
    const resend = new URL(requests[0]?.url ?? '')
    expect(resend.pathname).toBe('/auth/v1/resend')
    expect(resend.searchParams.get('redirect_to')).toBe(`${SITE}/auth/callback?flow=signup`)
    expect(requests[0]?.body).toEqual({
      type: 'signup',
      email: 'new@example.com',
      code_challenge: FIXED_PKCE.challenge,
      code_challenge_method: 's256'
    })
  })

  it('surfaces Supabase rate limits as rate-limited (never retried or bypassed)', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({ code: 'over_email_send_rate_limit', message: 'x' }, 429))
    const { service } = createService(fetchImpl, { siteUrl: SITE })
    const result = await service.resendConfirmation('new@example.com')
    expect(result.ok ? null : result.error.code).toBe('rate-limited')
    expect(requests).toHaveLength(1)
  })

  it('requests a password reset that lands on the website reset page (implicit, any device)', async () => {
    const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({}))
    const { service } = createService(fetchImpl, { siteUrl: SITE })
    await expect(service.requestPasswordReset('person@example.com')).resolves.toEqual({ ok: true })
    const recover = new URL(requests[0]?.url ?? '')
    expect(recover.pathname).toBe('/auth/v1/recover')
    expect(recover.searchParams.get('redirect_to')).toBe(`${SITE}/auth/reset`)
    // No PKCE challenge: the new password is set in the browser, not in this app.
    expect(requests[0]?.body).toEqual({ email: 'person@example.com' })
  })

  it('refuses a password reset when no website is configured, without calling Supabase', async () => {
    const { fetchImpl, requests } = scriptedFetch()
    const { service } = createService(fetchImpl)
    const result = await service.requestPasswordReset('person@example.com')
    expect(result.ok ? null : result.error.code).toBe('reset-unavailable')
    expect(requests).toHaveLength(0)
  })

  it('changes email only for a signed-in user, authorised by their own access token', async () => {
    const { fetchImpl, requests } = scriptedFetch(
      () => jsonResponse(sessionPayload),
      () => jsonResponse({ id: 'user-1', email: 'person@example.com', new_email: 'new@example.com' })
    )
    const { service } = createService(fetchImpl, { siteUrl: SITE })

    const signedOut = await service.changeEmail('new@example.com')
    expect(signedOut.ok ? null : signedOut.error.code).toBe('not-signed-in')

    await signIn(service)
    const same = await service.changeEmail('PERSON@example.com')
    expect(same.ok ? null : same.error.code).toBe('same-email')

    await expect(service.changeEmail('new@example.com')).resolves.toEqual({ ok: true, pendingEmail: 'new@example.com' })
    const change = requests[1]
    expect(change?.method).toBe('PUT')
    expect(change?.headers.Authorization).toBe('Bearer access-123')
    expect(new URL(change?.url ?? '').searchParams.get('redirect_to')).toBe(`${SITE}/auth/callback?flow=email_change`)
    expect(change?.body).toEqual({ email: 'new@example.com', code_challenge: FIXED_PKCE.challenge, code_challenge_method: 's256' })
    // Still the old address until the user confirms from the inbox.
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
  })

  it('maps an address already in use, and ends the session when Supabase rejects the token', async () => {
    const { fetchImpl } = scriptedFetch(
      () => jsonResponse(sessionPayload),
      () => jsonResponse({ code: 'email_exists', message: 'x' }, 422),
      () => jsonResponse({ code: 'session_not_found', message: 'x' }, 403)
    )
    const { service, secretStore } = createService(fetchImpl, { siteUrl: SITE })
    await signIn(service)
    const inUse = await service.changeEmail('taken@example.com')
    expect(inUse.ok ? null : inUse.error.code).toBe('email-in-use')
    const expired = await service.changeEmail('other@example.com')
    expect(expired.ok ? null : expired.error.code).toBe('session-expired')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'session-expired' } })
    await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
  })

  it('picks up a confirmed email change from the server when the link returns', async () => {
    const changed = { ...sessionPayload, refresh_token: 'refresh-789', user: { ...sessionPayload.user, email: 'new@example.com' } }
    const { fetchImpl } = scriptedFetch(() => jsonResponse(sessionPayload), () => jsonResponse(changed))
    const { service } = createService(fetchImpl, { siteUrl: SITE })
    await signIn(service)
    // No verifier held (app restarted since the request): a refresh fetches the new address.
    await service.handleDeepLink('axiom://auth-callback?flow=email_change&code=change-code')
    expect(service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: { ...signedInUser, email: 'new@example.com' } } })
  })

  it('reports a rejected project key as an app setup problem, not a wrong password', async () => {
    const fetchImpl = (async () =>
      jsonResponse({ message: 'Invalid API key', hint: 'Double check the provided API key for typos.' }, 401)) as unknown as typeof fetch
    const { service } = createService(fetchImpl)
    const result = await service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('invalid-api-key')
      expect(result.error.message).not.toMatch(/incorrect email or password/i)
      expect(result.error.message).toMatch(/not your password/i)
    }
  })

  it('surfaces the gateway `message` field for other failures', async () => {
    const fetchImpl = (async () => jsonResponse({ message: 'Service temporarily unavailable' }, 503)) as unknown as typeof fetch
    const { service } = createService(fetchImpl)
    const result = await service.signUpWithPassword('new@gmail.com', 'brand-new-pw')
    expect(result).toEqual({ ok: false, error: { code: 'http-503', message: 'Service temporarily unavailable' } })
  })

  it('refuses password auth when Supabase is not configured', async () => {
    const { service } = createService(undefined, { supabaseUrl: '', supabaseAnonKey: '' })
    const result = await service.signInWithPassword('person@example.com', 'sup3r-secret-pw')
    expect(result).toEqual({ ok: false, error: { code: 'not-configured', message: 'Sign-in is not configured yet.' } })
  })

  describe('code-based OTP flows (no site domain, REST only)', () => {
    it('verifies a sign-up code against /verify type signup and signs in, persisting only the refresh token', async () => {
      const { fetchImpl, requests } = scriptedFetch(() => jsonResponse(sessionPayload))
      const { service, secretStore, onStatusChange } = createService(fetchImpl)

      const result = await service.verifyEmailOtp('person@example.com', '123456')
      expect(service.isSignupSession()).toBe(true)
      expect(result).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
      expect(requests).toHaveLength(1)
      expect(requests[0]?.url).toBe('https://example.supabase.co/auth/v1/verify')
      expect(requests[0]?.method).toBe('POST')
      expect(requests[0]?.body).toEqual({ type: 'signup', email: 'person@example.com', token: '123456' })
      expect(requests[0]?.headers).toEqual(
        expect.objectContaining({ apikey: 'anon-key', 'X-Supabase-Api-Version': '2024-01-01' })
      )
      await expect(secretStore.get(REFRESH_REF)).resolves.toBe('refresh-456')
      // The connecting → signed-in states reach the renderer, but never the tokens.
      expect(onStatusChange).toHaveBeenCalledWith({ ok: true, data: { state: 'connecting' } })
      expect(JSON.stringify(onStatusChange.mock.calls)).not.toMatch(/access-123|refresh-456/)
    })

    it('maps a wrong or expired sign-up code (Supabase 403 otp_expired) to otp-expired, staying signed out', async () => {
      // Supabase's /verify deliberately conflates a wrong code and an expired one:
      // both come back 403 error_code=otp_expired, so both read as otp-expired.
      const { service, secretStore } = createService((async () =>
        jsonResponse({ error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403)) as unknown as typeof fetch)
      const result = await service.verifyEmailOtp('person@example.com', '000000')
      expect(result.ok ? null : result.error.code).toBe('otp-expired')
      expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
      await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    })

    it('treats a 2xx that is not a real session as invalid-otp, without persisting anything', async () => {
      const { fetchImpl } = scriptedFetch(() => jsonResponse({ id: 'user-1', email: 'person@example.com' }))
      const { service, secretStore } = createService(fetchImpl)
      const result = await service.verifyEmailOtp('person@example.com', '123456')
      expect(result.ok ? null : result.error.code).toBe('invalid-otp')
      expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
      await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    })
// __OTP_TESTS_CHUNK_2__

    it('requests a branded password reset link for the production site', async () => {
      const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({}))
      const { service } = createService(fetchImpl, {siteUrl:'https://www.sxclawai.com'})
      await expect(service.startPasswordReset('person@example.com')).resolves.toEqual({ok:true})
      expect(new URL(requests[0]!.url).searchParams.get('redirect_to')).toBe('https://www.sxclawai.com/auth/reset/')
    })

    it('emails a recovery code via /recover with NO redirect_to, and needs no configured website', async () => {
      const { fetchImpl, requests } = scriptedFetch(() => jsonResponse({}))
      const { service } = createService(fetchImpl) // deliberately no siteUrl
      await expect(service.startPasswordReset('person@example.com')).resolves.toEqual({ ok: true })
      const recover = new URL(requests[0]?.url ?? '')
      expect(recover.origin + recover.pathname).toBe('https://example.supabase.co/auth/v1/recover')
      // Unlike requestPasswordReset (the link flow), the code flow sends no browser redirect.
      expect(recover.searchParams.get('redirect_to')).toBeNull()
      expect(requests[0]?.body).toEqual({ email: 'person@example.com' })
    })

    it('reports network trouble starting a reset as network, revealing nothing else', async () => {
      const fetchImpl = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
      const { service } = createService(fetchImpl)
      const result = await service.startPasswordReset('person@example.com')
      expect(result).toEqual({
        ok: false,
        error: { code: 'network', message: 'Could not reach the sign-in service. Check your connection.' }
      })
    })

    it('confirms a reset: verifies the code (type recovery), sets the password with its token, signs in', async () => {
      const { fetchImpl, requests } = scriptedFetch(
        () => jsonResponse(sessionPayload),
        () => jsonResponse({ id: 'user-1', email: 'person@example.com' })
      )
      const { service, secretStore } = createService(fetchImpl)

      const result = await service.confirmPasswordReset('person@example.com', '654321', 'brand-new-strong-pw')
      expect(result).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
      expect(requests[0]?.url).toBe('https://example.supabase.co/auth/v1/verify')
      expect(requests[0]?.body).toEqual({ type: 'recovery', email: 'person@example.com', token: '654321' })
      expect(requests[1]?.method).toBe('PUT')
      expect(requests[1]?.url).toBe('https://example.supabase.co/auth/v1/user')
      expect(requests[1]?.headers.Authorization).toBe('Bearer access-123')
      expect(requests[1]?.body).toEqual({ password: 'brand-new-strong-pw' })
      await expect(secretStore.get(REFRESH_REF)).resolves.toBe('refresh-456')
      // The new password left the process exactly once — in the PUT /user body.
      expect(requests.filter((request) => JSON.stringify(request.body).includes('brand-new-strong-pw'))).toHaveLength(1)
    })

    it('rejects a bad recovery code (403 otp_expired) as otp-expired and never sets a password', async () => {
      const { fetchImpl, requests } = scriptedFetch(() =>
        jsonResponse({ error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403))
      const { service, secretStore } = createService(fetchImpl)
      const result = await service.confirmPasswordReset('person@example.com', '000000', 'brand-new-strong-pw')
      expect(result.ok ? null : result.error.code).toBe('otp-expired')
      expect(requests).toHaveLength(1) // stopped before PUT /user
      expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
      await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    })

    it('maps a rejected new password to weak-password and stays signed out (no session persisted)', async () => {
      const { fetchImpl, requests } = scriptedFetch(
        () => jsonResponse(sessionPayload),
        () => jsonResponse({ code: 'weak_password', message: 'Password is too weak' }, 422)
      )
      const { service, secretStore } = createService(fetchImpl)
      const result = await service.confirmPasswordReset('person@example.com', '654321', 'weak')
      expect(result.ok ? null : result.error.code).toBe('weak-password')
      expect(requests).toHaveLength(2)
      expect(service.status()).toEqual({ ok: true, data: { state: 'signed-out' } })
      await expect(secretStore.has(REFRESH_REF)).resolves.toBe(false)
    })
  })

  describe('session restore', () => {
    async function seedSession(fixture: ReturnType<typeof createService>): Promise<void> {
      await fixture.secretStore.set(REFRESH_REF, 'refresh-old')
      fixture.database.settings.set('auth.user', signedInUser)
    }

    it('restores a signed-in session and persists the ROTATED refresh token', async () => {
      const { fetchImpl, requests } = scriptedFetch(
        () => jsonResponse({ ...sessionPayload, refresh_token: 'refresh-new' }),
        () => jsonResponse({ ...sessionPayload, refresh_token: 'refresh-newer' })
      )
      const fixture = createService(fetchImpl)
      await seedSession(fixture)
      await fixture.service.restore()
      expect(fixture.service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
      expect(requests[0]?.body).toEqual({ refresh_token: 'refresh-old' })
      // Supabase rotates refresh tokens: the spent one must never be replayed.
      await expect(fixture.secretStore.get(REFRESH_REF)).resolves.toBe('refresh-new')

      // The next launch uses the rotated token, not the spent one.
      const relaunch = new AuthService({ ...fixture.options, onStatusChange: vi.fn() })
      await relaunch.restore()
      expect(requests[1]?.body).toEqual({ refresh_token: 'refresh-new' })
      await expect(fixture.secretStore.get(REFRESH_REF)).resolves.toBe('refresh-newer')
    })

    it('keeps the user signed in when launched offline, and retries in the background', async () => {
      const fetchImpl = vi.fn()
        .mockRejectedValueOnce(new TypeError('fetch failed'))
        .mockResolvedValueOnce(jsonResponse({ ...sessionPayload, refresh_token: 'refresh-new' })) as unknown as typeof fetch
      const fixture = createService(fetchImpl, { retryDelaysMs: [10] })
      await seedSession(fixture)
      await fixture.service.restore()
      expect(fixture.service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
      await expect(fixture.secretStore.get(REFRESH_REF)).resolves.toBe('refresh-old')

      // The retry is asynchronous: poll for the rotated token instead of assuming a
      // fixed 60 ms is enough on a loaded machine (this was a real suite-order flake).
      await vi.waitFor(async () => {
        await expect(fixture.secretStore.get(REFRESH_REF)).resolves.toBe('refresh-new')
      }, { timeout: 15_000, interval: 50 })
      expect(fixture.service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
    })

    it('keeps the session through a Supabase outage (5xx) — only a rejection ends it', async () => {
      const { fetchImpl } = scriptedFetch(() => jsonResponse({ message: 'upstream down' }, 503))
      const fixture = createService(fetchImpl, { retryDelaysMs: [60_000] })
      await seedSession(fixture)
      await fixture.service.restore()
      expect(fixture.service.status()).toEqual({ ok: true, data: { state: 'signed-in', user: signedInUser } })
      await expect(fixture.secretStore.has(REFRESH_REF)).resolves.toBe(true)
    })

    it('ends the session with a notice when Supabase rejects the refresh token', async () => {
      const { fetchImpl } = scriptedFetch(() => jsonResponse({ code: 'refresh_token_already_used', message: 'x' }, 400))
      const fixture = createService(fetchImpl)
      await seedSession(fixture)
      await fixture.service.restore()
      expect(fixture.service.status()).toEqual({ ok: true, data: { state: 'signed-out', notice: 'session-expired' } })
      await expect(fixture.secretStore.has(REFRESH_REF)).resolves.toBe(false)
    })
  })
})
