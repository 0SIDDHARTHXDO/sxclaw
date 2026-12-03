import { describe, expect, it } from 'vitest'
import { WAKE_MIN_INTERVAL_MS, canFireRipple, isWakeTransition } from './wakeRippleGate'

describe('isWakeTransition', () => {
  it('wakes on Idle/Ready → Thinking', () => {
    expect(isWakeTransition('idle', 'thinking', false)).toBe(true)
    expect(isWakeTransition('ready', 'thinking', false)).toBe(true)
  })

  it('wakes on the first Thinking → Executing only', () => {
    expect(isWakeTransition('thinking', 'executing', true)).toBe(true)
    expect(isWakeTransition('thinking', 'executing', false)).toBe(false)
  })

  it('does not wake on other transitions', () => {
    expect(isWakeTransition('executing', 'thinking', true)).toBe(false)
    expect(isWakeTransition('waiting', 'executing', true)).toBe(false)
    expect(isWakeTransition('thinking', 'thinking', true)).toBe(false)
    expect(isWakeTransition('completed', 'idle', false)).toBe(false)
  })
})

describe('canFireRipple', () => {
  it('enforces the once-per-10-s limit', () => {
    expect(WAKE_MIN_INTERVAL_MS).toBe(10_000)
    expect(canFireRipple(0, 9_999)).toBe(false)
    expect(canFireRipple(0, 10_000)).toBe(true)
    expect(canFireRipple(Number.NEGATIVE_INFINITY, 0)).toBe(true)
  })
})
