import { describe, expect, it } from 'vitest'
import {
  runActionInputSchema,
  runActionResultSchema,
  runDetailResultSchema,
  runListInputSchema,
  runLedgerPayloadSchema,
  runRecordSchema,
  scheduleRunCorrelationSchema,
  runTasksListInputSchema,
  runTaskRenameInputSchema,
  runTaskArchiveInputSchema,
  runTaskDeleteInputSchema
} from './run-ledger'

describe('run ledger contracts', () => {
  it('validates run actions without allowing source overrides or unbounded continuation text', () => {
    expect(runActionInputSchema.parse({ action: 'continue', runId: 'run', message: '  Next step  ' })).toEqual({ action: 'continue', runId: 'run', message: 'Next step' })
    expect(runActionInputSchema.safeParse({ action: 'continue', runId: 'run', message: '' }).success).toBe(false)
    expect(runActionInputSchema.safeParse({ action: 'continue', runId: 'run', message: 'x'.repeat(100_001) }).success).toBe(false)
    expect(runActionInputSchema.safeParse({ action: 'retry', runId: 'run', providerId: 'override' }).success).toBe(false)
    expect(runActionInputSchema.safeParse({ action: 'duplicate', runId: 'run', message: 'replacement' }).success).toBe(false)
    expect(runActionResultSchema.safeParse({ ok: false, error: { code: 'E-RUN-ACTION-UNAVAILABLE', reason: 'unavailable', message: 'No source.', next: 'Start a new chat.' } }).success).toBe(true)
  })

  it('accepts a bounded read request and the interrupted status', () => {
    expect(runListInputSchema.parse({ statuses: ['running', 'interrupted'], limit: 50 })).toEqual({
      statuses: ['running', 'interrupted'], limit: 50
    })
    expect(runTasksListInputSchema.parse({})).toEqual({})
    expect(runRecordSchema.parse({
      id: 'run-1', taskId: 'task-1', workspaceId: 'workspace-1', mode: 'ask', modelId: 'model',
      profileId: 'chat', origin: 'composer', status: 'interrupted', startedAt: 1, endedAt: 2,
      parentRunId: null, kind: 'initial', scheduleRunId: null, gatewayExecutionId: null,
      lastSeq: 1, lastEventAt: 2
    }).status).toBe('interrupted')
  })

  it('links scheduler, gateway, and ledger IDs without admitting prompt content', () => {
    const correlation = scheduleRunCorrelationSchema.parse({
      scheduleRunId: 'schedule-run-1',
      gatewayExecutionId: '11111111-1111-4111-8111-111111111111',
      ledgerRunId: 'ledger-run-1'
    })
    expect(correlation).toEqual({
      scheduleRunId: 'schedule-run-1',
      gatewayExecutionId: '11111111-1111-4111-8111-111111111111',
      ledgerRunId: 'ledger-run-1'
    })
    expect(scheduleRunCorrelationSchema.safeParse({ ...correlation, prompt: 'do not persist' }).success).toBe(false)
  })

  it('keeps the payload contract object-shaped and detail responses bounded', () => {
    expect(runLedgerPayloadSchema.safeParse({ summary: 'done' }).success).toBe(true)
    expect(runLedgerPayloadSchema.safeParse(['raw output']).success).toBe(false)
    expect(runDetailResultSchema.safeParse({ ok: false, error: { code: 'E-RUN', message: 'missing' } }).success).toBe(true)
  })

  it('carries the optional §17.1 execution mode without breaking legacy run records', () => {
    const base = {
      id: 'run-1', taskId: 'task-1', workspaceId: 'workspace-1', mode: 'act', modelId: 'model',
      profileId: 'chat', origin: 'composer', status: 'running', startedAt: 1, endedAt: null,
      parentRunId: null, kind: 'initial', scheduleRunId: null, gatewayExecutionId: null,
      lastSeq: 0, lastEventAt: null
    }
    expect(runRecordSchema.parse({ ...base, executionMode: 'code' }).executionMode).toBe('code')
    expect(runRecordSchema.parse({ ...base, executionMode: null }).executionMode).toBeNull()
    expect(runRecordSchema.parse({ ...base, permissionMode: 'read-only' }).permissionMode).toBe('read-only')
    expect(runRecordSchema.parse({ ...base, permissionMode: null }).permissionMode).toBeNull()
    expect(runRecordSchema.safeParse({ ...base, permissionMode: 'bogus' }).success).toBe(false)
    // A row written before the additive column existed omits the field entirely.
    expect(runRecordSchema.parse(base).executionMode).toBeUndefined()
    expect(runRecordSchema.safeParse({ ...base, executionMode: 'act' }).success).toBe(false)
  })

  it('validates a task rename request strictly', () => {
    expect(runTaskRenameInputSchema.safeParse({ id: 't1', title: 'Name' }).success).toBe(true)
    expect(runTaskRenameInputSchema.safeParse({ id: 't1', title: '   ' }).success).toBe(false)
    expect(runTaskRenameInputSchema.safeParse({ id: '', title: 'x' }).success).toBe(false)
    expect(runTaskRenameInputSchema.safeParse({ id: 't1', title: 'x', extra: 1 }).success).toBe(false)
  })

  it('validates a task archive request strictly', () => {
    expect(runTaskArchiveInputSchema.safeParse({ id: 't1', archived: true }).success).toBe(true)
    expect(runTaskArchiveInputSchema.safeParse({ id: 't1', archived: 'yes' }).success).toBe(false)
    expect(runTaskArchiveInputSchema.safeParse({ id: 't1' }).success).toBe(false)
    expect(runTaskArchiveInputSchema.safeParse({ id: 't1', archived: true, extra: 1 }).success).toBe(false)
  })

  it('requires an exact expected title to delete a task', () => {
    expect(runTaskDeleteInputSchema.safeParse({ id: 't1', expectedTitle: 'Work' }).success).toBe(true)
    expect(runTaskDeleteInputSchema.safeParse({ id: 't1', expectedTitle: '   ' }).success).toBe(false)
    expect(runTaskDeleteInputSchema.safeParse({ id: 't1' }).success).toBe(false)
    expect(runTaskDeleteInputSchema.safeParse({ id: 't1', expectedTitle: 'x', extra: 1 }).success).toBe(false)
  })
})
