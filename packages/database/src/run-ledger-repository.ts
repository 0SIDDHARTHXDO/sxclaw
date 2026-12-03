import { randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'

export const RUN_STATUSES = [
  'starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted'
] as const
export type RunStatus = typeof RUN_STATUSES[number]
export type RunMode = 'ask' | 'plan' | 'act' | 'autopilot'
/** The §17.1 seven execution modes, stored additively in `runs.execution_mode`. */
export type RunExecutionMode = 'ask' | 'plan' | 'agent' | 'code' | 'debug' | 'review' | 'automate'
/** The §30.1 permission modes, stored additively in `runs.permission_mode`. */
export type RunPermissionMode = 'read-only' | 'ask' | 'trust-task' | 'trust-workspace' | 'full'
export type RunOrigin = 'composer' | 'automation' | 'palette' | 'code' | 'computer-use' | 'environment'
export type RunKind = 'initial' | 'retry' | 'continue' | 'duplicate'

/** Main-only execution pointers; never exposed by ledger detail/export. */
export interface ChatRunSource {
  readonly runId: string
  readonly sessionId: string
  readonly userMessageId: string
  readonly assistantMessageId: string
  readonly providerId: string
}

export interface TaskRecord {
  readonly id: string
  readonly workspaceId: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly archived: boolean
}

export interface RunRecord {
  readonly id: string
  readonly taskId: string
  readonly workspaceId: string
  readonly mode: RunMode
  readonly executionMode: RunExecutionMode | null
  readonly permissionMode: RunPermissionMode | null
  readonly modelId: string
  readonly profileId: string
  readonly origin: RunOrigin
  readonly status: RunStatus
  readonly startedAt: number
  readonly endedAt: number | null
  readonly parentRunId: string | null
  readonly kind: RunKind
  readonly scheduleRunId: string | null
  readonly gatewayExecutionId: string | null
  readonly lastSeq: number
  readonly lastEventAt: number | null
}

export type LedgerPayload = Record<string, unknown>

export interface RunEventRecord {
  readonly id: string
  readonly runId: string
  readonly seq: number
  readonly at: number
  readonly type: string
  readonly payload: LedgerPayload
  readonly checkpointId: string | null
  readonly permissionDecisionId: string | null
}

export interface CheckpointFileRecord {
  readonly path: string
  readonly blobHash: string
  readonly existed: boolean
}

export interface CheckpointRecord {
  readonly id: string
  readonly runId: string
  readonly createdAt: number
  readonly files: readonly CheckpointFileRecord[]
}

export interface RunDetail {
  readonly run: RunRecord
  readonly events: readonly RunEventRecord[]
  readonly checkpoints: readonly CheckpointRecord[]
}

export interface CreateTaskInput {
  readonly workspaceId: string
  readonly title: string
  readonly id?: string
  readonly now?: number
}

export interface CreateRunInput {
  readonly taskId: string
  readonly workspaceId: string
  readonly mode: RunMode
  readonly executionMode?: RunExecutionMode | null
  readonly permissionMode?: RunPermissionMode | null
  readonly modelId: string
  readonly profileId: string
  readonly origin: RunOrigin
  readonly id?: string
  readonly parentRunId?: string | null
  readonly kind?: RunKind
  readonly scheduleRunId?: string | null
  readonly gatewayExecutionId?: string | null
  readonly startedAt?: number
}

export interface AppendRunEventInput {
  readonly runId: string
  readonly type: string
  readonly payload?: LedgerPayload
  readonly at?: number
  readonly seq?: number
  readonly id?: string
  readonly checkpointId?: string | null
  readonly permissionDecisionId?: string | null
}

export interface CreateCheckpointInput {
  readonly id: string
  readonly runId: string
  readonly createdAt?: number
  readonly files: readonly CheckpointFileRecord[]
}

export interface ListRunsOptions {
  readonly workspaceId?: string | undefined
  readonly taskId?: string | undefined
  readonly statuses?: readonly RunStatus[] | undefined
  readonly limit?: number | undefined
}

interface TaskRow {
  id: string; workspace_id: string; title: string; created_at: number; updated_at: number; archived: number
}
interface RunRow {
  id: string; task_id: string; workspace_id: string; mode: RunMode; model_id: string; profile_id: string
  execution_mode: RunExecutionMode | null
  permission_mode: RunPermissionMode | null
  origin: RunOrigin; status: RunStatus; started_at: number; ended_at: number | null
  parent_run_id: string | null; kind: RunKind; schedule_run_id: string | null; gateway_execution_id: string | null;
  last_seq: number; last_event_at: number | null
}
interface EventRow {
  id: string; run_id: string; seq: number; at: number; type: string; payload_json: string
  checkpoint_id: string | null; permission_decision_id: string | null
}
interface CheckpointRow { id: string; run_id: string; created_at: number; files_json: string }

const MAX_TITLE_LENGTH = 240
const MAX_EVENT_TYPE_LENGTH = 96
const MAX_PAYLOAD_DEPTH = 5
const MAX_PAYLOAD_KEYS = 64
const MAX_PAYLOAD_ITEMS = 128
const MAX_STRING_LENGTH = 8_000
const SENSITIVE_KEY = /(?:api[_-]?key|access[_-]?token|auth(?:orization)?|credential|password|passphrase|private[_-]?key|refresh[_-]?token|secret|cookie|session[_-]?token)/i
const SECRET_VALUE = /(?:bearer\s+[A-Za-z0-9._~+/=-]+|sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})/gi

