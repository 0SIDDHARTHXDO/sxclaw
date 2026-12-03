import { describe, expect, it } from 'vitest'
import { arcPath, coreGeometry, CORE_PX, polar, tickSegment } from './coreGeometry'

const CENTER = 24
function dist(p: { x: number; y: number }): number {
  return Math.round(Math.hypot(p.x - CENTER, p.y - CENTER) * 1e4) / 1e4
}

describe('polar', () => {
  it('places 0 deg at 3 o\'clock and -90 deg at 12 o\'clock', () => {
    expect(polar(10, 0)).toEqual({ x: 34, y: 24 })
    expect(polar(10, -90)).toEqual({ x: 24, y: 14 })
    expect(polar(10, 90)).toEqual({ x: 24, y: 34 })
    expect(polar(10, 180)).toEqual({ x: 14, y: 24 })
  })
})

describe('arcPath', () => {
  it('starts and ends on the circle of the given radius', () => {
    const p = arcPath(-90, 84, 12.5)
    const nums = p.match(/-?\d+(\.\d+)?/g)!.map(Number)
    const start = { x: nums[0]!, y: nums[1]! }
    const end = { x: nums[nums.length - 2]!, y: nums[nums.length - 1]! }
    expect(dist(start)).toBe(12.5)
    expect(dist(end)).toBe(12.5)
  })
  it('sets the large-arc flag only past 180 deg and sweep for direction', () => {
    expect(arcPath(0, 84, 12.5)).toContain(' 0 0 1 ')
    expect(arcPath(0, 200, 12.5)).toContain(' 0 1 1 ')
    expect(arcPath(0, -84, 12.5)).toContain(' 0 0 0 ')
  })
})

describe('tickSegment', () => {
  it('marks 0/12/24/36 as major and the rest minor', () => {
    expect(tickSegment(0).major).toBe(true)
    expect(tickSegment(12).major).toBe(true)
    expect(tickSegment(24).major).toBe(true)
    expect(tickSegment(36).major).toBe(true)
    expect(tickSegment(1).major).toBe(false)
    expect(tickSegment(11).major).toBe(false)
  })
  it('draws tick 0 straight up from the major inner radius to the outer radius', () => {
    const t = tickSegment(0)
    expect({ x: t.x1, y: t.y1 }).toEqual({ x: 24, y: 5.5 }) // major inner 18.5
    expect({ x: t.x2, y: t.y2 }).toEqual({ x: 24, y: 1.5 }) // outer 22.5
  })
  it('keeps minor ticks between the minor inner and outer radii', () => {
    const t = tickSegment(1)
    expect(dist({ x: t.x1, y: t.y1 })).toBe(19.5)
    expect(dist({ x: t.x2, y: t.y2 })).toBe(22.5)
  })
})

describe('coreGeometry', () => {
  it('draws 48 ticks at xl/l, 24 at m, and a ring instead at s', () => {
    expect(coreGeometry('xl').ticks).toHaveLength(48)
    expect(coreGeometry('l').ticks).toHaveLength(48)
    expect(coreGeometry('m').ticks).toHaveLength(24)
    expect(coreGeometry('s').ticks).toHaveLength(0)
    expect(coreGeometry('s').ringInsteadOfTicks).toBe(true)
    expect(coreGeometry('l').ringInsteadOfTicks).toBe(false)
  })
  it('keeps only even tick indices at the m size', () => {
    expect(coreGeometry('m').ticks.every((t) => t.index % 2 === 0)).toBe(true)
  })
  it('emits three aperture arcs centred at -90/30/150 and four custody arcs', () => {
    const g = coreGeometry('l')
    expect(g.arcs.map((a) => a.centerDeg)).toEqual([-90, 30, 150])
    expect(g.arcs).toHaveLength(3)
    expect(g.custodyArcs).toHaveLength(4)
  })
  it('scales pixel size and stroke widths to stay optically constant', () => {
    expect(CORE_PX).toEqual({ xl: 72, l: 48, m: 28, s: 16 })
    expect(coreGeometry('l').scale).toBe(1)
    expect(coreGeometry('xl').scale).toBe(1.5)
    // Arc stroke in user units = spec px / scale.
    expect(coreGeometry('l').arcStroke).toBe(2.25)
    expect(coreGeometry('xl').arcStroke).toBe(2) // 3 / 1.5
    expect(coreGeometry('m').arcStroke).toBe(3) // 1.75 / (28/48)
    expect(coreGeometry('s').arcStroke).toBe(4.5) // 1.5 / (16/48)
    expect(coreGeometry('l').tickStroke).toBe(1.25)
    expect(coreGeometry('l').custodyStroke).toBe(1)
  })
  it('centres the pupil with radius 2.25', () => {
    expect(coreGeometry('l').pupil).toEqual({ cx: 24, cy: 24, r: 2.25 })
  })
})
