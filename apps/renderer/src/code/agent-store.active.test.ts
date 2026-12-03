import { describe, expect, it } from 'vitest'
import { codeAgentTurnStateSchema, type CodeAgentTurnState } from '@openassist/shared-contracts'
import { isAgentActive } from './agent-store'

// isAgentActive(turnState) is the single source the CODE agent panel reads to
// decide whether the coding agent is still doing work for the current turn — it
// keeps the STOP / PAUSE controls live and drives the running affordance.
// "Active" = a turn a user can still stop or pause; the terminal states are
// settled. The classification lives in a hand-maintained ACTIVE_STATES set inside
// agent-store, while the set of states a turn can actually reach is the shared Zod
// enum codeAgentTurnStateSchema. Those two can DRIFT: adding a new turn state to
// the schema without teaching ACTIVE_STATES about it would silently classify a
// live state as inactive, killing STOP/PAUSE for it (a real, invisible UX bug).
// These tests pin the concrete classification AND assert the split exhaustively
// partitions the whole turn-state union, so that drift fails the suite instead of
// shipping a dead control. Expectations are derived from the shared enum itself so
// they survive states being added/removed, while still pinning the current facts.

// The states a running turn can still be stopped/paused from.
const ACTIVE: readonly CodeAgentTurnState[] = ['planning', 'running', 'awaiting-approval', 'paused']
// The settled states — the turn is over, nothing left to stop.
const TERMINAL: readonly CodeAgentTurnState[] = ['stopped', 'completed', 'failed']

describe('isAgentActive', () => {
  it('is false when there is no turn state', () => {
    expect(isAgentActive(null)).toBe(false)
  })

  it('is true for every state where work is still in flight', () => {
    for (const state of ACTIVE) {
      expect(isAgentActive(state)).toBe(true)
    }
  })

  it('is false for every settled/terminal state', () => {
    for (const state of TERMINAL) {
      expect(isAgentActive(state)).toBe(false)
    }
  })

  it('classifies exactly the turn-state union — no state left unclassified, no overlap (drift guard)', () => {
    // The test's own active+terminal split must reconstruct the shared schema's
    // full option set with no overlap and nothing missing. If a turn state is ever
    // added to codeAgentTurnStateSchema, this fails until it is placed in ACTIVE or
    // TERMINAL here (which forces the same decision in agent-store's ACTIVE_STATES).
    const partitioned = [...ACTIVE, ...TERMINAL]
    expect(new Set(partitioned).size).toBe(partitioned.length) // active ∩ terminal = ∅
    expect([...partitioned].sort()).toEqual([...codeAgentTurnStateSchema.options].sort())
  })

  it('agrees with the schema for every value the enum admits', () => {
    // Walk the source-of-truth enum directly: each real turn state must be active
    // iff it is in the ACTIVE list — proving isAgentActive never disagrees with the
    // documented partition for any value the type system permits.
    const activeSet = new Set<CodeAgentTurnState>(ACTIVE)
    for (const state of codeAgentTurnStateSchema.options) {
      expect(isAgentActive(state)).toBe(activeSet.has(state))
    }
  })
})
