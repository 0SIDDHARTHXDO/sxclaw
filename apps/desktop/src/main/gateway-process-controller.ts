import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  gatewayEventSchema,
  gatewayExecutionCancelSchema,
  gatewayExecutionRequestSchema,
  gatewayExecutionResultSchema,
  gatewayHandshakeResponseSchema,
  gatewayHealthSchema,
  gatewayResponseSchema,
  gatewayTransportEventSchema,
  type GatewayCommand,
  type GatewayEvent,
  type GatewayExecutionRequestCorrelation,
  type GatewayHealth,
  type GatewayResponse,
  type Schedule
} from '@openassist/shared-contracts'

export const GATEWAY_STARTUP_TIMEOUT_MS = 10_000
export const GATEWAY_DRAIN_TIMEOUT_MS = 15_000
export const GATEWAY_CRASH_LIMIT = 3
export const GATEWAY_CRASH_WINDOW_MS = 5 * 60 * 1_000

export interface GatewayMessagePort {
  postMessage(message: unknown): void
  start(): void
  close(): void
  on(event: 'message', listener: (event: { data: unknown }) => void): this
  on(event: 'close', listener: () => void): this
  off(event: 'message', listener: (event: { data: unknown }) => void): this
  off(event: 'close', listener: () => void): this
}

export interface GatewayProcess {
  readonly pid: number | undefined
  postMessage(message: unknown, transfer?: readonly GatewayMessagePort[]): void
  kill(): boolean
  on(event: 'exit', listener: (code: number) => void): this
  off(event: 'exit', listener: (code: number) => void): this
}

export interface GatewayProcessFactoryResult {
  readonly process: GatewayProcess
  readonly hostPort: GatewayMessagePort
  readonly childPort: GatewayMessagePort
}

export interface GatewayProcessControllerOptions {
  readonly spawn: () => GatewayProcessFactoryResult
  readonly now?: () => number
  readonly setTimeout?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  readonly clearTimeout?: (handle: ReturnType<typeof setTimeout>) => void
  readonly startupTimeoutMs?: number
  readonly drainTimeoutMs?: number
  readonly onEvent?: (event: GatewayEvent) => void
  readonly onHealth?: (health: GatewayHealth) => void
  readonly executeSchedule?: (
    schedule: Schedule,
    signal: AbortSignal,
    correlation: GatewayExecutionRequestCorrelation
  ) => Promise<{ readonly sessionId?: string; readonly ledgerRunId?: string; readonly outputSummary?: string }>
}

interface PendingRequest {
  readonly resolve: (value: unknown) => void
  readonly reject: (error: Error) => void
}

const unauthenticatedHealth = (
  state: GatewayHealth['state'],
  lastError: string | null,
  crashCountWindow: number
): GatewayHealth =>
  gatewayHealthSchema.parse({
    state,
    authenticated: false,
    transport: 'electron-message-port',
    uptimeMs: 0,
    memoryBytes: 0,
    activeRuns: 0,
    queuedRuns: 0,
    nextRunAt: null,
    lastError,
    crashCountWindow,
    channels: []
  })

export const createGatewayHandshakeToken = (): string => randomBytes(32).toString('hex')

export const createGatewayHandshakeProof = (token: string): string =>
  createHash('sha256').update(`openassist-gateway:${token}`, 'utf8').digest('hex')

export const verifyGatewayHandshakeProof = (token: string, proof: string): boolean => {
  const expected = Buffer.from(createGatewayHandshakeProof(token), 'hex')
  const received = Buffer.from(proof, 'hex')
  return expected.length === received.length && timingSafeEqual(expected, received)
}

export class GatewayProcessController {
  readonly #spawn: () => GatewayProcessFactoryResult
  readonly #now: () => number
  readonly #setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  readonly #clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
  readonly #startupTimeoutMs: number
  readonly #drainTimeoutMs: number
  readonly #onEvent: ((event: GatewayEvent) => void) | undefined
  readonly #onHealth: ((health: GatewayHealth) => void) | undefined
  readonly #executeSchedule:
    | ((
        schedule: Schedule,
        signal: AbortSignal,
        correlation: GatewayExecutionRequestCorrelation
      ) => Promise<{ readonly sessionId?: string; readonly ledgerRunId?: string; readonly outputSummary?: string }>)
    | undefined
  readonly #pending = new Map<string, PendingRequest>()
  readonly #activeExecutions = new Map<string, AbortController>()
  readonly #crashes: number[] = []
  #process: GatewayProcess | undefined
  #port: GatewayMessagePort | undefined
  #token: string | undefined
  #authenticated = false
  #intentionalStop = false
  #startupTimer: ReturnType<typeof setTimeout> | undefined
  #restartTimer: ReturnType<typeof setTimeout> | undefined
  #restartAttempt = 0
  #health = unauthenticatedHealth('stopped', null, 0)

