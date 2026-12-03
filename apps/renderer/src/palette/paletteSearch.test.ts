// Pure-logic tests for the palette search + ranking engine (PRD §12.3 / §12.5). Node vitest env,
// deterministic — a fixed NOW is passed in for frecency decay (no Date.now anywhere).
import { describe, it, expect } from 'vitest'
import {
  matchText, levenshtein, mergeRanges, frecency, contextMultiplier, scoreItem,
  searchPalette, pinSelection, TOP_HIT_RATIO,
  type SearchItem,
} from './paletteSearch'

const NOW = 1_700_000_000_000
const DAY = 86_400_000

const ITEMS: readonly SearchItem[] = [
  { id: 'go.settings', type: 'action', title: 'Go to Settings', keywords: ['preferences'] },
  { id: 'go.files', type: 'action', title: 'Go to Files' },
  { id: 't1', type: 'task', title: 'Fix login bug' },
  { id: 't2', type: 'task', title: 'Refactor settings screen' },
  { id: 'f1', type: 'file', title: 'settings.css' },
  { id: 's1', type: 'skill', title: 'Summarize' },
  { id: 'm1', type: 'model', title: 'Opus 4.8', boostOn: 'composer-focused' },
]

describe('matchText tiers (§12.3)', () => {
  it('scores an exact prefix highest with a leading range', () => {
    const m = matchText('go', 'Go to Settings')!
    expect(m.tier).toBe('prefix')
    expect(m.score).toBe(1.0)
    expect(m.ranges).toEqual([[0, 2]])
  })
  it('scores a word-start match with a range at the word offset', () => {
    const m = matchText('set', 'Go to Settings')!
    expect(m.tier).toBe('word')
    expect(m.ranges).toEqual([[6, 9]])
  })
  it('scores a fuzzy subsequence when no prefix or word matches', () => {
    const m = matchText('gts', 'Go to Settings')!
    expect(m.tier).toBe('fuzzy')
  })
  it('tolerates a typo within the edit budget, and rejects a non-match', () => {
    expect(matchText('settihgs', 'settings')!.tier).toBe('typo')
    expect(matchText('xy', 'ab')).toBeNull()
  })
})
describe('levenshtein + mergeRanges', () => {
  it('computes bounded edit distance and early-outs past the cap', () => {
    expect(levenshtein('kitten', 'sitting', 3)).toBe(3)
    expect(levenshtein('abc', 'abc', 2)).toBe(0)
    expect(levenshtein('a', 'abcdef', 2)).toBeGreaterThan(2)
  })
  it('merges adjacent and overlapping ranges', () => {
    expect(mergeRanges([[0, 1], [1, 2], [4, 5]])).toEqual([[0, 2], [4, 5]])
    expect(mergeRanges([])).toEqual([])
  })
})

describe('frecency + context (§12.3)', () => {
  it('decays use-count on a 14-day half-life', () => {
    expect(frecency({ count: 4, lastUsedAt: NOW }, NOW)).toBe(4)
    expect(frecency({ count: 4, lastUsedAt: NOW - 14 * DAY }, NOW)).toBeCloseTo(2, 6)
    expect(frecency(undefined, NOW)).toBe(0)
  })
  it('boosts by 40% for a direct match and 20% for a type match', () => {
    const model = ITEMS.find((i) => i.id === 'm1')!
    const task = ITEMS.find((i) => i.id === 't1')!
    expect(contextMultiplier(model, 'composer-focused')).toBeCloseTo(1.4, 6)
    expect(contextMultiplier(task, 'run-live')).toBeCloseTo(1.2, 6)
    expect(contextMultiplier(task, null)).toBe(1)
  })
})

describe('scoreItem', () => {
  it('returns null when nothing matches, and folds frecency + context into the score', () => {
    const settings = ITEMS.find((i) => i.id === 'go.settings')!
    expect(scoreItem(settings, 'zzz', null, undefined, NOW)).toBeNull()
    const plain = scoreItem(settings, 'go', null, undefined, NOW)!
    expect(plain.score).toBe(1.0)
    const boosted = scoreItem(settings, 'go', null, { count: 2, lastUsedAt: NOW }, NOW)!
    expect(boosted.score).toBeGreaterThan(plain.score)
  })
})
describe('searchPalette grouping (§12.3)', () => {
  it('groups matches by type and suppresses a weak top hit', () => {
    const res = searchPalette(ITEMS, 'settings', { now: NOW })
    const kinds = res.groups.map((g) => g.group)
    expect(kinds).toContain('file')
    expect(kinds).toContain('action')
    expect(kinds).toContain('task')
    expect(res.topHitId).toBeNull() // 1.0 vs 0.8 is under the 1.5x bar
  })
  it('promotes a clear winner to the Top hit', () => {
    const res = searchPalette(ITEMS, 'opus', { now: NOW })
    expect(res.topHitId).toBe('m1')
    expect(res.groups[0]?.group).toBe('top')
    // The top hit is not duplicated into its own type group.
    const modelGroup = res.groups.find((g) => g.group === 'model')
    expect(modelGroup).toBeUndefined()
    expect(TOP_HIT_RATIO).toBe(1.5)
  })
  it('honours a leading scope and hides the Ask row while scoped (§12.4)', () => {
    const res = searchPalette(ITEMS, '>set', { now: NOW })
    for (const r of res.flat) expect(r.type).toBe('action')
    expect(res.groups.some((g) => g.group === 'ask')).toBe(false)
  })
  it('appends the Ask row for an unscoped query of >= 3 chars (§12.2)', () => {
    const res = searchPalette(ITEMS, 'deploy', { now: NOW })
    const last = res.groups[res.groups.length - 1]
    expect(last?.group).toBe('ask')
    expect(last?.items[0]?.id).toBe('ask:sxclaw')
  })
})
describe('paging, empty query, and selection (§12.3 / §12.5)', () => {
  it('caps a group at the page size and flags "Show all"', () => {
    const many: SearchItem[] = Array.from({ length: 7 }, (_, i) => ({
      id: `a${i}`, type: 'task', title: `Alpha ${i}`,
    }))
    const res = searchPalette(many, 'alpha', { now: NOW })
    const tasks = res.groups.find((g) => g.group === 'task')!
    expect(tasks.total).toBe(7)
    expect(tasks.items.length).toBe(5)
    expect(tasks.hasMore).toBe(true)
  })
  it('shows Recent then Suggested for an empty query', () => {
    const res = searchPalette(ITEMS, '', { now: NOW, recent: ['t1', 't2'], suggested: ['go.settings'] })
    expect(res.groups.map((g) => g.group)).toEqual(['recent', 'suggested'])
    expect(res.flat.map((r) => r.id)).toEqual(['t1', 't2', 'go.settings'])
    expect(res.topHitId).toBeNull()
  })
  it('pins the selection to a surviving id, else the first row', () => {
    const res = searchPalette(ITEMS, 'settings', { now: NOW })
    const firstId = res.flat[0]!.id
    expect(pinSelection(firstId, res)).toBe(firstId)
    expect(pinSelection('does-not-exist', res)).toBe(firstId)
    expect(pinSelection(null, res)).toBe(firstId)
  })
})
