// Timed-event replay player tests (PRD §16.5). Pure logic (renderer node vitest env): the player
// derives a schedule from each event's ISO `at` and reports which events are due for a virtual
// clock. No DOM, no Date.now — the same (session, cursor, elapsedMs) always yields the same result.
import { describe, expect, it } from 'vitest'
import { applyEvent, applyEvents, emptyRunStore, getRun } from '../../runtime'
import { buildEventScenario, scenarioRunId } from './eventScenarios'
import {
  DEFAULT_SPEED, REPLAY_SPEEDS, START_CURSOR, advanceTo, buildInjection, eventOffsets,
  isComplete, makeSession, stepOne, totalDurationMs,
} from './eventPlayer'

const START = 1_700_000_000_000
const session = () => makeSession(buildEventScenario('organise-downloads', START))

describe('§16.5 replay schedule — eventOffsets / makeSession', () => {
  it('offers the 0.25×–4× speed range with a 1× default', () => {
    expect(REPLAY_SPEEDS).toEqual([0.25, 0.5, 1, 2, 4])
    expect(DEFAULT_SPEED).toBe(1)
  })

  it('offsets start at 0, never decrease, and end at the total duration', () => {
    const s = session()
    expect(s.offsets[0]).toBe(0)
    for (let i = 1; i < s.offsets.length; i++) expect(s.offsets[i]!).toBeGreaterThanOrEqual(s.offsets[i - 1]!)
    expect(s.offsets[s.offsets.length - 1]).toBe(totalDurationMs(s))
  })

  it('is anchored to the first event regardless of absolute startMs', () => {
    const a = makeSession(buildEventScenario('takeover', START))
    const b = makeSession(buildEventScenario('takeover', START + 5_000))
    expect(a.offsets).toEqual(b.offsets)               // schedule is relative, not wall-clock
    expect(a.runId).toBe(scenarioRunId('takeover'))
  })

  it('handles the empty stream', () => {
    expect(eventOffsets([])).toEqual([])
    const empty = makeSession([])
    expect(totalDurationMs(empty)).toBe(0)
    expect(isComplete(empty, START_CURSOR)).toBe(true)
    expect(makeSession([]).runId).toBe('')
  })
})
describe('§16.5 virtual clock — advanceTo', () => {
  it('releases only events whose offset has come due, in order', () => {
    const s = session()
    const first = advanceTo(s, START_CURSOR, 0)
    expect(first.events).toHaveLength(1)               // only the offset-0 run.started
    expect(first.events[0]!.type).toBe('run.started')
    expect(first.cursor.applied).toBe(1)
    const second = advanceTo(s, first.cursor, s.offsets[1]!)
    expect(second.events[0]!.seq).toBe(1)              // the next event, once its offset arrives
  })

  it('never runs the clock backwards and never re-emits an applied event', () => {
    const s = session()
    const a = advanceTo(s, START_CURSOR, s.offsets[3]!)
    const back = advanceTo(s, a.cursor, 0)             // ask for an earlier clock
    expect(back.events).toHaveLength(0)                // nothing new
    expect(back.cursor.elapsedMs).toBe(a.cursor.elapsedMs) // clock held, not rewound
    expect(back.cursor.applied).toBe(a.cursor.applied)
  })

  it('draining to the total duration yields every event exactly once, in order', () => {
    const s = session()
    const all = advanceTo(s, START_CURSOR, totalDurationMs(s))
    expect(all.events).toHaveLength(s.events.length)
    expect(all.events.map((e) => e.seq)).toEqual(s.events.map((e) => e.seq))
    expect(isComplete(s, all.cursor)).toBe(true)
  })

  it('advancing in arbitrary steps concatenates back to the whole stream', () => {
    const s = session()
    const mid = totalDurationMs(s) / 2
    const a = advanceTo(s, START_CURSOR, mid)
    const b = advanceTo(s, a.cursor, totalDurationMs(s))
    expect([...a.events, ...b.events].map((e) => e.seq)).toEqual(s.events.map((e) => e.seq))
    expect(isComplete(s, b.cursor)).toBe(true)
  })
})
describe('§16.5 manual stepping — stepOne / isComplete', () => {
  it('advances exactly one event and snaps the clock to its offset', () => {
    const s = session()
    const one = stepOne(s, START_CURSOR)
    expect(one.events).toHaveLength(1)
    expect(one.cursor.applied).toBe(1)
    expect(one.cursor.elapsedMs).toBe(s.offsets[0]!)
    const two = stepOne(s, one.cursor)
    expect(two.events[0]!.seq).toBe(1)
    expect(two.cursor.elapsedMs).toBe(s.offsets[1]!)  // Play would resume cleanly from here
  })

  it('stepping past the end is a no-op', () => {
    const s = session()
    const end = advanceTo(s, START_CURSOR, totalDurationMs(s)).cursor
    const past = stepOne(s, end)
    expect(past.events).toHaveLength(0)
    expect(past.cursor).toEqual(end)
  })

  it('isComplete tracks the cursor against the stream length', () => {
    const s = session()
    expect(isComplete(s, START_CURSOR)).toBe(false)
    const end = advanceTo(s, START_CURSOR, totalDurationMs(s)).cursor
    expect(isComplete(s, end)).toBe(true)
  })
})
describe('§16.5 dev-panel injections — buildInjection', () => {
  const base = (extra: { stepId?: string; nonce?: number } = {}) => ({
    runId: scenarioRunId('organise-downloads'), taskId: 'task', workspaceId: 'ws',
    at: new Date(START).toISOString(), nonce: extra.nonce ?? 1,
    ...(extra.stepId !== undefined ? { stepId: extra.stepId } : {}),
  })

  it('builds an approval request carrying a nonce-stable id and a placeholder seq', () => {
    const ev = buildInjection('approval', base({ stepId: 'od-s1', nonce: 7 }))
    expect(ev.type).toBe('approval.requested')
    expect(ev.seq).toBe(0)                             // placeholder — the harness re-stamps it
    if (ev.type === 'approval.requested') {
      expect(ev.approvalId).toBe('inj-ap-7')
      expect(ev.stepId).toBe('od-s1')
      expect(ev.relaxable).toBe(true)
    }
  })

  it('builds a question with two options', () => {
    const ev = buildInjection('question', base({ nonce: 2 }))
    expect(ev.type).toBe('question.asked')
    if (ev.type === 'question.asked') {
      expect(ev.questionId).toBe('inj-q-2')
      expect(ev.options).toHaveLength(2)
    }
  })

  it('builds a retryable error, omitting stepId when none is given', () => {
    const withStep = buildInjection('error', base({ stepId: 'od-s2', nonce: 3 }))
    const noStep = buildInjection('error', base({ nonce: 3 }))
    expect(withStep.type).toBe('run.failed')
    if (withStep.type === 'run.failed') {
      expect(withStep.error.code).toBe('INJECTED')
      expect(withStep.error.retryable).toBe(true)
      expect(withStep.stepId).toBe('od-s2')
    }
    if (noStep.type === 'run.failed') expect(noStep.stepId).toBeUndefined()
  })

  it('is deterministic for a given nonce', () => {
    expect(JSON.stringify(buildInjection('approval', base({ nonce: 5 }))))
      .toBe(JSON.stringify(buildInjection('approval', base({ nonce: 5 }))))
  })

  it('re-stamped to the run’s next seq, an injection splices into the live stream', () => {
    const runId = scenarioRunId('organise-downloads')
    const store = applyEvents(emptyRunStore(), buildEventScenario('organise-downloads', START))
    const nextSeq = getRun(store, runId)!.lastSeq + 1
    const inj = { ...buildInjection('approval', base({ stepId: 'od-s1', nonce: 9 })), seq: nextSeq }
    const after = applyEvent(store, inj)
    const run = getRun(after, runId)!
    expect(run.needsReplayFrom).toBeUndefined()        // contiguous → applied, not held
    expect(after.approvals['inj-ap-9']).toBeDefined()
    expect(run.pendingApprovalId).toBe('inj-ap-9')
    expect(run.status).toBe('waiting')
  })
})
