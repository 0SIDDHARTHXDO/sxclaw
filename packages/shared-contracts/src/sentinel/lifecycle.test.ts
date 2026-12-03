import { describe, expect, it } from 'vitest'
import {
  activeSessionStates,
  cancellationReasonSchema,
  isValidSessionStateTransition,
  sessionStateSchema,
  sessionStateTransitionSchema,
  terminalSessionStates,
  transitionSessionState,
  type SessionState
} from './lifecycle'

const allStates = sessionStateSchema.options

describe('session lifecycle schemas', () => {
  it('defines every Phase 1 session state', () => {
    expect(allStates).toEqual([
      'idle',
      'routing',
      'awaiting_confirmation',
      'executing',
      'paused',
      'aborting',
      'completed',
      'failed',
      'aborted'
    ])
  })

  it('defines supported cancellation reasons', () => {
    expect(cancellationReasonSchema.options).toEqual([
      'user_requested',
      'confirmation_denied',
      'confirmation_timed_out',
      'policy_denied',
      'superseded',
      'application_shutdown',
      'emergency_abort'
    ])
    expect(cancellationReasonSchema.safeParse('approved').success).toBe(false)
  })

  it('accepts valid strict transition objects', () => {
    expect(
      sessionStateTransitionSchema.parse({ from: 'idle', to: 'routing' })
    ).toEqual({ from: 'idle', to: 'routing' })
    expect(
      sessionStateTransitionSchema.safeParse({
        from: 'idle',
        to: 'routing',
        force: true
      }).success
    ).toBe(false)
  })

  it.each([
    ['idle', 'routing'],
    ['routing', 'awaiting_confirmation'],
    ['routing', 'executing'],
    ['awaiting_confirmation', 'routing'],
    ['awaiting_confirmation', 'executing'],
    ['executing', 'awaiting_confirmation'],
    ['executing', 'paused'],
    ['paused', 'executing'],
    ['executing', 'completed'],
    ['routing', 'failed'],
    ['aborting', 'aborted']
  ] as const)('allows %s -> %s', (from, to) => {
    expect(isValidSessionStateTransition(from, to)).toBe(true)
  })

  it.each([
    ['idle', 'executing'],
    ['idle', 'completed'],
    ['routing', 'paused'],
    ['awaiting_confirmation', 'paused'],
    ['paused', 'completed'],
    ['aborting', 'executing'],
    ['aborting', 'completed']
  ] as const)('rejects %s -> %s', (from, to) => {
    expect(isValidSessionStateTransition(from, to)).toBe(false)
  })

  it.each(allStates)('rejects same-state transition %s -> %s', (state) => {
    expect(isValidSessionStateTransition(state, state)).toBe(false)
  })

  it('rejects malformed and unknown states', () => {
    expect(isValidSessionStateTransition('unknown', 'routing')).toBe(false)
    expect(isValidSessionStateTransition('idle', 'unknown')).toBe(false)
    expect(isValidSessionStateTransition(undefined, 'routing')).toBe(false)
  })
})

describe('lifecycle safety invariants', () => {
  it.each(activeSessionStates)(
    'accepts asynchronous abort while %s',
    (activeState) => {
      expect(isValidSessionStateTransition(activeState, 'aborting')).toBe(true)
    }
  )

  it.each(terminalSessionStates)(
    'does not allow terminal state %s to resume',
    (terminalState) => {
      for (const nextState of allStates) {
        expect(isValidSessionStateTransition(terminalState, nextState)).toBe(false)
      }
    }
  )

  it('allows a denied or timed-out confirmation to terminate as aborted', () => {
    expect(
      isValidSessionStateTransition('awaiting_confirmation', 'aborted')
    ).toBe(true)
    expect(isValidSessionStateTransition('aborted', 'executing')).toBe(false)
  })
})

describe('transitionSessionState', () => {
  it('returns the next state for a valid transition', () => {
    expect(transitionSessionState('executing', 'paused')).toBe('paused')
  })

  it('throws for invalid transitions', () => {
    expect(() => transitionSessionState('completed', 'executing')).toThrow(
      'Invalid session state transition: completed -> executing'
    )
  })

  it('is deterministic and does not mutate transition inputs', () => {
    const states = Object.freeze({
      current: 'routing' as SessionState,
      next: 'awaiting_confirmation' as SessionState
    })

    expect(transitionSessionState(states.current, states.next)).toBe(
      'awaiting_confirmation'
    )
    expect(transitionSessionState(states.current, states.next)).toBe(
      'awaiting_confirmation'
    )
    expect(states).toEqual({
      current: 'routing',
      next: 'awaiting_confirmation'
    })
  })
})
