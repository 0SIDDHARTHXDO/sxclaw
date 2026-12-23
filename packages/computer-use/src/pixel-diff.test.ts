import { describe, it, expect } from 'vitest'
import { estimateFrameChange, indexMaskedFrame, targetChangedSince } from './pixel-diff'
import type { ScreenFrame } from './types'

/** Build a ScreenFrame around a png buffer; dims default to 40x30 so both
 *  sides match and the byte-scan path (not the size-changed branch) runs. */
function frame(png: Buffer, opts: Partial<Omit<ScreenFrame, 'png'>> = {}): ScreenFrame {
  return {
    png,
    width: opts.width ?? 40,
    height: opts.height ?? 30,
    scaleFactor: opts.scaleFactor ?? 1,
    frameId: opts.frameId ?? 'frame',
    capturedAt: opts.capturedAt ?? 0,
    monitorIndex: opts.monitorIndex ?? 0
  }
}

/** A byte buffer from explicit values. */
const bytes = (...values: number[]): Buffer => Buffer.from(values)

describe('estimateFrameChange — short-circuit branches', () => {
  it('locates a tiny change near the bottom right and ignores unrelated tile movement for target checks', () => {
    const a = frame(bytes(1), { width: 83, height: 55 })
    const b = frame(bytes(2), { width: 83, height: 55 })
    const pixels = Buffer.alloc(83 * 55 * 4)
    indexMaskedFrame(a, pixels)
    pixels[pixels.length - 1] = 1
    indexMaskedFrame(b, pixels)
    const diff = estimateFrameChange(a, b)
    expect(diff.dirtyRect).toEqual({ x: 80, y: 48, width: 3, height: 7 })
    expect(diff.changedPercent).toBeCloseTo(21 * 100 / (83 * 55), 2)
    expect(targetChangedSince(a, b, { x: 8, y: 8 })).toBe(false)
    expect(targetChangedSince(a, b, { x: 79, y: 50 })).toBe(true)
    const c = { ...b, displayId: 123 }
    expect(estimateFrameChange(b, c).changedPercent).toBe(0)
    expect(targetChangedSince(b, c, { x: 8, y: 8 })).toBe(true)
    expect(() => indexMaskedFrame(b, Buffer.alloc(0))).toThrow()
  })
  it('reports 100% with no dirty rect for the first frame (previous === null)', () => {
    const diff = estimateFrameChange(null, frame(bytes(1, 2, 3)))
    expect(diff.changedPercent).toBe(100)
    expect(diff.dirtyRect).toBeNull()
    expect(diff.note).toBe('first frame')
  })

  it('reports "frame size changed" when the width differs, ignoring bytes', () => {
    const png = bytes(0, 0, 0, 0)
    const diff = estimateFrameChange(frame(png, { width: 40 }), frame(png, { width: 41 }))
    expect(diff.changedPercent).toBe(100)
    expect(diff.dirtyRect).toBeNull()
    expect(diff.note).toBe('frame size changed')
  })

  it('reports "frame size changed" when the height differs', () => {
    const png = bytes(0, 0, 0, 0)
    const diff = estimateFrameChange(frame(png, { height: 30 }), frame(png, { height: 31 }))
    expect(diff.note).toBe('frame size changed')
    expect(diff.changedPercent).toBe(100)
  })
  it('the size-changed branch wins even when the two buffers are byte-identical', () => {
    const png = bytes(7, 7, 7, 7, 7, 7)
    const diff = estimateFrameChange(frame(png, { width: 100 }), frame(png, { width: 200 }))
    // identical bytes would otherwise be 0%; the size mismatch forces 100% first.
    expect(diff.changedPercent).toBe(100)
    expect(diff.note).toBe('frame size changed')
  })

  it('reports "empty frame" when the next buffer is empty (min length 0)', () => {
    const diff = estimateFrameChange(frame(bytes(1, 2, 3, 4, 5, 6)), frame(Buffer.alloc(0)))
    expect(diff.changedPercent).toBe(100)
    expect(diff.dirtyRect).toBeNull()
    expect(diff.note).toBe('empty frame')
  })

  it('reports "empty frame" when the previous buffer is empty', () => {
    const diff = estimateFrameChange(frame(Buffer.alloc(0)), frame(bytes(1, 2, 3, 4, 5, 6)))
    expect(diff.note).toBe('empty frame')
    expect(diff.changedPercent).toBe(100)
  })
})

