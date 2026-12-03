import { describe, it, expect } from 'vitest'
import { classifyFailure, nextRecovery, type FailureClass, type RecoveryContext } from './recovery'
import type { RecoveryStep } from './types'

// TEST-ONLY: fences the failure classifier + the recovery escalation ladder in
// recovery.ts. No source change. recovery.ts imports only `import type` from
// ./types, so it is pure and node-safe under the root vitest 'node' env.

function cf(
  overrides: Partial<{
    verificationPassed: boolean
    failedPredicates: readonly string[]
    screenChangedPercent: number
    elevated: boolean
    permissionBlocked: boolean
    identicalFailures: number
  }> = {}
): FailureClass {
  return classifyFailure({
    verificationPassed: false,
    failedPredicates: [],
    screenChangedPercent: 50,
    elevated: false,
    permissionBlocked: false,
    identicalFailures: 0,
    ...overrides
  })
}

function ctx(overrides: Partial<RecoveryContext> = {}): RecoveryContext {
  return {
    failure: 'unknown',
    identicalFailures: 0,
    noProgressSteps: 0,
    recoveryIndex: 0,
    lastNotes: [],
    ...overrides
  }
}

const FAILURES: readonly FailureClass[] = [
  'no_change', 'wrong_window', 'element_missing', 'modal', 'elevated',
  'permission', 'timeout', 'injection_blocked', 'grounding_conflict', 'loop', 'unknown'
]

describe('classifyFailure — precedence order (first match wins)', () => {
  it('permissionBlocked outranks elevated, loop, and every predicate', () => {
    expect(
      cf({ permissionBlocked: true, elevated: true, identicalFailures: 9, failedPredicates: ['modal dialog'] })
    ).toBe('permission')
  })

  it('elevated outranks loop and predicates when permission is clear', () => {
    expect(cf({ elevated: true, identicalFailures: 9, failedPredicates: ['element'] })).toBe('elevated')
  })

  it('identicalFailures >= 2 is a loop, ahead of any predicate match', () => {
    expect(cf({ identicalFailures: 2, failedPredicates: ['modal'] })).toBe('loop')
  })

  it('identicalFailures === 1 is not yet a loop and falls through to predicates', () => {
    expect(cf({ identicalFailures: 1, failedPredicates: ['modal'] })).toBe('modal')
  })

  it('detects a modal from uac / modal / dialog, case-insensitively', () => {
    expect(cf({ failedPredicates: ['UAC prompt appeared'] })).toBe('modal')
    expect(cf({ failedPredicates: ['A Dialog is open'] })).toBe('modal')
    expect(cf({ failedPredicates: ['modal is blocking'] })).toBe('modal')
  })

  it('detects a missing element', () => {
    expect(cf({ failedPredicates: ['expected Element not found'] })).toBe('element_missing')
  })

  it('modal is checked before element_missing', () => {
    expect(cf({ failedPredicates: ['element missing', 'dialog shown'] })).toBe('modal')
  })

  it('detects the wrong window from "focus is not" or "window"', () => {
    expect(cf({ failedPredicates: ['focus is not on target'] })).toBe('wrong_window')
    expect(cf({ failedPredicates: ['Wrong Window active'] })).toBe('wrong_window')
  })

  it('element_missing is checked before wrong_window', () => {
    expect(cf({ failedPredicates: ['element gone', 'window changed'] })).toBe('element_missing')
  })
  it('is no_change when verification failed and the screen barely moved (< 1%)', () => {
    expect(cf({ verificationPassed: false, screenChangedPercent: 0, failedPredicates: [] })).toBe('no_change')
    expect(cf({ verificationPassed: false, screenChangedPercent: 0.9, failedPredicates: [] })).toBe('no_change')
  })

  it('screenChangedPercent of exactly 1 is not "barely moved" → unknown', () => {
    expect(cf({ verificationPassed: false, screenChangedPercent: 1, failedPredicates: [] })).toBe('unknown')
  })

  it('is unknown when verification failed with a real screen change and no predicate', () => {
    expect(cf({ verificationPassed: false, screenChangedPercent: 40, failedPredicates: [] })).toBe('unknown')
  })

  it('a passing verification never yields no_change (guarded by !verificationPassed)', () => {
    expect(cf({ verificationPassed: true, screenChangedPercent: 0, failedPredicates: [] })).toBe('unknown')
  })

  it('never emits timeout, injection_blocked, or grounding_conflict (those originate upstream)', () => {
    const predicateSets: readonly (readonly string[])[] = [
      [], ['modal'], ['element'], ['window'], ['focus is not here'], ['uac'], ['random note']
    ]
    const results = new Set<FailureClass>()
    for (const verificationPassed of [true, false]) {
      for (const screenChangedPercent of [0, 0.5, 1, 50]) {
        for (const elevated of [true, false]) {
          for (const permissionBlocked of [true, false]) {
            for (const identicalFailures of [0, 1, 2, 5]) {
              for (const failedPredicates of predicateSets) {
                results.add(
                  cf({ verificationPassed, screenChangedPercent, elevated, permissionBlocked, identicalFailures, failedPredicates })
                )
              }
            }
          }
        }
      }
    }
    expect(results.has('timeout')).toBe(false)
    expect(results.has('injection_blocked')).toBe(false)
    expect(results.has('grounding_conflict')).toBe(false)
  })
})
describe('nextRecovery — elevated / permission short-circuits', () => {
  it('elevated aborts to R10/stop_elevated regardless of recoveryIndex', () => {
    const d = nextRecovery(ctx({ failure: 'elevated', recoveryIndex: 0 }))
    expect(d.step).toBe('R10')
    expect(d.strategy).toBe('stop_elevated')
    expect(d.abort).toBe(true)
    expect(d.question).toContain('elevated')
  })

  it('elevated wins even when the no-progress abort gate is also open', () => {
    const d = nextRecovery(ctx({ failure: 'elevated', noProgressSteps: 9, recoveryIndex: 3 }))
    expect(d.strategy).toBe('stop_elevated')
    expect(d.abort).toBe(true)
  })

  it('permission asks at R8 without aborting', () => {
    const d = nextRecovery(ctx({ failure: 'permission', recoveryIndex: 0 }))
    expect(d.step).toBe('R8')
    expect(d.strategy).toBe('ask_permission')
    expect(d.abort).toBe(false)
    expect(d.question).toBe('Permission denied for this app. Grant a tier or name a different target.')
  })

  it('permission short-circuit precedes the no-progress abort gate', () => {
    const d = nextRecovery(ctx({ failure: 'permission', noProgressSteps: 9 }))
    expect(d.strategy).toBe('ask_permission')
    expect(d.abort).toBe(false)
  })
})

