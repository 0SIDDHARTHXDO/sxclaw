// Display arrangement model tests (PRD §11.2). Pure/node-env. Covers the responsive box height,
// the resolution formatter, empty input, single/dual arrangements (scale, scaled rects, numbering),
// and a display placed left of the primary (origin normalised so no tile goes negative).
import { describe, expect, it } from 'vitest'
import {
  ARRANGEMENT_HEIGHT_COMPACT_PX,
  ARRANGEMENT_HEIGHT_PX,
  arrangementHeight,
  formatResolution,
  layoutArrangement,
  type DisplayInput,
} from './displayArrangementModel'

describe('arrangementHeight', () => {
  it('is compact under 1280 px, full at or above', () => {
    expect(arrangementHeight(1024)).toBe(ARRANGEMENT_HEIGHT_COMPACT_PX)
    expect(arrangementHeight(1279)).toBe(160)
    expect(arrangementHeight(1280)).toBe(ARRANGEMENT_HEIGHT_PX)
    expect(arrangementHeight(1920)).toBe(200)
  })
})

describe('formatResolution', () => {
  it('joins with the multiplication sign', () => {
    expect(formatResolution(2560, 1440)).toBe('2560 × 1440')
  })
})

/* @APPEND-DISPLAY-TEST */

describe('layoutArrangement', () => {
  it('returns an empty box for no displays', () => {
    expect(layoutArrangement([])).toEqual({ width: 0, height: 0, scale: 1, tiles: [] })
  })

  it('scales a single display to the target height', () => {
    const one: DisplayInput[] = [{ id: 'a', name: 'Display 1', bounds: { x: 0, y: 0, width: 2560, height: 1440 }, primary: true }]
    const r = layoutArrangement(one, 200)
    expect(r.scale).toBeCloseTo(200 / 1440, 6)
    expect(r.height).toBe(200)
    expect(r.width).toBe(356)
    expect(r.tiles).toHaveLength(1)
    expect(r.tiles[0]).toMatchObject({ id: 'a', index: 1, left: 0, top: 0, width: 356, height: 200, primary: true, resolution: '2560 × 1440' })
  })

  it('lays two side-by-side displays and numbers them left-to-right', () => {
    const two: DisplayInput[] = [
      { id: 'a', name: 'Display 1', bounds: { x: 0, y: 0, width: 2560, height: 1440 }, primary: true },
      { id: 'b', name: 'Display 2', bounds: { x: 2560, y: 0, width: 1920, height: 1080 } },
    ]
    const r = layoutArrangement(two, 200)
    expect(r.width).toBe(622)
    expect(r.height).toBe(200)
    const a = r.tiles.find((t) => t.id === 'a')
    const b = r.tiles.find((t) => t.id === 'b')
    expect(a).toMatchObject({ index: 1, left: 0, width: 356, height: 200 })
    expect(b).toMatchObject({ index: 2, left: 356, top: 0, width: 267, height: 150, resolution: '1920 × 1080' })
  })

  it('normalises a display placed left of the primary (no negative offset)', () => {
    const two: DisplayInput[] = [
      { id: 'p', name: 'Primary', bounds: { x: 0, y: 0, width: 2560, height: 1440 }, primary: true },
      { id: 'l', name: 'Left', bounds: { x: -1920, y: 0, width: 1920, height: 1080 } },
    ]
    const r = layoutArrangement(two, 200)
    const l = r.tiles.find((t) => t.id === 'l')
    const p = r.tiles.find((t) => t.id === 'p')
    expect(l).toMatchObject({ index: 1, left: 0 })
    expect(p).toMatchObject({ index: 2, left: 267 })
    expect(r.tiles.every((t) => t.left >= 0 && t.top >= 0)).toBe(true)
  })
})

