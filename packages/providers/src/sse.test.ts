import { describe, expect, it } from 'vitest'
import { AdapterError } from './errors'
import { isRecord, optionalNumber, parseEventJson, parseSse, type ServerSentEvent } from './sse'
import { sseResponse } from './test-helpers'

async function drain(iterable: AsyncIterable<ServerSentEvent>): Promise<ServerSentEvent[]> {
  const events: ServerSentEvent[] = []
  for await (const event of iterable) events.push(event)
  return events
}

async function capture(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return undefined
  } catch (error) {
    return error
  }
}

// A Response whose stream reader is scripted, for the failure paths sseResponse cannot produce.
function readerResponse(read: () => Promise<{ done: boolean; value?: Uint8Array }>): Response {
  return {
    body: {
      getReader: () => ({ read, releaseLock: () => {}, cancel: async () => {} })
    }
  } as unknown as Response
}

describe('parseSse', () => {
  it('throws INVALID_RESPONSE when the response has no stream body', async () => {
    const response = { body: null } as unknown as Response
    const error = await capture(drain(parseSse(response)))
    expect(error).toBeInstanceOf(AdapterError)
    expect((error as AdapterError).code).toBe('INVALID_RESPONSE')
  })

  it('parses a lone data field and strips one leading space', async () => {
    const events = await drain(parseSse(sseResponse(['data: hello\n\n'])))
    expect(events).toEqual([{ data: 'hello' }])
  })

  it('parses an event name together with its data', async () => {
    const events = await drain(parseSse(sseResponse(['event: message\ndata: hi\n\n'])))
    expect(events).toEqual([{ event: 'message', data: 'hi' }])
  })
  it('joins multiple data lines with newlines', async () => {
    const events = await drain(parseSse(sseResponse(['data: line1\ndata: line2\n\n'])))
    expect(events).toEqual([{ data: 'line1\nline2' }])
  })

  it('skips comment lines and drops empty keep-alive blocks', async () => {
    const events = await drain(parseSse(sseResponse([': keep-alive\n\n', 'data: x\n\n'])))
    expect(events).toEqual([{ data: 'x' }])
  })

  it('normalizes CRLF line endings to LF', async () => {
    const events = await drain(parseSse(sseResponse(['data: a\r\n\r\n'])))
    expect(events).toEqual([{ data: 'a' }])
  })

  it('reassembles an event whose text is split across chunks', async () => {
    const events = await drain(parseSse(sseResponse(['data: par', 'tial\n\n'])))
    expect(events).toEqual([{ data: 'partial' }])
  })

  it('handles an event boundary that spans two chunks', async () => {
    const events = await drain(parseSse(sseResponse(['data: a\n', '\ndata: b\n\n'])))
    expect(events).toEqual([{ data: 'a' }, { data: 'b' }])
  })

  it('flushes a trailing block that has no terminating blank line', async () => {
    const events = await drain(parseSse(sseResponse(['data: last'])))
    expect(events).toEqual([{ data: 'last' }])
  })

  it('does not emit a phantom event for trailing whitespace', async () => {
    const events = await drain(parseSse(sseResponse(['data: a\n\n   '])))
    expect(events).toEqual([{ data: 'a' }])
  })

  it('drains multiple events packed into a single chunk', async () => {
    const events = await drain(parseSse(sseResponse(['data: a\n\ndata: b\n\ndata: c\n\n'])))
    expect(events).toEqual([{ data: 'a' }, { data: 'b' }, { data: 'c' }])
  })

  it('ignores unknown fields and yields nothing for a block without data', async () => {
    const events = await drain(parseSse(sseResponse(['id: 123\nretry: 5000\n\n'])))
    expect(events).toEqual([])
  })

  it('preserves colons that appear inside the data value', async () => {
    const events = await drain(parseSse(sseResponse(['data: {"url":"http://x"}\n\n'])))
    expect(events).toEqual([{ data: '{"url":"http://x"}' }])
  })
  it('throws ABORTED when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const error = await capture(drain(parseSse(sseResponse(['data: a\n\n']), controller.signal)))
    expect((error as AdapterError).code).toBe('ABORTED')
  })

  it('maps a generic reader failure to NETWORK_ERROR', async () => {
    const response = readerResponse(async () => {
      throw new Error('socket reset')
    })
    const error = await capture(drain(parseSse(response)))
    expect((error as AdapterError).code).toBe('NETWORK_ERROR')
  })

  it('re-throws an AdapterError from the reader unchanged', async () => {
    const response = readerResponse(async () => {
      throw new AdapterError('RATE_LIMITED', 'upstream throttled')
    })
    const error = await capture(drain(parseSse(response)))
    expect((error as AdapterError).code).toBe('RATE_LIMITED')
  })

  it('maps an AbortError DOMException from the reader to ABORTED', async () => {
    const response = readerResponse(async () => {
      throw new DOMException('Aborted', 'AbortError')
    })
    const error = await capture(drain(parseSse(response)))
    expect((error as AdapterError).code).toBe('ABORTED')
  })
})

describe('parseEventJson', () => {
  it('parses a valid JSON object', () => {
    expect(parseEventJson('{"a":1,"b":"two"}')).toEqual({ a: 1, b: 'two' })
  })

  it('parses JSON primitives', () => {
    expect(parseEventJson('42')).toBe(42)
    expect(parseEventJson('null')).toBeNull()
  })

  it('throws MALFORMED_STREAM on invalid JSON', () => {
    let thrown: unknown
    try {
      parseEventJson('not json')
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(AdapterError)
    expect((thrown as AdapterError).code).toBe('MALFORMED_STREAM')
  })
})
describe('isRecord', () => {
  it('is true only for plain objects', () => {
    expect(isRecord({})).toBe(true)
    expect(isRecord({ a: 1 })).toBe(true)
    expect(isRecord([])).toBe(false)
    expect(isRecord(null)).toBe(false)
    expect(isRecord(42)).toBe(false)
    expect(isRecord('x')).toBe(false)
  })
})

describe('optionalNumber', () => {
  it('returns finite non-negative numbers unchanged', () => {
    expect(optionalNumber(5)).toBe(5)
    expect(optionalNumber(0)).toBe(0)
  })

  it('rejects invalid token counts instead of dropping corrupt usage', () => {
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, '5', 0.5]) {
      expect(() => optionalNumber(value)).toThrowError(expect.objectContaining({ code: 'MALFORMED_STREAM' }))
    }
    expect(optionalNumber(undefined)).toBeUndefined()
    expect(optionalNumber(null)).toBeUndefined()
  })
})
