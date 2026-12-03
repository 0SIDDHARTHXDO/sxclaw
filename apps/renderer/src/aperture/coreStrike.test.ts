import { describe, expect, it } from 'vitest'
import {
  STRIKE_ARC_RADIAL,
  STRIKE_ARC_ROTATION,
  STRIKE_FLASH_MS,
  STRIKE_HOLD_MS,
  cubicBezier,
  headFlash,
  strikeArcOffset,
} from './coreStrike'

describe('strikeArcOffset', () => {
  it('is at rest for amplitude 0 and at the 3.3 peak for amplitude 1', () => {
    expect(strikeArcOffset(0)).toEqual({ radial: 0, rotation: 0 })
    expect(strikeArcOffset(1)).toEqual({ radial: STRIKE_ARC_RADIAL, rotation: STRIKE_ARC_ROTATION })
    expect(STRIKE_ARC_RADIAL).toBe(2.5)
    expect(STRIKE_ARC_ROTATION).toBe(9)
  })

  it('scales linearly with the spring amplitude (incl. overshoot > 1)', () => {
    expect(strikeArcOffset(0.5)).toEqual({ radial: 1.25, rotation: 4.5 })
    const over = strikeArcOffset(1.2)
    expect(over.radial).toBeCloseTo(3)
    expect(over.rotation).toBeCloseTo(10.8)
  })
})

describe('cubicBezier', () => {
  it('pins the endpoints and clamps outside [0,1]', () => {
    const f = cubicBezier(0.3, 0, 0.8, 0.15)
    expect(f(0)).toBe(0)
    expect(f(1)).toBe(1)
    expect(f(-0.5)).toBe(0)
    expect(f(2)).toBe(1)
  })

  it('reproduces the linear curve as the identity', () => {
    const linear = cubicBezier(0, 0, 1, 1)
    for (const x of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(linear(x)).toBeCloseTo(x, 4)
    }
  })

  it('is monotonic non-decreasing for ease.exit', () => {
    const f = cubicBezier(0.3, 0, 0.8, 0.15)
    let prev = -1
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const y = f(Math.min(1, x))
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9)
      prev = y
    }
  })
})

describe('headFlash', () => {
  it('is full white at fire and fully decayed by 260 ms', () => {
    expect(STRIKE_FLASH_MS).toBe(260)
    expect(STRIKE_HOLD_MS).toBe(90)
    expect(headFlash(0)).toBeCloseTo(1)
    expect(headFlash(STRIKE_FLASH_MS)).toBeCloseTo(0)
    expect(headFlash(STRIKE_FLASH_MS + 100)).toBe(0)
    expect(headFlash(-50)).toBeCloseTo(1)
  })

  it('decays monotonically toward zero across the window', () => {
    let prev = 2
    for (let ms = 0; ms <= STRIKE_FLASH_MS; ms += 20) {
      const f = headFlash(ms)
      expect(f).toBeLessThanOrEqual(prev + 1e-9)
      expect(f).toBeGreaterThanOrEqual(0)
      prev = f
    }
  })
})
