import { afterEach, describe, expect, it, vi } from 'vitest'
import { clampFrameMs, FrameScheduler } from './raf'

/** A hand-driven rAF host: advance the clock, then flush() to run the pending frame. */
function makeHost() {
  let t = 0
  let pending: ((t: number) => void) | null = null
  let handle = 0
  const host = {
    requestAnimationFrame: (cb: (t: number) => void): number => {
      pending = cb
      return ++handle
    },
    cancelAnimationFrame: (): void => {
      pending = null
    },
    now: (): number => t,
  }
  return {
    host,
    advance(ms: number): void {
      t += ms
    },
    flush(): void {
      const cb = pending
      pending = null
      if (cb) cb(t)
    },
    hasPending(): boolean {
      return pending !== null
    },
  }
}

describe('clampFrameMs', () => {
  it('clamps to the 64 ms ceiling', () => {
    expect(clampFrameMs(200)).toBe(64)
    expect(clampFrameMs(64)).toBe(64)
  })
  it('passes normal frames through', () => {
    expect(clampFrameMs(16)).toBe(16)
  })
  it('floors negative deltas at zero', () => {
    expect(clampFrameMs(-5)).toBe(0)
  })
})

describe('FrameScheduler', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
  it('isolates a throwing surface and keeps the shared clock alive', () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const h = makeHost(); const scheduler = new FrameScheduler(h.host)
    const healthy = vi.fn(); const broken = vi.fn(() => { throw new Error('broken surface') })
    scheduler.subscribe(broken); scheduler.subscribe(healthy)
    h.advance(16); h.flush(); h.advance(16); h.flush()
    expect(broken).toHaveBeenCalledTimes(1); expect(report).toHaveBeenCalledTimes(1)
    expect(healthy).toHaveBeenCalledTimes(2); expect(scheduler.running).toBe(true)
  })
  it('does not schedule duplicate frames when the last callback replaces itself', () => {
    const h = makeHost(); const request = vi.spyOn(h.host, 'requestAnimationFrame')
    const scheduler = new FrameScheduler(h.host); const replacement = vi.fn()
    const off = scheduler.subscribe(() => { off(); scheduler.subscribe(replacement) })
    h.advance(16); h.flush()
    expect(request).toHaveBeenCalledTimes(2)
    h.advance(16); h.flush(); expect(replacement).toHaveBeenCalledTimes(1)
  })
  it('starts hidden and resumes only when the window becomes visible', () => {
    let onVisibility!: () => void
    const doc = { visibilityState: 'hidden', addEventListener: (_: string, fn: () => void) => { onVisibility = fn } }
    vi.stubGlobal('document', doc)
    const h = makeHost(); const scheduler = new FrameScheduler(h.host); const callback = vi.fn()
    scheduler.subscribe(callback); expect(scheduler.running).toBe(false)
    doc.visibilityState = 'visible'; onVisibility(); h.advance(16); h.flush()
    expect(callback).toHaveBeenCalledTimes(1)
    doc.visibilityState = 'hidden'; onVisibility(); expect(scheduler.running).toBe(false)
  })
  it('does not run until something subscribes', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    expect(s.running).toBe(false)
    expect(s.size).toBe(0)
  })

  it('starts the loop on subscribe and delivers a clamped dt in seconds', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    const seen: number[] = []
    s.subscribe((_now, dt) => seen.push(dt))
    expect(s.running).toBe(true)

    h.advance(16)
    h.flush()
    expect(seen[0]).toBeCloseTo(0.016, 5)

    h.advance(200) // a long stall must clamp to 64 ms
    h.flush()
    expect(seen[1]).toBeCloseTo(0.064, 5)
  })

  it('keeps requesting frames while a subscriber remains', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    s.subscribe(() => {})
    h.advance(16)
    h.flush()
    expect(h.hasPending()).toBe(true) // rescheduled itself
  })

  it('stops the loop when the last subscriber leaves', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    const unsub = s.subscribe(() => {})
    unsub()
    expect(s.size).toBe(0)
    expect(s.running).toBe(false)
    expect(h.hasPending()).toBe(false)
  })

  it('runs every active subscriber each frame', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    let a = 0
    let b = 0
    s.subscribe(() => a++)
    s.subscribe(() => b++)
    expect(s.size).toBe(2)
    h.advance(16)
    h.flush()
    expect(a).toBe(1)
    expect(b).toBe(1)
  })

  it('is safe when a callback unsubscribes another mid-frame', () => {
    const h = makeHost()
    const s = new FrameScheduler(h.host)
    let bCalls = 0
    let unsubB = (): void => {}
    s.subscribe(() => unsubB())
    unsubB = s.subscribe(() => bCalls++)

    h.advance(16)
    expect(() => h.flush()).not.toThrow() // b is still in this frame's snapshot
    const afterFirst = bCalls

    h.advance(16)
    h.flush()
    expect(bCalls).toBe(afterFirst) // removed, so not called again
  })
})
