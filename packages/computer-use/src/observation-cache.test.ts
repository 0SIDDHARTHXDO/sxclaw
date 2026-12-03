import { describe, expect, it } from 'vitest'
import { ObservationCache } from './observation-cache'
import type { Observation, StatePredicate } from './types'

const pred = (kind: StatePredicate['kind'], target?: string, value?: string): StatePredicate => {
  // Build with only the fields present so target/value stay `undefined`
  // (exactOptionalPropertyTypes forbids an explicit `target: undefined`).
  const base: { kind: StatePredicate['kind']; target?: string; value?: string } = { kind }
  if (target !== undefined) base.target = target
  if (value !== undefined) base.value = value
  return base
}

function makeObservation(worldRevision: number, stateText = 'state'): Observation {
  return {
    at: 0,
    frame: { png: Buffer.alloc(0), width: 10, height: 10, scaleFactor: 1, frameId: `f-${worldRevision}`, capturedAt: 0, monitorIndex: 0 },
    stateText,
    focused: null,
    windows: [],
    cursor: { x: 0, y: 0 },
    diff: null,
    worldRevision
  }
}

describe('ObservationCache — key composition', () => {
  it('composes kind:target:value:worldRevision', () => {
    const cache = new ObservationCache()
    expect(cache.key(pred('window_title', 'Notepad', 'Untitled'), 7)).toBe('window_title:Notepad:Untitled:7')
  })

  it('renders an absent target/value as empty segments', () => {
    const cache = new ObservationCache()
    expect(cache.key(pred('screen_changed'), 3)).toBe('screen_changed:::3')
  })
})

describe('ObservationCache — get/put round-trip', () => {
  it('returns the stored observation for a matching predicate + revision within TTL', () => {
    const cache = new ObservationCache()
    const p = pred('window_title', 'Editor')
    const observation = makeObservation(4)
    cache.put(p, observation, 1000)
    expect(cache.get(p, 4, 1000)).toBe(observation)
  })

  it('returns null for a predicate/revision that was never stored', () => {
    const cache = new ObservationCache()
    expect(cache.get(pred('file_exists', 'C:/x'), 1)).toBeNull()
  })

  it('keys the entry on observation.worldRevision, not the query revision', () => {
    const cache = new ObservationCache()
    const p = pred('process_running', 'code.exe')
    cache.put(p, makeObservation(5), 0) // stored under worldRevision 5 (from the observation)
    expect(cache.get(p, 5, 0)).not.toBeNull() // found at the observation's revision
    expect(cache.get(p, 6, 0)).toBeNull() // a different revision is a distinct key ⇒ miss
  })

  it('keeps distinct predicates in distinct entries', () => {
    const cache = new ObservationCache()
    const a = pred('window_title', 'A')
    const b = pred('window_title', 'B')
    const obsA = makeObservation(1, 'A-state')
    const obsB = makeObservation(1, 'B-state')
    cache.put(a, obsA, 0)
    cache.put(b, obsB, 0)
    expect(cache.get(a, 1, 0)).toBe(obsA)
    expect(cache.get(b, 1, 0)).toBe(obsB)
    expect(cache.get(pred('window_title', 'C'), 1, 0)).toBeNull()
  })

  it('overwrites the entry when the same key is put again', () => {
    const cache = new ObservationCache()
    const p = pred('focus_is', 'main')
    cache.put(p, makeObservation(2, 'first'), 0)
    const latest = makeObservation(2, 'second')
    cache.put(p, latest, 50)
    expect(cache.get(p, 2, 50)).toBe(latest)
  })
})

describe('ObservationCache — TTL eviction', () => {
  it('still hits at exactly ttlMs (uses > not >=)', () => {
    const cache = new ObservationCache(1000)
    const p = pred('clipboard_contains', undefined, 'hello')
    const observation = makeObservation(1)
    cache.put(p, observation, 0)
    expect(cache.get(p, 1, 1000)).toBe(observation) // 1000 - 0 === ttl, not > ttl
  })

  it('evicts and deletes the entry once past ttlMs', () => {
    const cache = new ObservationCache(1000)
    const p = pred('http_ok', 'https://x')
    cache.put(p, makeObservation(1), 0)
    expect(cache.get(p, 1, 1001)).toBeNull() // 1001 - 0 > 1000 ⇒ stale
    // The stale get DELETED the entry: a later in-window query still misses,
    // which it would NOT if the cache had only reported staleness without deleting.
    expect(cache.get(p, 1, 500)).toBeNull()
  })

  it('defaults the TTL to 1500ms', () => {
    const cache = new ObservationCache()
    const p = pred('element_exists', '#ok')
    const observation = makeObservation(1)
    cache.put(p, observation, 0)
    expect(cache.get(p, 1, 1500)).toBe(observation) // at the default boundary ⇒ hit
    cache.put(p, observation, 0)
    expect(cache.get(p, 1, 1501)).toBeNull() // one past the default ⇒ evicted
  })

  it('measures freshness from the most recent put', () => {
    const cache = new ObservationCache(1000)
    const p = pred('window_exists', 'Term')
    cache.put(p, makeObservation(1, 'old'), 0)
    const fresh = makeObservation(1, 'new')
    cache.put(p, fresh, 900) // overwrite resets `at` to 900
    expect(cache.get(p, 1, 1899)).toBe(fresh) // 1899 - 900 = 999, not > 1000 ⇒ hit
    cache.put(p, fresh, 900)
    expect(cache.get(p, 1, 1901)).toBeNull() // 1901 - 900 = 1001 > 1000 ⇒ evicted
  })
})

describe('ObservationCache — clear', () => {
  it('empties every entry', () => {
    const cache = new ObservationCache()
    const p = pred('file_contains', 'C:/log', 'ready')
    cache.put(p, makeObservation(9), 0)
    expect(cache.get(p, 9, 0)).not.toBeNull()
    cache.clear()
    expect(cache.get(p, 9, 0)).toBeNull()
  })
})
