import { describe, expect, it } from 'vitest'
import {
  evaluateWhenClause,
  formatKeybinding,
  isValidWhenClause,
  matchesKeybindingChord,
  parseKeybindingChord,
  platformKeybinding
} from './extension-when'

describe('evaluateWhenClause — restricted grammar', () => {
  const context = { view: 'fixture.tree', viewItem: 'sample-item', workspaceFolderCount: 1 }

  it('handles quoted and bare right-hand values', () => {
    expect(evaluateWhenClause("view == 'fixture.tree'", context)).toBe(true)
    expect(evaluateWhenClause('view == fixture.tree', context)).toBe(true)
    expect(evaluateWhenClause('viewItem == sample-item', context)).toBe(true)
    expect(evaluateWhenClause('viewItem == other', context)).toBe(false)
  })

  it('supports booleans, parentheses and comparisons', () => {
    expect(evaluateWhenClause("view == 'fixture.tree' && viewItem == 'sample-item'", context)).toBe(true)
    expect(evaluateWhenClause("view == 'nope' || viewItem == 'sample-item'", context)).toBe(true)
    expect(evaluateWhenClause("!(view == 'nope')", context)).toBe(true)
    expect(evaluateWhenClause('(view == nope || viewItem == sample-item) && workspaceFolderCount > 0', context)).toBe(true)
    expect(evaluateWhenClause('workspaceFolderCount >= 2', context)).toBe(false)
    expect(evaluateWhenClause('true', context)).toBe(true)
    expect(evaluateWhenClause('false', context)).toBe(false)
  })

  it('treats missing/mistyped clauses safely', () => {
    expect(evaluateWhenClause(null, context)).toBe(true)
    expect(evaluateWhenClause(undefined, context)).toBe(true)
    expect(evaluateWhenClause('   ', context)).toBe(true)
    expect(evaluateWhenClause('view =~ /fixture/', context)).toBe(false)
    expect(evaluateWhenClause("view == 'unterminated", context)).toBe(false)
    expect(evaluateWhenClause('unknownKey', context)).toBe(false)
    expect(evaluateWhenClause("unknownKey == 'x'", context)).toBe(false)
  })

  it('reports validity without throwing', () => {
    expect(isValidWhenClause("view == 'x' && viewItem == 'y'")).toBe(true)
    expect(isValidWhenClause('view == ')).toBe(false)
    expect(isValidWhenClause('()')).toBe(false)
    expect(isValidWhenClause('   ')).toBe(false)
  })
})

describe('keybinding chords', () => {
  it('parses aliases and formats a canonical display', () => {
    expect(parseKeybindingChord('control+option+r')).toEqual({ ctrl: true, meta: false, alt: true, shift: false, key: 'r' })
    expect(parseKeybindingChord('cmd+shift+p')).toEqual({ ctrl: false, meta: true, alt: false, shift: true, key: 'p' })
    expect(formatKeybinding(parseKeybindingChord('ctrl+alt+r')!)).toBe('Ctrl+Alt+R')
    expect(formatKeybinding(parseKeybindingChord('ctrl+space')!)).toBe('Ctrl+Space')
  })

  it('rejects malformed or modifier-only chords', () => {
    expect(parseKeybindingChord('r')).toBeNull()
    expect(parseKeybindingChord('ctrl+')).toBeNull()
    expect(parseKeybindingChord('ctrl+ctrl+r')).toBeNull()
    expect(parseKeybindingChord('hyper+r')).toBeNull()
  })

  it('matches exact modifiers only', () => {
    const chord = parseKeybindingChord('ctrl+alt+r')!
    expect(matchesKeybindingChord(chord, { key: 'r', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false })).toBe(true)
    expect(matchesKeybindingChord(chord, { key: 'R', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false })).toBe(true)
    expect(matchesKeybindingChord(chord, { key: 'r', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false })).toBe(false)
    expect(matchesKeybindingChord(chord, { key: 'r', ctrlKey: true, altKey: true, metaKey: false, shiftKey: true })).toBe(false)
  })

  it('chooses the platform override only on macOS', () => {
    expect(platformKeybinding('ctrl+alt+r', 'meta+alt+r', true)).toBe('meta+alt+r')
    expect(platformKeybinding('ctrl+alt+r', 'meta+alt+r', false)).toBe('ctrl+alt+r')
    expect(platformKeybinding('ctrl+alt+r', null, true)).toBe('ctrl+alt+r')
  })
})
