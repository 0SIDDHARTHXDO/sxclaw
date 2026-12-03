// Wake Ripple (PRD 3.5). A one-time wave through the background dot lattice when the
// agent wakes (Idle/Ready → Thinking, first Thinking → Executing). A 140 px-wide ring
// band expands from the Core's centre to the farthest Stage corner over 780 ms with
// ease.enter; dots inside the band brighten to 16 % in the new state's colour, edges
// falling off softly. It never loops and fires at most once per 10 s (the gate lives
// in ./wakeRippleGate.ts; the parent bumps `trigger` when it passes). This is the Tier B
// implementation: a bright lattice layer masked to a moving annulus (Tier A's WebGL2
// shader is §7.3 work; Tier C shows no ripple). Reduced motion suppresses it (6.11).
import { useEffect, useRef, useState } from 'react'
import { stateAccent, type AgentState } from './coreState'
import { useReducedMotion } from '../motion/useMotionMode'

export interface WakeRippleProps {
  /** Increment to fire one ripple. The parent gates this with canFireRipple (3.5). */
  trigger: number
  /** Drives the ripple colour. */
  state: AgentState
  /** Ripple origin (the Core centre) in px within the Stage; defaults to the centre. */
  originX?: number
  originY?: number
  tier?: 'A' | 'B' | 'C'
  className?: string
}

const RIPPLE_MS = 780

function farthestCorner(w: number, h: number, x: number, y: number): number {
  const corners: [number, number][] = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ]
  return Math.max(...corners.map(([cx, cy]) => Math.hypot(cx - x, cy - y)))
}

export function WakeRipple({ trigger, state, originX, originY, tier = 'A', className }: WakeRippleProps): React.JSX.Element | null {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement | null>(null)
  const dims = useRef({ w: 0, h: 0, x: 0, y: 0, maxR: 0 })
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (trigger <= 0 || reduced || tier === 'C') return
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = originX ?? rect.width / 2
    const y = originY ?? rect.height / 2
    dims.current = { w: rect.width, h: rect.height, x, y, maxR: farthestCorner(rect.width, rect.height, x, y) }
    setRunning(true)
    const id = setTimeout(() => setRunning(false), RIPPLE_MS + 60)
    return () => clearTimeout(id)
  }, [trigger, reduced, tier, originX, originY])

  if (reduced || tier === 'C') return null

  const { x, y, maxR } = dims.current
  const style: React.CSSProperties & Record<string, string | number> = {
    color: stateAccent(state),
    '--wake-x': `${x}px`,
    '--wake-y': `${y}px`,
    '--wake-r': running ? `${maxR}px` : '0px',
    opacity: running ? 0.16 : 0,
  }

  return <div ref={ref} className={`wake-ripple${className ? ` ${className}` : ''}`} data-running={running} style={style} aria-hidden />
}
