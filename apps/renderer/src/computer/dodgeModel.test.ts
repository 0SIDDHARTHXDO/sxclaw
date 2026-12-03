// Custody Pill dodging tests (PRD §13.30). Pure/node-env. Verifies "under the pill" hit-testing with
// margin, the away-from-target half choice, on-screen clamping, and the full computeDodge decision
// (null when clear; offset toward the far half when the target is under the pill).
import { describe, expect, it } from 'vitest'
import {
  CUSTODY_DODGE_LEAD_MS,
  DODGE_EDGE_PAD_PX,
  computeDodge,
  dodgeHalf,
  halfDockX,
  halfOf,
  targetUnderPill,
  type DodgeInput,
} from './dodgeModel'

// A 220 px pill docked top-centre on a 1440 px display, 12 px below the top edge.
const base: DodgeInput = {
  pill: { x: 610, y: 12, width: 220, height: 36 },
  target: { x: 700, y: 20 },
  displayWidth: 1440,
}

describe('constants', () => {
  it('leads the action by 150 ms (§13.30)', () => {
    expect(CUSTODY_DODGE_LEAD_MS).toBe(150)
  })
})

describe('halfOf', () => {
  it('splits at the midpoint, ties to the right', () => {
    expect(halfOf(300, 1440)).toBe('left')
    expect(halfOf(1200, 1440)).toBe('right')
    expect(halfOf(720, 1440)).toBe('right')
  })
})

describe('targetUnderPill', () => {
  it('is true for a point inside the pill rect', () => {
    expect(targetUnderPill(base)).toBe(true)
  })
  it('is false for a point well below the top band', () => {
    expect(targetUnderPill({ ...base, target: { x: 700, y: 400 } })).toBe(false)
  })
  it('is false for a point left of the pill', () => {
    expect(targetUnderPill({ ...base, target: { x: 200, y: 20 } })).toBe(false)
  })
  it('honours the margin at the edge', () => {
    expect(targetUnderPill({ ...base, target: { x: 600, y: 20 }, margin: 12 })).toBe(true)
    expect(targetUnderPill({ ...base, target: { x: 600, y: 20 }, margin: 0 })).toBe(false)
  })
})

describe('dodgeHalf', () => {
  it('moves away from the target', () => {
    expect(dodgeHalf({ ...base, target: { x: 300, y: 20 } })).toBe('right')
    expect(dodgeHalf({ ...base, target: { x: 1200, y: 20 } })).toBe('left')
  })
})

describe('halfDockX', () => {
  it('centres the pill in the chosen half', () => {
    expect(halfDockX('left', 220, 1440)).toBe(250) // 360 - 110
    expect(halfDockX('right', 220, 1440)).toBe(970) // 1080 - 110
  })
  it('clamps to stay on a narrow display', () => {
    expect(halfDockX('left', 220, 300)).toBe(DODGE_EDGE_PAD_PX)
    expect(halfDockX('right', 220, 300)).toBe(68) // 300 - 220 - 12
  })
})

describe('computeDodge', () => {
  it('returns null when the target is not under the pill', () => {
    expect(computeDodge({ ...base, target: { x: 100, y: 400 } })).toBeNull()
  })
  it('slides to the far half when the target is under the pill', () => {
    const r = computeDodge(base)
    expect(r).not.toBeNull()
    expect(r?.half).toBe('right')
    expect(r?.x).toBe(970)
    expect(r?.offsetX).toBe(360) // 970 - 610
  })
})
