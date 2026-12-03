// SXCLAW Aperture motion tokens. Durations in seconds (Motion library convention).
// Source of truth: PRD section 6.12. The token block below is copied verbatim; the
// helpers at the end adapt these tokens to this app's CSS-driven animation approach
// (durations in ms, cubic-bezier strings) without changing any value.
export const duration = {
  instant: 0, micro: 0.08, fast: 0.14, normal: 0.22,
  moderate: 0.32, slow: 0.48, cinematic: 0.78, ambient: 0.9,
} as const

export const ease = {
  standard: [0.2, 0, 0, 1],
  enter: [0.05, 0.7, 0.1, 1],
  exit: [0.3, 0, 0.8, 0.15],
  inOut: [0.65, 0, 0.35, 1],
  linear: [0, 0, 1, 1],
} as const

export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 40, mass: 1 },
  smooth: { type: 'spring', stiffness: 300, damping: 34, mass: 1 },
  soft: { type: 'spring', stiffness: 180, damping: 26, mass: 1 },
  firm: { type: 'spring', stiffness: 700, damping: 30, mass: 1 },
  strike: { type: 'spring', stiffness: 1100, damping: 24, mass: 0.7 },
  layout: { type: 'spring', stiffness: 420, damping: 42, mass: 1 },
} as const

export const shift = { xs: 2, s: 4, m: 8, l: 16, xl: 24 } as const
export const scale = { press: 0.97, pop: 0.96, modal: 0.98, lift: 1.02 } as const
export const stagger = { step: 0.024, maxItems: 8 } as const
export const exitFactor = 0.66

// Reusable variants (shape mirrors the Motion library; consumed by reduce() and by
// the CSS-driven animators in this app).
export const variants = {
  routeIn: { initial: { opacity: 0, y: shift.m }, animate: { opacity: 1, y: 0, transition: { duration: duration.normal, ease: ease.enter, delay: 0.06 } } },
  routeOut: { exit: { opacity: 0, y: -shift.s, transition: { duration: duration.fast, ease: ease.exit } } },
  pop: { initial: { opacity: 0, scale: scale.pop }, animate: { opacity: 1, scale: 1, transition: spring.snappy }, exit: { opacity: 0, scale: 0.98, transition: { duration: duration.fast, ease: ease.exit } } },
  modal: { initial: { opacity: 0, scale: scale.modal, y: shift.m, filter: 'blur(6px)' }, animate: { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)', transition: spring.snappy }, exit: { opacity: 0, scale: 0.99, transition: { duration: duration.fast, ease: ease.exit } } },
  toast: { initial: { opacity: 0, y: shift.l, filter: 'blur(6px)' }, animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: spring.snappy }, exit: { opacity: 0, x: shift.xl, transition: { duration: duration.fast, ease: ease.exit } } },
  panelRight: { initial: { opacity: 0, x: shift.xl }, animate: { opacity: 1, x: 0, transition: spring.smooth }, exit: { opacity: 0, x: shift.l, transition: { duration: 0.16, ease: ease.exit } } },
  rowInsert: { initial: { opacity: 0, y: shift.s }, animate: { opacity: 1, y: 0, transition: { duration: 0.18, ease: ease.enter } } },
} as const

// Motion mode: "full" or "reduced". Reads the OS setting and the user's override.
// useMotionMode() lives in ./useMotionMode.ts and returns MotionMode.
// Components call reduce(variant) (./reduce.ts) to convert any variant to a 120 ms
// opacity-only version.
export type MotionMode = 'full' | 'reduced'

export type DurationToken = keyof typeof duration
export type EaseToken = keyof typeof ease
export type SpringToken = keyof typeof spring
export type SpringSpec = (typeof spring)[SpringToken]

// --- CSS adapters (this app animates with CSS/rAF, not the Motion library) --------

/** A duration token as integer milliseconds, for CSS `transition`/`animation`. */
export function ms(token: DurationToken): number {
  return Math.round(duration[token] * 1000)
}

/** An easing token as a CSS `cubic-bezier(...)` (or `linear`) string. */
export function cssEase(token: EaseToken): string {
  const [a, b, c, d] = ease[token]
  if (a === 0 && b === 0 && c === 1 && d === 1) return 'linear'
  return `cubic-bezier(${a}, ${b}, ${c}, ${d})`
}

/** Exit duration is 0.66x the matching entrance (motion principle 6.1.3). */
export function exitMs(entranceMs: number): number {
  return Math.round(entranceMs * exitFactor)
}
