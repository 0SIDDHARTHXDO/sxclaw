import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase, type ScheduleRecord } from '@openassist/database'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeCronNextRun } from './cron'
import { SchedulerService, type ScheduleExecutionResult } from './scheduler'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-gateway-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'gateway.sqlite'))
  databases.push(database)
  return database
}

const createSchedule = (
  database: OpenAssistDatabase,
  overrides: Partial<Parameters<OpenAssistDatabase['schedules']['create']>[0]> = {}
): ScheduleRecord => database.schedules.create({
  id: overrides.id ?? 'schedule-1',
  name: overrides.name ?? 'Test schedule',
  kind: overrides.kind ?? 'interval',
  intervalMs: overrides.intervalMs === undefined ? 60_000 : overrides.intervalMs,
  timezone: overrides.timezone ?? 'UTC',
  prompt: overrides.prompt ?? 'Run the test task',
  deliveryKind: overrides.deliveryKind ?? 'app',
  enabled: overrides.enabled ?? true,
  timeoutMs: overrides.timeoutMs ?? 60_000,
  retryCount: overrides.retryCount ?? 0,
  overlapPolicy: overrides.overlapPolicy ?? 'skip',
  missedRunPolicy: overrides.missedRunPolicy ?? 'skip',
  nextRunAt: overrides.nextRunAt === undefined ? 60_000 : overrides.nextRunAt,
  createdAt: overrides.createdAt ?? 0,
  ...overrides
})

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(100_000)
})

