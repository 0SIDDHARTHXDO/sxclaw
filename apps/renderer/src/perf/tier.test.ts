import { describe, expect, it } from 'vitest'
import { chooseTier, hardwareTier, inputFromReport, type TierInput } from './tier'

/** Full TierInput with safe defaults; override only the fields a case exercises. */
function tin(o: Partial<TierInput> = {}): TierInput {
  return {
    mode: o.mode ?? 'auto',
    gpuCompositing: o.gpuCompositing ?? true,
    webgl2: o.webgl2 ?? true,
    softwareRenderer: o.softwareRenderer ?? false,
    onBattery: o.onBattery ?? false,
    batteryLevel: o.batteryLevel ?? 1,
    balancedOnBattery: o.balancedOnBattery ?? true,
    gpuCrashes: o.gpuCrashes ?? 0,
    monitorDowngrades: o.monitorDowngrades ?? 0,
  }
}

describe('hardwareTier', () => {
  it('is C when software rendering, regardless of WebGL2', () => {
    expect(hardwareTier({ softwareRenderer: true, gpuCompositing: true, webgl2: true })).toBe('C')
  })
  it('is C when GPU compositing is off', () => {
    expect(hardwareTier({ softwareRenderer: false, gpuCompositing: false, webgl2: true })).toBe('C')
  })
  it('is B when compositing is on but WebGL2 is unavailable', () => {
    expect(hardwareTier({ softwareRenderer: false, gpuCompositing: true, webgl2: false })).toBe('B')
  })
  it('is A with compositing and WebGL2 on hardware', () => {
    expect(hardwareTier({ softwareRenderer: false, gpuCompositing: true, webgl2: true })).toBe('A')
  })
})

describe('chooseTier — user modes', () => {
  it('efficient is always C, even on capable hardware', () => {
    expect(chooseTier(tin({ mode: 'efficient' }))).toBe('C')
  })
  it('balanced is B on A- or B-capable hardware', () => {
    expect(chooseTier(tin({ mode: 'balanced' }))).toBe('B')
    expect(chooseTier(tin({ mode: 'balanced', webgl2: false }))).toBe('B')
  })
  it('balanced never exceeds hardware: software stays C', () => {
    expect(chooseTier(tin({ mode: 'balanced', softwareRenderer: true }))).toBe('C')
  })
  it('maximum keeps A on battery (skips the battery downgrade)', () => {
    expect(chooseTier(tin({ mode: 'maximum', onBattery: true, batteryLevel: 0.1, balancedOnBattery: true }))).toBe('A')
  })
  it('maximum cannot exceed hardware', () => {
    expect(chooseTier(tin({ mode: 'maximum', webgl2: false }))).toBe('B')
    expect(chooseTier(tin({ mode: 'maximum', softwareRenderer: true }))).toBe('C')
  })
})

describe('chooseTier — auto battery policy', () => {
  it('stays A on AC power at full battery', () => {
    expect(chooseTier(tin({ mode: 'auto' }))).toBe('A')
  })
  it('drops A to B on battery when "Balanced on battery" is on', () => {
    expect(chooseTier(tin({ onBattery: true, batteryLevel: 0.95, balancedOnBattery: true }))).toBe('B')
  })
  it('drops A to B on battery at or below 40% even without the balanced setting', () => {
    expect(chooseTier(tin({ onBattery: true, batteryLevel: 0.4, balancedOnBattery: false }))).toBe('B')
    expect(chooseTier(tin({ onBattery: true, batteryLevel: 0.39, balancedOnBattery: false }))).toBe('B')
  })
  it('keeps A on battery above 40% when the balanced setting is off', () => {
    expect(chooseTier(tin({ onBattery: true, batteryLevel: 0.8, balancedOnBattery: false }))).toBe('A')
  })
})

describe('chooseTier — crashes and monitor downgrades', () => {
  it('forces C after two GPU crashes, even from A', () => {
    expect(chooseTier(tin({ gpuCrashes: 2 }))).toBe('C')
    expect(chooseTier(tin({ gpuCrashes: 5 }))).toBe('C')
  })
  it('a single GPU crash does not force C', () => {
    expect(chooseTier(tin({ gpuCrashes: 1 }))).toBe('A')
  })
  it('lowers by one tier per monitor downgrade, clamped at C', () => {
    expect(chooseTier(tin({ monitorDowngrades: 1 }))).toBe('B')
    expect(chooseTier(tin({ monitorDowngrades: 2 }))).toBe('C')
    expect(chooseTier(tin({ monitorDowngrades: 9 }))).toBe('C')
  })
  it('monitor downgrades still apply in maximum mode', () => {
    expect(chooseTier(tin({ mode: 'maximum', monitorDowngrades: 1 }))).toBe('B')
  })
})

describe('inputFromReport', () => {
  it('copies the GPU fields and fills defaults', () => {
    const i = inputFromReport({ gpuCompositing: true, webgl2: false, softwareRenderer: false })
    expect(i.webgl2).toBe(false)
    expect(i.mode).toBe('auto')
    expect(i.batteryLevel).toBe(1)
    expect(chooseTier(i)).toBe('B')
  })
  it('applies overrides on top of the report', () => {
    const i = inputFromReport({ gpuCompositing: true, webgl2: true, softwareRenderer: false }, { mode: 'efficient' })
    expect(i.mode).toBe('efficient')
    expect(chooseTier(i)).toBe('C')
  })
})
