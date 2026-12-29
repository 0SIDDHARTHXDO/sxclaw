/**
 * Node.js debug adapter (Milestone 28) — a first-party CDP→DAP bridge.
 *
 * WHY THIS EXISTS
 * The maintained third-party Node adapter (`js-debug`, MIT, published by Microsoft)
 * is **not distributable as a standalone adapter here**: it has no npm package
 * (`@vscode/js-debug` 404s) and the VS Code Marketplace VSIX is an extension-host
 * plugin that `require('vscode')` at load — running it outside VS Code would mean
 * faking the extension API, which is a mock, not a real integration. Node ships its
 * inspector protocol, so this module implements the DAP half in-process and speaks
 * CDP to the real debuggee. Nothing is invented: every event this reports comes
 * from `Debugger.paused` / `Runtime.getProperties` on a real Node process.
 *
 * WHAT IT DOES
 * - Launch (`--inspect-brk`) and attach to an existing local `--inspect` endpoint.
 * - Line, conditional and logpoint breakpoints. Conditions are passed to V8 as
 *   breakpoint conditions; logpoints are side-effecting conditions that print via
 *   `console.log` and return false, so V8 never pauses for them (measured on Node
 *   24: no `Debugger.paused` event at all).
 * - Stack, scopes, variables, evaluate (frame or global), stepping, pause and
 *   continue. Source maps are NOT applied; a transpiled file without maps reports
 *   the generated location, and the UI/Matrix say so.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'

/** The DAP-shaped surface IdeService wires into its existing DapClient. */
export interface InProcessAdapter {
  /** Deliver one framed DAP payload from the client. */
  readonly receive: (payload: string) => void
  /** Register the sink for framed DAP payloads sent to the client. */
  readonly onMessage: (handler: (chunk: string) => void) => void
  readonly onClose: (handler: () => void) => void
  /** Tear the debuggee (and the socket) down. */
  readonly dispose: () => Promise<void>
}

export interface NodeInspectorAdapterOptions {
  /**
   * Where the debuggee's stdout/stderr goes. The debuggee runs unmanaged by the
   * task runner, so its output is surfaced through DAP `output` events instead of
   * being written into the app's own console.
   */
  readonly onOutput: (text: string, category: 'stdout' | 'stderr') => void
  /** Absolute Node executable; defaults to the running runtime. */
  readonly nodeExecutable?: string
  /**
   * The environment the debuggee runs with. IdeService passes the same composed
   * environment every other child gets (provider credentials scrubbed).
   */
  readonly env?: Readonly<Record<string, string>>
}

type CdpMessage = { readonly id?: number; readonly method?: string; readonly params?: unknown; readonly result?: unknown; readonly error?: { readonly message?: string } }

interface RequestedBreakpoint {
  readonly line: number
  readonly condition: string | null
  readonly logMessage: string | null
}

interface BoundBreakpoint {
  readonly path: string
  readonly line: number
  readonly cdpId: string
  readonly condition: string | null
  readonly logMessage: string | null
  /** The expression actually handed to V8 (generated for logpoints). */
  readonly cdpCondition: string | null
  /** `scriptId:line` as V8 reports it, for attributing a throwing condition. */
  readonly locationKey: string
}

interface Frame {
  readonly id: number
  readonly callFrameId: string
  readonly name: string
  readonly line: number
  readonly column: number
  readonly sourcePath: string | null
  readonly scopeChain: readonly {
    readonly type?: string
    readonly object?: { readonly objectId?: string }
  }[]
}

const DAP_FRAME_HEADER = 'Content-Length: '
/**
 * Prefix for a logpoint's console call. Node reports `Runtime.consoleAPICalled`
 * with the raw string, so the adapter can tell its own logpoint output from the
 * debuggee's `console.log` and strip the marker before showing it.
 */
const LOG_MARKER = '\u0000sxclaw-logpoint\u0000'
const MAX_BREAKPOINT_CONDITION = 2_000

/**
 * Compare a script's `file://` URL with a filesystem path.
 *
 * Windows paths are case-insensitive and Node may report a different drive-letter
 * case than the caller used, so the comparison is case-folded there.
 */
const samePath = (url: string, path: string): boolean => {
  if (!url.startsWith('file://')) return false
  let asPath: string
  try {
    asPath = fileURLToPath(url)
  } catch {
    return false
  }
  const left = asPath.replace(/\\/gu, '/')
  const right = path.replace(/\\/gu, '/')
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

/** Only a loopback inspector may be attached; remote debugging is out of scope. */
const isLoopbackHost = (host: string): boolean => {
  const normalized = host.toLowerCase().replace(/^\[|\]$/gu, '')
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1' || normalized === '0:0:0:0:0:0:0:1'
}

/** Bracket an IPv6 literal for use in a URL. */
const formatHost = (host: string): string => (host.includes(':') ? `[${host}]` : host)

/** Ask the OS for an unused loopback port. */
const findFreePort = async (): Promise<number> =>
  await new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => {
        if (port === 0) reject(new Error('Could not allocate a loopback port for the Node inspector.'))
        else resolve(port)
      })
    })
  })

const delay = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Split a DAP logpoint message into literal text and `{expression}` segments.
 *
 * The documented subset is `{expr}` with balanced braces and `\{` for a literal
 * brace. Braces inside a quoted string in the expression do not end it. An
 * unmatched `{` is literal text rather than a silent truncation.
 */
