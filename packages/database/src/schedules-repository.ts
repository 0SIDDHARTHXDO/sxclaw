import type BetterSqlite3 from 'better-sqlite3'

export const SCHEDULE_KINDS = ['cron', 'interval', 'once'] as const
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number]
export const SCHEDULE_OVERLAP_POLICIES = ['skip', 'queue'] as const
export type ScheduleOverlapPolicy = (typeof SCHEDULE_OVERLAP_POLICIES)[number]
export const SCHEDULE_MISSED_RUN_POLICIES = ['skip', 'catch_up'] as const
export type ScheduleMissedRunPolicy = (typeof SCHEDULE_MISSED_RUN_POLICIES)[number]
export const SCHEDULE_DELIVERY_KINDS = ['app', 'channel'] as const
export type ScheduleDeliveryKind = (typeof SCHEDULE_DELIVERY_KINDS)[number]
export const SCHEDULE_RUN_STATUSES = [
  'queued',
  'running',
  'success',
  'failed',
  'cancelled',
  'timed_out',
  'skipped'
] as const
export type ScheduleRunStatus = (typeof SCHEDULE_RUN_STATUSES)[number]
export type ScheduleRunTrigger = 'scheduled' | 'manual' | 'catch_up' | 'heartbeat'

export interface ScheduleRecord {
  readonly id: string
  readonly name: string
  readonly kind: ScheduleKind
  readonly cronExpression: string | null
  readonly intervalMs: number | null
  readonly runAt: number | null
  readonly timezone: string
  readonly prompt: string
  readonly model: string | null
  readonly deliveryKind: ScheduleDeliveryKind
  readonly deliveryTarget: string | null
  readonly enabled: boolean
  readonly timeoutMs: number
  readonly retryCount: number
  readonly overlapPolicy: ScheduleOverlapPolicy
  readonly missedRunPolicy: ScheduleMissedRunPolicy
  readonly nextRunAt: number | null
  readonly lastRunAt: number | null
  readonly createdAt: number
  readonly updatedAt: number
  readonly revision: number
}

export interface CreateSchedule {
  readonly id: string
  readonly name: string
  readonly kind: ScheduleKind
  readonly cronExpression?: string | null
  readonly intervalMs?: number | null
  readonly runAt?: number | null
  readonly timezone: string
  readonly prompt: string
  readonly model?: string | null
  readonly deliveryKind?: ScheduleDeliveryKind
  readonly deliveryTarget?: string | null
  readonly enabled?: boolean
  readonly timeoutMs?: number
  readonly retryCount?: number
  readonly overlapPolicy?: ScheduleOverlapPolicy
  readonly missedRunPolicy?: ScheduleMissedRunPolicy
  readonly nextRunAt?: number | null
  readonly createdAt?: number
}

export interface UpdateSchedule {
  readonly name?: string
  readonly kind?: ScheduleKind
  readonly cronExpression?: string | null
  readonly intervalMs?: number | null
  readonly runAt?: number | null
  readonly timezone?: string
  readonly prompt?: string
  readonly model?: string | null
  readonly deliveryKind?: ScheduleDeliveryKind
  readonly deliveryTarget?: string | null
  readonly enabled?: boolean
  readonly timeoutMs?: number
  readonly retryCount?: number
  readonly overlapPolicy?: ScheduleOverlapPolicy
  readonly missedRunPolicy?: ScheduleMissedRunPolicy
  readonly nextRunAt?: number | null
  readonly lastRunAt?: number | null
  readonly updatedAt?: number
}

export interface ScheduleRunRecord {
  readonly id: string
  readonly scheduleId: string
  readonly sessionId: string | null
  readonly gatewayExecutionId: string | null
  readonly ledgerRunId: string | null
  readonly status: ScheduleRunStatus
  readonly attempt: number
  readonly queuedAt: number
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly outputSummary: string | null
  readonly error: string | null
  readonly trigger: ScheduleRunTrigger
  readonly occurrenceAt: number
  readonly cancellationRequested: boolean
}

export interface CreateScheduleRun {
  readonly id: string
  readonly scheduleId: string
  readonly sessionId?: string | null
  readonly gatewayExecutionId?: string | null
  readonly ledgerRunId?: string | null
  readonly status?: ScheduleRunStatus
  readonly attempt?: number
  readonly queuedAt?: number
  readonly startedAt?: number | null
  readonly finishedAt?: number | null
  readonly outputSummary?: string | null
  readonly error?: string | null
  readonly trigger: ScheduleRunTrigger
  readonly occurrenceAt: number
}

