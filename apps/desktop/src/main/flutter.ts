/**
 * Flutter/Dart device discovery and managed `flutter run --machine` session
 * (VAVD-007, M12 groundwork).
 *
 * The protocol implemented here is Flutter's documented daemon protocol: JSON
 * arrays on stdin/stdout, `app.restart` (hot reload; `fullRestart: true` for hot
 * restart), `app.stop`, and `app.start`/`app.started`/`app.debugPort` events.
 * The session is only "started" after Flutter emits `app.started`; hot reload is
 * only reported successful when Flutter answers with code 0.
 *
 * This module owns the plain run daemon, not the debugger. Flutter debugging
 * uses the official DAP adapter in IdeService; Windows desktop acceptance is
 * tracked separately from Android deployment. Parser/session fixtures alone
 * never establish a real-device result.
 */

import { spawn } from 'node:child_process'
import { commandSpec, AndroidToolError, type EnvToolRunner } from './android-process'
import { windowsTaskJobPath } from './windows-task-job'
import { flutterInvocation } from './flutter-launch'

export interface FlutterDevice {
  readonly id: string
  readonly name: string
  readonly targetPlatform: string | null
  readonly emulator: boolean
  readonly sdk: string | null
  readonly supported: boolean
  readonly hotReload: boolean
  readonly hotRestart: boolean
}

export interface FlutterStatus {
  readonly available: boolean
  readonly version: string | null
  readonly devices: readonly FlutterDevice[]
  readonly message: string | null
}

export interface FlutterSpawnHandle {
  readonly pid: number | undefined
  readonly onStdout: (listener: (chunk: string) => void) => void
  readonly onStderr: (listener: (chunk: string) => void) => void
  readonly onExit: (listener: (code: number | null) => void) => void
  readonly write: (line: string) => void
}

export type FlutterSpawner = (input: {
  readonly flutterPath: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly environment: NodeJS.ProcessEnv
}) => FlutterSpawnHandle

const asString = (value: unknown): string | null => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : null)
const asBool = (value: unknown): boolean => value === true

/** Parse `flutter devices --machine` (a JSON array, possibly after log lines). */
export function parseFlutterDevices(text: string): FlutterDevice[] {
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  let value: unknown
  try {
    value = JSON.parse(text.slice(start, end + 1))
  } catch {
    return []
  }
  if (!Array.isArray(value)) return []
  const rows: FlutterDevice[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue
    const row = entry as Record<string, unknown>
    const id = asString(row.id)
    if (id === null || id.length > 120) continue
    const capabilities = typeof row.capabilities === 'object' && row.capabilities !== null
      ? row.capabilities as Record<string, unknown>
      : {}
    rows.push({
      id,
      name: asString(row.name) ?? id,
      targetPlatform: asString(row.targetPlatform),
      emulator: row.emulator === true,
      sdk: asString(row.sdk),
      supported: row.isSupported !== false,
      hotReload: asBool(capabilities.hotReload),
      hotRestart: asBool(capabilities.hotRestart)
    })
    if (rows.length >= 50) break
  }
  return rows
}

/** `Flutter 3.24.3 • channel stable ...` → `3.24.3`. */
export function parseFlutterVersion(text: string): string | null {
  const match = /\bFlutter\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)/u.exec(text)
  return match?.[1] ?? null
}

export interface FlutterDiscoveryOptions {
  readonly flutterPath: string | null
  readonly run: EnvToolRunner
  readonly environment: NodeJS.ProcessEnv
  readonly now?: () => number
}

/** Read-only discovery; never installs Flutter or starts a build. */
export class FlutterDiscoveryService {
  readonly #options: FlutterDiscoveryOptions

  constructor(options: FlutterDiscoveryOptions) {
    this.#options = options
  }

  get available(): boolean {
    return this.#options.flutterPath !== null
  }

