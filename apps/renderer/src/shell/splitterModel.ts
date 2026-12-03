// Resizable splits (PRD §8.5). Pure math for a draggable divider (Inspector edge, Rail
// edge when expanded, Mission Control column divider): clamp to a range, snap to points
// within 8 px, and keyboard nudging (Left/Right 8 px, Shift 32 px, Home/End to min/max).
// The component owns pointer/keyboard events and the width state; this owns the arithmetic.

export interface SplitBounds {
  min: number
  max: number
  /** Snap points that pull the value in within `threshold` px. */
  snap?: number[]
}

/** Keyboard step in px (§8.5). Shift multiplies to a coarse step. */
export const SPLIT_STEP = 8
export const SPLIT_STEP_COARSE = 32
/** Snap pull radius in px (§8.5). */
export const SPLIT_SNAP_THRESHOLD = 8

export function clampSplit(value: number, bounds: SplitBounds): number {
  return Math.min(bounds.max, Math.max(bounds.min, value))
}

/** Pull `value` to the nearest snap point when within `threshold`, else leave it. */
export function snapSplit(value: number, bounds: SplitBounds, threshold = SPLIT_SNAP_THRESHOLD): number {
  const clamped = clampSplit(value, bounds)
  const points = bounds.snap ?? []
  let best: number | null = null
  let bestDist = threshold + 1
  for (const p of points) {
    const d = Math.abs(clamped - p)
    if (d <= threshold && d < bestDist) {
      best = p
      bestDist = d
    }
  }
  return best ?? clamped
}

export type SplitKeyOutcome =
  | { kind: 'delta'; px: number }
  | { kind: 'jump'; to: 'min' | 'max' }
  | null

/**
 * Interpret a keydown on a focused split handle (§8.5), before orientation is applied.
 * ArrowRight/Left give a positive/negative delta (8 px, or 32 px with Shift);
 * Home/End jump to min/max. Returns null for any other key.
 */
export function splitterKey(key: string, shift: boolean): SplitKeyOutcome {
  const step = shift ? SPLIT_STEP_COARSE : SPLIT_STEP
  switch (key) {
    case 'ArrowRight':
      return { kind: 'delta', px: step }
    case 'ArrowLeft':
      return { kind: 'delta', px: -step }
    case 'Home':
      return { kind: 'jump', to: 'min' }
    case 'End':
      return { kind: 'jump', to: 'max' }
    default:
      return null
  }
}

/**
 * Apply a split-handle key to a current width. `invert` is true when growing the panel
 * means moving the handle left (a right-docked panel like the Inspector), so ArrowLeft
 * widens it. Returns the clamped width, unchanged for keys the handle ignores.
 */
export function applySplitterKey(
  value: number,
  key: string,
  shift: boolean,
  bounds: SplitBounds,
  invert = false,
): number {
  const outcome = splitterKey(key, shift)
  if (!outcome) return clampSplit(value, bounds)
  if (outcome.kind === 'jump') return outcome.to === 'min' ? bounds.min : bounds.max
  const signed = invert ? -outcome.px : outcome.px
  return clampSplit(value + signed, bounds)
}

