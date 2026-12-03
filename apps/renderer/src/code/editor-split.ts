/**
 * Editor split-view logic (PRDIDE FR-CODE-015: split right/down, drag tabs
 * between groups). Pure array logic only — the store owns the split state and
 * enforces the one cross-cutting invariant these helpers assume: every path in
 * a split group is ALSO an open tab (split ⊆ openTabs), so a split is a second
 * *view* over a subset of the open editors, never an independent owner of a
 * file. That keeps model lifetime and unsaved-edit safety entirely with the
 * primary tab list — closing a file in the split never strands content.
 */

import { nextActiveTab } from './tab-operations'

export type SplitOrientation = 'horizontal' | 'vertical'

export interface SplitGroup {
  readonly orientation: SplitOrientation
  readonly tabs: readonly string[]
  readonly activeTab: string | null
}

/**
 * Open `path` into the split, creating the group when there is none, appending
 * it when new, and focusing it either way. Idempotent on membership.
 */
export function openInSplit(split: SplitGroup | null, path: string, orientation: SplitOrientation): SplitGroup {
  if (split === null) return { orientation, tabs: [path], activeTab: path }
  const tabs = split.tabs.includes(path) ? split.tabs : [...split.tabs, path]
  return { orientation: split.orientation, tabs, activeTab: path }
}

/** Focus `path` within the split; an unchanged clone when the path is absent. */
export function setSplitActive(split: SplitGroup, path: string): SplitGroup {
  if (!split.tabs.includes(path) || split.activeTab === path) return split
  return { orientation: split.orientation, tabs: split.tabs, activeTab: path }
}
/**
 * Remove `path` from the split, choosing the next active view; returns null
 * when the group empties so the caller collapses the split entirely.
 */
export function closeInSplit(split: SplitGroup, path: string): SplitGroup | null {
  if (!split.tabs.includes(path)) return split
  const tabs = split.tabs.filter((tab) => tab !== path)
  if (tabs.length === 0) return null
  const activeTab = nextActiveTab(tabs, split.activeTab === path ? null : split.activeTab, [])
  return { orientation: split.orientation, tabs, activeTab }
}

/** Reorder within the split group (drag). An unchanged clone when either is absent. */
export function reorderInSplit(split: SplitGroup, from: string, to: string): SplitGroup {
  const fromIndex = split.tabs.indexOf(from)
  const toIndex = split.tabs.indexOf(to)
  if (fromIndex < 0 || toIndex < 0 || from === to) return split
  const tabs = [...split.tabs]
  tabs.splice(fromIndex, 1)
  tabs.splice(tabs.indexOf(to) + (toIndex > fromIndex ? 1 : 0), 0, from)
  return { orientation: split.orientation, tabs, activeTab: split.activeTab }
}

/**
 * Keep only the split tabs that survive in `open` (called after a primary
 * close or workspace remap so the split ⊆ openTabs invariant holds). Returns
 * null when nothing survives — the split collapses.
 */
export function pruneSplit(split: SplitGroup | null, open: ReadonlySet<string>): SplitGroup | null {
  if (split === null) return null
  const tabs = split.tabs.filter((tab) => open.has(tab))
  if (tabs.length === 0) return null
  const activeTab = split.activeTab !== null && open.has(split.activeTab)
    ? split.activeTab
    : nextActiveTab(tabs, null, [])
  return { orientation: split.orientation, tabs, activeTab }
}

/** Remap every path in the split through `remap` (workspace move, FR-CODE-010). */
export function remapSplit(split: SplitGroup | null, remap: (path: string) => string): SplitGroup | null {
  if (split === null) return null
  return {
    orientation: split.orientation,
    tabs: split.tabs.map(remap),
    activeTab: split.activeTab === null ? null : remap(split.activeTab)
  }
}
