// Wake Ripple gate (PRD 3.5). The Wake Ripple fires when the agent wakes — Idle or
// Ready → Thinking, and the FIRST Thinking → Executing in a run. It never loops and
// fires at most once per 10 s. These two rules are pure and easy to get wrong, so they
// live here, apart from the WebGL2/clip-path rendering in WakeRipple.tsx.
import type { AgentState } from './coreState'

export const WAKE_MIN_INTERVAL_MS = 10_000

/**
 * Whether a state transition is a "wake". `firstExecuting` is true only the first time
 * a run enters Executing (Thinking → Executing); later re-entries do not wake.
 */
export function isWakeTransition(prev: AgentState, next: AgentState, firstExecuting: boolean): boolean {
  if (next === 'thinking' && (prev === 'idle' || prev === 'ready')) return true
  if (next === 'executing' && prev === 'thinking' && firstExecuting) return true
  return false
}

/** The 10 s rate limit: a ripple may fire only if 10 s have passed since the last. */
export function canFireRipple(lastFireMs: number, nowMs: number): boolean {
  return nowMs - lastFireMs >= WAKE_MIN_INTERVAL_MS
}