  constructor(options: GatewayProcessControllerOptions) {
    this.#spawn = options.spawn
    this.#now = options.now ?? (() => Date.now())
    this.#setTimeout = options.setTimeout ?? ((callback, delayMs) => setTimeout(callback, delayMs))
    this.#clearTimeout = options.clearTimeout ?? ((handle) => clearTimeout(handle))
    this.#startupTimeoutMs = options.startupTimeoutMs ?? GATEWAY_STARTUP_TIMEOUT_MS
    this.#drainTimeoutMs = options.drainTimeoutMs ?? GATEWAY_DRAIN_TIMEOUT_MS
    this.#onEvent = options.onEvent
    this.#onHealth = options.onHealth
    this.#executeSchedule = options.executeSchedule
  }

  get health(): GatewayHealth {
    return this.#health
  }

  start(): void {
    if (this.#process !== undefined || this.#restartTimer !== undefined) return
    this.#intentionalStop = false
    this.#launch()
  }

  async request<T>(command: GatewayCommand): Promise<T> {
    if (!this.#authenticated || this.#port === undefined) {
      throw new Error('The gateway transport is not authenticated.')
    }
    const id = randomUUID()
    return await new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve: (value) => resolve(value as T), reject })
      this.#port?.postMessage({ type: 'gateway_request', id, command })
    })
  }

  async restart(): Promise<GatewayHealth> {
    this.#intentionalStop = true
    await this.#drainAndStop()
    this.#intentionalStop = false
    this.#restartAttempt = 0
    this.#launch()
    return this.#health
  }

  async shutdown(): Promise<void> {
    this.#intentionalStop = true
    if (this.#restartTimer !== undefined) this.#clearTimeout(this.#restartTimer)
    this.#restartTimer = undefined
    await this.#drainAndStop()
    this.#setHealth(unauthenticatedHealth('stopped', null, this.#crashCount()))
  }

  #launch(): void {
    const token = createGatewayHandshakeToken()
    const child = this.#spawn()
    this.#process = child.process
    this.#port = child.hostPort
    this.#token = token
    this.#authenticated = false
    this.#setHealth(unauthenticatedHealth('starting', null, this.#crashCount()))

    child.hostPort.on('message', this.#handleMessage)
    child.hostPort.on('close', this.#handlePortClose)
    child.process.on('exit', this.#handleExit)
    child.hostPort.start()
    child.process.postMessage({ type: 'gateway_port' }, [child.childPort])
    child.hostPort.postMessage({ type: 'gateway_handshake_challenge', token })

    this.#startupTimer = this.#setTimeout(() => {
      this.#startupTimer = undefined
      if (this.#authenticated) return
      this.#setHealth(
        unauthenticatedHealth('stopped', 'Gateway authentication timed out.', this.#crashCount())
      )
      this.#process?.kill()
    }, this.#startupTimeoutMs)
  }

  readonly #handleMessage = (event: { data: unknown }): void => {
    if (!this.#authenticated) {
      const response = gatewayHandshakeResponseSchema.safeParse(event.data)
      if (
        !response.success ||
        this.#token === undefined ||
        !verifyGatewayHandshakeProof(this.#token, response.data.proof)
      ) {
        this.#setHealth(
          unauthenticatedHealth('stopped', 'Gateway authentication failed.', this.#crashCount())
        )
        this.#process?.kill()
        return
      }
      this.#authenticated = true
      this.#token = undefined
      this.#restartAttempt = 0
      if (this.#startupTimer !== undefined) this.#clearTimeout(this.#startupTimer)
      this.#startupTimer = undefined
      this.#setHealth({ ...this.#health, state: 'running', authenticated: true })
      return
    }

    const response = gatewayResponseSchema.safeParse(event.data)
    if (response.success) {
      this.#handleResponse(response.data)
      return
    }

    const executionRequest = gatewayExecutionRequestSchema.safeParse(event.data)
    if (executionRequest.success) {
      void this.#handleExecutionRequest(
        executionRequest.data.executionId,
        executionRequest.data.correlation,
        executionRequest.data.schedule
      )
      return
    }

    const executionCancel = gatewayExecutionCancelSchema.safeParse(event.data)
    if (executionCancel.success) {
      this.#activeExecutions.get(executionCancel.data.executionId)?.abort()
      return
    }

    const transportEvent = gatewayTransportEventSchema.safeParse(event.data)
    if (!transportEvent.success) return
    const gatewayEvent = gatewayEventSchema.parse(transportEvent.data.event)
    if (gatewayEvent.type === 'health') this.#setHealth(gatewayEvent.health)
    this.#onEvent?.(gatewayEvent)
  }

  async #handleExecutionRequest(
    executionId: string,
    correlation: GatewayExecutionRequestCorrelation,
    schedule: Schedule
  ): Promise<void> {
    if (this.#port === undefined) return
    if (this.#executeSchedule === undefined) {
      this.#port.postMessage(
        gatewayExecutionResultSchema.parse({
          type: 'gateway_execution_result',
          executionId,
          correlation: { ...correlation, ledgerRunId: null },
          ok: false,
          error: {
            code: 'E-GATEWAY-EXECUTION-DISABLED',
            message: 'Scheduled execution is unavailable.'
          }
        })
      )
      return
    }

    const controller = new AbortController()
    this.#activeExecutions.set(executionId, controller)
    try {
      const data = await this.#executeSchedule(schedule, controller.signal, correlation)
      this.#port?.postMessage(
        gatewayExecutionResultSchema.parse({
          type: 'gateway_execution_result',
          executionId,
          correlation: { ...correlation, ledgerRunId: data.ledgerRunId ?? null },
          ok: true,
          data
        })
      )
    } catch (error) {
      const ledgerRunId = error !== null && typeof error === 'object' && 'ledgerRunId' in error
        && typeof error.ledgerRunId === 'string'
        ? error.ledgerRunId
        : undefined
      const executionErrorCode = error !== null && typeof error === 'object' && 'code' in error
        && typeof error.code === 'string'
        ? error.code
        : undefined
      this.#port?.postMessage(
        gatewayExecutionResultSchema.parse({
          type: 'gateway_execution_result',
          executionId,
          correlation: { ...correlation, ledgerRunId: ledgerRunId ?? null },
          ok: false,
          error: {
            code: controller.signal.aborted
              ? 'E-GATEWAY-EXECUTION-CANCELLED'
              : executionErrorCode ?? 'E-GATEWAY-EXECUTION',
            message:
              error instanceof Error ? error.message : 'The scheduled execution failed.',
            ...(ledgerRunId === undefined ? {} : { ledgerRunId })
          }
        })
      )
    } finally {
      this.#activeExecutions.delete(executionId)
    }
  }

  #handleResponse(response: GatewayResponse): void {
    const pending = this.#pending.get(response.id)
    if (pending === undefined) return
    this.#pending.delete(response.id)
    if (response.ok) {
      pending.resolve(response.data)
    } else {
      pending.reject(new Error(response.error?.message ?? 'The gateway request failed.'))
    }
  }

  readonly #handlePortClose = (): void => {
    if (this.#process !== undefined && !this.#intentionalStop) {
      this.#setHealth(
        unauthenticatedHealth('stopped', 'Gateway transport closed unexpectedly.', this.#crashCount())
      )
    }
  }

  readonly #handleExit = (code: number): void => {
    this.#cleanupProcess()
    if (this.#intentionalStop) return

    const crashes = this.#recordCrash()
    if (crashes >= GATEWAY_CRASH_LIMIT) {
      this.#setHealth(
        unauthenticatedHealth(
          'crash_loop',
          `Gateway stopped after ${crashes} crashes in five minutes.`,
          crashes
        )
      )
      return
    }

    this.#setHealth(
      unauthenticatedHealth('stopped', `Gateway process exited with code ${code}.`, crashes)
    )
    const delayMs = Math.min(1_000 * 2 ** this.#restartAttempt, 30_000)
    this.#restartAttempt += 1
    this.#restartTimer = this.#setTimeout(() => {
      this.#restartTimer = undefined
      this.#launch()
    }, delayMs)
  }

  async #drainAndStop(): Promise<void> {
    if (this.#process === undefined) return
    if (this.#authenticated) {
      this.#setHealth({ ...this.#health, state: 'draining' })
      try {
        await Promise.race([
          this.request({ command: 'shutdown', timeoutMs: this.#drainTimeoutMs }),
          new Promise<void>((resolve) => this.#setTimeout(() => resolve(), this.#drainTimeoutMs))
        ])
      } catch {
        // The bounded kill below is the fail-closed shutdown path.
      }
    }
    this.#process?.kill()
    this.#cleanupProcess()
  }

  #cleanupProcess(): void {
    if (this.#startupTimer !== undefined) this.#clearTimeout(this.#startupTimer)
    this.#startupTimer = undefined
    this.#port?.off('message', this.#handleMessage)
    this.#port?.off('close', this.#handlePortClose)
    this.#port?.close()
    this.#process?.off('exit', this.#handleExit)
    this.#process = undefined
    this.#port = undefined
    this.#token = undefined
    this.#authenticated = false
    for (const pending of this.#pending.values()) {
      pending.reject(new Error('The gateway process stopped before responding.'))
    }
    this.#pending.clear()
    for (const execution of this.#activeExecutions.values()) execution.abort()
    this.#activeExecutions.clear()
  }

  #recordCrash(): number {
    const now = this.#now()
    this.#crashes.push(now)
    this.#pruneCrashes(now)
    return this.#crashes.length
  }

  #crashCount(): number {
    const now = this.#now()
    this.#pruneCrashes(now)
    return this.#crashes.length
  }

  #pruneCrashes(now: number): void {
    const earliest = now - GATEWAY_CRASH_WINDOW_MS
    while ((this.#crashes[0] ?? now) < earliest) this.#crashes.shift()
  }

  #setHealth(health: GatewayHealth): void {
    this.#health = gatewayHealthSchema.parse(health)
    this.#onHealth?.(this.#health)
  }
}
