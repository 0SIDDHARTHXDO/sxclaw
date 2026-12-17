/**
 * LSP client manager (Phase 8). Speaks Language Server Protocol over a
 * pluggable transport (default: child process stdio). Only the surface the
 * coding agent needs: initialize, diagnostics, hover, definition,
 * references, documentSymbol. Requests are JSON-RPC 2.0 with Content-Length
 * framing per the LSP specification.
 */

import { spawn } from 'node:child_process'

export interface LspPosition {
  readonly line: number
  readonly character: number
}

export interface LspLocation {
  readonly symbol?: string
  readonly uri: string
  readonly line: number
  readonly character: number
}

export interface LspDiagnostic {
  readonly code?: string | number
  readonly end?: { line: number; character: number }
  readonly uri: string
  readonly line: number
  readonly character: number
  readonly severity: 'error' | 'warning' | 'info' | 'hint'
  readonly message: string
  readonly source: string | null
}

export interface LspSymbol {
  readonly name: string
  readonly kind: number
  readonly line: number
  readonly character: number
}

export interface LspTransport {
  send(payload: string): void
  onData(handler: (chunk: string | Buffer) => void): void
  onClose(handler: () => void): void
  dispose(): Promise<void>
}

export interface LspServerSpec {
  readonly command: string
  readonly args?: readonly string[]
  readonly rootUri: string
  readonly languageId: string
}

const SEVERITY: Record<number, LspDiagnostic['severity']> = { 1: 'error', 2: 'warning', 3: 'info', 4: 'hint' }

/** The four LSP features this client consumes, as negotiated in `initialize`. */
export type LspFeature = 'hover' | 'definition' | 'references' | 'documentSymbol' | 'completion' | 'rename'

const FEATURE_CAPABILITY: Record<LspFeature, string> = {
  hover: 'hoverProvider',
  definition: 'definitionProvider',
  references: 'referencesProvider',
  documentSymbol: 'documentSymbolProvider',
  completion: 'completionProvider',
  rename: 'renameProvider'
}

/**
 * A query the server never advertised, or one that was cancelled.
 *
 * Distinct from a transport failure: "this server does not do that" and "the
 * server died" are different facts and the UI must be able to tell them apart.
 */
export class LspQueryError extends Error {
  readonly code: 'unsupported' | 'cancelled' | 'timeout'

  constructor(code: 'unsupported' | 'cancelled' | 'timeout', message: string) {
    super(message)
    this.name = 'LspQueryError'
    this.code = code
  }
}

/** Default deadline for an interactive query; a wedged server must not hang the UI. */
const QUERY_TIMEOUT_MS = 8_000

export interface LspRequestOptions {
  /** Aborting sends `$/cancelRequest` and rejects with LspQueryError('cancelled'). */
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

export class LspClient {
  readonly #transport: LspTransport
  #nextId = 1
  readonly #pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  #buffer: Buffer = Buffer.alloc(0)
  readonly #diagnostics = new Map<string, LspDiagnostic[]>()
  readonly #diagnosticHandlers: ((uri: string, diagnostics: readonly LspDiagnostic[]) => void)[] = []
  readonly #serverName: string
  /** What the server advertised in its `initialize` result. Empty until it answers. */
  #capabilities: Record<string, unknown> = {}
  #closed = false