afterEach(() => {
  vi.useRealTimers()
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('SchedulerService reliability', () => {
  it('resets draining during recovery so work can resume after restart', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { nextRunAt: 200_000 })
    const execute = vi.fn(async (
      _schedule: ScheduleRecord,
      _signal: AbortSignal,
      _correlation: { readonly scheduleRunId: string; readonly gatewayExecutionId: string }
    ): Promise<ScheduleExecutionResult> => ({ outputSummary: 'done' }))
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute } })

    scheduler.beginDrain()
    expect(() => scheduler.runNow(schedule.id)).toThrow(/draining/i)

    scheduler.recover()
    scheduler.runNow(schedule.id)
    await flush()

    expect(execute).toHaveBeenCalledTimes(1)
    const persisted = database.schedules.listRuns(schedule.id)[0]
    expect(persisted).toMatchObject({ status: 'success' })
    expect(persisted?.gatewayExecutionId).toMatch(/^[0-9a-f-]{36}$/)
    expect(execute.mock.calls[0]?.[2]).toMatchObject({
      scheduleRunId: persisted?.id,
      gatewayExecutionId: persisted?.gatewayExecutionId
    })
  })

  it('catches up only inside the configured grace window', async () => {
    const database = openTestDatabase()
    createSchedule(database, {
      id: 'inside-grace',
      missedRunPolicy: 'catch_up',
      nextRunAt: 95_000
    })
    createSchedule(database, {
      id: 'outside-grace',
      missedRunPolicy: 'catch_up',
      nextRunAt: 80_000
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      catchUpGraceMs: 10_000
    })

    scheduler.recover()
    await flush()

    expect(database.schedules.listRuns('inside-grace')).toHaveLength(1)
    expect(database.schedules.listRuns('inside-grace')[0]?.trigger).toBe('catch_up')
    expect(database.schedules.listRuns('outside-grace')).toHaveLength(0)
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('treats a queued run as overlap when the policy is skip', async () => {
    const database = openTestDatabase()
    const blocker = createSchedule(database, { id: 'blocker', overlapPolicy: 'queue' })
    const target = createSchedule(database, { id: 'target', overlapPolicy: 'skip' })
    let release: (() => void) | undefined
    const blocked = new Promise<void>((resolve) => { release = resolve })
    const execute = vi.fn(async (schedule: ScheduleRecord): Promise<ScheduleExecutionResult> => {
      if (schedule.id === blocker.id) await blocked
      return {}
    })
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      maxConcurrency: 1
    })

    scheduler.runNow(blocker.id)
    scheduler.runNow(target.id)
    const skipped = scheduler.runNow(target.id)

    expect(skipped.status).toBe('skipped')
    expect(skipped.error).toMatch(/active or queued/i)
    expect(scheduler.queuedRunCount).toBe(1)

    release?.()
    await flush()
    expect(execute).toHaveBeenCalledTimes(2)
  })

  it('assigns unique occurrences to manual runs requested in the same millisecond', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { overlapPolicy: 'queue' })
    const execute = vi.fn(() => new Promise<ScheduleExecutionResult>(() => undefined))
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      maxConcurrency: 2
    })

    const first = scheduler.runNow(schedule.id)
    const second = scheduler.runNow(schedule.id)

    expect(first.occurrenceAt).not.toBe(second.occurrenceAt)
    const persisted = database.schedules.listRuns(schedule.id)
    expect(persisted).toHaveLength(2)
    expect(new Set(persisted.map(run => run.gatewayExecutionId)).size).toBe(2)
    for (const run of persisted) {
      expect(run.status).toBe('running')
      expect(run.gatewayExecutionId).toMatch(/^[0-9a-f-]{36}$/)
    }
    await flush()
    expect(execute).toHaveBeenCalledTimes(2)
    for (const run of persisted) {
      expect(execute).toHaveBeenCalledWith(expect.objectContaining({ id: schedule.id }), expect.any(AbortSignal), {
        scheduleRunId: run.id, gatewayExecutionId: run.gatewayExecutionId
      })
    }
    scheduler.abortAll()
    await vi.advanceTimersByTimeAsync(60_000)
    await flush()
  })

  it('settles cancellation immediately even if an executor ignores abort', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database)
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute: () => new Promise(() => undefined) }
    })
    const run = scheduler.runNow(schedule.id)
    await flush()
    expect(scheduler.cancel(run.id)).toBe(true)
    await flush()
    expect(database.schedules.getRun(run.id)?.status).toBe('cancelled')
    expect(scheduler.activeRunCount).toBe(0)
  })

  it('cancels a retry backoff without dispatching another external execution', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { retryCount: 2 })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => { throw new Error('failed') })
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute }, retryDelayMs: 1_000 })
    const run = scheduler.runNow(schedule.id)
    await flush()
    expect(database.schedules.getRun(run.id)?.status).toBe('queued')
    expect(scheduler.cancel(run.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    await flush()
    expect(execute).toHaveBeenCalledOnce()
    expect(database.schedules.getRun(run.id)?.status).toBe('cancelled')
  })

  it('draining cancels backoff timers rather than replaying them on resume', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { retryCount: 2 })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => { throw new Error('failed') })
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute }, retryDelayMs: 1_000 })
    const run = scheduler.runNow(schedule.id)
    await flush()
    scheduler.beginDrain()
    await vi.advanceTimersByTimeAsync(2_000)
    scheduler.resetDrain()
    await flush()
    expect(execute).toHaveBeenCalledOnce()
    expect(database.schedules.getRun(run.id)?.status).toBe('cancelled')
  })

  it('settles a timed-out run even when the executor ignores cancellation', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { timeoutMs: 60_000 })
    const execute = vi.fn(() => new Promise<ScheduleExecutionResult>(() => undefined))
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute } })

    const run = scheduler.runNow(schedule.id)
    await flush()
    expect(scheduler.activeRunCount).toBe(1)

    await vi.advanceTimersByTimeAsync(60_000)
    await flush()

    expect(database.schedules.getRun(run.id)).toMatchObject({
      status: 'timed_out',
      attempt: 1,
      error: 'The scheduled run timed out.'
    })
    expect(scheduler.activeRunCount).toBe(0)
  })

  it('retries failures up to the configured bound and tracks attempts', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { retryCount: 2 })
    const correlations: { readonly scheduleRunId: string; readonly gatewayExecutionId: string }[] = []
    const execute = vi.fn(async (
      _schedule: ScheduleRecord,
      _signal: AbortSignal,
      correlation: { readonly scheduleRunId: string; readonly gatewayExecutionId: string }
    ): Promise<ScheduleExecutionResult> => {
      correlations.push(correlation)
      if (correlations.length === 1) throw new Error('first failure')
      if (correlations.length === 2) throw new Error('second failure')
      return { outputSummary: 'recovered', ledgerRunId: `ledger-${correlations.length}` }
    })
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      retryDelayMs: 1_000
    })

    const run = scheduler.runNow(schedule.id)
    await flush()
    expect(database.schedules.getRun(run.id)).toMatchObject({ status: 'queued', attempt: 2 })

    await vi.advanceTimersByTimeAsync(1_000)
    await flush()
    expect(database.schedules.getRun(run.id)).toMatchObject({ status: 'queued', attempt: 3 })

    await vi.advanceTimersByTimeAsync(1_000)
    await flush()

    expect(execute).toHaveBeenCalledTimes(3)
    expect(correlations).toHaveLength(3)
    expect(new Set(correlations.map((correlation) => correlation.gatewayExecutionId)).size).toBe(3)
    expect(correlations.every((correlation) => correlation.scheduleRunId === run.id)).toBe(true)
    expect(database.schedules.getRun(run.id)).toMatchObject({
      status: 'success',
      attempt: 3,
      ledgerRunId: 'ledger-3',
      outputSummary: 'recovered'
    })
  })

  it('stops retrying after the configured attempt limit', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { retryCount: 1 })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => {
      throw new Error('persistent failure')
    })
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      retryDelayMs: 1_000
    })

    const run = scheduler.runNow(schedule.id)
    await flush()
    await vi.advanceTimersByTimeAsync(1_000)
    await flush()

    expect(execute).toHaveBeenCalledTimes(2)
    expect(database.schedules.getRun(run.id)).toMatchObject({
      status: 'failed',
      attempt: 2,
      error: 'persistent failure'
    })
  })

  it('advances cron schedules from the current clock after a due occurrence', async () => {
    const database = openTestDatabase()
    const occurrenceAt = Date.parse('2026-01-01T12:00:00.000Z')
    vi.setSystemTime(occurrenceAt)
    const schedule = createSchedule(database, {
      kind: 'cron',
      cronExpression: '0 0 12 * * *',
      intervalMs: null,
      timezone: 'UTC',
      nextRunAt: occurrenceAt
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute } })

    scheduler.tick()
    await flush()

    expect(execute).toHaveBeenCalledTimes(1)
    expect(database.schedules.get(schedule.id)?.nextRunAt).toBe(
      Date.parse('2026-01-02T12:00:00.000Z')
    )
  })

  it('deduplicates a claimed cron occurrence across restart recovery', async () => {
    const database = openTestDatabase()
    const occurrenceAt = Date.parse('2026-01-01T12:00:00.000Z')
    vi.setSystemTime(occurrenceAt)
    const schedule = createSchedule(database, {
      kind: 'cron',
      cronExpression: '0 0 12 * * *',
      intervalMs: null,
      timezone: 'UTC',
      nextRunAt: occurrenceAt,
      missedRunPolicy: 'catch_up'
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    const first = new SchedulerService({ schedules: database.schedules, executor: { execute } })

    first.tick()
    await flush()
    const runsAfterTick = database.schedules.listRuns(schedule.id)
    expect(runsAfterTick).toHaveLength(1)

    const restarted = new SchedulerService({ schedules: database.schedules, executor: { execute } })
    restarted.recover()
    restarted.tick()
    await flush()

    expect(database.schedules.listRuns(schedule.id)).toHaveLength(1)
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('catches up once after sleep and advances beyond wake time', async () => {
    const database = openTestDatabase()
    const missedAt = Date.parse('2026-01-01T12:00:00.000Z')
    const wakeAt = Date.parse('2026-01-01T12:05:00.000Z')
    vi.setSystemTime(wakeAt)
    const schedule = createSchedule(database, {
      kind: 'cron',
      cronExpression: '0 * * * * *',
      intervalMs: null,
      timezone: 'UTC',
      nextRunAt: missedAt,
      missedRunPolicy: 'catch_up'
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    const scheduler = new SchedulerService({
      schedules: database.schedules,
      executor: { execute },
      catchUpGraceMs: 10 * 60_000
    })

    scheduler.recover()
    await flush()

    expect(database.schedules.listRuns(schedule.id)).toHaveLength(1)
    expect(database.schedules.listRuns(schedule.id)[0]?.trigger).toBe('catch_up')
    expect(database.schedules.get(schedule.id)?.nextRunAt).toBeGreaterThan(wakeAt)
  })

  it('advances safely after a forward clock change without replaying every missed minute', async () => {
    const database = openTestDatabase()
    const previousOccurrence = Date.parse('2026-01-01T12:00:00.000Z')
    const forwardNow = Date.parse('2026-01-01T14:00:00.000Z')
    vi.setSystemTime(forwardNow)
    const schedule = createSchedule(database, {
      kind: 'cron',
      cronExpression: '0 * * * * *',
      intervalMs: null,
      timezone: 'UTC',
      nextRunAt: previousOccurrence,
      missedRunPolicy: 'skip'
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute } })

    scheduler.tick()
    await flush()

    expect(execute).toHaveBeenCalledTimes(1)
    expect(database.schedules.listRuns(schedule.id)).toHaveLength(1)
    expect(database.schedules.get(schedule.id)?.nextRunAt).toBe(
      computeCronNextRun('0 * * * * *', 'UTC', forwardNow)
    )
  })

  it('does not replay an occurrence after a backward clock change', async () => {
    const database = openTestDatabase()
    const claimedAt = Date.parse('2026-01-01T12:00:00.000Z')
    const schedule = createSchedule(database, {
      kind: 'cron',
      cronExpression: '0 0 12 * * *',
      intervalMs: null,
      timezone: 'UTC',
      nextRunAt: claimedAt,
      overlapPolicy: 'queue'
    })
    const execute = vi.fn(async (): Promise<ScheduleExecutionResult> => ({}))
    vi.setSystemTime(claimedAt)
    const scheduler = new SchedulerService({ schedules: database.schedules, executor: { execute } })
    scheduler.tick()
    await flush()

    vi.setSystemTime(Date.parse('2026-01-01T11:00:00.000Z'))
    scheduler.tick()
    await flush()

    expect(database.schedules.listRuns(schedule.id)).toHaveLength(1)
    expect(execute).toHaveBeenCalledTimes(1)
  })
})
