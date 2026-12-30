import { describe, expect, it } from 'vitest'
import { AdapterError, httpError } from '@openassist/providers'
import { operatorRetryDelay } from './operator-retry'

describe('operator planning retries', () => {
  it('uses typed status codes and ignores untrusted error text', () => {
    expect(operatorRetryDelay(new AdapterError('NETWORK_ERROR', 'fixture'), 0)).toBe(500)
    expect(operatorRetryDelay(httpError(503), 1)).toBe(1500)
    expect(operatorRetryDelay(httpError(408), 0)).toBe(500)
    for (const status of [400, 401, 402, 403, 404, 422, 501])
      expect(operatorRetryDelay(httpError(status), 0)).toBeNull()
    expect(operatorRetryDelay(new Error('503 timeout'), 0)).toBeNull()
  })
  it('respects Retry-After and the two-retry cap', () => {
    expect(operatorRetryDelay(httpError(429, 7000), 0)).toBe(7000)
    expect(operatorRetryDelay(httpError(429, 60000), 0)).toBeNull()
    expect(operatorRetryDelay(httpError(503), 2)).toBeNull()
  })
})
