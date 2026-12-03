import { describe, expect, it } from 'vitest'
import { clampFraction, filledTicks, dialArc } from './progressModel'

describe('clampFraction', () => {
  it('is 0 for a non-positive max', () => {
    expect(clampFraction(5, 0)).toBe(0)
    expect(clampFraction(5, -10)).toBe(0)
  })

  it('is 0 for a non-finite value', () => {
    expect(clampFraction(Number.NaN, 10)).toBe(0)
    expect(clampFraction(Number.POSITIVE_INFINITY, 10)).toBe(0)
  })

  it('clamps below 0 and above 1', () => {
    expect(clampFraction(-4, 10)).toBe(0)
    expect(clampFraction(40, 10)).toBe(1)
  })

  it('returns the plain ratio inside the range', () => {
    expect(clampFraction(3, 6)).toBe(0.5)
    expect(clampFraction(1, 4)).toBe(0.25)
  })
})

describe('filledTicks', () => {
  it('rounds to the nearest tick', () => {
    expect(filledTicks(0, 100, 24)).toBe(0)
    expect(filledTicks(100, 100, 24)).toBe(24)
    expect(filledTicks(50, 100, 24)).toBe(12)
    // 0.52 * 48 = 24.96 -> 25
    expect(filledTicks(52, 100, 48)).toBe(25)
  })

  it('never exceeds the tick count even when over max', () => {
    expect(filledTicks(999, 100, 12)).toBe(12)
  })

  it('is 0 for a degenerate max', () => {
    expect(filledTicks(5, 0, 12)).toBe(0)
  })
})

describe('dialArc', () => {
  it('insets the radius by half the stroke', () => {
    expect(dialArc(20, 2, 0, 100).r).toBe(9)
    expect(dialArc(16, 2, 0, 100).r).toBe(7)
  })

  it('computes the circumference from the inset radius', () => {
    const { r, circumference } = dialArc(20, 2, 0, 100)
    expect(circumference).toBeCloseTo(2 * Math.PI * r, 10)
  })

  it('offsets the full circumference at 0 and none at max', () => {
    const empty = dialArc(20, 2, 0, 100)
    expect(empty.dashoffset).toBeCloseTo(empty.circumference, 10)
    const full = dialArc(20, 2, 100, 100)
    expect(full.dashoffset).toBeCloseTo(0, 10)
  })

  it('offsets half the circumference at the midpoint', () => {
    const half = dialArc(20, 2, 50, 100)
    expect(half.dashoffset).toBeCloseTo(half.circumference / 2, 10)
  })
})
