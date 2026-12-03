/**
 * Managed Android Emulator lifecycle (VAVD-005/006/008, A3/A4/A7).
 *
 * GENUINE emulator only: this service spawns the official `emulator` binary that
 * belongs to the installed SDK, owns the child process, detects boot through the
 * real ADB serial (`sys.boot_completed`), and kills its own process tree. It
 * never creates a window of its own and never reports a device because a row or
 * a timer exists. A "running" record requires a live owned process AND an
 * ADB-visible serial whose boot property is 1.
 *
 * The service is main-process only; the renderer receives snapshots. Per-AVD
 * operations are serialised, a second start/stop/delete is refused, and app quit
 * kills only processes this service started.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { isValidSerial } from './android-device'
import {
  AndroidToolError,
  commandSpec,
  spawnToolBinary,
  type EnvToolRunner,
  type ToolRunResult
} from './android-process'

export type ManagedEmulatorPhase = 'starting' | 'booting' | 'running' | 'stopping' | 'stopped' | 'crashed' | 'failed'

export interface ManagedEmulator {
  readonly avd: string
  readonly serial: string
  readonly port: number
  readonly phase: ManagedEmulatorPhase
  readonly pid: number | undefined
  readonly startedAt: number
  readonly bootedAt: number | null
  readonly stoppedAt: number | null
  readonly exitCode: number | null
  readonly error: string | null
  readonly outputTail: string
}

export interface EmulatorChildHandle {
  readonly pid: number | undefined
  readonly onExit: (listener: (code: number | null) => void) => void
  readonly onOutput: (listener: (chunk: string) => void) => void
}

export type EmulatorSpawner = (input: {
  readonly emulatorPath: string
  readonly avd: string
  readonly port: number
  readonly environment: NodeJS.ProcessEnv
}) => EmulatorChildHandle

export interface AndroidEmulatorServiceOptions {
  readonly emulatorPath: string | null
  readonly adbPath: string | null
  readonly environment: NodeJS.ProcessEnv
  readonly isAvdRegistered: (name: string) => Promise<boolean>
  readonly run: EnvToolRunner
  readonly spawn?: EmulatorSpawner
  readonly killTree?: (pid: number) => Promise<void>
  readonly screenshot?: (serial: string) => Promise<Buffer>
  readonly now?: () => number
  readonly pollIntervalMs?: number
  readonly bootTimeoutMs?: number
  readonly stopTimeoutMs?: number
  readonly adbTimeoutMs?: number
  readonly onEvent?: (record: ManagedEmulator) => void
}

interface RuntimeRecord {
  avd: string
  serial: string
  port: number
  phase: ManagedEmulatorPhase
  pid: number | undefined
  startedAt: number
  bootedAt: number | null
  stoppedAt: number | null
  exitCode: number | null
  error: string | null
  output: string
  child: EmulatorChildHandle | null
  exited: Promise<number | null>
  resolveExit: (code: number | null) => void
  exitSeen: boolean
  stopRequested: boolean
}

const OUTPUT_CAP = 8_000
const MIN_PORT = 5554
const MAX_PORT = 5682
const DEFAULT_POLL = 1_500
// A FRESH AVD's first boot initializes userdata and can take minutes on a busy
// machine; 420 s gives that real path room without hanging forever.
const DEFAULT_BOOT_TIMEOUT = 420_000
const DEFAULT_STOP_TIMEOUT = 20_000
const DEFAULT_ADB_TIMEOUT = 15_000
const SCREENSHOT_MAX = 12 * 1024 * 1024
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const sleep = async (ms: number): Promise<void> => await new Promise((resolve) => setTimeout(resolve, ms))

/** `emulator-5554` → 5554 (null for physical serials). */
export function parseEmulatorSerial(serial: string): number | null {
  const match = /^emulator-(\d{4,5})$/u.exec(serial)
  if (match?.[1] === undefined) return null
  const port = Number.parseInt(match[1], 10)
  return Number.isFinite(port) ? port : null
}

export const isEmulatorSerial = (serial: string): boolean => parseEmulatorSerial(serial) !== null

/** The official emulator is started with exactly these argv tokens. */
export function emulatorArgs(avd: string, port: number): string[] {
  // -no-boot-anim skips rendering the boot animation (a standard CI speed-up):
  // boot completes sooner and the window shows the real home screen directly.
  return ['-avd', avd, '-port', String(port), '-no-snapshot-save', '-no-boot-anim']
}

