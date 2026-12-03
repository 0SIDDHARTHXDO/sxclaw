import { describe, expect, it } from 'vitest'
import { coreFrame, isLoopingState, stateAccent, type AgentState } from './coreState'

describe('isLoopingState', () => {
  it('loops only while thinking, executing, or waiting', () => {
    expect(['thinking', 'executing', 'waiting'].every((s) => isLoopingState(s as AgentState))).toBe(true)
    expect(
      ['idle', 'ready', 'completed', 'error', 'paused', 'stopped', 'offline'].some((s) => isLoopingState(s as AgentState)),
    ).toBe(false)
  })
})

describe('stateAccent', () => {
  it('maps each state to its signature colour token', () => {
    expect(stateAccent('thinking')).toBe('var(--iris-400)')
    expect(stateAccent('executing')).toBe('var(--volt-500)')
    expect(stateAccent('waiting')).toBe('var(--amber-400)')
    expect(stateAccent('error')).toBe('var(--red-400)')
    expect(stateAccent('idle')).toBe('var(--neutral-400)')
  })
})

describe('coreFrame — static states', () => {
  it('idle draws 48 neutral ticks at 22%, a hidden pupil, and does not loop', () => {
    const f = coreFrame('idle', 0)
    expect(f.ticks).toHaveLength(48)
    expect(f.ticks.every((t) => t.opacity === 0.22 && t.color === 'var(--neutral-400)')).toBe(true)
    expect(f.pupil.shown).toBe(false)
    expect(f.arc.rotationDeg).toBe(0)
    expect(f.loops).toBe(false)
  })
  it('ready lights ticks volt-300, tightens the arcs to 0.92 and shows the pupil', () => {
    const f = coreFrame('ready', 0)
    expect(f.ticks.every((t) => t.opacity === 0.45 && t.color === 'var(--volt-300)')).toBe(true)
    expect(f.arc.rotationDeg).toBe(15)
    expect(f.arc.radiusScales).toEqual([0.92, 0.92, 0.92])
    expect(f.pupil.shown).toBe(true)
    expect(f.loops).toBe(false)
  })
  it('completed seals the arcs to 120 degrees and settles ticks to seal 55%', () => {
    const f = coreFrame('completed', 0)
    expect(f.arc.spanDeg).toBe(120)
    expect(f.ticks.every((t) => t.opacity === 0.55 && t.color === 'var(--seal-400)')).toBe(true)
    expect(f.pupil.shown).toBe(false)
  })
  it('offline hides every other tick and dims the arcs', () => {
    const f = coreFrame('offline', 0)
    expect(f.ticks[0]!.opacity).toBe(0.22)
    expect(f.ticks[1]!.opacity).toBe(0)
    expect(f.arc.opacity).toBe(0.35)
  })
  it('stopped drains all ticks to zero', () => {
    expect(coreFrame('stopped', 0).ticks.every((t) => t.opacity === 0)).toBe(true)
  })
  it('paused freezes progress at half opacity and replaces the pupil with bars', () => {
    const f = coreFrame('paused', 0, 0.5)
    expect(f.pauseBars).toBe(true)
    expect(f.pupil.shown).toBe(false)
    expect(f.ticks[0]!.opacity).toBe(0.5) // filled region, halved from 1.0
    expect(f.ticks[47]!.opacity).toBe(0.09) // unfilled, 0.18 halved
  })
})

describe('coreFrame — thinking', () => {
  it('peaks at the wave head and falls off within three ticks, and loops', () => {
    const f = coreFrame('thinking', 0)
    expect(f.loops).toBe(true)
    expect(f.ticks[0]!.opacity).toBeCloseTo(1.0)
    expect(f.ticks[3]!.opacity).toBeCloseTo(0.25)
    expect(f.ticks[4]!.opacity).toBeCloseTo(0.18)
    expect(f.ticks.every((t) => t.color === 'var(--iris-400)')).toBe(true)
  })
  it('moves the wave over time and breathes the arc radius per phase', () => {
    const a = coreFrame('thinking', 0)
    const b = coreFrame('thinking', 0.9) // half a 1.8 s revolution → head at tick 24
    expect(b.ticks[24]!.opacity).toBeGreaterThan(b.ticks[0]!.opacity)
    expect(a.ticks[0]!.opacity).toBeGreaterThan(b.ticks[0]!.opacity)
    // The three arcs breathe on different phases, so their radii are not all equal.
    expect(new Set(a.arc.radiusScales).size).toBeGreaterThan(1)
  })
})

describe('coreFrame — executing', () => {
  it('fills a progress dial with a pulsing head tick', () => {
    const f = coreFrame('executing', 0, 0.5)
    expect(f.loops).toBe(true)
    expect(f.ticks[0]!.opacity).toBe(1) // filled
    expect(f.ticks[23]!.opacity).toBe(1) // last filled before the head (head = 24)
    expect(f.ticks[25]!.opacity).toBe(0.18) // unfilled
    const head = f.ticks[24]!.opacity
    expect(head).toBeGreaterThanOrEqual(0.4)
    expect(head).toBeLessThanOrEqual(1)
  })
})

describe('coreFrame — waiting', () => {
  it('opens a five-tick amber gap at 12 o\'clock with breathing border ticks', () => {
    const f = coreFrame('waiting', 0)
    for (const i of [46, 47, 0, 1, 2]) expect(f.ticks[i]!.opacity).toBe(0)
    for (const i of [45, 3]) {
      expect(f.ticks[i]!.opacity).toBeGreaterThanOrEqual(0.5)
      expect(f.ticks[i]!.opacity).toBeLessThanOrEqual(1)
    }
    expect(f.ticks[24]!.opacity).toBe(0.4)
    expect(f.arc.radiusScales).toEqual([1.08, 1.08, 1.08])
    expect(f.loops).toBe(true)
  })
})

describe('coreFrame — error', () => {
  it('reddens the head cluster and dims the rest, retracting the arcs', () => {
    const f = coreFrame('error', 0, 0.5) // head = 24
    for (const i of [22, 23, 24, 25, 26]) {
      expect(f.ticks[i]!.opacity).toBe(1)
      expect(f.ticks[i]!.color).toBe('var(--red-400)')
    }
    expect(f.ticks[10]!.opacity).toBe(0.14)
    expect(f.arc.rotationDeg).toBe(-6)
    expect(f.arc.radiusScales).toEqual([0.88, 0.88, 0.88])
    expect(f.loops).toBe(false)
  })
})