interface ScheduleRow {
  readonly id: string
  readonly name: string
  readonly kind: string
  readonly cron_expression: string | null
  readonly interval_ms: number | null
  readonly run_at: number | null
  readonly timezone: string
  readonly prompt: string
  readonly model: string | null
  readonly delivery_kind: string
  readonly delivery_target: string | null
  readonly enabled: number
  readonly timeout_ms: number
  readonly retry_count: number
  readonly overlap_policy: string
  readonly missed_run_policy: string
  readonly next_run_at: number | null
  readonly last_run_at: number | null
  readonly created_at: number
  readonly updated_at: number
  readonly revision: number
}

interface ScheduleRunRow {
  readonly id: string
  readonly schedule_id: string
  readonly session_id: string | null
  readonly gateway_execution_id: string | null
  readonly ledger_run_id: string | null
  readonly status: string
  readonly attempt: number
  readonly queued_at: number
  readonly started_at: number | null
  readonly finished_at: number | null
  readonly output_summary: string | null
  readonly error: string | null
  readonly trigger: string
  readonly occurrence_at: number
  readonly cancellation_requested: number
}

const SCHEDULE_COLUMNS = `
  id, name, kind, cron_expression, interval_ms, run_at, timezone, prompt, model,
  delivery_kind, delivery_target, enabled, timeout_ms, retry_count, overlap_policy,
  missed_run_policy, next_run_at, last_run_at, created_at, updated_at, revision
`

const RUN_COLUMNS = `
  id, schedule_id, session_id, gateway_execution_id, ledger_run_id, status, attempt,
  queued_at, started_at, finished_at, output_summary, error, trigger, occurrence_at,
  cancellation_requested
`

const includes = <T extends string>(values: readonly T[], value: string): value is T =>
  values.some((candidate) => candidate === value)

const toSchedule = (row: ScheduleRow): ScheduleRecord => {
  if (!includes(SCHEDULE_KINDS, row.kind)) throw new TypeError('Invalid schedule kind in database')
  if (!includes(SCHEDULE_DELIVERY_KINDS, row.delivery_kind)) throw new TypeError('Invalid delivery kind in database')
  if (!includes(SCHEDULE_OVERLAP_POLICIES, row.overlap_policy)) throw new TypeError('Invalid overlap policy in database')
  if (!includes(SCHEDULE_MISSED_RUN_POLICIES, row.missed_run_policy)) throw new TypeError('Invalid missed-run policy in database')
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    cronExpression: row.cron_expression,
    intervalMs: row.interval_ms,
    runAt: row.run_at,
    timezone: row.timezone,
    prompt: row.prompt,
    model: row.model,
    deliveryKind: row.delivery_kind,
    deliveryTarget: row.delivery_target,
    enabled: row.enabled !== 0,
    timeoutMs: row.timeout_ms,
    retryCount: row.retry_count,
    overlapPolicy: row.overlap_policy,
    missedRunPolicy: row.missed_run_policy,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision
  }
}

const toRun = (row: ScheduleRunRow): ScheduleRunRecord => {
  if (!includes(SCHEDULE_RUN_STATUSES, row.status)) throw new TypeError('Invalid run status in database')
  if (!includes(['scheduled', 'manual', 'catch_up', 'heartbeat'] as const, row.trigger)) {
    throw new TypeError('Invalid run trigger in database')
  }
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    sessionId: row.session_id,
    gatewayExecutionId: row.gateway_execution_id,
    ledgerRunId: row.ledger_run_id,
    status: row.status,
    attempt: row.attempt,
    queuedAt: row.queued_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    outputSummary: row.output_summary,
    error: row.error,
    trigger: row.trigger,
    occurrenceAt: row.occurrence_at,
    cancellationRequested: row.cancellation_requested !== 0
  }
}

