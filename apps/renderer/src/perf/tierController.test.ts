// Tests for the runtime tier controller (§7.3–§7.6). Node env, no DOM: applyTier/stampCaps
// are DOM-guarded no-ops here, so we assert the composed tier + caps logic directly.
import { describe, it, expect } from 'vitest'
import { TierController } from './tierController'

describe('TierController — initial resolution', () => {
  it('resolves Tier A with a healthy GPU on auto at 60 Hz', () => {
    const c = new TierController()
    expect(c.getTier()).toBe('A')
    const caps = c.getCaps()
    expect(caps.coreFpsCap).toBe(60)
    expect(caps.wakeRipple).toBe('shader')
    expect(caps.liveStreamFps).toBe(30)
    expect(caps.yielding).toBe(false)
  })

  it('caps Core at the display refresh rate (120 Hz) on Tier A', () => {
    const c = new TierController({ refreshHz: 120 })
    expect(c.getCaps().coreFpsCap).toBe(120)
  })
})

describe('TierController — input-driven tiers', () => {
  it('efficient mode forces Tier C caps', () => {
    const c = new TierController()
    c.setMode('efficient')
    expect(c.getTier()).toBe('C')
    const caps = c.getCaps()
    expect(caps.coreFpsCap).toBe(30)
    expect(caps.wakeRipple).toBe('off')
    expect(caps.liveStreamFps).toBe(5)
  })

  it('balanced mode lands on Tier B on healthy hardware', () => {
    const c = new TierController()
    c.setMode('balanced')
    expect(c.getTier()).toBe('B')
    expect(c.getCaps().wakeRipple).toBe('clip-path')
  })

  it('a software renderer forces Tier C on auto', () => {
    const c = new TierController()
    c.setGpuReport({ gpuCompositing: false, webgl2: false, softwareRenderer: true })
    expect(c.getTier()).toBe('C')
  })

  it('missing WebGL2 lands on Tier B on auto', () => {
    const c = new TierController()
    c.setGpuReport({ gpuCompositing: true, webgl2: false, softwareRenderer: false })
    expect(c.getTier()).toBe('B')
  })

  it('two GPU crashes force Tier C', () => {
    const c = new TierController()
    c.setGpuCrashes(2)
    expect(c.getTier()).toBe('C')
  })
})

describe('TierController — yield to inference (§7.6)', () => {
  it('lowers caps while a local model generates, then restores', () => {
    const c = new TierController()
    c.setLocalModelGenerating(true)
    let caps = c.getCaps()
    expect(caps.coreFpsCap).toBe(30)
    expect(caps.wakeRipple).toBe('off')
    expect(caps.liveStreamFps).toBe(15)
    expect(caps.yielding).toBe(true)
    c.setLocalModelGenerating(false)
    caps = c.getCaps()
    expect(caps.yielding).toBe(false)
    expect(caps.coreFpsCap).toBe(60)
  })
})

describe('TierController — monitor downgrades (§7.6)', () => {
  it('lowers the tier after a full 3 s window of dropped frames', () => {
    const c = new TierController()
    c.setAnimating(true)
    // 40 ms frames at 60 Hz (interval ~16.7 ms) trip both p95 and drop-fraction rules.
    for (let t = 0; t <= 3000; t += 100) c.onFrame(40, t)
    expect(c.downgradeCount).toBe(1)
    expect(c.getTier()).toBe('B')
  })

  it('ignores frames while no animation is active', () => {
    const c = new TierController()
    for (let t = 0; t <= 3000; t += 100) c.onFrame(40, t)
    expect(c.downgradeCount).toBe(0)
    expect(c.getTier()).toBe('A')
  })

  it('never upgrades: reset clears the downgrade back to the resolved tier', () => {
    const c = new TierController()
    c.setAnimating(true)
    for (let t = 0; t <= 3000; t += 100) c.onFrame(40, t)
    expect(c.getTier()).toBe('B')
    c.reset()
    expect(c.downgradeCount).toBe(0)
    expect(c.getTier()).toBe('A')
  })
})

describe('TierController — subscriptions', () => {
  it('notifies subscribers on every resolve and stops after unsubscribe', () => {
    const c = new TierController()
    let calls = 0
    const off = c.subscribe(() => {
      calls++
    })
    c.setMode('balanced')
    c.setMode('efficient')
    expect(calls).toBe(2)
    off()
    c.setMode('auto')
    expect(calls).toBe(2)
  })
})
