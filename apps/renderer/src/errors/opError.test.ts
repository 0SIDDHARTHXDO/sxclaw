import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES, isSxError } from '@openassist/shared-contracts'
import { opError, presentOpError } from './opError'

describe('opError', () => {
  it('records the op id beside a normalized SxError (apiError keeps its code and message)', () => {
    const err = opError('apply', { code: 'E-PATCH-ALREADY-APPLIED', message: 'This patch was already applied.' })
    expect(err.op).toBe('apply')
    expect(isSxError(err.error)).toBe(true)
    expect(err.error).toMatchObject({ code: 'E-PATCH-ALREADY-APPLIED', why: 'This patch was already applied.', raw: 'This patch was already applied.' })
  })

  it('normalizes a bare string and a non-error value without a generic dead-end', () => {
    expect(opError('turn', 'Provider timed out after 30s').error.why).toBe('Provider timed out after 30s')
    const odd = opError('turn', undefined).error
    expect(odd.what.length).toBeGreaterThan(0)
    for (const phrase of BANNED_ERROR_PHRASES) expect(odd.what).not.toContain(phrase)
  })
})

describe('presentOpError', () => {
  const err = opError('reject', { code: 'E-X', message: 'Patch row is locked.' })

  it('uses the localized operation title as What and keeps the cause verbatim', () => {
    const sx = presentOpError(err, () => "  Couldn't reject the change ")
    expect(sx).toMatchObject({ code: 'E-X', what: "Couldn't reject the change", why: 'Patch row is locked.', raw: 'Patch row is locked.' })
  })

  it('falls back to the normalizer title for a blank or banned locale title', () => {
    expect(presentOpError(err, () => '   ').what).toBe(err.error.what)
    expect(presentOpError(err, () => 'Something went wrong').what).toBe(err.error.what)
  })

  it('does not mutate the stored record', () => {
    const before = err.error.what
    presentOpError(err, () => 'Other title')
    expect(err.error.what).toBe(before)
  })
})
