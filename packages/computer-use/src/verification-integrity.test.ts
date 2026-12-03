import { describe, expect, it } from 'vitest'
import { VerificationEngine, defaultExpectedState } from './verification'
import type { DesktopHost, Observation } from './types'

const observation = {
  at: 1, frame: null, stateText: '', focused: null, windows: [], cursor: { x: 0, y: 0 },
  diff: null, worldRevision: 1
} as unknown as Observation
const host = { fileExists: async () => true, readFileHead: async () => 'unrelated text' } as unknown as DesktopHost
const signal = new AbortController().signal

describe('completion evidence must prove the requested state', () => {
  it('does not treat an unverified custom claim as success', async () => {
    const result = await new VerificationEngine(host).verify({ summary: 'Task done', predicates: [{ kind: 'custom', value: 'The model says complete' }] }, observation, signal)
    expect(result.passed).toBe(false)
    expect(result.tier).toBeNull()
  })
  it('does not verify unchanged or absent screen evidence using a zero threshold', async () => {
    const result = await new VerificationEngine(host).verify({ summary: 'Changed', predicates: [{ kind: 'screen_changed', minChangePercent: 0 }] }, observation, signal)
    expect(result.passed).toBe(false)
  })
  it('does not verify file contents without expected text', async () => {
    const result = await new VerificationEngine(host).verify({ summary: 'Correct contents', predicates: [{ kind: 'file_contains', target: 'fixture.txt' }] }, observation, signal)
    expect(result.passed).toBe(false)
  })
  it('does not call a write/run an observation with no postcondition', async () => {
    for (const action of ['left_click', 'code_patch', 'code_run']) {
      const result = await new VerificationEngine(host).verify(defaultExpectedState(action), observation, signal, action)
      expect(result.passed, action).toBe(false)
    }
  })
})