/**
 * Ledger payloads are summaries, not a second transcript or a raw tool log. This
 * boundary strips credential-shaped fields and bounds untrusted provider/tool data
 * before it can reach SQLite. The run repository never stores raw model prompts,
 * tool arguments, or command output as an escape hatch.
 */
export function sanitizeLedgerPayload(value: unknown, depth = 0): unknown {
  if (depth > MAX_PAYLOAD_DEPTH) return '[TRUNCATED]'
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH).replace(SECRET_VALUE, '[REDACTED]')
  if (Array.isArray(value)) return value.slice(0, MAX_PAYLOAD_ITEMS).map((item) => sanitizeLedgerPayload(item, depth + 1))
  if (typeof value !== 'object') return '[UNSUPPORTED]'

  const output: LedgerPayload = {}
  for (const [key, child] of Object.entries(value).slice(0, MAX_PAYLOAD_KEYS)) {
    output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitizeLedgerPayload(child, depth + 1)
  }
  return output
}

function parseJson<T>(json: string, fallback: T): T {
  try { return JSON.parse(json) as T } catch { return fallback }
}

function taskFromRow(row: TaskRow): TaskRecord {
  return { id: row.id, workspaceId: row.workspace_id, title: row.title, createdAt: row.created_at, updatedAt: row.updated_at, archived: row.archived === 1 }
}
function runFromRow(row: RunRow): RunRecord {
  return {
    id: row.id, taskId: row.task_id, workspaceId: row.workspace_id, mode: row.mode, modelId: row.model_id,
    executionMode: row.execution_mode ?? null,
    permissionMode: row.permission_mode ?? null,
    profileId: row.profile_id, origin: row.origin, status: row.status, startedAt: row.started_at,
    endedAt: row.ended_at, parentRunId: row.parent_run_id, kind: row.kind,
    scheduleRunId: row.schedule_run_id, gatewayExecutionId: row.gateway_execution_id,
    lastSeq: row.last_seq, lastEventAt: row.last_event_at
  }
}
function eventFromRow(row: EventRow): RunEventRecord {
  return {
    id: row.id, runId: row.run_id, seq: row.seq, at: row.at, type: row.type,
    payload: parseJson<LedgerPayload>(row.payload_json, {}), checkpointId: row.checkpoint_id,
    permissionDecisionId: row.permission_decision_id
  }
}
function checkpointFromRow(row: CheckpointRow): CheckpointRecord {
  return { id: row.id, runId: row.run_id, createdAt: row.created_at, files: parseJson<CheckpointFileRecord[]>(row.files_json, []) }
}

const nextStatus = (type: string, current: RunStatus): RunStatus => {
  if (type === 'run.started') return 'starting'
  if (type === 'run.planning' || type === 'plan.proposed' || type === 'plan.updated') return 'planning'
  if (type === 'step.started' || type === 'action.started' || type === 'action.committed' || type === 'action.completed') return 'running'
  if (type === 'approval.requested' || type === 'question.asked') return 'waiting'
  if (type === 'run.paused') return 'paused'
  if (type === 'run.resumed') return 'running'
  if (type === 'run.completed') return 'completed'
  if (type === 'run.failed') return 'failed'
  if (type === 'run.stopped') return 'stopped'
  return current
}
const isTerminal = (status: RunStatus): boolean => status === 'completed' || status === 'failed' || status === 'stopped' || status === 'interrupted'

export class RunLedgerRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  setChatSource(source: ChatRunSource): void {
    // Do not accept arbitrary strings/content as opaque identifiers.
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (![source.runId, source.sessionId, source.userMessageId, source.assistantMessageId, source.providerId].every((id) => uuid.test(id))) {
      throw new Error('Chat run source identifiers are invalid.')
    }
    this.#database.prepare(`
      INSERT INTO run_chat_sources (run_id, session_id, user_message_id, assistant_message_id, provider_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(source.runId, source.sessionId, source.userMessageId, source.assistantMessageId, source.providerId)
  }

