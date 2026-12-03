import { describe, expect, it } from 'vitest'
import {
  BANNED_ERROR_PHRASES,
  SX_ERROR_CATALOG,
  SX_ERROR_CODES,
  isKnownSxErrorCode,
  isSxError,
  sxErrorSchema,
  titleForCode,
  toSxError
} from './errors'

const bannedIn = (s: string): boolean => BANNED_ERROR_PHRASES.some((p) => s.includes(p))
const nodeErr = (code: string, message = 'boom'): Error => Object.assign(new Error(message), { code })

describe('SxError contract (31 / E24)', () => {
  it('validates a complete anatomy and round-trips', () => {
    const e = sxErrorSchema.parse({
      code: 'COMMAND_FAILED',
      what: 'Command failed',
      why: 'npm test exited 1',
      tried: ['re-ran once'],
      next: [{ id: 'view-output' }],
      raw: 'exit 1'
    })
    expect(isSxError(e)).toBe(true)
    expect(e.next?.[0]?.id).toBe('view-output')
  })

  it('rejects a blank what/why (no empty dead-ends)', () => {
    expect(sxErrorSchema.safeParse({ code: 'X', what: '', why: 'y' }).success).toBe(false)
    expect(sxErrorSchema.safeParse({ code: 'X', what: 'w', why: '' }).success).toBe(false)
    expect(sxErrorSchema.safeParse({ code: '', what: 'w', why: 'y' }).success).toBe(false)
  })

  it('is idempotent on an existing SxError', () => {
    const e = toSxError({ code: 'NOT_FOUND', what: 'Not found', why: 'missing' })
    expect(toSxError(e)).toEqual(e)
  })

  it('maps the apiError {code,message} IPC shape to the anatomy', () => {
    const e = toSxError({ code: 'NETWORK_UNAVAILABLE', message: 'No route to host' })
    expect(e.code).toBe('NETWORK_UNAVAILABLE')
    expect(e.why).toBe('No route to host')
    expect(e.raw).toBe('No route to host')
    expect(e.next?.map((a) => a.id)).toEqual(['retry', 'switch-local-model'])
  })

  it('classifies unambiguous Node codes and leaves the rest UNKNOWN', () => {
    expect(toSxError(nodeErr('EACCES')).code).toBe('PERMISSION_DENIED_OS')
    expect(toSxError(nodeErr('EPERM')).code).toBe('PERMISSION_DENIED_OS')
    expect(toSxError(nodeErr('EBUSY')).code).toBe('FILE_LOCKED')
    expect(toSxError(nodeErr('ECONNREFUSED')).code).toBe('NETWORK_UNAVAILABLE')
    expect(toSxError(nodeErr('ENOENT')).code).toBe('NOT_FOUND')
    expect(toSxError(new Error('plain')).code).toBe('UNKNOWN')
  })

  it('keeps the full raw stack but a one-line why', () => {
    const e = toSxError(new Error('line one\nline two'))
    expect(e.why).toBe('line one')
    expect(e.raw).toContain('line one')
  })

  it('honours a producer context override', () => {
    const e = toSxError('timed out', {
      code: 'AI_PROVIDER_ERROR',
      what: 'Provider timed out',
      tried: ['auto-retried twice']
    })
    expect(e.code).toBe('AI_PROVIDER_ERROR')
    expect(e.what).toBe('Provider timed out')
    expect(e.tried).toEqual(['auto-retried twice'])
  })

  it('NEVER produces the lint-banned phrase as a title, for any input', () => {
    const inputs: unknown[] = [
      null,
      undefined,
      42,
      {},
      { code: 1 },
      '',
      '   ',
      new Error(''),
      'Something went wrong',
      { code: 'X', message: 'Something went wrong' }
    ]
    for (const input of inputs) {
      const e = toSxError(input)
      expect(bannedIn(e.what)).toBe(false)
      expect(e.what.length).toBeGreaterThan(0)
      expect(e.why.length).toBeGreaterThan(0)
      expect(e.code.length).toBeGreaterThan(0)
    }
  })

  it('derives a specific record from an unclassifiable value', () => {
    expect(toSxError(null).why).toContain('null')
    expect(toSxError(123).why).toContain('number')
    expect(toSxError(undefined).why).toContain('undefined')
    expect(toSxError({}).why.length).toBeGreaterThan(0)
  })

  it('exposes a stable, self-consistent catalog', () => {
    expect(isKnownSxErrorCode('COMMAND_FAILED')).toBe(true)
    expect(isKnownSxErrorCode('NOPE')).toBe(false)
    expect(SX_ERROR_CODES).toContain('UNKNOWN')
    for (const code of SX_ERROR_CODES) expect(Array.isArray(SX_ERROR_CATALOG[code].actions)).toBe(true)
    expect(SX_ERROR_CATALOG.UNKNOWN.actions).toEqual([])
  })

  it('titles known codes specifically and falls back to the cause clause', () => {
    expect(titleForCode('GIT_UNAVAILABLE', 'x')).toBe("Git isn't available")
    expect(titleForCode('UNKNOWN', 'Disk is full: no space left')).toBe('Disk is full')
    expect(titleForCode('UNKNOWN', 'Something went wrong')).toBe('Unexpected error')
    expect(bannedIn(titleForCode('UNKNOWN', 'Something went wrong'))).toBe(false)
  })
})

