// Shared interaction rules for every primitive (PRD 13.1). This module is the pure,
// DOM-free source of truth for the numbers and state decisions the 13.x components
// share, so the rules ("hit targets never below 24 px", "disabled uses aria-disabled
// not the attribute", "loading is a 3-tick travelling segment, never a spinner") are
// stated once and tested once. The components import these and render them; the CSS
// (primitives.css) carries the state layers and focus ring from 5.7.

/** Button heights (13.2): s 24, m 28, l 32, xl 40. */
export const BUTTON_SIZE = { s: 24, m: 28, l: 32, xl: 40 } as const
export type ButtonSize = keyof typeof BUTTON_SIZE

/** Icon-button boxes (13.3): xs 20, s 24, m 28, l 32. */
export const ICON_BUTTON_SIZE = { xs: 20, s: 24, m: 28, l: 32 } as const
export type IconButtonSize = keyof typeof ICON_BUTTON_SIZE

/** Field heights (13.4): m 32 default, s 28, xs 24. */
export const FIELD_SIZE = { xs: 24, s: 28, m: 32 } as const
export type FieldSize = keyof typeof FIELD_SIZE

/** Minimum pointer hit target in px (13.1): "hit targets never below 24 px". */
export const MIN_HIT_TARGET = 24

/**
 * Extra padding (px, each side) an element of the given rendered size needs so its
 * pointer/touch hit area reaches MIN_HIT_TARGET. A 20 px icon button therefore gets
 * a 2 px transparent slop ring on every side; anything already ≥ 24 gets none.
 */
export function hitSlop(renderedPx: number): number {
  if (!Number.isFinite(renderedPx) || renderedPx >= MIN_HIT_TARGET) return 0
  return Math.max(0, (MIN_HIT_TARGET - renderedPx) / 2)
}

/**
 * The disabled contract (13.1): SXCLAW disables with `aria-disabled`, never the bare
 * `disabled` attribute, so the control keeps focus and can still surface a tooltip
 * reason. This returns the props a disabled (or loading) control must spread.
 */
export function disabledProps(disabled: boolean): {
  'aria-disabled'?: true
  'data-disabled'?: ''
  tabIndex?: -1
} {
  return disabled ? { 'aria-disabled': true, 'data-disabled': '', tabIndex: -1 } : {}
}

/**
 * Loading affordance (13.1): actions in flight show a 3-tick travelling segment, never
 * a spinner. The segment of `segment` filled ticks travels across `total` ticks; this
 * returns the lit tick indices for a given step, wrapping so it loops seamlessly.
 */
export function travellingSegment(total: number, segment: number, step: number): number[] {
  const n = Math.max(1, Math.floor(total))
  const seg = Math.max(1, Math.min(Math.floor(segment), n))
  const head = ((Math.floor(step) % n) + n) % n
  const lit: number[] = []
  for (let i = 0; i < seg; i++) lit.push((head + i) % n)
  return lit.sort((a, b) => a - b)
}
