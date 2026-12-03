import type { PixelDiff, ScreenFrame } from './types'

/**
 * Cheap PNG-buffer change estimate. Full decode is reserved for the host-side
 * GDI capture; this path is used on every settle poll.
 */
export function estimateFrameChange(previous: ScreenFrame | null, next: ScreenFrame): PixelDiff {
  if (previous === null) {
    return { changedPercent: 100, dirtyRect: null, note: 'first frame' }
  }
  if (previous.width !== next.width || previous.height !== next.height) {
    return { changedPercent: 100, dirtyRect: null, note: 'frame size changed' }
  }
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
