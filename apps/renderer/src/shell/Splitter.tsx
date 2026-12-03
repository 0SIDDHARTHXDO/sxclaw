// Splitter (PRD §8.5) — a draggable vertical divider for a resizable panel edge (the
// Inspector's left edge here; also the Rail edge / Mission Control divider). Controlled:
// the parent owns the width; this turns pointer drags and arrow keys into clamped/snapped
// width updates via splitterModel, and shows a live px readout beside the pointer while
// dragging. 8px hit area, 1px visible line, col-resize cursor (all from shell.css).
import { useCallback, useRef, useState } from 'react'
import { type SplitBounds, clampSplit, snapSplit, applySplitterKey } from './splitterModel'

export interface SplitterProps {
  /** Current panel width in px (controlled by the parent). */
  value: number
  bounds: SplitBounds
  /** True for a right-docked panel (Inspector): dragging left widens it. */
  invert?: boolean
  onChange: (width: number) => void
  /** Called once on drag release / key, with the snapped final width. */
  onCommit?: (width: number) => void
  ariaLabel: string
  showReadout?: boolean
  className?: string
}

interface DragState {
  startX: number
  startValue: number
}

export function Splitter({
  value,
  bounds,
  invert = false,
  onChange,
  onCommit,
  ariaLabel,
  showReadout = true,
  className,
}: SplitterProps): React.JSX.Element {
  const drag = useRef<DragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const [pointer, setPointer] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  const widthFrom = useCallback(
    (clientX: number, start: DragState): number => {
      const dx = clientX - start.startX
      const raw = invert ? start.startValue - dx : start.startValue + dx
      return clampSplit(raw, bounds)
    },
    [bounds, invert],
  )

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { startX: e.clientX, startValue: value }
      setDragging(true)
      setPointer({ x: e.clientX, y: e.clientY })
    },
    [value],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = drag.current
      if (!start) return
      onChange(widthFrom(e.clientX, start))
      setPointer({ x: e.clientX, y: e.clientY })
    },
    [onChange, widthFrom],
  )

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = drag.current
      if (!start) return
      const snapped = snapSplit(widthFrom(e.clientX, start), bounds)
      onChange(snapped)
      onCommit?.(snapped)
      drag.current = null
      setDragging(false)
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    },
    [bounds, onChange, onCommit, widthFrom],
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const next = applySplitterKey(value, e.key, e.shiftKey, bounds, invert)
      if (next !== value) {
        e.preventDefault()
        onChange(next)
        onCommit?.(next)
      }
    },
    [bounds, invert, onChange, onCommit, value],
  )

  const cls = ['ap-split', dragging ? 'is-dragging' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <>
      <div
        className={cls}
        role="separator"
        aria-orientation="vertical"
        aria-label={ariaLabel}
        aria-valuenow={Math.round(value)}
        aria-valuemin={bounds.min}
        aria-valuemax={bounds.max}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      />
      {showReadout && dragging && (
        <div className="ap-split-readout" style={{ left: pointer.x + 14, top: pointer.y - 10 }}>
          {Math.round(value)}px
        </div>
      )}
    </>
  )
}