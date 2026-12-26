import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { get } from 'node:https'
import { assertSafeUrl } from '@openassist/tools'
import type { Browser } from 'playwright'

/** Approved public documents only. No credentials, redirect, shared profile or subrequests. */
export function publicPage(raw: string): URL {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      url.search || isIP(url.hostname.replace(/^\[|\]$/g, '')) || url.href.length > 1024)
    throw Error('Choose a public HTTPS page without private parameters, credentials or a custom port.')
  return url
}

async function fetchDocument(url: URL, signal: AbortSignal): Promise<string> {
  const ips = await lookup(url.hostname, { all: true })
  await assertSafeUrl(url.href, async () => ips)
  signal.throwIfAborted()
  const address = ips.find(ip => ip.family === 4) ?? ips[0]
  if (!address) throw Error('No public host was found.')
  // Pin the checked address for the connection while keeping TLS hostname validation.
  return new Promise((resolve, reject) => {
    const req = get(url, {
      signal, agent: false, family: address.family,
      lookup: (_name, _options, cb) => cb(null, address.address, address.family),
      headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'SXCLAW Public Page Reader' }
    }, response => {
      response.on('error', reject)
      if (response.statusCode !== 200 || !/^text\/html\b/i.test(response.headers['content-type'] ?? '')) {
        response.destroy()
        reject(Error('Expected a public HTML page. HTTP ' + response.statusCode + '. Check the final URL.'))
        return
      }
      let size = 0
      const parts: Buffer[] = []
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 2_000_000) response.destroy(Error('Page exceeds the 2 MB reading limit.'))
        else parts.push(chunk)
      })
      response.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    })
    req.on('error', reject)
  })
}

export async function launchReader(signal: AbortSignal): Promise<Browser> {
  const { chromium } = await import('playwright')
  for (const channel of ['msedge', 'chrome', undefined]) {
    signal.throwIfAborted()
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), headless: true, timeout: 8000 })
    } catch { /* Try the next installed Chromium engine. */ }
  }
  throw Error('Install Microsoft Edge or Chrome to use the isolated reader.')
}

async function render(browser: Browser, url: URL, html: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false })
  const close = () => { void context.close().catch(() => {}) }
  signal.addEventListener('abort', close, { once: true })
  try {
    signal.throwIfAborted()
    const page = await context.newPage()
    let served = false
    await context.route('**/*', async route => {
      const request = route.request()
      if (served || request.url() !== url.href || !request.isNavigationRequest() || request.frame() !== page.mainFrame())
        return route.abort()
      served = true
      await route.fulfill({ status: 200, body: html, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; sandbox" } })
    })
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 10000 })
    const content = (await page.locator('body').innerText({ timeout: 4000 })).trim()
    if (!served || page.url() !== url.href || !content) throw Error('No static text available. Review the page in a foreground browser.')
    const title = await page.title()
    signal.throwIfAborted()
    return [url.href, title, content.slice(0, 48000)].join('\n')
  } finally {
    signal.removeEventListener('abort', close)
    await context.close().catch(() => {})
  }
}

// One engine per approved plan, never one profile. Each worker owns a
// disposable context and can be cancelled without stopping its siblings.
export class OperatorPageBatch {
  private engine: Promise<Browser> | undefined
  private readonly lifetime = new AbortController()

  constructor(private readonly launch = launchReader) {}

  async document(url: URL, html: string, signal: AbortSignal) {
    const target = publicPage(url.href)
    const stop = AbortSignal.any([signal, this.lifetime.signal])
    for (let attempt = 0; ; attempt++) {
      stop.throwIfAborted()
      const pending = this.engine ??= this.launch(this.lifetime.signal)
      const engine = await pending.catch(error => {
        if (pending === this.engine) this.engine = undefined
        throw error
      })
      try {
        return await render(engine, target, html, stop)
      } catch (error) {
        stop.throwIfAborted()
        if (engine.isConnected()) throw error
        if (this.engine === pending) this.engine = undefined
        // Replay only the already downloaded, static document after an engine crash.
        if (attempt) throw error
      }
    }
  }

  async read(raw: string, signal: AbortSignal) {
    const url = publicPage(raw)
    const deadline = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(45000)])
    deadline.throwIfAborted()
    return this.document(url, await fetchDocument(url, deadline), deadline)
  }

  async close() {
    this.lifetime.abort()
    await this.engine?.then(browser => browser.close()).catch(() => {})
  }
}

export async function renderPublicDocument(url: URL, html: string, signal: AbortSignal) {
  const batch = new OperatorPageBatch()
  try { return await batch.document(url, html, signal) }
  finally { await batch.close() }
}

export async function readPublicPage(raw: string, signal: AbortSignal) {
  const batch = new OperatorPageBatch()
  try { return await batch.read(raw, signal) }
  finally { await batch.close() }
}
