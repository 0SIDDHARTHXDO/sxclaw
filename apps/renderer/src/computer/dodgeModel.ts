// Custody Pill dodging geometry (PRD §13.30). Pure + DOM-free (node-vitest safe). A driver — the
// per-display overlay window in the real app, the mock runtime or Storybook in dev — feeds the pill's
// current on-screen rect and the next action's target point through these helpers to decide whether the
// pill must slide to the OTHER half of the top edge 150 ms before the action, and by how much. The
// resulting offsetX is handed to <CustodyPill dodgeOffsetX> which renders the slide with spring.smooth
// and returns to 0 afterwards. This module owns the geometry + the lead time; the pill owns the motion.

/** Slide this long before the action fires (§13.30). */
export const CUSTODY_DODGE_LEAD_MS = 150
/** Padding around the pill's rect still counted as "under" it. */
export const DODGE_MARGIN_PX = 12
/** Keep the docked pill at least this far from the display edges. */
export const DODGE_EDGE_PAD_PX = 12

export type CustodyHalf = 'left' | 'right'

export interface Point {
  x: number
  y: number
}
export interface DodgeRect {
  x: number
  y: number
  width: number
  height: number
}

export interface DodgeInput {
  /** The pill's current bounding rect, in display coordinates. */
  pill: DodgeRect
  /** The next action's target point, in display coordinates. */
  target: Point
  /** The controlled display's width in px. */
  displayWidth: number
  /** Padding around the pill counted as "under" it (default DODGE_MARGIN_PX). */
  margin?: number
  /** Minimum gap from the display edges when docked (default DODGE_EDGE_PAD_PX). */
  edgePad?: number
}

/** Which half of the top edge a given centre-x sits in (ties resolve to the right). */
export function halfOf(centerX: number, displayWidth: number): CustodyHalf {
  return centerX < displayWidth / 2 ? 'left' : 'right'
}

/** Does the action's target fall under the pill (within `margin` of its rect)? */
export function targetUnderPill(input: DodgeInput): boolean {
  const m = input.margin ?? DODGE_MARGIN_PX
  const { pill, target } = input
  return (
    target.x >= pill.x - m &&
    target.x <= pill.x + pill.width + m &&
    target.y >= pill.y - m &&
    target.y <= pill.y + pill.height + m
  )
}

/** The half the pill should move to in order to clear the target: the half farther from it. */
export function dodgeHalf(input: DodgeInput): CustodyHalf {
  return halfOf(input.target.x, input.displayWidth) === 'left' ? 'right' : 'left'
}

/** The pill's docked left-x, centred within the given half and clamped fully on-screen. */
export function halfDockX(
  half: CustodyHalf,
  pillWidth: number,
  displayWidth: number,
  edgePad = DODGE_EDGE_PAD_PX,
): number {
  const center = half === 'left' ? displayWidth / 4 : (displayWidth * 3) / 4
  const raw = center - pillWidth / 2
  const max = displayWidth - pillWidth - edgePad
  return Math.round(Math.min(Math.max(raw, edgePad), Math.max(edgePad, max)))
}

export interface DodgeResult {
  half: CustodyHalf
  /** Absolute docked left-x for the dodged position. */
  x: number
  /** Horizontal offset from the pill's current x — what CustodyPill translates by. */
  offsetX: number
}

/** Decide the dodge. Returns null when the target is not under the pill (no move needed). */
export function computeDodge(input: DodgeInput): DodgeResult | null {
  if (!targetUnderPill(input)) return null
  const half = dodgeHalf(input)
  const x = halfDockX(half, input.pill.width, input.displayWidth, input.edgePad ?? DODGE_EDGE_PAD_PX)
  return { half, x, offsetX: Math.round(x - input.pill.x) }
}

