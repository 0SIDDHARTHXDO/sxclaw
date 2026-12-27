import { afterEach, describe, expect, it } from 'vitest'
import { AuthLoopbackServer, type AuthLoopbackDelivery, type AuthLoopbackOutcome } from './auth-loopback'

const SITE = 'https://www.sxclawai.com'
const CODE = '6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11'

/** Whatever port the OS gives us; the fixed range is only a packaging detail. */
const ANY_FREE_PORT = 0

type Delivered = AuthLoopbackDelivery

function createServer(options: {
  allowedOrigins?: readonly string[]
  onDelivery?: (delivery: Delivered) => Promise<AuthLoopbackOutcome>
} = {}): { server: AuthLoopbackServer; delivered: Delivered[] } {
  const delivered: Delivered[] = []
  const server = new AuthLoopbackServer({
    allowedOrigins: options.allowedOrigins ?? [SITE],
    onDelivery: async (delivery) => {
      delivered.push(delivery)
      return options.onDelivery === undefined ? 'signed-in' : options.onDelivery(delivery)
    },
    basePort: ANY_FREE_PORT,
    attempts: 1
  })
  return { server, delivered }
}

async function request(port: number, path: string, origin: string | null): Promise<Response> {
  return fetch(`http://127.0.0.1:${String(port)}${path}`, {
    headers: origin === null ? {} : { Origin: origin }
  })
}

describe('auth loopback receiver', () => {
  const running: AuthLoopbackServer[] = []

  afterEach(async () => {
    for (const server of running.splice(0)) await server.stop()
  })

  async function start(options: Parameters<typeof createServer>[0] = {}): Promise<{ server: AuthLoopbackServer; port: number; delivered: Delivered[] }> {
    const { server, delivered } = createServer(options)
    const port = await server.start()
    running.push(server)
    expect(port).not.toBeNull()
    return { server, port: port as number, delivered }
  }

  it('binds a loopback port and answers a reachability ping', async () => {
    const { port } = await start()
    const response = await request(port, '/auth/ping', SITE)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, app: 'SXCLAW' })
    expect(response.headers.get('access-control-allow-origin')).toBe(SITE)
  })

  it('accepts a browser navigation only with the ticket from this instance', async () => {
    const { server, port, delivered } = await start()
    const path = '/auth/return?code=' + CODE + '&ticket='
    expect((await request(port, path + 'wrong', null)).status).toBe(403)
    expect(delivered).toHaveLength(0)
    const response = await request(port, path + server.navigationTicket, null)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    const page = await response.text()
    expect(page).toContain('Welcome back.')
    expect(page).not.toContain(CODE)
    expect(page).not.toContain(server.navigationTicket)
    const reload = await request(port, '/auth/return', null)
    expect(await reload.text()).toContain('Return to SXCLAW.')
    expect(delivered).toEqual([{ flow: 'google', code: CODE, error: null }])
  })

  it('returns email confirmation to the originating desktop signup', async () => {
    const { server, port, delivered } = await start()
    const path = '/auth/return?code=' + CODE + '&ticket=' + server.navigationTicket
    expect((await request(port, path + '&flow=recovery', null)).status).toBe(403)
    const response = await request(port, path + '&flow=signup', null)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Your account is ready.')
    expect(delivered).toEqual([{ flow: 'signup', code: CODE, error: null }])
  })

  it('shows recovery instructions when the desktop exchange failed', async () => {
    const { server, port } = await start({ onDelivery: async () => 'handled' })
    const response = await request(port, '/auth/return?code=' + CODE + '&ticket=' + server.navigationTicket, null)
    expect(response.status).toBe(409)
    expect(await response.text()).toContain('Try signing in again.')
  })

  it('delivers a Google code to the auth service and tells the page it is signed in', async () => {
    const { port, delivered } = await start()
    const response = await request(port, `/auth/callback?flow=google&code=${CODE}`, SITE)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, signedIn: true })
    expect(delivered).toEqual([{ flow: 'google', code: CODE, error: null }])
  })

  it('reports a handled failure as handled, so the page never claims a sign-in', async () => {
    const { port } = await start({ onDelivery: async () => 'handled' })
    const response = await request(port, `/auth/callback?flow=google&code=${CODE}`, SITE)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, signedIn: false })
  })

  it('refuses any origin that is not the SXCLAW auth site', async () => {
    const { port, delivered } = await start()
    // No Origin header at all (a native client, an extension, a local script).
    expect((await request(port, `/auth/callback?flow=google&code=${CODE}`, null)).status).toBe(403)
    expect((await request(port, '/auth/callback?flow=google&error=access_denied', 'https://sidhuop.dpdns.org')).status).toBe(403)
    // Some other website trying to cancel or complete the sign-in.
    expect((await request(port, `/auth/callback?flow=google&error=access_denied`, 'https://evil.example')).status).toBe(403)
    expect(delivered).toEqual([])
  })

  it('passes an error code through unmangled and drops hostile text', async () => {
    const { port, delivered } = await start()
    await request(port, '/auth/callback?flow=google&error=access_denied', SITE)
    const hostile = await request(port, `/auth/callback?flow=google&error=${encodeURIComponent('<script>x</script>')}`, SITE)
    expect(hostile.status).toBe(400)
    expect(delivered).toEqual([{ flow: 'google', code: null, error: 'access_denied' }])
  })

  it('rejects a malformed code instead of handing it on', async () => {
    const { port, delivered } = await start()
    const response = await request(port, `/auth/callback?flow=google&code=${encodeURIComponent('<script>')}`, SITE)
    expect(response.status).toBe(400)
    expect(delivered).toEqual([])
  })

  it('reports 409 when no flow is pending so the page falls back to the app link', async () => {
    const { port, delivered } = await start({ onDelivery: async () => 'ignored' })
    const response = await request(port, `/auth/callback?flow=google&code=${CODE}`, SITE)
    expect(response.status).toBe(409)
    expect(delivered).toHaveLength(1)
  })

  it('stays disabled when no auth site origin is configured', async () => {
    const { server } = createServer({ allowedOrigins: [] })
    expect(await server.start()).toBeNull()
    expect(server.port).toBeNull()
  })

  it('frees the port on stop', async () => {
    const { server, port } = await start()
    await server.stop()
    expect(server.port).toBeNull()
    await expect(request(port, '/auth/ping', SITE)).rejects.toBeTruthy()
  })
})
