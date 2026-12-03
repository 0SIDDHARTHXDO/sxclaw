/**
 * Session J — loopback webview server owned by one extension host.
 *
 * Extension-provided HTML is served from a tokenised 127.0.0.1 origin, never from
 * the SXCLAW renderer origin. The document is framed by a sandboxed iframe without
 * same-origin access, so it has no Node/Electron/preload/IPC privileges. The server
 * only serves opaque session HTML, a tiny message bridge and a strict asset-type
 * allowlist confined to the extension package after a realpath check.
 */

import { randomBytes } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { extname, resolve, sep } from 'node:path'

const MAX_HTML_BYTES = 1024 * 1024
const MAX_RESOURCE_BYTES = 5 * 1024 * 1024
const MAX_VIEWS = 20

const MIME: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf'
}

const BRIDGE = `(() => {
  const SOURCE = 'sxclaw-webview';
  const HOST = 'sxclaw-webview-host';
  let acquired = false;
  let state;
  const post = (type, payload) => {
    try {
      parent.postMessage({ source: SOURCE, type, ...(payload === undefined ? {} : { payload }) }, '*');
    } catch (_) { /* parent can be gone */ }
  };
  window.acquireVsCodeApi = () => {
    if (acquired) throw new Error('acquireVsCodeApi can only be called once.');
    acquired = true;
    return Object.freeze({
      postMessage: (message) => { post('message', message); },
      getState: () => state,
      setState: (next) => { state = next; return next; }
    });
  };
  window.addEventListener('message', (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (!data || data.source !== HOST || data.type !== 'message') return;
    window.dispatchEvent(new MessageEvent('message', { data: data.payload }));
  });
  document.addEventListener('click', (event) => {
    const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!anchor) return;
    let target;
    try { target = new URL(anchor.href, location.href); } catch (_) { event.preventDefault(); return; }
    if (target.origin !== location.origin) {
      event.preventDefault();
      post('external', target.href);
    }
  }, true);
})();`

interface WebviewEntry {
  html: string | null
  enableScripts: boolean
  generation: number
}

export interface ExtensionWebviewServerOptions {
  readonly extensionId: string
  readonly packageRoot: string
}

export class ExtensionWebviewServer {
  readonly #options: ExtensionWebviewServerOptions
  #server: Server | null = null
  #port: number | null = null
  #token = randomBytes(18).toString('hex')
  #views = new Map<string, WebviewEntry>()
  #sockets = new Set<Socket>()
  #rootReal: string | null = null

  constructor(options: ExtensionWebviewServerOptions) {
    this.#options = options
  }

  get origin(): string | null {
    return this.#port === null ? null : `http://127.0.0.1:${this.#port}`
  }

  get baseUrl(): string | null {
    const origin = this.origin
    return origin === null ? null : `${origin}/webview/${this.#token}/`
  }

  get resourceBase(): string | null {
    const origin = this.origin
    return origin === null ? null : `${origin}/resource/${this.#token}/`
  }

