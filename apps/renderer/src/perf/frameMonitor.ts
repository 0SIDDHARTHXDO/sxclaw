// Live frame monitor (PRD §7.6). Decides performance-tier downgrades from real frame
// timings, and computes the reduced frame caps the UI must honour while a local model
// generates on the same GPU ("yield to inference", §7.6). Pure + clock-injected: the
// DOM layer wires a PerformanceObserver for `long-animation-frame` plus a frame-delta
// sampler (both run ONLY while an animation is active) and feeds durations here; this
// module holds the rolling window and the downgrade decision so both are testable
// without a browser or real timers. It never upgrades — the §7.6 upgrade rule (a
// temporary battery downgrade cleared for 10 min) is handled by re-resolving the tier
// from power state in chooseTier, not here. No component checks fps itself (§7.3).
import type { Tier } from './tier'

/** Downgrade evaluation window (§7.6): "in any 3 s window with animation running". */
export const DOWNGRADE_WINDOW_MS = 3000
/** p95 frame time above 1.25× the refresh interval trips a downgrade (§7.6). */
export const P95_REFRESH_MULTIPLIER = 1.25
/** More than 10% of frames dropped trips a downgrade (§7.6). */
export const DROP_FRACTION_THRESHOLD = 0.1
/** Yield-to-inference caps (§7.6): Core ≤ 30 fps, ripple skipped, live stream ≤ 15 fps. */
export const YIELD_CORE_FPS = 30
export const YIELD_LIVE_STREAM_FPS = 15

/** Refresh interval (ms per frame) for a refresh rate; defaults to 60 Hz when unknown. */
export function refreshIntervalMs(refreshHz: number): number {
  return refreshHz > 0 ? 1000 / refreshHz : 1000 / 60
}

/** The p-th percentile of an ascending-sorted list (nearest-rank). */
function percentileAsc(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.round((p / 100) * (sortedAsc.length - 1))))
  return sortedAsc[idx]!
}

export interface FrameStats {
  count: number
  /** 95th-percentile frame duration (ms). */
  p95: number
  /** Fraction of frames whose duration exceeded the refresh interval (a missed vsync). */
  droppedFraction: number
}
/** Frame statistics over a set of frame durations (ms) at a refresh rate (§7.6). */
export function frameStats(durationsMs: readonly number[], refreshHz: number): FrameStats {
  const n = durationsMs.length
  if (n === 0) return { count: 0, p95: 0, droppedFraction: 0 }
  const interval = refreshIntervalMs(refreshHz)
  let dropped = 0
  for (const d of durationsMs) if (d > interval) dropped++
  const sorted = [...durationsMs].sort((a, b) => a - b)
  return { count: n, p95: percentileAsc(sorted, 95), droppedFraction: dropped / n }
}

/** Whether these stats trip the §7.6 downgrade rule at this refresh rate. */
export function shouldDowngrade(stats: FrameStats, refreshHz: number): boolean {
  if (stats.count === 0) return false
  const interval = refreshIntervalMs(refreshHz)
  return stats.p95 > P95_REFRESH_MULTIPLIER * interval || stats.droppedFraction > DROP_FRACTION_THRESHOLD
}

export type WakeRippleMode = 'shader' | 'clip-path' | 'off'

export interface FrameCaps {
  /** Max fps the Core renderer draws at (§7.3). */
  coreFpsCap: number
  /** Wake Ripple technique for this tier (§7.3). */
  wakeRipple: WakeRippleMode
  /** Max fps for the live screen stream in Mission Control (§7.3). */
  liveStreamFps: number
  /** Whether the UI is currently yielding the GPU to a local model (§7.6). */
  yielding: boolean
}

