/**
 * Editor tabstrip operations (PRDIDE FR-CODE-014: pin / reorder / MRU switch /
 * close-others / close-all-but-this).
 *
 * Pure array logic only — the store owns the tab list, the pinned set, and the
 * MRU order; nothing here reads or mutates state. Two invariants these helpers
 * preserve:
 *   1. pinned tabs stay a contiguous prefix — a drag can never interleave a
 *      pinned tab with a plain one (orderByPins re-asserts the boundary); and
 *   2. a bulk close never drops a *protected* tab — the store passes
 *      pinned ∪ dirty as `protectedTabs`, so pinned tabs AND unsaved edits
 *      always survive "close others" / "close all" / "close to the right".
 *      Unsaved work is never silently discarded (PRDIDE §7.9).
 */

/** Order `tabs` pinned-first; each group keeps its existing relative order. */
export function orderByPins(tabs: readonly string[], pinned: ReadonlySet<string>): string[] {
  const pins: string[] = []
  const rest: string[] = []
  for (const tab of tabs) (pinned.has(tab) ? pins : rest).push(tab)
  return [...pins, ...rest]
}

/**
 * Drag `from` onto `to`, then re-assert the pinned-first prefix so a drag can
 * never straddle the pinned/plain boundary. A no-op when either path is missing
 * or the two are equal.
 */
export function reorderTabs(
  tabs: readonly string[],
  from: string,
  to: string,
  pinned: ReadonlySet<string>
): string[] {
  const fromIndex = tabs.indexOf(from)
  const toIndex = tabs.indexOf(to)
  if (fromIndex < 0 || toIndex < 0 || from === to) return [...tabs]
  const next = [...tabs]
  next.splice(fromIndex, 1)
  next.splice(next.indexOf(to) + (toIndex > fromIndex ? 1 : 0), 0, from)
  return orderByPins(next, pinned)
}

/** Toggle `path` in the pinned set, returning a new set (never mutates). */
export function togglePinned(pinned: ReadonlySet<string>, path: string): Set<string> {
  const next = new Set(pinned)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  return next
}

/** Keep `keep` and every protected tab (pinned ∪ dirty); close the rest. */
export function closeOthers(
  tabs: readonly string[],
  keep: string,
  protectedTabs: ReadonlySet<string>
): string[] {
  return tabs.filter((tab) => tab === keep || protectedTabs.has(tab))
}

/** Keep everything up to and including `from`, plus protected tabs to its right. */
export function closeToRight(
  tabs: readonly string[],
  from: string,
  protectedTabs: ReadonlySet<string>
): string[] {
  const index = tabs.indexOf(from)
  if (index < 0) return [...tabs]
  return tabs.filter((tab, position) => position <= index || protectedTabs.has(tab))
}

/** Keep only protected tabs (pinned ∪ dirty); close everything else. */
export function closeAllTabs(tabs: readonly string[], protectedTabs: ReadonlySet<string>): string[] {
  return tabs.filter((tab) => protectedTabs.has(tab))
}

/** Move `path` to the front of the MRU order (dedup); most-recent is index 0. */
export function pushMru(mru: readonly string[], path: string): string[] {
  return [path, ...mru.filter((entry) => entry !== path)]
}

/** Drop from the MRU order any tab that is no longer open. */
export function pruneMru(mru: readonly string[], open: ReadonlySet<string>): string[] {
  return mru.filter((entry) => open.has(entry))
}

/**
 * The tab to activate after a close removed one or more tabs. If `current` still
 * survives it stays active; otherwise the most-recently-used surviving tab wins,
 * falling back to the last remaining tab, then null for an empty strip.
 */
export function nextActiveTab(
  remaining: readonly string[],
  current: string | null,
  mru: readonly string[]
): string | null {
  if (current !== null && remaining.includes(current)) return current
  const survivors = new Set(remaining)
  for (const entry of mru) if (survivors.has(entry)) return entry
  return remaining.at(-1) ?? null
}

/**
 * The tab the Ctrl+Tab switcher highlights after `steps` presses. It walks a
 * frozen MRU snapshot (already filtered to open tabs, current tab at head):
 * `steps` 0 is the current tab, positive steps forward with wraparound, and a
 * negative step (Ctrl+Shift+Tab) walks backward. Null for an empty snapshot.
 */
export function mruSelect(order: readonly string[], steps: number): string | null {
  if (order.length === 0) return null
  const index = ((steps % order.length) + order.length) % order.length
  return order[index] ?? null
}
