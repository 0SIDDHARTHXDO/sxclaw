import { describe, expect, it } from 'vitest'
import { TestConcurrencyService, clampTestConcurrency } from './test-concurrency'

const memory = () => {
  const values = new Map<string, unknown>()
  return { get: (key: string) => values.get(key), set: (key: string, value: unknown) => { values.set(key, value) } }
}

describe('test concurrency policy', () => {
  it('defaults to 2 and clamps invalid values into 1..4', () => {
    expect(clampTestConcurrency(undefined)).toBe(2)
    expect(clampTestConcurrency('3')).toBe(2)
    expect(clampTestConcurrency(0)).toBe(1)
    expect(clampTestConcurrency(99)).toBe(4)
    expect(clampTestConcurrency(2.9)).toBe(2)
  })

  it('persists the preference', () => {
    const store = memory()
    const service = new TestConcurrencyService(store)
    expect(service.get()).toBe(2)
    expect(service.set(3)).toBe(3)
    expect(new TestConcurrencyService(store).get()).toBe(3)
    expect(service.set(100)).toBe(4)
  })
})
