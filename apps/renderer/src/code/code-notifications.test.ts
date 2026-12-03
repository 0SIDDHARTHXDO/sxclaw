/**
 * Real unit tests for the FR-CODE-073 notification core — the rate-limit reducer
 * and the event→descriptor builders. No DOM, no store: pure functions only.
 */

import { describe, expect, it } from 'vitest'
import type { CodeTaskRun } from '@openassist/shared-contracts'
import {
  DEFAULT_NOTIFICATION_POLICY,
  agentDoneNotification,
  externalChangeNotification,
  modelUnreachableNotification,
  pushNotification,
  taskRunNotification,
  type CodeNotification,
  type NotificationPolicy
} from './code-notifications'

const POLICY: NotificationPolicy = { ttlMs: 1_000, maxVisible: 3, coalesceWindowMs: 500 }

function make(overrides: Partial<CodeNotification> & Pick<CodeNotification, 'dedupeKey' | 'at' | 'data'>): CodeNotification {
  return { id: overrides.dedupeKey + ':' + overrides.at, tone: 'info', coalescedCount: 0, ...overrides }
}

const taskData = (label: string): CodeNotification['data'] => ({ kind: 'task', label, state: 'passed', exitCode: 0, durationMs: 10 })
const agentData: CodeNotification['data'] = { kind: 'agent', outcome: 'completed', detail: 'done' }

describe('pushNotification', () => {
  it('appends distinct kinds as separate rows', () => {
    const first = make({ dedupeKey: 'task:1', at: 0, data: taskData('build') })
    const second = make({ dedupeKey: 'agent:1', at: 100, data: agentData })
    const out = pushNotification([first], second, 100, POLICY)
    expect(out).toHaveLength(2)
    expect(out.map((n) => n.dedupeKey)).toEqual(['task:1', 'agent:1'])
  })

  it('coalesces a repeat of the same identity into one row and bumps the counter', () => {
    const first = make({ dedupeKey: 'task:1', at: 0, data: taskData('build') })
    const repeat = make({ dedupeKey: 'task:1', at: 200, data: taskData('build') })
    const out = pushNotification([first], repeat, 200, POLICY)
    expect(out).toHaveLength(1)
    expect(out[0]?.coalescedCount).toBe(1)
    expect(out[0]?.at).toBe(200)
  })

  it('collapses a same-kind burst inside the window into a single updating row', () => {
    const first = make({ dedupeKey: 'task:1', at: 0, data: taskData('build') })
    const other = make({ dedupeKey: 'task:2', at: 300, data: taskData('test') })
    const out = pushNotification([first], other, 300, POLICY)
    expect(out).toHaveLength(1)
    expect(out[0]?.coalescedCount).toBe(1)
    expect(out[0]?.data).toEqual(taskData('test'))
  })

  it('keeps same-kind rows separate once the coalesce window has passed', () => {
    const first = make({ dedupeKey: 'task:1', at: 0, data: taskData('build') })
    const other = make({ dedupeKey: 'task:2', at: 600, data: taskData('test') })
    const out = pushNotification([first], other, 600, POLICY)
    expect(out).toHaveLength(2)
  })

  it('prunes expired rows before inserting', () => {
    const stale = make({ dedupeKey: 'agent:1', at: 0, data: agentData })
    const fresh = make({ dedupeKey: 'task:1', at: 2_000, data: taskData('build') })
    const out = pushNotification([stale], fresh, 2_000, POLICY)
    expect(out).toHaveLength(1)
    expect(out[0]?.dedupeKey).toBe('task:1')
  })

  it('caps the stack by evicting the oldest row', () => {
    const rows = [
      make({ dedupeKey: 'agent:1', at: 10, data: agentData }),
      make({ dedupeKey: 'model-unreachable', at: 20, data: { kind: 'model-unreachable', detail: 'x' } }),
      make({ dedupeKey: 'task:1', at: 30, data: taskData('a') })
    ]
    // now=600 keeps all three rows live (ttl 1000) yet puts the only same-kind
    // row (task:1 @30) past the 500ms coalesce window, so the incoming task is a
    // genuinely new row: it appends and the oldest (agent:1 @10) is evicted.
    const incoming = make({ dedupeKey: 'task:2', at: 600, data: taskData('b') })
    const out = pushNotification(rows, incoming, 600, POLICY)
    expect(out).toHaveLength(3)
    expect(out.map((n) => n.dedupeKey)).not.toContain('agent:1')
    expect(out.map((n) => n.dedupeKey)).toContain('task:2')
  })
})