export function parseLogMessage(message: string): { readonly text: string; readonly expression: string | null }[] {
  const parts: { text: string; expression: string | null }[] = []
  let buffer = ''
  let index = 0
  while (index < message.length) {
    const char = message[index]
    if (char === '\\' && message[index + 1] === '{') {
      buffer += '{'
      index += 2
      continue
    }
    if (char === '{') {
      let depth = 1
      let cursor = index + 1
      let quote: string | null = null
      let escaped = false
      while (cursor < message.length && depth > 0) {
        const current = message[cursor]
        if (escaped) escaped = false
        else if (current === '\\') escaped = true
        else if (quote !== null) { if (current === quote) quote = null }
        else if (current === "'" || current === '"' || current === '`') quote = current
        else if (current === '{') depth += 1
        else if (current === '}') depth -= 1
        cursor += 1
      }
      if (depth !== 0) {
        buffer += message.slice(index)
        break
      }
      const expression = message.slice(index + 1, cursor - 1).trim()
      if (expression.length === 0) {
        buffer += '{}'
      } else {
        if (buffer.length > 0) {
          parts.push({ text: buffer, expression: null })
          buffer = ''
        }
        parts.push({ text: '', expression })
      }
      index = cursor
      continue
    }
    buffer += char
    index += 1
  }
  if (buffer.length > 0) parts.push({ text: buffer, expression: null })
  return parts
}

/**
 * The expression V8 evaluates for a logpoint.
 *
 * Measured on Node 24: a breakpoint condition that logs and returns false emits
 * `Runtime.consoleAPICalled` and NO `Debugger.paused` event at all, so execution
 * genuinely never pauses. The marker lets the adapter recognise its own output.
 */
export function logpointCondition(message: string, condition: string | null): string {
  const pieces = parseLogMessage(message).map((part) => part.expression === null
    ? JSON.stringify(part.text)
    : `String((${part.expression}))`)
  const value = pieces.length === 0 ? '""' : pieces.join(' + ')
  const log = `console.log(${JSON.stringify(LOG_MARKER)} + ${value})`
  return condition === null
    ? `(() => { ${log}; return false; })()`
    : `(() => { if (${condition}) { ${log}; } return false; })()`
}

const conditionExpression = (item: RequestedBreakpoint): string | null =>
  item.logMessage === null ? item.condition : logpointCondition(item.logMessage, item.condition)

/**
 * Read the inspector's WebSocket target without depending on a library.
 *
 * `--inspect-brk` prints the URL on stderr, but parsing another process's log text
 * is brittle; `/json/list` is the documented endpoint and returns JSON.
 */
const waitForInspectorTarget = async (port: number, timeoutMs: number): Promise<string | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) {
        const targets = await response.json() as readonly { readonly webSocketDebuggerUrl?: string }[]
        const url = targets.find((target) => typeof target.webSocketDebuggerUrl === 'string')?.webSocketDebuggerUrl
        if (typeof url === 'string' && url.length > 0) return url
      }
    } catch {
      // Not listening yet.
    }
    await delay(100)
  }
  return null
}

export class NodeInspectorAdapter implements InProcessAdapter {
  readonly #options: NodeInspectorAdapterOptions
  readonly #handlers: ((chunk: string) => void)[] = []
  readonly #closeHandlers: (() => void)[] = []
  #socket: WebSocket | null = null
  #child: ChildProcess | null = null
  #nextCdpId = 1
  readonly #pendingCdp = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  readonly #scriptUrls = new Map<string, string>()
  /** The breakpoints the CLIENT wants, per path; rebound when a script parses. */
  readonly #requested = new Map<string, RequestedBreakpoint[]>()
  /** Breakpoints V8 actually accepted, per path. */
  readonly #boundByPath = new Map<string, BoundBreakpoint[]>()
  /** cdp breakpointId → its binding, for pause hit-testing and removal. */
  readonly #boundById = new Map<string, BoundBreakpoint>()
  /** `scriptId:line` → the binding, for identifying a throwing condition. */
  readonly #byLocation = new Map<string, BoundBreakpoint>()
  /** Breakpoints whose expression did not compile, with the honest reason. */
  readonly #invalid = new Map<string, string>()
  /** Last lines of the debuggee's own stderr, for an honest launch failure. */
  readonly #stderrTail: string[] = []
  #frames: Frame[] = []
  #variables = new Map<number, string>()
  #nextVariablesReference = 1
  #threadId = 1
  #launched = false
  #attached = false
  #configurationDone = false
  #releasedInitialBreak = false
  #stoppedOnce = false
  #sawStartupPause = false
  #terminated = false
  #disposed = false
  #endpoint: string | null = null

  constructor(options: NodeInspectorAdapterOptions) {
    this.#options = options
  }

  // --- DAP transport -------------------------------------------------------

