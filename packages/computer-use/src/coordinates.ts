import type { CoordinateFrame, Point, ScreenFrame } from './types'

export function frameFromScreenshot(frame: ScreenFrame, physicalWidth: number, physicalHeight: number): CoordinateFrame {
  return {
    frameId: frame.frameId,
    screenshotWidth: frame.width,
    screenshotHeight: frame.height,
    physicalWidth,
    physicalHeight,
    scaleFactor: frame.scaleFactor
  }
}

export function mapScreenshotPoint(frame: CoordinateFrame, x: number, y: number): Point {
  if (![x, y, frame.screenshotWidth, frame.screenshotHeight, frame.physicalWidth, frame.physicalHeight].every(Number.isFinite) || frame.physicalWidth <= 0 || frame.physicalHeight <= 0) throw new Error('Invalid screenshot coordinate frame.')
  const scaleX = frame.physicalWidth / Math.max(1, frame.screenshotWidth)
  const scaleY = frame.physicalHeight / Math.max(1, frame.screenshotHeight)
  return {
    x: clamp(Math.round(x * scaleX), 0, Math.max(0, frame.physicalWidth - 1)),
    y: clamp(Math.round(y * scaleY), 0, Math.max(0, frame.physicalHeight - 1))
  }
}

export function assertFrameMatch(expected: string, actual: string): void {
  if (expected.length === 0) throw new Error('Action is missing a coordinate frame id.')
  if (expected !== actual) {
    throw new Error('Coordinate frame expired. Recapture before clicking.')
  }
}

export function centroid(rect: { x: number; y: number; width: number; height: number }): Point {
  return {
    x: Math.round(rect.x + rect.width / 2),
    y: Math.round(rect.y + rect.height / 2)
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
