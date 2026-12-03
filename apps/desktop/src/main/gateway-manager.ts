import { randomUUID } from 'node:crypto'
import type { OpenAssistDatabase, ScheduleRecord, ScheduleRunRecord } from '@openassist/database'
import {
  computeCronNextRun,
  GatewayLifecycle,
  HEARTBEAT_INTERVAL_MS,
  SchedulerService,
  validateCronExpression,
  validateTimezone,
  type ScheduleExecutionCorrelation,
  type ScheduleExecutionResult
} from '@openassist/gateway'
import {
  gatewayEventSchema,
  gatewayHealthSchema,
  heartbeatStateSchema,
  scheduleSchema,
  type ChannelLifecycleSnapshot,
  type GatewayEvent,
  type GatewayHealth,
  type HeartbeatState,
  type Schedule,
  type ScheduleDraft,
  type ScheduleRun,
  type ScheduleUpdate
} from '@openassist/shared-contracts'

const HEARTBEAT_ENABLED_KEY = 'gateway.heartbeat.enabled'
const HEARTBEAT_SCHEDULE_ID = 'builtin-heartbeat'

export interface GatewayChannelController {
  snapshots(): readonly ChannelLifecycleSnapshot[]
  start(): Promise<void>
  startChannel(channelId: string): Promise<boolean>
  stopChannel(channelId: string): Promise<boolean>
  restartChannel(channelId: string): Promise<boolean>
  shutdown(): Promise<void>
}

export interface GatewayManagerOptions {
  readonly database: OpenAssistDatabase
  readonly channels?: GatewayChannelController
  readonly executeSchedule: (
    schedule: ScheduleRecord,
    signal: AbortSignal,
    correlation: ScheduleExecutionCorrelation
  ) => Promise<ScheduleExecutionResult>
  readonly readHeartbeat: () => Promise<string>
  readonly emit?: (event: GatewayEvent) => void
  readonly now?: () => number
  readonly setInterval?: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>
  readonly clearInterval?: (handle: ReturnType<typeof setInterval>) => void
}

const toSchedule = (record: ScheduleRecord): Schedule => scheduleSchema.parse(record)

const toScheduleRun = (record: ScheduleRunRecord): ScheduleRun => ({
  id: record.id,
  scheduleId: record.scheduleId,
  sessionId: record.sessionId,
  gatewayExecutionId: record.gatewayExecutionId,
  ledgerRunId: record.ledgerRunId,
  status: record.status,
  attempt: record.attempt,
  queuedAt: record.queuedAt,
  startedAt: record.startedAt,
  finishedAt: record.finishedAt,
  outputSummary: record.outputSummary,
  error: record.error,
  trigger: record.trigger,
  occurrenceAt: record.occurrenceAt,
  cancellationRequested: record.cancellationRequested
})

export class GatewayManager {
  readonly #database: OpenAssistDatabase
  readonly #channels: GatewayChannelController | undefined
  readonly #lifecycle = new GatewayLifecycle()
  readonly #scheduler: SchedulerService
  readonly #readHeartbeat: () => Promise<string>
  readonly #emit: ((event: GatewayEvent) => void) | undefined
  readonly #now: () => number
  readonly #setInterval: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>
  readonly #clearInterval: (handle: ReturnType<typeof setInterval>) => void
  #heartbeatEnabled = false
  #tickHandle: ReturnType<typeof setInterval> | undefined

