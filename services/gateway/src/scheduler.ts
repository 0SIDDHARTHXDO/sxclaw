import { randomUUID } from 'node:crypto'
import type {
  ScheduleRecord,
  ScheduleRunRecord,
  SchedulesRepository
} from '@openassist/database'
import type { GatewayExecutionRequestCorrelation } from '@openassist/shared-contracts'
import {
  BoundedRunQueue,
  computeCronNextRun,
  computeIntervalNextRun,
  GATEWAY_MAX_CONCURRENCY,
  GatewayError,
  type GatewayClock,
  systemGatewayClock
} from './index'

export type ScheduleExecutionCorrelation = GatewayExecutionRequestCorrelation

export interface ScheduleExecutionResult {
  readonly sessionId?: string
  readonly ledgerRunId?: string
  readonly outputSummary?: string
}

export interface ScheduleExecutor {
  execute(
    schedule: ScheduleRecord,
    signal: AbortSignal,
    correlation: ScheduleExecutionCorrelation
  ): Promise<ScheduleExecutionResult>
}

export interface SchedulerOptions {
  readonly schedules: SchedulesRepository
  readonly executor: ScheduleExecutor
  readonly clock?: GatewayClock
  readonly createId?: () => string
  readonly maxConcurrency?: number
  readonly maxQueueSize?: number
  readonly catchUpGraceMs?: number
  readonly retryDelayMs?: number
  readonly onRunChanged?: (run: ScheduleRunRecord) => void
  readonly onScheduleChanged?: (schedule: ScheduleRecord) => void
}

interface QueuedRun {
  readonly runId: string
  readonly scheduleId: string
}

const DEFAULT_CATCH_UP_GRACE_MS = 15 * 60 * 1_000
const DEFAULT_RETRY_DELAY_MS = 1_000

const terminalStatus = (signal: AbortSignal, timedOut: boolean): 'cancelled' | 'timed_out' =>
  timedOut ? 'timed_out' : signal.aborted ? 'cancelled' : 'timed_out'

