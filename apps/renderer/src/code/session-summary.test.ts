import { describe, expect, it } from 'vitest'
import type { CodeAgentAuditEvent } from '@openassist/shared-contracts'
import { formatDuration, summarizeAudit } from './session-summary'

const HASH = '0'.repeat(64)

/** Build an audit row with only the fields the summary reads mattering. */
function event(seq: number, type: string, at: number): CodeAgentAuditEvent {
  return {
    id: `e${seq}`,
    seq,
    turnId: 't1',
    type,
    summary: `${type} #${seq}`,
    hash: HASH,
    prevHash: HASH,
    at
  }
}

describe('summarizeAudit', () => {
  it('returns an all-zero summary with null bounds for an empty trail', () => {
    const summary = summarizeAudit([])
    expect(summary.total).toBe(0)
    expect(summary.turns).toBe(0)
    expect(summary.firstAt).toBeNull()
    expect(summary.lastAt).toBeNull()
    expect(summary.durationMs).toBeNull()
  })

  it('counts each known audit type into its own bucket', () => {
    const events = [
      event(1, 'turn.start', 1_000),
      event(2, 'patch.proposed', 2_000),
      event(3, 'patch.proposed', 2_500),
      event(4, 'task.run', 3_000),
      event(5, 'verify.result', 4_000),
      event(6, 'browser_verify.result', 4_500),
      event(7, 'approval.requested', 5_000),
      event(8, 'approval.decided', 5_500),
      event(9, 'permission.denied', 6_000),
      event(10, 'turn.done', 7_000)
    ]
    const summary = summarizeAudit(events)
    expect(summary.turnsStarted).toBe(1)
    expect(summary.turns).toBe(1)
    expect(summary.patchesProposed).toBe(2)
    expect(summary.tasksRun).toBe(1)
    // verify.result + browser_verify.result are combined.
    expect(summary.verifications).toBe(2)
    expect(summary.approvalsRequested).toBe(1)
    expect(summary.approvalsDecided).toBe(1)
    expect(summary.permissionDenials).toBe(1)
    expect(summary.other).toBe(0)
    expect(summary.total).toBe(10)
  })

  it('routes unknown types to `other` so total always equals the row count', () => {
    const events = [event(1, 'turn.start', 100), event(2, 'mystery.future', 200)]
    const summary = summarizeAudit(events)
    expect(summary.other).toBe(1)
    expect(summary.total).toBe(2)
  })

  it('derives the wall-clock span from the min/max finite timestamp regardless of order', () => {
    const events = [event(3, 'turn.done', 9_000), event(1, 'turn.start', 1_000), event(2, 'task.run', 4_000)]
    const summary = summarizeAudit(events)
    expect(summary.firstAt).toBe(1_000)
    expect(summary.lastAt).toBe(9_000)
    expect(summary.durationMs).toBe(8_000)
  })

  it('never parses verification text — it only counts the rows', () => {
    // Both summaries read like failures/passes; the roll-up must not infer either.
    const events = [
      { ...event(1, 'verify.result', 1_000), summary: 'FAILED: 2 tests' },
      { ...event(2, 'verify.result', 2_000), summary: 'passed: all green' }
    ]
    const summary = summarizeAudit(events)
    expect(summary.verifications).toBe(2)
  })
})

describe('formatDuration', () => {
  it('returns the unknown label for null or negative input', () => {
    expect(formatDuration(null, '—')).toBe('—')
    expect(formatDuration(-5, '—')).toBe('—')
  })

  it('formats sub-second, seconds, minutes, and hours with two units max', () => {
    expect(formatDuration(400, '—')).toBe('<1s')
    expect(formatDuration(45_000, '—')).toBe('45s')
    expect(formatDuration(192_000, '—')).toBe('3m 12s')
    expect(formatDuration(180_000, '—')).toBe('3m')
    expect(formatDuration(7_500_000, '—')).toBe('2h 5m')
    expect(formatDuration(7_200_000, '—')).toBe('2h')
  })
})
