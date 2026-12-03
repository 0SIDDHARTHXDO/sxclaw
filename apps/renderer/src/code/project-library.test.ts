import { describe, expect, it } from 'vitest'
import type { CodeRecentWorkspace } from '@openassist/shared-contracts'
import { continueRecent, parsePinnedIds, sortRecents, togglePinned } from './project-library'

const recent = (id: string, at: number, missing = false): CodeRecentWorkspace => ({
  id,
  name: id,
  rootPath: `C:\\work\\${id}`,
  lastOpenedAt: at,
  missing
} as CodeRecentWorkspace)

describe('project library', () => {
  it('parses only valid pinned ids and never grows past the cap', () => {
    expect(parsePinnedIds(['a', 'a', '', 3, null, 'b'])).toEqual(['a', 'b'])
    expect(parsePinnedIds('nope')).toEqual([])
    expect(parsePinnedIds(Array.from({ length: 80 }, (_value, index) => `id-${index}`))).toHaveLength(50)
    expect(togglePinned(['a'], 'a')).toEqual([])
    expect(togglePinned(['a'], 'b')).toEqual(['a', 'b'])
  })

  it('sorts pinned projects first, then by recency, keeping missing entries visible', () => {
    const rows = [recent('old', 1), recent('new', 3), recent('gone', 9, true)]
    expect(sortRecents(rows, ['old']).map((row) => row.id)).toEqual(['old', 'gone', 'new'])
    expect(sortRecents(rows, []).map((row) => row.id)).toEqual(['gone', 'new', 'old'])
  })

  it('continues a pinned non-missing project even if a missing one is newer', () => {
    const rows = [recent('gone', 9, true), recent('pinned', 1), recent('recent', 5)]
    expect(continueRecent(rows, ['pinned'])?.id).toBe('pinned')
    expect(continueRecent(rows, [])?.id).toBe('recent')
    expect(continueRecent([recent('gone', 1, true)], [])).toBeNull()
  })
})
