/**
 * Shared desktop-host process plumbing (Phase 16).
 *
 * macOS and Linux each ship a different accessibility API — AXUIElement and
 * AT-SPI — but the SHAPE of the conversation with the host is identical: start
 * a long-lived child process, send one JSON request per line, read one JSON
 * response per line, and keep the process alive across actions.
 *
 * That framing lives here so the two new adapters share one implementation
 * instead of two copies that drift. A drift in this loop is a hung actuation
 * with no error to show for it, which is the worst possible failure shape.
 *
 * Windows deliberately keeps its own long-standing implementation in
 * `windows-host.ts`. It is the shipped path the running application depends on
 * and it has no dedicated test coverage, so folding it onto this base would be
 * a refactor with real regression risk and no functional gain. A future change
 * should migrate it once there are tests that would catch a mistake; until
 * then the two coexist and this note is the honest record of why.
 *
 * Nothing platform-specific belongs in this file. Each platform supplies its
 * script and its executable; everything about framing, timeouts, pending-call
 * bookkeeping, and teardown is shared.
 */

import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawn } from 'node:child_process'
import { Buffer } from 'node:buffer'
import type { DesktopHost, Point, ProcessInfo, Rect, ScreenFrame, UiElement, WindowInfo } from './types'
import { stampFrame } from './world-model'

export interface HostResponse {
  readonly id: string
  readonly ok: boolean
  readonly data?: unknown
  readonly error?: string
}

export interface HostLaunch {
  /** Executable to spawn, e.g. `osascript` or `python3`. */
  readonly command: string
  readonly args: readonly string[]
  /**
   * Extra environment for the child. Used to point AT-SPI at the accessibility
   * bus; unused on platforms that need nothing.
   */
  readonly env?: Readonly<Record<string, string>>
  /** How long to wait for the host to announce readiness. */
  readonly startupTimeoutMs?: number
  /** Per-request timeout. An actuation that never answers must not hang forever. */
  readonly requestTimeoutMs?: number
}

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000

/**
 * A JSON-line desktop host over a child process.
 *
 * Concrete platform hosts extend this and provide only the launch details; the
 * op names they may send are the same set the Windows host uses, so the
 * orchestrator does not branch on platform.
 */
export abstract class LineProcessDesktopHost implements DesktopHost {
  #child: ChildProcessWithoutNullStreams | null = null
  #buffer = ''
  readonly #pending = new Map<string, { resolve: (value: HostResponse) => void; reject: (error: Error) => void }>()
  #ready: Promise<void> | null = null
  #requestSeq = 0
  readonly #launch: HostLaunch
  /** Set when the platform cannot be driven at all, so failures are explicit. */
  readonly #unsupportedReason: string | null

  protected constructor(launch: HostLaunch | null, unsupportedReason: string | null) {
    this.#launch = launch ?? { command: '', args: [] }
    this.#unsupportedReason = unsupportedReason
  }

  /** The platform this host drives, for diagnostics and honest error messages. */
  abstract get platformName(): string

