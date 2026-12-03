import { describe, expect, it } from 'vitest'
import { isSettled, SpringValue, stepSpring, type SpringState } from './spring'
import { spring } from './motion'

/** Integrate a spring from rest to `target` for `seconds` at 60 Hz. */
function settleFromRest(target: number, token: keyof typeof spring, seconds: number): SpringState {
  let state: SpringState = { value: 0, velocity: 0 }
  const dt = 1 / 60
  for (let t = 0; t < seconds; t += dt) state = stepSpring(state, target, spring[token], dt)
  return state
}

describe('stepSpring', () => {
  it('converges toward the target and comes to rest', () => {
    const s = settleFromRest(100, 'smooth', 4)
    expect(s.value).toBeCloseTo(100, 1)
    expect(Math.abs(s.velocity)).toBeLessThan(0.05)
  })

  it('stays finite and bounded under a huge frame (substepping keeps stiff springs stable)', () => {
    // strike is the stiffest spring (1100); a 1 s frame must not explode the integrator.
    const s = stepSpring({ value: 0, velocity: 0 }, 1, spring.strike, 1)
    expect(Number.isFinite(s.value)).toBe(true)
    expect(Number.isFinite(s.velocity)).toBe(true)
    expect(Math.abs(s.value)).toBeLessThan(10)
  })

  it('treats a negative dt as zero (no movement)', () => {
    const s = stepSpring({ value: 5, velocity: 3 }, 100, spring.smooth, -1)
    expect(s).toEqual({ value: 5, velocity: 3 })
  })

  it('does not overshoot wildly for a firm spring', () => {
    const s = settleFromRest(50, 'firm', 3)
    expect(s.value).toBeCloseTo(50, 1)
  })
})

describe('isSettled', () => {
  it('is true exactly at the target with no velocity', () => {
    expect(isSettled({ value: 10, velocity: 0 }, 10)).toBe(true)
  })
  it('is false while still far from the target', () => {
    expect(isSettled({ value: 0, velocity: 0 }, 10)).toBe(false)
  })
  it('is false when still moving fast even if near the value', () => {
    expect(isSettled({ value: 10, velocity: 2 }, 10)).toBe(false)
  })
})

describe('SpringValue', () => {
  it('starts at its initial value and is settled', () => {
    const sv = new SpringValue(7)
    expect(sv.value).toBe(7)
    expect(sv.tick(1 / 60)).toBe(false) // already at target -> not moving
  })

  it('moves toward a new target and reports motion until settled', () => {
    const sv = new SpringValue(0, 'snappy')
    sv.set(100)
    let moving = true
    let guard = 0
    while (moving && guard < 1000) {
      moving = sv.tick(1 / 60)
      guard++
    }
    expect(sv.value).toBeCloseTo(100, 1)
    expect(guard).toBeLessThan(1000)
  })

  it('jump() snaps with no residual velocity', () => {
    const sv = new SpringValue(0, 'smooth')
    sv.set(100)
    sv.tick(1 / 60) // build some velocity
    sv.jump(42)
    expect(sv.value).toBe(42)
    expect(sv.velocity).toBe(0)
    expect(sv.tick(1 / 60)).toBe(false)
  })

  it('retargeting mid-flight preserves velocity (interruptible motion)', () => {
    const sv = new SpringValue(0, 'smooth')
    sv.set(100)
    for (let i = 0; i < 5; i++) sv.tick(1 / 60)
    const vBefore = sv.velocity
    expect(vBefore).toBeGreaterThan(0)
    sv.set(0) // redirect; velocity must not reset to 0
    expect(sv.velocity).toBe(vBefore)
  })
})
