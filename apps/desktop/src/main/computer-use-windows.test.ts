import { describe, expect, it, vi } from 'vitest'
const fixture = vi.hoisted(() => ({ display: { id: 9, size: { width: 4, height: 3 }, bounds: { x: 0, y: 0, width: 4, height: 3 }, scaleFactor: 2 }, sources: [] as unknown[] }))
vi.mock('electron', () => ({
  screen: {
    getPrimaryDisplay: () => fixture.display,
    getAllDisplays: () => [fixture.display, { id: 17, size: { width: 12, height: 8 }, scaleFactor: 1, bounds: { x: -12, y: 0, width: 12, height: 8 } }],
    dipToScreenPoint: (point: { x: number; y: number }) => point.x < 0 ? point : ({ x: point.x * 2, y: point.y * 2 })
  },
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
  it('follows a permitted window only after opt-in, with mixed DPI, negative origins, downsampling and privacy masks', async () => {
    fixture.sources = [{ display_id: '17', thumbnail: image(6, 4) }, { display_id: '9', thumbnail: image(8, 6) }]
    const foreground = { hwnd: 15, pid: 20, exe: 'notes.exe', title: 'Text', className: 'Test',
      rect: { x: -10, y: 0, width: 11, height: 6 }, visible: true, elevated: false, cloaked: false, tier: 'full' as const }
    expect((await captureElectronPrimary([], foreground)).displayId).toBe(9)
    expect((await captureElectronPrimary([], { ...foreground, elevated: true }, true)).displayId).toBe(9)
    expect((await captureElectronPrimary([], { ...foreground, tier: 'blocked' }, true)).displayId).toBe(9)
    const frame = await captureElectronPrimary([{ x: -12, y: 0, width: 2, height: 2 }], foreground, true)
    expect(frame.displayId).toBe(17)
    expect(frame.physicalBounds).toEqual({ x: -12, y: 0, width: 12, height: 8 })
    expect(mapScreenshotPoint(frameFromScreenshot(frame, 8, 6), 4, 2)).toEqual({ x: -4, y: 4 })
    expect([...frame.png.subarray(0, 8)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255])
    fixture.sources = [{ display_id: '9', thumbnail: image(8, 6) }]
    await expect(captureElectronPrimary([], foreground, true)).rejects.toThrow(/matching capture source/)
  })
  it('does not double-scale physical blocked rects and handles downsampled thumbnails/negative origins', () => {
    const output = maskBlockedRects(image(4, 3), [{ x: -96, y: 2, width: 2, height: 2 }], { x: -100, y: 0, width: 8, height: 6 }).toBitmap()
    expect([...output.subarray((1 * 4 + 2) * 4, (1 * 4 + 3) * 4)]).toEqual([0, 0, 0, 255])
    expect([...output.subarray(0, 4)]).toEqual([255, 255, 255, 255])
  })
  it('restores an approved foreground pixel behind overlapping masks only when the isolated window matches the desktop', async () => {
    const screenBitmap = Buffer.alloc(8 * 6 * 4, 255)
    const appBitmap = Buffer.from(screenBitmap)
    appBitmap[0] = 253 // DirectComposition thumbnail resampling can shift a channel slightly
    appBitmap[4] = 0 // an overlay covers this pixel in the full desktop frame
    const foreground = { hwnd: 17, title: 'Test', className: 'Test', pid: 2, exe: 'test.exe', rect: { x: 0, y: 0, width: 8, height: 6 }, visible: true, elevated: false, cloaked: false, tier: 'full' as const }
    fixture.sources = [
      { id: 'window:17:0', display_id: '9', thumbnail: { ...image(8, 6, appBitmap), resize: () => image(8, 6, appBitmap) } },
      { id: 'screen:0:0', display_id: '9', thumbnail: image(8, 6, screenBitmap) }
    ]
    const frame = await captureElectronPrimary([foreground.rect], foreground)
    expect(frame.foregroundVisible).toBe(true)
    expect([...frame.png.subarray(0, 8)]).toEqual([253, 255, 255, 255, 0, 0, 0, 255])
  })
  it('reports when the focused window is absent from an overlapping desktop capture', async () => {
    const foreground = { hwnd: 17, title: 'Test', className: 'Test', pid: 2, exe: 'test.exe', rect: { x: 0, y: 0, width: 8, height: 6 }, visible: true, elevated: false, cloaked: false, tier: 'full' as const }
    fixture.sources = [
      { id: 'window:17:0', display_id: '', thumbnail: { ...image(8, 6), resize: () => image(8, 6) } },
      { id: 'screen:0:0', display_id: '9', thumbnail: image(8, 6, Buffer.alloc(8 * 6 * 4)) }
    ]
    expect((await captureElectronPrimary([foreground.rect], foreground)).foregroundVisible).toBe(false)
    const occluded = { x: 0, y: 0, width: 1, height: 1 }
    const recovered = await captureElectronPrimary([foreground.rect], { ...foreground, occludedBy: [occluded] })
    expect(recovered.foregroundVisible).toBe(true)
    expect([...recovered.png.subarray(0, 8)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255])
    const covered = await captureElectronPrimary([foreground.rect], { ...foreground, occludedBy: [foreground.rect] })
    expect(covered.foregroundVisible).toBe(false)
  })
  it('rounds privacy masks outward, clips external rectangles and refuses invalid bounds', () => {
    const output = maskBlockedRects(image(4, 3), [{ x: -1, y: -1, width: 1.2, height: 1.2 }], { x: 0, y: 0, width: 4, height: 3 }).toBitmap()
    expect([...output.subarray(0, 4)]).toEqual([0, 0, 0, 255])
    expect(() => maskBlockedRects(image(4, 3), [{ x: NaN, y: 0, width: 1, height: 1 }], { x: 0, y: 0, width: 4, height: 3 })).toThrow('refusing unmasked')
  })
})
