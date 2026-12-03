import { describe, expect, it } from 'vitest'
import { computeVisibleCount, rowWidth } from './tabsModel'

describe('rowWidth', () => {
  it('sums widths plus the gaps between them', () => {
    expect(rowWidth([100, 80, 60], 12)).toBe(100 + 12 + 80 + 12 + 60) // 264
    expect(rowWidth([], 12)).toBe(0)
    expect(rowWidth([100], 12)).toBe(100) // no gap for a single tab
    expect(rowWidth([100, 80, 60], 12, 2)).toBe(100 + 12 + 80) // first 2 only
  })
})

describe('computeVisibleCount', () => {
  const widths = [100, 80, 60, 90]
  it('shows all tabs and no More button when the row fits', () => {
    expect(computeVisibleCount(widths, 12, 1000, 40)).toBe(4)
    expect(computeVisibleCount(widths, 12, rowWidth(widths, 12), 40)).toBe(4) // exact fit
  })
  it('reserves room for More and fits what it can when the row overflows', () => {
    // budget = 300 - 40 - 12 = 248 → 100, +12+80=192, +12+60=264 > 248 → 2 tabs
    expect(computeVisibleCount(widths, 12, 300, 40)).toBe(2)
  })
  it('can collapse every tab when even the first will not fit', () => {
    expect(computeVisibleCount(widths, 12, 90, 40)).toBe(0) // budget 38 < 100
  })
  it('handles an empty tab set', () => {
    expect(computeVisibleCount([], 12, 500, 40)).toBe(0)
  })
})
