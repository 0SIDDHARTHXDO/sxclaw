/**
 * Static site preview (Milestone 29).
 *
 * A deliberately small HTTP server for the `web-static` template family: it serves
 * files from ONE workspace root over loopback, with no directory listing, no
 * scripting, and no way to reach a path outside that root.
 *
 * The security decisions are the whole design:
 *  - **Loopback only.** `listen(port, '127.0.0.1')`; there is no option to bind
 *    another interface, so a preview can never be reachable from the network.
 *  - **Root confinement by resolved path.** The request path is percent-decoded
 *    once, rejected if it contains an encoded separator or NUL, resolved against
 *    the root, and then checked with `realpath` — a symlink inside the project
 *    cannot escape either. (A string-prefix check alone fails for both.)
 *  - **No execution.** GET and HEAD only; nothing is spawned, and no project
 *    script is run to "start" a preview.
 *  - **Bounded.** Requests carry a timeout, files are streamed (never buffered
 *    whole), and every socket is tracked so `stop()` cannot leave one open.
 */

import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface PreviewState {
  readonly status: 'stopped' | 'running' | 'failed'
  /** The URL a window can open; null unless running. */
  readonly url: string | null
  readonly port: number | null
  /** Absolute directory being served; null when stopped. */
  readonly root: string | null
  /** Last failure reason; null unless failed. */
  readonly error: string | null
}

export interface PreviewStartInput {
  readonly workspaceRoot: string
  /** Workspace-relative directory to serve (default: discover built output, then static entries). */
  readonly directory?: string
  /** Preferred port. 0 (default) asks the OS for a free one. */
  readonly port?: number
}

/**
 * A transformed, script-free document served only for the visual designer.
 * The renderer embeds the URL in a sandboxed iframe; the bridge script reports
 * selections over postMessage. The document is scoped to one PreviewService
 * (one window) by a random id.
 */
export interface DesignerPreviewDocument {
  readonly id: string
  readonly revision: string
  readonly html: string
}

export class PreviewError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'PreviewError'
    this.code = code
  }
}

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm'
}

const REQUEST_TIMEOUT_MS = 15_000

/**
 * The only script a designer preview may execute. It never reaches into the
 * parent document: selection and highlight cross a postMessage boundary.
 */
const DESIGNER_BRIDGE = `(() => {
  const SOURCE = 'sxclaw-designer'
  const SELECTED = 'data-sxclaw-selected'
  const style = document.createElement('style')
  style.textContent = '[data-sxclaw-selected]{outline:2px solid #2F7BD6 !important;outline-offset:1px !important;box-shadow:0 0 0 4px rgba(47,123,214,.14) !important;cursor:crosshair !important}[data-sxclaw-hover]{outline:1px dashed rgba(47,123,214,.65) !important;outline-offset:1px !important}'
  document.head.appendChild(style)
  let selected = null
  const post = (type, payload) => parent.postMessage({ source: SOURCE, type, ...(payload || {}) }, '*')
  const idOf = (target) => {
    const node = target instanceof Element ? target.closest('[data-sxclaw-id]') : null
    return node === null ? null : node.getAttribute('data-sxclaw-id')
  }
  const mark = (id) => {
    for (const node of document.querySelectorAll('[' + SELECTED + ']')) node.removeAttribute(SELECTED)
    selected = id
    if (id === null) return
    const node = document.querySelector('[data-sxclaw-id="' + CSS.escape(id) + '"]')
    if (node !== null) node.setAttribute(SELECTED, '')
  }
  document.addEventListener('pointerover', (event) => {
    for (const node of document.querySelectorAll('[data-sxclaw-hover]')) node.removeAttribute('data-sxclaw-hover')
    const id = idOf(event.target)
    if (id === null) return
    const node = document.querySelector('[data-sxclaw-id="' + CSS.escape(id) + '"]')
    if (node !== null) node.setAttribute('data-sxclaw-hover', '')
  }, true)
  document.addEventListener('click', (event) => {
    const id = idOf(event.target)
    if (id === null) return
    event.preventDefault()
    event.stopPropagation()
    mark(id)
    post('select', { id })
  }, true)
  document.addEventListener('submit', (event) => { event.preventDefault() }, true)
  window.addEventListener('message', (event) => {
    const data = event.data
    if (data && data.source === SOURCE && data.type === 'highlight') mark(typeof data.id === 'string' ? data.id : null)
  })
  post('ready', { title: document.title })
})()`

const DESIGNER_CSP = [
  "default-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "script-src 'self'",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'"
].join('; ')

export class PreviewService {
  readonly #onState: (state: PreviewState) => void
  #server: Server | null = null
  #sockets = new Set<Socket>()
  #state: PreviewState = { status: 'stopped', url: null, port: null, root: null, error: null }
  #rootReal: string | null = null
  #designer: DesignerPreviewDocument | null = null
  #operations: Promise<unknown> = Promise.resolve()

