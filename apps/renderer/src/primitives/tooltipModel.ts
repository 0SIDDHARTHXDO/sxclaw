// Tooltip model (PRD 13.27). Pure, DOM-free placement: given the trigger rect, the tip
// size, the viewport and a gap, pick a side (top by default, flip to the opposite when it
// doesn't fit) and the top-left coordinates, clamped into the viewport. Tooltip.tsx owns
// the DOM (portal, timers, aria wiring). Constants: 6 px gap, 280 px max width, hide 80 ms.

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface Size {
  width: number
  height: number
}
export interface TooltipPosition {
  side: TooltipSide
  x: number
  y: number
}

/** 6 px between the tooltip and its target (13.27). */
export const TOOLTIP_GAP = 6
/** Max width before wrapping (13.27). */
export const TOOLTIP_MAX_WIDTH = 280
/** Hide delay: 80 ms (13.27). Show is immediate on focus; hover waits SHOW_MS. */
export const TOOLTIP_HIDE_MS = 80
export const TOOLTIP_SHOW_MS = 400

const OPPOSITE: Record<TooltipSide, TooltipSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

function fitsOnSide(side: TooltipSide, target: Rect, tip: Size, viewport: Size, gap: number): boolean {
  if (side === 'top') return target.y - gap - tip.height >= 0
  if (side === 'bottom') return target.y + target.height + gap + tip.height <= viewport.height
  if (side === 'left') return target.x - gap - tip.width >= 0
  return target.x + target.width + gap + tip.width <= viewport.width
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Choose the tooltip side and top-left coordinates. Prefers `preferred` (default top);
 * flips to the opposite side only when the preferred side overflows and the opposite fits.
 * Cross-axis coordinate is centred on the target, then both axes are clamped into the
 * viewport with a small margin so the tip never clips off-screen.
 */
export function positionTooltip(
  target: Rect,
  tip: Size,
  viewport: Size,
  gap: number = TOOLTIP_GAP,
  preferred: TooltipSide = 'top',
): TooltipPosition {
  let side = preferred
  if (!fitsOnSide(side, target, tip, viewport, gap) && fitsOnSide(OPPOSITE[side], target, tip, viewport, gap)) {
    side = OPPOSITE[side]
  }

  let x: number
  let y: number
  if (side === 'top' || side === 'bottom') {
    x = target.x + target.width / 2 - tip.width / 2
    y = side === 'top' ? target.y - gap - tip.height : target.y + target.height + gap
  } else {
    y = target.y + target.height / 2 - tip.height / 2
    x = side === 'left' ? target.x - gap - tip.width : target.x + target.width + gap
  }

  const margin = 4
  x = clamp(x, margin, viewport.width - tip.width - margin)
  y = clamp(y, margin, viewport.height - tip.height - margin)
  return { side, x, y }
}
