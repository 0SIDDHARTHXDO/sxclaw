// Custody Frame (PRD 3.6, signature element 5). The coloured border and corner brackets
// that appear around the app window ("window" variant) and around each controlled display
// ("screen" variant) while SXCLAW — or the user — holds computer custody. It is the most
// literal expression of the Brackets motif (§5.4): the frame "closes in".
//
// Appear (full motion): four corner brackets scale 0.6 → 1 anchored at their corners over
// 220 ms with spring.snappy; then the edges draw from each corner toward the midpoints
// (scaleX/scaleY 0 → 1, origin at the corner) over 280 ms with ease.enter. Removal runs the
// same sequence in reverse at 0.66×. On hand-back the frame tints seal-400 and fades over
// 600 ms (the "Action completed" transient). Access-denied shows red brackets only for
// 1.2 s. Reduced motion (6.11): the frame appears with a flat 120 ms fade and is never
// removed while custody persists — custody must stay visible.
import { useEffect, useRef, useState } from 'react'
import {
  CUSTODY_BRACKET_MS,
  CUSTODY_DENIED_MS,
  CUSTODY_EDGE_MS,
  CUSTODY_REDUCED_FADE_MS,
  CUSTODY_SEAL_FADE_MS,
  custodyCompletedVisual,
  custodyFrameVisual,
  custodyRemoveMs,
  type CustodyFrameVisual,
  type CustodyState,
} from './custodyModel'
import { useReducedMotion } from '../motion/useMotionMode'

export interface CustodyFrameProps {
  state: CustodyState
  /** "window" = app-window inset frame; "screen" = per-display overlay frame. */
  variant?: 'window' | 'screen'
  /** Tone for the removal fade when custody is released cleanly (default seal, 3.6). */
  releaseTone?: 'seal' | 'plain'
  className?: string
}

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const
const SIDES = ['top', 'right', 'bottom', 'left'] as const

const APPEAR_MS = CUSTODY_BRACKET_MS + CUSTODY_EDGE_MS
const REMOVE_MS = custodyRemoveMs(APPEAR_MS)

type Phase = 'in' | 'hold' | 'out'

export function CustodyFrame({ state, variant = 'window', releaseTone = 'seal', className }: CustodyFrameProps): React.JSX.Element | null {
  const reduced = useReducedMotion()
  const visual = custodyFrameVisual(state)
  const [mounted, setMounted] = useState(visual.visible)
  const [phase, setPhase] = useState<Phase>('in')
  // The visual shown while removing (seal-tinted hand-back) is frozen so it survives the
  // state having already flipped to a frameless value.
  const releaseVisual = useRef<CustodyFrameVisual>(visual)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const prevVisible = useRef(visual.visible)

  useEffect(() => {
    const clear = (): void => {
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
    // After the appear sequence completes the frame rests in "hold", where the awaiting-
    // approval brackets are free to breathe (they can't while the scale-in owns `animation`).
    const toHold = (): void => {
      if (!reduced) timers.current.push(setTimeout(() => setPhase('hold'), APPEAR_MS))
    }
    const nowVisible = visual.visible
    if (nowVisible && !prevVisible.current) {
      clear()
      releaseVisual.current = visual
      setMounted(true)
      setPhase('in')
      toHold()
      // Denied is a transient: after 1.2 s it removes itself.
      if (visual.transient) {
        const out = reduced ? CUSTODY_REDUCED_FADE_MS : REMOVE_MS
        timers.current.push(setTimeout(() => setPhase('out'), CUSTODY_DENIED_MS))
        timers.current.push(setTimeout(() => setMounted(false), CUSTODY_DENIED_MS + out))
      }
    } else if (nowVisible) {
      // Live state change between framed states: keep mounted, refresh the frozen visual.
      clear()
      releaseVisual.current = visual
      setPhase('in')
      toHold()
    } else if (!nowVisible && prevVisible.current) {
      // Custody released. Reduced motion never removes a persistent frame (6.11), but the
      // clean hand-back is itself a transient completion cue, so we always play it.
      clear()
      releaseVisual.current = releaseTone === 'seal' ? custodyCompletedVisual() : releaseVisual.current
      setPhase('out')
      const fade = reduced ? CUSTODY_REDUCED_FADE_MS : releaseTone === 'seal' ? CUSTODY_SEAL_FADE_MS : REMOVE_MS
      timers.current.push(setTimeout(() => setMounted(false), fade))
    }
    prevVisible.current = nowVisible
    return clear
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, reduced])

  if (!mounted) return null

  const v = phase === 'out' ? releaseVisual.current : visual
  const stroke = variant === 'screen' ? v.screenStroke : v.windowStroke
  const opacity = variant === 'screen' ? v.screenOpacity : v.windowOpacity
  const bracketLen = variant === 'screen' ? 28 : 16
  const bracketThick = variant === 'screen' ? 3 : 2

  const style = {
    '--custody-edge': v.edgeColor,
    '--custody-bracket': v.bracketColor,
    '--custody-edge-w': `${stroke}px`,
    '--custody-edge-o': opacity,
    '--custody-bracket-len': `${bracketLen}px`,
    '--custody-bracket-w': `${bracketThick}px`,
    '--custody-bracket-ms': `${CUSTODY_BRACKET_MS}ms`,
    '--custody-edge-ms': `${CUSTODY_EDGE_MS}ms`,
    '--custody-edge-delay': `${CUSTODY_BRACKET_MS}ms`,
    '--custody-remove-ms': `${releaseTone === 'seal' ? CUSTODY_SEAL_FADE_MS : REMOVE_MS}ms`,
  } as React.CSSProperties & Record<string, string | number>

  const cls = [
    'custody-frame',
    `custody-frame-${variant}`,
    `custody-frame-release-${releaseTone}`,
    v.dashed ? 'is-dashed' : '',
    v.breathe ? 'is-breathe' : '',
    v.bracketsOnly ? 'is-brackets-only' : '',
    reduced ? 'is-reduced' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={cls} data-phase={reduced ? 'in' : phase} style={style} aria-hidden>
      {!v.bracketsOnly &&
        SIDES.map((side) => (
          <div key={side} className={`custody-frame-edge custody-frame-edge-${side}`}>
            <span className="custody-frame-edge-half custody-frame-edge-half-a" />
            <span className="custody-frame-edge-half custody-frame-edge-half-b" />
          </div>
        ))}
      {CORNERS.map((c) => (
        <span key={c} className={`custody-frame-bracket custody-frame-bracket-${c}`} />
      ))}
    </div>
  )
}
