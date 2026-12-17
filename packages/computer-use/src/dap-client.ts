/**
 * DAP debugger client (Phase 8). Speaks the Debug Adapter Protocol over a
 * pluggable transport (default: TCP to a local debug adapter). Surface the
 * coding agent needs: launch/attach, breakpoints, threads, stack trace,
 * variables, scopes, continue, pause, disconnect. Repro-first policy lives
 * here: `waitStopped` only ever resumes with `continue` — never "exception"
 * swallowing.
 */

import { isUtf8 } from 'node:buffer'
import { connect as netConnect, type Socket } from 'node:net'

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000
const DEFAULT_DISCONNECT_TIMEOUT_MS = 2_000
const MAX_TIMEOUT_MS = 2_147_483_647
// Limits apply to individual frames, not to a transport chunk containing many
// frames. The header limit includes the terminating CRLFCRLF.
const MAX_HEADER_BYTES = 8 * 1024
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024

export interface DapBreakpoint {
  readonly id: number | null
  readonly verified: boolean
  readonly line: number
  /** Adapter-supplied reason when a breakpoint could not be bound. */
  readonly message?: string | null
}

export interface DapStackFrame {
  readonly id: number
  readonly name: string
  readonly line: number
  readonly column: number
  readonly sourcePath: string | null
}

export interface DapVariable {
  readonly name: string
  readonly value: string
  readonly variablesReference: number
}

export interface DapStopEvent {
  readonly reason: string
  readonly threadId: number | null
}

/**
 * A requested breakpoint: a line plus the optional condition/logpoint the
 * DEBUGGER evaluates. Nothing here is simulated by the UI.
 */
export interface DapSourceBreakpoint {
  readonly line: number
  readonly condition?: string | null
  readonly logMessage?: string | null
}

/** What `evaluate` returned; failures reject so callers can show them honestly. */
export interface DapEvaluation {
  readonly result: string
  readonly type: string
  readonly variablesReference: number
}

/**
 * The subset of adapter capabilities the launch sequence and the UI depend on.
 *
 * `supportsConfigurationDoneRequest` says whether configurationDone is
 * supported, not when launch/attach will respond. Adapters may hold that response
 * until configuration is finished. Observe `waitForInitialized()` separately
 * before setting breakpoints and completing configuration.
 */
export interface DapCapabilities {
  readonly supportsConfigurationDoneRequest: boolean
  readonly supportsConditionalBreakpoints: boolean
  readonly supportsLogPoints: boolean
  readonly supportsEvaluateForHovers: boolean
  readonly supportsRestartRequest: boolean
}

export interface DapTransport {
  send(payload: string): void
  /**
   * Prefer Buffer chunks for byte streams, including split UTF-8 characters.
   * Existing string transports remain supported, but must decode UTF-8 across
   * chunk boundaries themselves (for example with a StringDecoder).
   */
  onData(handler: (chunk: string | Buffer) => void): void
  onClose(handler: () => void): void
  dispose(): Promise<void>
}

export interface DapClientOptions {
  /** Positive integer milliseconds; defaults to 20_000. */
  readonly requestTimeoutMs?: number
  /**
   * Deadline for each of the disconnect request and transport disposal phases.
   * Defaults to the smaller of requestTimeoutMs and 2_000 ms. A direct dispose()
   * has only the disposal phase; disconnect() can take up to two such deadlines.
   */
  readonly disconnectTimeoutMs?: number
}

