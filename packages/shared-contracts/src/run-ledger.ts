import { z } from 'zod'
import { executionModeSchema } from './sentinel/modes'
import { permissionModeSchema } from './sentinel/permission-modes'

/** Durable Run Ledger records (arreui §§26, 34–36). Payloads are summaries only; raw
 * prompts, credentials, tool arguments, and command output do not belong in this contract. */
export const runLedgerModeSchema = z.enum(['ask', 'plan', 'act', 'autopilot'])
export const runLedgerStatusSchema = z.enum([
  'starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted'
])
export const runLedgerOriginSchema = z.enum(['composer', 'automation', 'palette', 'code', 'computer-use', 'environment'])
export const runLedgerKindSchema = z.enum(['initial', 'retry', 'continue', 'duplicate'])
export const runLedgerPayloadSchema = z.record(z.string(), z.unknown())
/** Safe cross-process linkage for a scheduled execution. IDs are metadata only; prompts,
 * provider responses, credentials, and tool details are deliberately absent. */
export const scheduleRunCorrelationSchema = z.object({
  scheduleRunId: z.string().min(1).max(120),
  gatewayExecutionId: z.string().uuid(),
  ledgerRunId: z.string().min(1).max(120).nullable()
}).strict()
export const runLedgerPublishedEventSchema = z.object({
  runId: z.string().min(1).max(120),
  seq: z.number().int().positive(),
  type: z.string().min(1).max(96)
}).strict()

export const taskRecordSchema = z.object({
  id: z.string().min(1).max(120),
  workspaceId: z.string().min(1).max(120),
  title: z.string().min(1).max(240),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  archived: z.boolean()
}).strict()

export const runRecordSchema = z.object({
  id: z.string().min(1).max(120),
  taskId: z.string().min(1).max(120),
  workspaceId: z.string().min(1).max(120),
  mode: runLedgerModeSchema,
  // The real §17.1 execution mode, when the producer recorded one. `mode` stays the legacy
  // alias for rows written before this additive column existed (null), so the Ledger header
  // reads `executionMode` when present and falls back to `resolveExecutionMode(mode)`.
  executionMode: executionModeSchema.nullable().optional(),
  // The real §30.1 permission mode the user chose, when the producer recorded one. Null/absent
  // for rows written before this additive column, which read back as Ask.
  permissionMode: permissionModeSchema.nullable().optional(),
  modelId: z.string().max(240),
  profileId: z.string().max(240),
  origin: runLedgerOriginSchema,
  status: runLedgerStatusSchema,
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative().nullable(),
  parentRunId: z.string().min(1).max(120).nullable(),
  kind: runLedgerKindSchema,
  scheduleRunId: z.string().min(1).max(120).nullable(),
  gatewayExecutionId: z.string().uuid().nullable(),
  lastSeq: z.number().int().nonnegative(),
  lastEventAt: z.number().int().nonnegative().nullable()
}).strict()

export const runEventRecordSchema = z.object({
  id: z.string().min(1).max(120),
  runId: z.string().min(1).max(120),
  seq: z.number().int().positive(),
  at: z.number().int().nonnegative(),
  type: z.string().min(1).max(96),
  payload: runLedgerPayloadSchema,
  checkpointId: z.string().min(1).max(120).nullable(),
  permissionDecisionId: z.string().min(1).max(120).nullable()
}).strict()

export const checkpointFileRecordSchema = z.object({
  path: z.string().min(1).max(4_096),
  blobHash: z.string().min(1).max(256),
  existed: z.boolean()
}).strict()

export const checkpointRecordSchema = z.object({
  id: z.string().min(1).max(120),
  runId: z.string().min(1).max(120),
  createdAt: z.number().int().nonnegative(),
  files: z.array(checkpointFileRecordSchema).max(10_000)
}).strict()

export const runDetailSchema = z.object({
  run: runRecordSchema,
  events: z.array(runEventRecordSchema).max(100_000),
  checkpoints: z.array(checkpointRecordSchema).max(10_000),
  availableActions: z.array(z.enum(['retry', 'continue', 'duplicate'])).max(3).optional()
}).strict()

export const runTasksListInputSchema = z.object({
  workspaceId: z.string().min(1).max(120).optional(),
  includeArchived: z.boolean().optional()
}).strict()

export const runListInputSchema = z.object({
  workspaceId: z.string().min(1).max(120).optional(),
  taskId: z.string().min(1).max(120).optional(),
  statuses: z.array(runLedgerStatusSchema).max(9).optional(),
  limit: z.number().int().min(1).max(500).optional()
}).strict()

