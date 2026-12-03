import { describe, expect, it } from 'vitest'
import { STATE_LIGHT_LAYERS, stateLightTargets } from './stateLightModel'

describe('stateLightTargets', () => {
  it('lights exactly one layer at the 3.4 table alpha, rest at zero', () => {
    expect(stateLightTargets('ready').volt).toBeCloseTo(0.06)
    expect(stateLightTargets('thinking').iris).toBeCloseTo(0.07)
    expect(stateLightTargets('executing').volt).toBeCloseTo(0.08)
    expect(stateLightTargets('waiting').amber).toBeCloseTo(0.06)
    expect(stateLightTargets('error').red).toBeCloseTo(0.05)
    // Ready lights volt only.
    const ready = stateLightTargets('ready')
    for (const layer of STATE_LIGHT_LAYERS) {
      if (layer !== 'volt') expect(ready[layer]).toBe(0)
    }
  })

  it('rests on neutral for idle and for the untabulated supporting states', () => {
    expect(stateLightTargets('idle').neutral).toBeCloseTo(0.035)
    expect(stateLightTargets('paused').neutral).toBeCloseTo(0.035)
    expect(stateLightTargets('stopped').neutral).toBeCloseTo(0.035)
    expect(stateLightTargets('offline').neutral).toBeCloseTo(0.035)
  })

  it('completed lights seal, then decays to neutral over 4 s', () => {
    expect(stateLightTargets('completed').seal).toBeCloseTo(0.06)
    expect(stateLightTargets('completed').neutral).toBe(0)
    const decayed = stateLightTargets('completed', 'A', true)
    expect(decayed.seal).toBe(0)
    expect(decayed.neutral).toBeCloseTo(0.035)
  })

  it('is fixed at neutral in Tier C regardless of state', () => {
    const exec = stateLightTargets('executing', 'C')
    expect(exec.neutral).toBeCloseTo(0.035)
    expect(exec.volt).toBe(0)
    expect(stateLightTargets('error', 'C').red).toBe(0)
  })
})