describe('nextRecovery — abort gate to R10', () => {
  it('a loop failure aborts with a question', () => {
    const d = nextRecovery(ctx({ failure: 'loop' }))
    expect(d.step).toBe('R10')
    expect(d.strategy).toBe('abort_with_question')
    expect(d.abort).toBe(true)
    expect(d.question).toBe('I could not complete this step after 0 recovery attempts. What should I do next?')
  })

  it('noProgressSteps === 5 opens the abort gate', () => {
    const d = nextRecovery(ctx({ failure: 'no_change', noProgressSteps: 5, recoveryIndex: 0 }))
    expect(d.step).toBe('R10')
    expect(d.strategy).toBe('abort_with_question')
    expect(d.abort).toBe(true)
  })
  it('noProgressSteps === 4 does not abort and proceeds down the ladder', () => {
    const d = nextRecovery(ctx({ failure: 'no_change', noProgressSteps: 4, recoveryIndex: 0 }))
    expect(d.step).toBe('R0')
    expect(d.strategy).toBe('retry_once')
    expect(d.abort).toBe(false)
  })

  it('the abort question is failure-specific (modal here)', () => {
    const d = nextRecovery(ctx({ failure: 'modal', noProgressSteps: 5 }))
    expect(d.strategy).toBe('abort_with_question')
    expect(d.question).toBe('A dialog is blocking the task. What should I click, or should I stop?')
  })

  it('clamps recoveryIndex beyond the last step to an R10 abort', () => {
    for (const recoveryIndex of [10, 11, 50, 999]) {
      const d = nextRecovery(ctx({ failure: 'unknown', recoveryIndex }))
      expect(d.step).toBe('R10')
      expect(d.strategy).toBe('abort_with_question')
      expect(d.abort).toBe(true)
    }
  })
})

const LADDER: ReadonlyArray<[number, RecoveryStep, string]> = [
  [0, 'R0', 'retry_once'],
  [1, 'R1', 'wait_longer'],
  [2, 'R2', 'keyboard_instead'],
  [3, 'R3', 'find_element'],
  [4, 'R4', 'dismiss_modal'],
  [5, 'R5', 'refocus_window'],
  [6, 'R6', 'reopen_app'],
  [7, 'R7', 'rollback_last']
]

