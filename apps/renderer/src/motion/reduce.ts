// reduce(variant): convert any motion variant to its reduced-motion form (PRD 6.11).
// All translate/scale/blur movement becomes a 120 ms opacity cross-fade; springs
// become the same 120 ms fade; nothing that carries state is removed. Opacity-only
// keeps entrances/exits legible without moving anything.
import { ease } from './motion'

const REDUCED_MS = 120

type MotionProps = Record<string, unknown>
interface Variant {
  initial?: MotionProps
  animate?: MotionProps
  exit?: MotionProps
  [key: string]: unknown
}

const REDUCED_TRANSITION = { duration: REDUCED_MS / 1000, ease: ease.standard } as const

/** Keep only opacity from a variant state; drop x/y/scale/rotate/filter/transition. */
function opacityOnly(state: MotionProps | undefined, opacity: number): MotionProps {
  const resolved = typeof state?.opacity === 'number' ? state.opacity : opacity
  return { opacity: resolved }
}

/**
 * Reduce a variant to a 120 ms opacity cross-fade. An absent phase stays absent so
 * a variant that only defines `exit` (e.g. routeOut) still only defines `exit`.
 */
export function reduce(variant: Variant): Variant {
  const out: Variant = {}
  if (variant.initial !== undefined) out.initial = opacityOnly(variant.initial, 0)
  if (variant.animate !== undefined) {
    out.animate = { ...opacityOnly(variant.animate, 1), transition: REDUCED_TRANSITION }
  }
  if (variant.exit !== undefined) {
    out.exit = { ...opacityOnly(variant.exit, 0), transition: REDUCED_TRANSITION }
  }
  return out
}

/** Pick the full or reduced variant for a given mode. */
export function forMode(variant: Variant, mode: 'full' | 'reduced'): Variant {
  return mode === 'reduced' ? reduce(variant) : variant
}

/** Milliseconds a reduced-motion cross-fade takes (for CSS transitions). */
export const reducedMotionMs = REDUCED_MS
