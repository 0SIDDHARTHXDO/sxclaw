import { describe, it, expect } from 'vitest'
import { SYSTEM_RULES, matchSystemRules } from './system-rules'

function hitIds(snapshot: Record<string, unknown>): string[] {
  return matchSystemRules(snapshot).map((r) => r.id)
}

describe('SYSTEM_RULES catalog', () => {
  it('exposes exactly 8 rules', () => {
    expect(SYSTEM_RULES).toHaveLength(8)
  })

  it('has unique ids covering exactly S1..S8', () => {
    const ids = SYSTEM_RULES.map((r) => r.id)
    expect(new Set(ids).size).toBe(8)
    expect([...ids].sort()).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'])
  })

  it('gives every rule a valid risk level', () => {
    const valid = new Set(['low', 'medium', 'high'])
    for (const r of SYSTEM_RULES) expect(valid.has(r.risk)).toBe(true)
  })

  it('assigns the documented risk tiers', () => {
    const expectedRisk: Record<string, 'low' | 'medium' | 'high'> = {
      S1: 'medium', S2: 'medium', S3: 'medium', S4: 'medium',
      S5: 'high', S6: 'high', S7: 'low', S8: 'low',
    }
    for (const r of SYSTEM_RULES) expect(r.risk).toBe(expectedRisk[r.id])
  })

  it('gives every rule non-empty title, when, and action', () => {
    for (const r of SYSTEM_RULES) {
      expect(r.title.length).toBeGreaterThan(0)
      expect(r.when.length).toBeGreaterThan(0)
      expect(r.action.length).toBeGreaterThan(0)
    }
  })
})

describe('matchSystemRules — defaults & empty', () => {
  it('returns no hits for an empty snapshot (defaults are safe)', () => {
    expect(hitIds({})).toEqual([])
  })

  it('ignores keys it does not read', () => {
    expect(hitIds({ foo: 1, bar: 'x', freeDisk: 0 })).toEqual([])
  })
})

describe('matchSystemRules — S1 free-disk threshold', () => {
  it('does not fire at exactly 5%', () => {
    expect(hitIds({ freeDiskPercent: 5 })).toEqual([])
  })

  it('fires just below 5%', () => {
    expect(hitIds({ freeDiskPercent: 4.99 })).toEqual(['S1'])
  })

  it('fires on a real 0% (?? preserves zero, unlike ||)', () => {
    expect(hitIds({ freeDiskPercent: 0 })).toEqual(['S1'])
  })

  it('falls back to 100% when the value is null', () => {
    expect(hitIds({ freeDiskPercent: null })).toEqual([])
  })
})

describe('matchSystemRules — S2 CPU threshold', () => {
  it('does not fire at exactly 40%', () => {
    expect(hitIds({ topCpuPercent: 40 })).toEqual([])
  })

  it('fires just above 40%', () => {
    expect(hitIds({ topCpuPercent: 41 })).toEqual(['S2'])
  })
})

describe('matchSystemRules — S3 commit threshold', () => {
  it('does not fire at exactly 90%', () => {
    expect(hitIds({ commitPercent: 90 })).toEqual([])
  })

  it('fires just above 90%', () => {
    expect(hitIds({ commitPercent: 91 })).toEqual(['S3'])
  })
})

describe('matchSystemRules — S4 startup threshold', () => {
  it('does not fire at exactly 20 items', () => {
    expect(hitIds({ startupCount: 20 })).toEqual([])
  })

  it('fires just above 20 items', () => {
    expect(hitIds({ startupCount: 21 })).toEqual(['S4'])
  })
})

describe('matchSystemRules — coercion', () => {
  it('coerces a numeric string and fires', () => {
    expect(hitIds({ freeDiskPercent: '4' })).toEqual(['S1'])
  })

  it('treats a non-numeric string as NaN and fires nothing', () => {
    expect(hitIds({ freeDiskPercent: 'abc', topCpuPercent: 'x' })).toEqual([])
  })

  it('has no lower floor on the free-disk threshold', () => {
    expect(hitIds({ freeDiskPercent: -3 })).toEqual(['S1'])
  })
})

describe('matchSystemRules — combination, order & invariants', () => {
  it('returns S1..S4 in fixed order when all thresholds are crossed', () => {
    expect(hitIds({ freeDiskPercent: 1, topCpuPercent: 99, commitPercent: 99, startupCount: 99 }))
      .toEqual(['S1', 'S2', 'S3', 'S4'])
  })

  it('orders hits by rule, not by snapshot key order', () => {
    const snap = { startupCount: 99, commitPercent: 99, topCpuPercent: 99, freeDiskPercent: 1 }
    expect(hitIds(snap)).toEqual(['S1', 'S2', 'S3', 'S4'])
  })

  it('returns just the one rule whose threshold is crossed', () => {
    expect(hitIds({ commitPercent: 95 })).toEqual(['S3'])
  })

  it('returns the shared SYSTEM_RULES objects, not clones', () => {
    const result = matchSystemRules({ freeDiskPercent: 1 })
    expect(result[0]).toBe(SYSTEM_RULES.find((r) => r.id === 'S1'))
  })

  it('never returns S5-S8 no matter how extreme the snapshot', () => {
    const extreme = {
      freeDiskPercent: 0, topCpuPercent: 100, commitPercent: 100, startupCount: 1000,
      serviceState: 'stopped', werModule: 'driver.sys', portBindFailed: true,
    }
    const returned = matchSystemRules(extreme).map((r) => r.id)
    for (const id of ['S5', 'S6', 'S7', 'S8']) expect(returned).not.toContain(id)
    expect(returned.every((id) => ['S1', 'S2', 'S3', 'S4'].includes(id))).toBe(true)
  })
})