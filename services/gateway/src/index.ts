export * from './channel-security'
export * from './channel-orchestrator'
export * from './cron'
export * from './scheduler'

export const GATEWAY_MAX_CONCURRENCY = 2
export const GATEWAY_MAX_QUEUE_SIZE = 100
export const GATEWAY_CRASH_LIMIT = 3
export const GATEWAY_CRASH_WINDOW_MS = 5 * 60 * 1_000
export const HEARTBEAT_INTERVAL_MS = 30 * 60 * 1_000

export type GatewayLifecycleState =
  | 'starting'
  | 'running'
  | 'draining'
  | 'stopped'
  | 'crash_loop'

export interface GatewayClock {
  now(): number
  setTimeout(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>
  clearTimeout(handle: ReturnType<typeof setTimeout>): void
}

export const systemGatewayClock: GatewayClock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle)
}

export class GatewayError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'GatewayError'
    this.code = code
  }
}

export class BoundedRunQueue<T> {
  readonly #limit: number
  readonly #items: T[] = []

  constructor(limit = GATEWAY_MAX_QUEUE_SIZE) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError('Queue limit must be a positive integer')
    }
    this.#limit = limit
  }

  get size(): number {
    return this.#items.length
  }

  enqueue(item: T): void {
    if (this.#items.length >= this.#limit) {
      throw new GatewayError('QUEUE_FULL', 'The gateway run queue is full.')
    }
    this.#items.push(item)
  }

  dequeue(): T | undefined {
    return this.#items.shift()
  }

  remove(predicate: (item: T) => boolean): T | undefined {
    const index = this.#items.findIndex(predicate)
    if (index < 0) return undefined
    return this.#items.splice(index, 1)[0]
  }

  some(predicate: (item: T) => boolean): boolean {
    return this.#items.some(predicate)
  }

  clear(): readonly T[] {
    return this.#items.splice(0)
  }
}

export class CrashWindow {
  readonly #timestamps: number[] = []
  readonly #limit: number
  readonly #windowMs: number

  constructor(limit = GATEWAY_CRASH_LIMIT, windowMs = GATEWAY_CRASH_WINDOW_MS) {
    this.#limit = limit
    this.#windowMs = windowMs
  }

  record(timestamp: number): number {
    this.#timestamps.push(timestamp)
    this.prune(timestamp)
    return this.#timestamps.length
  }

  count(timestamp: number): number {
    this.prune(timestamp)
    return this.#timestamps.length
  }

  shouldStopRestarting(timestamp: number): boolean {
    return this.count(timestamp) >= this.#limit
  }

  private prune(timestamp: number): void {
    const earliest = timestamp - this.#windowMs
    while ((this.#timestamps[0] ?? timestamp) < earliest) this.#timestamps.shift()
  }
}

export function computeIntervalNextRun(
  previousOccurrence: number,
  intervalMs: number,
  now: number
): number {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60_000) {
    throw new GatewayError('INVALID_INTERVAL', 'Intervals must be at least one minute.')
  }
  if (previousOccurrence > now) return previousOccurrence
  const elapsedIntervals = Math.floor((now - previousOccurrence) / intervalMs) + 1
  return previousOccurrence + elapsedIntervals * intervalMs
}

export function shouldCatchUp(
  missedRunPolicy: 'skip' | 'catch_up',
  occurrenceAt: number,
  now: number,
  graceMs: number
): boolean {
  if (missedRunPolicy !== 'catch_up') return false
  if (occurrenceAt > now) return false
  return now - occurrenceAt <= graceMs
}

export function validateTimezone(timezone: string): string {
  const normalized = timezone.trim()
  if (normalized.length === 0 || normalized.length > 100) {
    throw new GatewayError('INVALID_TIMEZONE', 'The schedule timezone is invalid.')
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: normalized }).format(0)
  } catch {
    throw new GatewayError('INVALID_TIMEZONE', 'The schedule timezone is not supported.')
  }
  return normalized
}

export interface GatewayHealthSnapshot {
  readonly state: GatewayLifecycleState
  readonly authenticated: true
  readonly transport: 'electron-message-port'
  readonly uptimeMs: number
  readonly memoryBytes: number
  readonly activeRuns: number
  readonly queuedRuns: number
  readonly nextRunAt: number | null
  readonly lastError: string | null
  readonly crashCountWindow: number
  readonly channels: readonly { readonly id: string; readonly connected: boolean }[]
}

export class GatewayLifecycle {
  readonly #clock: GatewayClock
  readonly #crashes = new CrashWindow()
  #state: GatewayLifecycleState = 'stopped'
  #startedAt: number | null = null
  #lastError: string | null = null

  constructor(clock: GatewayClock = systemGatewayClock) {
    this.#clock = clock
  }

  get state(): GatewayLifecycleState {
    return this.#state
  }

  start(): void {
    if (this.#state === 'crash_loop') {
      throw new GatewayError('CRASH_LOOP', 'The gateway requires a manual restart after repeated crashes.')
    }
    this.#startedAt = this.#clock.now()
    this.#lastError = null
    this.#state = 'running'
  }

  beginDrain(): void {
    if (this.#state === 'running') this.#state = 'draining'
  }

  stop(): void {
    this.#state = 'stopped'
    this.#startedAt = null
  }

  recordCrash(error: unknown): boolean {
    const now = this.#clock.now()
    this.#lastError = error instanceof Error ? error.message : 'The gateway stopped unexpectedly.'
    const shouldStop = this.#crashes.record(now) >= GATEWAY_CRASH_LIMIT
    this.#state = shouldStop ? 'crash_loop' : 'stopped'
    this.#startedAt = null
    return !shouldStop
  }

  resetCrashLoop(): void {
    this.#state = 'stopped'
    this.#lastError = null
  }

  health(options: {
    readonly activeRuns: number
    readonly queuedRuns: number
    readonly nextRunAt: number | null
    readonly memoryBytes?: number
  }): GatewayHealthSnapshot {
    const now = this.#clock.now()
    return {
      state: this.#state,
      authenticated: true,
      transport: 'electron-message-port',
      uptimeMs: this.#startedAt === null ? 0 : Math.max(0, now - this.#startedAt),
      memoryBytes: options.memoryBytes ?? process.memoryUsage().rss,
      activeRuns: options.activeRuns,
      queuedRuns: options.queuedRuns,
      nextRunAt: options.nextRunAt,
      lastError: this.#lastError,
      crashCountWindow: this.#crashes.count(now),
      channels: []
    }
  }
}
