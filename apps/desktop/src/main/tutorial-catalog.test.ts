import { describe, expect, it } from 'vitest'
import {
  TUTORIAL_CATALOG,
  TUTORIAL_ITEM_IDS,
  buildTutorialState,
  isTutorialItem
} from './tutorial-catalog'

// tutorial-catalog derives the guided-tour progress state (§ tutorial) from a
// map of itemId -> completedAt. buildTutorialState is pure and .parse()s its own
// output through tutorialStateSchema, so a shape regression throws rather than
// returning a bad state. Expectations are derived from the catalog itself so the
// suite survives adding/removing tutorial items, while still pinning concrete ids.
const totalItems = TUTORIAL_ITEM_IDS.length

describe('isTutorialItem', () => {
  it('recognises every catalogued item id', () => {
    expect(totalItems).toBeGreaterThan(0)
    for (const id of TUTORIAL_ITEM_IDS) {
      expect(isTutorialItem(id)).toBe(true)
    }
    // spot-check known ids from opposite ends of the catalog
    expect(isTutorialItem('personal-identity')).toBe(true)
    expect(isTutorialItem('tools-improve')).toBe(true)
  })

  it('rejects unknown, empty, and wrong-case ids', () => {
    expect(isTutorialItem('')).toBe(false)
    expect(isTutorialItem('not-a-real-item')).toBe(false)
    expect(isTutorialItem('PERSONAL-IDENTITY')).toBe(false) // membership is case-sensitive
    expect(isTutorialItem('make-it-personal')).toBe(false) // a category id, not an item id
  })
})

describe('buildTutorialState', () => {
  it('produces a fully-incomplete state from an empty map', () => {
    // If the derived shape were invalid, the internal tutorialStateSchema.parse
    // would throw — so a clean return already asserts schema validity.
    const state = buildTutorialState(new Map())
    expect(state.total).toBe(totalItems)
    expect(state.completed).toBe(0)
    expect(state.items).toHaveLength(totalItems)
    expect(state.items.every((item) => item.completedAt === null)).toBe(true)
    expect(state.categories).toHaveLength(TUTORIAL_CATALOG.length)
    expect(state.categories.every((c) => c.completed === 0)).toBe(true)
    // per-category totals mirror the catalog and sum to the grand total
    for (const cat of TUTORIAL_CATALOG) {
      expect(state.categories.find((c) => c.id === cat.id)?.total).toBe(cat.items.length)
    }
    expect(state.categories.reduce((sum, c) => sum + c.total, 0)).toBe(totalItems)
  })

  it('counts completions globally and per-category', () => {
    const state = buildTutorialState(new Map<string, number>([
      ['personal-identity', 1000],
      ['personal-memory', 2000],
      ['tools-improve', 3000]
    ]))
    expect(state.completed).toBe(3)
    // the specific timestamps land on the right items
    expect(state.items.find((i) => i.id === 'personal-identity')?.completedAt).toBe(1000)
    expect(state.items.find((i) => i.id === 'personal-memory')?.completedAt).toBe(2000)
    // per-category tallies (two in make-it-personal, one in instant-tools, none in daily-briefing)
    expect(state.categories.find((c) => c.id === 'make-it-personal')?.completed).toBe(2)
    expect(state.categories.find((c) => c.id === 'instant-tools')?.completed).toBe(1)
    expect(state.categories.find((c) => c.id === 'daily-briefing')?.completed).toBe(0)
    // an item absent from the map stays null
    expect(state.items.find((i) => i.id === 'personal-daily-note')?.completedAt).toBe(null)
  })

  it('ignores completion entries for ids not in the catalog', () => {
    const state = buildTutorialState(new Map<string, number>([
      ['not-a-real-item', 500],
      ['also-fake', 999],
      ['personal-identity', 100]
    ]))
    expect(state.completed).toBe(1) // only the real id counts
    expect(state.total).toBe(totalItems) // phantom ids do not add items
    expect(state.items.some((i) => i.id === 'not-a-real-item')).toBe(false)
  })

  it('treats a completedAt of 0 as completed, not as missing', () => {
    // 0 is a valid epoch timestamp; the impl uses `?? null`, so a genuine 0 must
    // survive and count. A `|| null` bug would wrongly drop it as incomplete.
    const state = buildTutorialState(new Map<string, number>([['personal-identity', 0]]))
    expect(state.items.find((i) => i.id === 'personal-identity')?.completedAt).toBe(0)
    expect(state.completed).toBe(1)
    expect(state.categories.find((c) => c.id === 'make-it-personal')?.completed).toBe(1)
  })

  it('gives every item a real categoryId, title and prompt', () => {
    const state = buildTutorialState(new Map())
    const categoryIds = new Set(TUTORIAL_CATALOG.map((c) => c.id))
    for (const item of state.items) {
      expect(categoryIds.has(item.categoryId)).toBe(true)
      expect(item.title.length).toBeGreaterThan(0)
      expect(item.prompt.length).toBeGreaterThan(0)
      expect(isTutorialItem(item.id)).toBe(true)
    }
  })
})
