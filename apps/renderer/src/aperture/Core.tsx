// The Core (PRD 3.2 + 6.8): one circular instrument that shows agent state
// everywhere, replacing every spinner and status dot. It is driven by a single
// `state` plus `progress` (0..1) and `custody` (boolean) and owns its animation
// clock — parents never animate its parts directly. Looping states subscribe to the
// shared frame scheduler and update tick/arc/pupil attributes imperatively (no React
// re-render per frame); non-looping states set one static configuration and let CSS
// cross-fade the change. Reduced motion shows the static configuration with no loop.
//
// The Core is also place 1 of 3 of the Strike (3.3): change `strikeNonce` on each
// committed action and the three arcs kick outward 2.5 px and +9° on spring.strike
// while the head tick flashes white and settles over 260 ms. Reduced motion never
// moves the Core on a Strike (6.11) — the Strike Mark carries the signal instead.
import { useEffect, useMemo, useRef } from 'react'
import { arcPath, coreGeometry, type CoreSize } from './coreGeometry'
import { coreFrame, isLoopingState, type AgentState, type CoreFrame } from './coreState'
import { STRIKE_FLASH_MS, STRIKE_HOLD_MS, headFlash, strikeArcOffset } from './coreStrike'
import { SpringValue } from '../motion/spring'
import { useMotionMode } from '../motion/useMotionMode'

export interface CoreProps {
  state: AgentState
  /** Run progress 0..1 (drives the Executing dial, Error/Paused head). */
  progress?: number
  /** Draw the custody ring (SXCLAW has computer custody). */
  custody?: boolean
  size?: CoreSize
  /** Accessible label. When omitted the Core is decorative (state is announced live). */
  label?: string
  /**
   * Strike-on-Core (3.3). Change this value (e.g. increment on each `action.committed`)
   * to fire one Strike kick. Ignored in reduced motion, where the Core never moves.
   */
  strikeNonce?: number
  className?: string
}

const TICK_COUNT = 48
const r3 = (n: number): string => String(Math.round(n * 1000) / 1000)
const headIndex = (progress: number): number => Math.max(0, Math.min(TICK_COUNT - 1, Math.floor(progress * TICK_COUNT)))

