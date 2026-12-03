// Radio group model (PRD §13.31). Pure + DOM-free: the one decision the RadioGroup keyboard
// needs — the WAI-ARIA radiogroup arrow navigation. ArrowDown/ArrowRight move to the next
// enabled option, ArrowUp/ArrowLeft to the previous, wrapping around the ends; disabled
// options are excluded by the caller (which passes only the enabled values in order), so they
// are naturally skipped. Keeps Radio.tsx a thin router, matching the resolver split used across
// the other primitives (menuModel, tabsModel, sliderModel).

/** Arrow keys that advance the selection (§13.31): down or right. */
export const RADIO_NEXT_KEYS: readonly string[] = ['ArrowDown', 'ArrowRight']
/** Arrow keys that retreat the selection (§13.31): up or left. */
export const RADIO_PREV_KEYS: readonly string[] = ['ArrowUp', 'ArrowLeft']

/** Where a radiogroup arrow key lands: the value to select + focus, or null when nothing is navigable. */
export interface RadioGroupKeyResult {
  value: string | null
}

/**
 * Resolve a radiogroup arrow keydown to the next value (§13.31). `enabled` is the group's
 * enabled option values in order (disabled ones pre-filtered out, so they are skipped);
 * navigation wraps around the ends, and if `current` is not among the enabled values it lands
 * on the first. Returns null for any non-arrow key (the caller leaves it to the browser); for an
 * arrow key it returns the next value, or `{ value: null }` when there is nothing to move to, so
 * the caller can still preventDefault the arrow while making no selection.
 */
export function radioGroupKeyDecision(
  key: string, current: string, enabled: readonly string[],
): RadioGroupKeyResult | null {
  const isNext = RADIO_NEXT_KEYS.includes(key)
  const isPrev = RADIO_PREV_KEYS.includes(key)
  if (!isNext && !isPrev) return null
  if (enabled.length === 0) return { value: null }
  const cur = enabled.indexOf(current)
  const dir = isNext ? 1 : -1
  const nextIdx = cur < 0 ? 0 : (cur + dir + enabled.length) % enabled.length
  return { value: enabled[nextIdx] ?? null }
}
