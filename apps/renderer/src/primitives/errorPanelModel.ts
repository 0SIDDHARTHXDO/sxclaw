// Error Panel model (PRD 13.35). Pure, DOM-free arithmetic for the Error Panel: the
// ARIA role (alert when the user caused it, status otherwise), the network auto-retry
// backoff schedule (1, 2, 5, 10 s, then stop) as a small state machine, the "Retrying
// in N s" mono label, and the Copy-details text. Components (ErrorPanel.tsx) own the DOM
// and the 1-second timer; this module owns the numbers so they can be unit-tested.

/** Auto-retry backoff for network errors: 1, 2, 5, 10 seconds, then stop (13.35). */
export const RETRY_BACKOFF_SECONDS: readonly number[] = [1, 2, 5, 10]

export type ErrorPanelVariant = 'inline' | 'panel' | 'blocking'

/** Why the error appeared: a direct user action, or the system/environment. */
export type ErrorCause = 'user' | 'system'

/** Role is `alert` (assertive) when the user's action caused the error, else `status`. */
export function errorRole(cause: ErrorCause): 'alert' | 'status' {
  return cause === 'user' ? 'alert' : 'status'
}

/** Seconds to wait before the retry at `attempt` (0-based), or null once exhausted. */
export function backoffDelay(attempt: number): number | null {
  const i = Math.floor(attempt)
  if (i < 0 || i >= RETRY_BACKOFF_SECONDS.length) return null
  return RETRY_BACKOFF_SECONDS[i] ?? null
}

/** True while the backoff schedule still has an attempt left for `attempt`. */
export function canAutoRetry(attempt: number): boolean {
  return backoffDelay(attempt) !== null
}

/** "Retrying in 5 s" — whole seconds, negatives clamped to 0. `{s}` is the number slot. */
export function retryCountdownLabel(secondsLeft: number, template = 'Retrying in {s} s'): string {
  const n = Math.max(0, Math.ceil(Number.isFinite(secondsLeft) ? secondsLeft : 0))
  return template.replace('{s}', String(n))
}

export interface ErrorDetails {
  code?: string
  message?: string
  time?: string
  correlationId?: string
}

/** Copy-details text: labelled lines for the present fields only, in 13.35 order. */
export function formatErrorDetails(d: ErrorDetails): string {
  const lines: string[] = []
  if (d.code) lines.push(`Code: ${d.code}`)
  if (d.message) lines.push(`Message: ${d.message}`)
  if (d.time) lines.push(`Time: ${d.time}`)
  if (d.correlationId) lines.push(`Correlation ID: ${d.correlationId}`)
  return lines.join('\n')
}
/** Auto-retry state machine. `phase`: counting down, ready to fire, or stopped (spent). */
export interface AutoRetryState {
  /** Retries already made (and failed); indexes the backoff schedule. */
  attempt: number
  /** Whole seconds until the next retry fires. */
  secondsLeft: number
  phase: 'counting' | 'firing' | 'stopped'
}

/** Begin auto-retry at attempt 0, counting down the first backoff (1 s). */
export function initAutoRetry(): AutoRetryState {
  const d = backoffDelay(0)
  return d == null ? { attempt: 0, secondsLeft: 0, phase: 'stopped' } : { attempt: 0, secondsLeft: d, phase: 'counting' }
}

/** One-second tick. Only 'counting' advances; at 0 it flips to 'firing' (caller retries). */
export function tickAutoRetry(state: AutoRetryState): AutoRetryState {
  if (state.phase !== 'counting') return state
  const left = state.secondsLeft - 1
  if (left <= 0) return { ...state, secondsLeft: 0, phase: 'firing' }
  return { ...state, secondsLeft: left }
}

/** The fired retry failed again: advance to the next attempt, or stop when exhausted. */
export function retryFailed(state: AutoRetryState): AutoRetryState {
  const next = state.attempt + 1
  const d = backoffDelay(next)
  return d == null ? { attempt: next, secondsLeft: 0, phase: 'stopped' } : { attempt: next, secondsLeft: d, phase: 'counting' }
}
