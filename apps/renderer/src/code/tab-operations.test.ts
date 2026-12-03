import { describe, expect, it } from 'vitest'
import {
  closeAllTabs,
  closeOthers,
  closeToRight,
  mruSelect,
  nextActiveTab,
  orderByPins,
  pruneMru,
  pushMru,
  reorderTabs,
  togglePinned
} from './tab-operations'

const set = (...paths: string[]): ReadonlySet<string> => new Set(paths)

describe('orderByPins', () => {
  it('floats pinned tabs to a contiguous prefix, keeping each group in order', () => {
    expect(orderByPins(['a', 'b', 'c', 'd'], set('b', 'd'))).toEqual(['b', 'd', 'a', 'c'])
  })

  it('is a stable no-op when nothing is pinned', () => {
    expect(orderByPins(['a', 'b', 'c'], set())).toEqual(['a', 'b', 'c'])
  })
})

describe('reorderTabs', () => {
  it('moves a tab forward, inserting it after the drop target', () => {
    expect(reorderTabs(['a', 'b', 'c', 'd'], 'a', 'c', set())).toEqual(['b', 'c', 'a', 'd'])
  })

  it('moves a tab backward, inserting it before the drop target', () => {
    expect(reorderTabs(['a', 'b', 'c', 'd'], 'd', 'b', set())).toEqual(['a', 'd', 'b', 'c'])
  })

  it('re-asserts the pinned prefix so a drag can never interleave the regions', () => {
    // Drag the plain tab 'c' ahead of the pinned 'a' — orderByPins pushes it back
    // below every pin instead of letting it land inside the pinned region.
    expect(reorderTabs(['a', 'b', 'c'], 'c', 'a', set('a', 'b'))).toEqual(['a', 'b', 'c'])
  })

  it('is a no-op for an unknown or self target', () => {
    expect(reorderTabs(['a', 'b'], 'a', 'a', set())).toEqual(['a', 'b'])
    expect(reorderTabs(['a', 'b'], 'x', 'b', set())).toEqual(['a', 'b'])
  })
})

describe('togglePinned', () => {
  it('adds an unpinned path and removes a pinned one without mutating the input', () => {
    const pinned = set('a')
    const added = togglePinned(pinned, 'b')
    expect([...added].sort()).toEqual(['a', 'b'])
    expect(togglePinned(added, 'a')).toEqual(set('b'))
    expect([...pinned]).toEqual(['a']) // original untouched
  })
})

describe('bulk close protects pinned and dirty tabs (§7.9)', () => {
  it('closeOthers keeps the target plus every protected tab', () => {
    // 'a' pinned, 'd' dirty → both survive alongside the kept 'c'.
    expect(closeOthers(['a', 'b', 'c', 'd'], 'c', set('a', 'd'))).toEqual(['a', 'c', 'd'])
  })

  it('closeToRight keeps up to the anchor and any protected tab to its right', () => {
    expect(closeToRight(['a', 'b', 'c', 'd'], 'b', set('d'))).toEqual(['a', 'b', 'd'])
  })

  it('closeToRight is a no-op for an unknown anchor', () => {
    expect(closeToRight(['a', 'b'], 'x', set())).toEqual(['a', 'b'])
  })

  it('closeAllTabs keeps only protected tabs', () => {
    expect(closeAllTabs(['a', 'b', 'c'], set('b'))).toEqual(['b'])
    expect(closeAllTabs(['a', 'b'], set())).toEqual([])
  })
})

describe('MRU order', () => {
  it('pushes the most-recent tab to the front and de-duplicates', () => {
    expect(pushMru(['b', 'c'], 'a')).toEqual(['a', 'b', 'c'])
    expect(pushMru(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b'])
  })

  it('prunes tabs that are no longer open', () => {
    expect(pruneMru(['a', 'b', 'c'], set('a', 'c'))).toEqual(['a', 'c'])
  })
})

describe('nextActiveTab', () => {
  it('keeps the current tab active when it survives the close', () => {
    expect(nextActiveTab(['a', 'b', 'c'], 'b', ['b', 'a', 'c'])).toBe('b')
  })

  it('falls to the most-recently-used surviving tab when the active one closed', () => {
    // Active 'b' is gone; MRU says 'c' was used more recently than 'a'.
    expect(nextActiveTab(['a', 'c'], 'b', ['b', 'c', 'a'])).toBe('c')
  })

  it('falls back to the last remaining tab when MRU knows none of them', () => {
    expect(nextActiveTab(['a', 'c'], 'b', ['b'])).toBe('c')
  })

  it('returns null for an empty strip', () => {
    expect(nextActiveTab([], 'b', ['b'])).toBeNull()
  })
})

describe('mruSelect (Ctrl+Tab switcher)', () => {
  const order = ['a', 'b', 'c'] // a = current (MRU head)

  it('step 0 is the current tab, step 1 the previously-used tab', () => {
    expect(mruSelect(order, 0)).toBe('a')
    expect(mruSelect(order, 1)).toBe('b')
    expect(mruSelect(order, 2)).toBe('c')
  })

  it('wraps forward past the end', () => {
    expect(mruSelect(order, 3)).toBe('a')
    expect(mruSelect(order, 4)).toBe('b')
  })

  it('walks backward with a negative step (Ctrl+Shift+Tab)', () => {
    expect(mruSelect(order, -1)).toBe('c')
    expect(mruSelect(order, -2)).toBe('b')
  })

  it('returns null for an empty snapshot', () => {
    expect(mruSelect([], 1)).toBeNull()
  })
})