export function Core({ state, progress = 0, custody = false, size = 'l', label, strikeNonce, className }: CoreProps): React.JSX.Element {
  const geo = useMemo(() => coreGeometry(size), [size])
  const mode = useMotionMode()
  const tickRefs = useRef<(SVGLineElement | null)[]>([])
  const arcRefs = useRef<(SVGPathElement | null)[]>([])
  const ringRef = useRef<SVGCircleElement | null>(null)
  const pupilRef = useRef<SVGCircleElement | null>(null)
  const pauseRef = useRef<SVGGElement | null>(null)
  const tSecRef = useRef(0)

  // Strike-on-Core state (imperative; never triggers a React re-render). The spring
  // drives the arc kick; two clocks time the target release (90 ms) and head flash
  // (260 ms). `fire` is (re)bound by the loop effect so the nonce effect can trigger it.
  const springRef = useRef<SpringValue | null>(null)
  if (!springRef.current) springRef.current = new SpringValue(0, 'strike')
  const strikeAmp = useRef(0)
  const strikeFlash = useRef(0)
  const strikeHoldMs = useRef(0)
  const strikeFlashMs = useRef(0)
  const strikeActive = useRef(false)
  const fire = useRef<() => void>(() => {})

  useEffect(() => {
    const sv = springRef.current
    if (!sv) return
    const head = headIndex(progress)
    let subscribed = false
    let unsub = (): void => {}

    const render = (): void => {
      const frame: CoreFrame = coreFrame(state, tSecRef.current, progress)
      const off = strikeArcOffset(strikeAmp.current)
      const flash = strikeFlash.current
      geo.ticks.forEach((seg, pos) => {
        const el = tickRefs.current[pos]
        const tv = frame.ticks[seg.index]
        if (!el || !tv) return
        if (flash > 0 && seg.index === head) {
          el.setAttribute('stroke', `color-mix(in srgb, #FFFFFF ${r3(flash * 100)}%, ${tv.color})`)
          el.setAttribute('opacity', r3(tv.opacity + (0.9 - tv.opacity) * flash))
        } else {
          el.setAttribute('stroke', tv.color)
          el.setAttribute('opacity', r3(tv.opacity))
        }
      })
      if (ringRef.current) {
        ringRef.current.setAttribute('stroke', frame.ring.color)
        ringRef.current.setAttribute('opacity', r3(frame.ring.opacity))
      }
      arcRefs.current.forEach((el, k) => {
        if (!el) return
        const center = (geo.arcCentersDeg[k] ?? 0) + frame.arc.rotationDeg + off.rotation
        const radius = geo.arcRadius * (frame.arc.radiusScales[k] ?? 1) + off.radial
        el.setAttribute('d', arcPath(center, frame.arc.spanDeg, radius))
        el.setAttribute('stroke', frame.arc.color)
        el.setAttribute('opacity', r3(frame.arc.opacity))
      })
      if (pupilRef.current) {
        const showPupil = frame.pupil.shown && !frame.pauseBars
        pupilRef.current.style.display = showPupil ? '' : 'none'
        if (showPupil) {
          pupilRef.current.setAttribute('fill', frame.pupil.color)
          pupilRef.current.setAttribute('opacity', r3(frame.pupil.opacity))
        }
      }
      if (pauseRef.current) pauseRef.current.style.display = frame.pauseBars ? '' : 'none'
    }

    const stop = (): void => {
      if (!subscribed) return
      subscribed = false
      unsub()
    }

    const step = (_now: number, dt: number): void => {
      if (isLoopingState(state)) tSecRef.current += dt
      if (strikeActive.current) {
        strikeHoldMs.current += dt * 1000
        strikeFlashMs.current += dt * 1000
        if (strikeHoldMs.current >= STRIKE_HOLD_MS) sv.set(0)
        const moving = sv.tick(dt)
        strikeAmp.current = sv.value
        strikeFlash.current = headFlash(strikeFlashMs.current)
        if (!moving && strikeHoldMs.current >= STRIKE_HOLD_MS && strikeFlashMs.current >= STRIKE_FLASH_MS) {
          strikeActive.current = false
          strikeAmp.current = 0
          strikeFlash.current = 0
          sv.jump(0)
        }
      }
      render()
      if (!isLoopingState(state) && !strikeActive.current) stop()
    }

    const start = (): void => {
      if (subscribed || mode === 'reduced') return
      subscribed = true
      // Import lazily so the scheduler is never touched in a non-DOM test env.
      void import('../motion/raf').then(({ frames }) => {
        if (!subscribed) return
        unsub = frames.subscribe(step)
      })
    }

    fire.current = (): void => {
      if (mode === 'reduced') return
      sv.set(1)
      strikeHoldMs.current = 0
      strikeFlashMs.current = 0
      strikeActive.current = true
      start()
    }

    render()
    // Run the loop while the state loops, or while a Strike is still mid-flight across
    // a state/progress change (the refs above survive the effect re-run).
    if ((isLoopingState(state) && mode !== 'reduced') || strikeActive.current) start()

    return () => {
      fire.current = (): void => {}
      stop()
    }
  }, [state, progress, custody, mode, geo])

  // Fire a Strike when the nonce changes (but never on mount).
  const lastNonce = useRef(strikeNonce)
  useEffect(() => {
    if (strikeNonce === undefined || strikeNonce === lastNonce.current) return
    lastNonce.current = strikeNonce
    fire.current()
  }, [strikeNonce])

  const px = geo.px
  const aria = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }

  return (
    <span className={`aperture-core${className ? ` ${className}` : ''}`} data-state={state} data-looping={String(isLoopingState(state))} style={{ width: px, height: px }}>
      <svg width={px} height={px} viewBox={`0 0 ${geo.viewBox} ${geo.viewBox}`} fill="none" {...aria}>
        {custody &&
          geo.custodyArcs.map((d, i) => (
            <path key={`c${i}`} className="core-custody" d={d} stroke="var(--custody-agent)" strokeWidth={geo.custodyStroke} strokeLinecap="round" pathLength={100} opacity={0.85} />
          ))}
        <g className="core-ticks">
          {geo.ringInsteadOfTicks ? (
            <circle ref={ringRef} cx={24} cy={24} r={geo.ringRadius} stroke="var(--neutral-400)" strokeWidth={geo.tickStroke} opacity={0.2} />
          ) : (
            geo.ticks.map((seg, pos) => (
              <line
                key={seg.index}
                ref={(el) => {
                  tickRefs.current[pos] = el
                }}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke="var(--neutral-400)"
                strokeWidth={geo.tickStroke}
                strokeLinecap="round"
                opacity={0.22}
              />
            ))
          )}
        </g>
        <g className="core-arcs">
          {geo.arcs.map((a, k) => (
            <path
              key={a.centerDeg}
              ref={(el) => {
                arcRefs.current[k] = el
              }}
              d={a.path}
              stroke="var(--neutral-400)"
              strokeWidth={geo.arcStroke}
              strokeLinecap="round"
              opacity={0.55}
            />
          ))}
        </g>
        <circle ref={pupilRef} className="core-pupil" cx={24} cy={24} r={geo.pupil.r} fill="var(--volt-300)" opacity={0} style={{ display: 'none' }} />
        <g ref={pauseRef} className="core-pausebars" style={{ display: 'none' }}>
          <rect x={21.5} y={21.5} width={1.5} height={5} rx={0.4} fill="var(--text-secondary)" />
          <rect x={25} y={21.5} width={1.5} height={5} rx={0.4} fill="var(--text-secondary)" />
        </g>
      </svg>
    </span>
  )
}
