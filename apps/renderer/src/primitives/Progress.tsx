// Progress (PRD 13.20). SXCLAW never uses a generic rounded progress bar. Three forms:
//   - Tick bar: 12 / 24 / 48 discrete ticks that fill one at a time. Filled colour tracks
//     state (running volt-500, complete seal-400 settling to text.tertiary after 1.2 s,
//     paused neutral-300); on failure the tick where it failed turns red-400. A >8-tick
//     jump fills in a single 140 ms fade instead of the staggered 80/20 ms cascade.
//     Indeterminate: a 3-tick segment travels across every 900 ms (interaction.travellingSegment).
//   - Hairline: 1 px tall, full width, volt-500. Determinate = scaleX from the left;
//     indeterminate = a 30 %-wide segment translateX every 1.2 s, ease.inOut (pure CSS).
//   - Dial: 16 / 20 px, 2 px stroke, track line.default, fill arc volt-500 drawn with
//     stroke-dashoffset from 12 o'clock; indeterminate = a quarter arc spinning.
// Every form is role="progressbar" with aria-valuenow/min/max, or aria-valuetext in words.
import { useEffect, useRef, useState } from 'react'
import { travellingSegment } from './interaction'
import { clampFraction, filledTicks, dialArc } from './progressModel'
import { useReducedMotion } from '../motion/useMotionMode'
import { frames } from '../motion/raf'

export type ProgressState = 'running' | 'complete' | 'paused' | 'failed'
export type ProgressType = 'ticks' | 'hairline' | 'dial'
export type TickCount = 12 | 24 | 48
export type DialSize = 16 | 20

export interface ProgressProps {
  type?: ProgressType
  /** Current value in [0, max]. Ignored when `indeterminate`. */
  value?: number
  max?: number
  /** Tick-bar resolution. Default 24. */
  ticks?: TickCount
  /** Dial diameter in px. Default 20. */
  size?: DialSize
  indeterminate?: boolean
  state?: ProgressState
  /** Tick index (0-based) that failed; only meaningful with state="failed". */
  failedAt?: number
  /** Spoken progress ("Step 3 of 6"); becomes aria-valuetext and overrides aria-valuenow. */
  label?: string
  className?: string
}

const INDETERMINATE_PERIOD = 900 // ms for one full tick-segment traversal

export function Progress(props: ProgressProps): React.JSX.Element {
  const {
    type = 'hairline',
    value = 0,
    max = 100,
    ticks = 24,
    size = 20,
    indeterminate = false,
    state = 'running',
    failedAt,
    label,
    className,
  } = props

  const fraction = clampFraction(value, max)
  const reduced = useReducedMotion()

  const aria: React.AriaAttributes & { role: 'progressbar' } = indeterminate
    ? { role: 'progressbar' }
    : label != null
      ? { role: 'progressbar', 'aria-valuetext': label, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value }
      : { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value }

  const cls = `ap-progress ap-progress--${type} is-${state}${indeterminate ? ' is-indeterminate' : ''}${className ? ` ${className}` : ''}`

  if (type === 'hairline') {
    return (
      <div {...aria} className={cls} aria-label={label ?? undefined}>
        {indeterminate ? (
          <div className="ap-hairline-seg" />
        ) : (
          <div className="ap-hairline-fill" style={{ transform: `scaleX(${fraction})` }} />
        )}
      </div>
    )
  }

  if (type === 'dial') {
    return <Dial {...props} aria={aria} fraction={fraction} reduced={reduced} />
  }

  return <TickBar {...props} aria={aria} fraction={fraction} reduced={reduced} ticksResolved={ticks} stateResolved={state} />
}

interface InternalProps {
  aria: React.AriaAttributes & { role: 'progressbar' }
  fraction: number
  reduced: boolean
}

function Dial(props: ProgressProps & InternalProps): React.JSX.Element {
  const { size = 20, value = 0, max = 100, indeterminate, state = 'running', label, className, aria, reduced } = props
  const stroke = 2
  const { r, circumference, dashoffset } = dialArc(size, stroke, value, max)
  const c = size / 2
  const cls = `ap-progress ap-progress--dial is-${state}${indeterminate ? ' is-indeterminate' : ''}${className ? ` ${className}` : ''}${reduced ? ' is-reduced' : ''}`
  return (
    <div {...aria} className={cls} aria-label={label ?? undefined} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ap-dial-track" cx={c} cy={c} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ap-dial-fill"
          cx={c}
          cy={c}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={indeterminate ? circumference * 0.75 : dashoffset}
          transform={`rotate(-90 ${c} ${c})`}
        />
      </svg>
    </div>
  )
}

function TickBar(
  props: ProgressProps & InternalProps & { ticksResolved: TickCount; stateResolved: ProgressState },
): React.JSX.Element {
  const { fraction, indeterminate, failedAt, label, className, aria, reduced, ticksResolved, stateResolved } = props
  const total = ticksResolved
  const filled = filledTicks(props.value ?? 0, props.max ?? 100, total)

  // Staggered fill: track how many ticks were filled last render. A small advance cascades
  // (each new tick fades in 80 ms, 20 ms apart); a jump of >8 ticks fades as one 140 ms block.
  const prevFilled = useRef(0)
  const jumped = filled - prevFilled.current > 8
  useEffect(() => {
    prevFilled.current = filled
  }, [filled])

  // Indeterminate: advance a 3-tick travelling segment across the bar every 900 ms.
  const [head, setHead] = useState(0)
  useEffect(() => {
    if (!indeterminate || reduced) return
    let elapsed = 0
    const unsub = frames.subscribe((_now, dt) => {
      elapsed += dt * 1000
      setHead(Math.floor((elapsed / INDETERMINATE_PERIOD) * total) % total)
    })
    return () => unsub()
  }, [indeterminate, reduced, total])
  const lit = indeterminate ? new Set(reduced ? travellingSegment(total, 3, 0) : travellingSegment(total, 3, head)) : null

  const cls = `ap-progress ap-progress--ticks is-${stateResolved}${indeterminate ? ' is-indeterminate' : ''}${jumped ? ' is-jump' : ''}${className ? ` ${className}` : ''} ap-ticks--${total}`

  return (
    <div {...aria} className={cls} aria-label={label ?? undefined}>
      {Array.from({ length: total }, (_, i) => {
        const isFilled = indeterminate ? lit!.has(i) : i < filled
        const isFailedTick = stateResolved === 'failed' && failedAt === i
        const tickCls = `ap-tick${isFilled ? ' is-filled' : ''}${isFailedTick ? ' is-failed' : ''}`
        // Stagger the fade-in per tick unless the whole bar jumped at once.
        const style = !indeterminate && isFilled && !jumped ? { transitionDelay: `${Math.max(0, i - prevFilled.current) * 20}ms` } : undefined
        return <span key={i} className={tickCls} style={style} aria-hidden="true" />
      })}
    </div>
  )
}
