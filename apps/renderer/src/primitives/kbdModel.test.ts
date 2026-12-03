import { describe, expect, it } from 'vitest'
import { formatKey, parseShortcut } from './kbdModel'

describe('formatKey', () => {
  it('spells modifiers as words on Windows/Linux', () => {
    expect(formatKey('Ctrl', 'other')).toBe('Ctrl')
    expect(formatKey('shift', 'other')).toBe('Shift')
    expect(formatKey('alt', 'other')).toBe('Alt')
    expect(formatKey('esc', 'other')).toBe('Esc')
    expect(formatKey('enter', 'other')).toBe('Enter')
  })
  it('uses keyboard symbols (not emoji) on macOS', () => {
    expect(formatKey('mod', 'mac')).toBe('⌘')
    expect(formatKey('shift', 'mac')).toBe('⇧')
    expect(formatKey('alt', 'mac')).toBe('⌥')
    expect(formatKey('ctrl', 'mac')).toBe('⌃')
  })
  it('maps "mod" to Ctrl on other platforms and ⌘ on mac', () => {
    expect(formatKey('mod', 'other')).toBe('Ctrl')
    expect(formatKey('mod', 'mac')).toBe('⌘')
  })
  it('upper-cases single letters and passes named keys through', () => {
    expect(formatKey('n', 'other')).toBe('N')
    expect(formatKey('F6', 'other')).toBe('F6')
    expect(formatKey('/', 'other')).toBe('/')
  })
})

describe('parseShortcut', () => {
  it('splits a combo into adjacent caps within one chord', () => {
    expect(parseShortcut('Ctrl+Shift+N', 'other')).toEqual([['Ctrl', 'Shift', 'N']])
  })
  it('splits a sequence into separate chords', () => {
    expect(parseShortcut('Esc Esc', 'other')).toEqual([['Esc'], ['Esc']])
  })
  it('drops empty fragments from stray separators', () => {
    expect(parseShortcut('Ctrl +  N', 'other')).toEqual([['Ctrl'], ['N']])
    expect(parseShortcut('  ', 'other')).toEqual([])
  })
})
