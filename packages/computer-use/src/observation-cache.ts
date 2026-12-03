import type { Observation, StatePredicate } from './types'

export interface CacheHit {
  readonly key: string
  readonly observation: Observation
  readonly at: number
}

/**
 * Observation dedupe keyed on (predicate, world_revision) so identical
 * verification questions do not recapture or re-query the host.
 */
export class ObservationCache {
  readonly #entries = new Map<string, CacheHit>()
  readonly #ttlMs: number

  constructor(ttlMs = 1_500) {
    this.#ttlMs = ttlMs
  }

  key(predicate: StatePredicate, worldRevision: number): string {
    return `${predicate.kind}:${predicate.target ?? ''}:${predicate.value ?? ''}:${worldRevision}`
  }

  get(predicate: StatePredicate, worldRevision: number, now = Date.now()): Observation | null {
    const hit = this.#entries.get(this.key(predicate, worldRevision))
    if (hit === undefined) return null
    if (now - hit.at > this.#ttlMs) {
      this.#entries.delete(this.key(predicate, worldRevision))
      return null
    }
    return hit.observation
  }

  put(predicate: StatePredicate, observation: Observation, now = Date.now()): void {
    const key = this.key(predicate, observation.worldRevision)
    this.#entries.set(key, { key, observation, at: now })
  }

  clear(): void {
    this.#entries.clear()
  }
}
