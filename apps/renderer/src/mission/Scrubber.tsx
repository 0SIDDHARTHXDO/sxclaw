// Timeline Scrubber (PRD §10.5 / §13.29). A 40px transport strip under the Live Surface: one tick per
// action (toned by effect), taller step boundaries, seal checkpoint diamonds, and a volt playhead that
// glues to the live edge until you scrub. Ticks lay out from the pure scrubberModel — fixed pitch, or
// count-scaled bins when the run overflows the width; Ctrl+wheel zooms 1–20× and the strip scrolls.
// Drag/click/keys move the playhead and call onScrub so the view can replay the Live Surface (§10.5).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import {
  ACTION_PITCH,
  SCRUBBER_BOX_H,
  TRACK_INSET,
  actionTicks,
  clampIndex,
  indexFromX,
  layoutScrubber,
  playheadX,
  scrubberKeyDecision,
  scrubberValueText,
  stepStartActionIndices,
  toneColor,
  toneOpacity,
} from './scrubberModel'
import { getRun, isRunTerminal, scrubberTicks, type Id, type RunStore, type ScrubberTick } from '../runtime'

export interface ScrubberProps {
  store: RunStore
  runId: Id
  className?: string
  /** Fired as the playhead moves (click/drag/keys) so the Live Surface can replay to that action. */
  onScrub?: (actionIndex: number) => void
  /** Optional 160×100 preview frame for a hovered action tick; the framed placeholder shows otherwise. */
  thumbnailSrc?: (tick: ScrubberTick) => string | undefined
}

const MIN_ZOOM = 1
const MAX_ZOOM = 20
const TRACK_MID = SCRUBBER_BOX_H / 2 // ticks + track line centre on this y

/** Keep the 160px hover preview inside the bar (it is centred over its tick via translateX(-50%)). */
const clampPreview = (left: number, available: number): number =>
  Math.max(80, Math.min(available + 2 * TRACK_INSET - 80, left))


