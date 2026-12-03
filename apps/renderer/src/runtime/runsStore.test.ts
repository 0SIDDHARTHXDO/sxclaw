import { describe, expect, it } from 'vitest'
import {
  applyEvent, applyEvents, emptyRunStore, getRun, getStep, getAction, runProgress, runCoreState,
  completedStepCount, actionMark, formatRunDuration, elapsedMs, activeStepNumber, runStatusLine,
  isRunTerminal, scrubberTicks, accessLedger, type RunStore,
} from './runsStore'
import { eventAnimates, isTerminalEvent, type AgentEvent } from './events'

// Deterministic clock: events carry ISO `at`; the store parses them (never calls Date.now).
const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()

// A tiny event builder that auto-assigns seq (0-based) and `at` (1s apart from T0).
type RawEvent = { type: AgentEvent['type']; [k: string]: unknown }
function feed(partials: RawEvent[], startSeq = 0): RunStore {
  const base = { runId: 'r1', taskId: 't1', workspaceId: 'w1' }
  const events = partials.map((p, i) => ({ ...base, seq: startSeq + i, at: iso(T0 + (startSeq + i) * 1000), ...p }) as unknown as AgentEvent)
  return applyEvents(emptyRunStore(), events)
}

// A representative happy-path run reused by several tests.
function happyRun(): RunStore {
  return feed([
    { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
    { type: 'plan.proposed', steps: [
      { stepId: 's1', title: 'Scan folder', rationale: 'find files' },
      { stepId: 's2', title: 'Sort files', rationale: 'organise' },
    ] },
    { type: 'step.started', stepId: 's1', index: 0, total: 2 },
    { type: 'action.started', actionId: 'a1', stepId: 's1', kind: 'read', target: { label: 'Reports', path: '/Reports' }, residency: 'local', destructive: false },
    { type: 'action.completed', actionId: 'a1', durationMs: 1200 },
    { type: 'action.started', actionId: 'a2', stepId: 's1', kind: 'write', target: { label: 'invoice.pdf', path: '/Invoices/invoice.pdf' }, residency: 'local', destructive: true },
    { type: 'action.committed', actionId: 'a2' },
    { type: 'action.completed', actionId: 'a2', durationMs: 800, screenshotId: 'sc2' },
    { type: 'checkpoint.created', checkpointId: 'cp1', stepId: 's1', filesChanged: 2 },
    { type: 'step.completed', stepId: 's1', status: 'done' },
    { type: 'step.started', stepId: 's2', index: 1, total: 2 },
    { type: 'run.completed', outputs: [{ outputId: 'o1', kind: 'file', label: 'out.pdf', path: '/out.pdf' }], summary: 'Done' },
  ])
}
describe('§16.3 runs store projection', () => {
  it('projects a run, its steps and its actions into the normalised store', () => {
    const store = happyRun()
    const run = getRun(store, 'r1')!
    expect(run.mode).toBe('act')
    expect(run.modelId).toBe('m1')
    expect(run.stepIds).toEqual(['s1', 's2'])
    expect(getStep(store, 's1')!.actionIds).toEqual(['a1', 'a2'])
    expect(getAction(store, 'a2')!.committed).toBe(true)
    expect(getStep(store, 's1')!.checkpointId).toBe('cp1')
    expect(store.runOrder).toEqual(['r1'])
  })

  it('assigns step index/total from the plan order', () => {
    const store = happyRun()
    expect(getStep(store, 's1')).toMatchObject({ index: 0, total: 2 })
    expect(getStep(store, 's2')).toMatchObject({ index: 1, total: 2 })
  })

  it('is idempotent: re-applying an already-seen seq is a no-op', () => {
    const store = happyRun()
    const dup: AgentEvent = { runId: 'r1', taskId: 't1', workspaceId: 'w1', seq: 2, at: iso(T0), type: 'step.started', stepId: 's1', index: 0, total: 2 }
    expect(applyEvent(store, dup)).toBe(store)
  })

  it('holds a forward gap and records needsReplayFrom', () => {
    const store = feed([{ type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' }])
    const future: AgentEvent = { runId: 'r1', taskId: 't1', workspaceId: 'w1', seq: 5, at: iso(T0 + 5000), type: 'step.started', stepId: 's1', index: 0, total: 1 }
    const after = applyEvent(store, future)
    expect(getRun(after, 'r1')!.needsReplayFrom).toBe(1)
    expect(getStep(after, 's1')).toBeUndefined()
  })

  it('maps run status to the Core state', () => {
    expect(runCoreState(getRun(happyRun(), 'r1')!)).toBe('completed')
    const failed = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'run.failed', error: { code: 'E', title: 'x', body: 'y', retryable: true } },
    ])
    expect(runCoreState(getRun(failed, 'r1')!)).toBe('error')
  })

  it('advances progress as steps complete', () => {
    const store = happyRun()
    const run = getRun(store, 'r1')!
    expect(completedStepCount(store, run)).toBe(1)
    expect(runProgress(store, run)).toBe(0.5)
  })
  it('drives the approval waiting/resolved cycle', () => {
    const store = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'Send email' }] },
      { type: 'step.started', stepId: 's1', index: 0, total: 1 },
      { type: 'approval.requested', approvalId: 'ap1', stepId: 's1', actionClass: 'email.send', title: 'Send to 14', reason: 'weekly', payload: {}, reversible: false, residency: 'cloud', relaxable: false },
    ])
    let run = getRun(store, 'r1')!
    expect(run.status).toBe('waiting')
    expect(run.pendingApprovalId).toBe('ap1')
    expect(getStep(store, 's1')!.status).toBe('waiting')
    const resolved = applyEvent(store, { runId: 'r1', taskId: 't1', workspaceId: 'w1', seq: 4, at: iso(T0 + 4000), type: 'approval.resolved', approvalId: 'ap1', decision: 'approved' })
    run = getRun(resolved, 'r1')!
    expect(run.status).toBe('running')
    expect(run.pendingApprovalId).toBeUndefined()
    expect(getStep(resolved, 's1')!.status).toBe('active')
    expect(resolved.approvals['ap1']!.decision).toBe('approved')
  })

  it('accumulates custody and egress', () => {
    const store = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'custody.changed', custody: 'agent', displayIds: ['d1'] },
      { type: 'egress', bytes: 1000, destination: 'api' },
      { type: 'egress', bytes: 500, destination: 'api' },
    ])
    const run = getRun(store, 'r1')!
    expect(run.custody).toBe('agent')
    expect(run.egressBytes).toBe(1500)
  })

  it('reconciles a replan: changed steps go replanned, new steps pending', () => {
    const store = feed([
      { type: 'run.started', mode: 'plan', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B' }] },
      { type: 'plan.updated', reason: 'user steer', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B revised' }, { stepId: 's3', title: 'C' }] },
    ])
    expect(getRun(store, 'r1')!.stepIds).toEqual(['s1', 's2', 's3'])
    expect(getStep(store, 's2')).toMatchObject({ title: 'B revised', status: 'replanned', revisedFrom: 'B' })
    expect(getStep(store, 's3')!.status).toBe('pending')
    expect(getStep(store, 's1')!.status).toBe('pending')
  })

  it('formats durations and freezes elapsed at the last event once terminal', () => {
    expect(formatRunDuration(0)).toBe('0s')
    expect(formatRunDuration(45_000)).toBe('45s')
    expect(formatRunDuration(74_000)).toBe('1m 14s')
    expect(formatRunDuration(3_720_000)).toBe('1h 2m')
    const store = happyRun()
    const run = getRun(store, 'r1')!
    expect(isRunTerminal(run)).toBe(true)
    expect(elapsedMs(run, T0 + 9_999_999)).toBe(11_000)
  })

  it('builds the run header status line for a live run', () => {
    const store = feed([
      { type: 'run.started', mode: 'act', modelId: 'm1', profileId: 'p1', origin: 'composer' },
      { type: 'plan.proposed', steps: [{ stepId: 's1', title: 'A' }, { stepId: 's2', title: 'B' }, { stepId: 's3', title: 'C' }] },
      { type: 'step.started', stepId: 's2', index: 1, total: 3 },
    ])
    const run = getRun(store, 'r1')!
    expect(activeStepNumber(store, run)).toEqual({ index: 2, total: 3 })
    expect(runStatusLine(store, run, run.startedAtMs + 134_000, 'Llama 3.1 8B, on-device')).toBe('Step 2 of 3 · 2m 14s · Act · Llama 3.1 8B, on-device')
  })

  it('produces scrubber ticks and marks the final action of a completed run seal', () => {
    const ticks = scrubberTicks(happyRun(), 'r1')
    expect(ticks.some((t) => t.kind === 'checkpoint')).toBe(true)
    expect(ticks.some((t) => t.kind === 'step' && t.stepIndex === 0)).toBe(true)
    const a2 = ticks.find((t) => t.id === 'a2')!
    expect(a2.tone).toBe('seal')
    expect(actionMark(getAction(happyRun(), 'a2')!)).toBe('strike')
    expect(actionMark(getAction(happyRun(), 'a1')!)).toBe('dot')
  })

  it('groups the access ledger and always includes off-device (even when empty)', () => {
    const led = accessLedger(happyRun(), 'r1')
    expect(led.filesRead.map((i) => i.label)).toEqual(['/Reports'])
    expect(led.filesWritten.map((i) => i.label)).toEqual(['/Invoices/invoice.pdf'])
    expect(led.dataSentOffDevice).toEqual([])
  })
})

describe('§16.3 event helpers', () => {
  it('eventAnimates only within the 2s catch-up window', () => {
    expect(eventAnimates(T0, T0 + 1000)).toBe(true)
    expect(eventAnimates(T0, T0 + 3000)).toBe(false)
  })
  it('flags terminal events', () => {
    expect(isTerminalEvent({ runId: 'r1', taskId: 't1', workspaceId: 'w1', seq: 0, at: iso(T0), type: 'run.completed', outputs: [], summary: '' })).toBe(true)
    expect(isTerminalEvent({ runId: 'r1', taskId: 't1', workspaceId: 'w1', seq: 0, at: iso(T0), type: 'step.started', stepId: 's', index: 0, total: 1 })).toBe(false)
  })
})