  async status(): Promise<FlutterStatus> {
    if (this.#options.flutterPath === null) {
      return {
        available: false,
        version: null,
        devices: [],
        message: 'Flutter is not installed or is missing from this project’s PATH. Open Project setup to check your SDK or review a supported download.'
      }
    }
    const flutter = this.#options.flutterPath
    const run = (args: string[]) => {
      const invocation = flutterInvocation(flutter, args, this.#options.environment)
      return this.#options.run(invocation.file, invocation.args, 120_000, this.#options.environment)
    }
    const version = await run(['--version'])
    if (version.exitCode !== 0) {
      return {
        available: false,
        version: null,
        devices: [],
        message: `flutter --version failed (${version.exitCode ?? 'no exit'}): ${(version.stderr || version.stdout).trim().slice(-1_200)}`
      }
    }
    const devices = await run(['devices', '--machine'])
    if (devices.exitCode !== 0) {
      return {
        available: true,
        version: parseFlutterVersion(`${version.stdout}\n${version.stderr}`),
        devices: [],
        message: `flutter devices --machine failed (${devices.exitCode ?? 'no exit'}): ${(devices.stderr || devices.stdout).trim().slice(-1_200)}`
      }
    }
    return {
      available: true,
      version: parseFlutterVersion(`${version.stdout}\n${version.stderr}`),
      devices: parseFlutterDevices(`${devices.stdout}\n${devices.stderr}`),
      message: null
    }
  }
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '0:0:0:0:0:0:0:1'])

/** Keep privileged VM-service data loopback-only and strip credentials. */
export function validateLoopbackVmServiceUri(value: string): string | null {
  if (value.length > 2_000 || !/^wss?:\/\//iu.test(value)) return null
  try {
    const url = new URL(value)
    if (url.username !== '' || url.password !== '') return null
    const host = url.hostname.toLowerCase()
    if (!LOOPBACK_HOSTS.has(host)) return null
    if (url.port !== '' && (!/^\d{1,5}$/u.test(url.port) || Number(url.port) < 1 || Number(url.port) > 65_535)) return null
    return url.toString()
  } catch { return null }
}

export type FlutterRunPhase = 'idle' | 'starting' | 'started' | 'stopping' | 'stopped' | 'failed'

export interface FlutterRunEvent {
  readonly at: number
  readonly kind: string
  readonly message: string
}

export interface FlutterRunState {
  readonly phase: FlutterRunPhase
  readonly project: string
  readonly target: string
  readonly deviceId: string
  readonly appId: string | null
  readonly pid: number | undefined
  readonly debugPort: number | null
  readonly wsUri: string | null
  readonly events: readonly FlutterRunEvent[]
  readonly error: string | null
}

interface PendingRequest {
  readonly resolve: (value: { code: number; message: string }) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export interface FlutterRunServiceOptions {
  readonly flutterPath: string | null
  readonly environment: NodeJS.ProcessEnv
  readonly spawn?: FlutterSpawner
  readonly killTree?: (pid: number) => Promise<void>
  readonly onEvent?: (state: FlutterRunState) => void
  readonly now?: () => number
  readonly commandTimeoutMs?: number
  readonly stopTimeoutMs?: number
}

const MAX_EVENTS = 120
const MAX_MESSAGE = 1_000

const defaultSpawner: FlutterSpawner = ({ flutterPath, args, cwd, environment }) => {
  const invocation = flutterInvocation(flutterPath, args, environment)
  const spec = commandSpec(invocation.file, invocation.args)
  const job = process.platform === 'win32' ? windowsTaskJobPath() : null
  if (process.platform === 'win32' && job === null) throw new AndroidToolError('E-FLUTTER-PROCESS-OWNER', 'The Windows process owner is missing. Repair SXCLAW before running Flutter.')
  const child = spawn(job ?? spec.command, job === null ? [...spec.args] : [spec.verbatim ? '--stdio-verbatim' : '--stdio-argv', spec.command, ...spec.args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    windowsVerbatimArguments: job === null && spec.verbatim,
    env: environment
  })
  return {
    pid: child.pid,
    onStdout: (listener) => { child.stdout?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))) },
    onStderr: (listener) => {
      child.stderr?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8')))
      child.once('error', error => listener(error.message))
    },
    onExit: (listener) => { child.once('close', (code) => listener(code)) },
    write: (line) => { try { child.stdin?.write(line) } catch { /* the process may have exited */ } }
  }
}

