import { describe, expect, it } from 'vitest'
import { RADIO_NEXT_KEYS, RADIO_PREV_KEYS, radioGroupKeyDecision } from './radioModel'

describe('radioGroupKeyDecision (§13.31 radiogroup arrows)', () => {
  const enabled = ['a', 'b', 'c']

  it('advances on Down/Right and retreats on Up/Left', () => {
    expect(radioGroupKeyDecision('ArrowDown', 'a', enabled)).toEqual({ value: 'b' })
    expect(radioGroupKeyDecision('ArrowRight', 'b', enabled)).toEqual({ value: 'c' })
    expect(radioGroupKeyDecision('ArrowUp', 'b', enabled)).toEqual({ value: 'a' })
    expect(radioGroupKeyDecision('ArrowLeft', 'c', enabled)).toEqual({ value: 'b' })
  })

  it('wraps around both ends', () => {
    expect(radioGroupKeyDecision('ArrowDown', 'c', enabled)).toEqual({ value: 'a' })
    expect(radioGroupKeyDecision('ArrowUp', 'a', enabled)).toEqual({ value: 'c' })
  })

  it('lands on the first enabled value when current is not among them', () => {
    // The enabled list has already dropped disabled options; a stale/disabled current → first.
    expect(radioGroupKeyDecision('ArrowDown', 'x', enabled)).toEqual({ value: 'a' })
    expect(radioGroupKeyDecision('ArrowUp', 'x', enabled)).toEqual({ value: 'a' })
  })

  it('returns { value: null } for an arrow when nothing is navigable', () => {
    // Caller still preventDefaults the arrow, but selects nothing.
    expect(radioGroupKeyDecision('ArrowDown', 'a', [])).toEqual({ value: null })
  })

  it('returns null for any non-arrow key so the browser keeps it', () => {
    expect(radioGroupKeyDecision('Enter', 'a', enabled)).toBeNull()
    expect(radioGroupKeyDecision(' ', 'a', enabled)).toBeNull()
    expect(radioGroupKeyDecision('Tab', 'a', enabled)).toBeNull()
    expect(radioGroupKeyDecision('a', 'a', enabled)).toBeNull()
  })

  it('exposes the arrow key sets it recognises', () => {
    expect(RADIO_NEXT_KEYS).toEqual(['ArrowDown', 'ArrowRight'])
    expect(RADIO_PREV_KEYS).toEqual(['ArrowUp', 'ArrowLeft'])
  })
})
