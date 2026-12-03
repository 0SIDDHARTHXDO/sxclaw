import { describe, expect, it } from 'vitest'
import { fieldAria } from './fieldModel'

describe('fieldAria (13.4)', () => {
  it('wires label and helper ids and describes the input by the helper', () => {
    const a = fieldAria({ base: 'f1', hasLabel: true, helper: 'Use your work email' })
    expect(a.inputId).toBe('f1-input')
    expect(a.labelId).toBe('f1-label')
    expect(a.helperId).toBe('f1-helper')
    expect(a.describedBy).toBe('f1-helper')
    expect(a.invalid).toBe(false)
    expect(a).toMatchObject({ messageKind: 'helper', message: 'Use your work email' })
  })

  it('lets an error replace the helper and marks the input invalid', () => {
    const a = fieldAria({ base: 'f2', hasLabel: true, helper: 'Use your work email', error: 'Required' })
    expect(a.invalid).toBe(true)
    expect(a.errorId).toBe('f2-error')
    expect(a.helperId).toBeUndefined()
    expect(a.describedBy).toBe('f2-error')
    expect(a).toMatchObject({ messageKind: 'error', message: 'Required' })
  })

  it('describes nothing when there is neither helper nor error', () => {
    const a = fieldAria({ base: 'f3', hasLabel: false })
    expect(a.labelId).toBeUndefined()
    expect(a.describedBy).toBeUndefined()
    expect(a.messageKind).toBe('none')
    expect(a.message).toBeUndefined()
  })

  it('treats empty strings as absent', () => {
    const a = fieldAria({ base: 'f4', hasLabel: true, helper: '', error: '' })
    expect(a.invalid).toBe(false)
    expect(a.messageKind).toBe('none')
  })
})
