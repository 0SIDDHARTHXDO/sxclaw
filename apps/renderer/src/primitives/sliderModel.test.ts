import { describe, expect, it } from 'vitest'
import {
  clampToRange,
  snapToStep,
  normalizeSliderValue,
  sliderPercent,
  sliderKeyToValue,
  valueFromPointer,
  sliderTicks,
} from './sliderModel'

describe('clampToRange', () => {
  it('clamps below/above and passes through inside', () => {
    expect(clampToRange(-5, 0, 10)).toBe(0)
    expect(clampToRange(15, 0, 10)).toBe(10)
    expect(clampToRange(4, 0, 10)).toBe(4)
  })
  it('falls back to min for non-finite input', () => {
    expect(clampToRange(NaN, 2, 10)).toBe(2)
  })
})

describe('snapToStep', () => {
  it('snaps to the nearest step from min', () => {
    expect(snapToStep(7, 0, 5)).toBe(5)
    expect(snapToStep(8, 0, 5)).toBe(10)
    expect(snapToStep(2.4, 0, 1)).toBe(2)
  })
  it('is a no-op when step is not positive', () => {
    expect(snapToStep(3.3, 0, 0)).toBe(3.3)
  })
})

describe('normalizeSliderValue', () => {
  it('clamps then snaps then clamps so it never overshoots', () => {
    expect(normalizeSliderValue(9.9, 0, 10, 5)).toBe(10)
    expect(normalizeSliderValue(-3, 0, 10, 2)).toBe(0)
    expect(normalizeSliderValue(6, 0, 10, 4)).toBe(8)
  })
})

describe('sliderPercent', () => {
  it('maps value to 0–100', () => {
    expect(sliderPercent(0, 0, 200)).toBe(0)
    expect(sliderPercent(100, 0, 200)).toBe(50)
    expect(sliderPercent(200, 0, 200)).toBe(100)
  })
  it('returns 0 for a degenerate range', () => {
    expect(sliderPercent(5, 5, 5)).toBe(0)
  })
})

describe('sliderKeyToValue', () => {
  const range = { min: 0, max: 100, step: 2 }
  it('arrows step by one step', () => {
    expect(sliderKeyToValue('ArrowRight', 50, range)).toBe(52)
    expect(sliderKeyToValue('ArrowDown', 50, range)).toBe(48)
  })
  it('Page Up/Down step by ten steps', () => {
    expect(sliderKeyToValue('PageUp', 50, range)).toBe(70)
    expect(sliderKeyToValue('PageDown', 50, range)).toBe(30)
  })
  it('Home/End jump to the ends and clamp', () => {
    expect(sliderKeyToValue('Home', 50, range)).toBe(0)
    expect(sliderKeyToValue('End', 50, range)).toBe(100)
    expect(sliderKeyToValue('ArrowRight', 100, range)).toBe(100)
  })
  it('returns null for an unhandled key', () => {
    expect(sliderKeyToValue('Enter', 50, range)).toBeNull()
  })
})

describe('valueFromPointer', () => {
  const range = { min: 0, max: 100, step: 1 }
  it('maps clientX within the track to a value', () => {
    expect(valueFromPointer(150, { left: 100, width: 200 }, range)).toBe(25)
    expect(valueFromPointer(300, { left: 100, width: 200 }, range)).toBe(100)
  })
  it('clamps a pointer outside the track', () => {
    expect(valueFromPointer(50, { left: 100, width: 200 }, range)).toBe(0)
  })
  it('returns min for a zero-width track', () => {
    expect(valueFromPointer(150, { left: 100, width: 0 }, range)).toBe(0)
  })
})

describe('sliderTicks', () => {
  it('returns a percent per step boundary', () => {
    expect(sliderTicks(0, 10, 5)).toEqual([0, 50, 100])
  })
  it('returns [] when there are too many ticks or the range is degenerate', () => {
    expect(sliderTicks(0, 1000, 1)).toEqual([])
    expect(sliderTicks(5, 5, 1)).toEqual([])
    expect(sliderTicks(0, 10, 0)).toEqual([])
  })
})
