import { sameViewport } from './coordinates'
import type { PixelDiff, Point, ScreenFrame } from './types'

// Keep only short-lived hashes of the already masked bitmap. Never retain a second
// full-resolution screen or serialize these hashes to audit files or providers.
const tiles = new WeakMap<ScreenFrame, Uint32Array>()
const edge = 16

export function indexMaskedFrame(frame: ScreenFrame, bitmap: Buffer): void {
  const { width, height } = frame
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      bitmap.byteLength !== width * height * 4) throw new Error('Masked screen dimensions changed during capture.')
  const pixels = bitmap.byteOffset % 4 === 0 ? bitmap : Buffer.from(bitmap)
  const rgba = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height)
  const cols = Math.ceil(width / edge)
  const hashes = new Uint32Array(cols * Math.ceil(height / edge))
  for (let row = 0; row < height; row += edge) {
    const bottom = Math.min(row + edge, height)
    for (let col = 0; col < width; col += edge) {
      const right = Math.min(col + edge, width)
      let hash = 2166136261
      for (let y = row; y < bottom; y++) {
        const end = y * width + right
        for (let i = y * width + col; i < end; i++) hash = Math.imul(hash ^ rgba[i]!, 16777619)
      }
      hashes[(row / edge) * cols + col / edge] = hash
    }
  }
  tiles.set(frame, hashes)
}

/** Additional stale-target rejection. This never replaces visibility or OS hit testing. */
export function targetChangedSince(before: ScreenFrame, after: ScreenFrame, point: Point): boolean {
  if (!sameViewport(before, after)) return true
  const a = tiles.get(before), b = tiles.get(after)
  if (!a || !b) return a !== b
  const cols = Math.ceil(after.width / edge)
  const minCol = Math.floor(Math.max(0, point.x - 4) / edge)
  const minRow = Math.floor(Math.max(0, point.y - 4) / edge)
  const maxCol = Math.floor(Math.min(after.width - 1, point.x + 4) / edge)
  const maxRow = Math.floor(Math.min(after.height - 1, point.y + 4) / edge)
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const index = row * cols + col
      if (a[index] !== b[index]) return true
    }
  }
  return false
}

function diffTiles(frame: ScreenFrame, a: Uint32Array, b: Uint32Array): PixelDiff {
  const { width, height } = frame
  const cols = Math.ceil(width / edge)
  let left = width, top = height, right = 0, bottom = 0, area = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    const x = (i % cols) * edge, y = Math.floor(i / cols) * edge
    const x2 = Math.min(width, x + edge), y2 = Math.min(height, y + edge)
    area += (x2 - x) * (y2 - y)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x2)
    bottom = Math.max(bottom, y2)
  }
  if (!area) return { changedPercent: 0, dirtyRect: null, note: 'screen unchanged' }
  const changedPercent = Math.max(0.001, Math.round(area * 100_000 / (width * height)) / 1000)
  const dirtyRect = { x: left, y: top, width: right - left, height: bottom - top }
  return { changedPercent, dirtyRect, note: `changed tiles ~${changedPercent}% within (${left},${top})–(${right},${bottom})` }
}

/**
 * Prefer the masked image tile index. PNG-only hosts use a coarse estimate.
 */
export function estimateFrameChange(previous: ScreenFrame | null, next: ScreenFrame): PixelDiff {
  if (previous === null) {
    return { changedPercent: 100, dirtyRect: null, note: 'first frame' }
  }
  if (previous.width !== next.width || previous.height !== next.height) {
    return { changedPercent: 100, dirtyRect: null, note: 'frame size changed' }
  }
  if (!sameViewport(previous, next)) return { changedPercent: 0, dirtyRect: null, note: 'display changed, locate controls again' }
  const a = tiles.get(previous), b = tiles.get(next)
  if (a && b) return diffTiles(next, a, b)
  const left = previous.png
  const right = next.png
  const length = Math.min(left.length, right.length)
  if (length === 0) return { changedPercent: 100, dirtyRect: null, note: 'empty frame' }

  const samples = Math.min(2_048, Math.max(64, Math.floor(length / 64)))
  const stride = Math.max(1, Math.floor(length / samples))
  let different = 0
  let counted = 0
  for (let index = 0; index < length; index += stride) {
    counted += 1
    if (left[index] !== right[index]) different += 1
  }
  const changedPercent = Math.max(0, Math.min(100, Math.round((different / Math.max(1, counted)) * 100)))
  return {
    changedPercent,
    dirtyRect: changedPercent > 0 ? { x: 0, y: 0, width: next.width, height: next.height } : null,
    note: `screen changed ${changedPercent}%`
  }
}
