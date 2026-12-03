// Frame-monitor tests (PRD §7.6 downgrade rule + yield-to-inference caps; M10 done-when
// "frame monitor"). Pure + clock-injected: frames are fed with explicit durations and
// timestamps (no real timers, no Date.now) so the 3 s window and the p95 / drop-fraction
// thresholds are exercised deterministically — the same discipline the palette perf test
// uses (logic determinism; timers are never a logic input here).
import { describe, it, expect } from 'vitest'
import {
  FrameMonitor,
  frameStats,
  shouldDowngrade,
  refreshIntervalMs,
  tierCaps,
  yieldedCaps,
  DOWNGRADE_WINDOW_MS,
  P95_REFRESH_MULTIPLIER,
} from './frameMonitor'

const NOW = 1_700_000_000_000

describe('refreshIntervalMs (§7.6)', () => {
  it('is 1000/Hz, defaulting to 60 Hz when unknown', () => {
    expect(refreshIntervalMs(60)).toBeCloseTo(16.667, 2)
    expect(refreshIntervalMs(120)).toBeCloseTo(8.333, 2)
    expect(refreshIntervalMs(0)).toBeCloseTo(16.667, 2) // unknown -> 60 Hz
    expect(refreshIntervalMs(-5)).toBeCloseTo(16.667, 2)
  })
})

describe('frameStats (§7.6)', () => {
  it('is empty-safe', () => {
    expect(frameStats([], 60)).toEqual({ count: 0, p95: 0, droppedFraction: 0 })
  })
  it('counts a frame as dropped when it exceeds the refresh interval', () => {
    // 16 ms < 16.667 interval (kept), 18 ms > interval (dropped) at 60 Hz.
    const s = frameStats([16, 16, 16, 18], 60)
    expect(s.count).toBe(4)
    expect(s.droppedFraction).toBeCloseTo(0.25, 5)
  })
  it('reports the 95th percentile frame time', () => {
    // 90 fast frames then 10 slow: nearest-rank p95 (index round(0.95*99)=94) lands in the slow tail.
    const many = Array.from({ length: 100 }, (_, i) => (i < 90 ? 16 : 40))
    expect(frameStats(many, 60).p95).toBe(40)
  })
})

describe('shouldDowngrade (§7.6)', () => {
  const refresh = 60
  const interval = refreshIntervalMs(refresh) // 16.667; 1.25x = 20.83

  it('never downgrades on an empty window', () => {
    expect(shouldDowngrade({ count: 0, p95: 999, droppedFraction: 1 }, refresh)).toBe(false)
  })
  it('does not downgrade a healthy window', () => {
    expect(shouldDowngrade({ count: 200, p95: 16, droppedFraction: 0 }, refresh)).toBe(false)
  })
  it('downgrades on the p95 rule alone (p95 > 1.25x interval, few drops)', () => {
    // p95 25 ms > 20.83; only 6% of frames dropped (<= 10% drop threshold).
    expect(25).toBeGreaterThan(P95_REFRESH_MULTIPLIER * interval)
    expect(shouldDowngrade({ count: 100, p95: 25, droppedFraction: 0.06 }, refresh)).toBe(true)
  })
  it('downgrades on the drop rule alone (>10% dropped, p95 within budget)', () => {
    // All frames 18 ms: dropped (>16.667) but p95 18 <= 20.83, so only the drop rule trips.
    expect(18).toBeLessThan(P95_REFRESH_MULTIPLIER * interval)
    expect(shouldDowngrade({ count: 100, p95: 18, droppedFraction: 1 }, refresh)).toBe(true)
  })
})

