import { describe, expect, it } from 'vitest'
import { edgeIndex, flipPlacement, isFocusable, nextEnabledIndex, typeAheadIndex, type MenuItemModel } from './menuModel'

const items: MenuItemModel[] = [
  { id: 'g', kind: 'group', label: 'Actions' },
  { id: 'a', label: 'Rename' },
  { id: 'b', label: 'Duplicate', disabled: true },
  { id: 's', kind: 'separator' },
  { id: 'c', label: 'Reveal' },
  { id: 'd', kind: 'submenu', label: 'Move to' },
]

describe('isFocusable', () => {
  it('accepts items and submenus, rejects separators, groups, disabled, and gaps', () => {
    expect(isFocusable(items[1])).toBe(true)
    expect(isFocusable(items[5])).toBe(true)
    expect(isFocusable(items[0])).toBe(false)
    expect(isFocusable(items[2])).toBe(false)
    expect(isFocusable(items[3])).toBe(false)
    expect(isFocusable(undefined)).toBe(false)
  })
})

describe('nextEnabledIndex / edgeIndex', () => {
  it('skips non-focusable rows moving down and wraps', () => {
    expect(nextEnabledIndex(items, -1, 1)).toBe(1) // first real item
    expect(nextEnabledIndex(items, 1, 1)).toBe(4) // skips disabled + separator
    expect(nextEnabledIndex(items, 5, 1)).toBe(1) // wrap to top
  })
  it('skips moving up and wraps', () => {
    expect(nextEnabledIndex(items, 4, -1)).toBe(1)
    expect(nextEnabledIndex(items, 1, -1)).toBe(5) // wrap to bottom
  })
  it('gives the first and last focusable rows', () => {
    expect(edgeIndex(items, 'first')).toBe(1)
    expect(edgeIndex(items, 'last')).toBe(5)
  })
})

describe('typeAheadIndex', () => {
  it('finds the next focusable label starting with the buffer, wrapping', () => {
    expect(typeAheadIndex(items, 'r', 0)).toBe(1) // Rename
    expect(typeAheadIndex(items, 'r', 1)).toBe(4) // Reveal (after Rename, wraps past submenu)
    expect(typeAheadIndex(items, 'm', 0)).toBe(5) // Move to (submenu focusable)
  })
  it('ignores disabled matches and returns -1 for no match', () => {
    expect(typeAheadIndex(items, 'd', 0)).toBe(-1) // Duplicate is disabled
    expect(typeAheadIndex(items, 'z', 0)).toBe(-1)
    expect(typeAheadIndex(items, '', 0)).toBe(-1)
  })
})

describe('flipPlacement', () => {
  it('opens down-right when there is room', () => {
    expect(flipPlacement({ x: 100, y: 100, w: 200, h: 300, vw: 1000, vh: 800 })).toEqual({ left: 100, top: 100 })
  })
  it('flips left and up near the far edges', () => {
    const p = flipPlacement({ x: 960, y: 780, w: 200, h: 300, vw: 1000, vh: 800 })
    expect(p.left).toBe(760) // 960 - 200
    expect(p.top).toBe(480) // 780 - 300
  })
  it('clamps to the 8 px margin when the surface cannot fully fit', () => {
    const p = flipPlacement({ x: 5, y: 5, w: 200, h: 300, vw: 210, vh: 320 })
    expect(p.left).toBe(8)
    expect(p.top).toBe(8)
  })
})
