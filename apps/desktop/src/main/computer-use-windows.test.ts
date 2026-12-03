import { describe, expect, it, vi } from 'vitest'
const fixture = vi.hoisted(() => ({ display: { id: 9, size: { width: 4, height: 3 }, bounds: { x: 0, y: 0, width: 4, height: 3 }, scaleFactor: 2 }, sources: [] as unknown[] }))
vi.mock('electron', () => ({
  screen: { getPrimaryDisplay: () => fixture.display, dipToScreenPoint: (point: { x: number; y: number }) => ({ x: point.x * 2, y: point.y * 2 }) },
  desktopCapturer: { getSources: vi.fn(async () => fixture.sources) },
  nativeImage: { createFromBitmap: (bitmap: Buffer, size: { width: number; height: number }) => image(size.width, size.height, bitmap) }
}))
function image(width: number, height: number, bitmap: Buffer = Buffer.alloc(width * height * 4, 255)) {
  return { getSize: () => ({ width, height }), toBitmap: () => Buffer.from(bitmap), toPNG: () => Buffer.from(bitmap), isEmpty: () => false } as Electron.NativeImage
}
import { captureElectronPrimary, maskBlockedRects, primaryPhysicalSize, selectDisplaySource } from './computer-use-windows'
import { frameFromScreenshot, mapScreenshotPoint } from '@openassist/computer-use'

describe('primary display identity and physical-coordinate masking (fixtures only)', () => {
  it('matches display_id instead of source order and refuses a missing identity', () => {
    const sources = [{ display_id: '17' }, { display_id: '9' }]
    expect(selectDisplaySource(sources, 9)).toBe(sources[1])
    expect(() => selectDisplaySource(sources, 42)).toThrow('matching capture source')
    expect(() => selectDisplaySource([{ display_id: '' }], 9)).toThrow()
  })
  it('captures selected display and maps screenshot pixels to physical mouse coordinates at 200% DPI', async () => {
    fixture.sources = [{ display_id: '17', thumbnail: image(1, 1) }, { display_id: '9', thumbnail: image(8, 6) }]
    const frame = await captureElectronPrimary()
    expect([frame.width, frame.height]).toEqual([8, 6])
    const physical = primaryPhysicalSize()
    expect(physical).toEqual({ width: 8, height: 6, scaleFactor: 2 })
    expect(mapScreenshotPoint(frameFromScreenshot(frame, physical.width, physical.height), 6, 4)).toEqual({ x: 6, y: 4 })
  })
  it('does not double-scale physical blocked rects and handles downsampled thumbnails/negative origins', () => {
    const output = maskBlockedRects(image(4, 3), [{ x: -96, y: 2, width: 2, height: 2 }], { x: -100, y: 0, width: 8, height: 6 }).toBitmap()
    expect([...output.subarray((1 * 4 + 2) * 4, (1 * 4 + 3) * 4)]).toEqual([0, 0, 0, 255])
    expect([...output.subarray(0, 4)]).toEqual([255, 255, 255, 255])
  })
  it('rounds privacy masks outward, clips external rectangles and refuses invalid bounds', () => {
    const output = maskBlockedRects(image(4, 3), [{ x: -1, y: -1, width: 1.2, height: 1.2 }], { x: 0, y: 0, width: 4, height: 3 }).toBitmap()
    expect([...output.subarray(0, 4)]).toEqual([0, 0, 0, 255])
    expect(() => maskBlockedRects(image(4, 3), [{ x: NaN, y: 0, width: 1, height: 1 }], { x: 0, y: 0, width: 4, height: 3 })).toThrow('refusing unmasked')
  })
})
