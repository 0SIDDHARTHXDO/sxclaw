// State Light model (PRD 3.4). A soft ambient light at the top-left of the Stage
// whose colour follows the agent state. It is six pre-rendered stacked radial-gradient
// layers (neutral, volt, iris, amber, seal, red); ONLY each layer's opacity animates,
// so there is never a gradient repaint. This module is the pure source of the target
// opacity for each layer given a state and performance tier; StateLight.tsx renders
// the six divs and cross-fades their opacity over 900 ms (motion.ambient).
import type { AgentState } from './coreState'

// The six layers, bottom to top. Order is fixed so StateLight.tsx can render them
// deterministically and address each by name.
export const STATE_LIGHT_LAYERS = ['neutral', 'volt', 'iris', 'amber', 'seal', 'red'] as const
export type StateLightLayer = (typeof STATE_LIGHT_LAYERS)[number]

export type StateLightTargets = Record<StateLightLayer, number>

// Peak colour alpha per state, straight from the 3.4 table. Only one layer is lit at
// a time (the rest are 0); Completed lights seal then decays to neutral over 4 s,
// which StateLight.tsx sequences. States without a row (Paused/Stopped/Offline) rest
// on the neutral layer at its Idle alpha, so the Stage never goes fully dark.
const NEUTRAL_ALPHA = 0.035
const LIT: Partial<Record<AgentState, { layer: StateLightLayer; alpha: number }>> = {
  idle: { layer: 'neutral', alpha: NEUTRAL_ALPHA },
  ready: { layer: 'volt', alpha: 0.06 },
  thinking: { layer: 'iris', alpha: 0.07 },
  executing: { layer: 'volt', alpha: 0.08 },
  waiting: { layer: 'amber', alpha: 0.06 },
  completed: { layer: 'seal', alpha: 0.06 },
  error: { layer: 'red', alpha: 0.05 },
}

function zeroTargets(): StateLightTargets {
  return { neutral: 0, volt: 0, iris: 0, amber: 0, seal: 0, red: 0 }
}

/**
 * Target opacity for each of the six layers.
 *
 * @param state the agent state driving the light.
 * @param tier  performance tier; in Tier C the light is fixed at neutral (3.4).
 * @param decayed for Completed only: once true the seal layer has decayed to neutral
 *                (the 4 s settle in 3.4). Ignored for every other state.
 */
export function stateLightTargets(state: AgentState, tier: 'A' | 'B' | 'C' = 'A', decayed = false): StateLightTargets {
  const targets = zeroTargets()
  if (tier === 'C') {
    targets.neutral = NEUTRAL_ALPHA
    return targets
  }
  if (state === 'completed' && decayed) {
    targets.neutral = NEUTRAL_ALPHA
    return targets
  }
  const lit = LIT[state]
  if (lit) targets[lit.layer] = lit.alpha
  else targets.neutral = NEUTRAL_ALPHA
  return targets
}
