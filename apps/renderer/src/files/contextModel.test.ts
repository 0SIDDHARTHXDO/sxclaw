import { describe, it, expect } from 'vitest'
import {
  contextScopeLabel, firstLine, contextItemInTab, contextTabCounts, filterContext,
  sortContext, memoryKeyDecision, contextEmptyCopy, contextAccessibleName,
  matchContextShortcut, flatContextOrder, moveContextSelection, toggleContextSelection,
  contextRangeIds, selectedContext,
  CONTEXT_TAB_ORDER, NEW_CONTEXT_KINDS, type ContextItem,
} from './contextModel'

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()

function item(over: Partial<ContextItem> = {}): ContextItem {
  return {
    id: 'c1', kind: 'instruction', title: 'Naming', content: 'Use kebab-case for files.',
    scope: 'workspace', enabled: true, updatedMs: NOW, ...over,
  }
}

describe('contextScopeLabel', () => {
  it('names the workspace or the pinned agent profile', () => {
    expect(contextScopeLabel(item())).toBe('This workspace')
    expect(contextScopeLabel(item({ scope: 'agent-profile', agentProfile: 'Analyst' }))).toBe('Pinned to Analyst')
    expect(contextScopeLabel(item({ scope: 'agent-profile' }))).toBe('Pinned to an agent profile')
  })
})

describe('firstLine', () => {
  it('returns the first non-empty trimmed line', () => {
    expect(firstLine('\n\n  Hello world  \nsecond')).toBe('Hello world')
    expect(firstLine('   ')).toBe('')
  })
})
describe('tab filtering and counts', () => {
  const items = [
    item({ id: 'a', kind: 'instruction' }),
    item({ id: 'b', kind: 'fact' }),
    item({ id: 'c', kind: 'note' }),
    item({ id: 'd', kind: 'memory' }),
    item({ id: 'e', kind: 'instruction' }),
  ]
  it('matches items to their tab, All catches everything', () => {
    expect(contextItemInTab(item({ kind: 'fact' }), 'all')).toBe(true)
    expect(contextItemInTab(item({ kind: 'fact' }), 'facts')).toBe(true)
    expect(contextItemInTab(item({ kind: 'fact' }), 'notes')).toBe(false)
  })
  it('counts per tab across the order', () => {
    const counts = contextTabCounts(items)
    expect(counts.all).toBe(5)
    expect(counts.instructions).toBe(2)
    expect(counts.facts).toBe(1)
    expect(counts.notes).toBe(1)
    expect(counts.memories).toBe(1)
    expect(CONTEXT_TAB_ORDER).toEqual(['all', 'instructions', 'facts', 'notes', 'memories'])
  })
  it('filters by tab and query together', () => {
    expect(filterContext(items, 'instructions', '').length).toBe(2)
    expect(filterContext(items, 'all', 'kebab').length).toBe(5)
    expect(filterContext([item({ title: 'Zzz', content: 'nothing' })], 'all', 'kebab').length).toBe(0)
  })
})

describe('sortContext', () => {
  it('floats proposed memories, then most-recently-used', () => {
    const older = item({ id: 'old', lastUsedMs: NOW - 10_000 })
    const newer = item({ id: 'new', lastUsedMs: NOW })
    const proposed = item({ id: 'prop', kind: 'memory', proposed: true, updatedMs: NOW - 99_000 })
    expect(sortContext([older, newer, proposed]).map((i) => i.id)).toEqual(['prop', 'new', 'old'])
  })
  it('falls back to updatedMs when never used', () => {
    const a = item({ id: 'a', updatedMs: NOW - 5000 })
    const b = item({ id: 'b', updatedMs: NOW })
    expect(sortContext([a, b]).map((i) => i.id)).toEqual(['b', 'a'])
  })
})

describe('memoryKeyDecision', () => {
  it('maps A to accept and D to dismiss, ignoring others', () => {
    expect(memoryKeyDecision('a')).toBe('accept')
    expect(memoryKeyDecision('A')).toBe('accept')
    expect(memoryKeyDecision('d')).toBe('dismiss')
    expect(memoryKeyDecision('x')).toBeNull()
  })
})

