import { randomUUID } from 'node:crypto'
import { estimateFrameChange } from './pixel-diff'
import { frameFromScreenshot, screenshotPoint } from './coordinates'
import type { Observation, PixelDiff, Point, ScreenFrame, WindowInfo } from './types'

export class WorldModel {
  #revision = 0
  #lastFrame: ScreenFrame | null = null
  #lastWindows: readonly WindowInfo[] = []
  #cursor: Point = { x: 0, y: 0 }

  get revision(): number {
    return this.#revision
  }

  get lastFrame(): ScreenFrame | null {
    return this.#lastFrame
  }

  rememberCursor(point: Point): void {
    this.#cursor = point
  }

  commit(input: {
    readonly frame: ScreenFrame
    readonly windows: readonly WindowInfo[]
    readonly focused: WindowInfo | null
    readonly step: number
    readonly maxSteps: number
    readonly elapsedMs: number
    readonly extra?: string
  }): Observation {
    this.#revision += 1
    const diff = diffFrames(this.#lastFrame, input.frame, this.#lastWindows, input.windows)
    this.#lastFrame = input.frame
    this.#lastWindows = input.windows
    const focused = input.focused
    const pointer = input.frame.physicalBounds
      ? screenshotPoint(frameFromScreenshot(input.frame, input.frame.width, input.frame.height), this.#cursor)
      : this.#cursor
    const windowSummary = input.windows
      .filter((window) => window.visible && !window.cloaked)
      .slice(0, 8)
      .map((window) => `${window.exe}${window.tier === 'full' ? '' : `(${window.tier})`}`)
      .join(', ')
    const stateText = [
      `step ${input.step}/${input.maxSteps}`,
      `elapsed ${formatElapsed(input.elapsedMs)}`,
      `focused: ${focused === null ? 'none' : `${focused.exe} — '${focused.title}'`}`,
      `frontmost tier: ${focused?.tier ?? 'none'}`,
      pointer ? `cursor: (${pointer.x},${pointer.y})` : 'cursor: outside this display',
      input.frame.displayId === undefined ? '' : `display ${input.frame.monitorIndex + 1} (local screenshot coordinates)`,
      `screen: ${input.frame.width}x${input.frame.height}@${input.frame.scaleFactor}x`,
      `windows: [${windowSummary}]`,
      diff.note,
      input.extra ?? ''
    ]
      .filter((part) => part.length > 0)
      .join(' · ')

    return {
      at: input.frame.capturedAt,
      frame: input.frame,
      stateText,
      focused,
      windows: input.windows,
      cursor: this.#cursor,
      diff,
      worldRevision: this.#revision
    }
  }
}

export function stampFrame(png: Buffer, width: number, height: number, scaleFactor: number, monitorIndex = 0): ScreenFrame {
  return {
    png,
    width,
    height,
    scaleFactor,
    frameId: randomUUID(),
    capturedAt: Date.now(),
    monitorIndex
  }
}

function diffFrames(
  previous: ScreenFrame | null,
  next: ScreenFrame,
  previousWindows: readonly WindowInfo[],
  nextWindows: readonly WindowInfo[]
): PixelDiff {
  const previousTitles = new Set(previousWindows.map((window) => window.title))
  const gained = nextWindows.filter((window) => window.visible && !previousTitles.has(window.title)).map((window) => window.title)
  const lost = previousWindows.filter((window) => window.visible && !nextWindows.some((candidate) => candidate.title === window.title)).map((window) => window.title)
  const pixels = estimateFrameChange(previous, next)
  const notes: string[] = []
  if (gained.length > 0) notes.push(`window gained: '${gained[0]}'`)
  if (lost.length > 0) notes.push(`window lost: '${lost[0]}'`)
  if (previous !== null && previousWindows[0]?.exe !== nextWindows[0]?.exe) {
    notes.push('focused app may have changed')
  }
  notes.push(pixels.note)
  return {
    changedPercent: pixels.changedPercent,
    dirtyRect: pixels.dirtyRect,
    note: notes.join(', ')
  }
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
