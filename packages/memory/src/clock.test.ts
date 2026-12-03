import { describe, expect, it } from 'vitest'
import { currentTimestamp, normalizeTimestamp, systemClock, type NowFunction } from './clock'

/** currentTimestamp must fall back to the real wall clock for any unusable reading. */
const bracketRealClock = (now: NowFunction): void => {
  const before = Date.now()
  const result = currentTimestamp(now)
  const after = Date.now()
  expect(Number.isSafeInteger(result)).toBe(true)
  expect(result).toBeGreaterThanOrEqual(before)
  expect(result).toBeLessThanOrEqual(after)
}

describe('systemClock', () => {
  it('returns a safe non-negative integer tracking the real clock', () => {
    const before = Date.now()
    const value = systemClock()
    const after = Date.now()
    expect(Number.isSafeInteger(value)).toBe(true)
    expect(value).toBeGreaterThanOrEqual(before)
    expect(value).toBeLessThanOrEqual(after)
  })

  it('never moves backwards across successive calls', () => {
    expect(systemClock()).toBeLessThanOrEqual(systemClock())
  })
})

describe('currentTimestamp', () => {
  it('floors a finite fractional reading', () => {
    expect(currentTimestamp(() => 1234.99)).toBe(1234)
  })

  it('passes an exact safe integer straight through, including zero', () => {
    expect(currentTimestamp(() => 1000)).toBe(1000)
    expect(currentTimestamp(() => 0)).toBe(0)
    expect(currentTimestamp(() => Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('falls back to the real clock for a negative reading', () => {
    bracketRealClock(() => -5)
  })

  it('falls back to the real clock for NaN', () => {
    bracketRealClock(() => Number.NaN)
  })

  it('falls back to the real clock for either infinity', () => {
    bracketRealClock(() => Number.POSITIVE_INFINITY)
    bracketRealClock(() => Number.NEGATIVE_INFINITY)
  })

  it('falls back to the real clock for a non-number reading', () => {
    bracketRealClock(() => 'not a number' as unknown as number)
  })

  it('falls back to the real clock for an unsafe integer above the max', () => {
    bracketRealClock(() => Number.MAX_SAFE_INTEGER + 1)
  })
})
describe('normalizeTimestamp', () => {
  it('floors a finite fractional value', () => {
    expect(normalizeTimestamp(1699999999999.7)).toBe(1699999999999)
  })

  it('passes a safe non-negative integer through, including zero', () => {
    expect(normalizeTimestamp(42)).toBe(42)
    expect(normalizeTimestamp(0)).toBe(0)
    expect(normalizeTimestamp(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('collapses any non-finite value to zero', () => {
    expect(normalizeTimestamp(Number.NaN)).toBe(0)
    expect(normalizeTimestamp(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizeTimestamp(Number.NEGATIVE_INFINITY)).toBe(0)
  })

  it('collapses a negative value to zero, flooring first', () => {
    expect(normalizeTimestamp(-1)).toBe(0)
    expect(normalizeTimestamp(-0.5)).toBe(0)
  })

  it('collapses an unsafe integer above the max to zero', () => {
    expect(normalizeTimestamp(Number.MAX_SAFE_INTEGER + 1)).toBe(0)
  })
})