  #enqueue(action: () => Promise<PreviewState>): Promise<PreviewState> {
    const operation = this.#operations.then(action)
    this.#operations = operation.catch(() => undefined)
    return operation
  }

  constructor(options: { onState: (state: PreviewState) => void }) {
    this.#onState = options.onState
  }

  get state(): PreviewState {
    return this.#state
  }

  /** Install/replace the designer document served by this preview instance. */
  setDesignerDocument(document: DesignerPreviewDocument | null): void {
    this.#designer = document
  }

  /** URL for the current designer document; null when server/doc unavailable. */
  designerUrl(): string | null {
    if (this.#state.status !== 'running' || this.#state.url === null || this.#designer === null) return null
    return `${this.#state.url}__sxclaw_designer__/${this.#designer.id}.html?v=${encodeURIComponent(this.#designer.revision)}`
  }

  /**
   * Start (or restart) the preview for one workspace.
   *
   * Restarting is intentional: switching a preview from one project to another
   * must not leave the first server listening.
   */
  start(input: PreviewStartInput): Promise<PreviewState> {
    return this.#enqueue(() => this.#start(input))
  }

  async #start(input: PreviewStartInput): Promise<PreviewState> {
    await this.#stop()
    const root = resolve(input.workspaceRoot)
    const rootInfo = await stat(root).catch(() => null)
    if (rootInfo === null || !rootInfo.isDirectory()) {
      return this.#fail(root, 'The preview root is not a folder on disk.')
    }
    // Built output wins over source HTML (for example Vite's root index.html
    // imports TypeScript that a static browser cannot execute). An explicit
    // directory, including '.', always wins over automatic discovery.
    let directory = input.directory === undefined || input.directory.length === 0
      ? root
      : resolve(root, input.directory)
    if (input.directory === undefined || input.directory.length === 0) {
      const hasIndex = async (folder: string): Promise<boolean> => {
        try { return (await stat(join(folder, 'index.html'))).isFile() } catch { return false }
      }
      for (const candidate of ['dist', 'build', 'out', '', 'public', 'web']) {
        const folder = join(root, candidate)
        if (await hasIndex(folder)) { directory = folder; break }
      }
      if (!(await hasIndex(directory))) {
        return this.#fail(root, 'E-PREVIEW-NO-ENTRY: no index.html was found in dist/, build/, out/, the workspace root, public/ or web/. Build your web project from Tasks first. Console and mobile projects have no static web page to preview — use their run or device controls instead.')
      }
    }
    // The served directory must be inside the workspace, too.
    if (directory !== root && !directory.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)) {
      return this.#fail(root, 'The preview folder is outside the workspace.')
    }
    const directoryInfo = await stat(directory).catch(() => null)
    if (directoryInfo === null || !directoryInfo.isDirectory()) {
      return this.#fail(directory, 'The preview folder does not exist.')
    }
    let rootReal: string
    try {
      rootReal = await realpath(directory)
      const workspaceReal = await realpath(root)
      const within = relative(workspaceReal, rootReal)
      if (within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) {
        return this.#fail(directory, 'The preview folder resolves outside the workspace.')
      }
    } catch {
      return this.#fail(directory, 'The preview folder could not be resolved.')
    }

    const server = createServer((request, response) => {
      void this.#handle(rootReal, request, response)
    })
    server.requestTimeout = REQUEST_TIMEOUT_MS
    server.headersTimeout = REQUEST_TIMEOUT_MS
    server.on('connection', (socket) => {
      this.#sockets.add(socket)
      socket.on('close', () => this.#sockets.delete(socket))
    })

    /**
     * One listen attempt. Resolves false ONLY for EADDRINUSE, so a busy preferred
     * port can fall back instead of failing the whole preview; every other error is
     * a real one and resolves null.
     */
    const listenOn = (port: number): Promise<{ ok: boolean; port: number | null }> =>
      new Promise((resolveAttempt) => {
        const cleanup = (): void => {
          server.removeListener('error', onError)
          server.removeListener('listening', onListening)
        }
        const onError = (error: NodeJS.ErrnoException): void => {
          cleanup()
          resolveAttempt({ ok: false, port: error.code === 'EADDRINUSE' ? port : null })
        }
        const onListening = (): void => {
          cleanup()
          const address = server.address() as AddressInfo | null
          resolveAttempt({ ok: true, port: address === null ? null : address.port })
        }
        server.once('error', onError)
        server.once('listening', onListening)
        // `exclusive` matters on Windows: with libuv's default SO_REUSEADDR a
        // second bind to a held port can SUCCEED, silently sharing it with another
        // process. Exclusive reporting makes a busy port a real EADDRINUSE, which is
        // what the fallback below is for.
        server.listen({ port, host: '127.0.0.1', exclusive: true })
      })

    const preferred = input.port !== undefined && input.port > 0 ? input.port : 0
    const preferredAttempt = preferred === 0 ? null : await listenOn(preferred)
    // Only an ACTUAL bind counts; a busy port must fall through to the fallback.
    let port: number | null = preferredAttempt?.ok === true ? preferredAttempt.port : null
    if (port === null) {
      const fallback = await listenOn(0)
      port = fallback.ok ? fallback.port : null
    }

    if (port === null) {
      server.close()
      return this.#fail(directory, 'The preview server could not bind a loopback port.')
    }

    this.#server = server
    this.#rootReal = rootReal
    this.#state = {
      status: 'running',
      url: `http://127.0.0.1:${port}/`,
      port,
      root: rootReal,
      error: null
    }
    this.#onState(this.#state)
    return this.#state
  }

  stop(): Promise<PreviewState> {
    return this.#enqueue(() => this.#stop())
  }

  async #stop(): Promise<PreviewState> {
    const server = this.#server
    this.#server = null
    this.#rootReal = null
    this.#designer = null
    if (server !== null) {
      for (const socket of this.#sockets) socket.destroy()
      this.#sockets.clear()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    }
    const wasRunning = this.#state.status !== 'stopped'
    this.#state = { status: 'stopped', url: null, port: null, root: null, error: null }
    if (wasRunning) this.#onState(this.#state)
    return this.#state
  }

  #fail(root: string, message: string): PreviewState {
    this.#state = { status: 'failed', url: null, port: null, root, error: message }
    this.#onState(this.#state)
    return this.#state
  }

  async #handle(rootReal: string, request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse): Promise<void> {
    const method = request.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Method not allowed.')
      return
    }
    const url = request.url ?? '/'
    const pathPart = url.split('?')[0]?.split('#')[0] ?? '/'
    if (pathPart === '/__sxclaw_designer__/bridge.js') {
      response.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(DESIGNER_BRIDGE)),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': DESIGNER_CSP
      })
      response.end(method === 'HEAD' ? undefined : DESIGNER_BRIDGE)
      return
    }
    const designerMatch = /^\/__sxclaw_designer__\/([A-Za-z0-9-]{8,64})\.html$/u.exec(pathPart)
    if (designerMatch !== null) {
      const document = this.#designer
      if (document === null || document.id !== designerMatch[1]) {
        this.#notFound(response)
        return
      }
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(document.html)),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': DESIGNER_CSP
      })
      response.end(method === 'HEAD' ? undefined : document.html)
      return
    }
    const relative = resolveTarget(pathPart)
    if (relative === null) {
      this.#notFound(response)
      return
    }
    const absolute = join(rootReal, ...relative)
    let target: string
    let directoryRequest = false
    try {
      // `realpath` is what makes confinement real: a symlink inside the project
      // that points outside it resolves outside and is rejected below.
      const info = await stat(absolute)
      directoryRequest = info.isDirectory()
      target = info.isDirectory() ? join(absolute, 'index.html') : absolute
    } catch {
      this.#notFound(response)
      return
    }
    let realTarget: string
    try {
      realTarget = await realpath(target)
    } catch {
      this.#notFound(response)
      return
    }
    const rootPrefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`
    if (realTarget !== rootReal && !realTarget.startsWith(rootPrefix)) {
      // Escape attempt (traversal or an out-of-root symlink): refuse without
      // disclosing whether the target exists.
      this.#notFound(response)
      return
    }
    const info = await stat(realTarget).catch(() => null)
    if (info === null || !info.isFile()) {
      this.#notFound(response)
      return
    }
    // Without a trailing slash the browser resolves ./styles.css against the
    // parent directory, even though we served this directory's index.html.
    if (directoryRequest && !pathPart.endsWith('/')) {
      const pathname = '/' + relative.map(segment => encodeURIComponent(segment)).join('/') + '/'
      const query = url.includes('?') ? url.slice(url.indexOf('?')).split('#')[0] : ''
      response.writeHead(302, { Location: pathname + query, 'Cache-Control': 'no-store' })
      response.end()
      return
    }
    const type = MIME[extname(realTarget).toLowerCase()] ?? 'application/octet-stream'
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': String(info.size),
      // A preview is always the user's current files, never a cached copy.
      'Cache-Control': 'no-store',
      // Defensive: the preview never serves content the browser should guess at.
      'X-Content-Type-Options': 'nosniff'
    })
    if (method === 'HEAD') {
      response.end()
      return
    }
    const stream = createReadStream(realTarget)
    stream.on('error', () => response.destroy())
    stream.pipe(response)
  }

  #notFound(response: import('node:http').ServerResponse): void {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    response.end('Not found.')
  }
}

/**
 * Turn a request path into safe segments, or null when it cannot be served.
 *
 * Decoding happens ONCE and an encoded separator (`%2f`, `%5c`) is rejected
 * outright: otherwise `..%2f..` would smuggle a separator past a check that ran
 * on the raw string. NUL is rejected for the same reason (it truncates paths in
 * some syscalls).
 */
export function resolveTarget(pathPart: string): string[] | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathPart)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  if (/%2f|%5c/iu.test(pathPart)) return null
  if (decoded.includes('\\')) return null
  const segments = decoded.split('/').filter((segment) => segment.length > 0)
  if (segments.some((segment) => segment === '..' || segment === '.')) return null
  return segments
}
