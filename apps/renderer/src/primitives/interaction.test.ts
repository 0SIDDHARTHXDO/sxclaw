import { describe, expect, it } from 'vitest'
import {
  BUTTON_SIZE,
  FIELD_SIZE,
  ICON_BUTTON_SIZE,
  MIN_HIT_TARGET,
  disabledProps,
  hitSlop,
  travellingSegment,
} from './interaction'

describe('control sizes (13.1–13.4)', () => {
  it('matches the PRD size tables exactly', () => {
    expect(BUTTON_SIZE).toEqual({ s: 24, m: 28, l: 32, xl: 40 })
    expect(ICON_BUTTON_SIZE).toEqual({ xs: 20, s: 24, m: 28, l: 32 })
    expect(FIELD_SIZE).toEqual({ xs: 24, s: 28, m: 32 })
  })
})

describe('hitSlop', () => {
  it('pads sub-24 controls up to the 24 px minimum, centred', () => {
    expect(hitSlop(20)).toBe(2) // 20 + 2 + 2 = 24
    expect(hitSlop(16)).toBe(4)
  })
  it('adds nothing once the control already meets the minimum', () => {
    expect(hitSlop(MIN_HIT_TARGET)).toBe(0)
    expect(hitSlop(28)).toBe(0)
    expect(hitSlop(40)).toBe(0)
  })
  it('is safe for malformed sizes', () => {
    expect(hitSlop(Number.NaN)).toBe(0)
  })
})

describe('disabledProps', () => {
  it('disables via aria-disabled, never the bare attribute, and keeps focusability off the tab order', () => {
    const p = disabledProps(true)
    expect(p['aria-disabled']).toBe(true)
    expect(p.tabIndex).toBe(-1)
    expect('disabled' in p).toBe(false)
  })
  it('is empty when enabled', () => {
    expect(disabledProps(false)).toEqual({})
  })
})

describe('travellingSegment', () => {
  it('lights a contiguous 3-tick segment that advances by step', () => {
    expect(travellingSegment(12, 3, 0)).toEqual([0, 1, 2])
    expect(travellingSegment(12, 3, 1)).toEqual([1, 2, 3])
  })
  it('wraps seamlessly around the end so the loop never breaks', () => {
    expect(travellingSegment(12, 3, 11)).toEqual([0, 1, 11])
    expect(travellingSegment(12, 3, 12)).toEqual([0, 1, 2])
  })
  it('clamps a segment wider than the track and handles negative steps', () => {
    expect(travellingSegment(3, 9, 0)).toEqual([0, 1, 2])
    expect(travellingSegment(12, 3, -1)).toEqual([0, 1, 11])
  })
})
