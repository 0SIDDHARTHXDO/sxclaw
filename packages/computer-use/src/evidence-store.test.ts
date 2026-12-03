import { describe, it, expect } from 'vitest'
import { EvidenceStore, type EvidenceRecord } from './evidence-store'

// TEST-ONLY: fences evidence-store.ts — the Phase-5 EvidenceStore that keeps
// the per-task verification journal and enforces the HARD completion gate
// (a task may complete only with >=1 Tier A/B record; Tier C/D/null alone is
// never strong). No source change. evidence-store.ts imports ONLY
// `import type { EvidenceTier } from './types'` => pure + node-safe.

type AddInput = Omit<EvidenceRecord, 'at'> & { at?: number }
function rec(overrides: Partial<AddInput> = {}): AddInput {
  return { step: 1, action: 'click Save', tier: 'A', note: 'verified', ...overrides }
}
describe('add — records and auto-fills the timestamp', () => {
  it('returns the full record with every field populated', () => {
    const store = new EvidenceStore()
    const r = store.add(rec({ step: 3, action: 'type text', tier: 'B', note: 'ocr' }))
    expect(r.step).toBe(3)
    expect(r.action).toBe('type text')
    expect(r.tier).toBe('B')
    expect(r.note).toBe('ocr')
  })

  it('auto-fills `at` with a numeric timestamp when omitted', () => {
    const store = new EvidenceStore()
    const r = store.add(rec())
    expect(typeof r.at).toBe('number')
    expect(r.at).toBeGreaterThan(0)
  })

  it('keeps an explicitly supplied `at`', () => {
    const store = new EvidenceStore()
    expect(store.add(rec({ at: 123 })).at).toBe(123)
  })

  it('appends to the journal in insertion order', () => {
    const store = new EvidenceStore()
    store.add(rec({ step: 1 }))
    store.add(rec({ step: 2 }))
    expect(store.entries.map((e) => e.step)).toEqual([1, 2])
  })
})
describe('entries — snapshot copy', () => {
  it('is empty for a fresh store', () => {
    expect(new EvidenceStore().entries).toEqual([])
  })

  it('returns a snapshot that does not mutate as the store grows', () => {
    const store = new EvidenceStore()
    store.add(rec())
    const snap = store.entries
    expect(snap).toHaveLength(1)
    store.add(rec({ step: 2 }))
    expect(snap).toHaveLength(1)
    expect(store.entries).toHaveLength(2)
  })
})

describe('bestTier — rank by TIER_RANK A>B>C>D, skipping null', () => {
  it('is null on an empty store', () => {
    expect(new EvidenceStore().bestTier()).toBeNull()
  })

  it('is null when every recorded tier is null', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: null }))
    store.add(rec({ tier: null }))
    expect(store.bestTier()).toBeNull()
  })

  it('returns A over an earlier C (rank beats order)', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'C' }))
    store.add(rec({ tier: 'A' }))
    expect(store.bestTier()).toBe('A')
  })

  it('returns B when B is the strongest present (B over C)', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'C' }))
    store.add(rec({ tier: 'B' }))
    expect(store.bestTier()).toBe('B')
  })

  it('returns C as the best of C and D, ignoring interspersed nulls', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'D' }))
    store.add(rec({ tier: null }))
    store.add(rec({ tier: 'C' }))
    expect(store.bestTier()).toBe('C')
  })
})
describe('hasStrongEvidence — the Tier A/B completion gate', () => {
  it('is false on an empty store', () => {
    expect(new EvidenceStore().hasStrongEvidence()).toBe(false)
  })

  it('is false with only a Tier C record', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'C' }))
    expect(store.hasStrongEvidence()).toBe(false)
  })

  it('is false with only a Tier D record', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'D' }))
    expect(store.hasStrongEvidence()).toBe(false)
  })

  it('is false with only a null-tier record', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: null }))
    expect(store.hasStrongEvidence()).toBe(false)
  })

  it('is false when C and D are combined (weak tiers never sum to strong)', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'C' }))
    store.add(rec({ tier: 'D' }))
    expect(store.hasStrongEvidence()).toBe(false)
  })

  it('is true with a Tier A record', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'A' }))
    expect(store.hasStrongEvidence()).toBe(true)
  })

  it('is true with a Tier B record', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'B' }))
    expect(store.hasStrongEvidence()).toBe(true)
  })

  it('is true when a strong record sits among weak ones', () => {
    const store = new EvidenceStore()
    store.add(rec({ tier: 'C' }))
    store.add(rec({ tier: 'B' }))
    store.add(rec({ tier: 'D' }))
    expect(store.hasStrongEvidence()).toBe(true)
  })
})
describe('journal — plain-language report', () => {
  it('reports the empty case explicitly', () => {
    expect(new EvidenceStore().journal()).toBe('No evidence recorded.')
  })

  it('renders one record as "step N: action — tier — note"', () => {
    const store = new EvidenceStore()
    store.add(rec({ step: 1, action: 'click Save', tier: 'A', note: 'verified' }))
    expect(store.journal()).toBe('step 1: click Save — A — verified')
  })

  it('renders a null tier as "none"', () => {
    const store = new EvidenceStore()
    store.add(rec({ step: 2, action: 'wait', tier: null, note: 'pending' }))
    expect(store.journal()).toBe('step 2: wait — none — pending')
  })

  it('joins multiple records with newlines, one line per record', () => {
    const store = new EvidenceStore()
    store.add(rec({ step: 1 }))
    store.add(rec({ step: 2 }))
    const lines = store.journal().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines).toHaveLength(store.entries.length)
  })
})

