/**
 * Bounded IPC request admission (Session AA).
 *
 * Renderer input is untrusted even though preload validates channel schemas:
 * an attacker-controlled or buggy renderer can still send oversized structured
 * data before schema parsing allocates it. This estimator provides one cheap,
 * channel-independent backstop without serializing every request twice.
 */

export class IpcPayloadError extends Error {
  readonly code = 'E-IPC-PAYLOAD'

  constructor(maxBytes: number) {
    super(`The IPC request exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB payload limit.`)
    this.name = 'IpcPayloadError'
  }
}

const MAX_DEPTH = 24
const MAX_NODES = 100_000

/** UTF-8 byte count, including four-byte non-BMP code points. */
const stringBytes = (value: string): number => {
  let bytes = 0
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4
  }
  return bytes
}

export function estimateIpcPayloadBytes(value: unknown, maxNodes = MAX_NODES): number {
  let nodes = 0
  const visit = (input: unknown, depth: number): number => {
    if (++nodes > maxNodes) return Number.MAX_SAFE_INTEGER
    if (input === null || input === undefined) return 4
    switch (typeof input) {
      case 'string': return 8 + stringBytes(input)
      case 'number': return 8
      case 'boolean': return 4
      case 'bigint': return 16
      case 'object': {
        if (depth >= MAX_DEPTH) return Number.MAX_SAFE_INTEGER
        // Structured clone retains the backing buffer, not just a view's slice.
        if (ArrayBuffer.isView(input)) return 16 + input.buffer.byteLength
        if (input instanceof ArrayBuffer) return 16 + input.byteLength
        if (!Array.isArray(input) && Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) {
          return Number.MAX_SAFE_INTEGER
        }
        let bytes = 8
        if (Array.isArray(input)) {
          for (const entry of input) {
            bytes += 4 + visit(entry, depth + 1)
            if (bytes >= Number.MAX_SAFE_INTEGER) return bytes
          }
          return bytes
        }
        const record = input as Record<string, unknown>
        for (const [key, entry] of Object.entries(record)) {
          bytes += 8 + stringBytes(key) + visit(entry, depth + 1)
          if (bytes >= Number.MAX_SAFE_INTEGER) return bytes
        }
        return bytes
      }
      case 'function': return Number.MAX_SAFE_INTEGER
      default: return 8
    }
  }
  return visit(value, 0)
}

/** Throw before expensive schema parsing/allocation when a request is oversized. */
export function assertIpcPayload(value: unknown, maxBytes = 32 * 1024 * 1024): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new IpcPayloadError(maxBytes)
  if (estimateIpcPayloadBytes(value) > maxBytes) throw new IpcPayloadError(maxBytes)
}