interface PendingDapResult<T> {
  readonly resolve: (value: T) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class DapClient {
  readonly #transport: DapTransport
  readonly #requestTimeoutMs: number
  readonly #disconnectTimeoutMs: number
  #nextSeq = 1
  readonly #pending = new Map<number, PendingDapResult<unknown>>()
  readonly #initializedWaiters = new Set<PendingDapResult<void>>()
  readonly #stopWaiters: ((event: DapStopEvent) => void)[] = []
  readonly #eventHandlers: ((name: string, body: unknown) => void)[] = []
  #lastStop: DapStopEvent | null = null
  #initialized = false
  #closed = false
  #disposePromise: Promise<void> | null = null
  #buffer: Buffer = Buffer.alloc(0)
  #bodyLength: number | null = null
  #bodyBytes = 0
  #ingesting = false
  readonly #queuedChunks: Buffer[] = []
  #queuedBytes = 0

  constructor(transport: DapTransport, options: DapClientOptions = {}) {
    this.#transport = transport
    this.#requestTimeoutMs = checkedTimeout(options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS, 'requestTimeoutMs')
    this.#disconnectTimeoutMs = checkedTimeout(
      options.disconnectTimeoutMs ?? Math.min(this.#requestTimeoutMs, DEFAULT_DISCONNECT_TIMEOUT_MS),
      'disconnectTimeoutMs'
    )
    transport.onClose(() => this.#close(new Error('Debug adapter closed unexpectedly.')))
    transport.onData((chunk) => this.#ingest(chunk))
  }

  get closed(): boolean {
    return this.#closed
  }

  /** The most recent `stopped` event, or null if the target has not stopped yet. */
  get lastStop(): DapStopEvent | null {
    return this.#lastStop
  }

  /**
   * Subscribe to adapter events (`stopped`, `output`, `terminated`, `closed`).
   * Returns an unsubscribe function.
   */
  onEvent(handler: (name: string, body: unknown) => void): () => void {
    this.#eventHandlers.push(handler)
    return () => {
      const index = this.#eventHandlers.indexOf(handler)
      if (index >= 0) this.#eventHandlers.splice(index, 1)
    }
  }

  #emitEvent(name: string, body: unknown): void {
    for (const handler of [...this.#eventHandlers]) {
      handler(name, body)
    }
  }

  #close(error: Error): void {
    if (this.#closed) return
    this.#closed = true
    this.#buffer = Buffer.alloc(0)
    this.#bodyLength = null
    this.#bodyBytes = 0
    this.#queuedChunks.length = 0
    this.#queuedBytes = 0
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.#pending.clear()
    for (const waiter of this.#initializedWaiters) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
    this.#initializedWaiters.clear()
    for (const waiter of this.#stopWaiters.splice(0)) {
      waiter({ reason: 'exited', threadId: null })
    }
    try {
      this.#emitEvent('closed', null)
    } finally {
      this.#eventHandlers.length = 0
    }
  }

  /** Wait for configuration readiness, including an initialized event received early. */
  waitForInitialized(timeoutMs = this.#requestTimeoutMs): Promise<void> {
    if (this.#closed) return Promise.reject(new Error('Debug adapter is not connected.'))
    if (this.#initialized) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const delay = checkedTimeout(timeoutMs, 'timeoutMs')
      const timer = setTimeout(() => {
        this.#initializedWaiters.delete(waiter)
        reject(new Error(`DAP initialized event timed out after ${delay} ms.`))
      }, delay)
      const waiter: PendingDapResult<void> = { resolve, reject, timer }
      this.#initializedWaiters.add(waiter)
    })
  }

  /** Connect to a debug adapter listening on a local TCP port (Node/DAP default). */
  static async connectTcp(port: number, host = '127.0.0.1', options: DapClientOptions = {}): Promise<DapClient> {
    const socket: Socket = await new Promise((resolve, reject) => {
      const connection = netConnect({ port, host })
      connection.once('connect', () => resolve(connection))
      connection.once('error', reject)
    })
    const transport: DapTransport = {
      send: (payload) => {
        if (socket.destroyed) throw new Error('Debug adapter is not connected.')
        if (socket.write(payload) === false) socket.once('drain', () => undefined)
      },
      onData: (handler) => socket.on('data', handler),
      onClose: (handler) => socket.on('close', handler),
      dispose: async () => {
        socket.destroy()
      }
    }
    return new DapClient(transport, options)
  }

  /**
   * Handshake with the adapter and report the capabilities the launch
   * sequence needs. Lines and columns are 1-based at the protocol boundary,
   * which is what editors and adapters assume by default.
   */
  async initialize(adapterId: string, options: { readonly sourceInitFile?: boolean } = {}): Promise<DapCapabilities> {
    const result = await this.#request('initialize', {
      adapterID: adapterId,
      // Nonstandard lldb-dap initialize extension: LLVM 18 uses the legacy key,
      // LLVM 23 the namespaced key (verified source contracts). Send both for
      // LLDB only. Unknown versions may ignore them; this is not a sandbox.
      ...(adapterId === 'lldb-dap' && typeof options.sourceInitFile === 'boolean'
        ? { sourceInitFile: options.sourceInitFile, $__lldb_sourceInitFile: options.sourceInitFile }
        : {}),
      pathFormat: 'path',
      linesStartAt1: true,
      columnsStartAt1: true,
      clientID: 'openassist',
      clientName: 'OpenAssist',
      // Reverse runInTerminal requests are not implemented by this client.
      // Conditional/logpoint/hover support belongs to the adapter's response,
      // not to this client's initialize capabilities.
      supportsRunInTerminalRequest: false
    }) as {
      readonly supportsConfigurationDoneRequest?: boolean
      readonly supportsConditionalBreakpoints?: boolean
      readonly supportsLogPoints?: boolean
      readonly supportsEvaluateForHovers?: boolean
      readonly supportsRestartRequest?: boolean
    } | null
    return {
      supportsConfigurationDoneRequest: result?.supportsConfigurationDoneRequest === true,
      supportsConditionalBreakpoints: result?.supportsConditionalBreakpoints === true,
      supportsLogPoints: result?.supportsLogPoints === true,
      supportsEvaluateForHovers: result?.supportsEvaluateForHovers === true,
      supportsRestartRequest: result?.supportsRestartRequest === true
    }
  }

  async launch(config: Record<string, unknown>): Promise<void> {
    await this.#request('launch', config)
  }

  async attach(config: Record<string, unknown>): Promise<void> {
    await this.#request('attach', config)
  }

  async setBreakpoints(sourcePath: string, breakpoints: readonly DapSourceBreakpoint[]): Promise<readonly DapBreakpoint[]> {
    const result = await this.#request('setBreakpoints', {
      source: { path: sourcePath },
      breakpoints: breakpoints.map((breakpoint) => ({
        line: breakpoint.line,
        ...(typeof breakpoint.condition === 'string' && breakpoint.condition.length > 0 ? { condition: breakpoint.condition } : {}),
        ...(typeof breakpoint.logMessage === 'string' && breakpoint.logMessage.length > 0 ? { logMessage: breakpoint.logMessage } : {})
      })),
      // Some adapters predate the `breakpoints` array and still read `lines`.
      lines: breakpoints.map((breakpoint) => breakpoint.line)
    }) as {
      readonly breakpoints?: readonly {
        readonly id?: number
        readonly verified?: boolean
        readonly line?: number
        readonly message?: string
      }[]
    } | null
    return (result?.breakpoints ?? []).map((breakpoint, index) => ({
      id: breakpoint.id ?? null,
      verified: breakpoint.verified === true,
      line: breakpoint.line ?? breakpoints[index]?.line ?? 0,
      message: typeof breakpoint.message === 'string' ? breakpoint.message : null
    }))
  }

