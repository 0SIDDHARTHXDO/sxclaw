/**
 * Panel-size normalization for resizable shell surfaces.
 *
 * Every draggable surface in the app — the right panel, the CODE sidebar, the
 * bottom dock, the AI dock — turns a resize request (a live drag delta, or a
 * width restored from persisted preferences) into a stored dimension the same
 * way: round to a whole pixel, then hold it inside that surface's own
 * [min, max] bounds. That shape was duplicated at four call sites; defining it
 * once (RULE E) keeps the contract in a single place and makes the bounds
 * testable in isolation.
 *
 * It also closes a latent hazard the inline form carried: a non-finite request
 * — an `NaN` from a subtraction against an undefined start coordinate, or an
 * `Infinity` — flows straight through `Math.round(Math.min(max, Math.max(min,
 * x)))` (for `NaN` the result is `NaN`), and persisting that dimension
 * collapses the layout on the next launch. Here any non-finite request
 * normalizes to `min` — the smallest valid size — so a bad request can never
 * corrupt the stored layout.
 */

/**
 * Clamp a requested panel dimension to an integer pixel size within its bounds.
 *
 * For finite input this is exactly `Math.round(Math.min(max, Math.max(min,
 * requested)))` — the value is clamped into `[min, max]`, then rounded (order
 * is irrelevant when the bounds are integers, which every real surface uses).
 * A non-finite request (`NaN`, `±Infinity`) returns `min`.
 *
 * @param requested the raw requested size in pixels (may be fractional)
 * @param min the smallest size the surface may shrink to
 * @param max the largest size the surface may grow to
 * @returns an integer pixel size; for finite input, within `[min, max]`
 */
export function clampPanelSize(requested: number, min: number, max: number): number {
  if (!Number.isFinite(requested)) return min
  return Math.round(Math.min(max, Math.max(min, requested)))
}