describe('estimateFrameChange — full-scan percentages (stride 1, length <= 127)', () => {
  it('identical buffers yield 0% and a null dirty rect', () => {
    const png = bytes(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
    const diff = estimateFrameChange(frame(png), frame(Buffer.from(png)))
    expect(diff.changedPercent).toBe(0)
    expect(diff.dirtyRect).toBeNull()
    expect(diff.note).toBe('screen changed 0%')
  })

  it('wholly different buffers yield 100% and a full-frame dirty rect', () => {
    const left = frame(bytes(0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
    const right = frame(bytes(1, 1, 1, 1, 1, 1, 1, 1, 1, 1))
    const diff = estimateFrameChange(left, right)
    expect(diff.changedPercent).toBe(100)
    expect(diff.dirtyRect).toEqual({ x: 0, y: 0, width: 40, height: 30 })
    expect(diff.note).toBe('screen changed 100%')
  })

  it('five of ten differing bytes yield 50%', () => {
    const left = frame(bytes(0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
    const right = frame(bytes(1, 1, 1, 1, 1, 0, 0, 0, 0, 0))
    const diff = estimateFrameChange(left, right)
    expect(diff.changedPercent).toBe(50)
    expect(diff.dirtyRect).toEqual({ x: 0, y: 0, width: 40, height: 30 })
  })

  it('one of ten differing bytes yields 10%', () => {
    const left = frame(bytes(0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
    const right = frame(bytes(9, 0, 0, 0, 0, 0, 0, 0, 0, 0))
    expect(estimateFrameChange(left, right).changedPercent).toBe(10)
  })
})
describe('estimateFrameChange — rounding of the change ratio', () => {
  it('rounds a half value up (1 of 8 = 12.5% -> 13%)', () => {
    const left = frame(bytes(0, 0, 0, 0, 0, 0, 0, 0))
    const right = frame(bytes(1, 0, 0, 0, 0, 0, 0, 0))
    const diff = estimateFrameChange(left, right)
    expect(diff.changedPercent).toBe(13)
    expect(diff.note).toBe('screen changed 13%')
  })

  it('rounds down when below the half (1 of 3 = 33.33% -> 33%)', () => {
    const left = frame(bytes(0, 0, 0))
    const right = frame(bytes(1, 0, 0))
    expect(estimateFrameChange(left, right).changedPercent).toBe(33)
  })

  it('rounds up when above the half (2 of 3 = 66.67% -> 67%)', () => {
    const left = frame(bytes(0, 0, 0))
    const right = frame(bytes(1, 1, 0))
    expect(estimateFrameChange(left, right).changedPercent).toBe(67)
  })
})

describe('estimateFrameChange — min-length truncation', () => {
  it('ignores trailing bytes past the shorter buffer, from either side', () => {
    // next is longer; its extra tail [9,9,9,9] sits past min length 6 and is not counted.
    const shortLeft = estimateFrameChange(
      frame(bytes(0, 0, 0, 0, 0, 0)),
      frame(bytes(0, 0, 0, 0, 0, 0, 9, 9, 9, 9))
    )
    expect(shortLeft.changedPercent).toBe(0)
    expect(shortLeft.note).toBe('screen changed 0%')

    // previous is longer; the same tail is likewise ignored.
    const shortRight = estimateFrameChange(
      frame(bytes(0, 0, 0, 0, 0, 0, 9, 9, 9, 9)),
      frame(bytes(0, 0, 0, 0, 0, 0))
    )
    expect(shortRight.changedPercent).toBe(0)
  })
})
describe('estimateFrameChange — dirtyRect', () => {
  it('sets dirtyRect to null exactly when changedPercent is 0', () => {
    const same = estimateFrameChange(frame(bytes(5, 5, 5, 5)), frame(bytes(5, 5, 5, 5)))
    expect(same.changedPercent).toBe(0)
    expect(same.dirtyRect).toBeNull()

    const changed = estimateFrameChange(frame(bytes(5, 5, 5, 5)), frame(bytes(6, 5, 5, 5)))
    expect(changed.changedPercent).toBeGreaterThan(0)
    expect(changed.dirtyRect).not.toBeNull()
  })

  it('sizes the dirty rect to the frame bounds at the origin', () => {
    const diff = estimateFrameChange(
      frame(bytes(0, 0, 0, 0), { width: 128, height: 72 }),
      frame(bytes(1, 1, 1, 1), { width: 128, height: 72 })
    )
    expect(diff.dirtyRect).toEqual({ x: 0, y: 0, width: 128, height: 72 })
  })
})

describe('estimateFrameChange — sampling with stride > 1 (large buffers)', () => {
  const L = 4096 // samples = 64, stride = 64; the sampled indices are the 64 multiples of 64.

  it('misses a lone change that falls between sampled indices', () => {
    const left = Buffer.alloc(L, 0)
    const right = Buffer.alloc(L, 0)
    right[1] = 255 // index 1 is never sampled (stride 64), so the change stays invisible.
    const diff = estimateFrameChange(frame(left), frame(right))
    expect(diff.changedPercent).toBe(0)
    expect(diff.dirtyRect).toBeNull()
  })

  it('detects a change that lands on a sampled index (index 0 -> 1/64 rounds to 2%)', () => {
    const left = Buffer.alloc(L, 0)
    const right = Buffer.alloc(L, 0)
    right[0] = 255 // index 0 is always sampled.
    const diff = estimateFrameChange(frame(left), frame(right))
    expect(diff.changedPercent).toBe(2) // Math.round(1.5625) === 2
    expect(diff.note).toBe('screen changed 2%')
  })

  it('reports 50% when every other sampled index differs', () => {
    const left = Buffer.alloc(L, 0)
    const right = Buffer.alloc(L, 0)
    // Flip every multiple of 128: 32 of the 64 sampled (multiple-of-64) indices.
    for (let index = 0; index < L; index += 128) right[index] = 255
    expect(estimateFrameChange(frame(left), frame(right)).changedPercent).toBe(50)
  })

  it('is 0% for an identical large buffer and 100% for a wholly different one', () => {
    expect(estimateFrameChange(frame(Buffer.alloc(L, 0)), frame(Buffer.alloc(L, 0))).changedPercent).toBe(0)
    expect(estimateFrameChange(frame(Buffer.alloc(L, 0)), frame(Buffer.alloc(L, 255))).changedPercent).toBe(100)
  })
})
