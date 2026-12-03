import { Buffer } from 'node:buffer'
import { stampFrame, type Rect, type ScreenFrame } from '@openassist/computer-use'
import { desktopCapturer, nativeImage, screen } from 'electron'

/** Source ordering is unspecified. Never substitute a different display when the requested ID is absent. */
export function selectDisplaySource<T extends { display_id: string }>(sources: readonly T[], displayId: number): T {
  const source = sources.find(candidate => candidate.display_id === String(displayId))
  if (source === undefined) throw new Error('The primary display has no matching capture source. No other display was captured.')
  return source
}

/** Electron thumbnails are pixels, UIA/GetWindowRect coordinates are physical virtual-desktop pixels. */
export async function captureElectronPrimary(blocked: readonly Rect[] = []): Promise<ScreenFrame> {
  const display = screen.getPrimaryDisplay()
  const physical = physicalBounds(display)
  const sources = await desktopCapturer.getSources({
    types: ['screen'], thumbnailSize: { width: physical.width, height: physical.height }
  })
  const source = selectDisplaySource(sources, display.id)
  // A display/DPI change during capture invalidates all coordinate and masking assumptions.
  const current = screen.getPrimaryDisplay()
  if (current.id !== display.id || current.scaleFactor !== display.scaleFactor || JSON.stringify(current.bounds) !== JSON.stringify(display.bounds)) {
    throw new Error('Display configuration changed during capture. Recapture before acting.')
  }
  const size = source.thumbnail.getSize()
  if (size.width < 1 || size.height < 1 || source.thumbnail.isEmpty()) throw new Error('The selected screen capture is empty.')
  const png = Buffer.from(maskBlockedRects(source.thumbnail, blocked, physical).toPNG())
  return stampFrame(png, size.width, size.height, display.scaleFactor)
}

function physicalBounds(display: Electron.Display): Rect {
  // The Windows primary monitor's virtual-desktop origin is (0,0). Electron's
  // conversion is still used explicitly so nonzero/negative fixture origins and
  // future host implementations cannot silently lose the offset.
  const origin = screen.dipToScreenPoint({ x: display.bounds.x, y: display.bounds.y })
  return {
    x: origin.x, y: origin.y,
    width: Math.max(1, Math.round(display.size.width * display.scaleFactor)),
    height: Math.max(1, Math.round(display.size.height * display.scaleFactor))
  }
}

export function primaryPhysicalSize(): { width: number; height: number; scaleFactor: number } {
  const display = screen.getPrimaryDisplay()
  const bounds = physicalBounds(display)
  if (bounds.x !== 0 || bounds.y !== 0) throw new Error('Primary display origin is unsupported for desktop actuation in this build.')
  return { width: bounds.width, height: bounds.height, scaleFactor: display.scaleFactor }
}

export class ComputerUseWindowsAdapter {
  async capturePrimary(blocked: readonly Rect[] = []): Promise<ScreenFrame> {
    return await captureElectronPrimary(blocked)
  }
}

export function maskBlockedRects(image: Electron.NativeImage, blocked: readonly Rect[], physical: Rect): Electron.NativeImage {
  if (blocked.length === 0) return image
  const size = image.getSize()
  const bitmap = image.toBitmap()
  if (bitmap.length !== size.width * size.height * 4) throw new Error('Screen bitmap shape is invalid; refusing unmasked capture.')
  const scaleX = size.width / physical.width
  const scaleY = size.height / physical.height
  const stride = size.width * 4
  for (const rect of blocked) {
    if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width < 0 || rect.height < 0) throw new Error('Blocked window bounds are invalid; refusing unmasked capture.')
    const left = clamp(Math.floor((rect.x - physical.x) * scaleX), 0, size.width)
    const top = clamp(Math.floor((rect.y - physical.y) * scaleY), 0, size.height)
    const right = clamp(Math.ceil((rect.x + rect.width - physical.x) * scaleX), 0, size.width)
    const bottom = clamp(Math.ceil((rect.y + rect.height - physical.y) * scaleY), 0, size.height)
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const offset = y * stride + x * 4
        bitmap[offset] = 0
        bitmap[offset + 1] = 0
        bitmap[offset + 2] = 0
        bitmap[offset + 3] = 255
      }
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: size.width, height: size.height })
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
