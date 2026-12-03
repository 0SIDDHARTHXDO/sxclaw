import { describe, expect, it } from 'vitest'
import { stateDotSpec } from './stateDotShape'
import type { AgentState } from './coreState'

describe('stateDotSpec', () => {
  it('gives every state a distinct shape (shape carries state, not colour alone)', () => {
    const states: AgentState[] = ['idle', 'ready', 'thinking', 'executing', 'waiting', 'completed', 'error', 'paused', 'stopped']
    const shapes = states.map((s) => stateDotSpec(s).shape)
    expect(new Set(shapes).size).toBe(states.length)
  })

  it('maps the 13.19 table shapes exactly', () => {
    expect(stateDotSpec('idle').shape).toBe('ring')
    expect(stateDotSpec('ready').shape).toBe('dot')
    expect(stateDotSpec('thinking').shape).toBe('dot-ring')
    expect(stateDotSpec('executing').shape).toBe('dot-pulse')
    expect(stateDotSpec('waiting').shape).toBe('ring-gap')
    expect(stateDotSpec('completed').shape).toBe('check')
    expect(stateDotSpec('error').shape).toBe('cross')
    expect(stateDotSpec('paused').shape).toBe('bars')
    expect(stateDotSpec('stopped').shape).toBe('square')
  })

  it('loops only for executing (its outer ring pulses on a 1.2 s loop)', () => {
    expect(stateDotSpec('executing').loops).toBe(true)
    for (const s of ['idle', 'ready', 'thinking', 'waiting', 'completed', 'error', 'paused', 'stopped'] as AgentState[]) {
      expect(stateDotSpec(s).loops).toBe(false)
    }
  })

  it('stopped borrows the paused colour, offline falls back to the idle ring', () => {
    expect(stateDotSpec('stopped').color).toBe('var(--state-paused)')
    expect(stateDotSpec('offline').shape).toBe('ring')
    expect(stateDotSpec('offline').color).toBe('var(--state-idle)')
  })
})