export class SchedulesRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  list(): readonly ScheduleRecord[] {
    return this.#database.prepare<[], ScheduleRow>(`
      SELECT ${SCHEDULE_COLUMNS} FROM schedules ORDER BY created_at, id
    `).all().map(toSchedule)
  }

  get(id: string): ScheduleRecord | undefined {
    const row = this.#database.prepare<[string], ScheduleRow>(`
      SELECT ${SCHEDULE_COLUMNS} FROM schedules WHERE id = ?
    `).get(id)
    return row === undefined ? undefined : toSchedule(row)
  }

  create(input: CreateSchedule): ScheduleRecord {
    const createdAt = input.createdAt ?? Date.now()
    const row = this.#database.prepare<[
      string, string, ScheduleKind, string | null, number | null, number | null, string,
      string, string | null, ScheduleDeliveryKind, string | null, number, number, number,
      ScheduleOverlapPolicy, ScheduleMissedRunPolicy, number | null, number, number
    ], ScheduleRow>(`
      INSERT INTO schedules (
        id, name, kind, cron_expression, interval_ms, run_at, timezone, prompt, model,
        delivery_kind, delivery_target, enabled, timeout_ms, retry_count, overlap_policy,
        missed_run_policy, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING ${SCHEDULE_COLUMNS}
    `).get(
      input.id,
      input.name,
      input.kind,
      input.cronExpression ?? null,
      input.intervalMs ?? null,
      input.runAt ?? null,
      input.timezone,
      input.prompt,
      input.model ?? null,
      input.deliveryKind ?? 'app',
      input.deliveryTarget ?? null,
      input.enabled === false ? 0 : 1,
      input.timeoutMs ?? 15 * 60 * 1_000,
      input.retryCount ?? 0,
      input.overlapPolicy ?? 'skip',
      input.missedRunPolicy ?? 'skip',
      input.nextRunAt ?? null,
      createdAt,
      createdAt
    )
    if (row === undefined) throw new Error('Failed to create schedule')
    return toSchedule(row)
  }

  update(id: string, expectedRevision: number, patch: UpdateSchedule): ScheduleRecord | undefined {
    const current = this.get(id)
    if (current === undefined || current.revision !== expectedRevision) return undefined
    const updatedAt = patch.updatedAt ?? Date.now()
    const row = this.#database.prepare<[
      string, ScheduleKind, string | null, number | null, number | null, string, string,
      string | null, ScheduleDeliveryKind, string | null, number, number, number,
      ScheduleOverlapPolicy, ScheduleMissedRunPolicy, number | null, number | null,
      number, string, number
    ], ScheduleRow>(`
      UPDATE schedules SET
        name = ?, kind = ?, cron_expression = ?, interval_ms = ?, run_at = ?, timezone = ?,
        prompt = ?, model = ?, delivery_kind = ?, delivery_target = ?, enabled = ?,
        timeout_ms = ?, retry_count = ?, overlap_policy = ?, missed_run_policy = ?,
        next_run_at = ?, last_run_at = ?, updated_at = ?, revision = revision + 1
      WHERE id = ? AND revision = ?
      RETURNING ${SCHEDULE_COLUMNS}
    `).get(
      patch.name ?? current.name,
      patch.kind ?? current.kind,
      patch.cronExpression === undefined ? current.cronExpression : patch.cronExpression,
      patch.intervalMs === undefined ? current.intervalMs : patch.intervalMs,
      patch.runAt === undefined ? current.runAt : patch.runAt,
      patch.timezone ?? current.timezone,
      patch.prompt ?? current.prompt,
      patch.model === undefined ? current.model : patch.model,
      patch.deliveryKind ?? current.deliveryKind,
      patch.deliveryTarget === undefined ? current.deliveryTarget : patch.deliveryTarget,
      (patch.enabled ?? current.enabled) ? 1 : 0,
      patch.timeoutMs ?? current.timeoutMs,
      patch.retryCount ?? current.retryCount,
      patch.overlapPolicy ?? current.overlapPolicy,
      patch.missedRunPolicy ?? current.missedRunPolicy,
      patch.nextRunAt === undefined ? current.nextRunAt : patch.nextRunAt,
      patch.lastRunAt === undefined ? current.lastRunAt : patch.lastRunAt,
      updatedAt,
      id,
      expectedRevision
    )
    return row === undefined ? undefined : toSchedule(row)
  }

  delete(id: string): boolean {
    return this.#database.prepare<[string]>('DELETE FROM schedules WHERE id = ?').run(id).changes > 0
  }

  claimOccurrence(scheduleId: string, occurrenceAt: number, runId: string, trigger: ScheduleRunTrigger, queuedAt = Date.now()): ScheduleRunRecord | undefined {
    const row = this.#database.prepare<[string, string, number, ScheduleRunTrigger, number], ScheduleRunRow>(`
      INSERT INTO schedule_runs (id, schedule_id, status, queued_at, trigger, occurrence_at)
      VALUES (?, ?, 'queued', ?, ?, ?)
      ON CONFLICT(schedule_id, occurrence_at) DO NOTHING
      RETURNING ${RUN_COLUMNS}
    `).get(runId, scheduleId, queuedAt, trigger, occurrenceAt)
    return row === undefined ? undefined : toRun(row)
  }

  createRun(input: CreateScheduleRun): ScheduleRunRecord {
    const row = this.#database.prepare<[
      string, string, string | null, string | null, string | null, ScheduleRunStatus,
      number, number, number | null, number | null, string | null, string | null,
      ScheduleRunTrigger, number
    ], ScheduleRunRow>(`
      INSERT INTO schedule_runs (
        id, schedule_id, session_id, gateway_execution_id, ledger_run_id, status, attempt,
        queued_at, started_at, finished_at, output_summary, error, trigger, occurrence_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING ${RUN_COLUMNS}
    `).get(
      input.id,
      input.scheduleId,
      input.sessionId ?? null,
      input.gatewayExecutionId ?? null,
      input.ledgerRunId ?? null,
      input.status ?? 'queued',
      input.attempt ?? 1,
      input.queuedAt ?? Date.now(),
      input.startedAt ?? null,
      input.finishedAt ?? null,
      input.outputSummary ?? null,
      input.error ?? null,
      input.trigger,
      input.occurrenceAt
    )
    if (row === undefined) throw new Error('Failed to create schedule run')
    return toRun(row)
  }

  updateRun(id: string, values: {
    readonly status: ScheduleRunStatus
    readonly sessionId?: string | null
    readonly gatewayExecutionId?: string | null
    readonly ledgerRunId?: string | null
    readonly attempt?: number
    readonly startedAt?: number | null
    readonly finishedAt?: number | null
    readonly outputSummary?: string | null
    readonly error?: string | null
  }): ScheduleRunRecord | undefined {
    const current = this.getRun(id)
    if (current === undefined) return undefined
    const row = this.#database.prepare<[
      ScheduleRunStatus, string | null, string | null, string | null, number,
      number | null, number | null, string | null, string | null, string
    ], ScheduleRunRow>(`
      UPDATE schedule_runs SET status = ?, session_id = ?, gateway_execution_id = ?,
        ledger_run_id = ?, attempt = ?, started_at = ?, finished_at = ?, output_summary = ?,
        error = ? WHERE id = ?
      RETURNING ${RUN_COLUMNS}
    `).get(
      values.status,
      values.sessionId === undefined ? current.sessionId : values.sessionId,
      values.gatewayExecutionId === undefined ? current.gatewayExecutionId : values.gatewayExecutionId,
      values.ledgerRunId === undefined ? current.ledgerRunId : values.ledgerRunId,
      values.attempt ?? current.attempt,
      values.startedAt === undefined ? current.startedAt : values.startedAt,
      values.finishedAt === undefined ? current.finishedAt : values.finishedAt,
      values.outputSummary === undefined ? current.outputSummary : values.outputSummary,
      values.error === undefined ? current.error : values.error,
      id
    )
    return row === undefined ? undefined : toRun(row)
  }

  getRun(id: string): ScheduleRunRecord | undefined {
    const row = this.#database.prepare<[string], ScheduleRunRow>(`
      SELECT ${RUN_COLUMNS} FROM schedule_runs WHERE id = ?
    `).get(id)
    return row === undefined ? undefined : toRun(row)
  }

  listRuns(scheduleId: string, limit = 50): readonly ScheduleRunRecord[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new RangeError('Run limit must be between 1 and 50')
    return this.#database.prepare<[string, number], ScheduleRunRow>(`
      SELECT ${RUN_COLUMNS} FROM schedule_runs
      WHERE schedule_id = ? ORDER BY queued_at DESC, id DESC LIMIT ?
    `).all(scheduleId, limit).map(toRun)
  }

  listRecoverableRuns(): readonly ScheduleRunRecord[] {
    return this.#database.prepare<[], ScheduleRunRow>(`
      SELECT ${RUN_COLUMNS} FROM schedule_runs
      WHERE status IN ('queued', 'running') ORDER BY queued_at, id
    `).all().map(toRun)
  }

  requestCancellation(id: string): ScheduleRunRecord | undefined {
    const row = this.#database.prepare<[string], ScheduleRunRow>(`
      UPDATE schedule_runs SET cancellation_requested = 1 WHERE id = ?
      RETURNING ${RUN_COLUMNS}
    `).get(id)
    return row === undefined ? undefined : toRun(row)
  }
}
