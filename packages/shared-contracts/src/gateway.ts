import { z } from 'zod'
import { scheduleRunCorrelationSchema } from './run-ledger'

const idSchema = z.string().trim().min(1).max(120)
const timestampSchema = z.number().int().nonnegative()

export const scheduleKindSchema = z.enum(['cron', 'interval', 'once'])
export const scheduleOverlapPolicySchema = z.enum(['skip', 'queue'])
export const scheduleMissedRunPolicySchema = z.enum(['skip', 'catch_up'])
export const scheduleDeliveryKindSchema = z.enum(['app', 'channel'])
export const scheduleRunStatusSchema = z.enum([
  'queued',
  'running',
  'success',
  'failed',
  'cancelled',
  'timed_out',
  'skipped'
])

const scheduleObjectSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(64),
    kind: scheduleKindSchema,
    cronExpression: z.string().trim().min(1).max(120).nullable(),
    intervalMs: z.number().int().min(60_000).max(365 * 24 * 60 * 60 * 1_000).nullable(),
    runAt: timestampSchema.nullable(),
    timezone: z.string().trim().min(1).max(100),
    prompt: z.string().trim().min(1).max(50_000),
    model: z.string().trim().min(1).max(600).nullable(),
    deliveryKind: scheduleDeliveryKindSchema,
    deliveryTarget: z.string().trim().min(1).max(500).nullable(),
    enabled: z.boolean(),
    timeoutMs: z.number().int().min(60_000).max(30 * 60 * 1_000),
    retryCount: z.number().int().min(0).max(3),
    overlapPolicy: scheduleOverlapPolicySchema,
    missedRunPolicy: scheduleMissedRunPolicySchema,
    nextRunAt: timestampSchema.nullable(),
    lastRunAt: timestampSchema.nullable(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    revision: z.number().int().positive()
  })
  .strict()

const validateSchedule = (
  schedule: {
    kind: z.infer<typeof scheduleKindSchema>
    cronExpression: string | null
    intervalMs: number | null
    runAt: number | null
    deliveryKind: z.infer<typeof scheduleDeliveryKindSchema>
    deliveryTarget: string | null
  },
  context: z.RefinementCtx
): void => {
  if (schedule.kind === 'cron' && schedule.cronExpression === null) {
    context.addIssue({ code: 'custom', path: ['cronExpression'], message: 'Cron schedules require an expression' })
  }
  if (schedule.kind === 'interval' && schedule.intervalMs === null) {
    context.addIssue({ code: 'custom', path: ['intervalMs'], message: 'Interval schedules require an interval' })
  }
  if (schedule.kind === 'once' && schedule.runAt === null) {
    context.addIssue({ code: 'custom', path: ['runAt'], message: 'One-time schedules require a run time' })
  }
  if (schedule.deliveryKind === 'channel' && schedule.deliveryTarget === null) {
    context.addIssue({ code: 'custom', path: ['deliveryTarget'], message: 'Channel delivery requires a target' })
  }
}

export const scheduleSchema = scheduleObjectSchema.superRefine(validateSchedule)

const scheduleDraftObjectSchema = scheduleObjectSchema
  .omit({
    id: true,
    nextRunAt: true,
    lastRunAt: true,
    createdAt: true,
    updatedAt: true,
    revision: true
  })
  .extend({ enabled: z.boolean().default(true) })

export const scheduleDraftSchema = scheduleDraftObjectSchema.superRefine(validateSchedule)

export const scheduleUpdateSchema = z
  .object({
    id: idSchema,
    revision: z.number().int().positive(),
    patch: scheduleDraftObjectSchema.partial().refine((patch) => Object.keys(patch).length > 0, {
      message: 'At least one schedule field must be updated'
    })
  })
  .strict()

export const scheduleIdSchema = z.object({ id: idSchema }).strict()
export const scheduleCancelSchema = z.object({ runId: idSchema }).strict()

export const cronPreviewRequestSchema = z
  .object({
    cronExpression: z.string().trim().min(1).max(120),
    timezone: z.string().trim().min(1).max(100),
    after: timestampSchema.optional()
  })
  .strict()

export const cronValidationIssueSchema = z
  .object({
    code: z.enum(['INVALID_CRON_EXPRESSION', 'INVALID_TIMEZONE']),
    path: z.enum(['cronExpression', 'timezone']),
    message: z.string().min(1).max(2_000)
  })
  .strict()

