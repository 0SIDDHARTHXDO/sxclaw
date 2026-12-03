import { describe, expect, it } from 'vitest'
import { MEMORY_ERROR_CODES, MemoryError, isMemoryError } from './memory-error'

describe('MEMORY_ERROR_CODES', () => {
  it('lists exactly the five failure codes in a stable order', () => {
    expect(MEMORY_ERROR_CODES).toEqual([
      'NOT_FOUND',
      'NO_HISTORY',
      'TOO_LARGE',
      'IO_ERROR',
      'INVALID_INPUT'
    ])
    expect(MEMORY_ERROR_CODES).toHaveLength(5)
  })
})

describe('MemoryError', () => {
  it('stores the code and message and names itself MemoryError', () => {
    const error = new MemoryError('NOT_FOUND', 'no such entry')
    expect(error.code).toBe('NOT_FOUND')
    expect(error.message).toBe('no such entry')
    expect(error.name).toBe('MemoryError')
  })

  it('is an instance of both Error and MemoryError', () => {
    const error = new MemoryError('IO_ERROR', 'disk fell over')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(MemoryError)
  })

  it('round-trips every declared code through .code', () => {
    for (const code of MEMORY_ERROR_CODES) {
      expect(new MemoryError(code, code).code).toBe(code)
    }
  })

  it('forwards a cause of any kind when one is supplied', () => {
    const root = new Error('root failure')
    expect(new MemoryError('IO_ERROR', 'wrapped', root).cause).toBe(root)
    expect(new MemoryError('IO_ERROR', 'wrapped', 'a plain string cause').cause).toBe(
      'a plain string cause'
    )
  })

  it('defines no cause property when the cause is omitted or explicitly undefined', () => {
    const omitted = new MemoryError('NOT_FOUND', 'x')
    expect(omitted.cause).toBeUndefined()
    expect('cause' in omitted).toBe(false)

    const explicitUndefined = new MemoryError('NOT_FOUND', 'x', undefined)
    expect(explicitUndefined.cause).toBeUndefined()
    expect('cause' in explicitUndefined).toBe(false)
  })
})

describe('isMemoryError', () => {
  it('accepts a MemoryError and narrows it to its code', () => {
    const value: unknown = new MemoryError('TOO_LARGE', 'too big')
    expect(isMemoryError(value)).toBe(true)
    if (isMemoryError(value)) {
      expect(value.code).toBe('TOO_LARGE')
    }
  })

  it('rejects a plain Error', () => {
    expect(isMemoryError(new Error('nope'))).toBe(false)
  })

  it('rejects non-errors and structural look-alikes', () => {
    const lookAlike = { code: 'NOT_FOUND', name: 'MemoryError', message: 'faked' }
    expect(isMemoryError(lookAlike)).toBe(false)
    expect(isMemoryError(null)).toBe(false)
    expect(isMemoryError(undefined)).toBe(false)
    expect(isMemoryError(42)).toBe(false)
    expect(isMemoryError('MemoryError')).toBe(false)
    expect(isMemoryError({})).toBe(false)
  })
})
