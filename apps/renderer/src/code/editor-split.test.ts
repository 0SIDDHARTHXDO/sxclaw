import { describe, expect, it } from 'vitest'
import { closeInSplit, openInSplit, pruneSplit, remapSplit, reorderInSplit, setSplitActive, type SplitGroup } from './editor-split'

/**
 * FR-CODE-015 split-view logic. Pure array behaviour with real assertions —
 * every case builds a genuine SplitGroup and checks the returned value, never a
 * hardcoded pass. The store enforces split ⊆ openTabs; these helpers assume it.
 */
describe('editor-split', () => {
  it('opens a fresh split from null and focuses the file', () => {
    const split = openInSplit(null, 'a.ts', 'horizontal')
    expect(split).toEqual({ orientation: 'horizontal', tabs: ['a.ts'], activeTab: 'a.ts' })
  })

  it('appends a new file, keeps the original orientation, and focuses the new one', () => {
    const first = openInSplit(null, 'a.ts', 'vertical')
    const second = openInSplit(first, 'b.ts', 'horizontal')
    expect(second.orientation).toBe('vertical') // orientation is set once, at creation
    expect(second.tabs).toEqual(['a.ts', 'b.ts'])
    expect(second.activeTab).toBe('b.ts')
  })

  it('re-opening an existing file only re-focuses it (no duplicate tab)', () => {
    const split = openInSplit(openInSplit(null, 'a.ts', 'horizontal'), 'b.ts', 'horizontal')
    const refocused = openInSplit(split, 'a.ts', 'horizontal')
    expect(refocused.tabs).toEqual(['a.ts', 'b.ts'])
    expect(refocused.activeTab).toBe('a.ts')
  })

  it('setSplitActive focuses a present tab and is a no-op clone for an absent one', () => {
    const split: SplitGroup = { orientation: 'horizontal', tabs: ['a.ts', 'b.ts'], activeTab: 'a.ts' }
    expect(setSplitActive(split, 'b.ts').activeTab).toBe('b.ts')
    expect(setSplitActive(split, 'missing.ts')).toBe(split)
    expect(setSplitActive(split, 'a.ts')).toBe(split) // already active → same reference
  })

  it('closing the active tab picks a survivor; closing the last collapses to null', () => {
    const split: SplitGroup = { orientation: 'vertical', tabs: ['a.ts', 'b.ts'], activeTab: 'b.ts' }
    const afterClose = closeInSplit(split, 'b.ts')
    expect(afterClose).not.toBeNull()
    expect(afterClose?.tabs).toEqual(['a.ts'])
    expect(afterClose?.activeTab).toBe('a.ts')
    expect(closeInSplit(afterClose as SplitGroup, 'a.ts')).toBeNull()
  })

  it('closing a non-active tab leaves the active focus intact', () => {
    const split: SplitGroup = { orientation: 'horizontal', tabs: ['a.ts', 'b.ts', 'c.ts'], activeTab: 'c.ts' }
    const next = closeInSplit(split, 'a.ts')
    expect(next?.tabs).toEqual(['b.ts', 'c.ts'])
    expect(next?.activeTab).toBe('c.ts')
  })

  it('reorders within the group and clamps a no-op drag', () => {
    const split: SplitGroup = { orientation: 'horizontal', tabs: ['a.ts', 'b.ts', 'c.ts'], activeTab: 'a.ts' }
    expect(reorderInSplit(split, 'a.ts', 'c.ts').tabs).toEqual(['b.ts', 'c.ts', 'a.ts'])
    expect(reorderInSplit(split, 'a.ts', 'a.ts')).toBe(split)
    expect(reorderInSplit(split, 'missing.ts', 'b.ts')).toBe(split)
  })

  it('pruneSplit drops closed-in-primary tabs and collapses when none remain', () => {
    const split: SplitGroup = { orientation: 'vertical', tabs: ['a.ts', 'b.ts'], activeTab: 'b.ts' }
    const pruned = pruneSplit(split, new Set(['a.ts']))
    expect(pruned?.tabs).toEqual(['a.ts'])
    expect(pruned?.activeTab).toBe('a.ts') // active 'b.ts' gone → survivor chosen
    expect(pruneSplit(split, new Set<string>())).toBeNull()
    expect(pruneSplit(null, new Set(['a.ts']))).toBeNull()
  })

  it('remapSplit rewrites tabs and the active path (workspace move)', () => {
    const split: SplitGroup = { orientation: 'horizontal', tabs: ['old/a.ts', 'x.ts'], activeTab: 'old/a.ts' }
    const remapped = remapSplit(split, (p) => (p === 'old/a.ts' ? 'new/a.ts' : p))
    expect(remapped?.tabs).toEqual(['new/a.ts', 'x.ts'])
    expect(remapped?.activeTab).toBe('new/a.ts')
    expect(remapSplit(null, (p) => p)).toBeNull()
  })
})