export const cronPreviewSchema = z
  .object({
    expression: z.string().min(1).max(120),
    timezone: z.string().min(1).max(100),
    nextOccurrences: z.array(timestampSchema).length(5),
    daylightSavingBehavior: z
      .object({
        springForward: z.literal('advance_to_next_valid_local_time'),
        fallBack: z.literal('run_once_at_first_occurrence')
      })
      .strict()
  })
  .strict()

export const scheduleRunSchema = z
  .object({
    id: idSchema,
    scheduleId: idSchema,
    sessionId: idSchema.nullable(),
    gatewayExecutionId: idSchema.uuid().nullable(),
    ledgerRunId: idSchema.nullable(),
    status: scheduleRunStatusSchema,
    attempt: z.number().int().positive(),
    queuedAt: timestampSchema,
    startedAt: timestampSchema.nullable(),
    finishedAt: timestampSchema.nullable(),
    outputSummary: z.string().max(50_000).nullable(),
    error: z.string().max(10_000).nullable(),
    trigger: z.enum(['scheduled', 'manual', 'catch_up', 'heartbeat']),
    occurrenceAt: timestampSchema,
    cancellationRequested: z.boolean()
  })
  .strict()

export const heartbeatStateSchema = z
  .object({
    enabled: z.boolean(),
    intervalMs: z.literal(30 * 60 * 1_000),
    nextRunAt: timestampSchema.nullable(),
    lastRunAt: timestampSchema.nullable()
  })
  .strict()

export const channelLifecycleStateSchema = z.enum([
  'unconfigured',
  'connecting',
  'connected',
  'reconnecting',
  'revoked',
  'error',
  'stopped'
])

export const channelLifecycleSnapshotSchema = z
  .object({
    id: idSchema,
    kind: z.string().trim().min(1).max(120),
    label: z.string().trim().min(1).max(200),
    state: channelLifecycleStateSchema,
    connected: z.boolean(),
    revoked: z.boolean(),
    reconnectAttempt: z.number().int().nonnegative(),
    nextReconnectAt: timestampSchema.nullable(),
    lastError: z.string().max(2_000).nullable()
  })
  .strict()

export const channelControlSchema = z
  .object({
    channelId: idSchema
  })
  .strict()

export const gatewayStateSchema = z.enum(['starting', 'running', 'draining', 'stopped', 'crash_loop'])
export const gatewayHealthSchema = z
  .object({
    state: gatewayStateSchema,
    authenticated: z.boolean(),
    transport: z.literal('electron-message-port'),
    uptimeMs: z.number().int().nonnegative(),
    memoryBytes: z.number().int().nonnegative(),
    activeRuns: z.number().int().min(0).max(2),
    queuedRuns: z.number().int().nonnegative(),
    nextRunAt: timestampSchema.nullable(),
    lastError: z.string().max(2_000).nullable(),
    crashCountWindow: z.number().int().nonnegative(),
    channels: z.array(z.object({ id: idSchema, connected: z.boolean() }).strict())
  })
  .strict()

export const gatewayEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('health'), health: gatewayHealthSchema }).strict(),
  z.object({ type: z.literal('schedule_changed'), schedule: scheduleSchema }).strict(),
  z.object({ type: z.literal('schedule_deleted'), scheduleId: idSchema }).strict(),
  z.object({ type: z.literal('run_changed'), run: scheduleRunSchema }).strict(),
  z.object({ type: z.literal('heartbeat_changed'), heartbeat: heartbeatStateSchema }).strict(),
  z.object({ type: z.literal('channels_changed'), channels: z.array(channelLifecycleSnapshotSchema) }).strict()
])

const gatewayRequestIdSchema = z.string().uuid()
export const gatewayExecutionRequestCorrelationSchema = scheduleRunCorrelationSchema
  .omit({ ledgerRunId: true })
  .extend({ gatewayExecutionId: gatewayRequestIdSchema })
  .strict()
export const gatewayExecutionCorrelationSchema = scheduleRunCorrelationSchema
  .extend({ gatewayExecutionId: gatewayRequestIdSchema })
  .strict()
const gatewayAuthTokenSchema = z.string().regex(/^[a-f0-9]{64}$/)