describe('new-item kinds and empty copy', () => {
  it('offers only the authorable kinds (memories are agent-proposed)', () => {
    expect(NEW_CONTEXT_KINDS.map((k) => k.kind)).toEqual(['instruction', 'fact', 'note'])
  })
  it('gives per-tab empty copy and a no-match override', () => {
    expect(contextEmptyCopy('memories', false).description).toContain('Nothing is remembered silently')
    expect(contextEmptyCopy('instructions', false).action).toBe('New item')
    expect(contextEmptyCopy('all', true).title).toBe('No context items match.')
    expect(contextEmptyCopy('memories', false).action).toBeUndefined()
  })
})

describe('contextAccessibleName', () => {
  it('reads kind, title, scope, enabled, and proposed', () => {
    expect(contextAccessibleName(item())).toBe('Instruction, Naming, This workspace, used by SXCLAW')
    expect(contextAccessibleName(item({ enabled: false }))).toContain('not used')
    expect(contextAccessibleName(item({ kind: 'memory', proposed: true }))).toContain('proposed')
  })
})

describe('keyboard + selection (§11.3 pt14/pt6)', () => {
  const items = [item({ id: 'a' }), item({ id: 'b' }), item({ id: 'c' })]
  const order = flatContextOrder(items)

  it('resolves the §11.3 pt14 context shortcuts; Delete deletes here (not exclude)', () => {
    expect(matchContextShortcut('j', false)).toBe('down')
    expect(matchContextShortcut('ArrowUp', false)).toBe('up')
    expect(matchContextShortcut('Enter', false)).toBe('open')
    expect(matchContextShortcut(' ', false)).toBe('quick-look')
    expect(matchContextShortcut('Delete', false)).toBe('delete')
    expect(matchContextShortcut('Backspace', false)).toBe('delete')
    expect(matchContextShortcut('A', true, true)).toBe('attach') // Ctrl+Shift+A
    expect(matchContextShortcut('a', true)).toBeNull()
    expect(matchContextShortcut('z', false)).toBeNull()
  })

  it('keeps the proposed-memory A/D decision separate from the nav resolver', () => {
    // A and D are plain keys the caller routes through memoryKeyDecision on a focused proposed
    // memory; the nav resolver deliberately does not claim them.
    expect(matchContextShortcut('a', false)).toBeNull()
    expect(matchContextShortcut('d', false)).toBeNull()
    expect(memoryKeyDecision('a')).toBe('accept')
    expect(memoryKeyDecision('d')).toBe('dismiss')
  })

  it('flattens sorted items and moves J/K clamped, null-wrapping to first/last', () => {
    expect(order).toEqual(['a', 'b', 'c'])
    expect(moveContextSelection(order, null, 1)).toBe('a')
    expect(moveContextSelection(order, null, -1)).toBe('c')
    expect(moveContextSelection(order, 'a', 1)).toBe('b')
    expect(moveContextSelection(order, 'a', -1)).toBe('a')
    expect(moveContextSelection(order, 'c', 1)).toBe('c')
    expect(moveContextSelection(order, 'zzz', 1)).toBe('a')
    expect(moveContextSelection([], 'a', 1)).toBeNull()
  })

  it('toggles selection, builds the Shift+click range, and resolves ids in list order', () => {
    expect(toggleContextSelection([], 'a')).toEqual(['a'])
    expect(toggleContextSelection(['a', 'b'], 'a')).toEqual(['b'])
    expect(contextRangeIds(order, 'a', 'c')).toEqual(['a', 'b', 'c'])
    expect(contextRangeIds(order, 'c', 'a')).toEqual(['a', 'b', 'c']) // direction-independent
    expect(contextRangeIds(order, 'zzz', 'b')).toEqual(['b']) // unknown anchor → just the click
    expect(contextRangeIds(order, 'a', 'zzz')).toEqual([])    // unknown click → nothing
    expect(selectedContext(items, ['c', 'a']).map((i) => i.id)).toEqual(['a', 'c'])
    expect(selectedContext(items, [])).toEqual([])
  })
})

