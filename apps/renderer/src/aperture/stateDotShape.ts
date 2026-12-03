// State dot model (PRD 13.19). The dot is the mandated fallback wherever the Core
// would be under 16 px (rule in 3.2) and in dense rows and chips. "Shape carries the
// state, so colour is never alone" — so each state maps to a distinct SHAPE plus a
// colour token, and only Executing keeps a loop (its outer ring pulses). This module
// is pure and DOM-free; StateDot.tsx renders the descriptor as an 8 px (or 6 px)
// glyph and animates colour cross-fades and the Executing pulse with CSS.
import type { AgentState } from './coreState'

// The nine shapes from the 13.19 table. `offline` is not in the table, so it reuses
// the Idle ring (a hollow ring reads as "not active", matching an offline agent).
export type DotShape =
  | 'ring' // Idle / Offline: 1.5 px hollow ring
  | 'dot' // Ready: solid dot
  | 'dot-ring' // Thinking: solid dot with a 1 px outer ring 2 px away
  | 'dot-pulse' // Executing: solid dot; outer ring pulses opacity 0.3→1 on a 1.2 s loop
  | 'ring-gap' // Waiting: ring with a 90° gap at the top
  | 'check' // Completed: 8 px check
  | 'cross' // Error: 8 px cross
  | 'bars' // Paused: two 1.5 × 6 px bars
  | 'square' // Stopped: 6 px square

export interface StateDotSpec {
  shape: DotShape
  /** CSS colour token (state ramp). Stopped borrows the Paused colour per 13.19. */
  color: string
  /** True only for Executing, whose outer ring pulses on a shared 1.2 s CSS loop. */
  loops: boolean
}

const SHAPE: Record<AgentState, DotShape> = {
  idle: 'ring',
  ready: 'dot',
  thinking: 'dot-ring',
  executing: 'dot-pulse',
  waiting: 'ring-gap',
  completed: 'check',
  error: 'cross',
  paused: 'bars',
  stopped: 'square',
  offline: 'ring',
}

// Colour tokens per 13.19. Stopped uses `state.paused`; Offline (not tabulated) uses
// the idle/neutral colour so a dimmed hollow ring reads as inactive.
const COLOR: Record<AgentState, string> = {
  idle: 'var(--state-idle)',
  ready: 'var(--state-ready)',
  thinking: 'var(--state-thinking)',
  executing: 'var(--state-executing)',
  waiting: 'var(--state-waiting)',
  completed: 'var(--state-completed)',
  error: 'var(--state-error)',
  paused: 'var(--state-paused)',
  stopped: 'var(--state-paused)',
  offline: 'var(--state-idle)',
}

export function stateDotSpec(state: AgentState): StateDotSpec {
  return { shape: SHAPE[state], color: COLOR[state], loops: state === 'executing' }
}