describe('tier caps + yield-to-inference (§7.3 / §7.6)', () => {
  it('maps each tier to its §7.3 caps', () => {
    expect(tierCaps('A', 120)).toEqual({ coreFpsCap: 120, wakeRipple: 'shader', liveStreamFps: 30, yielding: false })
    expect(tierCaps('A', 60)).toEqual({ coreFpsCap: 60, wakeRipple: 'shader', liveStreamFps: 30, yielding: false })
    expect(tierCaps('B', 60)).toEqual({ coreFpsCap: 60, wakeRipple: 'clip-path', liveStreamFps: 15, yielding: false })
    expect(tierCaps('C', 60)).toEqual({ coreFpsCap: 30, wakeRipple: 'off', liveStreamFps: 5, yielding: false })
  })
  it('caps Core fps at the display refresh, never above 120', () => {
    expect(tierCaps('A', 144).coreFpsCap).toBe(120)
  })
  it('does not change caps when no local model is generating', () => {
    expect(yieldedCaps('A', 120, false)).toEqual(tierCaps('A', 120))
  })
  it('yields Core to 30 fps, skips the ripple, drops the stream to 15 fps', () => {
    const y = yieldedCaps('A', 120, true)
    expect(y).toEqual({ coreFpsCap: 30, wakeRipple: 'off', liveStreamFps: 15, yielding: true })
  })
  it('never raises a cap above the tier value while yielding (Tier C stays low)', () => {
    const y = yieldedCaps('C', 60, true)
    expect(y.coreFpsCap).toBe(30) // min(30, 30)
    expect(y.liveStreamFps).toBe(5) // min(5, 15) — not raised to 15
    expect(y.wakeRipple).toBe('off')
    expect(y.yielding).toBe(true)
  })
})

/** Feed `count` frames of constant `durMs`, timestamps advancing by `durMs`; return the
 *  1-based frame index at which the monitor first signalled a downgrade, or -1. */
function feedConstant(mon: FrameMonitor, count: number, durMs: number, startMs: number): number {
  let firstDowngradeAt = -1
  for (let i = 0; i < count; i++) {
    const res = mon.sample(durMs, startMs + i * durMs)
    if (res && firstDowngradeAt === -1) firstDowngradeAt = i + 1
  }
  return firstDowngradeAt
}

describe('FrameMonitor rolling window (§7.6)', () => {
  it('ignores samples while no animation is active', () => {
    const mon = new FrameMonitor(60)
    for (let i = 0; i < 300; i++) mon.sample(50, NOW + i * 50) // way over budget, but not animating
    expect(mon.downgradeCount).toBe(0)
  })

  it('does not downgrade before a full 3 s window of sampling', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    // 30 ms frames are over budget, but stop just under 3 s of elapsed time.
    const framesUnder3s = Math.floor(DOWNGRADE_WINDOW_MS / 30) - 1 // 99 frames -> 2970 ms
    feedConstant(mon, framesUnder3s, 30, NOW)
    expect(mon.downgradeCount).toBe(0)
  })

  it('downgrades once a 3 s window of over-budget frames elapses (p95 rule)', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    const at = feedConstant(mon, 140, 30, NOW) // 30 ms >> 20.83 ms budget
    expect(mon.downgradeCount).toBe(1)
    // First trip at the first frame whose elapsed time reaches 3 s: ceil(3000/30)+1 = 101.
    expect(at).toBe(101)
  })

  it('never downgrades a healthy 60 Hz stream (16 ms frames over several seconds)', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    feedConstant(mon, 300, 16, NOW) // ~4.8 s of good frames
    expect(mon.downgradeCount).toBe(0)
  })

  it('requires a fresh 3 s window after acting, then can downgrade again (A->B->C)', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    feedConstant(mon, 101, 30, NOW) // first downgrade at ~3 s
    expect(mon.downgradeCount).toBe(1)
    feedConstant(mon, 101, 30, NOW + 101 * 30) // another fresh 3 s of bad frames
    expect(mon.downgradeCount).toBe(2)
  })

  it('resets all state on reset()', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    feedConstant(mon, 140, 30, NOW)
    expect(mon.downgradeCount).toBe(1)
    mon.reset()
    expect(mon.downgradeCount).toBe(0)
    expect(mon.animatingNow).toBe(false)
  })

  it('stops sampling and clears the window when animation ends', () => {
    const mon = new FrameMonitor(60)
    mon.setAnimating(true)
    feedConstant(mon, 50, 30, NOW) // partial window
    mon.setAnimating(false)
    expect(mon.currentStats().count).toBe(0)
  })
})
