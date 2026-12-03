import { describe, expect, it } from 'vitest'
import { removeChipLabel, splitChipOverflow, focusAfterRemove, CHIP_ADD_MS, CHIP_REMOVE_MS } from './chipModel'

describe('chip constants', () => {
  it('matches the 13.28 spec', () => {
    expect(CHIP_ADD_MS).toBe(160)
    expect(CHIP_REMOVE_MS).toBe(120)
  })
})

describe('removeChipLabel', () => {
  it('names the remove button after the chip', () => {
    expect(removeChipLabel('Q3-report.pdf')).toBe('Remove Q3-report.pdf')
  })
})

describe('splitChipOverflow', () => {
  it('overflows nothing when the list fits', () => {
    expect(splitChipOverflow([1, 2, 3], 5)).toEqual({ visible: [1, 2, 3], overflow: [], overflowCount: 0 })
    expect(splitChipOverflow([1, 2, 3], 3)).toEqual({ visible: [1, 2, 3], overflow: [], overflowCount: 0 })
  })

  it('splits the tail into a "+N" overflow', () => {
    expect(splitChipOverflow([1, 2, 3, 4, 5, 6], 3)).toEqual({
      visible: [1, 2, 3],
      overflow: [4, 5, 6],
      overflowCount: 3,
    })
  })

  it('treats a non-positive max as no overflow', () => {
    expect(splitChipOverflow([1, 2], 0)).toEqual({ visible: [1, 2], overflow: [], overflowCount: 0 })
    expect(splitChipOverflow([1, 2], -1)).toEqual({ visible: [1, 2], overflow: [], overflowCount: 0 })
  })
})

describe('focusAfterRemove', () => {
  it('focuses the chip that slides into place', () => {
    expect(focusAfterRemove(1, 3)).toBe(1)
  })

  it('focuses the new last chip when the tail was removed', () => {
    expect(focusAfterRemove(3, 3)).toBe(2)
  })

  it('returns -1 when the group is now empty', () => {
    expect(focusAfterRemove(0, 0)).toBe(-1)
  })

  it('clamps a negative index to the first chip', () => {
    expect(focusAfterRemove(-2, 2)).toBe(0)
  })
})
