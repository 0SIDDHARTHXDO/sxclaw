import { describe, expect, it } from 'vitest'
import { historyActionSucceeded, historyAfterMutation, historyWindow, mergeHistoryPage } from './history-model'

describe('windowed local history', () => {
  it('bounds rendered rows for 100,000 histories using actual observed row height', () => {
    for (const rowHeight of [28, 36, 44, 61.5]) {
      const range = historyWindow(100_000, 60_000 * rowHeight, 550, rowHeight)
      expect(range.end - range.start).toBeLessThanOrEqual(Math.ceil(550 / rowHeight) + 10)
      expect(range.before + (range.end - range.start) * rowHeight + range.after).toBe(range.total)
      expect(range.total).toBe(100_000 * rowHeight)
      expect(range.start).toBe(59_995)
    }
  })
  it('handles empty lists, unknown estimates and stale offsets after filtering', () => {
    expect(historyWindow(0, 0, 500)).toMatchObject({ start: 0, end: 0, before: 0, after: 0 })
    expect(historyWindow(5, 200_000, 500, 0)).toMatchObject({ start: 5, end: 5, total: 180 })
    expect(historyWindow(5, -10, 500, NaN)).toMatchObject({ start: 0, end: 5 })
  })
  it('merges overlapping live pages without JS re-sorting or duplicate rows', () => {
    expect(mergeHistoryPage([{ id: 'b', title: 'old' }, { id: 'a', title: 'A' }], [{ id: 'a', title: 'updated' }, { id: 'c', title: 'C' }]))
      .toEqual([{ id: 'b', title: 'old' }, { id: 'a', title: 'updated' }, { id: 'c', title: 'C' }])
  })
  it('keeps failed rename/archive/delete data and treats void as a failure', async () => {
    const sessions = [{ id: 'keep' }, { id: 'other' }]
    for (const action of [async () => false, async () => {}, async (): Promise<boolean> => { throw new Error('locked') }]) {
      const result = await historyActionSucceeded(action)
      expect(result).toBe(false)
      expect(historyAfterMutation(sessions, 'keep', result)).toBe(sessions)
    }
    const result = await historyActionSucceeded(async () => true)
    expect(historyAfterMutation(sessions, 'keep', result)).toEqual([{ id: 'other' }])
    expect(sessions).toHaveLength(2)
  })
})