const errorLedgerRunId = (error: unknown): string | undefined => {
  if (error === null || typeof error !== 'object' || !('ledgerRunId' in error)) return undefined
  const value = error.ledgerRunId
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export class SchedulerService {
  readonly #schedules: SchedulesRepository
  readonly #executor: ScheduleExecutor
  readonly #clock: GatewayClock
  readonly #createId: () => string
  readonly #maxConcurrency: number
  readonly #queue: BoundedRunQueue<QueuedRun>
  readonly #catchUpGraceMs: number
  readonly #retryDelayMs: number
  readonly #onRunChanged: ((run: ScheduleRunRecord) => void) | undefined
  readonly #onScheduleChanged: ((schedule: ScheduleRecord) => void) | undefined
  readonly #active = new Map<string, AbortController>()
  readonly #retrying = new Map<string, { readonly scheduleId: string; readonly timer: ReturnType<typeof setTimeout> }>()
  #draining = false
  #lastManualOccurrenceAt = -1

  constructor(options: SchedulerOptions) {
    this.#schedules = options.schedules
    this.#executor = options.executor
    this.#clock = options.clock ?? systemGatewayClock
    this.#createId = options.createId ?? (() => randomUUID())
    this.#maxConcurrency = options.maxConcurrency ?? GATEWAY_MAX_CONCURRENCY
    this.#queue = new BoundedRunQueue(options.maxQueueSize)
    this.#catchUpGraceMs = options.catchUpGraceMs ?? DEFAULT_CATCH_UP_GRACE_MS
    this.#retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
    this.#onRunChanged = options.onRunChanged
    this.#onScheduleChanged = options.onScheduleChanged
  }

  get activeRunCount(): number {
    return this.#active.size
  }

  get queuedRunCount(): number {
    return this.#queue.size + this.#retrying.size
  }

  get nextRunAt(): number | null {
    return this.#schedules.list()
      .filter((schedule) => schedule.enabled && schedule.nextRunAt !== null)
      .reduce<number | null>((earliest, schedule) =>
        earliest === null || (schedule.nextRunAt ?? earliest) < earliest
          ? schedule.nextRunAt
          : earliest, null)
  }

  recover(): void {
    this.#draining = false
    const now = this.#clock.now()
    for (const run of this.#schedules.listRecoverableRuns()) {
      const recovered = this.#schedules.updateRun(run.id, {
        status: 'failed',
        finishedAt: now,
        error: 'The gateway restarted before this run completed.'
      })
      if (recovered !== undefined) this.#onRunChanged?.(recovered)
    }

    for (const schedule of this.#schedules.list()) {
      if (!schedule.enabled || schedule.nextRunAt === null || schedule.nextRunAt > now) continue
      if (
        schedule.missedRunPolicy === 'catch_up'
        && now - schedule.nextRunAt <= this.#catchUpGraceMs
      ) {
        this.enqueue(schedule.id, 'catch_up', schedule.nextRunAt)
      }
      this.#advanceSchedule(schedule, now)
    }
  }

  tick(now = this.#clock.now()): void {
    if (this.#draining) return
    for (const schedule of this.#schedules.list()) {
      if (!schedule.enabled || schedule.nextRunAt === null || schedule.nextRunAt > now) continue
      this.enqueue(schedule.id, 'scheduled', schedule.nextRunAt)
      this.#advanceSchedule(schedule, now)
    }
    this.#pump()
  }

  runNow(scheduleId: string): ScheduleRunRecord {
    const schedule = this.#requireSchedule(scheduleId)
    const now = this.#clock.now()
    const occurrenceAt = Math.max(now, this.#lastManualOccurrenceAt + 1)
    this.#lastManualOccurrenceAt = occurrenceAt
    return this.enqueue(schedule.id, 'manual', occurrenceAt)
  }

  enqueue(
    scheduleId: string,
    trigger: 'scheduled' | 'manual' | 'catch_up' | 'heartbeat',
    occurrenceAt: number
  ): ScheduleRunRecord {
    if (this.#draining) throw new GatewayError('GATEWAY_DRAINING', 'The gateway is draining.')
    const schedule = this.#requireSchedule(scheduleId)
    if (!schedule.enabled && trigger !== 'manual') {
      throw new GatewayError('SCHEDULE_DISABLED', 'Disabled schedules cannot run.')
    }

    const activeForSchedule = [...this.#active.keys()].some((runId) =>
      this.#schedules.getRun(runId)?.scheduleId === scheduleId)
    const queuedForSchedule = this.#queue.some((item) => item.scheduleId === scheduleId)
      || [...this.#retrying.values()].some(item => item.scheduleId === scheduleId)
    if ((activeForSchedule || queuedForSchedule) && schedule.overlapPolicy === 'skip') {
      const skipped = this.#schedules.createRun({
        id: this.#createId(),
        scheduleId,
        status: 'skipped',
        queuedAt: this.#clock.now(),
        finishedAt: this.#clock.now(),
        error: 'Skipped because a previous run is active or queued.',
        trigger,
        occurrenceAt
      })
      this.#onRunChanged?.(skipped)
      return skipped
    }

    const runId = this.#createId()
    const claimed = this.#schedules.claimOccurrence(
      scheduleId,
      occurrenceAt,
      runId,
      trigger,
      this.#clock.now()
    )
    if (claimed === undefined) {
      throw new GatewayError('DUPLICATE_OCCURRENCE', 'This schedule occurrence was already claimed.')
    }

    try {
      this.#queue.enqueue({ runId, scheduleId })
    } catch (error) {
      const failed = this.#schedules.updateRun(runId, {
        status: 'failed',
        finishedAt: this.#clock.now(),
        error: error instanceof Error ? error.message : 'The scheduler queue is full.'
      })
      if (failed !== undefined) this.#onRunChanged?.(failed)
      throw error
    }

    this.#onRunChanged?.(claimed)
    this.#pump()
    return claimed
  }

  cancel(runId: string): boolean {
    const active = this.#active.get(runId)
    if (active !== undefined) {
      this.#schedules.requestCancellation(runId)
      active.abort()
      return true
    }

    const retry = this.#retrying.get(runId)
    if (retry !== undefined) {
      this.#clock.clearTimeout(retry.timer)
      this.#retrying.delete(runId)
    }
    const queued = this.#queue.remove((item) => item.runId === runId)
    if (queued === undefined && retry === undefined) return false
    this.#schedules.requestCancellation(runId)
    const cancelled = this.#schedules.updateRun(runId, {
      status: 'cancelled',
      finishedAt: this.#clock.now(),
      error: 'Cancelled before execution.'
    })
    if (cancelled !== undefined) this.#onRunChanged?.(cancelled)
    return true
  }

  resetDrain(): void {
    this.#draining = false
    this.#pump()
  }

  beginDrain(): void {
    this.#draining = true
    for (const runId of this.#retrying.keys()) this.cancel(runId)
    for (const queued of this.#queue.clear()) {
      const cancelled = this.#schedules.updateRun(queued.runId, {
        status: 'cancelled',
        finishedAt: this.#clock.now(),
        error: 'Cancelled while the gateway drained.'
      })
      if (cancelled !== undefined) this.#onRunChanged?.(cancelled)
    }
  }

  abortAll(): void {
    this.beginDrain()
    for (const controller of this.#active.values()) controller.abort()
  }

  #requireSchedule(id: string): ScheduleRecord {
    const schedule = this.#schedules.get(id)
    if (schedule === undefined) throw new GatewayError('SCHEDULE_NOT_FOUND', 'The schedule was not found.')
    return schedule
  }

  #advanceSchedule(schedule: ScheduleRecord, now: number): void {
    let nextRunAt: number | null
    let enabled = schedule.enabled
    if (schedule.kind === 'once') {
      nextRunAt = null
      enabled = false
    } else if (schedule.kind === 'interval' && schedule.intervalMs !== null) {
      nextRunAt = computeIntervalNextRun(schedule.nextRunAt ?? now, schedule.intervalMs, now)
    } else if (schedule.kind === 'cron' && schedule.cronExpression !== null) {
      nextRunAt = computeCronNextRun(schedule.cronExpression, schedule.timezone, now)
    } else {
      nextRunAt = null
    }

    const updated = this.#schedules.update(schedule.id, schedule.revision, {
      enabled,
      nextRunAt,
      lastRunAt: schedule.nextRunAt,
      updatedAt: now
    })
    if (updated !== undefined) this.#onScheduleChanged?.(updated)
  }

  #pump(): void {
    if (this.#draining) return
    while (this.#active.size < this.#maxConcurrency) {
      const item = this.#queue.dequeue()
      if (item === undefined) return
      const schedule = this.#schedules.get(item.scheduleId)
      const run = this.#schedules.getRun(item.runId)
      if (schedule === undefined || run === undefined || run.cancellationRequested) continue
      void this.#execute(schedule, run)
    }
  }

  async #execute(schedule: ScheduleRecord, run: ScheduleRunRecord): Promise<void> {
    // Each retry is a separate transport execution; never reuse a timed-out request ID.
    const gatewayExecutionId = randomUUID()
    const controller = new AbortController()
    this.#active.set(run.id, controller)
    const startedAt = this.#clock.now()
    const running = this.#schedules.updateRun(run.id, {
      status: 'running',
      gatewayExecutionId,
      startedAt
    })
    if (running !== undefined) this.#onRunChanged?.(running)

    let timeout: ReturnType<typeof setTimeout> | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let timedOut = false
    let onAbort: (() => void) | undefined
    try {
      const abortedResult = new Promise<{ readonly kind: 'aborted' }>(resolve => {
        onAbort = () => resolve({ kind: 'aborted' })
        controller.signal.addEventListener('abort', onAbort, { once: true })
        if (controller.signal.aborted) onAbort()
      })
      const execution = Promise.resolve()
        .then(() => {
          if (controller.signal.aborted) throw new GatewayError('SCHEDULE_CANCELLED', 'The scheduled run was cancelled.')
          return this.#executor.execute(schedule, controller.signal, {
            scheduleRunId: run.id,
            gatewayExecutionId
          })
        })
        .then(
          (result) => ({ kind: 'result' as const, result }),
          (error: unknown) => ({ kind: 'error' as const, error })
        )
      const timeoutResult = new Promise<{ readonly kind: 'timeout' }>((resolve) => {
        timeout = this.#clock.setTimeout(() => {
          timedOut = true
          controller.abort()
          resolve({ kind: 'timeout' })
        }, schedule.timeoutMs)
      })
      const settled = await Promise.race([execution, timeoutResult, abortedResult])
      if (settled.kind === 'aborted') throw new GatewayError('SCHEDULE_CANCELLED', 'The scheduled run was cancelled.')
      if (settled.kind === 'timeout') {
        throw new GatewayError('SCHEDULE_TIMEOUT', 'The scheduled run timed out.')
      }
      if (settled.kind === 'error') throw settled.error
      const result = settled.result
      if (controller.signal.aborted) {
        const status = terminalStatus(controller.signal, timedOut)
        const stopped = this.#schedules.updateRun(run.id, {
          status,
          finishedAt: this.#clock.now(),
          error: status === 'timed_out' ? 'The scheduled run timed out.' : 'The scheduled run was cancelled.'
        })
        if (stopped !== undefined) this.#onRunChanged?.(stopped)
      } else {
        const completed = this.#schedules.updateRun(run.id, {
          status: 'success',
          sessionId: result.sessionId ?? null,
          ...(result.ledgerRunId === undefined ? {} : { ledgerRunId: result.ledgerRunId }),
          finishedAt: this.#clock.now(),
          outputSummary: result.outputSummary?.slice(0, 50_000) ?? null,
          error: null
        })
        if (completed !== undefined) this.#onRunChanged?.(completed)
      }
    } catch (error) {
      const aborted = controller.signal.aborted
      const status = aborted ? terminalStatus(controller.signal, timedOut) : this.#draining ? 'cancelled' : 'failed'
      const message = aborted
        ? timedOut ? 'The scheduled run timed out.' : 'The scheduled run was cancelled.'
        : error instanceof Error ? error.message.slice(0, 10_000) : 'The scheduled run failed.'
      const ledgerRunId = errorLedgerRunId(error)
      if (status !== 'cancelled' && run.attempt <= schedule.retryCount) {
        const retrying = this.#schedules.updateRun(run.id, {
          status: 'queued',
          attempt: run.attempt + 1,
          startedAt: null,
          finishedAt: null,
          ...(ledgerRunId === undefined ? {} : { ledgerRunId }),
          error: message
        })
        if (retrying !== undefined) {
          this.#onRunChanged?.(retrying)
          retryTimer = this.#clock.setTimeout(() => {
            this.#retrying.delete(run.id)
            const current = this.#schedules.getRun(run.id)
            if (this.#draining || current?.status !== 'queued' || current.cancellationRequested) return
            try {
              this.#queue.enqueue({ runId: run.id, scheduleId: schedule.id })
            } catch {
              const failed = this.#schedules.updateRun(run.id, {
                status: 'failed', finishedAt: this.#clock.now(), error: 'The scheduler retry queue is full.'
              })
              if (failed !== undefined) this.#onRunChanged?.(failed)
            }
            this.#pump()
          }, this.#retryDelayMs)
          this.#retrying.set(run.id, { scheduleId: schedule.id, timer: retryTimer })
        }
      } else {
        const failed = this.#schedules.updateRun(run.id, {
          status,
          finishedAt: this.#clock.now(),
          ...(ledgerRunId === undefined ? {} : { ledgerRunId }),
          error: message
        })
        if (failed !== undefined) this.#onRunChanged?.(failed)
      }
    } finally {
      if (timeout !== undefined) this.#clock.clearTimeout(timeout)
      if (onAbort !== undefined) controller.signal.removeEventListener('abort', onAbort)
      this.#active.delete(run.id)
      this.#pump()
    }
  }
}
