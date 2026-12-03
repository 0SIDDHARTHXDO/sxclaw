// Core state model (PRD 3.2 states + 6.8 machine). Pure, DOM-free, per-frame.
// coreFrame(state, tSec, progress) returns the exact visual for one frame: every
// tick's opacity+colour (indexed 0..47 around the ring, 0 at 12 o'clock clockwise),
// the arc group's rotation/span/per-arc radius/colour, the pupil, whether pause bars
// replace the pupil, the s-size ring colour, and whether the state keeps a loop
// running. Core.tsx applies these imperatively on the shared frame scheduler; it
// never lets parents animate the parts directly (6.8).

export type AgentState =
  | 'idle' | 'ready' | 'thinking' | 'executing' | 'waiting'
  | 'completed' | 'error' | 'paused' | 'stopped' | 'offline'

const TICK_COUNT = 48
const ARC_RADIUS = 12.5

// Colour tokens (5.2/5.13). Kept as CSS var refs so the whole ring re-themes for free.
const C = {
  neutral: 'var(--neutral-400)', neutral300: 'var(--neutral-300)',
  volt200: 'var(--volt-200)', volt300: 'var(--volt-300)',
  volt400: 'var(--volt-400)', volt500: 'var(--volt-500)',
  iris300: 'var(--iris-300)', iris400: 'var(--iris-400)',
  amber300: 'var(--amber-300)', amber400: 'var(--amber-400)',
  seal300: 'var(--seal-300)', seal400: 'var(--seal-400)',
  red400: 'var(--red-400)', white: '#FFFFFF',
} as const

export interface TickVisual { opacity: number; color: string }
export interface ArcVisual {
  rotationDeg: number
  spanDeg: number
  color: string
  opacity: number
  radiusScales: [number, number, number]
}
export interface PupilVisual { shown: boolean; radius: number; color: string; opacity: number }
export interface CoreFrame {
  /** Length 48, indexed by tick index (0 at 12 o'clock, clockwise). */
  ticks: TickVisual[]
  arc: ArcVisual
  pupil: PupilVisual
  pauseBars: boolean
  /** Colour+opacity for the faint ring drawn instead of ticks at the s size. */
  ring: TickVisual
  loops: boolean
}

const LOOPING: ReadonlySet<AgentState> = new Set(['thinking', 'executing', 'waiting'])
export function isLoopingState(s: AgentState): boolean {
  return LOOPING.has(s)
}

/** Accent colour that represents a state (s-size ring, State Light, external dots). */
export function stateAccent(s: AgentState): string {
  switch (s) {
    case 'ready': return C.volt400
    case 'thinking': return C.iris400
    case 'executing': return C.volt500
    case 'waiting': return C.amber400
    case 'completed': return C.seal400
    case 'error': return C.red400
    case 'paused': return C.neutral300
    default: return C.neutral
  }
}

function sine01(tSec: number, periodSec: number, phaseDeg = 0): number {
  const phase = (phaseDeg * Math.PI) / 180
  return 0.5 + 0.5 * Math.sin((2 * Math.PI * tSec) / periodSec + phase)
}
function osc(tSec: number, periodSec: number, lo: number, hi: number, phaseDeg = 0): number {
  return lo + (hi - lo) * sine01(tSec, periodSec, phaseDeg)
}

/** Signed circular distance (ticks) from index i to a possibly fractional head. */
function ringDelta(i: number, head: number): number {
  let d = ((((i - head) % TICK_COUNT) + TICK_COUNT) % TICK_COUNT)
  if (d > TICK_COUNT / 2) d -= TICK_COUNT
  return d
}

// Thinking wave opacity profile: 1.0/0.70/0.45/0.25 at offset 0/1/2/3 from the head,
// base 0.18 beyond. Linearly interpolated so the wave slides continuously.
const WAVE = [1.0, 0.7, 0.45, 0.25] as const
const WAVE_BASE = 0.18
function waveOpacity(absDelta: number): number {
  if (absDelta >= 4) return WAVE_BASE
  if (absDelta >= 3) return WAVE[3]! + (WAVE_BASE - WAVE[3]!) * (absDelta - 3)
  const lo = Math.floor(absDelta)
  const f = absDelta - lo
  return WAVE[lo]! + (WAVE[lo + 1]! - WAVE[lo]!) * f
}

function uniformTicks(opacity: number, color: string): TickVisual[] {
  return Array.from({ length: TICK_COUNT }, () => ({ opacity, color }))
}