export const runIdInputSchema = z.object({ id: z.string().min(1).max(120) }).strict()
/** Actions re-enter an existing service, never manufacture an execution record. */
export const runActionInputSchema = z.discriminatedUnion('action', [
  z.object({ runId: z.string().min(1).max(120), action: z.literal('retry') }).strict(),
  z.object({ runId: z.string().min(1).max(120), action: z.literal('duplicate') }).strict(),
  z.object({ runId: z.string().min(1).max(120), action: z.literal('continue'), message: z.string().trim().min(1).max(100_000) }).strict()
])
export const runActionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    runId: z.string().uuid(), taskId: z.string().uuid(), sessionId: z.string().uuid(),
    turnId: z.string().uuid(), parentRunId: z.string().min(1).max(120),
    kind: z.enum(['retry', 'continue', 'duplicate'])
  }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({
    code: z.string().min(1), message: z.string().min(1),
    reason: z.enum(['invalid', 'unavailable', 'busy', 'workspace', 'execution']),
    next: z.string().min(1)
  }).strict() }).strict()
])
export type RunActionInput = z.infer<typeof runActionInputSchema>
export type RunActionResult = z.infer<typeof runActionResultSchema>
const checkpointPathSchema = z.string().min(1).max(4_096)
export const checkpointReviewInputSchema = z.object({
  runId: z.string().min(1).max(120),
  checkpointId: z.string().min(1).max(120),
  paths: z.array(checkpointPathSchema).max(10_000).optional()
}).strict()
export const checkpointReviewFileSchema = z.object({
  path: checkpointPathSchema,
  currentExists: z.boolean(),
  currentHash: z.string().length(64).regex(/^[a-f0-9]+$/).nullable(),
  restoreExists: z.boolean(),
  restoreHash: z.string().length(64).regex(/^[a-f0-9]+$/).nullable()
}).strict()
export const checkpointReviewSchema = z.object({
  runId: z.string().min(1).max(120),
  checkpointId: z.string().min(1).max(120),
  reviewToken: z.string().uuid(),
  expiresAt: z.number().int().positive(),
  files: z.array(checkpointReviewFileSchema).max(10_000)
}).strict()
export const checkpointReviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: checkpointReviewSchema }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])
export const checkpointRevertInputSchema = z.object({
  runId: z.string().min(1).max(120),
  checkpointId: z.string().min(1).max(120),
  reviewToken: z.string().uuid(),
  paths: z.array(checkpointPathSchema).min(1).max(10_000)
}).strict()
export const checkpointRevertResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ runId: z.string(), checkpointId: z.string(), paths: z.array(z.string()).max(10_000) }).strict() }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])
export const runExportInputSchema = z.object({
  runId: z.string().min(1).max(120),
  format: z.enum(['json', 'markdown'])
}).strict()
export const runExportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ path: z.string().min(1), format: z.enum(['json', 'markdown']) }).strict() }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])

export const runTasksResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(taskRecordSchema).max(10_000) }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])
export const runTaskRenameInputSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().trim().min(1).max(200)
}).strict()
export const runTaskResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: taskRecordSchema }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])
export const runTaskArchiveInputSchema = z.object({
  id: z.string().min(1).max(120),
  archived: z.boolean()
}).strict()
export const runTaskDeleteInputSchema = z.object({
  id: z.string().min(1).max(120),
  expectedTitle: z.string().trim().min(1).max(200)
}).strict()
export const runListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(runRecordSchema).max(500) }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])
export const runDetailResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: runDetailSchema }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }) })
])

export type RunLedgerMode = z.infer<typeof runLedgerModeSchema>
export type TaskRecord = z.infer<typeof taskRecordSchema>
export type RunRecord = z.infer<typeof runRecordSchema>
export type ScheduleRunCorrelation = z.infer<typeof scheduleRunCorrelationSchema>
export type RunEventRecord = z.infer<typeof runEventRecordSchema>
export type CheckpointRecord = z.infer<typeof checkpointRecordSchema>
export type RunDetail = z.infer<typeof runDetailSchema>
export type RunLedgerPublishedEvent = z.infer<typeof runLedgerPublishedEventSchema>
export type RunTasksListInput = z.infer<typeof runTasksListInputSchema>
export type RunListInput = z.infer<typeof runListInputSchema>
export type RunIdInput = z.infer<typeof runIdInputSchema>
export type CheckpointReviewInput = z.infer<typeof checkpointReviewInputSchema>
export type CheckpointReviewFile = z.infer<typeof checkpointReviewFileSchema>
export type CheckpointReview = z.infer<typeof checkpointReviewSchema>
export type CheckpointReviewResult = z.infer<typeof checkpointReviewResultSchema>
export type CheckpointRevertInput = z.infer<typeof checkpointRevertInputSchema>
export type CheckpointRevertResult = z.infer<typeof checkpointRevertResultSchema>
export type RunExportInput = z.infer<typeof runExportInputSchema>
export type RunExportResult = z.infer<typeof runExportResultSchema>
export type RunTasksResult = z.infer<typeof runTasksResultSchema>
export type RunTaskRenameInput = z.infer<typeof runTaskRenameInputSchema>
export type RunTaskArchiveInput = z.infer<typeof runTaskArchiveInputSchema>
export type RunTaskDeleteInput = z.infer<typeof runTaskDeleteInputSchema>
export type RunTaskResult = z.infer<typeof runTaskResultSchema>
export type RunListResult = z.infer<typeof runListResultSchema>
export type RunDetailResult = z.infer<typeof runDetailResultSchema>
