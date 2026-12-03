// §12.7 Back / forward navigation history (Alt+Left / Alt+Right on Win/Linux, Cmd+[ / Cmd+] on macOS). A pure,
// DOM-free linear history of route paths with a cursor, exactly like a browser's session history: navigating to
// a new path truncates any forward entries and appends; Back / Forward move the cursor without mutating entries;
// navigating to the path already under the cursor is a no-op (never a duplicate entry). Node-testable and
// deterministic — the Shell owns one NavHistory in state and derives the live route from navCurrent(h). Every
// operation returns the SAME object reference when nothing changed (a Back past the start, a push of the current
// path), so a functional setState is a genuine no-op and React skips the re-render.

/** A linear route history with a cursor. `entries[index]` is the live route; `entries` is never empty and
 *  `index` is always in range, so `navCurrent` is total. */
export interface NavHistory {
  readonly entries: readonly string[]
  readonly index: number
}

/** Cap the ring so a long session can't grow the array without bound; the oldest entries drop off the front
 *  (the cursor is kept on the newest entry, which is where a fresh push always lands). */
const MAX_ENTRIES = 100

/** A fresh history seeded at `path` (the launch route). */
export function initNavHistory(path: string): NavHistory {
  return { entries: [path], index: 0 }
}

/** The live route: the entry under the cursor. Total — `entries` is never empty and `index` is always in range. */
export function navCurrent(h: NavHistory): string {
  return h.entries[h.index]!
}

/** True when there is an older / newer entry to move the cursor to. */
export function canNavBack(h: NavHistory): boolean {
  return h.index > 0
}
export function canNavForward(h: NavHistory): boolean {
  return h.index < h.entries.length - 1
}

/** Navigate to `path`. A push of the path already current is a no-op (re-selecting a route never duplicates it,
 *  and Back stays meaningful); otherwise drop any forward entries — a new navigation from the middle abandons
 *  the forward stack, like a browser — append, and cap the total at MAX_ENTRIES (oldest drops off the front). */
export function navPush(h: NavHistory, path: string): NavHistory {
  if (path === navCurrent(h)) return h
  const kept = h.entries.slice(0, h.index + 1)
  const grown = [...kept, path]
  const entries = grown.length > MAX_ENTRIES ? grown.slice(grown.length - MAX_ENTRIES) : grown
  return { entries, index: entries.length - 1 }
}

/** Move the cursor one step back / forward, clamped at the ends (a no-op past either edge → same reference). */
export function navBack(h: NavHistory): NavHistory {
  return canNavBack(h) ? { entries: h.entries, index: h.index - 1 } : h
}
export function navForward(h: NavHistory): NavHistory {
  return canNavForward(h) ? { entries: h.entries, index: h.index + 1 } : h
}
