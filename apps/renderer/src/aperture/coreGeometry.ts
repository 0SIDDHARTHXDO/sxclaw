// Core geometry (PRD 3.2). Pure math: given a size token it produces the tick
// segments, aperture-arc paths, pupil and optional custody ring at the 48-unit
// reference viewBox (centre 24,24). The Core component renders this SVG at the target
// pixel size; rotation/radius animation is applied as group transforms by the
// component, so this module stays static and fully testable with no DOM.
//
// Angle convention: SVG degrees — 0 deg points +x (3 o'clock), positive is clockwise
// (screen y is down). So 12 o'clock is -90 deg. This matches the PRD's arc centres
// (-90 top, 30 lower-right, 150 lower-left) directly.

export type CoreSize = 'xl' | 'l' | 'm' | 's'

export const CORE_PX: Record<CoreSize, number> = { xl: 72, l: 48, m: 28, s: 16 }

/** Reference viewBox side; every size scales from this. */
export const CORE_VIEWBOX = 48
const CENTER = CORE_VIEWBOX / 2 // 24

// Arc stroke widths are specified in rendered pixels per size (3.2); tick stroke is
// 1.25 px at the reference. We keep them optically constant by dividing by the scale.
const ARC_STROKE_PX: Record<CoreSize, number> = { xl: 3, l: 2.25, m: 1.75, s: 1.5 }
const TICK_STROKE_PX = 1.25

const TICK_COUNT = 48
const TICK_STEP_DEG = 360 / TICK_COUNT // 7.5
const MINOR_INNER = 19.5
const MAJOR_INNER = 18.5
const TICK_OUTER = 22.5

const ARC_RADIUS = 12.5
const ARC_SPAN_DEG = 84
const ARC_CENTERS_DEG = [-90, 30, 150] as const
const PUPIL_RADIUS = 2.25

const CUSTODY_RADIUS = 23.5
const CUSTODY_GAP_CENTERS_DEG = [45, 135, 225, 315] as const
const CUSTODY_GAP_DEG = 10

function round(n: number): number {
  return Math.round(n * 1e4) / 1e4
}

/** A point on a circle of radius r at SVG-degree angle `deg`, centred at (24,24). */
export function polar(r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180
  return { x: round(CENTER + r * Math.cos(rad)), y: round(CENTER + r * Math.sin(rad)) }
}

/** SVG path for a circular arc centred at `centerDeg`, spanning `spanDeg`, radius `r`. */
export function arcPath(centerDeg: number, spanDeg: number, r: number): string {
  const start = polar(r, centerDeg - spanDeg / 2)
  const end = polar(r, centerDeg + spanDeg / 2)
  const largeArc = Math.abs(spanDeg) > 180 ? 1 : 0
  const sweep = spanDeg >= 0 ? 1 : 0 // clockwise for a positive span
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x} ${end.y}`
}

export interface TickSegment {
  /** Tick index 0..47, starting at 12 o'clock, clockwise. */
  index: number
  major: boolean
  x1: number
  y1: number
  x2: number
  y2: number
}

/** The tick segment for index `i` (0 at 12 o'clock, clockwise). */
export function tickSegment(i: number): TickSegment {
  const deg = -90 + i * TICK_STEP_DEG
  const major = i % 12 === 0
  const inner = polar(major ? MAJOR_INNER : MINOR_INNER, deg)
  const outer = polar(TICK_OUTER, deg)
  return { index: i, major, x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y }
}

export interface CoreGeometry {
  size: CoreSize
  px: number
  viewBox: number
  scale: number
  /** Tick segments to draw; empty at the `s` size (a faint ring is drawn instead). */
  ticks: TickSegment[]
  /** True at `s`: draw a 1 px ring at 20% opacity in place of ticks. */
  ringInsteadOfTicks: boolean
  ringRadius: number
  /** The three aperture arcs at rest. */
  arcs: { centerDeg: number; path: string }[]
  arcCentersDeg: readonly number[]
  arcRadius: number
  arcSpanDeg: number
  pupil: { cx: number; cy: number; r: number }
  /** The custody ring as four arc segments (drawn only while SXCLAW has custody). */
  custodyArcs: string[]
  custodyRadius: number
  /** Stroke widths in user units so they render at the PRD's per-size pixel values. */
  tickStroke: number
  arcStroke: number
  custodyStroke: number
}

/** Which tick indices a size draws: 48 for xl/l, every other (24) for m, none for s. */
function tickIndicesFor(size: CoreSize): number[] {
  if (size === 's') return []
  const out: number[] = []
  const step = size === 'm' ? 2 : 1
  for (let i = 0; i < TICK_COUNT; i += step) out.push(i)
  return out
}

/** Build the full static geometry for a Core size. */
export function coreGeometry(size: CoreSize): CoreGeometry {
  const px = CORE_PX[size]
  const scale = px / CORE_VIEWBOX
  const ticks = tickIndicesFor(size).map(tickSegment)
  const custodyArcs = CUSTODY_GAP_CENTERS_DEG.map((gapStart, idx) => {
    const gapEnd = CUSTODY_GAP_CENTERS_DEG[(idx + 1) % CUSTODY_GAP_CENTERS_DEG.length] as number
    const from = gapStart + CUSTODY_GAP_DEG / 2
    const rawTo = gapEnd - CUSTODY_GAP_DEG / 2
    const to = rawTo <= from ? rawTo + 360 : rawTo // wrap the last segment past 360
    return arcPath((from + to) / 2, to - from, CUSTODY_RADIUS)
  })
  return {
    size,
    px,
    viewBox: CORE_VIEWBOX,
    scale,
    ticks,
    ringInsteadOfTicks: size === 's',
    ringRadius: (MINOR_INNER + TICK_OUTER) / 2,
    arcs: ARC_CENTERS_DEG.map((centerDeg) => ({ centerDeg, path: arcPath(centerDeg, ARC_SPAN_DEG, ARC_RADIUS) })),
    arcCentersDeg: ARC_CENTERS_DEG,
    arcRadius: ARC_RADIUS,
    arcSpanDeg: ARC_SPAN_DEG,
    pupil: { cx: CENTER, cy: CENTER, r: PUPIL_RADIUS },
    custodyArcs,
    custodyRadius: CUSTODY_RADIUS,
    tickStroke: round(TICK_STROKE_PX / scale),
    arcStroke: round(ARC_STROKE_PX[size] / scale),
    custodyStroke: round(1 / scale),
  }
}
