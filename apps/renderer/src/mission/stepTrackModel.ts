// Step Track keyboard model (PRD §10.3 / §10.14). Pure + DOM-free. The Step Track is the vertical
// plan spine (one row per step; actions are aggregated INSIDE each StepRow), so it is a flat ARIA
// tree with a simpler transport than the step+action tree that stepTreeModel.stepTreeArrow drives:
// Up/Down move focus (CLAMPED, no wrap), Home/End jump to the ends, Enter/Space toggle the focused
// step, Right expands a collapsed step, Left collapses an expanded one, and "L" returns to the live
// step. This resolves a keydown to one decision so StepTrack.tsx stays a thin router that owns the
// focus / expand / scroll side effects.

/** What a Step Track keydown resolves to. `none` is a recognised key that does nothing at the current
 *  row (e.g. Right on an already-expanded step) — the caller still preventDefaults it but takes no action. */
export type StepTrackKeyDecision =
  | { kind: 'focus'; id: string }
  | { kind: 'toggle'; id: string }
  | { kind: 'live' }
  | { kind: 'none' }

/**
 * Resolve a Step Track keydown (§10.3). `ids` is the step ids in visible order, `currentId` the
 * focused step, `currentExpanded` whether that step is currently expanded. Up/Down step one row
 * (clamped at the ends), Home/End go to the first/last, Enter/Space toggle the focused step,
 * Right toggles only a collapsed step (else `none`), Left toggles only an expanded one (else `none`),
 * and L/l jumps back to the live step. Returns null for any other key (and for an empty track), so
 * the caller leaves that key to the browser.
 */
export function stepTrackKeyDecision(
  key: string, ids: readonly string[], currentId: string, currentExpanded: boolean,
): StepTrackKeyDecision | null {
  if (ids.length === 0) return null
  const idx = Math.max(0, ids.indexOf(currentId))
  switch (key) {
    case 'ArrowDown': return { kind: 'focus', id: ids[Math.min(ids.length - 1, idx + 1)] ?? currentId }
    case 'ArrowUp': return { kind: 'focus', id: ids[Math.max(0, idx - 1)] ?? currentId }
    case 'Home': return { kind: 'focus', id: ids[0] ?? currentId }
    case 'End': return { kind: 'focus', id: ids[ids.length - 1] ?? currentId }
    case 'Enter': case ' ': return { kind: 'toggle', id: currentId }
    case 'ArrowRight': return currentExpanded ? { kind: 'none' } : { kind: 'toggle', id: currentId }
    case 'ArrowLeft': return currentExpanded ? { kind: 'toggle', id: currentId } : { kind: 'none' }
    case 'l': case 'L': return { kind: 'live' }
    default: return null
  }
}