describe('E24 environment codes (Part E producers)', () => {
  it('catalogues every environment error code a shipped producer emits', () => {
    // The list is the union of the exposure, pin, repair, verify and provisioning
    // services' codes. A code appearing here but missing from the catalog would make
    // the anatomy fall back to NO actions for a real failure.
    const producerCodes = [
      'E-INSTALL-INTEGRITY', 'E-INSTALL-NO-CATALOG', 'E-INSTALL-UNKNOWN-TOOLCHAIN',
      'E-INSTALL-VERIFY-UNSUPPORTED', 'E-INSTALL-NO-CHECKSUM', 'E-INSTALL-EXTRACT',
      'E-INSTALL-FAILED', 'E-INSTALL-PROBE', 'E-INSTALL-RUN-FAILED', 'E-INSTALL-INTERRUPTED',
      'E-INSTALL-BUSY', 'E-INSTALL-JOB-UNKNOWN',
      'E-EXPOSURE-INPUT', 'E-EXPOSURE-STALE', 'E-EXPOSURE-NO-TOOLS', 'E-EXPOSURE-UNSUPPORTED', 'E-EXPOSURE-FAILED',
      'E-REPAIR-STALE', 'E-REPAIR-DOWNLOAD-UNAVAILABLE', 'E-REPAIR-FAILED', 'E-REPAIR-INPUT',
      'E-VERIFY-FAILED', 'E-VERIFY-NO-WORKSPACE',
      'E-PIN-STALE', 'E-PIN-FAILED', 'E-PIN-READ', 'E-PIN-WRITE', 'E-PIN-SYMLINK', 'E-PIN-INVALID',
      'E-PIN-NOT-VERIFIED', 'E-PIN-NO-WORKSPACE', 'E-PIN-UNTRUSTED', 'E-PIN-UNSUPPORTED',
      'E-DEFAULT-NOT-FOUND', 'E-DEFAULT-WRONG-TOOL', 'E-DEFAULT-UNVERIFIED', 'E-DEFAULT-UNHEALTHY',
      'E-DEFAULT-NO-STORE', 'E-DEFAULT-WRITE', 'E-DEFAULT-INVALID'
    ]
    for (const code of producerCodes) {
      expect(isKnownSxErrorCode(code)).toBe(true)
    }
    // The integrity failure's one action is the output view; the catalog never offers
    // an install/mirror action this build cannot perform (no mirrors exist).
    expect(SX_ERROR_CATALOG['E-INSTALL-INTEGRITY']).toEqual({ actions: ['view-output'], retryable: true })
    expect(SX_ERROR_CATALOG['E-INSTALL-NO-CATALOG']).toEqual({ actions: [], retryable: false })
  })
})