  async threads(): Promise<readonly { readonly id: number; readonly name: string }[]> {
    const result = await this.#request('threads', null) as {
      readonly threads?: readonly { readonly id?: number; readonly name?: string }[]
    } | null
    return (result?.threads ?? []).flatMap((thread) => {
      if (typeof thread?.id !== 'number') return []
      return [{ id: thread.id, name: thread.name ?? `thread-${thread.id}` }]
    })
  }

  async stackTrace(threadId: number, levels = 20): Promise<readonly DapStackFrame[]> {
    const result = await this.#request('stackTrace', { threadId, startFrame: 0, levels }) as {
      readonly stackFrames?: readonly {
        readonly id?: number
        readonly name?: string
        readonly line?: number
        readonly column?: number
        readonly source?: { readonly path?: string } | null
      }[]
    } | null
    return (result?.stackFrames ?? []).flatMap((frame) => {
      if (typeof frame?.id !== 'number') return []
      return [{
        id: frame.id,
        name: frame.name ?? 'unknown',
        line: frame.line ?? 0,
        column: frame.column ?? 0,
        sourcePath: frame.source?.path ?? null
      }]
    })
  }

  async scopes(frameId: number): Promise<readonly { readonly name: string; readonly variablesReference: number }[]> {
    const result = await this.#request('scopes', { frameId }) as {
      readonly scopes?: readonly { readonly name?: string; readonly variablesReference?: number }[]
    } | null
    return (result?.scopes ?? []).flatMap((scope) => {
      if (typeof scope?.variablesReference !== 'number') return []
      return [{ name: scope.name ?? 'scope', variablesReference: scope.variablesReference }]
    })
  }

  async variables(variablesReference: number): Promise<readonly DapVariable[]> {
    const result = await this.#request('variables', { variablesReference }) as {
      readonly variables?: readonly { readonly name?: string; readonly value?: string; readonly variablesReference?: number }[]
    } | null
    return (result?.variables ?? []).flatMap((variable) => {
      if (typeof variable?.name !== 'string') return []
      return [{
        name: variable.name,
        value: variable.value ?? '',
        variablesReference: variable.variablesReference ?? 0
      }]
    })
  }

  async continue_(threadId: number): Promise<void> {
    await this.#request('continue', { threadId })
  }

  /**
   * Evaluate an expression in the debuggee. With a frame it runs in that
   * frame's scope; without one it runs in the global context (the Debug
   * Console while the program is running).
   */
  async evaluate(expression: string, frameId?: number | null): Promise<DapEvaluation> {
    const result = await this.#request('evaluate', {
      expression,
      context: 'repl',
      ...(typeof frameId === 'number' ? { frameId } : {})
    }) as {
      readonly result?: string
      readonly type?: string
      readonly variablesReference?: number
    } | null
    return {
      result: typeof result?.result === 'string' ? result.result : '',
      type: typeof result?.type === 'string' ? result.type : 'string',
      variablesReference: typeof result?.variablesReference === 'number' ? result.variablesReference : 0
    }
  }

  async pause(threadId: number): Promise<void> {
    await this.#request('pause', { threadId })
  }

  /** Step over the current line (DAP `next`). */
  async stepOver(threadId: number): Promise<void> {
    await this.#request('next', { threadId })
  }

  /** Step into the call on the current line (DAP `stepIn`). */
  async stepIn(threadId: number): Promise<void> {
    await this.#request('stepIn', { threadId })
  }

  /** Step out of the current function (DAP `stepOut`). */
  async stepOut(threadId: number): Promise<void> {
    await this.#request('stepOut', { threadId })
  }

  /**
   * Tell the adapter configuration is complete so a launched target may run.
   *
   * Some adapters answer this request only when it is sent after `launch`, and
   * a few reject it outright when they manage configuration themselves. The
   * caller treats a rejection as non-fatal, which is why this returns a
   * boolean rather than throwing.
   */
  async configurationDone(): Promise<boolean> {
    try {
      await this.configurationDoneOrThrow()
      return true
    } catch {
      return false
    }
  }

  /** Strict configuration completion for callers that must fail on adapter rejection. */
  async configurationDoneOrThrow(): Promise<void> {
    await this.#request('configurationDone', null)
  }

  /** Wait for the next stopped event (breakpoint hit, step, exception, pause). */
  waitForStop(signal?: AbortSignal): Promise<DapStopEvent> {
    if (this.#closed) return Promise.resolve({ reason: 'exited', threadId: null })
    return new Promise((resolve, reject) => {
      const complete = (event: DapStopEvent): void => {
        signal?.removeEventListener('abort', cancel)
        resolve(event)
      }
      const cancel = (): void => {
        const index = this.#stopWaiters.indexOf(complete)
        if (index >= 0) this.#stopWaiters.splice(index, 1)
        reject(new Error('Stopped waiting for a debugger event.'))
      }
      if (signal?.aborted) { cancel(); return }
      signal?.addEventListener('abort', cancel, { once: true })
      this.#stopWaiters.push(complete)
    })
  }

  /**
   * Close locally without a protocol request and dispose the transport once.
   * Pending work is settled before teardown. A stuck transport rejects after
   * disconnectTimeoutMs; its eventual rejection is still observed.
   */
  dispose(): Promise<void> {
    if (this.#disposePromise !== null) return this.#disposePromise
    let resolveDisposal!: () => void
    let rejectDisposal!: (error: unknown) => void
    this.#disposePromise = new Promise<void>((resolve, reject) => {
      resolveDisposal = resolve
      rejectDisposal = reject
    })
    const timer = setTimeout(() => {
      rejectDisposal(new Error(`DAP transport disposal timed out after ${this.#disconnectTimeoutMs} ms.`))
    }, this.#disconnectTimeoutMs)
    // Install the promise before close callbacks or dispose() can re-enter.
    // Schedule teardown even if a consumer's closed-event callback throws.
    void Promise.resolve().then(() => this.#transport.dispose()).then(
      () => { clearTimeout(timer); resolveDisposal() },
      (error: unknown) => { clearTimeout(timer); rejectDisposal(error) }
    )
    try {
      this.#close(new Error('Debug adapter closed.'))
    } catch (error) {
      clearTimeout(timer)
      rejectDisposal(error)
    }
    return this.#disposePromise
  }

  /**
   * Disconnect. `terminateDebuggee` must be FALSE for an attached process:
   * SXCLAW does not own it, and detaching must never kill the user's program.
   */
  async disconnect(options: { terminateDebuggee?: boolean } = {}): Promise<void> {
    try {
      if (!this.#closed) {
        await this.#request('disconnect', { terminateDebuggee: options.terminateDebuggee !== false }, this.#disconnectTimeoutMs)
      }
    } catch {
      // The adapter may already be gone, refuse, or never answer.
    } finally {
      await this.dispose()
    }
  }

  /**
   * A non-standard DAP request, for adapter-specific controls. The caller owns
   * the allowlist: this method performs no policy of its own.
   */
  async customRequest(command: string, args: unknown, timeoutMs = this.#requestTimeoutMs): Promise<unknown> {
    return await this.#request(command, args, checkedTimeout(timeoutMs, 'timeoutMs'))
  }

  async #request(command: string, args: unknown, timeoutMs = this.#requestTimeoutMs): Promise<unknown> {
    if (this.#closed) throw new Error('Debug adapter is not connected.')
    const seq = this.#nextSeq++
    const payload = JSON.stringify({
      seq,
      type: 'request',
      command,
      arguments: args
    })
    // DAP responses echo the request's "seq" back as "request_seq". Register
    // before send: an in-process transport can respond (or close) synchronously.
    return await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(seq)
        reject(new Error(`DAP request "${command}" timed out after ${timeoutMs} ms.`))
      }, timeoutMs)
      this.#pending.set(seq, { resolve, reject, timer })
      try {
        this.#transport.send(frameDap(payload))
      } catch (error) {
        this.#pending.delete(seq)
        clearTimeout(timer)
        reject(error)
      }
    })
  }

  #protocolError(message: string): void {
    try {
      this.#close(new Error(`Invalid DAP frame: ${message}`))
    } finally {
      // There is no trustworthy framing boundary at which to resynchronize.
      // The input callback cannot await disposal; observe any teardown failure.
      void this.dispose().catch(() => undefined)
    }
  }

  #ingest(chunk: string | Buffer): void {
    if (this.#closed) return
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    if (bytes.length === 0) return
    if (this.#ingesting) {
      // Event handlers may issue requests whose in-process responses arrive
      // reentrantly. Preserve wire order without an unbounded deferred queue.
      if (this.#queuedBytes + bytes.length > MAX_MESSAGE_BYTES + MAX_HEADER_BYTES) {
        this.#protocolError('buffer exceeds the maximum size.')
        return
      }
      this.#queuedChunks.push(Buffer.from(bytes))
      this.#queuedBytes += bytes.length
      return
    }
    this.#ingesting = true
    try {
      this.#consume(bytes)
      while (!this.#closed) {
        const next = this.#queuedChunks.shift()
        if (next === undefined) break
        this.#queuedBytes -= next.length
        this.#consume(next)
      }
    } finally {
      this.#ingesting = false
    }
  }

  #consume(bytes: Buffer): void {
    let offset = 0
    while (!this.#closed && offset < bytes.length) {
      if (this.#bodyLength === null) {
        // Copy at most one bounded header's worth, even for a huge input chunk.
        const previousLength = this.#buffer.length
        const take = Math.min(bytes.length - offset, MAX_HEADER_BYTES - previousLength)
        const headerBytes = Buffer.concat([this.#buffer, bytes.subarray(offset, offset + take)])
        const headerEnd = headerBytes.indexOf('\r\n\r\n')
        if (headerEnd === -1) {
          this.#buffer = headerBytes
          offset += take
          if (headerBytes.length >= MAX_HEADER_BYTES) this.#protocolError('header exceeds the maximum size.')
          return
        }
        // Bytes after the terminator still belong to the current input chunk.
        offset += headerEnd + 4 - previousLength
        const header = headerBytes.subarray(0, headerEnd)
        if (header.some((byte) => byte > 0x7e || (byte < 0x20 && ![9, 10, 13].includes(byte)))) {
          this.#protocolError('header must be ASCII.')
          return
        }
        let length: number | null = null
        for (const line of header.toString('ascii').split('\r\n')) {
          const match = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+):[\t ]*([^\r\n]*)$/u.exec(line)
          if (match === null) {
            this.#protocolError('malformed header.')
            return
          }
          if (match[1]?.toLowerCase() !== 'content-length') continue
          const value = (match[2] ?? '').trim()
          if (length !== null || !/^[0-9]+$/u.test(value)) {
            this.#protocolError('invalid or duplicate Content-Length.')
            return
          }
          length = Number(value)
          if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_MESSAGE_BYTES) {
            this.#protocolError('Content-Length is outside the supported range.')
            return
          }
        }
        if (length === null) {
          this.#protocolError('missing Content-Length.')
          return
        }
        this.#bodyLength = length
        this.#bodyBytes = 0
        this.#buffer = Buffer.allocUnsafe(length)
      }
      const take = Math.min(bytes.length - offset, this.#bodyLength - this.#bodyBytes)
      bytes.copy(this.#buffer, this.#bodyBytes, offset, offset + take)
      this.#bodyBytes += take
      offset += take
      if (this.#bodyBytes < this.#bodyLength) return
      const body = this.#buffer
      this.#buffer = Buffer.alloc(0)
      this.#bodyLength = null
      this.#bodyBytes = 0
      if (!isUtf8(body)) {
        this.#protocolError('body is not valid UTF-8.')
        return
      }
      this.#dispatch(body.toString('utf8'))
    }
  }

  #dispatch(body: string): void {
    let message: {
      readonly type?: unknown
      readonly request_seq?: unknown
      readonly seq?: unknown
      readonly event?: unknown
      readonly body?: unknown
      readonly success?: unknown
      readonly message?: unknown
    }
    try {
      const parsed: unknown = JSON.parse(body)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        this.#protocolError('message must be an object.')
        return
      }
      message = parsed
    } catch {
      this.#protocolError('body is not valid JSON.')
      return
    }
    if (typeof message.type !== 'string' || !['event', 'response', 'request'].includes(message.type)) {
      this.#protocolError('invalid message type.')
      return
    }
    if (message.type === 'event') {
      if (typeof message.event !== 'string' || message.event.length === 0) {
        this.#protocolError('event name is missing.')
        return
      }
      if (message.event === 'initialized') {
        this.#initialized = true
        for (const waiter of this.#initializedWaiters) {
          clearTimeout(waiter.timer)
          waiter.resolve()
        }
        this.#initializedWaiters.clear()
      }
      if (message.event === 'stopped') {
        const stopped = message.body as { readonly reason?: unknown; readonly threadId?: unknown } | undefined
        const event: DapStopEvent = {
          reason: typeof stopped?.reason === 'string' ? stopped.reason : 'unknown',
          threadId: typeof stopped?.threadId === 'number' ? stopped.threadId : null
        }
        this.#lastStop = event
        const waiter = this.#stopWaiters.shift()
        waiter?.(event)
      }
      this.#emitEvent(message.event, message.body)
      return
    }
    if (message.type === 'response') {
      if (typeof message.request_seq !== 'number' || !Number.isSafeInteger(message.request_seq)
        || message.request_seq <= 0 || typeof message.success !== 'boolean') {
        this.#protocolError('invalid response metadata.')
        return
      }
      const pending = this.#pending.get(message.request_seq)
      if (pending === undefined) return
      this.#pending.delete(message.request_seq)
      clearTimeout(pending.timer)
      if (message.success === false) {
        pending.reject(new Error(typeof message.message === 'string' ? message.message : 'DAP request failed.'))
      } else {
        // The response body carries threads, stack frames, scopes, variables
        // and breakpoints. Resolving `undefined` here would make every one of
        // those methods return an empty list while still reporting success —
        // a silent, confident lie about the debug state.
        pending.resolve(message.body)
      }
    }
  }
}

function checkedTimeout(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_TIMEOUT_MS) {
    throw new RangeError(`${name} must be an integer between 1 and ${MAX_TIMEOUT_MS} ms.`)
  }
  return value
}

function frameDap(payload: string): string {
  return `Content-Length: ${Buffer.byteLength(payload, 'utf8')}\r\n\r\n${payload}`
}
