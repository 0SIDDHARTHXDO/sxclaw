// State Light (PRD 3.4). A soft ambient light at the top-left of the Stage whose
// colour follows the agent state, making the environment feel alive without anything
// moving. Six pre-rendered radial-gradient layers are stacked; ONLY their opacity
// animates (900 ms cross-fade, motion.ambient), so there is never a gradient repaint.
// The gradient values live in aperture.css keyed by layer; this component only sets
// each layer's target opacity from the pure model and sequences the Completed decay.
import { useEffect, useRef, useState } from 'react'
import { STATE_LIGHT_LAYERS, stateLightTargets } from './stateLightModel'
import type { AgentState } from './coreState'

export interface StateLightProps {
  state: AgentState
  /** Performance tier; Tier C fixes the light at neutral (3.4). */
  tier?: 'A' | 'B' | 'C'
  className?: string
}

const AMBIENT_MS = 900 // motion.ambient
const DECAY_MS = 4000 // Completed seal → neutral settle (3.4)

export function StateLight({ state, tier = 'A', className }: StateLightProps): React.JSX.Element {
  // Completed lights seal, then decays to neutral over 4 s. `decayed` flips true once
  // the initial fade-in has landed, switching the seal/neutral layers onto the 4 s
  // transition below. It resets whenever the state changes.
  const [decayed, setDecayed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setDecayed(false)
    if (timer.current) clearTimeout(timer.current)
    if (state === 'completed') {
      timer.current = setTimeout(() => setDecayed(true), AMBIENT_MS)
    }
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [state])

  const targets = stateLightTargets(state, tier, decayed)
  const transitionMs = state === 'completed' && decayed ? DECAY_MS : AMBIENT_MS

  return (
    <div className={`state-light${className ? ` ${className}` : ''}`} data-state={state} aria-hidden>
      {STATE_LIGHT_LAYERS.map((layer) => (
        <div
          key={layer}
          className={`state-light-layer state-light-${layer}`}
          style={{ opacity: targets[layer], transition: `opacity ${transitionMs}ms cubic-bezier(0.2, 0, 0, 1)` }}
        />
      ))}
    </div>
  )
}
