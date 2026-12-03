import { describe, expect, it } from 'vitest'
import { planCheckpointGc, type BlobEntry } from './checkpoint-retention'

const DAY = 24 * 60 * 60 * 1000
const now = 100 * DAY
const blob = (hash: string, size: number, ageDays: number): BlobEntry => ({ hash, size, mtimeMs: now - ageDays * DAY })

describe('planCheckpointGc (§17.4 retention)', () => {
  it('never removes a referenced blob, however old', () => {
    const blobs = [blob('ref-old', 10, 90), blob('orphan-new', 10, 1)]
    const plan = planCheckpointGc(blobs, new Set(['ref-old']), { now, maxAgeMs: 14 * DAY, maxBytes: 0 })
    expect(plan.remove).toEqual([])
    expect(plan.keep).toEqual(expect.arrayContaining(['ref-old', 'orphan-new']))
    expect(plan.referencedBytes).toBe(10)
  })

  it('evicts only unreferenced blobs older than the age limit, oldest first', () => {
    const blobs = [blob('orphan-old', 5, 30), blob('orphan-fresh', 5, 2), blob('ref', 7, 400)]
    const plan = planCheckpointGc(blobs, new Set(['ref']), { now, maxAgeMs: 14 * DAY, maxBytes: 0 })
    expect(plan.remove).toEqual(['orphan-old'])
    expect(plan.freedBytes).toBe(5)
    expect(plan.keep).toContain('ref')
    expect(plan.keep).toContain('orphan-fresh')
  })

  it('enforces the size cap by evicting the oldest remaining unreferenced blobs, never a referenced one', () => {
    // Referenced alone is 60 bytes; cap 100 → only 40 of unreferenced may survive.
    const blobs = [blob('ref', 60, 500), blob('u-old', 30, 20), blob('u-mid', 30, 10), blob('u-new', 30, 5)]
    const plan = planCheckpointGc(blobs, new Set(['ref']), { now, maxAgeMs: 9999 * DAY, maxBytes: 100 })
    // Oldest unreferenced go first: u-old then u-mid, leaving ref(60)+u-new(30)=90 ≤ 100.
    expect(plan.remove).toEqual(['u-old', 'u-mid'])
    expect(plan.keep).toEqual(expect.arrayContaining(['ref', 'u-new']))
    expect(plan.freedBytes).toBe(60)
  })

  it('stops at the cap even when referenced bytes already exceed it (never deletes referenced)', () => {
    const blobs = [blob('ref', 500, 500), blob('u', 10, 1)]
    const plan = planCheckpointGc(blobs, new Set(['ref']), { now, maxAgeMs: 9999 * DAY, maxBytes: 100 })
    expect(plan.remove).toEqual(['u'])
    expect(plan.keep).toEqual(['ref'])
  })

  it('is deterministic for equal timestamps (stable hash tiebreak)', () => {
    const blobs = [blob('bbb', 1, 10), blob('aaa', 1, 10)]
    const first = planCheckpointGc(blobs, new Set(), { now, maxAgeMs: 0, maxBytes: 0 })
    const second = planCheckpointGc([...blobs].reverse(), new Set(), { now, maxAgeMs: 0, maxBytes: 0 })
    expect(first.remove).toEqual(second.remove)
    expect(first.remove).toEqual(['aaa', 'bbb'])
  })
})
