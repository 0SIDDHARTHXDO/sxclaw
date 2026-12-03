// State dot and status indicator (PRD 13.19). Rendered wherever the Core would be
// under 16 px (rule in 3.2) and in dense rows and chips. The SHAPE carries the state
// (colour is never alone), so each state draws a different glyph on an 8 px grid (6 px
// inside chips). Colour cross-fades over 220 ms with the shape change (6.10); only the
// Executing dot loops, its outer ring pulsing on a shared 1.2 s CSS animation.
import { stateDotSpec, type DotShape } from './stateDotShape'
import type { AgentState } from './coreState'

export interface StateDotProps {
  state: AgentState
  /** Glyph box in px. 8 by default; 6 inside chips (13.19). */
  size?: number
  /** Accessible label. When omitted the dot is decorative. */
  label?: string
  className?: string
}

// The 8 px reference geometry (centre 4,4). Scaled to `size` by the viewBox.
const C = 4
const arc = (deg: number, r: number): [number, number] => [
  Math.round((C + r * Math.cos((deg * Math.PI) / 180)) * 1000) / 1000,
  Math.round((C + r * Math.sin((deg * Math.PI) / 180)) * 1000) / 1000,
]
/** A ring drawn as an arc from `startDeg` clockwise by `sweepDeg` (leaves the gap). */
function ringGapPath(startDeg: number, sweepDeg: number, r: number): string {
  const [x1, y1] = arc(startDeg, r)
  const [x2, y2] = arc(startDeg + sweepDeg, r)
  const large = sweepDeg > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
}

function shapeChildren(shape: DotShape, color: string): React.JSX.Element {
  switch (shape) {
    case 'ring':
      return <circle cx={C} cy={C} r={2.5} fill="none" stroke={color} strokeWidth={1.5} />
    case 'dot':
      return <circle cx={C} cy={C} r={2.5} fill={color} />
    case 'dot-ring':
      return (
        <>
          <circle cx={C} cy={C} r={2} fill={color} />
          <circle cx={C} cy={C} r={3.5} fill="none" stroke={color} strokeWidth={1} />
        </>
      )
    case 'dot-pulse':
      return (
        <>
          <circle cx={C} cy={C} r={2} fill={color} />
          <circle className="state-dot-pulse" cx={C} cy={C} r={3.5} fill="none" stroke={color} strokeWidth={1} />
        </>
      )
    case 'ring-gap':
      // Ring with a 90° gap centred at the top (12 o'clock = -90°): draw the other 270°.
      return <path d={ringGapPath(-45, 270, 2.75)} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
    case 'check':
      return <path d="M 1.6 4.2 L 3.3 6 L 6.4 2.1" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    case 'cross':
      return (
        <>
          <path d="M 2 2 L 6 6" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
          <path d="M 6 2 L 2 6" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" />
        </>
      )
    case 'bars':
      return (
        <>
          <rect x={2.25} y={1} width={1.5} height={6} rx={0.5} fill={color} />
          <rect x={4.25} y={1} width={1.5} height={6} rx={0.5} fill={color} />
        </>
      )
    case 'square':
      return <rect x={1} y={1} width={6} height={6} rx={0.75} fill={color} />
  }
}

export function StateDot({ state, size = 8, label, className }: StateDotProps): React.JSX.Element {
  const spec = stateDotSpec(state)
  const aria = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  return (
    <svg
      className={`state-dot${className ? ` ${className}` : ''}`}
      data-state={state}
      width={size}
      height={size}
      viewBox="0 0 8 8"
      fill="none"
      {...aria}
    >
      {shapeChildren(spec.shape, spec.color)}
    </svg>
  )
}

// The 300-step text colour for each state's Status pill (13.19: "text in that ramp's
// 300 step"). Kept here because the state tokens themselves point at the 400/500 step.
const PILL_TEXT: Record<AgentState, string> = {
  idle: 'var(--neutral-300)',
  ready: 'var(--volt-300)',
  thinking: 'var(--iris-300)',
  executing: 'var(--volt-300)',
  waiting: 'var(--amber-300)',
  completed: 'var(--seal-300)',
  error: 'var(--red-300)',
  paused: 'var(--neutral-300)',
  stopped: 'var(--neutral-300)',
  offline: 'var(--neutral-300)',
}

export interface StatusPillProps {
  state: AgentState
  /** The label, already localised (e.g. "Running", "Needs you"). */
  children: React.ReactNode
  className?: string
}

/** Status pill (13.19): 20 px tall, radius.full, a 6 px state dot, fill in the state
 * colour at 12%, text in that ramp's 300 step. */
export function StatusPill({ state, children, className }: StatusPillProps): React.JSX.Element {
  const spec = stateDotSpec(state)
  return (
    <span
      className={`status-pill${className ? ` ${className}` : ''}`}
      data-state={state}
      style={{ backgroundColor: `color-mix(in srgb, ${spec.color} 12%, transparent)`, color: PILL_TEXT[state] }}
    >
      <StateDot state={state} size={6} />
      <span className="status-pill-label">{children}</span>
    </span>
  )
}
