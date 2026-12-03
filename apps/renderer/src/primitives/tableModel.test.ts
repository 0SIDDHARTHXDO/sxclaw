import { describe, expect, it } from 'vitest'
import {
  cycleSort,
  ariaSort,
  compareCells,
  sortRows,
  selectionSummary,
  toggleSelection,
  toggleAll,
  clampColumnWidth,
  resizeColumn,
  shouldVirtualize,
  virtualWindow,
  MIN_COLUMN_WIDTH,
  VIRTUALIZE_THRESHOLD,
} from './tableModel'

describe('cycleSort', () => {
  it('goes unsorted → asc → desc → cleared for the same column', () => {
    const a = cycleSort(null, 'name')
    expect(a).toEqual({ columnId: 'name', direction: 'asc' })
    const b = cycleSort(a, 'name')
    expect(b).toEqual({ columnId: 'name', direction: 'desc' })
    expect(cycleSort(b, 'name')).toBeNull()
  })
  it('starts a new column at asc regardless of the previous sort', () => {
    expect(cycleSort({ columnId: 'name', direction: 'desc' }, 'size')).toEqual({ columnId: 'size', direction: 'asc' })
  })
})

describe('ariaSort', () => {
  it('maps the active sort to the aria value and none otherwise', () => {
    const s = { columnId: 'name', direction: 'asc' } as const
    expect(ariaSort(s, 'name')).toBe('ascending')
    expect(ariaSort({ columnId: 'name', direction: 'desc' }, 'name')).toBe('descending')
    expect(ariaSort(s, 'size')).toBe('none')
    expect(ariaSort(null, 'name')).toBe('none')
  })
})

describe('compareCells', () => {
  it('orders numbers numerically and text naturally, nullish last', () => {
    expect(compareCells(2, 10)).toBeLessThan(0)
    expect(compareCells('file2', 'file10')).toBeLessThan(0)
    expect(compareCells(null, 5)).toBe(1)
    expect(compareCells(5, undefined)).toBe(-1)
    expect(compareCells(null, undefined)).toBe(0)
  })
})

describe('sortRows', () => {
  const rows = [
    { id: 'a', n: 3 },
    { id: 'b', n: 1 },
    { id: 'c', n: 1 },
    { id: 'd', n: 2 },
  ]
  it('sorts ascending and is stable on ties', () => {
    expect(sortRows(rows, (r) => r.n, 'asc').map((r) => r.id)).toEqual(['b', 'c', 'd', 'a'])
  })
  it('sorts descending and does not mutate the input', () => {
    const out = sortRows(rows, (r) => r.n, 'desc')
    expect(out.map((r) => r.id)).toEqual(['a', 'd', 'b', 'c'])
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('selection', () => {
  it('summarises none/some/all', () => {
    expect(selectionSummary(0, 5)).toBe('none')
    expect(selectionSummary(2, 5)).toBe('some')
    expect(selectionSummary(5, 5)).toBe('all')
    expect(selectionSummary(1, 0)).toBe('none')
  })
  it('toggles a single id in and out', () => {
    expect(toggleSelection(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleSelection(['a', 'b'], 'a')).toEqual(['b'])
  })
  it('selects all, then clears when everything is already selected', () => {
    expect(toggleAll([], ['a', 'b'])).toEqual(['a', 'b'])
    expect(toggleAll(['a', 'b'], ['a', 'b'])).toEqual([])
    expect(toggleAll(['a'], ['a', 'b'])).toEqual(['a', 'b'])
  })
})

describe('column widths', () => {
  it('clamps to the minimum and rounds', () => {
    expect(clampColumnWidth(30)).toBe(MIN_COLUMN_WIDTH)
    expect(clampColumnWidth(120.6)).toBe(121)
    expect(clampColumnWidth(NaN)).toBe(MIN_COLUMN_WIDTH)
  })
  it('resizes one column by a delta, leaving the rest', () => {
    expect(resizeColumn({ name: 200, size: 100 }, 'name', 200, 40)).toEqual({ name: 240, size: 100 })
    expect(resizeColumn({ name: 200 }, 'name', 200, -300).name).toBe(MIN_COLUMN_WIDTH)
  })
})

describe('virtualisation', () => {
  it('only virtualises past the threshold', () => {
    expect(shouldVirtualize(VIRTUALIZE_THRESHOLD)).toBe(false)
    expect(shouldVirtualize(VIRTUALIZE_THRESHOLD + 1)).toBe(true)
  })
  it('windows the visible slice with overscan and reports offset + total', () => {
    const w = virtualWindow(400, 200, 40, 100, 6)
    // first visible = 400/40 = 10; start = 10-6 = 4; end = 10 + ceil(200/40) + 6 = 21
    expect(w.startIndex).toBe(4)
    expect(w.endIndex).toBe(21)
    expect(w.offsetTop).toBe(160)
    expect(w.totalHeight).toBe(4000)
  })
  it('clamps the window to the row range at the top and bottom', () => {
    expect(virtualWindow(0, 200, 40, 100, 6).startIndex).toBe(0)
    expect(virtualWindow(100000, 200, 40, 100, 6).endIndex).toBe(100)
  })
  it('is empty for a zero row height or no rows', () => {
    expect(virtualWindow(0, 200, 0, 100)).toEqual({ startIndex: 0, endIndex: 0, offsetTop: 0, totalHeight: 0 })
    expect(virtualWindow(0, 200, 40, 0).totalHeight).toBe(0)
  })
})
