import { describe, expect, it } from 'vitest'
import type { ProfileAccent } from '@openassist/shared-contracts'
import { ACCENT_OPTIONS, accentByKey } from './accent'

describe('accentByKey (Appearance swatch radiogroup keyboard)', () => {
  it('lists the accents volt-first (the shipped default leads)', () => {
    expect(ACCENT_OPTIONS.map((o) => o.id)).toEqual(['volt', 'iris', 'aurora', 'cyan', 'ember', 'rose', 'slate'])
  })

  it('ArrowRight/Down advance and ArrowLeft/Up retreat', () => {
    expect(accentByKey('ArrowRight', 'volt')).toBe('iris')
    expect(accentByKey('ArrowDown', 'volt')).toBe('iris')
    expect(accentByKey('ArrowLeft', 'iris')).toBe('volt')
    expect(accentByKey('ArrowUp', 'iris')).toBe('volt')
  })

  it('wraps at both ends', () => {
    expect(accentByKey('ArrowRight', 'slate')).toBe('volt')
    expect(accentByKey('ArrowLeft', 'volt')).toBe('slate')
  })

  it('Home/End jump to the first/last swatch', () => {
    expect(accentByKey('Home', 'cyan')).toBe('volt')
    expect(accentByKey('End', 'cyan')).toBe('slate')
  })

  it('an unknown current starts from the first swatch', () => {
    expect(accentByKey('ArrowRight', 'nope' as ProfileAccent)).toBe('iris')
    expect(accentByKey('ArrowLeft', 'nope' as ProfileAccent)).toBe('slate')
  })

  it('returns null for any other key so the browser keeps it', () => {
    expect(accentByKey('Enter', 'volt')).toBeNull()
    expect(accentByKey(' ', 'volt')).toBeNull()
    expect(accentByKey('Tab', 'volt')).toBeNull()
    expect(accentByKey('a', 'volt')).toBeNull()
  })
})
