import type { RecoveryDecision, RecoveryStep } from './types'

export type FailureClass =
  | 'no_change'
  | 'wrong_window'
  | 'element_missing'
  | 'modal'
  | 'elevated'
  | 'permission'
  | 'timeout'
  | 'injection_blocked'
  | 'grounding_conflict'
  | 'loop'
  | 'unknown'

export interface RecoveryContext {
  readonly failure: FailureClass
  readonly identicalFailures: number
  readonly noProgressSteps: number
  readonly recoveryIndex: number
  readonly lastNotes: readonly string[]
}

const STEPS: readonly RecoveryStep[] = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10']

export function classifyFailure(input: {
  readonly verificationPassed: boolean
  readonly failedPredicates: readonly string[]
  readonly screenChangedPercent: number
  readonly elevated: boolean
  readonly permissionBlocked: boolean
  readonly identicalFailures: number
}): FailureClass {
  if (input.permissionBlocked) return 'permission'
  if (input.elevated) return 'elevated'
  if (input.identicalFailures >= 2) return 'loop'
  if (input.failedPredicates.some((note) => /uac|modal|dialog/iu.test(note))) return 'modal'
  if (input.failedPredicates.some((note) => /element/iu.test(note))) return 'element_missing'
  if (input.failedPredicates.some((note) => /focus is not|window/iu.test(note))) return 'wrong_window'
  if (!input.verificationPassed && input.screenChangedPercent < 1) return 'no_change'
  if (!input.verificationPassed) return 'unknown'
  return 'unknown'
}

export function nextRecovery(context: RecoveryContext): RecoveryDecision {
  const index = Math.min(context.recoveryIndex, STEPS.length - 1)
  const step = STEPS[index] ?? 'R10'

  if (context.failure === 'elevated') {
    return {
      step: 'R10',
      strategy: 'stop_elevated',
      question: 'The target window is elevated. I cannot drive it from this process. Interact with it yourself or relaunch it unelevated.',
      abort: true
    }
  }
  if (context.failure === 'permission') {
    return {
      step: 'R8',
      strategy: 'ask_permission',
      question: 'Permission denied for this app. Grant a tier or name a different target.',
      abort: false
    }
  }
  if (context.noProgressSteps >= 5 || context.failure === 'loop' || step === 'R10') {
    return {
      step: 'R10',
      strategy: 'abort_with_question',
      question: specificQuestion(context),
      abort: true
    }
  }

  switch (step) {
    case 'R0':
      return { step, strategy: 'retry_once', question: null, abort: false }
    case 'R1':
      return { step, strategy: 'wait_longer', question: null, abort: false }
    case 'R2':
      return { step, strategy: 'keyboard_instead', question: null, abort: false }
    case 'R3':
      return { step, strategy: 'find_element', question: null, abort: false }
    case 'R4':
      return { step, strategy: 'dismiss_modal', question: null, abort: false }
    case 'R5':
      return { step, strategy: 'refocus_window', question: null, abort: false }
    case 'R6':
      return { step, strategy: 'reopen_app', question: null, abort: false }
    case 'R7':
      return { step, strategy: 'rollback_last', question: null, abort: false }
    case 'R8':
      return { step, strategy: 'ask_user', question: specificQuestion(context), abort: false }
    case 'R9':
      return { step, strategy: 'degrade_task', question: specificQuestion(context), abort: false }
  }
}

function specificQuestion(context: RecoveryContext): string {
  switch (context.failure) {
    case 'modal':
      return 'A dialog is blocking the task. What should I click, or should I stop?'
    case 'element_missing':
      return 'I cannot find the control I expected. Where is it, or should I try a different app path?'
    case 'wrong_window':
      return 'The wrong window is focused. Which window should I use?'
    case 'no_change':
      return 'The screen did not change after my action. Is the app waiting on you, or should I use a keyboard shortcut instead?'
    case 'timeout':
      return 'The app is taking too long. Keep waiting, skip this step, or stop?'
    case 'injection_blocked':
      return 'The OS or another program blocked input injection. Close the blocker or stop the task?'
    default:
      return `I could not complete this step after ${context.recoveryIndex} recovery attempts. ${context.lastNotes[0] ?? 'What should I do next?'}`
  }
}