  constructor(transport: LspTransport, serverName: string) {
    this.#transport = transport
    this.#serverName = serverName
    transport.onData((chunk) => this.#ingest(chunk))
    transport.onClose(() => {
      this.#closed = true
      for (const pending of this.#pending.values()) {
        pending.reject(new Error(`LSP server ${this.#serverName} closed unexpectedly.`))
      }
      this.#pending.clear()
    })
  }

  get serverName(): string {
    return this.#serverName
  }

  get closed(): boolean {
    return this.#closed
  }

  /** Record what the server answered. Called once, from the initialize response. */
  setCapabilities(capabilities: Record<string, unknown>): void {
    this.#capabilities = capabilities
  }

  get capabilities(): Record<string, unknown> {
    return this.#capabilities
  }

  /**
   * Whether the server advertised a feature.
   *
   * A capability may be `true` or an options object (or a registration object);
   * anything present and truthy counts, which is what the specification means.
   */
  supports(feature: LspFeature): boolean {
    const value = this.#capabilities[FEATURE_CAPABILITY[feature]]
    return value !== undefined && value !== null && value !== false
  }

  /** The negotiated set, safe to hand to the renderer. */
  features(): Record<LspFeature, boolean> {
    return {
      hover: this.supports('hover'),
      definition: this.supports('definition'),
      references: this.supports('references'),
      documentSymbol: this.supports('documentSymbol'),
      completion: this.supports('completion'),
      rename: this.supports('rename')
    }
  }

  /** How many requests this client has issued; used as evidence in the UI. */
  get requestCount(): number {
    return this.#nextId - 1
  }

  /**
   * Subscribe to `textDocument/publishDiagnostics` notifications.
   *
   * Servers push diagnostics unprompted, so without this a session would hold
   * fresh diagnostics that nothing could ever surface. Returns an unsubscribe
   * function.
   */
  onDiagnostics(handler: (uri: string, diagnostics: readonly LspDiagnostic[]) => void): () => void {
    this.#diagnosticHandlers.push(handler)
    return () => {
      const index = this.#diagnosticHandlers.indexOf(handler)
      if (index >= 0) this.#diagnosticHandlers.splice(index, 1)
    }
  }

  /** Spawn the language server over stdio and perform the initialize handshake. */
  static async connect(spec: LspServerSpec): Promise<LspClient> {
    const child = spawn(spec.command, spec.args ?? [], { stdio: ['pipe', 'pipe', 'pipe'] })
    const transport: LspTransport = {
      send: (payload) => {
        if (child.stdin.write(payload) === false) child.stdin.once('drain', () => undefined)
      },
      onData: (handler) => child.stdout.on('data', (chunk: Buffer) => handler(chunk)),
      onClose: (handler) => {
        child.on('exit', handler)
        child.on('error', handler)
      },
      dispose: async () => {
        if (child.exitCode !== null || child.signalCode !== null) return
        // `exit` was already sent by shutdown(). Give the server a bounded chance
        // to end on its own before killing it: on Windows the OS can recycle a
        // just-exited server's PID for an unrelated child (a debuggee spawned at
        // the same moment), and a blind child.kill() then terminates that child.
        const exited = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), 500)
          const done = (): void => {
            clearTimeout(timer)
            resolve(true)
          }
          child.once('exit', done)
          child.once('error', done)
        })
        if (!exited && child.exitCode === null && child.signalCode === null) child.kill()
      }
    }
    const client = new LspClient(transport, spec.command)
    const initialized = await client.request('initialize', {
      processId: process.pid,
      rootUri: spec.rootUri,
      capabilities: {
        textDocument: {
          hover: { contentFormat: ['plaintext'] },
          definition: { linkSupport: false },
          publishDiagnostics: { relatedInformation: false }
        }
      }
    }) as { readonly capabilities?: Record<string, unknown> } | null
    client.setCapabilities(initialized?.capabilities ?? {})
    client.notify('initialized', {})
    return client
  }

  async request(method: string, params: unknown, options: LspRequestOptions = {}): Promise<unknown> {
    if (this.#closed) throw new Error(`LSP server ${this.#serverName} is not running.`)
    const id = this.#nextId++
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const timeoutMs = options.timeoutMs ?? QUERY_TIMEOUT_MS
    return await new Promise<unknown>((resolve, reject) => {
      let settled = false
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer)
        options.signal?.removeEventListener('abort', onAbort)
        this.#pending.delete(id)
      }
      const settle = (run: () => void): void => {
        if (settled) return
        settled = true
        cleanup()
        run()
      }
      const onAbort = (): void => {
        // Tell the server to stop working on it; a late response is then ignored
        // because the pending entry is already gone.
        settle(() => {
          this.notify('$/cancelRequest', { id })
          reject(new LspQueryError('cancelled', `The ${method} request was cancelled.`))
        })
      }
      const timer = Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => {
            settle(() => {
              this.notify('$/cancelRequest', { id })
              reject(new LspQueryError('timeout', `The ${method} request did not answer within ${Math.round(timeoutMs / 1_000)}s.`))
            })
          }, timeoutMs)
        : undefined
      timer?.unref?.()
      if (options.signal?.aborted === true) {
        onAbort()
        return
      }
      options.signal?.addEventListener('abort', onAbort, { once: true })
      this.#pending.set(id, {
        resolve: (value) => settle(() => resolve(value)),
        reject: (error) => settle(() => reject(error))
      })
      this.#transport.send(frame(payload))
    })
  }

  notify(method: string, params: unknown): void {
    this.#transport.send(frame(JSON.stringify({ jsonrpc: '2.0', method, params })))
  }

  /** Open (didOpen) a file so the server starts analyzing it. */
  openDocument(uri: string, languageId: string, text: string, version = 1): void {
    this.notify('textDocument/didOpen', {
      textDocument: { uri, languageId, version, text }
    })
  }

  /**
   * Replace the document's content on the server (didChange).
   *
   * Full sync: `contentChanges` carries the whole text and no range, which the
   * server applies as a replacement. That is what `textDocumentSync.change = 1`
   * declared in `initialize` promises, and it removes any chance of a client and
   * server disagreeing about an incremental edit.
   */
  changeDocument(uri: string, text: string, version: number): void {
    this.notify('textDocument/didChange', {
      textDocument: { uri, version },
      contentChanges: [{ text }]
    })
  }

  /** The document is no longer open (didClose); the session itself stays alive. */
  closeDocument(uri: string): void {
    this.notify('textDocument/didClose', { textDocument: { uri } })
  }

  /** Refuse a query the server never advertised, instead of sending it. */
  #requireFeature(feature: LspFeature, method: string): void {
    if (this.supports(feature)) return
    throw new LspQueryError(
      'unsupported',
      `This language server does not support ${method} (it did not advertise ${FEATURE_CAPABILITY[feature]}).`
    )
  }

  async hover(uri: string, position: LspPosition, options: LspRequestOptions = {}): Promise<string | null> {
    this.#requireFeature('hover', 'hover')
    const result = await this.request('textDocument/hover', { textDocument: { uri }, position }, options) as {
      readonly contents?: string | { readonly value?: string }
    } | null
    if (result === null || result === undefined) return null
    if (typeof result.contents === 'string') return result.contents
    return result.contents?.value ?? null
  }

  async navigate(
    kind: 'implementation' | 'typeDefinition' | 'declaration' | 'incomingCalls' | 'outgoingCalls',
    uri: string, position: LspPosition, options: LspRequestOptions = {}
  ): Promise<readonly LspLocation[]> {
    const calls = kind === 'incomingCalls' || kind === 'outgoingCalls'
    const provider = calls ? 'callHierarchyProvider' : kind + 'Provider'
    if (!this.capabilities[provider]) return []
    const params = { textDocument: { uri }, position }
    if (!calls) return normalizeLocations(await this.request('textDocument/' + kind, params, options))
    const items = await this.request('textDocument/prepareCallHierarchy', params, options)
    if (!Array.isArray(items)) return []
    // Server-specific item data stays on this connection. A declaration may
    // have multiple overloads. Keep one result per distinct target.
    const targets = new Map<string, LspLocation>()
    if (items.length > 8) throw new Error('Select a more specific overload to inspect its calls.')
    for (const item of items) {
      if (!item || typeof item !== 'object' || options.signal?.aborted) continue
      const edges = await this.request('callHierarchy/' + kind, { item }, options)
      if (!Array.isArray(edges)) continue
      for (const edge of edges) {
        const target = kind === 'incomingCalls' ? edge?.from : edge?.to
        if (!target) continue
        const [loc] = normalizeLocations({uri:target.uri, range:target.selectionRange ?? target.range})
        if (!loc) continue
        const symbol = typeof target.name === 'string' ? target.name.slice(0,256) : undefined
        targets.set(JSON.stringify(loc), symbol ? {...loc, symbol} : loc)
        if (targets.size > 8192) throw new Error('Too many call targets. Narrow the workspace.')
      }
    }
    return [...targets.values()]
  }

  async definition(uri: string, position: LspPosition, options: LspRequestOptions = {}): Promise<readonly LspLocation[]> {
    this.#requireFeature('definition', 'go to definition')
    const result = await this.request('textDocument/definition', { textDocument: { uri }, position }, options)
    return normalizeLocations(result)
  }

  async references(
    uri: string,
    position: LspPosition,
    includeDeclaration = false,
    options: LspRequestOptions = {}
  ): Promise<readonly LspLocation[]> {
    this.#requireFeature('references', 'find references')
    const result = await this.request('textDocument/references', {
      textDocument: { uri },
      position,
      context: { includeDeclaration }
    }, options)
    return normalizeLocations(result)
  }

  async documentSymbols(uri: string, options: LspRequestOptions = {}): Promise<readonly LspSymbol[]> {
    this.#requireFeature('documentSymbol', 'document symbols')
    const result = await this.request('textDocument/documentSymbol', { textDocument: { uri } }, options) as readonly {
      readonly name?: string
      readonly kind?: number
      /** DocumentSymbol shape (hierarchical servers). */
      readonly range?: { readonly start?: { readonly line?: number; readonly character?: number } }
      /** SymbolInformation shape — what tsserver returns with hierarchical support off. */
      readonly location?: { readonly range?: { readonly start?: { readonly line?: number; readonly character?: number } } }
    }[] | null
    if (!Array.isArray(result)) return []
    return result.flatMap((symbol) => {
      if (typeof symbol?.name !== 'string') return []
      // Both shapes are legal answers to documentSymbol, and which one arrives was
      // negotiated in `initialize`. Reading only `range` silently reported every
      // tsserver symbol at line 0 — an outline that looks complete and is wrong.
      const start = symbol.range?.start ?? symbol.location?.range?.start
      return [{
        name: symbol.name,
        kind: symbol.kind ?? 0,
        line: start?.line ?? 0,
        character: start?.character ?? 0
      }]
    })
  }

  diagnosticsFor(uri: string): readonly LspDiagnostic[] {
    return this.#diagnostics.get(uri) ?? []
  }

  allDiagnostics(): readonly LspDiagnostic[] {
    return [...this.#diagnostics.values()].flat()
  }

  async shutdown(): Promise<void> {
    try {
      await this.request('shutdown', null)
      this.notify('exit', null)
    } catch {
      // server may already be gone — dispose regardless
    }
    await this.#transport.dispose()
  }

  #ingest(chunk: string | Buffer): void {
    if (this.#closed) return
    this.#buffer = Buffer.concat([this.#buffer, typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk])
    const fail = (): void => {
      this.#closed = true
      this.#buffer = Buffer.alloc(0)
      for (const pending of this.#pending.values()) pending.reject(new Error('The LSP stream exceeded its framing limits or has an invalid header.'))
      this.#pending.clear()
      void this.#transport.dispose().catch(() => undefined)
    }
    while (true) {
      const headerEnd = this.#buffer.indexOf('\r\n\r\n')
      if (headerEnd === -1) { if (this.#buffer.length > 8192) fail(); return }
      if (headerEnd > 8192) { fail(); return }
      const lengths = [...this.#buffer.subarray(0, headerEnd).toString('ascii').matchAll(/^content-length:\s*(\d+)\s*$/gimu)]
      if (lengths.length !== 1) { fail(); return }
      const length = Number(lengths[0]![1])
      if (!Number.isSafeInteger(length) || length < 0 || length > 16 * 1024 * 1024) { fail(); return }
      const bodyStart = headerEnd + 4
      if (this.#buffer.length < bodyStart + length) return
      const body = this.#buffer.subarray(bodyStart, bodyStart + length).toString('utf8')
      this.#buffer = this.#buffer.subarray(bodyStart + length)
      this.#dispatch(body)
    }
  }

  #dispatch(body: string): void {
    let message: { readonly id?: number; readonly method?: string; readonly params?: unknown; readonly result?: unknown; readonly error?: { readonly message?: string } }
    try {
      message = JSON.parse(body)
    } catch {
      return
    }
    if (message.method === 'textDocument/publishDiagnostics' && message.params !== undefined && typeof message.params === 'object') {
      const params = message.params as { readonly uri?: string; readonly diagnostics?: readonly { readonly code?:unknown; readonly range?: { readonly start?: { readonly line?: number; readonly character?: number }; readonly end?: { readonly line?: number; readonly character?: number } }; readonly severity?: number; readonly message?: string; readonly source?: string }[] }
      if (typeof params.uri === 'string') {
        const parsed: LspDiagnostic[] = (params.diagnostics ?? []).flatMap((diagnostic) => {
          const text = diagnostic.message ?? ''
          if (text.length === 0) return []
          return [{
            uri: params.uri ?? '',
            line: diagnostic.range?.start?.line ?? 0,
            character: diagnostic.range?.start?.character ?? 0,
            ...(typeof diagnostic.code === 'number' || (typeof diagnostic.code === 'string' && diagnostic.code.length <= 128) ? {code:diagnostic.code} : {}),
            ...(Number.isSafeInteger(diagnostic.range?.end?.line) && Number.isSafeInteger(diagnostic.range?.end?.character) ?
              {end: {line:diagnostic.range!.end!.line!,character:diagnostic.range!.end!.character!}} : {}),
            severity: SEVERITY[diagnostic.severity ?? 1] ?? 'error',
            message: text,
            source: diagnostic.source ?? null
          }]
        })
        // An empty array is a real signal: the server is retracting earlier
        // diagnostics for this file. Storing it (rather than deleting the key)
        // keeps "clean" distinguishable from "never analysed".
        this.#diagnostics.set(params.uri, parsed)
        for (const handler of [...this.#diagnosticHandlers]) {
          handler(params.uri, parsed)
        }
      }
      return
    }
    if (typeof message.id === 'number') {
      const pending = this.#pending.get(message.id)
      if (pending === undefined) return
      this.#pending.delete(message.id)
      if (message.error !== undefined) {
        pending.reject(new Error(message.error.message ?? 'LSP request failed.'))
      } else {
        pending.resolve(message.result)
      }
    }
  }
}

function frame(payload: string): string {
  return `Content-Length: ${Buffer.byteLength(payload, 'utf8')}\r\n\r\n${payload}`
}

function normalizeLocations(result: unknown): readonly LspLocation[] {
  const list = Array.isArray(result) ? result : result !== null && result !== undefined ? [result] : []
  return list.flatMap((item) => {
    if (item === null || typeof item !== 'object') return []
    type Range = { start?: { line?: number; character?: number } }
    const loc = item as {uri?: string; targetUri?: string; range?: Range; targetSelectionRange?: Range; targetRange?: Range}
    const uri = loc.uri ?? loc.targetUri
    const point = (loc.range ?? loc.targetSelectionRange ?? loc.targetRange)?.start
    if (typeof uri !== 'string' || !point || !Number.isSafeInteger(point.line) || !Number.isSafeInteger(point.character) ||
      point.line! < 0 || point.character! < 0) return []
    return [{uri, line:point.line!, character:point.character!}]
  })
}
