import { Buffer } from 'node:buffer'
import { indexMaskedFrame, stampFrame, type Rect, type ScreenFrame, type WindowInfo } from '@openassist/computer-use'
import { desktopCapturer, nativeImage, screen } from 'electron'

/** Source ordering is unspecified. Never substitute a different display when the requested ID is absent. */
export function selectDisplaySource<T extends { display_id: string }>(sources: readonly T[], displayId: number): T {
  const source = sources.find(candidate => candidate.display_id === String(displayId))
  if (source === undefined || displayId === -1 || displayId === -10 || sources.some(candidate => candidate !== source && candidate.display_id === String(displayId)))
    throw new Error('The selected display has no unique matching capture source. No other display was captured.')
  return source
}

/** Follow only a permitted window, never an arbitrary app on another screen.
 * Compare the intersection in physical pixels, since UIA coordinates are not DIPs. */
function selectScreen(followDisplays: boolean, foreground?: WindowInfo): { display: Electron.Display; index: number } {
  const primary = screen.getPrimaryDisplay()
  if (!followDisplays || !foreground?.visible || foreground.cloaked || foreground.elevated ||
      foreground.tier === 'blocked' || foreground.hwnd <= 0) return { display: primary, index: 0 }
  const rect = foreground.captureRect ?? foreground.rect
  const ordered = [primary, ...screen.getAllDisplays().filter(d => d.id !== primary.id)]
  let best = 0, index = 0
  for (const [i, candidate] of ordered.entries()) {
    const b = physicalBounds(candidate)
    const overlap = Math.max(0, Math.min(b.x + b.width, rect.x + rect.width) - Math.max(b.x, rect.x)) *
      Math.max(0, Math.min(b.y + b.height, rect.y + rect.height) - Math.max(b.y, rect.y))
    if (overlap > best) { best = overlap; index = i }
  }
  return { display: ordered[index]!, index }
}

