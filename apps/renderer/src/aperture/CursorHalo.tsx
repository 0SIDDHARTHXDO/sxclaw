// Agent cursor halo (PRD 3.6). While SXCLAW moves the real cursor, the overlay draws a
// 28 px ring around it in volt-500 at 60% with three 4 px aperture arcs inside. The halo
// follows the target with spring.smooth interpolation so it never jitters. It lives in the
// per-display overlay window, which is excluded from the agent's own screen captures (§7.7)
// so the agent never sees its own decorations. Reduced motion (6.11): the spring is dropped
// and the halo snaps to the cursor — it stays visible (it carries custody), it just doesn't
// interpolate. Tier C also drops the arcs to a plain ring.
import { useEffect, useRef } from 'react'
import { HALO_RING_COLOR, HALO_RING_OPACITY, HALO_RING_PX } from './custodyModel'
import { SpringValue } from '../motion/spring'
import { useReducedMotion } from '../motion/useMotionMode'

export interface CursorHaloProps {
  /** Target cursor position in px within the halo's positioned parent. */
  x: number
  y: number
  /** Whether the agent currently controls the cursor (halo is shown only while true). */
  active: boolean
  tier?: 'A' | 'B' | 'C'
  className?: string
}

const R = HALO_RING_PX / 2 // 14 — halo SVG is 28×28, centre 14,14
const ARC_R = 5
const ARC_SPAN = 70
const ARC_CENTERS = [-90, 30, 150]

function haloArc(centerDeg: number): string {
  const a = ((centerDeg - ARC_SPAN / 2) * Math.PI) / 180
  const b = ((centerDeg + ARC_SPAN / 2) * Math.PI) / 180
  const x1 = (R + ARC_R * Math.cos(a)).toFixed(3)
  const y1 = (R + ARC_R * Math.sin(a)).toFixed(3)
  const x2 = (R + ARC_R * Math.cos(b)).toFixed(3)
  const y2 = (R + ARC_R * Math.sin(b)).toFixed(3)
  return `M ${x1} ${y1} A ${ARC_R} ${ARC_R} 0 0 1 ${x2} ${y2}`
}

export function CursorHalo({ x, y, active, tier = 'A', className }: CursorHaloProps): React.JSX.Element | null {
  const reduced = useReducedMotion()
  const wrap = useRef<HTMLDivElement | null>(null)
  const sx = useRef<SpringValue | null>(null)
  const sy = useRef<SpringValue | null>(null)
  const wasActive = useRef(false)
  const target = useRef({ x, y })
  target.current = { x, y }

  // Position imperatively (per-frame under full motion; once per change under reduced) so
  // the cursor halo never triggers a React re-render on the hot path.
  useEffect(() => {
    if (!active) {
      wasActive.current = false
      return
    }
    const place = (px: number, py: number): void => {
      const el = wrap.current
      if (el) el.style.transform = `translate3d(${px - R}px, ${py - R}px, 0)`
    }
    // Lazy-init the springs and, on (re)activation, jump straight to the cursor.
    if (!sx.current) sx.current = new SpringValue(x, 'smooth')
    if (!sy.current) sy.current = new SpringValue(y, 'smooth')
    if (!wasActive.current) {
      sx.current.jump(x)
      sy.current.jump(y)
      wasActive.current = true
    }
    if (reduced) {
      sx.current.jump(x)
      sy.current.jump(y)
      place(x, y)
      return
    }
    sx.current.set(x)
    sy.current.set(y)
    let unsub = (): void => {}
    let cancelled = false
    void import('../motion/raf').then(({ frames }) => {
      if (cancelled) return
      unsub = frames.subscribe((_now, dt) => {
        const mx = sx.current!.tick(dt)
        const my = sy.current!.tick(dt)
        place(sx.current!.value, sy.current!.value)
        if (!mx && !my) unsub() // settled — stop until the next target change
      })
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [x, y, active, reduced])

  if (!active) return null

  const ring = tier === 'C' ? null : ARC_CENTERS.map((c) => <path key={c} d={haloArc(c)} fill="none" stroke={HALO_RING_COLOR} strokeWidth={1.5} strokeLinecap="round" />)

  return (
    <div ref={wrap} className={`cursor-halo${className ? ` ${className}` : ''}`} style={{ transform: `translate3d(${x - R}px, ${y - R}px, 0)` }} aria-hidden>
      <svg width={HALO_RING_PX} height={HALO_RING_PX} viewBox={`0 0 ${HALO_RING_PX} ${HALO_RING_PX}`} fill="none" style={{ opacity: HALO_RING_OPACITY }}>
        <circle cx={R} cy={R} r={R - 1.5} fill="none" stroke={HALO_RING_COLOR} strokeWidth={2} />
        {ring}
      </svg>
    </div>
  )
}
