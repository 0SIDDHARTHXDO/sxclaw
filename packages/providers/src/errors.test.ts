import { describe, expect, it } from 'vitest'
import { AdapterError, describeAdapterError, isAbort, type AdapterErrorCode } from './errors'

function abortedSignal(): AbortSignal {
  const controller = new AbortController()
  controller.abort()
  return controller.signal
}

const ADAPTER_ERROR_CODES: readonly AdapterErrorCode[] = [
  'ABORTED',
  'AUTHENTICATION_ERROR',
  'CONFIGURATION_ERROR',
  'HTTP_ERROR',
  'INVALID_RESPONSE',
  'MALFORMED_STREAM',
  'NETWORK_ERROR',
  'RATE_LIMITED',
]

describe('isAbort', () => {
  it('is true when the signal is already aborted, regardless of the error', () => {
    const signal = abortedSignal()
    expect(isAbort(new Error('unrelated'), signal)).toBe(true)
    expect(isAbort('not even an error', signal)).toBe(true)
    expect(isAbort(null, signal)).toBe(true)
  })

  it('is true for a DOMException named AbortError even without a signal', () => {
    expect(isAbort(new DOMException('The operation was aborted.', 'AbortError'))).toBe(true)
  })

  it('honours the error branch when a signal is present but not aborted', () => {
    const signal = new AbortController().signal
    expect(signal.aborted).toBe(false)
    expect(isAbort(new DOMException('aborted', 'AbortError'), signal)).toBe(true)
  })

  it('is false for a DOMException with a different name', () => {
    expect(isAbort(new DOMException('bad data', 'DataError'))).toBe(false)
    expect(isAbort(new DOMException('quota', 'QuotaExceededError'))).toBe(false)
  })

  it('is false for a plain Error even when its name is set to AbortError', () => {
    expect(isAbort(new Error('AbortError'))).toBe(false)
    const named = new Error('boom')
    named.name = 'AbortError'
    expect(isAbort(named)).toBe(false)
  })

  it('is false for a look-alike object that is not a DOMException', () => {
    expect(isAbort({ name: 'AbortError' })).toBe(false)
  })

  it('is false for non-error values with no aborted signal', () => {
    expect(isAbort(null)).toBe(false)
    expect(isAbort(undefined)).toBe(false)
    expect(isAbort('AbortError')).toBe(false)
    expect(isAbort(42)).toBe(false)
    expect(isAbort({})).toBe(false)
  })

  it('is false when neither the signal nor the error indicates an abort', () => {
    const signal = new AbortController().signal
    expect(isAbort(new Error('network hiccup'), signal)).toBe(false)
    expect(isAbort(new Error('network hiccup'))).toBe(false)
    expect(isAbort(undefined, undefined)).toBe(false)
  })

  it('requires the aborted flag to be strictly true', () => {
    const truthySignal = { aborted: 'yes' } as unknown as AbortSignal
    expect(isAbort(new Error('x'), truthySignal)).toBe(false)
    expect(isAbort(new DOMException('aborted', 'AbortError'), truthySignal)).toBe(true)
  })

})

describe('AdapterError', () => {
  it('is an Error subclass carrying code, message, and name', () => {
    const error = new AdapterError('NETWORK_ERROR', 'connection reset')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(AdapterError)
    expect(error.name).toBe('AdapterError')
    expect(error.code).toBe('NETWORK_ERROR')
    expect(error.message).toBe('connection reset')
  })

  it('leaves status undefined when it is omitted', () => {
    const error = new AdapterError('CONFIGURATION_ERROR', 'missing key')
    expect(error.status).toBeUndefined()
  })

  it('stores status when a numeric status is provided', () => {
    const error = new AdapterError('HTTP_ERROR', 'server exploded', 503)
    expect(error.status).toBe(503)
  })

  it('treats an explicit undefined status like an omitted one', () => {
    const error = new AdapterError('INVALID_RESPONSE', 'garbled', undefined)
    expect(error.status).toBeUndefined()
  })

  it('round-trips every adapter error code', () => {
    for (const code of ADAPTER_ERROR_CODES) {
      const error = new AdapterError(code, `message for ${code}`)
      expect(error.code).toBe(code)
      expect(error.name).toBe('AdapterError')
    }
  })

  it('can be thrown and caught as an AdapterError', () => {
    expect(() => {
      throw new AdapterError('ABORTED', 'user cancelled')
    }).toThrow(AdapterError)
    expect(() => {
      throw new AdapterError('ABORTED', 'user cancelled')
    }).toThrow('user cancelled')
  })
})

describe('describeAdapterError', () => {
  it('never displays arbitrary detail strings even if an upstream error is wrapped incorrectly', () => {
    const error = new AdapterError('INVALID_RESPONSE', 'raw sk-secret', 200, 'response with sk-secret')
    expect(describeAdapterError(error)).toBe('The provider sent a response SXCLAW could not read.')
  })
  it('names the failure kind without echoing provider bytes', () => {
    const cases: Array<[AdapterError, RegExp]> = [
      [new AdapterError('AUTHENTICATION_ERROR', 'body with sk-live', 401), /rejected the API key/u],
      [new AdapterError('RATE_LIMITED', 'slow down', 429), /rate-limiting/u],
      [new AdapterError('NETWORK_ERROR', 'ECONNREFUSED'), /could not be reached/u],
      [new AdapterError('MALFORMED_STREAM', 'weird', 200), /malformed|interrupted/u],
      [new AdapterError('INVALID_RESPONSE', 'x'), /could not read/u],
      [new AdapterError('INVALID_RESPONSE', 'x', undefined, 'The endpoint returned an HTML page — the base URL looks like a website, not an API root'), /HTML page/u],
      [new AdapterError('CONFIGURATION_ERROR', 'x'), /incomplete/u],
      [new AdapterError('ABORTED', 'x'), /cancelled/u],
      [new AdapterError('HTTP_ERROR', 'x', 400), /HTTP 400/u],
      [new AdapterError('HTTP_ERROR', 'x', 402), /quota/u],
      [new AdapterError('HTTP_ERROR', 'x', 404), /no such endpoint or model/u],
      [new AdapterError('HTTP_ERROR', 'x', 500), /HTTP 500/u],
      [new AdapterError('HTTP_ERROR', 'x'), /failed/u]
    ]
    for (const [error, pattern] of cases) {
      const message = describeAdapterError(error)
      expect(message).toMatch(pattern)
      expect(message).not.toContain('sk-live')
      expect(message).not.toContain(error.message)
    }
    expect(describeAdapterError(new Error('plain'))).toContain('could not be reached')
  })
})