/** The full per-frame visual model for a state at time `tSec` with run `progress`. */
export function coreFrame(state: AgentState, tSec: number, progress = 0): CoreFrame {
  const head = Math.max(0, Math.min(TICK_COUNT - 1, Math.floor(progress * TICK_COUNT)))
  const ring: TickVisual = { opacity: 0.2, color: stateAccent(state) }
  const restArc: ArcVisual = { rotationDeg: 0, spanDeg: 84, color: C.neutral, opacity: 0.55, radiusScales: [1, 1, 1] }
  const noPupil: PupilVisual = { shown: false, radius: 2.25, color: C.neutral, opacity: 0 }
  const base = { pauseBars: false, ring } as const

  switch (state) {
    case 'ready': {
      const arc: ArcVisual = { rotationDeg: 15, spanDeg: 84, color: C.volt400, opacity: 1, radiusScales: [0.92, 0.92, 0.92] }
      return { ...base, ticks: uniformTicks(0.45, C.volt300), arc, pupil: { shown: true, radius: 2.25, color: C.volt300, opacity: 1 }, loops: false }
    }
    case 'thinking': {
      const waveHead = ((tSec / 1.8) * TICK_COUNT) % TICK_COUNT
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) => ({
        opacity: waveOpacity(Math.abs(ringDelta(i, waveHead))),
        color: C.iris400,
      }))
      const rotationDeg = ((tSec / 3.2) * 360) % 360
      const radiusScales = [0, 120, 240].map(
        (ph) => (ARC_RADIUS + 0.75 * Math.sin((2 * Math.PI * tSec) / 1.6 + (ph * Math.PI) / 180)) / ARC_RADIUS,
      ) as [number, number, number]
      const arc: ArcVisual = { rotationDeg, spanDeg: 84, color: C.iris400, opacity: 1, radiusScales }
      return { ...base, ticks, arc, pupil: { shown: true, radius: 2.25, color: C.iris300, opacity: osc(tSec, 1.6, 0.6, 1) }, loops: true }
    }
    case 'executing': {
      const pulse = osc(tSec, 1.0, 0.4, 1)
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) => {
        if (i < head) return { opacity: 1, color: C.volt500 }
        if (i === head) return { opacity: pulse, color: C.volt500 }
        return { opacity: 0.18, color: C.volt500 }
      })
      const arc: ArcVisual = { rotationDeg: ((tSec / 12) * 360) % 360, spanDeg: 84, color: C.volt400, opacity: 1, radiusScales: [1, 1, 1] }
      return { ...base, ticks, arc, pupil: { shown: true, radius: 2.25, color: C.volt200, opacity: 1 }, loops: true }
    }
    case 'waiting': {
      const gap = new Set([46, 47, 0, 1, 2]) // 5-tick aperture opens at 12 o'clock
      const border = new Set([45, 3])
      const breathe = osc(tSec, 1.4, 0.5, 1)
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) => {
        if (gap.has(i)) return { opacity: 0, color: C.amber400 }
        if (border.has(i)) return { opacity: breathe, color: C.amber400 }
        return { opacity: 0.4, color: C.amber400 }
      })
      const arc: ArcVisual = { rotationDeg: -60, spanDeg: 84, color: C.amber400, opacity: 1, radiusScales: [1.08, 1.08, 1.08] }
      return { ...base, ticks, arc, pupil: { shown: true, radius: 2.25, color: C.amber300, opacity: 1 }, loops: true }
    }
    case 'completed':
      return {
        ...base,
        ticks: uniformTicks(0.55, C.seal400),
        arc: { rotationDeg: 0, spanDeg: 120, color: C.seal400, opacity: 0.95, radiusScales: [1, 1, 1] },
        pupil: { shown: false, radius: 2.25, color: C.seal300, opacity: 0 },
        loops: false,
      }
    case 'error': {
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) =>
        Math.abs(ringDelta(i, head)) <= 2 ? { opacity: 1, color: C.red400 } : { opacity: 0.14, color: C.neutral },
      )
      const arc: ArcVisual = { rotationDeg: -6, spanDeg: 84, color: C.red400, opacity: 0.8, radiusScales: [0.88, 0.88, 0.88] }
      return { ...base, ticks, arc, pupil: noPupil, loops: false }
    }
    case 'paused': {
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) => (i <= head ? { opacity: 0.5, color: C.volt500 } : { opacity: 0.09, color: C.volt500 }))
      return { ...base, ticks, arc: { rotationDeg: 0, spanDeg: 84, color: C.neutral300, opacity: 0.6, radiusScales: [1, 1, 1] }, pupil: noPupil, pauseBars: true, loops: false }
    }
    case 'stopped':
      return { ...base, ticks: uniformTicks(0, C.neutral), arc: restArc, pupil: noPupil, loops: false }
    case 'offline': {
      const ticks = Array.from({ length: TICK_COUNT }, (_, i) => ({ opacity: i % 2 === 0 ? 0.22 : 0, color: C.neutral }))
      return { ...base, ticks, arc: { rotationDeg: 0, spanDeg: 84, color: C.neutral, opacity: 0.35, radiusScales: [1, 1, 1] }, pupil: noPupil, loops: false }
    }
    case 'idle':
    default:
      return { ...base, ticks: uniformTicks(0.22, C.neutral), arc: restArc, pupil: noPupil, loops: false }
  }
}