export const gatewayHandshakeChallengeSchema = z
  .object({
    type: z.literal('gateway_handshake_challenge'),
    token: gatewayAuthTokenSchema
  })
  .strict()

export const gatewayHandshakeResponseSchema = z
  .object({
    type: z.literal('gateway_handshake_response'),
    proof: gatewayAuthTokenSchema
  })
  .strict()

export const gatewayCommandSchema = z.discriminatedUnion('command', [
  z.object({ command: z.literal('health') }).strict(),
  z.object({ command: z.literal('list_schedules') }).strict(),
  z.object({ command: z.literal('create_schedule'), input: scheduleDraftSchema }).strict(),
  z.object({ command: z.literal('update_schedule'), input: scheduleUpdateSchema }).strict(),
  z.object({ command: z.literal('delete_schedule'), input: scheduleIdSchema }).strict(),
  z.object({ command: z.literal('run_now'), input: scheduleIdSchema }).strict(),
  z.object({ command: z.literal('list_runs'), input: scheduleIdSchema }).strict(),
  z.object({ command: z.literal('cancel_run'), input: scheduleCancelSchema }).strict(),
  z.object({ command: z.literal('get_heartbeat') }).strict(),
  z.object({ command: z.literal('set_heartbeat_enabled'), enabled: z.boolean() }).strict(),
  z.object({ command: z.literal('list_channels') }).strict(),
  z.object({ command: z.literal('start_channel'), input: channelControlSchema }).strict(),
  z.object({ command: z.literal('stop_channel'), input: channelControlSchema }).strict(),
  z.object({ command: z.literal('restart_channel'), input: channelControlSchema }).strict(),
  z.object({ command: z.literal('drain'), timeoutMs: z.number().int().min(100).max(30_000) }).strict(),
  z.object({ command: z.literal('shutdown'), timeoutMs: z.number().int().min(100).max(30_000) }).strict()
])

export const gatewayRequestSchema = z
  .object({
    type: z.literal('gateway_request'),
    id: gatewayRequestIdSchema,
    command: gatewayCommandSchema
  })
  .strict()

export const gatewayResponseSchema = z
  .object({
    type: z.literal('gateway_response'),
    id: gatewayRequestIdSchema,
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: z.object({ code: z.string().min(1).max(120), message: z.string().min(1).max(2_000) }).strict().optional()
  })
  .strict()
  .superRefine((response, context) => {
    if (response.ok && response.error !== undefined) {
      context.addIssue({ code: 'custom', path: ['error'], message: 'Successful responses cannot contain an error' })
    }
    if (!response.ok && response.error === undefined) {
      context.addIssue({ code: 'custom', path: ['error'], message: 'Failed responses require an error' })
    }
  })

export const gatewayTransportEventSchema = z
  .object({
    type: z.literal('gateway_event'),
    event: gatewayEventSchema
  })
  .strict()

export const gatewayExecutionRequestSchema = z
  .object({
    type: z.literal('gateway_execution_request'),
    executionId: gatewayRequestIdSchema,
    correlation: gatewayExecutionRequestCorrelationSchema,
    schedule: scheduleSchema
  })
  .strict()

export const gatewayExecutionCancelSchema = z
  .object({
    type: z.literal('gateway_execution_cancel'),
    executionId: gatewayRequestIdSchema
  })
  .strict()

export const gatewayExecutionResultSchema = z
  .object({
    type: z.literal('gateway_execution_result'),
    executionId: gatewayRequestIdSchema,
    correlation: gatewayExecutionCorrelationSchema,
    ok: z.boolean(),
    data: z
      .object({
        sessionId: idSchema.optional(),
        ledgerRunId: idSchema.optional(),
        outputSummary: z.string().max(50_000).optional()
      })
      .strict()
      .optional(),
    error: z
      .object({
        code: z.string().min(1).max(120),
        message: z.string().min(1).max(10_000),
        ledgerRunId: idSchema.optional()
      })
      .strict()
      .optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.executionId !== result.correlation.gatewayExecutionId) {
      context.addIssue({ code: 'custom', path: ['correlation', 'gatewayExecutionId'], message: 'Execution correlation must match executionId' })
    }
    if (result.ok && result.error !== undefined) {
      context.addIssue({ code: 'custom', path: ['error'], message: 'Successful execution results cannot contain an error' })
    }
    if (!result.ok && result.error === undefined) {
      context.addIssue({ code: 'custom', path: ['error'], message: 'Failed execution results require an error' })
    }
  })

