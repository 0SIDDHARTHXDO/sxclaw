// Progress model (PRD 13.20). SXCLAW never uses a generic rounded bar; progress is a
// tick bar, a 1 px hairline, or a dial. These pure helpers hold the arithmetic worth
// testing on its own: the clamped completion fraction, how many ticks are filled, and
// the dial's stroke-dashoffset geometry. The indeterminate 3-tick segment reuses
// interaction.travellingSegment. Progress.tsx renders these; this module is DOM-free.

/** Completion fraction in [0, 1]; 0 for a non-positive max or a non-finite value. */
export function clampFraction(value: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value / max))
}

/** How many of `ticks` are filled at the given value (nearest tick). */
export function filledTicks(value: number, max: number, ticks: number): number {
  return Math.round(clampFraction(value, max) * ticks)
}

export interface DialArc {
  /** Radius of the stroked circle (inset by half the stroke so it never clips). */
  r: number
  circumference: number
  /** stroke-dashoffset for the fill arc, drawn from 12 o'clock. */
  dashoffset: number
}

/** Geometry for the dial fill arc: dash the full circumference, offset by the remainder. */
export function dialArc(size: number, stroke: number, value: number, max: number): DialArc {
  const r = (size - stroke) / 2
  const circumference = 2 * Math.PI * r
  const dashoffset = circumference * (1 - clampFraction(value, max))
  return { r, circumference, dashoffset }
}
