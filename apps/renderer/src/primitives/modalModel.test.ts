import { describe, expect, it } from 'vitest'
import { MODAL_WIDTH, initialFocusTarget, confirmWordMatches } from './modalModel'

describe('MODAL_WIDTH', () => {
  it('has the four specified widths', () => {
    expect(MODAL_WIDTH).toEqual({ s: 400, m: 520, l: 600, xl: 880 })
  })
})

describe('initialFocusTarget', () => {
  it('focuses the first input when there is one', () => {
    expect(initialFocusTarget({ hasInput: true, destructive: false })).toBe('input')
  })

  it('falls back to the primary button with no input', () => {
    expect(initialFocusTarget({ hasInput: false, destructive: false })).toBe('primary')
  })

  it('always focuses Cancel in a destructive dialog, even with an input', () => {
    expect(initialFocusTarget({ hasInput: true, destructive: true })).toBe('cancel')
    expect(initialFocusTarget({ hasInput: false, destructive: true })).toBe('cancel')
  })
})

describe('confirmWordMatches', () => {
  it('matches case-insensitively after trimming', () => {
    expect(confirmWordMatches('  DELETE ', 'delete')).toBe(true)
    expect(confirmWordMatches('reset', 'RESET')).toBe(true)
  })

  it('rejects a mismatch or an empty target word', () => {
    expect(confirmWordMatches('delet', 'delete')).toBe(false)
    expect(confirmWordMatches('', 'delete')).toBe(false)
    expect(confirmWordMatches('anything', '   ')).toBe(false)
  })
})
