// Strike Reticle (PRD 3.3, place 3 of 3). Drawn by the Custody overlay at the point an
// action commits on screen: three 70° arcs at radius 22 px collapse to radius 9 px while
// rotating +30° and fading to 0 over 420 ms (ease.enter), and a 3 px dot marks the exact
// point for 600 ms. For a typing commit the arcs are replaced by a 2 px line that draws
// left→right under the target field over 200 ms. volt normally, amber for destructive or
// outbound actions (they passed an approval). Tier C and reduced motion (7.3 / 6.11) show
// only the dot, no arcs and no line. The collapse/draw/fade timing lives in aperture.css;
// this component owns geometry and the short-lived spark list so rapid commits never cut
// each other short. It is a decorative overlay: pointer-events: none, aria-hidden.
//
// Coordinates (x, y, field) are in px relative to this overlay's own positioned box, so a
// parent gives it a positioned container sized to the surface it decorates and passes the
// commit point in that space.
import { useEffect, useRef, useState } from 'react'
import { arcPath } from './coreGeometry'
import type { StrikeTone } from './strikeController'
import { useReducedMotion } from '../motion/useMotionMode'

export interface StrikeFieldBounds {
  x: number
  y: number
  width: number
}

export interface StrikeReticleProps {
  /** Change to fire one reticle at the current point. 0 or an unchanged value does nothing. */
  trigger: number
  /** Commit point in px within this overlay's box. */
  x: number
  y: number
  /** volt for ordinary commits, amber for destructive/outbound ones (3.3). */
  tone?: StrikeTone
  /** Typing commit: draw a line under this field box instead of the collapsing arcs. */
  field?: StrikeFieldBounds
  /** Tier C reduces the reticle to the dot only (7.3). */
  tier?: 'A' | 'B' | 'C'
  className?: string
}

const DOT_MS = 600
const LINE_MS = 200
// Three 70° arcs at radius 22 in a 48-unit box (centre 24,24), 120° apart. The collapse
// to radius 9 is a uniform scale of the whole SVG (9/22 ≈ 0.409), applied in CSS.
const RETICLE_ARCS = [-90, 30, 150].map((c) => arcPath(c, 70, 22))

interface Spark {
  id: number
  x: number
  y: number
  tone: StrikeTone
  dotOnly: boolean
  field?: StrikeFieldBounds
}

function toneColor(tone: StrikeTone): string {
  return tone === 'amber' ? 'var(--amber-400)' : 'var(--volt-400)'
}

export function StrikeReticle({ trigger, x, y, tone = 'volt', field, tier = 'A', className }: StrikeReticleProps): React.JSX.Element {
  const reduced = useReducedMotion()
  const [sparks, setSparks] = useState<Spark[]>([])
  const idRef = useRef(0)
  const lastTrigger = useRef(trigger)

  useEffect(() => {
    if (trigger === lastTrigger.current) return
    lastTrigger.current = trigger
    if (trigger <= 0) return
    const dotOnly = reduced || tier === 'C'
    const id = ++idRef.current
    const spark: Spark = { id, x, y, tone, dotOnly, ...(field ? { field } : {}) }
    setSparks((list) => [...list, spark])
    const life = (field && !dotOnly ? LINE_MS : DOT_MS) + 60
    const timer = setTimeout(() => setSparks((list) => list.filter((s) => s.id !== id)), life)
    return () => clearTimeout(timer)
  }, [trigger])

  return (
    <div className={`strike-reticle${className ? ` ${className}` : ''}`} aria-hidden>
      {sparks.map((s) => {
        const color = toneColor(s.tone)
        if (s.field && !s.dotOnly) {
          return <span key={s.id} className="strike-reticle-line" style={{ left: s.field.x, top: s.field.y, width: s.field.width, background: color }} />
        }
        return (
          <div key={s.id} className="strike-reticle-spark" style={{ left: s.x, top: s.y }}>
            {!s.dotOnly && (
              <svg className="strike-reticle-arcs" width={48} height={48} viewBox="0 0 48 48" fill="none" style={{ color }}>
                {RETICLE_ARCS.map((d, i) => (
                  <path key={i} d={d} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
                ))}
              </svg>
            )}
            <span className="strike-reticle-dot" style={{ background: color }} />
          </div>
        )
      })}
    </div>
  )
}