export const gatewayPortMessageSchema = z.union([
  gatewayHandshakeChallengeSchema,
  gatewayHandshakeResponseSchema,
  gatewayRequestSchema,
  gatewayResponseSchema,
  gatewayTransportEventSchema,
  gatewayExecutionRequestSchema,
  gatewayExecutionCancelSchema,
  gatewayExecutionResultSchema
])

const apiErrorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()
const result = <T extends z.ZodType>(schema: T) =>
  z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data: schema }).strict(),
    z.object({ ok: z.literal(false), error: apiErrorSchema }).strict()
  ])

export const gatewayHealthResultSchema = result(gatewayHealthSchema)
export const schedulesResultSchema = result(z.array(scheduleSchema))
export const scheduleResultSchema = result(scheduleSchema)
export const scheduleMutationResultSchema = result(z.object({ id: idSchema }).strict())
export const scheduleRunsResultSchema = result(z.array(scheduleRunSchema).max(50))
export const heartbeatResultSchema = result(heartbeatStateSchema)
export const channelsResultSchema = result(z.array(channelLifecycleSnapshotSchema))
export const channelControlResultSchema = result(channelLifecycleSnapshotSchema)
export const cronPreviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: cronPreviewSchema }).strict(),
  z.object({ ok: z.literal(false), error: cronValidationIssueSchema }).strict()
])

export type Schedule = z.infer<typeof scheduleSchema>
export type ScheduleDraft = z.infer<typeof scheduleDraftSchema>
export type ScheduleUpdate = z.infer<typeof scheduleUpdateSchema>
export type ScheduleId = z.infer<typeof scheduleIdSchema>
export type ScheduleCancel = z.infer<typeof scheduleCancelSchema>
export type CronPreviewRequest = z.infer<typeof cronPreviewRequestSchema>
export type CronPreview = z.infer<typeof cronPreviewSchema>
export type CronPreviewResult = z.infer<typeof cronPreviewResultSchema>
export type ScheduleRun = z.infer<typeof scheduleRunSchema>
export type HeartbeatState = z.infer<typeof heartbeatStateSchema>
export type ChannelLifecycleState = z.infer<typeof channelLifecycleStateSchema>
export type ChannelLifecycleSnapshot = z.infer<typeof channelLifecycleSnapshotSchema>
export type ChannelControl = z.infer<typeof channelControlSchema>
export type ChannelsResult = z.infer<typeof channelsResultSchema>
export type ChannelControlResult = z.infer<typeof channelControlResultSchema>
export type GatewayHealth = z.infer<typeof gatewayHealthSchema>
export type GatewayEvent = z.infer<typeof gatewayEventSchema>
export type GatewayHandshakeChallenge = z.infer<typeof gatewayHandshakeChallengeSchema>
export type GatewayHandshakeResponse = z.infer<typeof gatewayHandshakeResponseSchema>
export type GatewayCommand = z.infer<typeof gatewayCommandSchema>
export type GatewayRequest = z.infer<typeof gatewayRequestSchema>
export type GatewayResponse = z.infer<typeof gatewayResponseSchema>
export type GatewayTransportEvent = z.infer<typeof gatewayTransportEventSchema>
export type GatewayExecutionRequest = z.infer<typeof gatewayExecutionRequestSchema>
export type GatewayExecutionRequestCorrelation = z.infer<typeof gatewayExecutionRequestCorrelationSchema>
export type GatewayExecutionCorrelation = z.infer<typeof gatewayExecutionCorrelationSchema>
export type GatewayExecutionCancel = z.infer<typeof gatewayExecutionCancelSchema>
export type GatewayExecutionResult = z.infer<typeof gatewayExecutionResultSchema>
export type GatewayPortMessage = z.infer<typeof gatewayPortMessageSchema>
export type GatewayHealthResult = z.infer<typeof gatewayHealthResultSchema>
export type SchedulesResult = z.infer<typeof schedulesResultSchema>
export type ScheduleResult = z.infer<typeof scheduleResultSchema>
export type ScheduleMutationResult = z.infer<typeof scheduleMutationResultSchema>
export type ScheduleRunsResult = z.infer<typeof scheduleRunsResultSchema>
export type HeartbeatResult = z.infer<typeof heartbeatResultSchema>