describe('nextRecovery — R0..R9 escalation ladder', () => {
  it.each(LADDER)('recoveryIndex %i → %s/%s, no question, no abort', (recoveryIndex, step, strategy) => {
    const d = nextRecovery(ctx({ failure: 'unknown', recoveryIndex }))
    expect(d.step).toBe(step)
    expect(d.strategy).toBe(strategy)
    expect(d.question).toBeNull()
    expect(d.abort).toBe(false)
  })
  it('recoveryIndex 8 → R8/ask_user with a question, no abort', () => {
    const d = nextRecovery(ctx({ failure: 'unknown', recoveryIndex: 8 }))
    expect(d.step).toBe('R8')
    expect(d.strategy).toBe('ask_user')
    expect(d.abort).toBe(false)
    expect(d.question).toBe('I could not complete this step after 8 recovery attempts. What should I do next?')
  })

  it('recoveryIndex 9 → R9/degrade_task with a question, no abort', () => {
    const d = nextRecovery(ctx({ failure: 'unknown', recoveryIndex: 9 }))
    expect(d.step).toBe('R9')
    expect(d.strategy).toBe('degrade_task')
    expect(d.abort).toBe(false)
    expect(d.question).toBe('I could not complete this step after 9 recovery attempts. What should I do next?')
  })
})

const QUESTIONS: ReadonlyArray<[FailureClass, string]> = [
  ['modal', 'A dialog is blocking the task. What should I click, or should I stop?'],
  ['element_missing', 'I cannot find the control I expected. Where is it, or should I try a different app path?'],
  ['wrong_window', 'The wrong window is focused. Which window should I use?'],
  ['no_change', 'The screen did not change after my action. Is the app waiting on you, or should I use a keyboard shortcut instead?'],
  ['timeout', 'The app is taking too long. Keep waiting, skip this step, or stop?'],
  ['injection_blocked', 'The OS or another program blocked input injection. Close the blocker or stop the task?']
]

describe('specificQuestion — one prompt per failure class (surfaced at R8)', () => {
  it.each(QUESTIONS)('failure %s surfaces its own question', (failure, question) => {
    const d = nextRecovery(ctx({ failure, recoveryIndex: 8 }))
    expect(d.step).toBe('R8')
    expect(d.strategy).toBe('ask_user')
    expect(d.question).toBe(question)
    expect(d.abort).toBe(false)
  })

  it('default branch appends the first note when present', () => {
    const d = nextRecovery(ctx({ failure: 'grounding_conflict', recoveryIndex: 8, lastNotes: ['disk full'] }))
    expect(d.question).toBe('I could not complete this step after 8 recovery attempts. disk full')
  })

  it('default branch falls back to a generic ask when there are no notes', () => {
    const d = nextRecovery(ctx({ failure: 'grounding_conflict', recoveryIndex: 8, lastNotes: [] }))
    expect(d.question).toBe('I could not complete this step after 8 recovery attempts. What should I do next?')
  })
})
describe('nextRecovery — cross-cutting invariants', () => {
  it('abort is true exactly when the strategy is stop_elevated or abort_with_question', () => {
    for (const failure of FAILURES) {
      for (let recoveryIndex = 0; recoveryIndex <= 11; recoveryIndex++) {
        for (const noProgressSteps of [0, 5]) {
          const d = nextRecovery(ctx({ failure, recoveryIndex, noProgressSteps }))
          expect(d.abort).toBe(d.strategy === 'stop_elevated' || d.strategy === 'abort_with_question')
        }
      }
    }
  })

  it('always returns a valid RecoveryStep, and every abort carries a question', () => {
    const VALID: readonly RecoveryStep[] = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10']
    for (const failure of FAILURES) {
      for (let recoveryIndex = 0; recoveryIndex <= 11; recoveryIndex++) {
        const d = nextRecovery(ctx({ failure, recoveryIndex }))
        expect(VALID).toContain(d.step)
        if (d.abort) expect(d.question).not.toBeNull()
      }
    }
  })

  it('the silent ladder steps R0..R7 never carry a question', () => {
    for (let recoveryIndex = 0; recoveryIndex <= 7; recoveryIndex++) {
      const d = nextRecovery(ctx({ failure: 'unknown', recoveryIndex }))
      expect(d.question).toBeNull()
    }
  })
})
