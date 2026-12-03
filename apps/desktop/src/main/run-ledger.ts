import { createHash } from 'node:crypto'
import type { OpenAssistDatabase } from '@openassist/database'
import type { RunExecutionMode, RunMode, RunOrigin, RunPermissionMode } from '@openassist/database'

export interface RunLedgerPublishedEvent {
  readonly runId: string
  readonly seq: number
  readonly type: string
}

const subscribers = new Set<(event: RunLedgerPublishedEvent) => void>()

export const subscribeRunLedger = (listener: (event: RunLedgerPublishedEvent) => void): (() => void) => {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

const publish = (event: RunLedgerPublishedEvent): void => {
  for (const listener of subscribers) {
    try { listener(event) } catch { /* observers cannot break a producer */ }
  }
}

/** Stable, non-path workspace identity used by the local Run Ledger. */
export const ledgerWorkspaceId = (workspacePath: string | null | undefined): string =>
  `workspace-${createHash('sha256').update(workspacePath ?? 'local').digest('hex').slice(0, 24)}`

export interface BeginLedgerRunInput {
  readonly runId: string
  readonly workspaceId: string
  /** A generic label only. Raw prompts, task text, and credentials must not enter the ledger. */
  readonly taskTitle: string
  readonly mode: RunMode
  /** The real §17.1 execution mode when the producer knows it; omitted for legacy callers. */
  readonly executionMode?: RunExecutionMode
  /** The real §30.1 permission mode when the producer knows it; omitted for legacy callers. */
  readonly permissionMode?: RunPermissionMode
  readonly modelId: string
  readonly profileId: string
  readonly origin: RunOrigin
  readonly scheduleRunId?: string | null
  readonly gatewayExecutionId?: string | null
  readonly startedAt?: number
}

/**
 * Starts a durable producer run and writes its first event. This is deliberately
 * main-process only; the renderer remains a read-only projection of the ledger.
 */
export const beginLedgerRun = (database: OpenAssistDatabase, input: BeginLedgerRunInput): boolean => {
  try {
    const startedAt = input.startedAt ?? Date.now()
    const task = database.runs.createTask({
      workspaceId: input.workspaceId,
      title: input.taskTitle,
      now: startedAt
    })
    database.runs.createRun({
      id: input.runId,
      taskId: task.id,
      workspaceId: task.workspaceId,
      mode: input.mode,
      ...(input.executionMode === undefined ? {} : { executionMode: input.executionMode }),
      ...(input.permissionMode === undefined ? {} : { permissionMode: input.permissionMode }),
      modelId: input.modelId,
      profileId: input.profileId,
      origin: input.origin,
      ...(input.scheduleRunId === undefined ? {} : { scheduleRunId: input.scheduleRunId }),
      ...(input.gatewayExecutionId === undefined ? {} : { gatewayExecutionId: input.gatewayExecutionId }),
      startedAt
    })
    const event = database.runs.appendEvent({
      runId: input.runId,
      type: 'run.started',
      at: startedAt,
      payload: { mode: input.mode, profile: input.profileId }
    })
    publish({ runId: event.runId, seq: event.seq, type: event.type })
    return true
  } catch {
    // Observability must not make a real provider/runtime execution fail.
    return false
  }
}

/** Append bounded summary metadata without making ledger persistence a runtime dependency. */
export const appendLedgerEvent = (
  database: OpenAssistDatabase,
  runId: string,
  type: string,
  payload: Record<string, unknown> = {},
  at = Date.now(),
  permissionDecisionId: string | null = null
): boolean => {
  try {
    const event = database.runs.appendEvent({ runId, type, payload, at, permissionDecisionId })
    publish({ runId: event.runId, seq: event.seq, type: event.type })
    return true
  } catch {
    return false
  }
}