export class FlutterRunService {
  readonly #options: FlutterRunServiceOptions
  readonly #now: () => number
  #state: FlutterRunState | null = null
  #handle: FlutterSpawnHandle | null = null
  #stdout = ''
  #stderr = ''
  #appId: string | null = null
  #debugPort: number | null = null
  #wsUri: string | null = null
  #requestId = 0
  readonly #pending = new Map<number, PendingRequest>()
  #stopRequested = false
  #exitSeen = false

  constructor(options: FlutterRunServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
  }

  state(): FlutterRunState | null {
    return this.#snapshot()
  }

  #snapshot(): FlutterRunState | null {
    if (this.#state === null) return null
    return {
      ...this.#state,
      appId: this.#appId,
      debugPort: this.#debugPort,
      wsUri: this.#wsUri
    }
  }

  #emit(): void {
    const snapshot = this.#snapshot()
    if (snapshot !== null) this.#options.onEvent?.(snapshot)
  }

  #push(kind: string, message: string): void {
    if (this.#state === null) return
    const events = [...this.#state.events, { at: this.#now(), kind, message: message.slice(0, MAX_MESSAGE) }]
    this.#state = { ...this.#state, events: events.slice(-MAX_EVENTS) }
  }

  /** Start one Flutter run on ONE validated device; refuses a second session. */
  async start(input: { readonly project: string; readonly target: string; readonly deviceId: string }): Promise<FlutterRunState> {
    if (this.#options.flutterPath === null) {
      throw new AndroidToolError('E-FLUTTER-MISSING', 'Flutter is not installed or is not on the composed PATH. Hot reload/debug cannot run without it.')
    }
    if (this.#state !== null && (this.#state.phase === 'starting' || this.#state.phase === 'started' || this.#state.phase === 'stopping')) {
      throw new AndroidToolError('E-FLUTTER-BUSY', 'A Flutter run is already active. Stop it before starting another.')
    }
    const args = ['run', '--machine', '-d', input.deviceId, '--target', input.target]
    this.#appId = null
    this.#debugPort = null
    this.#wsUri = null
    this.#stdout = ''
    this.#stderr = ''
    this.#stopRequested = false
    this.#exitSeen = false
    this.#state = {
      phase: 'starting',
      project: input.project,
      target: input.target,
      deviceId: input.deviceId,
      appId: null,
      pid: undefined,
      debugPort: null,
      wsUri: null,
      events: [],
      error: null
    }
    try {
      const handle = (this.#options.spawn ?? defaultSpawner)({
        flutterPath: this.#options.flutterPath,
        args,
        cwd: input.project,
        environment: this.#options.environment
      })
      this.#handle = handle
      this.#state = { ...this.#state, pid: handle.pid }
      handle.onStdout((chunk) => { if (this.#handle === handle) this.#onStdout(chunk) })
      handle.onStderr((chunk) => {
        if (this.#handle !== handle) return
        this.#stderr = `${this.#stderr}${chunk}`.slice(-16_000)
        for (const line of chunk.split(/\r?\n/u)) {
          if (line.trim().length > 0) this.#push('stderr', line)
        }
      })
      handle.onExit((code) => { if (this.#handle === handle) this.#onExit(code) })
    } catch (error) {
      this.#state = {
        ...this.#state,
        phase: 'failed',
        error: `flutter run could not start: ${error instanceof Error ? error.message : String(error)}`
      }
      this.#emit()
      throw new AndroidToolError('E-FLUTTER-SPAWN', this.#state.error as string)
    }
    this.#push('command', args.join(' '))
    this.#emit()
    return this.#snapshot() as FlutterRunState
  }

  #onStdout(chunk: string): void {
    this.#stdout += chunk
    let newline = this.#stdout.indexOf('\n')
    while (newline >= 0) {
      const line = this.#stdout.slice(0, newline)
      this.#stdout = this.#stdout.slice(newline + 1)
      this.#onLine(line.trim())
      newline = this.#stdout.indexOf('\n')
    }
    if (this.#stdout.length > 1_000_000) this.#stdout = this.#stdout.slice(-100_000)
  }

  #onLine(line: string): void {
    if (line.length === 0 || this.#state === null) return
    const start = line.indexOf('[')
    const end = line.lastIndexOf(']')
    if (start < 0 || end <= start) {
      this.#push('output', line)
      this.#emit()
      return
    }
    let message: unknown
    try {
      message = JSON.parse(line.slice(start, end + 1))
    } catch {
      this.#push('output', line)
      this.#emit()
      return
    }
    if (!Array.isArray(message)) return
    for (const raw of message) {
      if (typeof raw !== 'object' || raw === null) continue
      const row = raw as Record<string, unknown>
      const id = typeof row.id === 'number' ? row.id : null
      if (id !== null) {
        const pending = this.#pending.get(id)
        if (pending !== undefined) {
          this.#pending.delete(id)
          clearTimeout(pending.timer)
          const error = row.error
          if (typeof error === 'object' && error !== null) {
            pending.reject(new Error(typeof (error as { message?: unknown }).message === 'string' ? (error as { message: string }).message : 'Flutter rejected the request.'))
          } else {
            const result = row.result
            if (typeof result === 'object' && result !== null) {
              const record = result as Record<string, unknown>
              pending.resolve({
                code: typeof record.code === 'number' ? record.code : 0,
                message: typeof record.message === 'string' ? record.message : ''
              })
            } else {
              // `app.stop` answers a plain bool.
              pending.resolve({ code: result === false ? 1 : 0, message: typeof result === 'boolean' ? String(result) : '' })
            }
          }
        }
        continue
      }
      const event = asString(row.event)
      if (event === null) continue
      const params = typeof row.params === 'object' && row.params !== null ? row.params as Record<string, unknown> : {}
      if (event === 'app.start') {
        this.#appId = asString(params.appId)
        this.#push(event, `app ${this.#appId ?? '?'} on ${asString(params.deviceId) ?? this.#state.deviceId}`)
      } else if (event === 'app.debugPort') {
        this.#debugPort = typeof params.port === 'number' && Number.isInteger(params.port) && params.port >= 1 && params.port <= 65_535 ? params.port : null
        const rawUri = asString(params.wsUri) ?? asString(params.baseUri)
        const safeUri = rawUri === null ? null : validateLoopbackVmServiceUri(rawUri)
        this.#wsUri = safeUri
        this.#push(event, safeUri === null
          ? `VM service endpoint withheld${rawUri === null ? ': no wsUri was reported' : ': non-loopback or unsafe URI'}`
          : `VM service ${safeUri}`)
      } else if (event === 'app.started') {
        this.#appId = asString(params.appId) ?? this.#appId
        this.#state = { ...this.#state, phase: this.#stopRequested ? 'stopping' : 'started', appId: this.#appId }
        this.#push(event, 'app started')
      } else if (event === 'app.stop') {
        this.#push(event, 'app stopped')
      } else if (event === 'app.progress') {
        const text = asString(params.message)
        if (text !== null) this.#push(event, text)
      } else if (event === 'app.log') {
        this.#push(event, asString(params.log) ?? '')
      } else if (event === 'daemon.logMessage' || event === 'daemon.log') {
        this.#push(event, asString(params.message) ?? asString(params.log) ?? '')
      }
    }
    this.#emit()
  }

  #onExit(code: number | null): void {
    if (this.#exitSeen || this.#state === null) return
    this.#exitSeen = true
    this.#handle = null
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('The Flutter process exited before answering.'))
    }
    this.#pending.clear()
    if (this.#stopRequested || this.#state.phase === 'stopped' || this.#state.phase === 'stopping') {
      this.#state = { ...this.#state, phase: 'stopped', pid: undefined }
    } else {
      this.#state = {
        ...this.#state,
        phase: 'failed',
        pid: undefined,
        error: `flutter run exited (${code === null ? 'no exit code' : `exit ${code}`}) before the session stopped.${this.#stderr.trim().length > 0 ? `\n${this.#stderr.trim().slice(-1_500)}` : ''}`
      }
    }
    this.#push('exit', `flutter exited (${code ?? 'no code'})`)
    this.#emit()
  }

  #write(method: string, params: Record<string, unknown>, timeoutMs = this.#options.commandTimeoutMs ?? 120_000): Promise<{ code: number; message: string }> {
    if (this.#handle === null) return Promise.reject(new AndroidToolError('E-FLUTTER-NOT-RUNNING', 'No Flutter run is active.'))
    const id = ++this.#requestId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new AndroidToolError('E-FLUTTER-TIMEOUT', `${method} did not answer within ${Math.round(timeoutMs / 1000)} s.`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      this.#handle?.write(`${JSON.stringify([{ method, id, params }])}\n`)
    })
  }

  /** Hot reload maps to app.restart with fullRestart=false (documented protocol). */
  async hotReload(): Promise<{ code: number; message: string }> {
    if (this.#appId === null) throw new AndroidToolError('E-FLUTTER-NOT-STARTED', 'Flutter has not reported an appId yet; wait for the app to start.')
    const result = await this.#write('app.restart', { appId: this.#appId, fullRestart: false, reason: 'manual hot reload' })
    this.#push('hot-reload', result.code === 0 ? 'hot reload complete' : `hot reload failed: ${result.message}`)
    this.#emit()
    return result
  }

  /** Hot restart maps to app.restart with fullRestart=true. */
  async hotRestart(): Promise<{ code: number; message: string }> {
    if (this.#appId === null) throw new AndroidToolError('E-FLUTTER-NOT-STARTED', 'Flutter has not reported an appId yet; wait for the app to start.')
    const result = await this.#write('app.restart', { appId: this.#appId, fullRestart: true, reason: 'manual hot restart' })
    this.#push('hot-restart', result.code === 0 ? 'hot restart complete' : `hot restart failed: ${result.message}`)
    this.#emit()
    return result
  }

  async stop(): Promise<void> {
    if (this.#state === null) return
    this.#stopRequested = true
    this.#state = { ...this.#state, phase: 'stopping' }
    this.#emit()
    if (this.#handle !== null && this.#appId !== null) {
      try {
        await this.#write('app.stop', { appId: this.#appId }, Math.min(5_000, this.#options.commandTimeoutMs ?? 5_000))
      } catch {
        // The process may already be gone; the tree kill below is the guarantee.
      }
    }
    const handle = this.#handle
    const pid = this.#state.pid
    if (pid !== undefined) {
      try {
        if (this.#options.killTree !== undefined) await this.#options.killTree(pid)
        else {
          const { terminateProcessTree } = await import('./process-utils')
          await terminateProcessTree(pid)
        }
      } catch {
        // Already exited.
      }
    }
    const deadline = Date.now() + (this.#options.stopTimeoutMs ?? 5_000)
    while (handle !== null && this.#handle === handle && !this.#exitSeen && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    if (handle !== null && this.#handle === handle && !this.#exitSeen) {
      this.#state = { ...this.#state, phase: 'stopping', error: 'Flutter process exit was not observed. Retry Stop before starting another run.' }
      this.#emit()
      throw new AndroidToolError('E-FLUTTER-STOP-UNCONFIRMED', this.#state.error!)
    }
    if (this.#state !== null) {
      this.#state = { ...this.#state, phase: 'stopped', pid: undefined }
      this.#emit()
    }
  }

  async shutdown(): Promise<void> {
    await this.stop()
  }
}
