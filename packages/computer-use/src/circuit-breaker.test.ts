import { describe, expect, it } from 'vitest'
import { CircuitBreaker, ProviderCircuitMap } from './circuit-breaker'

describe('CircuitBreaker', () => {
  it('starts closed, allows requests and reports no failures', () => {
    const breaker = new CircuitBreaker()
    expect(breaker.state).toBe('closed')
    expect(breaker.allow()).toBe(true)
    expect(breaker.failures).toBe(0)
  })

  it('stays closed while failures remain below the threshold', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, openMs: 60_000 })
    breaker.failure()
    breaker.failure()
    expect(breaker.failures).toBe(2)
    expect(breaker.state).toBe('closed')
    expect(breaker.allow()).toBe(true)
  })

  it('opens once the failure threshold is reached and blocks requests', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3, openMs: 60_000 })
    breaker.failure()
    breaker.failure()
    breaker.failure()
    expect(breaker.state).toBe('open')
    expect(breaker.allow()).toBe(false)
  })

  it('resets to closed after a success', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 2, openMs: 60_000 })
    breaker.failure()
    breaker.failure()
    expect(breaker.state).toBe('open')
    breaker.success()
    expect(breaker.state).toBe('closed')
    expect(breaker.failures).toBe(0)
    expect(breaker.allow()).toBe(true)
  })

  it('transitions to half-open once the open window has elapsed', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 1, openMs: 15_000 })
    breaker.failure(0)
    expect(breaker.state).toBe('half_open')
  })

  it('allows only the configured number of half-open probes then blocks', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 1, openMs: 15_000, halfOpenMaxAttempts: 2 })
    breaker.failure(0)
    expect(breaker.allow()).toBe(true)
    expect(breaker.allow()).toBe(true)
    expect(breaker.allow()).toBe(false)
  })

  it('re-opens when a probe fails while half-open', () => {
    const breaker = new CircuitBreaker({ failureThreshold: 1, openMs: 60_000 })
    breaker.failure(0)
    expect(breaker.state).toBe('half_open')
    breaker.failure(Date.now())
    expect(breaker.state).toBe('open')
    expect(breaker.allow()).toBe(false)
  })
})

describe('ProviderCircuitMap', () => {
  it('memoizes one breaker per provider id and keeps distinct ids separate', () => {
    const map = new ProviderCircuitMap()
    const first = map.for('openai')
    const again = map.for('openai')
    const other = map.for('anthropic')
    expect(first).toBe(again)
    expect(first).not.toBe(other)
  })
})
