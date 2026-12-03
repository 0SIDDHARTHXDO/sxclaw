// Strike-on-Core model (PRD 3.3, place 1 of 3). Pure, DOM-free math for the kick the
// three aperture arcs make when SXCLAW commits an action: they translate outward 2.5 px
// and rotate +9° driven by spring.strike (the spring itself lives in the component; this
// module only maps a spring amplitude 0..1 to the arc offset), and the head tick flashes
// to white at 90% opacity and decays back to its state colour over 260 ms with ease.exit.
// Core.tsx applies these on the shared frame scheduler; keeping the curve here makes the
// 260 ms decay directly testable without a DOM or a running rAF clock.
import { ease } from '../motion/motion'

/** Peak radial translation of the arcs, in reference-viewBox units (2.5 px at 48 px). */
export const STRIKE_ARC_RADIAL = 2.5
/** Peak rotation of the arc group, in degrees. */
export const STRIKE_ARC_ROTATION = 9
/** The spring target returns to rest after this long, so the arcs snap out and settle. */
export const STRIKE_HOLD_MS = 90
/** The head-tick white flash decays over this long. */
export const STRIKE_FLASH_MS = 260

export interface StrikeArcOffset {
  /** Extra radius added to every arc (reference-viewBox units). */
  radial: number
  /** Extra rotation added to the arc group (degrees). */
  rotation: number
}

/**
 * Arc offset for a spring amplitude (0 at rest, 1 at the target, may overshoot >1 while
 * the underdamped spring rings — that overshoot is the intended snap).
 */
export function strikeArcOffset(amp: number): StrikeArcOffset {
  return { radial: amp * STRIKE_ARC_RADIAL, rotation: amp * STRIKE_ARC_ROTATION }
}

/**
 * A CSS cubic-bezier timing function as a JS mapping x∈[0,1] → y. Control points are
 * (0,0),(p1x,p1y),(p2x,p2y),(1,1). Solves x→t by Newton–Raphson with a bisection
 * fallback, matching how browsers evaluate `cubic-bezier(...)`.
 */
export function cubicBezier(p1x: number, p1y: number, p2x: number, p2y: number): (x: number) => number {
  const cx = 3 * p1x
  const bx = 3 * (p2x - p1x) - cx
  const ax = 1 - cx - bx
  const cy = 3 * p1y
  const by = 3 * (p2y - p1y) - cy
  const ay = 1 - cy - by
  const sampleX = (t: number): number => ((ax * t + bx) * t + cx) * t
  const sampleY = (t: number): number => ((ay * t + by) * t + cy) * t
  const sampleDX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx
  const solveT = (x: number): number => {
    let t = x
    for (let i = 0; i < 8; i++) {
      const xt = sampleX(t) - x
      if (Math.abs(xt) < 1e-6) return t
      const d = sampleDX(t)
      if (Math.abs(d) < 1e-6) break
      t -= xt / d
    }
    let lo = 0
    let hi = 1
    t = x
    while (hi - lo > 1e-7) {
      const xt = sampleX(t)
      if (Math.abs(xt - x) < 1e-6) break
      if (x > xt) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return t
  }
  return (x: number): number => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    return sampleY(solveT(x))
  }
}

const exitCurve = cubicBezier(ease.exit[0], ease.exit[1], ease.exit[2], ease.exit[3])

/**
 * Head-tick white-flash fraction at `elapsedMs` since the Strike fired: 1 at t=0 (full
 * white) decaying to 0 by 260 ms along ease.exit. The component blends the tick's colour
 * `mix(white f, stateColour)` and its opacity `stateOpacity + (0.9 − stateOpacity)·f`.
 */
export function headFlash(elapsedMs: number): number {
  const p = Math.max(0, Math.min(1, elapsedMs / STRIKE_FLASH_MS))
  return 1 - exitCurve(p)
}
