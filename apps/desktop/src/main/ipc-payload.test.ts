import { describe, expect, it } from 'vitest'
import { assertIpcPayload, estimateIpcPayloadBytes, IpcPayloadError } from './ipc-payload'

describe('bounded IPC payload admission', () => {
  it('admits realistic bounded AI/patch payloads and estimates strings conservatively', () => {
    const context = Array.from({ length: 12 }, (_, index) => ({
      type: 'file',
      label: `file src/${index}.ts`,
      path: `src/${index}.ts`,
      range: '1-100',
      content: 'x'.repeat(400_000)
    }))
    expect(estimateIpcPayloadBytes(context)).toBeGreaterThan(4_000_000)
    expect(() => assertIpcPayload(context, 32 * 1024 * 1024)).not.toThrow()
    expect(() => assertIpcPayload({ message: 'x'.repeat(40_000), context }, 32 * 1024 * 1024)).not.toThrow()
  })

  it('rejects oversized/deep/function payloads before schema parsing', () => {
    const oversized = { content: 'x'.repeat(33 * 1024 * 1024) }
    expect(() => assertIpcPayload(oversized, 32 * 1024 * 1024)).toThrowError(IpcPayloadError)
    expect(() => assertIpcPayload({ content: 'ok' }, 32 * 1024 * 1024)).not.toThrow()
    expect(() => assertIpcPayload({ callback: () => undefined }, 32 * 1024 * 1024)).toThrowError(IpcPayloadError)
    let depth: Record<string, unknown> = { leaf: true }
    for (let index = 0; index < 30; index += 1) depth = { depth }
    expect(() => assertIpcPayload(depth, 32 * 1024 * 1024)).toThrowError(IpcPayloadError)
  })

  it('admits bounded recording bytes and rejects oversized backing buffers', () => {
    const recording = { bytes: new Uint8Array(4096), mimeType: 'audio/webm', durationSec: 1 }
    expect(() => assertIpcPayload(recording)).not.toThrow()
    expect(estimateIpcPayloadBytes(recording)).toBeGreaterThan(4096)
    const oversized = new ArrayBuffer(33 * 1024 * 1024)
    expect(() => assertIpcPayload(new Uint8Array(oversized, 0, 1))).toThrow(IpcPayloadError)
    expect(() => assertIpcPayload(oversized)).toThrow(IpcPayloadError)
  })

  it('fails closed for unsupported structured-clone containers', () => {
    for (const value of [new Map([['large', 'x'.repeat(1024)]]), new Set(['x']), new Date(), /test/]) {
      expect(() => assertIpcPayload(value)).toThrow(IpcPayloadError)
    }
  })

  it('rejects invalid limits instead of silently admitting everything', () => {
    expect(() => assertIpcPayload('ok', 0)).toThrowError(IpcPayloadError)
    expect(() => assertIpcPayload('ok', Number.NaN)).toThrowError(IpcPayloadError)
  })
})
