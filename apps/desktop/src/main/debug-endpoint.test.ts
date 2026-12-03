/**
 * Attach-endpoint validation (pure). Only a local, port-bearing inspector may be
 * attached; everything else is refused with a code before any network touch.
 */

import { describe, expect, it } from 'vitest'
import { IdeServiceError, sessionEndpointLabel, validateInspectorEndpoint } from './ide-service'

const codeOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    if (error instanceof IdeServiceError) return error.code
    throw error
  }
  throw new Error('expected a refusal')
}

describe('validateInspectorEndpoint', () => {
  it('accepts a loopback port and labels it host:port', () => {
    expect(validateInspectorEndpoint({ port: 9229, url: null })).toEqual({ port: 9229, url: null, label: '127.0.0.1:9229' })
    expect(validateInspectorEndpoint({ port: 1, url: null }).label).toBe('127.0.0.1:1')
    expect(validateInspectorEndpoint({ port: 65_535, url: null }).label).toBe('127.0.0.1:65535')
  })

  it('refuses an out-of-range or non-integer port', () => {
    expect(codeOf(() => validateInspectorEndpoint({ port: 0, url: null }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: 70_000, url: null }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: 9229.5, url: null }))).toBe('DAP_ATTACH_INVALID')
  })

  it('accepts a ws:// loopback URL and keeps it for the adapter', () => {
    const value = validateInspectorEndpoint({ port: null, url: 'ws://127.0.0.1:9229/abc-123' })
    expect(value.url).toBe('ws://127.0.0.1:9229/abc-123')
    expect(value.label).toBe('127.0.0.1:9229')
    expect(validateInspectorEndpoint({ port: null, url: 'ws://[::1]:9229/abc' }).label).toBe('::1:9229')
    expect(validateInspectorEndpoint({ port: null, url: 'ws://localhost:9229/abc' }).label).toBe('localhost:9229')
  })

  it('refuses remote hosts, non-ws schemes, credentials, a missing port or target id', () => {
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'ws://10.0.0.5:9229/abc' }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'wss://127.0.0.1:9229/abc' }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'http://127.0.0.1:9229/abc' }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'ws://user:pass@127.0.0.1:9229/abc' }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'ws://127.0.0.1/abc' }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: 'ws://127.0.0.1:9229' }))).toBe('DAP_ATTACH_INVALID')
  })

  it('requires exactly one of port and url', () => {
    expect(codeOf(() => validateInspectorEndpoint({ port: null, url: null }))).toBe('DAP_ATTACH_INVALID')
    expect(codeOf(() => validateInspectorEndpoint({ port: 9229, url: 'ws://127.0.0.1:9229/a' }))).toBe('DAP_ATTACH_INVALID')
  })
})

describe('sessionEndpointLabel', () => {
  it('reduces a stored endpoint to host:port for duplicate detection', () => {
    expect(sessionEndpointLabel('ws://127.0.0.1:9229/uuid')).toBe('127.0.0.1:9229')
    expect(sessionEndpointLabel('ws://[::1]:9229/uuid')).toBe('::1:9229')
    expect(sessionEndpointLabel('not-a-url')).toBe('not-a-url')
  })
})
