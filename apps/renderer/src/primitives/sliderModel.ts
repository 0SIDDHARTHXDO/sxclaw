// Slider model (PRD 13.31). Pure, DOM-free arithmetic the slider relies on: clamping and
// snapping to the step, the value↔percent mapping, keyboard steps (arrows, Page Up/Down by
// 10, Home/End), the value under a pointer, and the tick positions for a stepped slider.
// Slider.tsx owns the DOM (track, thumb, halo, drag, the editable mono value field).

export interface SliderRange {
  min: number
  max: number
  step: number
}

export function clampToRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/** Snap to the nearest step counted from `min` (no-op when step ≤ 0). */
export function snapToStep(value: number, min: number, step: number): number {
  if (!(step > 0)) return value
  return min + Math.round((value - min) / step) * step
}

/** Clamp into range then snap to the step (and clamp again so a snap can't overshoot max). */
export function normalizeSliderValue(value: number, min: number, max: number, step: number): number {
  return clampToRange(snapToStep(clampToRange(value, min, max), min, step), min, max)
}

/** Fraction 0–100 of the value along the track (0 when the range is degenerate). */
export function sliderPercent(value: number, min: number, max: number): number {
  if (max <= min) return 0
  return clampToRange(((value - min) / (max - min)) * 100, 0, 100)
}

/**
 * The value a key maps to (13.31): arrows step by one, Page Up/Down by ten, Home/End jump to
 * the ends. Returns null for a key the slider doesn't handle (so the caller can ignore it).
 */
export function sliderKeyToValue(key: string, current: number, range: SliderRange): number | null {
  const { min, max, step } = range
  const s = step > 0 ? step : 1
  let next: number
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      next = current + s
      break
    case 'ArrowLeft':
    case 'ArrowDown':
      next = current - s
      break
    case 'PageUp':
      next = current + s * 10
      break
    case 'PageDown':
      next = current - s * 10
      break
    case 'Home':
      next = min
      break
    case 'End':
      next = max
      break
    default:
      return null
  }
  return normalizeSliderValue(next, min, max, step)
}

/** The value under a pointer at `clientX`, given the track's left edge and width. */
export function valueFromPointer(clientX: number, rect: { left: number; width: number }, range: SliderRange): number {
  if (!(rect.width > 0)) return range.min
  const fraction = clampToRange((clientX - rect.left) / rect.width, 0, 1)
  return normalizeSliderValue(range.min + fraction * (range.max - range.min), range.min, range.max, range.step)
}

/** Tick percents (0–100) at each step boundary of a stepped slider; [] when too many to draw. */
export function sliderTicks(min: number, max: number, step: number, maxTicks = 64): number[] {
  if (!(step > 0) || max <= min) return []
  const count = Math.round((max - min) / step)
  if (count < 1 || count > maxTicks) return []
  const out: number[] = []
  for (let i = 0; i <= count; i++) out.push(sliderPercent(min + i * step, min, max))
  return out
}