describe('builders', () => {
  const baseRun: CodeTaskRun = {
    id: '11111111-1111-1111-1111-111111111111',
    taskId: 'build',
    label: 'npm run build',
    state: 'passed',
    exitCode: 0,
    startedAt: 0,
    durationMs: 1234
  }

  it('maps a passed run to a success toast keyed by run id', () => {
    const n = taskRunNotification(baseRun, 500, 'id-1')
    expect(n).not.toBeNull()
    expect(n?.tone).toBe('success')
    expect(n?.dedupeKey).toBe('task:11111111-1111-1111-1111-111111111111')
    expect(n?.data).toEqual({ kind: 'task', label: 'npm run build', state: 'passed', exitCode: 0, durationMs: 1234 })
  })

  it('maps a failed run to an error toast and a running run to null', () => {
    expect(taskRunNotification({ ...baseRun, state: 'failed', exitCode: 1 }, 0, 'x')?.tone).toBe('error')
    expect(taskRunNotification({ ...baseRun, state: 'running', exitCode: null }, 0, 'x')).toBeNull()
  })

  it('prefers the error message for a failed agent turn and the summary otherwise', () => {
    const failed = agentDoneNotification({ outcome: 'failed', turnId: 't1', summary: 's', errorMessage: 'boom' }, 0, 'x')
    expect(failed.tone).toBe('error')
    expect(failed.data).toEqual({ kind: 'agent', outcome: 'failed', detail: 'boom' })
    const ok = agentDoneNotification({ outcome: 'completed', turnId: 't2', summary: 'all good', errorMessage: null }, 0, 'y')
    expect(ok.tone).toBe('success')
    expect(ok.data).toEqual({ kind: 'agent', outcome: 'completed', detail: 'all good' })
  })

  it('builds a model-unreachable error toast with a stable dedupe key', () => {
    const n = modelUnreachableNotification('  offline  ', 0, 'z')
    expect(n.tone).toBe('error')
    expect(n.dedupeKey).toBe('model-unreachable')
    expect(n.data).toEqual({ kind: 'model-unreachable', detail: 'offline' })
  })

  it('builds an external-change info toast that carries the changed dir', () => {
    const n = externalChangeNotification('src', 42, 'e1')
    expect(n.tone).toBe('info')
    expect(n.dedupeKey).toBe('external-change')
    expect(n.data).toEqual({ kind: 'external-change', dir: 'src' })
  })

  it('folds a burst of external changes to different dirs into one ×N row', () => {
    // Constant dedupeKey → each further external change replaces the same row and
    // bumps the counter, so an outside build touching many dirs is one toast.
    const first = externalChangeNotification('src', 0, 'e1')
    const second = externalChangeNotification('dist', 50, 'e2')
    const out = pushNotification([first], second, 50, POLICY)
    expect(out).toHaveLength(1)
    expect(out[0]?.coalescedCount).toBe(1)
    expect(out[0]?.data).toEqual({ kind: 'external-change', dir: 'dist' })
  })

  it('ships a sane default policy', () => {
    expect(DEFAULT_NOTIFICATION_POLICY.maxVisible).toBeGreaterThan(0)
    expect(DEFAULT_NOTIFICATION_POLICY.ttlMs).toBeGreaterThan(DEFAULT_NOTIFICATION_POLICY.coalesceWindowMs)
  })
})