/** Electron thumbnails are pixels, UIA/GetWindowRect coordinates are physical virtual-desktop pixels. */
export async function captureElectronPrimary(blocked: readonly Rect[] = [], foreground?: WindowInfo, followDisplays = false): Promise<ScreenFrame> {
  const { display, index } = selectScreen(followDisplays, foreground)
  const physical = physicalBounds(display)
  const permittedForeground = blocked.length > 0 && foreground && foreground.tier !== 'blocked' && !foreground.elevated && foreground.hwnd > 0 ? foreground : undefined
  // Windows may serve a stale window thumbnail in a combined screen/window
  // enumeration immediately after restoring a minimized app. Request the
  // window list independently and match the reviewed native window handle.
  const thumbnailSize = { width: physical.width, height: physical.height }
  const [screens, windows] = await Promise.all([
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize }),
    permittedForeground ? desktopCapturer.getSources({ types: ['window'], thumbnailSize }) : Promise.resolve([])
  ])
  const source = selectDisplaySource(screens.filter(item => !item.id || item.id.startsWith('screen:')), display.id)
  // A display/DPI change during capture invalidates all coordinate and masking assumptions.
  const current = selectScreen(followDisplays, foreground).display
  if (current.id !== display.id || current.rotation !== display.rotation || current.scaleFactor !== display.scaleFactor ||
      JSON.stringify(current.bounds) !== JSON.stringify(display.bounds) || JSON.stringify(physicalBounds(current)) !== JSON.stringify(physical)) {
    throw new Error('Display configuration changed during capture. Recapture before acting.')
  }
  const size = source.thumbnail.getSize()
  if (size.width < 1 || size.height < 1 || source.thumbnail.isEmpty()) throw new Error('The selected screen capture is empty.')
  let masked = maskBlockedRects(source.thumbnail, blocked, physical)
  let foregroundVisible: boolean | undefined
  if (permittedForeground) {
    foregroundVisible = false
    const isolated = windows.find(candidate => candidate.id?.split(':')[0] === 'window' && candidate.id.split(':')[1] === String(permittedForeground.hwnd))
    if (isolated && !isolated.thumbnail.isEmpty()) {
      // A blocked window behind the active app can cover the entire display rectangle.
      // Only restore pixels independently present in the permitted window capture at
      // the same screen location. Window resampling on Windows can shift RGB by a
      // few levels. Always emit the isolated window color for a match.
      const rect = permittedForeground.captureRect ?? permittedForeground.rect
      const x = Math.round((rect.x - physical.x) * size.width / physical.width)
      const y = Math.round((rect.y - physical.y) * size.height / physical.height)
      const width = Math.round(rect.width * size.width / physical.width)
      const height = Math.round(rect.height * size.height / physical.height)
      if (width > 0 && height > 0 && width * height <= 12_000_000) {
        const app = isolated.thumbnail.resize({ width, height }).toBitmap()
        const desktop = source.thumbnail.toBitmap()
        const output = masked.toBitmap()
        let visiblePixels = 0
        const minVisible = Math.max(1, Math.min(256, width * height / 100))
        for (let row = Math.max(0, -y); row < Math.min(height, size.height - y); row++) {
          for (let col = Math.max(0, -x); col < Math.min(width, size.width - x); col++) {
            const local = (row * width + col) * 4
            const global = ((row + y) * size.width + col + x) * 4
            if (app[local + 3] === 255 && Math.abs(app[local]! - desktop[global]!) <= 3 &&
                Math.abs(app[local + 1]! - desktop[global + 1]!) <= 3 && Math.abs(app[local + 2]! - desktop[global + 2]!) <= 3) {
              if (app[local]! > 12 || app[local + 1]! > 12 || app[local + 2]! > 12) visiblePixels++
              output[global] = app[local]!
              output[global + 1] = app[local + 1]!
              output[global + 2] = app[local + 2]!
            }
          }
        }
        foregroundVisible = visiblePixels >= minVisible
        masked = nativeImage.createFromBitmap(output, size)
        // Windows may update the screen and window thumbnails in different compositor
        // frames during activation. Recover from the approved window surface alone.
        // Cover every window above it, including the capture badge and system dialogs.
        if (!foregroundVisible && permittedForeground.occludedBy !== undefined) {
          const scoped = Buffer.alloc(output.length)
          for (let i = 3; i < scoped.length; i += 4) scoped[i] = 255
          for (let row = Math.max(0, -y); row < Math.min(height, size.height - y); row++) {
            for (let col = Math.max(0, -x); col < Math.min(width, size.width - x); col++) {
              const local = (row * width + col) * 4
              if (app[local + 3] !== 255) continue
              const pixel = ((row + y) * size.width + col + x) * 4
              scoped[pixel] = app[local]!
              scoped[pixel + 1] = app[local + 1]!
              scoped[pixel + 2] = app[local + 2]!
            }
          }
          masked = maskBlockedRects(nativeImage.createFromBitmap(scoped, size), permittedForeground.occludedBy, physical)
          const pixels = masked.toBitmap()
          let painted = 0
          for (let i = 0; i < pixels.length && painted < minVisible; i += 4) {
            if (pixels[i]! > 12 || pixels[i + 1]! > 12 || pixels[i + 2]! > 12) painted++
          }
          foregroundVisible = painted >= minVisible
        }
      }
    }
  }
  const png = Buffer.from(masked.toPNG())
  const frame: ScreenFrame = {
    ...stampFrame(png, size.width, size.height, display.scaleFactor, index),
    displayId: display.id,
    physicalBounds: physical,
    ...(foregroundVisible === undefined ? {} : { foregroundVisible })
  }
  indexMaskedFrame(frame, masked.toBitmap())
  return frame
}

function physicalBounds(display: Electron.Display): Rect {
  // The Windows primary monitor's virtual-desktop origin is (0,0). Electron's
  // conversion is explicit to support negative origins and mixed display scales.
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
