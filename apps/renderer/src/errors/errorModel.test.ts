import { describe, expect, it } from 'vitest'
import { toSxError, type SxError } from '@openassist/shared-contracts'
import { errorActions, errorTone, errorView } from './errorModel'

const err = (over: Partial<SxError> = {}): SxError => ({
  code: 'COMMAND_FAILED',
  what: 'Command failed',
  why: 'npm test exited 1',
  ...over
})

describe('error presentation model (31)', () => {
  it('projects every anatomy field for the shared error views', () => {
    const v = errorView(err({ tried: ['re-ran once'], raw: 'exit 1', next: [{ id: 'view-output' }] }))
    expect(v.title).toBe('Command failed')
    expect(v.why).toBe('npm test exited 1')
    expect(v.tried).toEqual(['re-ran once'])
    expect(v.actions).toEqual([{ id: 'view-output' }])
    expect(v.raw).toBe('exit 1')
    expect(v.hasDetails).toBe(true)
  })

  it('offers a copyable Details block only when a raw cause exists', () => {
    expect(errorView(err({ raw: 'boom' })).hasDetails).toBe(true)
    expect(errorView(err()).hasDetails).toBe(false)
    expect(errorView(err({ raw: '' })).raw).toBeNull()
    expect(errorView(err({ raw: '' })).hasDetails).toBe(false)
  })

  it('uses a shape-independent tone: warning for transient, danger otherwise', () => {
    expect(errorTone(err({ code: 'NETWORK_UNAVAILABLE' }))).toBe('warning')
    expect(errorTone(err({ code: 'AI_PROVIDER_ERROR' }))).toBe('warning')
    expect(errorTone(err({ code: 'FILE_LOCKED' }))).toBe('warning')
    expect(errorTone(err({ code: 'GIT_UNAVAILABLE' }))).toBe('danger')
    expect(errorTone(err({ code: 'UNKNOWN' }))).toBe('danger')
  })

  it('falls back to catalog actions and never fabricates one for an unknown code', () => {
    expect(errorActions(err({ next: undefined })).map((a) => a.id)).toEqual([
      'view-output',
      'ask-agent-fix',
      'rerun'
    ])
    expect(errorActions(err({ code: 'UNKNOWN', next: undefined }))).toEqual([])
    expect(errorActions(err({ next: [{ id: 'custom', commandId: 'cmd.x' }] }))).toEqual([
      { id: 'custom', commandId: 'cmd.x' }
    ])
  })

  it('renders a real thrown value without a generic dead-end', () => {
    const v = errorView(toSxError(Object.assign(new Error('EACCES: permission denied, open'), { code: 'EACCES' })))
    expect(v.tone).toBe('danger')
    expect(v.title).toBe('Access denied by the system')
    expect(v.hasDetails).toBe(true)
    expect(v.title).not.toContain('Something went wrong')
  })
})
