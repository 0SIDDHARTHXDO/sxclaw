/**
 * Project library helpers (Ultimate Adaptive IDE, Phase D).
 *
 * Recents already persist in the database. Pins are a per-user preference stored
 * locally; this module only orders/filters them and never hides a missing project.
 */

import type { CodeRecentWorkspace } from '@openassist/shared-contracts'

export function parsePinnedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const ids: string[] = []
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.length > 0 && entry.length <= 120 && !ids.includes(entry)) ids.push(entry)
    if (ids.length >= 50) break
  }
  return ids
}

export function togglePinned(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id].slice(0, 50)
}

/** Pinned first, then most recent; missing entries stay in the list with their badge. */
export function sortRecents(
  recents: readonly CodeRecentWorkspace[],
  pinned: readonly string[]
): CodeRecentWorkspace[] {
  const pinnedSet = new Set(pinned)
  return [...recents].sort((left, right) => {
    const leftPinned = pinnedSet.has(left.id) ? 1 : 0
    const rightPinned = pinnedSet.has(right.id) ? 1 : 0
    if (leftPinned !== rightPinned) return rightPinned - leftPinned
    return right.lastOpenedAt - left.lastOpenedAt
  })
}

/** Continue = highest-priority non-missing project (pinned wins). */
export function continueRecent(
  recents: readonly CodeRecentWorkspace[],
  pinned: readonly string[]
): CodeRecentWorkspace | null {
  return sortRecents(recents, pinned).find((entry) => !entry.missing) ?? null
}
