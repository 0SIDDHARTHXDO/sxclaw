import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

/**
 * The local sign-in receiver.
 *
 * Supabase returns the browser to the SXCLAW website, which holds a one-time
 * PKCE code. The only way that code reaches this app used to be the
 * `axiom://auth-callback` OS link — and that link silently does nothing on a
 * machine where the protocol is not registered (a build that was never
 * installed, a dev run, a blocked handler, or any browser that refuses to open
 * external schemes). The user then sat on "Signing you in to SXCLAW…" forever,
 * which is exactly the failure this server removes.
 *
 * So the callback page also delivers the code over loopback HTTP. The app
 * listens on 127.0.0.1 only, on the first free port of a small fixed range,
 * and tells the page which port it got (`&port=…` on the redirect URL it hands
 * Supabase). Anything else — a page on another origin, a missing code, a
 * malformed one — is refused before it can touch auth state.
 *
 * This is a delivery channel, not an authority: the code is still redeemed with
 * the PKCE verifier that never leaves this process, so a code minted for
 * somebody else's challenge fails the exchange.
 */

/** First port tried; the port the shipped website expects to find us on. */
export const AUTH_LOOPBACK_BASE_PORT = 47832
/** How many consecutive ports to try before giving up. */
const PORT_ATTEMPTS = 12

/** Supabase auth codes are UUIDs; accept the same conservative superset as the site. */
const CODE_PATTERN = /^[A-Za-z0-9._~-]{8,256}$/
const ERROR_CODE_PATTERN = /^[a-z0-9_]{1,64}$/
const FLOWS = new Set(['google', 'signup', 'email_change'])

const MAX_URL_LENGTH = 2_048

export interface AuthLoopbackDelivery {
  readonly flow: string | null
  readonly code: string | null
  readonly error: string | null
}

/**
 * What the app did with a delivery. `signed-in` is the only outcome the page may
 * report as success; `handled` means the app acted on it (failure, cancellation,
 * email confirmation) and its own window explains the rest; `ignored` sends the
 * page back to the `axiom://` link.
 */
export type AuthLoopbackOutcome = 'signed-in' | 'handled' | 'ignored'

export interface AuthLoopbackOptions {
  /**
   * Exact origins (e.g. `https://sidhuop.dpdns.org`) allowed to deliver a
   * callback. An empty list disables the receiver: without a known website
   * there is nothing legitimate to accept.
   */
  readonly allowedOrigins: readonly string[]
  /** Rejects (returns `ignored`) a delivery that cannot be acted on. */
  readonly onDelivery: (delivery: AuthLoopbackDelivery) => Promise<AuthLoopbackOutcome>
  readonly basePort?: number
  readonly attempts?: number
  readonly log?: (message: string, detail?: Record<string, unknown>) => void
}

/**
 * Accepts `GET /auth/callback?flow=…&code=…` (or `&error=…`) from the SXCLAW
 * auth website on 127.0.0.1 and hands the validated code to the auth service.
 */
export class AuthLoopbackServer {
  readonly navigationTicket = randomBytes(32).toString('hex')
  readonly #allowedOrigins: ReadonlySet<string>
  readonly #onDelivery: (delivery: AuthLoopbackDelivery) => Promise<AuthLoopbackOutcome>
  readonly #basePort: number
  readonly #attempts: number
  readonly #log: (message: string, detail?: Record<string, unknown>) => void
  #server: Server | undefined
  #port: number | null = null

  constructor(options: AuthLoopbackOptions) {
    this.#allowedOrigins = new Set(options.allowedOrigins.map((origin) => origin.replace(/\/+$/, '')))
    this.#onDelivery = options.onDelivery
    this.#basePort = options.basePort ?? AUTH_LOOPBACK_BASE_PORT
    this.#attempts = options.attempts ?? PORT_ATTEMPTS
    this.#log = options.log ?? (() => undefined)
  }

  /** The port the website should deliver to, or null when nothing is listening. */
  get port(): number | null {
    return this.#port
  }

