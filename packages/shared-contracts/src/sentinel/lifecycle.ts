import { z } from 'zod'

export const sessionStateSchema = z.enum([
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

export const cancellationReasonSchema = z.enum([
  'user_requested',
  'confirmation_denied',
  'confirmation_timed_out',
  'policy_denied',
  'superseded',
  'application_shutdown',
  'emergency_abort'
])

export type SessionState = z.infer<typeof sessionStateSchema>
export type CancellationReason = z.infer<typeof cancellationReasonSchema>

export const activeSessionStates = [
  'routing',
  'awaiting_confirmation',
  'executing',
  'paused'
] as const satisfies readonly SessionState[]

export const terminalSessionStates = [
  'completed',
  'failed',
  'aborted'
] as const satisfies readonly SessionState[]

const allowedTransitions = {
  idle: ['routing'],
  routing: ['awaiting_confirmation', 'executing', 'failed', 'aborting'],
  awaiting_confirmation: ['routing', 'executing', 'failed', 'aborted', 'aborting'],
  executing: [
    'awaiting_confirmation',
    'paused',
    'completed',
    'failed',
    'aborting'
  ],
  paused: ['executing', 'failed', 'aborting'],
  aborting: ['failed', 'aborted'],
  completed: [],
  failed: [],
  aborted: []
} as const satisfies Record<SessionState, readonly SessionState[]>

export const sessionStateTransitionSchema = z
  .object({
    from: sessionStateSchema,
    to: sessionStateSchema
  })
  .strict()
  .superRefine((transition, context) => {
    if (!allowedTransitions[transition.from].includes(transition.to as never)) {
      context.addIssue({
        code: 'custom',
        message: `Invalid session state transition: ${transition.from} -> ${transition.to}`,
        path: ['to']
      })
    }
  })

export type SessionStateTransition = z.infer<
  typeof sessionStateTransitionSchema
>

export function isValidSessionStateTransition(from: unknown, to: unknown): boolean {
  return sessionStateTransitionSchema.safeParse({ from, to }).success
}

/**
 * Applies a valid lifecycle transition without mutating external state.
 * Invalid, same-state, and terminal-state transitions fail closed.
 */
export function transitionSessionState(
  currentState: SessionState,
  nextState: SessionState
): SessionState {
  const transition = sessionStateTransitionSchema.safeParse({
    from: currentState,
    to: nextState
  })

  if (!transition.success) {
    throw new Error(
      `Invalid session state transition: ${currentState} -> ${nextState}`
    )
  }

  return transition.data.to
}
