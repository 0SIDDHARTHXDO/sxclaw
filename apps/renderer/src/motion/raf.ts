// The single shared animation-frame scheduler for the whole renderer (PRD 16.6:
// "shared animation-frame scheduler"). Every animated surface subscribes here
// instead of calling requestAnimationFrame itself, so:
//   - events and animations are applied once per frame (16.3 rule 2);
//   - the loop stops entirely when nothing is animating (6.1.6, idle = still, and
//     acceptance AC-13: zero animation frames when idle);
//   - the loop pauses when the window is hidden (6.6 rule 7, offscreen means stopped).
// It is safe to import in a non-DOM environment (tests): it only touches window/
// document when actually started.

export type FrameCallback = (nowMs: number, dtSeconds: number) => void

// A frame longer than this (tab restored, GC pause) is clamped so integrators and
// progress never leap. 64 ms ~= 4 dropped frames at 60 Hz.
const MAX_FRAME_MS = 64

interface RafHost {
  requestAnimationFrame: (cb: (t: number) => void) => number
  cancelAnimationFrame: (h: number) => void
  now: () => number
}

function defaultHost(): RafHost | null {
  if (typeof requestAnimationFrame !== 'function' || typeof cancelAnimationFrame !== 'function') return null
  const clock = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now()
  return {
    requestAnimationFrame: (cb) => requestAnimationFrame(cb),
    cancelAnimationFrame: (h) => cancelAnimationFrame(h),
    now: clock,
  }
}

export class FrameScheduler {
  private readonly callbacks = new Set<FrameCallback>()
  private readonly host: RafHost | null
  private handle: number | null = null
  private lastMs = 0
  private hidden = false
  private inFrame = false

  constructor(host: RafHost | null = defaultHost()) {
    this.host = host
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.hidden = document.visibilityState === 'hidden'
      document.addEventListener('visibilitychange', () => {
        this.hidden = document.visibilityState === 'hidden'
        if (this.hidden) this.stopLoop()
        else if (this.callbacks.size > 0) this.startLoop()
      })
    }
  }

  /** Number of active subscribers this frame. */
  get size(): number {
    return this.callbacks.size
  }

  /** True while the rAF loop is running. */
  get running(): boolean {
    return this.handle !== null
  }

  /** Subscribe to per-frame ticks. Returns an unsubscribe function. */
  subscribe(cb: FrameCallback): () => void {
    this.callbacks.add(cb)
    if (!this.hidden) this.startLoop()
    return () => this.unsubscribe(cb)
  }

  private unsubscribe(cb: FrameCallback): void {
    this.callbacks.delete(cb)
    if (this.callbacks.size === 0) this.stopLoop()
  }

  private startLoop(): void {
    if (this.handle !== null || this.host === null || this.inFrame || this.hidden) return
    this.lastMs = this.host.now()
    const frame = (t: number): void => {
      this.handle = null
      this.inFrame = true
      const dtMs = Math.min(MAX_FRAME_MS, Math.max(0, t - this.lastMs))
      this.lastMs = t
      const dt = dtMs / 1000
      // Snapshot so a callback that unsubscribes mid-iteration is safe.
      for (const cb of [...this.callbacks]) {
        if (!this.callbacks.has(cb)) continue
        try { cb(t, dt) } catch (error) {
          // A failed surface must not strand the shared handle and freeze every
          // other animation. Report it once and remove only that subscriber.
          this.callbacks.delete(cb)
          console.error('Animation subscriber failed', error)
        }
      }
      this.inFrame = false
      if (this.callbacks.size > 0 && !this.hidden && this.host !== null) {
        this.handle = this.host.requestAnimationFrame(frame)
      } else {
        this.handle = null
      }
    }
    this.handle = this.host.requestAnimationFrame(frame)
  }

  private stopLoop(): void {
    if (this.handle !== null && this.host !== null) {
      this.host.cancelAnimationFrame(this.handle)
    }
    this.handle = null
  }
}

/** Clamp a raw frame delta (ms) to the scheduler's ceiling. Exposed for testing. */
export function clampFrameMs(rawMs: number): number {
  return Math.min(MAX_FRAME_MS, Math.max(0, rawMs))
}

/** The renderer-wide scheduler instance. */
export const frames = new FrameScheduler()