  async start(): Promise<{ baseUrl: string; resourceBase: string; cspSource: string }> {
    if (this.#server !== null && this.#port !== null) {
      return {
        baseUrl: this.baseUrl as string,
        resourceBase: this.resourceBase as string,
        cspSource: this.origin as string
      }
    }
    const root = await realpath(this.#options.packageRoot).catch(() => null)
    if (root === null) throw new Error('The extension package directory could not be resolved.')
    this.#rootReal = root
    const server = createServer((request, response) => {
      void this.#serve(request.method ?? 'GET', request.url ?? '/', response)
    })
    server.on('connection', (socket) => {
      this.#sockets.add(socket)
      socket.on('close', () => this.#sockets.delete(socket))
    })
    await new Promise<void>((resolvePromise, rejectPromise) => {
      server.once('error', rejectPromise)
      server.listen(0, '127.0.0.1', () => resolvePromise())
    }).catch((error: unknown) => {
      server.close()
      throw new Error(`The webview server could not start: ${error instanceof Error ? error.message : String(error)}`)
    })
    const address = server.address() as AddressInfo | string | null
    if (address === null || typeof address === 'string') {
      server.close()
      throw new Error('The webview server did not report a loopback port.')
    }
    this.#server = server
    this.#port = address.port
    return {
      baseUrl: this.baseUrl as string,
      resourceBase: this.resourceBase as string,
      cspSource: this.origin as string
    }
  }

  /** Register/update one view's HTML. Returns the new generation. */
  setHtml(viewId: string, html: string, enableScripts: boolean): number {
    if (html.length > MAX_HTML_BYTES) throw new Error('The webview HTML exceeds the 1 MB limit.')
    const current = this.#views.get(viewId)
    if (current === undefined && this.#views.size >= MAX_VIEWS) throw new Error('Too many webviews in one extension host.')
    const generation = (current?.generation ?? 0) + 1
    this.#views.set(viewId, { html, enableScripts, generation })
    return generation
  }

  generation(viewId: string): number {
    return this.#views.get(viewId)?.generation ?? 0
  }

  hasHtml(viewId: string): boolean {
    return (this.#views.get(viewId)?.html ?? null) !== null
  }

  url(viewId: string): string | null {
    const base = this.baseUrl
    if (base === null) return null
    return `${base}${encodeURIComponent(viewId)}?v=${this.generation(viewId)}`
  }

  remove(viewId: string): void {
    this.#views.delete(viewId)
  }

  async stop(): Promise<void> {
    const server = this.#server
    this.#server = null
    this.#port = null
    this.#views.clear()
    for (const socket of this.#sockets) socket.destroy()
    this.#sockets.clear()
    if (server !== null) {
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    }
  }

  #csp(enableScripts: boolean): string {
    const origin = this.origin as string
    return [
      "default-src 'none'",
      `img-src ${origin} data: blob:`,
      `media-src ${origin} data:`,
      `font-src ${origin} data:`,
      `style-src ${origin} 'unsafe-inline'`,
      enableScripts ? `script-src ${origin} 'unsafe-inline'` : "script-src 'none'",
      "connect-src 'none'",
      "object-src 'none'",
      "frame-src 'none'",
      "base-uri 'none'",
      "form-action 'none'"
    ].join('; ')
  }

  #inject(viewId: string, entry: WebviewEntry): string {
    let html = (entry.html ?? '<!doctype html><html><body></body></html>')
      .replace(/<base\b[^>]*>/giu, '')
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/giu, '')
    if (!entry.enableScripts) return html
    // The bridge MUST run before extension scripts: acquireVsCodeApi is captured at
    // module evaluation time. Inject it at the start of <head> (or the document).
    const bridge = `<script src="/webview/${this.#token}/bridge.js"></script>`
    const head = /<head[^>]*>/iu.exec(html)
    if (head === null) return `${bridge}${html}`
    const at = head.index + head[0].length
    return `${html.slice(0, at)}${bridge}${html.slice(at)}`
  }

  async #serve(method: string, rawUrl: string, response: import('node:http').ServerResponse): Promise<void> {
    const send = (status: number, headers: Record<string, string>, body?: Buffer | string): void => {
      if (response.headersSent) return
      response.writeHead(status, headers)
      response.end(method === 'HEAD' ? undefined : body)
    }
    if (method !== 'GET' && method !== 'HEAD') {
      send(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    let pathname: string
    try {
      pathname = new URL(rawUrl, 'http://127.0.0.1').pathname
    } catch {
      send(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const segments = pathname.split('/').filter((segment) => segment.length > 0)
    if (segments[0] !== 'webview' && segments[0] !== 'resource') {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    if (segments[1] !== this.#token) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    if (segments[0] === 'webview' && segments[2] === 'bridge.js') {
      send(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'cross-origin'
      }, BRIDGE)
      return
    }
    let viewId: string
    try {
      viewId = decodeURIComponent(segments[2] ?? '')
    } catch {
      send(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    if (segments[0] === 'webview') {
      const entry = this.#views.get(viewId)
      if (entry === undefined) {
        send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        return
      }
      const body = this.#inject(viewId, entry)
      send(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': this.#csp(entry.enableScripts),
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'cross-origin'
      }, body)
      return
    }
    // Resource route: /resource/<token>/<viewId>/<package-relative path>
    const root = this.#rootReal
    if (root === null) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    let parts: string[]
    try {
      parts = segments.slice(3).map((segment) => decodeURIComponent(segment))
    } catch {
      send(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const normalized = parts.join('/')
    if (normalized.length === 0 || normalized.length > 500 || normalized.includes('\0') ||
      normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || normalized.split('/').includes('..')) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const mime = MIME[extname(normalized).toLowerCase()]
    if (mime === undefined) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const candidate = resolve(root, ...parts)
    const real = await realpath(candidate).catch(() => null)
    if (real === null || !(real === root || real.startsWith(`${root}${sep}`))) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const info = await stat(real).catch(() => null)
    if (info === null || !info.isFile() || info.size > MAX_RESOURCE_BYTES) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    const body = await readFile(real).catch(() => null)
    if (body === null) {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return
    }
    send(200, {
      'Content-Type': mime,
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*'
    }, body)
  }
}
