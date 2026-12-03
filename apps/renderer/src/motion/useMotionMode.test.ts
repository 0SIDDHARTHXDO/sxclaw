import { afterEach, describe, expect, it } from 'vitest'
import {
  getMotionMode,
  getMotionPreference,
  resolveMotionMode,
  setMotionPreference,
} from './useMotionMode'

afterEach(() => setMotionPreference('system'))

describe('resolveMotionMode', () => {
  it('"full" overrides the OS in both directions', () => {
    expect(resolveMotionMode('full', true)).toBe('full')
    expect(resolveMotionMode('full', false)).toBe('full')
  })
  it('"reduced" always reduces regardless of the OS', () => {
    expect(resolveMotionMode('reduced', false)).toBe('reduced')
    expect(resolveMotionMode('reduced', true)).toBe('reduced')
  })
  it('"system" follows the OS signal', () => {
    expect(resolveMotionMode('system', true)).toBe('reduced')
    expect(resolveMotionMode('system', false)).toBe('full')
  })
})

describe('preference state', () => {
  it('defaults to system (full when the OS does not request reduced)', () => {
    expect(getMotionPreference()).toBe('system')
    expect(getMotionMode()).toBe('full')
  })
  it('a "reduced" preference resolves to reduced even without an OS signal', () => {
    setMotionPreference('reduced')
    expect(getMotionPreference()).toBe('reduced')
    expect(getMotionMode()).toBe('reduced')
  })
  it('a "full" preference resolves to full', () => {
    setMotionPreference('full')
    expect(getMotionMode()).toBe('full')
  })
})