  /**
   * Binds the first free port of the range. Failure is not fatal: without a
   * port the app falls back to the `axiom://` link alone, exactly as before.
   */
  async start(): Promise<number | null> {
    if (this.#port !== null) return this.#port
    if (this.#allowedOrigins.size === 0) return null
    for (let offset = 0; offset < this.#attempts; offset += 1) {
      const port = this.#basePort + offset
      const server = createServer((request, response) => {
        void this.#handle(request, response)
      })
      // A slow or stuck request must never pin the port forever.
      server.headersTimeout = 10_000
      server.requestTimeout = 15_000
      const bound = await new Promise<boolean>((resolve) => {
        const onError = (): void => {
          server.removeListener('listening', onListening)
          resolve(false)
        }
        const onListening = (): void => {
          server.removeListener('error', onError)
          resolve(true)
        }
        server.once('error', onError)
        server.once('listening', onListening)
        // Loopback only: nothing outside this machine can reach the receiver.
        server.listen({ port, host: '127.0.0.1' })
      })
      if (bound) {
        server.unref?.()
        // basePort 0 asks the OS for any free port, so record what it granted.
        const address = server.address()
        const actual = typeof address === 'object' && address !== null ? address.port : port
        this.#server = server
        this.#port = actual
        this.#log('auth_loopback_listening', { port: actual })
        return actual
      }
      server.close()
    }
    this.#log('auth_loopback_unavailable', { basePort: this.#basePort, attempts: this.#attempts })
    return null
  }

  async stop(): Promise<void> {
    const server = this.#server
    this.#server = undefined
    this.#port = null
    if (server === undefined) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // A top-level navigation can reach the app without a custom protocol prompt
    // or a cross-origin fetch permission. Bind it to this app instance.
    if (request.method === 'GET' && request.url?.startsWith('/auth/return?')) {
      const url = new URL(request.url, 'http://127.0.0.1')
      const code = url.searchParams.get('code') ?? ''
      const flow = url.searchParams.get('flow') ?? 'google'
      if (request.headers.host !== `127.0.0.1:${this.#port}` ||
          (flow !== 'google' && flow !== 'signup') || url.searchParams.get('ticket') !== this.navigationTicket || !CODE_PATTERN.test(code)) {
        this.#send(response, 403, { ok: false }, null)
        return
      }
      const outcome = await this.#onDelivery({ flow, code, error: null }).catch(() => 'ignored')
      response.writeHead(outcome === 'signed-in' ? 200 : 409, {
        'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'
      })
      response.end(outcome === 'signed-in' ? 'Signed in to SXCLAW. You can close this tab.' : 'Sign-in could not be completed. Return to SXCLAW and request a fresh sign-in or confirmation link.')
      return
    }
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : null
    const allowed = origin !== null && this.#allowedOrigins.has(origin.replace(/\/+$/, ''))
    // The website is the only legitimate caller; anything else gets no CORS
    // grant and no act-on-it, so a stray page cannot cancel or hijack a flow.
    if (!allowed) {
      this.#send(response, 403, { ok: false, error: 'origin' }, null)
      return
    }
    const headers = {
      'Access-Control-Allow-Origin': origin ?? '',
      Vary: 'Origin',
      'Cache-Control': 'no-store'
    }
    if (request.method === 'OPTIONS') {
      this.#send(response, 204, null, { ...headers, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'none', 'Access-Control-Allow-Private-Network': 'true' })
      return
    }
    if (request.method !== 'GET') {
      this.#send(response, 405, { ok: false, error: 'method' }, headers)
      return
    }
    const rawUrl = request.url ?? ''
    if (rawUrl.length > MAX_URL_LENGTH) {
      this.#send(response, 400, { ok: false, error: 'invalid' }, headers)
      return
    }
    let url: URL
    try {
      url = new URL(rawUrl, `http://127.0.0.1:${String(this.#port ?? 0)}`)
    } catch {
      this.#send(response, 400, { ok: false, error: 'invalid' }, headers)
      return
    }
    if (url.pathname === '/auth/ping') {
      this.#send(response, 200, { ok: true, app: 'SXCLAW' }, headers)
      return
    }
    if (url.pathname !== '/auth/callback') {
      this.#send(response, 404, { ok: false, error: 'not_found' }, headers)
      return
    }

    const rawFlow = url.searchParams.get('flow')
    const flow = rawFlow !== null && FLOWS.has(rawFlow) ? rawFlow : null
    const rawCode = url.searchParams.get('code')
    const rawError = url.searchParams.get('error_code') ?? url.searchParams.get('error')
    if (rawCode === null && rawError === null) {
      this.#send(response, 400, { ok: false, error: 'incomplete' }, headers)
      return
    }
    const code = rawCode !== null && CODE_PATTERN.test(rawCode) ? rawCode : null
    const error = rawError !== null && ERROR_CODE_PATTERN.test(rawError) ? rawError : null
    if (rawCode !== null && code === null) {
      this.#send(response, 400, { ok: false, error: 'invalid' }, headers)
      return
    }
    if (rawError !== null && error === null) {
      // Unknown or hostile error text: report it as a generic failure rather
      // than passing it on, since only our own short codes are meaningful.
      this.#send(response, 400, { ok: false, error: 'invalid' }, headers)
      return
    }

    let outcome: AuthLoopbackOutcome
    try {
      outcome = await this.#onDelivery({ flow, code, error })
    } catch {
      outcome = 'ignored'
    }
    if (outcome === 'ignored') {
      // No pending flow could redeem this (app restarted, or the browser sat on
      // the page after this app already finished). The page falls back to the
      // deep link, which can still revive the flow or explain itself.
      this.#send(response, 409, { ok: false, error: 'no_pending_flow' }, headers)
      return
    }
    this.#log('auth_loopback_delivered', { flow, outcome })
    this.#send(response, 200, { ok: true, signedIn: outcome === 'signed-in' }, headers)
  }

  #send(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> | null): void {
    if (headers !== null) for (const [name, value] of Object.entries(headers)) response.setHeader(name, value)
    if (body === null) {
      response.writeHead(status)
      response.end()
      return
    }
    const payload = JSON.stringify(body)
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(payload))
    })
    response.end(payload)
  }
}
