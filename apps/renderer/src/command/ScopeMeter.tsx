// Scope Meter (PRD §13.6). 16 discrete ticks that show a task's estimated size before launch,
// plus a trailing "About 8 steps, 5 to 15 min" label. Renders straight from the pure
// scopeMeterModel: unlit line.default, lit text.secondary, the last lit tick volt-500 when
// the task takes computer custody, and one appended amber-400 tick when an approval is
// expected. Estimating shows a 3-tick segment travelling left-to-right, one pass per 900 ms.
// role="img" with the full tooltip as aria-label; changes are not announced live.
import { useEffect, useRef, useState } from 'react'
import { travellingSegment } from '../primitives/interaction'
import { frames } from '../motion/raf'
import { useReducedMotion } from '../motion/useMotionMode'
import {
  scopeMeterModel,
  scopeMeterLabel,
  estimateAriaLabel,
  SCOPE_TICK_COUNT,
  type Estimate,
} from './estimateModel'

export interface ScopeMeterProps {
  /** The estimate to visualise; null renders an empty (all-unlit) meter. */
  estimate: Estimate | null
  /** True while a fresh estimate is being computed — shows the travelling segment. */
  estimating?: boolean
  /** Hide the trailing text label (below 1280 px the tooltip still carries it, §13.6). */
  compact?: boolean
  className?: string
}

const ESTIMATING_PERIOD = 900 // ms per travelling-segment pass (§13.6 Estimating)

export function ScopeMeter(props: ScopeMeterProps): React.JSX.Element {
  const { estimate, estimating = false, compact = false, className } = props
  const reduced = useReducedMotion()

  // Travelling 3-tick segment while estimating (frozen at the left when motion is reduced).
  const [head, setHead] = useState(0)
  useEffect(() => {
    if (!estimating || reduced) return
    let elapsed = 0
    const unsub = frames.subscribe((_now, dt) => {
      elapsed += dt * 1000
      setHead(Math.floor((elapsed / ESTIMATING_PERIOD) * SCOPE_TICK_COUNT) % SCOPE_TICK_COUNT)
    })
    return () => unsub()
  }, [estimating, reduced])
  const model = scopeMeterModel(estimate)
  const litCount = model.ticks.filter((t) => t.lit).length

  // Ticks change one at a time toward the new count, 20 ms apart, each fading over 80 ms (§13.6).
  const prevLit = useRef(0)
  useEffect(() => {
    prevLit.current = litCount
  }, [litCount])

  const travelling = estimating
    ? new Set(travellingSegment(SCOPE_TICK_COUNT, 3, reduced ? 0 : head))
    : null

  const ariaLabel = estimate
    ? estimateAriaLabel(estimate)
    : estimating
      ? 'Estimating task size'
      : 'No estimate yet'

  const cls = `ap-scope${estimating ? ' is-estimating' : ''}${compact ? ' is-compact' : ''}${
    className ? ` ${className}` : ''
  }`

  return (
    <div className={cls} role="img" aria-label={ariaLabel}>
      <div className="ap-scope-track" aria-hidden="true">
        {renderTicks(model, litCount, travelling, prevLit.current)}
      </div>
      {!compact && estimate ? <span className="ap-scope-label">{scopeMeterLabel(estimate)}</span> : null}
    </div>
  )
}
/* @APPEND-SCOPEMETER-2 */

/** Build the ordered tick spans: lit run (with the computer tick), the appended ask tick, then unlit. */
function renderTicks(
  model: ReturnType<typeof scopeMeterModel>,
  litCount: number,
  travelling: Set<number> | null,
  prevLit: number,
): React.JSX.Element[] {
  if (travelling) {
    return model.ticks.map((t) => (
      <span
        key={`e${t.index}`}
        className={`ap-scope-tick${travelling.has(t.index) ? ' is-travelling' : ''}`}
      />
    ))
  }

  const out: React.JSX.Element[] = []
  for (let i = 0; i < litCount; i++) {
    const computer = model.ticks[i]?.computer ?? false
    // Stagger only the ticks that are newly lit since the last estimate (20 ms apart).
    const delay = i >= prevLit ? (i - prevLit) * 20 : 0
    out.push(
      <span
        key={`t${i}`}
        className={`ap-scope-tick is-lit${computer ? ' is-computer' : ''}`}
        {...(delay > 0 ? { style: { transitionDelay: `${delay}ms` } } : {})}
      />,
    )
  }
  if (model.askTick) out.push(<span key="ask" className="ap-scope-tick is-ask" />)
  for (let i = litCount; i < model.ticks.length; i++) {
    out.push(<span key={`u${i}`} className="ap-scope-tick" />)
  }
  return out
}
