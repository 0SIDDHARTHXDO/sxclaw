import type { CoordinateFrame, Point, ScreenFrame } from './types'

export function frameFromScreenshot(frame: ScreenFrame, physicalWidth: number, physicalHeight: number): CoordinateFrame {
  return {
    frameId: frame.frameId,
    screenshotWidth: frame.width,
    screenshotHeight: frame.height,
    physicalWidth: frame.physicalBounds?.width ?? physicalWidth,
    physicalHeight: frame.physicalBounds?.height ?? physicalHeight,
    ...(frame.physicalBounds ? { origin: { x: frame.physicalBounds.x, y: frame.physicalBounds.y } } : {}),
    scaleFactor: frame.scaleFactor
  }
}

export function mapScreenshotPoint(frame: CoordinateFrame, x: number, y: number): Point {
  const origin = frame.origin ?? { x: 0, y: 0 }
  if (![x, y, origin.x, origin.y, frame.screenshotWidth, frame.screenshotHeight, frame.physicalWidth, frame.physicalHeight].every(Number.isFinite) || frame.physicalWidth <= 0 || frame.physicalHeight <= 0) throw new Error('Invalid screenshot coordinate frame.')
  const scaleX = frame.physicalWidth / Math.max(1, frame.screenshotWidth)
  const scaleY = frame.physicalHeight / Math.max(1, frame.screenshotHeight)
  return {
    x: origin.x + clamp(Math.round(x * scaleX), 0, Math.max(0, frame.physicalWidth - 1)),
    y: origin.y + clamp(Math.round(y * scaleY), 0, Math.max(0, frame.physicalHeight - 1))
  }
}

/** Inverse mapping for UI automation and overlays. Never suggest an off-monitor point. */
export function screenshotPoint(frame: CoordinateFrame, point: Point): Point | null {
  const x = point.x - (frame.origin?.x ?? 0)
  const y = point.y - (frame.origin?.y ?? 0)
  if (!(x >= 0 && y >= 0 && x < frame.physicalWidth && y < frame.physicalHeight)) return null
  return {
    x: Math.min(frame.screenshotWidth - 1, Math.round(x * frame.screenshotWidth / frame.physicalWidth)),
    y: Math.min(frame.screenshotHeight - 1, Math.round(y * frame.screenshotHeight / frame.physicalHeight))
  }
}

export function sameViewport(left: ScreenFrame, right: ScreenFrame): boolean {
  return left.displayId === right.displayId && left.monitorIndex === right.monitorIndex &&
    left.width === right.width && left.height === right.height && left.scaleFactor === right.scaleFactor &&
    left.physicalBounds?.x === right.physicalBounds?.x && left.physicalBounds?.y === right.physicalBounds?.y &&
    left.physicalBounds?.width === right.physicalBounds?.width && left.physicalBounds?.height === right.physicalBounds?.height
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
