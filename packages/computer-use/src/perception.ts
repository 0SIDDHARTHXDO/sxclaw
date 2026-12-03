import type { Observation, Rect } from './types'

export type PerceptionMode = 'full' | 'dirty' | 'structured' | 'cached'

export interface PerceptionDecision {
  readonly mode: PerceptionMode
  readonly reason: string
  readonly dirtyRect: Rect | null
}

/**
 * Four-mode perception scheduler. Prefer cheaper structured / cached observations
 * over a full VLM screenshot whenever the world model is still current.
 */
export function nextPerception(input: {
  readonly observation: Observation | null
  readonly lastAction: string | null
  readonly structuredAvailable: boolean
  readonly cacheHit: boolean
}): PerceptionDecision {
  if (input.cacheHit) {
    return { mode: 'cached', reason: 'identical (predicate, world_revision) already observed', dirtyRect: null }
  }
  if (input.structuredAvailable && (input.lastAction === 'find_element' || input.lastAction === 'element_click' || input.lastAction === 'list_windows')) {
    return { mode: 'structured', reason: 'UIA/process evidence is available; skip a VLM recapture', dirtyRect: null }
  }
  const dirty = input.observation?.diff?.dirtyRect ?? null
  if (dirty !== null && (input.observation?.diff?.changedPercent ?? 100) < 25) {
    return { mode: 'dirty', reason: 'small dirty region; recapture only that area if the host supports it', dirtyRect: dirty }
  }
  return { mode: 'full', reason: 'full capture required', dirtyRect: null }
}
