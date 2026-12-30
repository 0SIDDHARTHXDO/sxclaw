import { describe, expect, it } from 'vitest'
import { assertFrameMatch, centroid, checkedScreenshotPoint, frameFromScreenshot, mapScreenshotPoint } from './coordinates'
import type { CoordinateFrame, ScreenFrame } from './types'

function makeScreenFrame(width: number, height: number, scaleFactor = 1, frameId = 'frame-1'): ScreenFrame {
  return {
    png: Buffer.alloc(0),
    width,
    height,
    scaleFactor,
    frameId,
    capturedAt: 1_000,
    monitorIndex: 0
  }
}

function coordFrame(
  screenshotWidth: number,
  screenshotHeight: number,
  physicalWidth: number,
  physicalHeight: number
): CoordinateFrame {
  return { frameId: 'frame-1', screenshotWidth, screenshotHeight, physicalWidth, physicalHeight, scaleFactor: 1 }
}

describe('frameFromScreenshot', () => {
  it('records screenshot dimensions from the frame and physical dimensions from the arguments', () => {
    const frame = makeScreenFrame(1280, 720, 1.5, 'abc')
    expect(frameFromScreenshot(frame, 1920, 1080)).toEqual({
      frameId: 'abc',
      screenshotWidth: 1280,
      screenshotHeight: 720,
      physicalWidth: 1920,
      physicalHeight: 1080,
      scaleFactor: 1.5
    })
  })
})
describe('mapScreenshotPoint', () => {
  it('refuses non-finite coordinates and invalid physical bounds before input injection', () => {
    expect(() => mapScreenshotPoint(coordFrame(100, 100, 100, 100), NaN, 0)).toThrow('Invalid')
    expect(() => mapScreenshotPoint(coordFrame(100, 100, 0, 100), 1, 1)).toThrow('Invalid')
  })
  it('returns the point unchanged when the screenshot and physical sizes match', () => {
    expect(mapScreenshotPoint(coordFrame(1000, 800, 1000, 800), 100, 200)).toEqual({ x: 100, y: 200 })
  })

  it('scales a point up when the physical size is larger', () => {
    expect(mapScreenshotPoint(coordFrame(500, 400, 1000, 800), 100, 200)).toEqual({ x: 200, y: 400 })
  })

  it('scales a point down when the physical size is smaller', () => {
    expect(mapScreenshotPoint(coordFrame(1000, 1000, 500, 500), 800, 800)).toEqual({ x: 400, y: 400 })
  })

  it('rounds the scaled coordinate to the nearest integer', () => {
    expect(mapScreenshotPoint(coordFrame(3, 3, 10, 10), 1, 1)).toEqual({ x: 3, y: 3 })
  })

  it('clamps a coordinate that lands beyond the physical bound to the last pixel', () => {
    expect(mapScreenshotPoint(coordFrame(100, 100, 100, 100), 200, 200)).toEqual({ x: 99, y: 99 })
  })

  it('clamps a negative coordinate to zero', () => {
    expect(mapScreenshotPoint(coordFrame(100, 100, 100, 100), -5, -5)).toEqual({ x: 0, y: 0 })
  })

  it('guards against a zero screenshot dimension instead of dividing by zero', () => {
    expect(mapScreenshotPoint(coordFrame(0, 0, 50, 50), 1, 1)).toEqual({ x: 49, y: 49 })
  })
})

describe('assertFrameMatch', () => {
  it('does not throw when the expected and actual frame ids match', () => {
    expect(() => assertFrameMatch('frame-1', 'frame-1')).not.toThrow()
  })

  it('throws a missing-frame-id error when the expected id is empty', () => {
    expect(() => assertFrameMatch('', 'frame-1')).toThrow('Action is missing a coordinate frame id.')
  })

  it('throws a frame-expired error when the ids differ', () => {
    expect(() => assertFrameMatch('frame-1', 'frame-2')).toThrow('Coordinate frame expired. Recapture before clicking.')
  })
})

describe('centroid', () => {
  it('stays within tiny and fractional rectangles on either side of the primary display', () => {
    for (const x of [-1920, -1, 0, 1919]) {
      expect(centroid({x,y:3,width:1,height:1})).toEqual({x,y:3})
      expect(centroid({x:x-0.25,y:2.75,width:0.5,height:0.5})).toEqual({x,y:3})
    }
    expect(() => centroid({x:0,y:0,width:0,height:1})).toThrow()
  })
  it('rejects missing and out-of-bounds input rather than snapping to a corner', () => {
    const frame = {...coordFrame(100,50,200,100),origin:{x:-200,y:80}}
    expect(checkedScreenshotPoint(frame,0,0)).toEqual({x:-200,y:80})
    for (const value of [undefined,null,'5',NaN,Infinity,-1,100]) {
      expect(() => checkedScreenshotPoint(frame,value,0)).toThrow()
      expect(() => checkedScreenshotPoint(frame,0,value)).toThrow()
    }
    expect(() => checkedScreenshotPoint(frame,0,50)).toThrow()
  })
  it('returns the rounded center of a rectangle', () => {
    expect(centroid({ x: 0, y: 0, width: 100, height: 50 })).toEqual({ x: 50, y: 25 })
  })

  it('rounds a half-pixel center up', () => {
    expect(centroid({ x: 0, y: 0, width: 101, height: 101 })).toEqual({ x: 51, y: 51 })
  })

  it('accounts for a non-zero origin', () => {
    expect(centroid({ x: 10, y: 20, width: 20, height: 40 })).toEqual({ x: 20, y: 40 })
  })
})
