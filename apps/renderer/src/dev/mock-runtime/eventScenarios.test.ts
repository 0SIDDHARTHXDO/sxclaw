// Timed-event mock scenario tests (PRD §16.5 / §16.3). Pure logic (renderer node vitest env): each
// scripted stream is fed through the real runsStore projection so it stays contract-accurate — the
// same events the real IPC path would carry. No DOM, no Date.now.
import { describe, expect, it } from 'vitest'
import {
  applyEvents, emptyRunStore, getRun, isRunTerminal, runApprovals, runSteps, stepActions,
  type AgentEvent, type RunState, type RunStore,
} from '../../runtime'
import { SCENARIO_IDS, buildAllEventScenarios, buildEventScenario, scenarioRunId, type ScenarioId } from './eventScenarios'

const NOW = 1_700_000_000_000
function project(id: ScenarioId, start = NOW): { events: AgentEvent[]; store: RunStore; run: RunState } {
  const events = buildEventScenario(id, start)
  const store = applyEvents(emptyRunStore(), events)
  return { events, store, run: getRun(store, scenarioRunId(id))! }
}
const actionCount = (store: RunStore, run: RunState): number =>
  runSteps(store, run).reduce((n, s) => n + stepActions(store, s).length, 0)
const eventTypes = (events: AgentEvent[]): Set<string> => new Set(events.map((e) => e.type))

describe('§16.5 scripted event streams — contract shape', () => {
  it('covers exactly the seven scenarios', () => {
    expect(SCENARIO_IDS).toHaveLength(7)
    expect(Object.keys(buildAllEventScenarios(NOW)).sort()).toEqual([...SCENARIO_IDS].sort())
  })

  it('every stream is seq-contiguous, single-run, and monotonic in time', () => {
    for (const id of SCENARIO_IDS) {
      const { events, run } = project(id)
      expect(events.length).toBeGreaterThan(0)
      events.forEach((e, i) => {
        expect(e.seq).toBe(i)                       // contiguous 0..n-1 (§16.3 rule 1)
        expect(e.runId).toBe(scenarioRunId(id))     // one run per scenario
        if (i > 0) expect(Date.parse(e.at)).toBeGreaterThanOrEqual(Date.parse(events[i - 1]!.at))
      })
      expect(events[0]!.type).toBe('run.started')   // every run opens with run.started
      expect(run.needsReplayFrom).toBeUndefined()   // no gaps → nothing held
    }
  })

  it('is deterministic for a fixed startMs', () => {
    for (const id of SCENARIO_IDS) {
      expect(JSON.stringify(buildEventScenario(id, NOW))).toBe(JSON.stringify(buildEventScenario(id, NOW)))
    }
  })

  it('anchors every event time to startMs (shifting startMs shifts every `at` equally)', () => {
    const a = buildEventScenario('organise-downloads', NOW)
    const b = buildEventScenario('organise-downloads', NOW + 10_000)
    a.forEach((e, i) => expect(Date.parse(b[i]!.at) - Date.parse(e.at)).toBe(10_000))
  })
})
describe('§16.5 scenarios — contract-accurate projected RunState', () => {
  it('organise-downloads: 5 steps all done, 40 file actions, a checkpoint, completes with outputs', () => {
    const { events, store, run } = project('organise-downloads')
    expect(run.status).toBe('completed')
    expect(isRunTerminal(run)).toBe(true)
    expect(run.stepIds).toHaveLength(5)
    expect(runSteps(store, run).every((s) => s.status === 'done')).toBe(true)
    expect(actionCount(store, run)).toBe(40)
    expect(Object.keys(store.checkpoints)).toContain('od-cp1')
    expect(store.checkpoints['od-cp1']!.filesChanged).toBe(40)
    expect(run.outputs).toHaveLength(3)
    expect(run.summary).toMatch(/40 files/)
    expect(eventTypes(events).has('plan.proposed')).toBe(true)
  })

  it('expense-form: custody hands agent→back, one approval approved, completes', () => {
    const { store, run } = project('expense-form')
    expect(run.status).toBe('completed')
    expect(run.custody).toBe('ready')               // agent took the computer, then handed it back
    const approvals = runApprovals(store, scenarioRunId('expense-form'))
    expect(approvals).toHaveLength(1)
    expect(approvals[0]!.approvalId).toBe('ef-ap1')
    expect(approvals[0]!.decision).toBe('approved')
    expect(run.pendingApprovalId).toBeUndefined()   // resolved → no longer blocked
    expect(run.egressBytes).toBeGreaterThan(0)       // the email left the device
    expect(runSteps(store, run).find((s) => s.stepId === 'ef-s4')!.status).toBe('done')
  })

  it('flaky-browser: an action retries then fails terminally, failing the step and the run', () => {
    const { events, store, run } = project('flaky-browser')
    expect(run.status).toBe('failed')
    expect(isRunTerminal(run)).toBe(true)
    expect(run.error?.code).toBe('NET_TIMEOUT')
    expect(run.errorStepId).toBe('fb-s2')
    const failed = store.actions['fb-a1']!
    expect(failed.status).toBe('failed')
    expect(failed.attempt).toBe(3)
    expect(failed.maxAttempts).toBe(3)
    expect(failed.retrying).toBe(false)
    expect(runSteps(store, run).find((s) => s.stepId === 'fb-s2')!.status).toBe('failed')
    expect(Object.keys(store.checkpoints)).toContain('fb-cp1')
    expect(eventTypes(events).has('action.failed')).toBe(true)
  })
  it('takeover: the run pauses on user custody then resumes and completes', () => {
    const { events, store, run } = project('takeover')
    expect(run.status).toBe('completed')
    expect(run.custody).toBe('ready')
    const types = eventTypes(events)
    expect(types.has('run.paused')).toBe(true)
    expect(types.has('run.resumed')).toBe(true)
    // custody visits user (takeover) before returning to the agent
    expect(events.some((e) => e.type === 'custody.changed' && e.custody === 'user')).toBe(true)
    expect(runSteps(store, run).every((s) => s.status === 'done')).toBe(true)
  })

  it('offline-model: cloud step fails, plan updates, agent explains the fallback, completes', () => {
    const { events, run } = project('offline-model')
    expect(run.status).toBe('completed')
    expect(run.modelId).toBe('gpt-cloud-xl')          // started against the cloud model
    expect(run.egressBytes).toBeGreaterThan(0)
    expect(eventTypes(events).has('plan.updated')).toBe(true)
    expect(run.agentMessage).toMatch(/on-device model/i)
  })

  it('long-run: 30 steps × 1000 actions project without loss and complete', () => {
    const { store, run } = project('long-run')
    expect(run.status).toBe('completed')
    expect(run.stepIds).toHaveLength(30)
    expect(actionCount(store, run)).toBe(1000)
    expect(runSteps(store, run).every((s) => s.status === 'done')).toBe(true)
    expect(Object.keys(store.checkpoints).length).toBeGreaterThan(0)
  })

  it('stress: ~3000 timed events (1500 action pairs) fold cleanly and complete', () => {
    const { events, store, run } = project('stress')
    expect(events.length).toBeGreaterThanOrEqual(3000)
    expect(run.status).toBe('completed')
    expect(actionCount(store, run)).toBe(1500)
    expect(run.needsReplayFrom).toBeUndefined()       // contiguous under load
  })
})