/** Base per-tier caps from the §7.3 tier table (before any yield-to-inference). */
export function tierCaps(tier: Tier, refreshHz: number): FrameCaps {
  if (tier === 'A') {
    return { coreFpsCap: Math.min(refreshHz > 0 ? refreshHz : 120, 120), wakeRipple: 'shader', liveStreamFps: 30, yielding: false }
  }
  if (tier === 'B') return { coreFpsCap: 60, wakeRipple: 'clip-path', liveStreamFps: 15, yielding: false }
  return { coreFpsCap: 30, wakeRipple: 'off', liveStreamFps: 5, yielding: false }
}

/**
 * Effective caps once yield-to-inference is applied (§7.6): while a local model
 * generates on the same GPU the Core caps at 30 fps, the Wake Ripple is skipped, and
 * the live stream drops to 15 fps. Never raises a cap above the tier's own value.
 */
export function yieldedCaps(tier: Tier, refreshHz: number, localModelGenerating: boolean): FrameCaps {
  const base = tierCaps(tier, refreshHz)
  if (!localModelGenerating) return base
  return {
    coreFpsCap: Math.min(base.coreFpsCap, YIELD_CORE_FPS),
    wakeRipple: 'off',
    liveStreamFps: Math.min(base.liveStreamFps, YIELD_LIVE_STREAM_FPS),
    yielding: true,
  }
}
interface Sample {
  durationMs: number
  atMs: number
}

/**
 * Rolling frame-timing window that decides tier downgrades (§7.6). The sampler feeds it
 * only while an animation is active. A downgrade needs a full 3 s of continuous
 * sampling first; thereafter every frame is evaluated over the trailing 3 s window
 * ("any 3 s window"). Each trip lowers the tier by one — it returns the new downgrade
 * count for chooseTier's `monitorDowngrades` — then requires another fresh 3 s before it
 * can trip again, so the tier change has time to take effect (no thrashing). Never upgrades.
 */
export class FrameMonitor {
  private samples: Sample[] = []
  private downgrades = 0
  private animating = false
  private sampleStartMs: number | null = null
  private refreshHz: number

  constructor(refreshHz = 60) {
    this.refreshHz = refreshHz > 0 ? refreshHz : 60
  }

  setRefreshHz(hz: number): void {
    if (hz > 0) this.refreshHz = hz
  }

  /** Turn sampling on/off; turning it off clears the window (the sampler stops, §7.6). */
  setAnimating(on: boolean): void {
    this.animating = on
    if (!on) {
      this.samples = []
      this.sampleStartMs = null
    }
  }

  get animatingNow(): boolean {
    return this.animating
  }

  get downgradeCount(): number {
    return this.downgrades
  }

  private trim(nowMs: number): void {
    const cutoff = nowMs - DOWNGRADE_WINDOW_MS
    let i = 0
    while (i < this.samples.length && this.samples[i]!.atMs < cutoff) i++
    if (i > 0) this.samples.splice(0, i)
  }

  /**
   * Feed one frame duration (ms) observed at `nowMs`. Ignored unless an animation is
   * active. Returns a downgrade event with the new count once a full 3 s window trips
   * the rule (the window then resets so the same span can't re-trigger); else null.
   */
  sample(durationMs: number, nowMs: number): { downgrade: true; count: number } | null {
    if (!this.animating) return null
    if (this.sampleStartMs === null) this.sampleStartMs = nowMs
    this.samples.push({ durationMs, atMs: nowMs })
    this.trim(nowMs)
    if (nowMs - this.sampleStartMs < DOWNGRADE_WINDOW_MS) return null
    const stats = frameStats(this.samples.map((s) => s.durationMs), this.refreshHz)
    if (!shouldDowngrade(stats, this.refreshHz)) return null
    this.downgrades += 1
    this.samples = []
    this.sampleStartMs = null
    return { downgrade: true, count: this.downgrades }
  }

  /** Snapshot the current trailing-window stats (for the Resource popover / tests). */
  currentStats(): FrameStats {
    return frameStats(this.samples.map((s) => s.durationMs), this.refreshHz)
  }

  /** Clear all state (session end / tests). */
  reset(): void {
    this.samples = []
    this.downgrades = 0
    this.animating = false
    this.sampleStartMs = null
  }
}