  async capturePrimary(blocked: readonly Rect[] = []): Promise<ScreenFrame> {
    const data = await this.#request<{ png: string; width: number; height: number; scaleFactor: number }>('capture', {
      blocked
    })
    const png = Buffer.from(data.png, 'base64')
    return stampFrame(png, data.width, data.height, Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1)
  }

  async listWindows(): Promise<readonly WindowInfo[]> {
    const data = await this.#request<unknown>('listWindows', {})
    return asWindows(data)
  }

  async windowFromPoint(point: Point): Promise<WindowInfo | null> {
    const data = await this.#request<unknown>('windowFromPoint', { x: point.x, y: point.y })
    const windows = asWindows(data === null ? [] : [data])
    return windows[0] ?? null
  }

  async findElements(query: string): Promise<readonly UiElement[]> {
    const data = await this.#request<unknown>('findElements', { query })
    return asElements(data)
  }

  async invokeElement(elementId: string): Promise<{ ok: boolean; note: string }> {
    const data = await this.#request<{ ok: boolean; note: string }>('invokeElement', { elementId })
    return { ok: data.ok === true, note: data.note ?? 'invoked' }
  }

  async focusWindow(titleSubstring: string): Promise<{ ok: boolean; note: string }> {
    const data = await this.#request<{ ok: boolean; note: string }>('focusWindow', { title: titleSubstring })
    return { ok: data.ok === true, note: data.note ?? titleSubstring }
  }

  async openApplication(nameOrPath: string): Promise<{ ok: boolean; note: string }> {
    try {
      const data = await this.#request<{ ok: boolean; note: string }>('openApplication', { name: nameOrPath })
      return { ok: data.ok === true, note: data.note ?? nameOrPath }
    } catch (error) {
      return { ok: false, note: error instanceof Error ? error.message : 'Application launch failed.' }
    }
  }

  async listProcesses(): Promise<readonly ProcessInfo[]> {
    const data = await this.#request<unknown>('listProcesses', {})
    return asProcesses(data)
  }

  async move(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('move', { ...point, expectedHwnd })
  }

  async leftClick(point: Point, double = false, expectedHwnd?: number): Promise<void> {
    await this.#request('leftClick', { ...point, double, expectedHwnd })
  }

  async rightClick(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('rightClick', { ...point, expectedHwnd })
  }

  async middleClick(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('middleClick', { ...point, expectedHwnd })
  }

  async drag(from: Point, to: Point, durationMs: number): Promise<void> {
    await this.#request('drag', { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, durationMs })
  }

  async scroll(point: Point, amount: number, expectedHwnd?: number): Promise<void> {
    await this.#request('scroll', { x: point.x, y: point.y, amount: amount * 120, expectedHwnd })
  }

  async typeText(text: string): Promise<void> {
    await this.#request('typeText', { text: text.slice(0, 5_000) })
  }

  async key(combo: string): Promise<void> {
    await this.#request('key', { combo })
  }

  async releaseHeld(): Promise<void> {
    await this.#request('releaseHeld', {}).catch(() => undefined)
  }

  async clipboardRead(): Promise<string> {
    const data = await this.#request<{ text: string }>('clipboardRead', {})
    return data.text ?? ''
  }

  async clipboardWrite(text: string): Promise<void> {
    await this.#request('clipboardWrite', { text })
  }

  async fileExists(path: string): Promise<boolean> {
    const data = await this.#request<{ exists: boolean }>('fileExists', { path })
    return data.exists === true
  }

  async readFileHead(path: string, maxBytes: number): Promise<string> {
    const data = await this.#request<{ text: string }>('readFileHead', { path, maxBytes })
    return data.text ?? ''
  }

  async readText(_region?: Rect): Promise<string> {
    const data = await this.#request<{ text: string }>('readText', {})
    return data.text ?? ''
  }

  /**
   * The element holding keyboard focus, or null when it cannot be determined.
   *
   * Null is a real answer, not an error: a host whose accessibility API does
   * not expose focus genuinely cannot say whether the next keystroke lands in a
   * credential field, and the safety gate must know that rather than assume the
   * field is safe. AXUIElement exposes `AXFocusedUIElement`; AT-SPI exposes it
   * through the event listener, which not every session provides.
   */
  async focusedElement(): Promise<UiElement | null> {
    const data = await this.#request<unknown>('focusedElement', {})
    if (data === null || data === undefined) return null
    const elements = asElements([data])
    return elements[0] ?? null
  }

  async isWorkstationLocked(): Promise<boolean> {
    try {
      const data = await this.#request<{ locked: boolean }>('isLocked', {})
      return data.locked === true
    } catch {
      // A host that cannot answer is not a host that is unlocked. Failing
      // closed here is deliberate: driving a locked screen is never useful.
      return true
    }
  }

  async emergencyStop(): Promise<void> {
    const child = this.#child
    await this.#request('emergencyStop', {}).catch(() => undefined)
    await this.releaseHeld()
    if (child !== null && !child.killed) child.kill()
    this.#child = null
    this.#ready = null
    for (const pending of this.#pending.values()) pending.reject(new Error('Actuation was emergency-stopped.'))
    this.#pending.clear()
  }

  async dispose(): Promise<void> {
    await this.releaseHeld()
    if (this.#child !== null && !this.#child.killed) this.#child.kill()
    this.#child = null
    this.#ready = null
  }

  /**
   * Start the host if it is not running.
   *
   * The unsupported-platform check happens BEFORE spawning, so a platform we
   * cannot drive produces one clear structured error rather than a confusing
   * child-process crash — and never a silent no-op that could be mistaken for a
   * successful action.
   */
  async #ensure(): Promise<void> {
    if (this.#unsupportedReason !== null) {
      throw new Error(this.#unsupportedReason)
    }
    if (this.#ready !== null && this.#child !== null && !this.#child.killed) {
      await this.#ready
      return
    }
    const launch = this.#launch
    const startupTimeoutMs = launch.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
    this.#ready = new Promise<void>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = spawnHost(launch)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
        return
      }
      this.#child = child
      this.#buffer = ''
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => this.#onData(chunk))
      child.on('error', reject)
      child.on('close', () => {
        for (const pending of this.#pending.values()) pending.reject(new Error(`${this.platformName} host exited.`))
        this.#pending.clear()
        this.#child = null
      })
      const timer = setTimeout(
        () => reject(new Error(`${this.platformName} host did not start within ${startupTimeoutMs} ms.`)),
        startupTimeoutMs
      )
      this.#pending.set('ready', {
        resolve: () => {
          clearTimeout(timer)
          resolve()
        },
        reject
      })
    })
    await this.#ready
  }

  async #request<T = unknown>(op: string, payload: Readonly<Record<string, unknown>>): Promise<T> {
    await this.#ensure()
    const child = this.#child
    if (child === null) throw new Error(`${this.platformName} host is not running.`)
    const id = `r${++this.#requestSeq}`
    const timeoutMs = this.#launch.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    const response = await new Promise<HostResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`${this.platformName} host did not answer "${op}" within ${timeoutMs} ms.`))
      }, timeoutMs)
      this.#pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      try {
        child.stdin.write(`${JSON.stringify({ id, op, ...payload })}\n`)
      } catch (error) {
        clearTimeout(timer)
        this.#pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    if (!response.ok) throw new Error(response.error ?? `${this.platformName} host reported a failure for "${op}".`)
    return response.data as T
  }

  #onData(chunk: string): void {
    this.#buffer += chunk
    while (true) {
      const index = this.#buffer.indexOf('\n')
      if (index < 0) break
      const line = this.#buffer.slice(0, index).trim()
      this.#buffer = this.#buffer.slice(index + 1)
      if (line.length === 0) continue
      let parsed: HostResponse
      try {
        parsed = JSON.parse(line) as HostResponse
      } catch {
        // A host that prints a warning to stdout must not break framing; the
        // line is simply not a response.
        continue
      }
      const pending = this.#pending.get(parsed.id)
      if (pending === undefined) continue
      this.#pending.delete(parsed.id)
      pending.resolve(parsed)
    }
  }
}

