// Pure-logic tests for palette keyboard navigation (§12.7 Palette block / §12.2). Node vitest, no DOM.
import { describe, it, expect } from 'vitest'
import {
  moveSelection, jumpGroup, scopeForType, shouldRemoveScope, shouldShowPrefixHints, alternateActionLabel, footerHints,
} from './paletteNav'
import { searchPalette, type SearchItem } from './paletteSearch'

const NOW = 1_700_000_000_000
const ITEMS: readonly SearchItem[] = [
  { id: 'go.settings', type: 'action', title: 'Go to Settings' },
  { id: 't2', type: 'task', title: 'Refactor settings screen' },
  { id: 'f1', type: 'file', title: 'settings.css' },
]
// Groups for 'settings': action / task / file (no clear top hit, no ask under 3? 'settings' is >=3 → ask row).
const res = searchPalette(ITEMS, 'settings', { now: NOW })

describe('moveSelection (§12.7)', () => {
  it('wraps at both ends and seeds from a null selection', () => {
    const ids = res.flat.map((r) => r.id)
    const first = ids[0]!
    const last = ids[ids.length - 1]!
    expect(moveSelection(res, first, -1)).toBe(last)
    expect(moveSelection(res, last, 1)).toBe(first)
    expect(moveSelection(res, null, 1)).toBe(first)
    expect(moveSelection(res, null, -1)).toBe(last)
    expect(moveSelection(res, ids[0]!, 1)).toBe(ids[1]!)
  })
  it('returns null when there is nothing to move through', () => {
    const empty = searchPalette([], '', { now: NOW })
    expect(moveSelection(empty, null, 1)).toBeNull()
  })
})

describe('jumpGroup (§12.7)', () => {
  it('lands on the first row of the adjacent non-empty group', () => {
    const g0First = res.groups[0]!.items[0]!.id
    const g1First = res.groups[1]!.items[0]!.id
    expect(jumpGroup(res, g0First, 1)).toBe(g1First)
    expect(jumpGroup(res, g1First, -1)).toBe(g0First)
    // Wraps from the first group backwards to the last group's first row.
    const lastFirst = res.groups[res.groups.length - 1]!.items[0]!.id
    expect(jumpGroup(res, g0First, -1)).toBe(lastFirst)
  })
})

describe('scope + labels (§12.2 / §12.4)', () => {
  it('maps a type to its scope, refusing the Ask row', () => {
    expect(scopeForType('task')).toBe('task')
    expect(scopeForType('file')).toBe('file')
    expect(scopeForType('ask')).toBeNull()
  })
  it('removes the scope only on Backspace in an empty input', () => {
    expect(shouldRemoveScope('', 'task')).toBe(true)
    expect(shouldRemoveScope('x', 'task')).toBe(false)
    expect(shouldRemoveScope('', null)).toBe(false)
  })
  it('shows the §12.3 prefix-hints line only on the empty, unscoped query', () => {
    expect(shouldShowPrefixHints('', null)).toBe(true)
    expect(shouldShowPrefixHints('   ', null)).toBe(true) // whitespace-only counts as empty
    expect(shouldShowPrefixHints('set', null)).toBe(false) // typed query → results take over
    expect(shouldShowPrefixHints('', 'task')).toBe(false) // scoped → the chip replaces the hints
  })
  it('reports the alternate-action label for the selection', () => {
    const task = res.flat.find((r) => r.type === 'task')!
    expect(alternateActionLabel(res, task.id)).toBe('Open in new window')
    expect(alternateActionLabel(res, null)).toBe('')
  })
  it('builds five footer hints with the alternate label folded in', () => {
    const task = res.flat.find((r) => r.type === 'task')!
    const hints = footerHints(res, task.id)
    expect(hints.length).toBe(5)
    expect(hints.map((h) => h.label)).toEqual(['move', 'open', 'Open in new window', 'scope', 'close'])
  })
  it('drops the Ctrl+Enter hint when a parent overrides the alternate to null (§12.2 honesty)', () => {
    const task = res.flat.find((r) => r.type === 'task')!
    const hints = footerHints(res, task.id, null)
    expect(hints.map((h) => h.keys)).toEqual(['Up Down', 'Enter', 'Tab', 'Esc'])
    expect(footerHints(res, task.id, '').map((h) => h.keys)).toEqual(['Up Down', 'Enter', 'Tab', 'Esc'])
  })
  it('uses a parent-supplied alternate label verbatim when overridden with a string', () => {
    const task = res.flat.find((r) => r.type === 'task')!
    const hints = footerHints(res, task.id, 'Run now')
    expect(hints.map((h) => h.label)).toEqual(['move', 'open', 'Run now', 'scope', 'close'])
  })
})