export function Scrubber({ store, runId, className, onScrub, thumbnailSrc }: ScrubberProps): React.JSX.Element {
  const ticks = useMemo(() => scrubberTicks(store, runId), [store, runId])
  const acts = useMemo(() => actionTicks(ticks), [ticks])
  const starts = useMemo(() => stepStartActionIndices(ticks), [ticks])
  const run = getRun(store, runId)
  const live = run ? !isRunTerminal(run) : false
  const n = acts.length

  const trackRef = useRef<HTMLDivElement | null>(null)
  const stripRef = useRef<HTMLDivElement | null>(null)
  const [available, setAvailable] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [index, setIndex] = useState(0)
  const [following, setFollowing] = useState(true)
  const [hover, setHover] = useState<{ i: number; x: number } | null>(null)
  const dragging = useRef(false)

  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => setAvailable(Math.max(0, entries[0]?.contentRect.width ?? 0)))
    ro.observe(el)
    setAvailable(Math.max(0, el.clientWidth))
    return () => ro.disconnect()
  }, [])

  const pitch = ACTION_PITCH * zoom
  const layout = useMemo(
    () => layoutScrubber(ticks, zoom === MIN_ZOOM ? available : Number.POSITIVE_INFINITY, pitch),
    [ticks, available, zoom, pitch],
  )

  const playIndex = following && live ? clampIndex(n - 1, n) : clampIndex(index, n)
  const px = playheadX(layout, playIndex, available, pitch)

  const commit = useCallback(
    (next: number, follow = false) => {
      const clamped = clampIndex(next, n)
      setIndex(clamped)
      setFollowing(follow)
      onScrub?.(clamped)
    },
    [n, onScrub],
  )

  // Keep the playhead in view while zoomed/scrolling; reset when the whole run fits.
  useEffect(() => {
    const s = stripRef.current
    if (!s) return
    const view = s.clientWidth
    if (layout.contentWidth <= view) { if (s.scrollLeft !== 0) s.scrollLeft = 0; return }
    const margin = view * 0.15
    if (px < s.scrollLeft + margin) s.scrollLeft = Math.max(0, px - margin)
    else if (px > s.scrollLeft + view - margin) s.scrollLeft = px - view + margin
  }, [px, layout.contentWidth])

  // Ctrl+wheel zoom (§13.29): non-passive so the page doesn't scroll under us.
  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((z * (e.deltaY < 0 ? 1.15 : 0.87)).toFixed(3)))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const xFromEvent = useCallback((clientX: number): number => {
    const el = stripRef.current
    if (!el) return 0
    return clientX - el.getBoundingClientRect().left + el.scrollLeft
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (n === 0) return
    dragging.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    commit(indexFromX(xFromEvent(e.clientX), layout, available, pitch))
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (n === 0) return
    const i = indexFromX(xFromEvent(e.clientX), layout, available, pitch)
    setHover({ i, x: playheadX(layout, i, available, pitch) })
    if (dragging.current) commit(i)
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    dragging.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    // Transport map lives in the pure model (scrubberKeyDecision, §10.5/§13.29); this stays a thin router.
    const d = scrubberKeyDecision(e, playIndex, starts, n, live)
    if (!d) return
    e.preventDefault(); e.stopPropagation()
    commit(d.index, d.follow)
  }

  const hoverTick = hover ? acts[hover.i] : undefined
  const cls = `ap-scrub${className ? ` ${className}` : ''}`
  const svgW = Math.max(available, layout.contentWidth)
  const thumb = hoverTick ? thumbnailSrc?.(hoverTick) : undefined
  const ticksSvg = (
    <svg className="ap-scrub-svg" width={svgW} height={SCRUBBER_BOX_H} aria-hidden="true">
      <line x1={0} y1={TRACK_MID} x2={svgW} y2={TRACK_MID} stroke="var(--line-default)" strokeWidth={1} />
      {layout.placed.map((p) => {
        if (p.kind === 'checkpoint') {
          const cy = TRACK_MID + 11
          return (
            <rect key={p.key} className="ap-scrub-cp" x={p.x - 3} y={cy - 3} width={6} height={6}
              transform={`rotate(45 ${p.x} ${cy})`} fill="var(--seal-400)">
              <title>{p.label}</title>
            </rect>
          )
        }
        if (p.kind === 'step') {
          return (
            <rect key={p.key} className="ap-scrub-step" x={p.x - 0.75} y={TRACK_MID - p.height / 2}
              width={1.5} height={p.height} fill="var(--line-strong)">
              <title>{p.label}</title>
            </rect>
          )
        }
        const w = p.count > 1 ? 2 : 1.5
        return (
          <rect key={p.key} className="ap-scrub-tick" x={p.x - w / 2} y={TRACK_MID - p.height / 2}
            width={w} height={p.height} rx={0.5} fill={toneColor(p.tone)} opacity={toneOpacity(p.tone)}
            {...(p.actionIndex !== undefined ? { 'data-action-index': p.actionIndex } : {})}>
            <title>{p.label}</title>
          </rect>
        )
      })}
    </svg>
  )
  const playhead = n > 0 ? (
    <div className="ap-scrub-playhead" style={{ left: px }} data-live={live && following}>
      <span className="ap-scrub-playhead-line" />
      <span className="ap-scrub-handle" />
      {live && following ? <span className="ap-scrub-live t-caps-xs">LIVE</span> : null}
    </div>
  ) : null
  const preview = hover && hoverTick ? (
    <div className="ap-scrub-preview" style={{ left: clampPreview(TRACK_INSET + hover.x - scrollLeft, available) }} aria-hidden="true">
      <div className="ap-scrub-preview-frame">
        {thumb ? <img className="ap-scrub-preview-img" src={thumb} alt="" /> : <div className="ap-scrub-preview-empty"><Camera size={18} absoluteStrokeWidth /></div>}
      </div>
      <div className="ap-scrub-preview-cap">
        <span className="ap-scrub-preview-label t-body-s">{hoverTick.label}</span>
        <span className="ap-scrub-preview-pos t-mono-xs">Action {hover.i + 1} of {n}</span>
      </div>
    </div>
  ) : null
  return (
    <div ref={trackRef} className={cls} role="slider" aria-label="Timeline scrubber" aria-orientation="horizontal"
      aria-valuemin={0} aria-valuemax={Math.max(0, n - 1)} aria-valuenow={playIndex}
      aria-valuetext={scrubberValueText(playIndex, n, acts[playIndex])} aria-disabled={n === 0} tabIndex={0}
      data-live={live && following} onKeyDown={onKeyDown} style={{ height: SCRUBBER_BOX_H }}>
      <div ref={stripRef} className="ap-scrub-strip" style={{ marginInline: TRACK_INSET }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        onPointerLeave={() => { if (!dragging.current) setHover(null) }}
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}>
        {ticksSvg}
        {playhead}
      </div>
      {preview}
    </div>
  )
}

