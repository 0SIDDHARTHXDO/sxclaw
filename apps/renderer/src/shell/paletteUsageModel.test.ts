// Palette usage store tests (§12.3). Pure/node: a deterministic activation log projects into the frecency
// `stats` map + de-duplicated `recent` list searchPalette consumes. Fixed timestamps — no Date.now.
import { describe, expect, it } from 'vitest'
import { recordUsage, recentIds, usageStats, USAGE_LOG_CAP, RECENT_LIMIT, type UsageEvent } from './paletteUsageModel'

const T0 = 1_700_000_000_000
const at = (dayOffset: number): number => T0 + dayOffset * 86_400_000

describe('recordUsage', () => {
  it('appends activations newest-last', () => {
    const log = recordUsage(recordUsage([], 'go.tasks', at(0)), 'run.new', at(1))
    expect(log).toEqual([{ id: 'go.tasks', at: at(0) }, { id: 'run.new', at: at(1) }])
  })
  it('caps the log to the most-recent USAGE_LOG_CAP events', () => {
    let log: UsageEvent[] = []
    for (let i = 0; i < USAGE_LOG_CAP + 25; i++) log = recordUsage(log, `c.${i}`, at(i))
    expect(log).toHaveLength(USAGE_LOG_CAP)
    expect(log[0]?.id).toBe('c.25')
    expect(log[USAGE_LOG_CAP - 1]?.id).toBe(`c.${USAGE_LOG_CAP + 24}`)
  })
  it('ignores an empty id or non-finite timestamp without mutating the input', () => {
    const base = recordUsage([], 'go.tasks', at(0))
    expect(recordUsage(base, '', at(1))).toEqual(base)
    expect(recordUsage(base, 'run.new', Number.NaN)).toEqual(base)
    expect(recordUsage(base, 'run.new', Number.POSITIVE_INFINITY)).toEqual(base)
  })
})

describe('recentIds', () => {
  it('lists most-recent-first, de-duplicated to the latest use of each id', () => {
    let log: UsageEvent[] = []
    for (const [id, d] of [['go.tasks', 0], ['run.new', 1], ['go.tasks', 2], ['go.settings', 3]] as const) {
      log = recordUsage(log, id, at(d))
    }
    expect(recentIds(log)).toEqual(['go.settings', 'go.tasks', 'run.new'])
  })
  it('honours the limit', () => {
    let log: UsageEvent[] = []
    for (let i = 0; i < RECENT_LIMIT + 5; i++) log = recordUsage(log, `c.${i}`, at(i))
    expect(recentIds(log)).toHaveLength(RECENT_LIMIT)
    expect(recentIds(log, 3)).toEqual([`c.${RECENT_LIMIT + 4}`, `c.${RECENT_LIMIT + 3}`, `c.${RECENT_LIMIT + 2}`])
  })
})

describe('usageStats', () => {
  it('counts uses and keeps the latest activation time per id', () => {
    let log: UsageEvent[] = []
    for (const [id, d] of [['go.tasks', 0], ['go.tasks', 5], ['run.new', 2]] as const) log = recordUsage(log, id, at(d))
    expect(usageStats(log)).toEqual({
      'go.tasks': { count: 2, lastUsedAt: at(5) },
      'run.new': { count: 1, lastUsedAt: at(2) },
    })
  })
  it('is empty for an empty log', () => {
    expect(usageStats([])).toEqual({})
  })
})