  constructor(options: GatewayManagerOptions) {
    this.#database = options.database
    this.#channels = options.channels
    this.#readHeartbeat = options.readHeartbeat
    this.#emit = options.emit
    this.#now = options.now ?? (() => Date.now())
    this.#setInterval = options.setInterval ?? ((callback, delayMs) => setInterval(callback, delayMs))
    this.#clearInterval = options.clearInterval ?? ((handle) => clearInterval(handle))
    this.#scheduler = new SchedulerService({
      schedules: options.database.schedules,
      executor: {
        execute: async (schedule, signal, correlation) => {
          if (schedule.id !== HEARTBEAT_SCHEDULE_ID) {
            return options.executeSchedule(schedule, signal, correlation)
          }
          const prompt = await this.heartbeatPrompt()
          return options.executeSchedule({ ...schedule, prompt }, signal, correlation)
        }
      },
      onRunChanged: (run) => this.#send({ type: 'run_changed', run: toScheduleRun(run) }),
      onScheduleChanged: (schedule) =>
        this.#send({ type: 'schedule_changed', schedule: toSchedule(schedule) })
    })
  }

  start(): void {
    this.#heartbeatEnabled = this.#database.settings.get(
      HEARTBEAT_ENABLED_KEY,
      heartbeatStateSchema.pick({ enabled: true })
    )?.enabled ?? false
    this.#ensureHeartbeatSchedule()
    this.#scheduler.recover()
    this.#lifecycle.start()
    this.#tickHandle = this.#setInterval(() => this.#scheduler.tick(), 1_000)
    void this.#channels?.start().then(() => {
      this.#send({ type: 'channels_changed', channels: [...this.channels()] })
      this.#sendHealth()
    })
    this.#sendHealth()
  }

  async restart(): Promise<GatewayHealth> {
    await this.drainAndStop(15_000)
    this.#lifecycle.resetCrashLoop()
    this.#scheduler.resetDrain()
    this.#lifecycle.start()
    this.#tickHandle = this.#setInterval(() => this.#scheduler.tick(), 1_000)
    const health = this.health()
    this.#send({ type: 'health', health })
    return health
  }

  async drainAndStop(timeoutMs: number): Promise<void> {
    this.#lifecycle.beginDrain()
    this.#scheduler.beginDrain()
    if (this.#tickHandle !== undefined) {
      this.#clearInterval(this.#tickHandle)
      this.#tickHandle = undefined
    }

    const deadline = this.#now() + timeoutMs
    while (this.#scheduler.activeRunCount > 0 && this.#now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 25))
    }
    if (this.#scheduler.activeRunCount > 0) this.#scheduler.abortAll()
    await this.#channels?.shutdown()
    this.#lifecycle.stop()
  }

  stop(): void {
    if (this.#tickHandle !== undefined) this.#clearInterval(this.#tickHandle)
    this.#tickHandle = undefined
    this.#scheduler.abortAll()
    this.#lifecycle.stop()
  }

  health(): GatewayHealth {
    return gatewayHealthSchema.parse({
      ...this.#lifecycle.health({
        activeRuns: this.#scheduler.activeRunCount,
        queuedRuns: this.#scheduler.queuedRunCount,
        nextRunAt: this.#scheduler.nextRunAt
      }),
      channels: this.channels().map(({ id, connected }) => ({ id, connected }))
    })
  }

  channels(): readonly ChannelLifecycleSnapshot[] {
    return this.#channels?.snapshots() ?? []
  }

  async startChannel(channelId: string): Promise<boolean> {
    const changed = await this.#channels?.startChannel(channelId) ?? false
    this.#send({ type: 'channels_changed', channels: [...this.channels()] })
    this.#sendHealth()
    return changed
  }

  async stopChannel(channelId: string): Promise<boolean> {
    const changed = await this.#channels?.stopChannel(channelId) ?? false
    this.#send({ type: 'channels_changed', channels: [...this.channels()] })
    this.#sendHealth()
    return changed
  }

  async restartChannel(channelId: string): Promise<boolean> {
    const changed = await this.#channels?.restartChannel(channelId) ?? false
    this.#send({ type: 'channels_changed', channels: [...this.channels()] })
    this.#sendHealth()
    return changed
  }

  listSchedules(): readonly Schedule[] {
    return this.#database.schedules
      .list()
      .filter((schedule) => schedule.id !== HEARTBEAT_SCHEDULE_ID)
      .map(toSchedule)
  }

  createSchedule(draft: ScheduleDraft): Schedule {
    const now = this.#now()
    const timezone = validateTimezone(draft.timezone)
    const nextRunAt = this.#initialNextRun(draft, now)
    return toSchedule(
      this.#database.schedules.create({
        id: randomUUID(),
        name: draft.name,
        kind: draft.kind,
        cronExpression: draft.cronExpression,
        intervalMs: draft.intervalMs,
        runAt: draft.runAt,
        timezone,
        prompt: draft.prompt,
        model: draft.model,
        deliveryKind: draft.deliveryKind,
        deliveryTarget: draft.deliveryTarget,
        enabled: draft.enabled,
        timeoutMs: draft.timeoutMs,
        retryCount: draft.retryCount,
        overlapPolicy: draft.overlapPolicy,
        missedRunPolicy: draft.missedRunPolicy,
        nextRunAt,
        createdAt: now
      })
    )
  }

  updateSchedule(input: ScheduleUpdate): Schedule | undefined {
    const patch = input.patch
    const current = this.#database.schedules.get(input.id)
    if (current === undefined) return undefined

    const merged: Schedule = {
      ...toSchedule(current),
      name: patch.name ?? current.name,
      kind: patch.kind ?? current.kind,
      cronExpression: patch.cronExpression === undefined
        ? current.cronExpression
        : patch.cronExpression,
      intervalMs: patch.intervalMs === undefined ? current.intervalMs : patch.intervalMs,
      runAt: patch.runAt === undefined ? current.runAt : patch.runAt,
      timezone: patch.timezone ?? current.timezone,
      prompt: patch.prompt ?? current.prompt,
      model: patch.model === undefined ? current.model : patch.model,
      deliveryKind: patch.deliveryKind ?? current.deliveryKind,
      deliveryTarget: patch.deliveryTarget === undefined
        ? current.deliveryTarget
        : patch.deliveryTarget,
      enabled: patch.enabled ?? current.enabled,
      timeoutMs: patch.timeoutMs ?? current.timeoutMs,
      retryCount: patch.retryCount ?? current.retryCount,
      overlapPolicy: patch.overlapPolicy ?? current.overlapPolicy,
      missedRunPolicy: patch.missedRunPolicy ?? current.missedRunPolicy
    }

    validateTimezone(merged.timezone)
    const nextRunAt = this.#initialNextRun(merged, this.#now())
    const updated = this.#database.schedules.update(input.id, input.revision, {
      name: merged.name,
      kind: merged.kind,
      cronExpression: merged.cronExpression,
      intervalMs: merged.intervalMs,
      runAt: merged.runAt,
      timezone: merged.timezone,
      prompt: merged.prompt,
      model: merged.model,
      deliveryKind: merged.deliveryKind,
      deliveryTarget: merged.deliveryTarget,
      enabled: merged.enabled,
      timeoutMs: merged.timeoutMs,
      retryCount: merged.retryCount,
      overlapPolicy: merged.overlapPolicy,
      missedRunPolicy: merged.missedRunPolicy,
      nextRunAt
    })
    return updated === undefined ? undefined : toSchedule(updated)
  }

  deleteSchedule(id: string): boolean {
    if (id === HEARTBEAT_SCHEDULE_ID) return false
    const deleted = this.#database.schedules.delete(id)
    if (deleted) this.#send({ type: 'schedule_deleted', scheduleId: id })
    return deleted
  }

  runNow(id: string): Schedule | undefined {
    const schedule = this.#database.schedules.get(id)
    if (schedule === undefined) return undefined
    this.#scheduler.runNow(id)
    return toSchedule(schedule)
  }

  listRuns(id: string): readonly ScheduleRun[] {
    return this.#database.schedules.listRuns(id, 50).map(toScheduleRun)
  }

  cancelRun(runId: string): boolean {
    return this.#scheduler.cancel(runId)
  }

  heartbeat(): HeartbeatState {
    const schedule = this.#database.schedules.get(HEARTBEAT_SCHEDULE_ID)
    return heartbeatStateSchema.parse({
      enabled: this.#heartbeatEnabled,
      intervalMs: HEARTBEAT_INTERVAL_MS,
      nextRunAt: schedule?.nextRunAt ?? null,
      lastRunAt: schedule?.lastRunAt ?? null
    })
  }

  setHeartbeatEnabled(enabled: boolean): HeartbeatState {
    this.#heartbeatEnabled = enabled
    this.#database.settings.set(HEARTBEAT_ENABLED_KEY, { enabled })
    const schedule = this.#ensureHeartbeatSchedule()
    const updated = this.#database.schedules.update(schedule.id, schedule.revision, {
      enabled,
      nextRunAt: enabled ? this.#now() + HEARTBEAT_INTERVAL_MS : null,
      updatedAt: this.#now()
    })
    if (updated !== undefined) {
      this.#send({ type: 'schedule_changed', schedule: toSchedule(updated) })
    }
    const state = this.heartbeat()
    this.#send({ type: 'heartbeat_changed', heartbeat: state })
    return state
  }

  async heartbeatPrompt(): Promise<string> {
    const content = (await this.#readHeartbeat()).trim()
    return content.length === 0
      ? 'Review local tasks and reminders. Stay silent when nothing requires attention.'
      : content
  }

  #initialNextRun(
    draft: Pick<ScheduleDraft, 'kind' | 'runAt' | 'intervalMs' | 'cronExpression' | 'timezone' | 'enabled'>,
    now: number
  ): number | null {
    if (!draft.enabled) return null
    if (draft.kind === 'once') {
      if (draft.runAt === null || draft.runAt <= now) {
        throw new Error('One-time schedules must be set in the future.')
      }
      return draft.runAt
    }
    if (draft.kind === 'interval') {
      if (draft.intervalMs === null) throw new Error('Interval schedules require an interval.')
      return now + draft.intervalMs
    }
    if (draft.cronExpression === null) {
      throw new Error('Cron schedules require an expression.')
    }
    const expression = validateCronExpression(draft.cronExpression, draft.timezone)
    return computeCronNextRun(expression, draft.timezone, now)
  }

  #ensureHeartbeatSchedule(): ScheduleRecord {
    const existing = this.#database.schedules.get(HEARTBEAT_SCHEDULE_ID)
    if (existing !== undefined) return existing
    const now = this.#now()
    return this.#database.schedules.create({
      id: HEARTBEAT_SCHEDULE_ID,
      name: 'Heartbeat',
      kind: 'interval',
      intervalMs: HEARTBEAT_INTERVAL_MS,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      prompt: 'Read HEARTBEAT.md and report only items that need attention.',
      deliveryKind: 'app',
      enabled: this.#heartbeatEnabled,
      timeoutMs: 15 * 60 * 1_000,
      retryCount: 0,
      overlapPolicy: 'skip',
      missedRunPolicy: 'skip',
      nextRunAt: this.#heartbeatEnabled ? now + HEARTBEAT_INTERVAL_MS : null,
      createdAt: now
    })
  }

  #send(event: GatewayEvent): void {
    const validated = gatewayEventSchema.safeParse(event)
    if (validated.success) this.#emit?.(validated.data)
  }

  #sendHealth(): void {
    this.#send({ type: 'health', health: this.health() })
  }
}