  receive(payload: string): void {
    // The client frames exactly like it would for a socket adapter; strip the
    // header here so this adapter's surface matches a DAP transport.
    const headerEnd = payload.indexOf('\r\n\r\n')
    const body = headerEnd === -1 ? payload : payload.slice(headerEnd + 4)
    // DAP field names, not JSON-RPC: a request carries `command` + `arguments` and
    // is correlated by `seq`. Reading `method`/`params` here silently dropped every
    // request, which looked like a hung adapter.
    let message: { readonly type?: string; readonly seq?: number; readonly command?: string; readonly arguments?: unknown }
    try {
      message = JSON.parse(body)
    } catch {
      return
    }
    if (message.type !== 'request' || message.command === undefined) return
    void this.#handleRequest(
      message.command,
      (message.arguments ?? {}) as Record<string, unknown>,
      message.seq
    )
  }

  onMessage(handler: (chunk: string) => void): void {
    this.#handlers.push(handler)
  }

  onClose(handler: () => void): void {
    this.#closeHandlers.push(handler)
  }

  async dispose(): Promise<void> {
    this.#disposed = true
    this.#socket?.close()
    this.#socket = null
    if (this.#child !== null && this.#child.exitCode === null) this.#child.kill()
    this.#child = null
    for (const pending of this.#pendingCdp.values()) pending.reject(new Error('Adapter disposed.'))
    this.#pendingCdp.clear()
  }

  // --- DAP requests --------------------------------------------------------

  async #handleRequest(method: string, params: Record<string, unknown>, id: number | undefined): Promise<void> {
    const reply = (body: unknown = null): void => {
      if (id === undefined) return // a notification: no response
      this.#emit({ type: 'response', request_seq: id, success: true, command: method, body })
    }
    const fail = (message: string): void => {
      if (id === undefined) return
      this.#emit({ type: 'response', request_seq: id, success: false, command: method, message })
    }

    try {
      switch (method) {
        case 'initialize':
          reply({
            supportsConfigurationDoneRequest: true,
            supportsSetVariable: false,
            supportsConditionalBreakpoints: true,
            supportsLogPoints: true,
            supportsEvaluateForHovers: true,
            supportsRestartRequest: false
          })
          return
        case 'launch':
          await this.#launch(params)
          reply()
          return
        case 'attach':
          await this.#attach(params)
          reply()
          return
        case 'setBreakpoints': {
          const source = params.source as { readonly path?: string } | undefined
          const path = source?.path
          if (typeof path !== 'string' || path.length === 0) {
            fail('A breakpoint request needs a source path.')
            return
          }
          const raw = params.breakpoints as readonly {
            readonly line?: number
            readonly condition?: string
            readonly logMessage?: string
          }[] | undefined ?? []
          const items: RequestedBreakpoint[] = raw.flatMap((breakpoint) => typeof breakpoint.line === 'number'
            ? [{
                line: breakpoint.line,
                condition: typeof breakpoint.condition === 'string' && breakpoint.condition.length > 0 ? breakpoint.condition : null,
                logMessage: typeof breakpoint.logMessage === 'string' && breakpoint.logMessage.length > 0 ? breakpoint.logMessage : null
              }]
            : [])
          const results = await this.#applyBreakpoints(path, items)
          reply({
            breakpoints: results.map((entry) => ({
              verified: entry.verified,
              line: entry.line,
              ...(entry.message === null ? {} : { message: entry.message })
            }))
          })
          return
        }
        case 'configurationDone':
          this.#configurationDone = true
          await this.#releaseInitialBreak()
          reply()
          return
        case 'threads':
          reply({ threads: this.#threadId === 0 ? [] : [{ id: this.#threadId, name: 'main' }] })
          return
        case 'stackTrace': {
          reply({
            stackFrames: this.#frames.map((frame) => ({
              id: frame.id,
              name: frame.name,
              line: frame.line,
              column: frame.column,
              source: frame.sourcePath === null ? undefined : { name: frame.sourcePath.split(/[\\/]/u).pop(), path: frame.sourcePath }
            }))
          })
          return
        }
        case 'scopes': {
          const frameId = typeof params.frameId === 'number' ? params.frameId : 0
          const frame = this.#frames.find((candidate) => candidate.id === frameId)
          if (frame === undefined) {
            reply({ scopes: [] })
            return
          }
          const scopes = frame.scopeChain.flatMap((scope) => {
            const objectId = scope.object?.objectId
            if (typeof objectId !== 'string') return []
            const reference = this.#nextVariablesReference++
            this.#variables.set(reference, objectId)
            return [{ name: scope.type ?? 'scope', variablesReference: reference, expensive: false }]
          })
          reply({ scopes })
          return
        }
        case 'variables': {
          const reference = typeof params.variablesReference === 'number' ? params.variablesReference : 0
          const objectId = this.#variables.get(reference)
          if (objectId === undefined) {
            reply({ variables: [] })
            return
          }
          const properties = await this.#cdp('Runtime.getProperties', { objectId, ownProperties: true, generatePreview: false }) as {
            readonly result?: readonly {
              readonly name?: string
              readonly value?: { readonly description?: string; readonly value?: unknown; readonly type?: string }
            }[]
          }
          const variables = (properties.result ?? []).flatMap((property) => {
            const name = property.name
            if (typeof name !== 'string') return []
            const value = property.value
            const text = typeof value?.description === 'string'
              ? value.description
              : value?.value !== undefined
                ? String(value.value)
                : (value?.type ?? 'undefined')
            return [{ name, value: text, variablesReference: 0 }]
          })
          reply({ variables })
          return
        }
        case 'evaluate': {
          const expression = params.expression
          if (typeof expression !== 'string' || expression.trim().length === 0) {
            fail('An evaluate request needs an expression.')
            return
          }
          const frameId = typeof params.frameId === 'number' ? params.frameId : null
          const evaluated = await this.#evaluate(expression, frameId)
          reply(evaluated)
          return
        }
        case 'continue':
          this.#frames = []
          this.#variables.clear()
          await this.#cdp('Debugger.resume', {})
          reply({ allThreadsContinued: true })
          return
        case 'pause':
          await this.#cdp('Debugger.pause', {})
          reply()
          return
        case 'next':
        case 'stepIn':
        case 'stepOut': {
          this.#frames = []
          this.#variables.clear()
          const cdpMethod = method === 'next' ? 'Debugger.stepOver' : method === 'stepIn' ? 'Debugger.stepInto' : 'Debugger.stepOut'
          await this.#cdp(cdpMethod, {})
          reply()
          return
        }
        case 'disconnect':
          reply()
          await this.dispose()
          return
        default:
          // Honest refusal rather than a silent success for something unimplemented.
          fail(`The built-in Node adapter does not implement "${method}".`)
      }
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }

  // --- Launch and CDP ------------------------------------------------------

  async #launch(params: Record<string, unknown>): Promise<void> {
    const program = params.program
    if (typeof program !== 'string' || program.length === 0) throw new Error('The launch request needs a program path.')
    // Node's inspector starts BEFORE the entry module is resolved, so a missing
    // program would otherwise look like a successful launch that immediately
    // exits. Checking the path here produces the actionable failure instead.
    if (!existsSync(program)) throw new Error(`The program to debug does not exist: ${program}`)
    const args = Array.isArray(params.args) ? params.args.filter((value): value is string => typeof value === 'string') : []
    const cwd = typeof params.cwd === 'string' ? params.cwd : undefined
    const port = await findFreePort()
    const executable = this.#options.nodeExecutable ?? process.execPath
    const child = spawn(executable, [`--inspect-brk=127.0.0.1:${port}`, program, ...args], {
      cwd,
      // ELECTRON_RUN_AS_NODE makes `process.execPath` (Electron itself) behave as
      // Node, the same mechanism the linter/formatter shim launch uses. The rest of
      // the environment is whatever the caller composed.
      env: { ...(this.#options.env ?? process.env), ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.#child = child
    this.#launched = true
    child.stdout?.on('data', (chunk: Buffer) => this.#options.onOutput(chunk.toString('utf8'), 'stdout'))
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/u)) {
        if (line.trim().length === 0) continue
        this.#stderrTail.push(line)
        while (this.#stderrTail.length > 12) this.#stderrTail.shift()
      }
      this.#options.onOutput(chunk.toString('utf8'), 'stderr')
    })
    // `exit` can precede the final stdout/stderr data. A launched session is
    // complete only after `close`, when both pipes have drained.
    child.once('close', (code) => {
      if (this.#disposed || this.#terminated) return
      this.#socket?.close()
      if (code !== null) this.#emit({ type: 'event', event: 'exited', body: { exitCode: code } })
      this.#terminate()
    })

    // A program that cannot be started (missing file, syntax error) exits without
    // ever serving the inspector. Racing the child's exit turns that into a real
    // launch failure carrying the runtime's own message instead of a timeout.
    let exited = false
    const exitWatcher = new Promise<null>((resolve) => {
      child.once('exit', () => { exited = true; resolve(null) })
    })
    const target = await Promise.race([waitForInspectorTarget(port, 15_000), exitWatcher])
    if (target === null) {
      const detail = this.#stderrTail.join('\n').trim()
      throw new Error(
        exited
          ? `The program exited before the debugger attached.${detail.length > 0 ? `\n${detail}` : ''}`
          : 'The Node inspector did not start listening within 15s.'
      )
    }
    await this.#connect(target)
  }

  /**
   * Attach to an inspector SXCLAW does NOT own.
   *
   * Only loopback targets are accepted, and the target must identify itself as a
   * Node inspector (`/json/version` reports `node.js/<version>`). The debuggee is
   * never spawned, never killed and never claimed as ours.
   */
  async #attach(params: Record<string, unknown>): Promise<void> {
    const port = typeof params.port === 'number' && Number.isInteger(params.port) ? params.port : null
    const rawUrl = typeof params.url === 'string' && params.url.length > 0 ? params.url : null
    if ((port === null) === (rawUrl === null)) throw new Error('An attach request needs exactly one of port or url.')
    let host = '127.0.0.1'
    let probePort = port
    if (rawUrl !== null) {
      let parsed: URL
      try {
        parsed = new URL(rawUrl)
      } catch {
        throw new Error('The inspector URL is not valid.')
      }
      if (parsed.protocol !== 'ws:') throw new Error('Only a ws:// inspector endpoint can be attached.')
      host = parsed.hostname.replace(/^\[|\]$/gu, '')
      if (!isLoopbackHost(host)) throw new Error('Only a loopback inspector endpoint (127.0.0.1, localhost or ::1) can be attached.')
      const parsedPort = Number(parsed.port)
      if (!Number.isInteger(parsedPort) || parsedPort <= 0) throw new Error('The inspector URL needs an explicit port.')
      probePort = parsedPort
    }
    const endpointPort = probePort as number
    // Identity check BEFORE connecting: a random local HTTP/WebSocket service must
    // not be reported as a Node process.
    let browser = ''
    try {
      const response = await fetch(`http://${formatHost(host)}:${endpointPort}/json/version`, {
        signal: AbortSignal.timeout(5_000)
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const version = await response.json() as { readonly Browser?: unknown }
      browser = typeof version.Browser === 'string' ? version.Browser : ''
    } catch (error) {
      throw new Error(`No Node inspector answered on ${formatHost(host)}:${endpointPort} (${error instanceof Error ? error.message : 'no response'}). Start the process with node --inspect=127.0.0.1:${endpointPort}.`)
    }
    if (!browser.startsWith('node.js/')) {
      throw new Error(`The service on ${formatHost(host)}:${endpointPort} is not a Node inspector (it reported "${browser.length === 0 ? 'no identity' : browser}").`)
    }
    const target = rawUrl ?? await waitForInspectorTarget(endpointPort, 5_000)
    if (target === null) throw new Error(`The Node inspector on port ${endpointPort} has no debuggable target.`)
    await this.#connect(target)
    this.#attached = true
    this.#endpoint = target
    // Do NOT release a --inspect-brk target here: configurationDone does that after
    // the client has applied its breakpoints (otherwise the first lines are missed).
  }

  async #connect(url: string): Promise<void> {
    const socket = new WebSocket(url)
    this.#socket = socket
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The Node inspector WebSocket did not open within 10s.')), 10_000)
      socket.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('The Node inspector WebSocket failed.')) }, { once: true })
    })
    socket.addEventListener('message', (event) => this.#onCdpMessage(String(event.data)))
    const lost = (): void => {
      if (this.#disposed) return
      // The inspector socket is independent of a launched child's pipes. Let
      // child `close` report completion after their last output has arrived.
      // An attached process may still be running, so do not claim it exited.
      if (this.#launched) return
      this.#closeOnly()
    }
    socket.addEventListener('close', lost)
    socket.addEventListener('error', lost)

    await this.#cdp('Runtime.enable', {})
    await this.#cdp('Debugger.enable', {})
    // Node keeps the process alive after the program finishes while a debugger is
    // attached ("Waiting for the debugger to disconnect..."). Without this the
    // session would sit in `running` forever after Continue. The domain is opt-in
    // and absent on very old runtimes, so a failure here is not fatal.
    try {
      await this.#cdp('NodeRuntime.notifyWhenWaitingForDisconnect', { enabled: true })
    } catch {
      // Older runtime: the child-exit path still reports completion.
    }
  }

  #onCdpMessage(text: string): void {
    let message: CdpMessage
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    if (message.id !== undefined) {
      const pending = this.#pendingCdp.get(message.id)
      if (pending === undefined) return
      this.#pendingCdp.delete(message.id)
      if (message.error !== undefined) pending.reject(new Error(message.error.message ?? 'CDP request failed.'))
      else pending.resolve(message.result)
      return
    }
    if (message.method === 'Debugger.scriptParsed') {
      const params = message.params as { readonly scriptId?: string; readonly url?: string } | undefined
      if (typeof params?.scriptId === 'string' && typeof params.url === 'string') {
        this.#scriptUrls.set(params.scriptId, params.url)
        void this.#bindForScript(params.scriptId, params.url)
      }
      return
    }
    if (message.method === 'NodeRuntime.waitingForDisconnect') {
      // Release Node's debugger-exit gate without disposing/killing the child.
      // CDP can arrive before its pipe data: launched completion (and the real
      // exit code) must come from child `close`, not this notification.
      if (this.#launched) {
        this.#socket?.close()
      } else {
        // An external process has no child handle to report its exit status.
        this.#terminate()
      }
      return
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      this.#onConsole(message.params as {
        readonly type?: string
        readonly args?: readonly { readonly value?: unknown; readonly description?: string; readonly type?: string }[]
      } | undefined)
      return
    }
    if (message.method === 'Runtime.exceptionThrown') {
      this.#onException(message.params as {
        readonly exceptionDetails?: {
          readonly text?: string
          readonly exception?: { readonly description?: string }
          readonly stackTrace?: { readonly callFrames?: readonly { readonly functionName?: string; readonly scriptId?: string; readonly url?: string; readonly lineNumber?: number }[] }
        }
      } | undefined)
      return
    }
    if (message.method === 'Debugger.paused') {
      this.#onPaused(message.params as {
        readonly reason?: string
        readonly hitBreakpoints?: readonly string[]
        readonly callFrames?: readonly {
          readonly callFrameId?: string
          readonly functionName?: string
          readonly location?: { readonly scriptId?: string; readonly lineNumber?: number; readonly columnNumber?: number }
          readonly scopeChain?: readonly unknown[]
        }[]
      } | undefined)
    }
  }

  /**
   * Debuggee console output. For a launched process the child's own pipes already
   * carry stdout/stderr, so ordinary console events are only forwarded while
   * ATTACHED (where no pipe exists). Logpoint messages are always forwarded: they
   * are generated by the adapter and never appear on a pipe.
   */
  #onConsole(params: {
    readonly type?: string
    readonly args?: readonly { readonly value?: unknown; readonly description?: string; readonly type?: string }[]
  } | undefined): void {
    const args = params?.args ?? []
    const text = args.map((arg) => typeof arg.value === 'string'
      ? arg.value
      : arg.value !== undefined
        ? String(arg.value)
        : typeof arg.description === 'string'
          ? arg.description
          : (arg.type ?? 'undefined')).join(' ')
    if (text.startsWith(LOG_MARKER)) {
      this.#emitOutput('console', `${text.slice(LOG_MARKER.length)}\n`)
      return
    }
    if (!this.#attached) return
    this.#emitOutput(params?.type === 'error' || params?.type === 'assert' ? 'stderr' : 'stdout', `${text}\n`)
  }

  /**
   * A throwing breakpoint condition (or logpoint interpolation) is reported by V8
   * as an `eval` exception whose parent frame is the breakpoint location. Only that
   * shape is attributed to a breakpoint; unrelated program exceptions are left to
   * the program's own stderr.
   */
  #onException(params: {
    readonly exceptionDetails?: {
      readonly text?: string
      readonly exception?: { readonly description?: string }
      readonly stackTrace?: { readonly callFrames?: readonly { readonly functionName?: string; readonly scriptId?: string; readonly url?: string; readonly lineNumber?: number }[] }
    }
  } | undefined): void {
    const details = params?.exceptionDetails
    const frames = details?.stackTrace?.callFrames ?? []
    const top = frames[0]
    const parent = frames[1]
    if (top?.functionName !== 'eval' || (top.url !== undefined && top.url !== '')) return
    if (parent?.scriptId === undefined || parent.lineNumber === undefined) return
    const bound = this.#byLocation.get(`${parent.scriptId}:${parent.lineNumber}`)
    if (bound === undefined || (bound.condition === null && bound.logMessage === null)) return
    const raw = details?.exception?.description ?? details?.text ?? 'Unknown error'
    const firstLine = raw.split('\n')[0] ?? raw
    const kind = bound.logMessage === null ? 'Breakpoint condition' : 'Logpoint'
    this.#emitOutput('stderr', `${kind} at ${bound.path}:${bound.line} threw: ${firstLine}\n`)
  }

  #onPaused(params: {
    readonly reason?: string
    readonly hitBreakpoints?: readonly string[]
    readonly callFrames?: readonly {
      readonly callFrameId?: string
      readonly functionName?: string
      readonly location?: { readonly scriptId?: string; readonly lineNumber?: number; readonly columnNumber?: number }
      readonly scopeChain?: readonly unknown[]
    }[]
  } | undefined): void {
    const callFrames = params?.callFrames ?? []
    this.#frames = callFrames.map((frame, index) => {
      const scriptId = frame.location?.scriptId ?? ''
      const url = this.#scriptUrls.get(scriptId) ?? ''
      let sourcePath: string | null = null
      if (url.startsWith('file://')) {
        try {
          sourcePath = fileURLToPath(url)
        } catch {
          sourcePath = null
        }
      }
      return {
        id: index + 1,
        callFrameId: typeof frame.callFrameId === 'string' ? frame.callFrameId : '',
        name: typeof frame.functionName === 'string' && frame.functionName.length > 0 ? frame.functionName : '(anonymous)',
        line: (frame.location?.lineNumber ?? 0) + 1,
        column: (frame.location?.columnNumber ?? 0) + 1,
        sourcePath,
        scopeChain: (frame.scopeChain ?? []) as Frame['scopeChain']
      }
    })
    this.#variables.clear()

    const reason = params?.reason ?? 'other'
    const hit = params?.hitBreakpoints ?? []
    // A logpoint is a side-effecting condition that always returns false, so V8
    // should never pause for one. If a future runtime does pause, resume without
    // reporting a stop the user did not ask for.
    if (hit.length > 0 && hit.every((id) => this.#boundById.get(id)?.logMessage != null)) {
      void this.#resumePastStartup()
      return
    }
    // `--inspect-brk` pauses at the first statement before any user work. Which
    // reason Node reports for it varies ('Break on start', 'other', 'breakpoint'),
    // so the FIRST pause of a LAUNCH is treated as the entry gate unconditionally:
    // it is never a stop the user asked for, and reporting it made the session look
    // paused at the top-level statement. The breakpoints requested for this launch
    // are bound before this pause is resumed.
    if (this.#launched && !this.#sawStartupPause) {
      this.#sawStartupPause = true
      if (this.#releasedInitialBreak) {
        // Already released (configurationDone ran first): continue past the entry.
        void this.#resumePastStartup()
      }
      return
    }
    // Attaching to a process started with --inspect-brk reports its own explicit
    // startup pause; suppress only that shape, never a real breakpoint hit.
    if (this.#attached && !this.#sawStartupPause && hit.length === 0 && reason === 'Break on start') {
      this.#sawStartupPause = true
      return
    }
    this.#stoppedOnce = true
    this.#emit({
      type: 'event',
      event: 'stopped',
      body: {
        reason: reason === 'other' || reason === 'Break on start' ? 'breakpoint' : reason,
        threadId: this.#threadId,
        allThreadsStopped: true
      }
    })
  }

  async #releaseInitialBreak(): Promise<void> {
    if (this.#releasedInitialBreak) return
    if (!this.#configurationDone) return
    this.#releasedInitialBreak = true
    try {
      await this.#cdp('Runtime.runIfWaitingForDebugger', {})
    } catch {
      // The target may already be running (no --inspect-brk) — nothing to release.
    }
  }

  /**
   * Apply the full breakpoint set for one source file.
   *
   * Binding is done by `scriptId` from `Debugger.scriptParsed`, NOT by URL:
   * `setBreakpointByUrl` matches the URL text exactly, and Node's spelling of a
   * Windows file URL does not reliably match the one we build (measured: the
   * request answered `verified:false` and the breakpoint never bound, so the run
   * sailed past it). Waiting for the script to parse and binding against its own
   * id removes that whole class of mismatch.
   *
   * Conditions and logpoint expressions are compiled by V8 itself
   * (`Runtime.compileScript`) before anything is set, so a syntax error is
   * reported at request time instead of silently never firing. Binding happens
   * when the script is known; a late binding emits the DAP `breakpoint` event.
   */
  async #applyBreakpoints(path: string, items: readonly RequestedBreakpoint[]): Promise<{ line: number; verified: boolean; message: string | null }[]> {
    // Replace semantics: a line that is no longer requested, or whose condition /
    // logpoint changed, must be removed before the new expression is bound
    // (CDP refuses two breakpoints at the same location).
    for (const bound of [...(this.#boundByPath.get(path) ?? [])]) {
      const next = items.find((item) => item.line === bound.line)
      const changed = next === undefined || next.condition !== bound.condition || next.logMessage !== bound.logMessage
      if (changed) await this.#removeBinding(bound)
    }
    this.#requested.set(path, items.map((item) => ({ ...item })))

    // Compile-check every expression with the debuggee's own parser. This catches a
    // malformed condition/logpoint BEFORE it becomes a breakpoint that never fires.
    const invalid = new Map<number, string>()
    for (const item of items) {
      this.#invalid.delete(`${path}:${item.line}`)
      if (item.condition !== null && item.condition.length > MAX_BREAKPOINT_CONDITION) {
        invalid.set(item.line, 'The condition is longer than 2000 characters.')
        continue
      }
      const expression = conditionExpression(item)
      if (expression === null) continue
      const error = await this.#validateExpression(expression)
      if (error !== null) invalid.set(item.line, error)
    }
    for (const [line, message] of invalid) this.#invalid.set(`${path}:${line}`, message)

    // A script that already parsed is bound right now.
    if (this.#socket !== null) {
      for (const [scriptId, url] of this.#scriptUrls) {
        if (samePath(url, path)) await this.#bindScript(scriptId, path)
      }
    }
    return items.map((item) => {
      const bound = (this.#boundByPath.get(path) ?? []).find((candidate) => candidate.line === item.line)
      const message = invalid.get(item.line) ?? null
      if (message !== null) {
        // Report the refusal immediately; nothing was bound for this line.
        this.#emit({
          type: 'event',
          event: 'breakpoint',
          body: {
            reason: 'changed',
            breakpoint: { verified: false, line: item.line, message, condition: item.condition, logMessage: item.logMessage, source: { path } }
          }
        })
      }
      return { line: item.line, verified: bound !== undefined && message === null, message }
    })
  }

  async #bindForScript(scriptId: string, url: string): Promise<void> {
    for (const path of this.#requested.keys()) {
      if (samePath(url, path)) await this.#bindScript(scriptId, path)
    }
  }

  async #bindScript(scriptId: string, path: string): Promise<void> {
    for (const item of this.#requested.get(path) ?? []) {
      if ((this.#boundByPath.get(path) ?? []).some((bound) => bound.line === item.line)) continue
      if (this.#invalid.has(`${path}:${item.line}`)) continue
      const cdpCondition = conditionExpression(item)
      const location = { scriptId, lineNumber: Math.max(0, item.line - 1) }
      try {
        const result = await this.#cdp('Debugger.setBreakpoint', {
          location,
          ...(cdpCondition === null ? {} : { condition: cdpCondition })
        }) as { readonly breakpointId?: string }
        if (typeof result.breakpointId !== 'string') throw new Error('The debugger did not return a breakpoint id.')
        const bound: BoundBreakpoint = {
          path,
          line: item.line,
          cdpId: result.breakpointId,
          condition: item.condition,
          logMessage: item.logMessage,
          cdpCondition,
          locationKey: `${scriptId}:${location.lineNumber}`
        }
        this.#boundByPath.set(path, [...(this.#boundByPath.get(path) ?? []), bound])
        this.#boundById.set(bound.cdpId, bound)
        this.#byLocation.set(`${scriptId}:${location.lineNumber}`, bound)
        this.#emit({
          type: 'event',
          event: 'breakpoint',
          body: { reason: 'changed', breakpoint: { verified: true, line: item.line, condition: item.condition, logMessage: item.logMessage, message: null, source: { path } } }
        })
      } catch (error) {
        // A duplicate at this location means an earlier binding we lost track of;
        // remove the reported id (if the runtime named one) and retry once.
        const message = error instanceof Error ? error.message : 'The debugger refused the breakpoint.'
        const duplicate = /already exists/iu.test(message)
        if (duplicate) {
          try {
            await this.#cdp('Debugger.removeBreakpoint', { breakpointId: `${scriptId}:${location.lineNumber}:0:${scriptId}` })
          } catch {
            // Different id spelling; fall through to the honest failure below.
          }
        }
        this.#emit({
          type: 'event',
          event: 'breakpoint',
          body: { reason: 'changed', breakpoint: { verified: false, line: item.line, condition: item.condition, logMessage: item.logMessage, message, source: { path } } }
        })
      }
    }
  }

  async #removeBinding(bound: BoundBreakpoint): Promise<void> {
    this.#boundByPath.set(bound.path, (this.#boundByPath.get(bound.path) ?? []).filter((candidate) => candidate !== bound))
    this.#boundById.delete(bound.cdpId)
    this.#byLocation.delete(bound.locationKey)
    try {
      await this.#cdp('Debugger.removeBreakpoint', { breakpointId: bound.cdpId })
    } catch {
      // Already gone; the maps are the source of truth for what we own.
    }
  }

  /** Compile an expression with V8's parser; returns a reason or null. */
  async #validateExpression(expression: string): Promise<string | null> {
    try {
      const result = await this.#cdp('Runtime.compileScript', {
        expression,
        sourceURL: 'sxclaw-breakpoint-expression',
        persistScript: false
      }) as {
        readonly exceptionDetails?: {
          readonly text?: string
          readonly exception?: { readonly description?: string }
        }
      }
      if (result.exceptionDetails === undefined) return null
      const raw = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Syntax error'
      return `Invalid expression: ${raw.split('\n')[0] ?? raw}`
    } catch (error) {
      return `The expression could not be compiled: ${error instanceof Error ? error.message : 'unknown error'}`
    }
  }

  async #evaluate(expression: string, frameId: number | null): Promise<{ result: string; type: string; variablesReference: number }> {
    const frame = frameId === null
      ? this.#frames[0]
      : this.#frames.find((candidate) => candidate.id === frameId)
    type Evaluated = {
      readonly result?: { readonly value?: unknown; readonly description?: string; readonly type?: string }
      readonly exceptionDetails?: { readonly text?: string; readonly exception?: { readonly description?: string } }
    }
    let evaluated: Evaluated
    if (frame !== undefined && frame.callFrameId.length > 0) {
      evaluated = await this.#cdp('Debugger.evaluateOnCallFrame', {
        callFrameId: frame.callFrameId,
        expression,
        returnByValue: false,
        generatePreview: true,
        silent: false
      }) as Evaluated
    } else {
      evaluated = await this.#cdp('Runtime.evaluate', {
        expression,
        returnByValue: false,
        generatePreview: true,
        includeCommandLineAPI: true,
        silent: false
      }) as Evaluated
    }
    if (evaluated.exceptionDetails !== undefined) {
      const raw = evaluated.exceptionDetails.exception?.description ?? evaluated.exceptionDetails.text ?? 'Evaluation failed.'
      throw new Error(raw.split('\n')[0] ?? raw)
    }
    const remote = evaluated.result
    const text = typeof remote?.value === 'string'
      ? remote.value
      : remote?.value !== undefined
        ? String(remote.value)
        : typeof remote?.description === 'string'
          ? remote.description
          : (remote?.type ?? 'undefined')
    return { result: text, type: remote?.type ?? 'undefined', variablesReference: 0 }
  }

  #emitOutput(category: 'stdout' | 'stderr' | 'console', output: string): void {
    this.#emit({ type: 'event', event: 'output', body: { category, output } })
  }

  /** Continue out of the entry pause once the launch gate has been released. */
  async #resumePastStartup(): Promise<void> {
    try {
      await this.#cdp('Debugger.resume', {})
    } catch {
      // Already running.
    }
  }

  async #cdp(method: string, params: Record<string, unknown>): Promise<unknown> {
    const socket = this.#socket
    if (socket === null || socket.readyState !== 1) throw new Error('The Node inspector is not connected.')
    const id = this.#nextCdpId++
    const result = await new Promise<unknown>((resolve, reject) => {
      this.#pendingCdp.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (!this.#pendingCdp.has(id)) return
        this.#pendingCdp.delete(id)
        reject(new Error(`The Node inspector did not answer ${method} within 10s.`))
      }, 10_000).unref?.()
    })
    return result
  }

  #terminate(): void {
    if (this.#terminated) return
    this.#terminated = true
    this.#emit({ type: 'event', event: 'terminated', body: {} })
    for (const handler of [...this.#closeHandlers]) handler()
  }

  /**
   * A lost attached connection. The debuggee may still be running (detached,
   * displaced, or exited — Node gives no reliable signal without an event), so
   * this reports a closed debug channel and never claims the process ended.
   */
  #closeOnly(): void {
    if (this.#terminated) return
    this.#terminated = true
    for (const handler of [...this.#closeHandlers]) handler()
  }

  #emit(message: Record<string, unknown>): void {
    const body = JSON.stringify(message)
    const frame = `${DAP_FRAME_HEADER}${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`
    for (const handler of [...this.#handlers]) handler(frame)
  }

  /** Exposed for tests: whether a breakpoint was applied for a path/line. */
  get appliedBreakpoints(): readonly { path: string; line: number; verified: boolean }[] {
    return [...this.#boundByPath.values()].flat().map((bound) => ({ path: bound.path, line: bound.line, verified: true }))
  }

  get stoppedOnce(): boolean {
    return this.#stoppedOnce
  }

  get launched(): boolean {
    return this.#launched
  }

  get attached(): boolean {
    return this.#attached
  }

  get endpoint(): string | null {
    return this.#endpoint
  }
}