  getChatSource(runId: string): ChatRunSource | undefined {
    return this.#database.prepare<[string], ChatRunSource>(`
      SELECT run_id AS runId, session_id AS sessionId, user_message_id AS userMessageId,
             assistant_message_id AS assistantMessageId, provider_id AS providerId
      FROM run_chat_sources WHERE run_id = ?
    `).get(runId)
  }

  createTask(input: CreateTaskInput): TaskRecord {
    const title = input.title.trim()
    const workspaceId = input.workspaceId.trim()
    if (workspaceId.length === 0) throw new Error('A task workspace is required.')
    if (title.length === 0 || title.length > MAX_TITLE_LENGTH) throw new Error('Task title must contain 1–240 characters.')
    const id = input.id ?? randomUUID()
    const now = input.now ?? Date.now()
    this.#database.prepare(`
      INSERT INTO tasks (id, workspace_id, title, created_at, updated_at, archived)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(id, workspaceId, title, now, now)
    return { id, workspaceId, title, createdAt: now, updatedAt: now, archived: false }
  }

  listTasks(options: { workspaceId?: string | undefined; includeArchived?: boolean | undefined } = {}): readonly TaskRecord[] {
    const clauses: string[] = []
    const params: (string | number)[] = []
    if (options.workspaceId !== undefined) { clauses.push('workspace_id = ?'); params.push(options.workspaceId) }
    if (options.includeArchived !== true) clauses.push('archived = 0')
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = this.#database.prepare<(string | number)[], TaskRow>(`
      SELECT id, workspace_id, title, created_at, updated_at, archived
      FROM tasks ${where} ORDER BY updated_at DESC, id DESC
    `).all(...params)
    return rows.map(taskFromRow)
  }

  /** Renames a durable task (A16 §16 "title edit"). Returns the updated record, or undefined
   *  when no task has that id (so the caller can report not-found honestly rather than optimistic). */
  renameTask(id: string, title: string, now = Date.now()): TaskRecord | undefined {
    const trimmed = title.trim()
    if (trimmed.length === 0 || trimmed.length > MAX_TITLE_LENGTH) throw new Error('Task title must contain 1–240 characters.')
    const result = this.#database.prepare('UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?').run(trimmed, now, id)
    if (result.changes === 0) return undefined
    const row = this.#database.prepare('SELECT id, workspace_id, title, created_at, updated_at, archived FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
    return row === undefined ? undefined : taskFromRow(row)
  }

  /** Archives/unarchives a durable task (A16 §16). Returns the updated record, or undefined when
   *  no task has that id. Archiving never touches runs, events, checkpoints, or workspace files. */
  setTaskArchived(id: string, archived: boolean, now = Date.now()): TaskRecord | undefined {
    const result = this.#database.prepare('UPDATE tasks SET archived = ?, updated_at = ? WHERE id = ?').run(archived ? 1 : 0, now, id)
    if (result.changes === 0) return undefined
    const row = this.#database.prepare('SELECT id, workspace_id, title, created_at, updated_at, archived FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
    return row === undefined ? undefined : taskFromRow(row)
  }

  /**
   * Deletes a durable task and, via `ON DELETE CASCADE`, every run/event/checkpoint
   * anchored to it — but never a workspace file (§16 contract). Returns true only when
   * a task was removed.
   *
   * Callers must confirm a typed "delete" prompt before reaching this method.
   */
  deleteTask(id: string): boolean {
    const result = this.#database.prepare('DELETE FROM tasks WHERE id = ?').run(id)
    return result.changes > 0
  }

  createRun(input: CreateRunInput): RunRecord {
    const id = input.id ?? randomUUID()
    const startedAt = input.startedAt ?? Date.now()
    const kind = input.kind ?? 'initial'
    this.#database.prepare(`
      INSERT INTO runs (id, task_id, workspace_id, mode, execution_mode, permission_mode, model_id, profile_id, origin, status,
                        started_at, ended_at, parent_run_id, kind, schedule_run_id,
                        gateway_execution_id, last_seq, last_event_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'starting', ?, NULL, ?, ?, ?, ?, 0, NULL)
    `).run(
      id,
      input.taskId,
      input.workspaceId,
      input.mode,
      input.executionMode ?? null,
      input.permissionMode ?? null,
      input.modelId,
      input.profileId,
      input.origin,
      startedAt,
      input.parentRunId ?? null,
      kind,
      input.scheduleRunId ?? null,
      input.gatewayExecutionId ?? null
    )
    const row = this.#database.prepare<[string], RunRow>('SELECT * FROM runs WHERE id = ?').get(id)
    if (row === undefined) throw new Error('Run was not created.')
    return runFromRow(row)
  }

  listRuns(options: ListRunsOptions = {}): readonly RunRecord[] {
    const clauses: string[] = []
    const params: (string | number)[] = []
    if (options.workspaceId !== undefined) { clauses.push('workspace_id = ?'); params.push(options.workspaceId) }
    if (options.taskId !== undefined) { clauses.push('task_id = ?'); params.push(options.taskId) }
    if (options.statuses !== undefined && options.statuses.length > 0) {
      clauses.push(`status IN (${options.statuses.map(() => '?').join(', ')})`)
      params.push(...options.statuses)
    }
    const limit = Math.max(1, Math.min(500, options.limit ?? 100))
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = this.#database.prepare<(string | number)[], RunRow>(`
      SELECT * FROM runs ${where} ORDER BY started_at DESC, id DESC LIMIT ?
    `).all(...params, limit)
    return rows.map(runFromRow)
  }

  getRun(id: string): RunDetail | undefined {
    const row = this.#database.prepare<[string], RunRow>('SELECT * FROM runs WHERE id = ?').get(id)
    if (row === undefined) return undefined
    const events = this.#database.prepare<[string], EventRow>(`
      SELECT id, run_id, seq, at, type, payload_json, checkpoint_id, permission_decision_id
      FROM events WHERE run_id = ? ORDER BY seq ASC
    `).all(id).map(eventFromRow)
    const checkpoints = this.#database.prepare<[string], CheckpointRow>(`
      SELECT id, run_id, created_at, files_json FROM checkpoints WHERE run_id = ? ORDER BY created_at ASC, id ASC
    `).all(id).map(checkpointFromRow)
    return { run: runFromRow(row), events, checkpoints }
  }

  appendEvent(input: AppendRunEventInput): RunEventRecord {
    const type = input.type.trim()
    if (type.length === 0 || type.length > MAX_EVENT_TYPE_LENGTH) throw new Error('Ledger event type is invalid.')
    const at = input.at ?? Date.now()
    const payload = sanitizeLedgerPayload(input.payload ?? {}) as LedgerPayload
    const transaction = this.#database.transaction(() => {
      const run = this.#database.prepare<[string], RunRow>('SELECT * FROM runs WHERE id = ?').get(input.runId)
      if (run === undefined) throw new Error('Cannot append an event to an unknown run.')
      const expectedSeq = run.last_seq + 1
      if (input.seq !== undefined && input.seq !== expectedSeq) {
        throw new Error(`Ledger sequence gap: expected ${expectedSeq}, received ${input.seq}.`)
      }
      const seq = input.seq ?? expectedSeq
      const id = input.id ?? randomUUID()
      this.#database.prepare(`
        INSERT INTO events (id, run_id, seq, at, type, payload_json, checkpoint_id, permission_decision_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, input.runId, seq, at, type, JSON.stringify(payload), input.checkpointId ?? null, input.permissionDecisionId ?? null)
      // Post-run review/checkpoint events extend the audit trail, not the
      // execution duration. Late tool/status events cannot resurrect a run.
      const status = isTerminal(run.status) ? run.status : nextStatus(type, run.status)
      const endedAt = run.ended_at ?? (isTerminal(status) ? at : null)
      this.#database.prepare(`
        UPDATE runs SET status = ?, last_seq = ?, last_event_at = ?, ended_at = ? WHERE id = ?
      `).run(status, seq, at, endedAt, input.runId)
      return { id, runId: input.runId, seq, at, type, payload, checkpointId: input.checkpointId ?? null, permissionDecisionId: input.permissionDecisionId ?? null }
    })
    return transaction()
  }

  createCheckpoint(input: CreateCheckpointInput): CheckpointRecord {
    if (input.files.some((file) => file.path.length === 0 || file.blobHash.length === 0)) throw new Error('Checkpoint file metadata is invalid.')
    const createdAt = input.createdAt ?? Date.now()
    const files = input.files.slice(0, 10_000).map((file) => ({ path: file.path, blobHash: file.blobHash, existed: file.existed }))
    this.#database.prepare(`
      INSERT INTO checkpoints (id, run_id, created_at, files_json) VALUES (?, ?, ?, ?)
    `).run(input.id, input.runId, createdAt, JSON.stringify(files))
    return { id: input.id, runId: input.runId, createdAt, files }
  }

  /** Every checkpoint across all runs — used to decide which content-addressed blobs are
   *  still referenced before garbage collection (arreui §17.4 retention). */
  listCheckpoints(): readonly CheckpointRecord[] {
    return this.#database
      .prepare<[], CheckpointRow>('SELECT id, run_id, created_at, files_json FROM checkpoints')
      .all()
      .map(checkpointFromRow)
  }

  /** Called on database open: the process that owned these live runs is gone. */
  markActiveRunsInterrupted(now = Date.now()): number {
    const result = this.#database.prepare(`
      UPDATE runs SET status = 'interrupted', ended_at = COALESCE(ended_at, ?), last_event_at = COALESCE(last_event_at, ?)
      WHERE status IN ('starting', 'planning', 'running', 'paused', 'waiting')
    `).run(now, now)
    return result.changes
  }
}