/** Spawn helper kept in one place so every platform gets the same stdio shape. */
function spawnHost(launch: HostLaunch): ChildProcessWithoutNullStreams {
  return spawn(launch.command, [...launch.args], {
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(launch.env === undefined ? {} : { env: { ...process.env, ...launch.env } })
  })
}

// ---------------------------------------------------------------------------
// Response coercion. Shared by every platform host: a script that emits a
// slightly wrong shape must degrade to an empty list, never to a crash that
// looks like a failed action.
// ---------------------------------------------------------------------------

export function asWindows(value: unknown): readonly WindowInfo[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const row = item as Record<string, unknown>
    const rect = row.rect
    if (typeof rect !== 'object' || rect === null) return []
    const r = rect as Record<string, unknown>
    return [{
      hwnd: Number(row.hwnd) || 0,
      title: String(row.title ?? ''),
      className: String(row.className ?? ''),
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ''),
      rect: {
        x: Number(r.x) || 0,
        y: Number(r.y) || 0,
        width: Number(r.width) || 0,
        height: Number(r.height) || 0
      },
      visible: row.visible !== false,
      cloaked: row.cloaked === true,
      elevated: row.elevated === true,
      tier: 'blocked' as const
    }]
  })
}

export function asElements(value: unknown): readonly UiElement[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const row = item as Record<string, unknown>
    const rect = row.rect
    if (typeof rect !== 'object' || rect === null) return []
    const r = rect as Record<string, unknown>
    return [{
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      role: String(row.role ?? ''),
      automationId: String(row.automationId ?? ''),
      className: String(row.className ?? ''),
      hwnd: Number(row.hwnd) || 0,
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ''),
      rect: {
        x: Number(r.x) || 0,
        y: Number(r.y) || 0,
        width: Number(r.width) || 0,
        height: Number(r.height) || 0
      },
      enabled: row.enabled !== false,
      offscreen: row.offscreen === true,
      isPassword: row.isPassword === true,
      value: String(row.value ?? '')
    }]
  })
}

export function asProcesses(value: unknown): readonly ProcessInfo[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const row = item as Record<string, unknown>
    return [{
      pid: Number(row.pid) || 0,
      name: String(row.name ?? ''),
      exe: String(row.exe ?? ''),
      elevated: row.elevated === true
    }]
  })
}