const defaultSpawner: EmulatorSpawner = ({ emulatorPath, avd, port, environment }) => {
  const spec = commandSpec(emulatorPath, emulatorArgs(avd, port))
  const child: ChildProcess = spawn(spec.command, [...spec.args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    // The emulator opens its OWN window; hiding it would hide the Virtual Android Phone.
    windowsHide: false,
    windowsVerbatimArguments: spec.verbatim,
    env: environment
  })
  return {
    pid: child.pid,
    onExit: (listener) => { child.once('close', (code) => listener(code)) },
    onOutput: (listener) => {
      child.stdout?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8')))
      child.stderr?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8')))
    }
  }
}

export class AndroidEmulatorService {
  readonly #options: AndroidEmulatorServiceOptions
  readonly #now: () => number
  readonly #records = new Map<string, RuntimeRecord>()
  // Reserve before the first await: registration/ADB discovery must not leave an
  // ownership gap for another start, delete, or SDK-context replacement.
  readonly #starting = new Set<string>()
  readonly #reservedPorts = new Set<number>()
  readonly #stopping = new Map<RuntimeRecord, Promise<boolean>>()
  #shuttingDown = false

  constructor(options: AndroidEmulatorServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
  }

  #emit(record: RuntimeRecord): void {
    this.#options.onEvent?.(this.#snapshot(record))
  }

  get #adbTimeout(): number {
    return this.#options.adbTimeoutMs ?? DEFAULT_ADB_TIMEOUT
  }

  #snapshot(record: RuntimeRecord): ManagedEmulator {
    return {
      avd: record.avd,
      serial: record.serial,
      port: record.port,
      phase: record.phase,
      pid: record.pid,
      startedAt: record.startedAt,
      bootedAt: record.bootedAt,
      stoppedAt: record.stoppedAt,
      exitCode: record.exitCode,
      error: record.error,
      outputTail: record.output
    }
  }

  #requireTools(): { emulator: string; adb: string } {
    if (this.#options.emulatorPath === null) {
      throw new AndroidToolError(
        'E-EMULATOR-MISSING',
        'The Android Emulator package is not installed. Install the official "emulator" SDK package (for example emulator) and its system image; SXCLAW never downloads them.'
      )
    }
    if (this.#options.adbPath === null) {
      throw new AndroidToolError(
        'E-EMULATOR-ADB-MISSING',
        'adb (platform-tools) is not installed, so boot state and the device serial cannot be observed. Install platform-tools first.'
      )
    }
    return { emulator: this.#options.emulatorPath, adb: this.#options.adbPath }
  }

  list(): ManagedEmulator[] {
    return [...this.#records.values()]
      .filter((record) => record.phase !== 'stopped')
      .map((record) => this.#snapshot(record))
      .sort((left, right) => left.avd.localeCompare(right.avd))
  }

  isActive(avd: string): boolean {
    if (this.#starting.has(avd)) return true
    const record = this.#records.get(avd)
    if (record === undefined) return false
    if (record.child !== null || record.pid !== undefined) return true
    return record.phase === 'starting' || record.phase === 'booting' || record.phase === 'running' || record.phase === 'stopping'
  }

  /** True while an emulator is reserved or owned (used before rebuilding paths). */
  hasActive(): boolean {
    if (this.#starting.size > 0) return true
    for (const record of this.#records.values()) {
      if (record.child !== null || record.pid !== undefined) return true
      if (record.phase === 'starting' || record.phase === 'booting' || record.phase === 'running' || record.phase === 'stopping') return true
    }
    return false
  }

  /** Is this AVD running under this service right now? Used by delete. */
  isRunning(avd: string): boolean {
    return this.isActive(avd)
  }

  async #freePort(adb: string): Promise<number> {
    const devices = await this.#adb(adb, ['devices'], this.#adbTimeout)
    // Read owned/reserved ports AFTER discovery and reserve synchronously before
    // returning. Concurrent starts of different AVDs must not select one port.
    const used = new Set(this.#reservedPorts)
    for (const record of this.#records.values()) {
      if (record.child !== null || record.pid !== undefined || record.phase === 'starting' || record.phase === 'booting' || record.phase === 'running' || record.phase === 'stopping') used.add(record.port)
    }
    if (devices !== null) {
      for (const line of devices.stdout.split(/\r?\n/u)) {
        const port = parseEmulatorSerial(line.trim().split(/\s+/u)[0] ?? '')
        if (port !== null) used.add(port)
      }
    }
    for (let port = MIN_PORT; port <= MAX_PORT; port += 2) {
      if (!used.has(port)) {
        this.#reservedPorts.add(port)
        return port
      }
    }
    throw new AndroidToolError('E-EMULATOR-NO-PORT', 'No free emulator port (5554–5682) is available. Stop another emulator and retry.')
  }

  async #adb(adb: string, args: readonly string[], timeoutMs: number): Promise<ToolRunResult | null> {
    try {
      return await this.#options.run(adb, args, timeoutMs, this.#options.environment)
    } catch {
      return null
    }
  }

  #append(record: RuntimeRecord, chunk: string): void {
    const next = record.output + chunk
    // The ellipsis prefix counts toward the wire contract's 8_000 limit, so the
    // kept tail leaves room for it — otherwise a chatty emulator boot log makes
    // every status snapshot fail schema validation.
    record.output = next.length > OUTPUT_CAP ? `…${next.slice(-(OUTPUT_CAP - 1))}` : next
  }

  #requireOpen(): void {
    if (this.#shuttingDown) {
      throw new AndroidToolError('E-EMULATOR-SHUTDOWN', 'The emulator service is shutting down; no new process can be started.')
    }
  }

  /**
   * Start a genuine emulator. Resolves once the process is owned and the record
   * is `starting`; boot completion arrives as an event (`running`) after the
   * real `sys.boot_completed` property becomes 1.
   */
  async start(avd: string): Promise<ManagedEmulator> {
    this.#requireOpen()
    const tools = this.#requireTools()
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(avd)) {
      throw new AndroidToolError('E-EMULATOR-AVD-NAME', 'The AVD name is invalid.')
    }
    if (this.isActive(avd)) {
      throw new AndroidToolError('E-EMULATOR-BUSY', `The AVD "${avd}" is already active or starting. Stop it before starting again.`)
    }
    this.#starting.add(avd)
    let port: number | undefined
    try {
      if (!(await this.#options.isAvdRegistered(avd))) {
        throw new AndroidToolError('E-EMULATOR-AVD-UNKNOWN', `No registered AVD named "${avd}" exists. Create it first; a row is never invented.`)
      }
      this.#requireOpen()
      port = await this.#freePort(tools.adb)
      this.#requireOpen()
      let resolveExit: (code: number | null) => void = () => undefined
      const exited = new Promise<number | null>((resolve) => { resolveExit = resolve })
      const record: RuntimeRecord = {
        avd,
        serial: `emulator-${port}`,
        port,
        phase: 'starting',
        pid: undefined,
        startedAt: this.#now(),
        bootedAt: null,
        stoppedAt: null,
        exitCode: null,
        error: null,
        output: '',
        child: null,
        exited,
        resolveExit,
        exitSeen: false,
        stopRequested: false
      }
      this.#records.set(avd, record)
      try {
        const child = (this.#options.spawn ?? defaultSpawner)({
          emulatorPath: tools.emulator,
          avd,
          port,
          environment: this.#options.environment
        })
        record.child = child
        record.pid = child.pid
        child.onOutput((chunk) => this.#append(record, chunk))
        child.onExit((code) => this.#onExit(record, code))
      } catch (error) {
        record.phase = 'failed'
        record.error = error instanceof Error ? error.message : String(error)
        this.#emit(record)
        throw new AndroidToolError('E-EMULATOR-SPAWN', `The emulator could not be started: ${record.error}`)
      }
      this.#emit(record)
      void this.#watchBoot(record, tools.adb)
      return this.#snapshot(record)
    } finally {
      // Validation/port/spawn failures release reservations only. Never kill a
      // PID from a previous record as compensation for a failed new attempt.
      this.#starting.delete(avd)
      if (port !== undefined) this.#reservedPorts.delete(port)
    }
  }

  #onExit(record: RuntimeRecord, code: number | null): void {
    if (record.exitSeen) return
    record.exitSeen = true
    record.exitCode = code
    record.pid = undefined
    record.child = null
    record.resolveExit(code)
    this.#append(record, `\n[emulator exited with ${code === null ? 'no exit code' : `code ${code}`}]`)
    if (record.stopRequested) {
      record.phase = 'stopped'
      record.stoppedAt = this.#now()
      record.error = null
    } else if (record.phase === 'starting' || record.phase === 'booting') {
      record.phase = 'failed'
      record.error = `The emulator exited before Android finished booting (${code === null ? 'no exit code' : `exit ${code}`}).${record.output.trim().length > 0 ? `\n${record.output.slice(-1_200)}` : ''}`
    } else if (record.phase === 'running') {
      record.phase = 'crashed'
      record.error = `The emulator process exited unexpectedly (${code === null ? 'no exit code' : `exit ${code}`}).${record.output.trim().length > 0 ? `\n${record.output.slice(-1_200)}` : ''}`
    }
    this.#emit(record)
  }

  #ownsChild(record: RuntimeRecord, child: EmulatorChildHandle | null): boolean {
    return child !== null && this.#records.get(record.avd) === record && record.child === child && !record.exitSeen
  }

  #canPublishBoot(record: RuntimeRecord, child: EmulatorChildHandle | null): boolean {
    return this.#ownsChild(record, child) && record.pid !== undefined && !this.#shuttingDown && !record.stopRequested
      && (record.phase === 'starting' || record.phase === 'booting')
  }

  async #watchBoot(record: RuntimeRecord, adb: string): Promise<void> {
    const child = record.child
    const poll = this.#options.pollIntervalMs ?? DEFAULT_POLL
    const deadline = this.#now() + (this.#options.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT)
    let lastState = 'unreachable'
    while (this.#now() < deadline) {
      if (!this.#canPublishBoot(record, child)) return
      const state = await this.#adb(adb, ['-s', record.serial, 'get-state'], this.#adbTimeout)
      if (!this.#canPublishBoot(record, child)) return
      const stateText = (state?.stdout ?? state?.stderr ?? '').trim()
      if (stateText.length > 0) lastState = stateText
      if (state?.exitCode === 0 && /\bdevice\b/u.test(stateText)) {
        if (record.phase === 'starting') {
          record.phase = 'booting'
          this.#emit(record)
        }
        // Event consumers may synchronously request stop/shutdown, too.
        if (!this.#canPublishBoot(record, child)) return
        const boot = await this.#adb(adb, ['-s', record.serial, 'shell', 'getprop', 'sys.boot_completed'], this.#adbTimeout)
        if (!this.#canPublishBoot(record, child)) return
        const value = (boot?.stdout ?? '').trim()
        if (boot?.exitCode === 0 && value === '1') {
          record.phase = 'running'
          record.bootedAt = this.#now()
          this.#emit(record)
          return
        }
      }
      await sleep(poll)
    }
    if (!this.#canPublishBoot(record, child)) return
    record.phase = 'failed'
    record.error = `Android did not finish booting within ${Math.round((this.#options.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT) / 1000)} s (last ADB state: ${lastState}).`
    const bootError = record.error
    this.#emit(record)
    if (!this.#ownsChild(record, child) || record.stopRequested) return
    const killError = await this.#kill(record, child)
    await this.#waitExit(record, Math.min(5_000, this.#options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT))
    // A user stop or a later generation owns its own result; never publish over it.
    if (this.#records.get(record.avd) !== record || record.stopRequested) return
    record.error = record.exitSeen
      ? `${bootError} The emulator process exit was observed.`
      : `${bootError} Process exit was not observed; ownership is retained.${killError === null ? '' : ` ${killError}`}`
    this.#emit(record)
  }

  /** Recheck the exact child after any asynchronous helper import, before using its PID. */
  async #kill(record: RuntimeRecord, child: EmulatorChildHandle | null): Promise<string | null> {
    const pid = record.pid
    if (pid === undefined || !this.#ownsChild(record, child)) return null
    try {
      if (this.#options.killTree !== undefined) await this.#options.killTree(pid)
      else {
        const { terminateProcessTree } = await import('./process-utils')
        if (!this.#ownsChild(record, child) || record.pid !== pid) return null
        await terminateProcessTree(pid)
      }
      return null
    } catch (error) {
      // A failed request is not proof of exit; only the child close callback releases ownership.
      return `Process termination failed: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  #waitExit(record: RuntimeRecord, timeoutMs: number): Promise<boolean> {
    if (record.exitSeen) return Promise.resolve(true)
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs)
      void record.exited.then(() => { clearTimeout(timer); resolve(true) })
    })
  }

  #stopOwned(record: RuntimeRecord, graceful: boolean): Promise<boolean> {
    const pending = this.#stopping.get(record)
    if (pending !== undefined) return pending
    const child = record.child
    record.stopRequested = true
    record.phase = 'stopping'
    record.error = null
    const operation = Promise.resolve().then(async () => {
      try {
        if (graceful && this.#options.adbPath !== null && this.#ownsChild(record, child)) {
          const result = await this.#adb(this.#options.adbPath, ['-s', record.serial, 'emu', 'kill'], this.#adbTimeout)
          if (this.#ownsChild(record, child) && result !== null && result.exitCode !== 0) {
            this.#append(record, `\n[adb emu kill] ${(result.stderr || result.stdout).trim()}`)
          }
        }
        if (graceful && !record.exitSeen) {
          await this.#waitExit(record, this.#options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT)
        }
        const killError = record.exitSeen ? null : await this.#kill(record, child)
        if (!record.exitSeen) {
          await this.#waitExit(record, Math.min(2_000, this.#options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT))
        }
        if (record.exitSeen) return true
        if (this.#ownsChild(record, child)) {
          record.phase = 'failed'
          record.error = `Emulator process exit was not observed; ownership is retained. Stop or shutdown may be retried.${killError === null ? '' : ` ${killError}`}`
          this.#emit(record)
        }
        return false
      } finally {
        this.#stopping.delete(record)
      }
    })
    this.#stopping.set(record, operation)
    this.#emit(record)
    return operation
  }

  /** Stop THIS AVD only. ADB/kill success is not sufficient: the child must exit. */
  async stop(avd: string): Promise<{ stopped: boolean }> {
    if (this.#starting.has(avd)) {
      throw new AndroidToolError('E-EMULATOR-BUSY', 'The emulator start is still being prepared. Wait for it to finish before stopping.')
    }
    const record = this.#records.get(avd)
    if (record === undefined) throw new AndroidToolError('E-EMULATOR-UNKNOWN', `No emulator is managed for "${avd}".`)
    if (this.#stopping.has(record)) throw new AndroidToolError('E-EMULATOR-BUSY', 'The emulator is already stopping.')
    if (record.child === null && record.pid === undefined) {
      record.phase = 'stopped'
      record.stoppedAt = this.#now()
      this.#emit(record)
      return { stopped: false }
    }
    if (!(await this.#stopOwned(record, true))) {
      throw new AndroidToolError('E-EMULATOR-STOP-UNCONFIRMED', record.error ?? 'Emulator exit could not be confirmed; ownership is retained.')
    }
    return { stopped: true }
  }

  /** Stop and start the same AVD again; the new process is observed from scratch. */
  async restart(avd: string): Promise<ManagedEmulator> {
    if (this.isActive(avd)) await this.stop(avd)
    return await this.start(avd)
  }

  /** Terminate every owned emulator, retaining ownership if any exit is unconfirmed. */
  async shutdown(): Promise<void> {
    this.#shuttingDown = true
    const active = [...this.#records.values()].filter((record) => record.child !== null || record.pid !== undefined)
    const stopped = await Promise.all(active.map(async (record) => await this.#stopOwned(record, false)))
    if (stopped.some((confirmed) => !confirmed)) {
      throw new AndroidToolError('E-EMULATOR-SHUTDOWN-UNCONFIRMED', 'One or more emulator process exits were not observed; ownership is retained. Shutdown may be retried.')
    }
  }

  /**
   * Real screenshot through `adb exec-out screencap -p`. The PNG signature is
   * checked and a truncated capture is an error, never a corrupt "success".
   */
  async screenshot(serial: string): Promise<{ base64: string; bytes: number; capturedAt: number }> {
    if (!isValidSerial(serial)) throw new AndroidToolError('E-EMULATOR-SERIAL', 'The device serial is invalid.')
    const adb = this.#options.adbPath
    if (adb === null) throw new AndroidToolError('E-EMULATOR-ADB-MISSING', 'adb (platform-tools) is not installed, so a screenshot cannot be captured.')
    const capture = this.#options.screenshot ?? (async (value: string) => {
      const result = await spawnToolBinary(adb, ['-s', value, 'exec-out', 'screencap', '-p'], 30_000, SCREENSHOT_MAX, this.#options.environment)
      if (result.truncated) throw new AndroidToolError('E-EMULATOR-SCREENSHOT', 'The screenshot exceeded the 12 MB cap and was discarded.')
      if (result.exitCode !== 0) {
        throw new AndroidToolError('E-EMULATOR-SCREENSHOT', `adb screencap failed (${result.exitCode ?? 'no exit'}). ${result.stderr.trim().slice(-1_000)}`.trim())
      }
      return result.bytes
    })
    const bytes = await capture(serial)
    if (bytes.length < PNG.length || !bytes.subarray(0, PNG.length).equals(PNG)) {
      throw new AndroidToolError('E-EMULATOR-SCREENSHOT', 'adb did not return a PNG image (no screenshot was saved).')
    }
    if (bytes.length > SCREENSHOT_MAX) throw new AndroidToolError('E-EMULATOR-SCREENSHOT', 'The screenshot exceeds the 12 MB cap.')
    return { base64: bytes.toString('base64'), bytes: bytes.length, capturedAt: this.#now() }
  }
}
