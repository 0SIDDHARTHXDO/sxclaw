export const MEMORY_ERROR_CODES = [
  'NOT_FOUND',
  'NO_HISTORY',
  'TOO_LARGE',
  'IO_ERROR',
  'INVALID_INPUT'
] as const

export type MemoryErrorCode = (typeof MEMORY_ERROR_CODES)[number]

/**
 * Structured failure for every memory operation. The subsystem never returns a fake success
 * path: an unsupported or rejected operation always surfaces one of these codes.
 */
export class MemoryError extends Error {
  readonly code: MemoryErrorCode

  constructor(code: MemoryErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'MemoryError'
    this.code = code
  }
}

export const isMemoryError = (value: unknown): value is MemoryError => value instanceof MemoryError
