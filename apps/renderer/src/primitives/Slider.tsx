// Slider (PRD 13.31). A 4 px track (line.default) with a volt-500 fill, a 14 px neutral-100
// thumb (shadow.e1) that grows a translucent halo on hover/drag (never a size change), and a
// mono value to the right (48 px, editable). Stepped sliders draw 1×4 px ticks. role="slider"
// lives on the thumb with aria-value min/max/now/text; keys step (arrows), ×10 (Page Up/Down)
// and jump (Home/End) via sliderModel; dragging maps the pointer to a value. Focus ring per 13.1.
import { useEffect, useId, useRef, useState } from 'react'
import { normalizeSliderValue, sliderKeyToValue, sliderPercent, sliderTicks, valueFromPointer, type SliderRange } from './sliderModel'

export interface SliderProps {
  value: number
  min?: number
  max?: number
  step?: number
  onChange?: (value: number) => void
  disabled?: boolean
  /** Show the mono value to the right (default true); when editable, it accepts typed input. */
  showValue?: boolean
  editable?: boolean
  /** Formats aria-valuetext (and the shown value when not being edited). */
  formatValue?: (value: number) => string
  'aria-label'?: string
  id?: string
  className?: string
}

export function Slider(props: SliderProps): React.JSX.Element {
  const { value, min = 0, max = 100, step = 1, onChange, disabled = false } = props
  const { showValue = true, editable = true, formatValue, id, className } = props
  const ariaLabel = props['aria-label']
  const range: SliderRange = { min, max, step }
  const percent = sliderPercent(value, min, max)
  const ticks = sliderTicks(min, max, step)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const thumbRef = useRef<HTMLButtonElement | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const autoId = useId().replace(/:/g, '')
  const valueId = `${id ?? autoId}-value`

  useEffect(() => () => cleanupRef.current?.(), [])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (disabled) return
    const next = sliderKeyToValue(e.key, value, range)
    if (next === null) return
    e.preventDefault()
    if (next !== value) onChange?.(next)
  }

  const onPointerDown = (e: React.PointerEvent): void => {
    if (disabled || e.button !== 0) return
    const track = trackRef.current
    if (!track) return
    const commit = (clientX: number): void => {
      const r = track.getBoundingClientRect()
      onChange?.(valueFromPointer(clientX, { left: r.left, width: r.width }, range))
    }
    commit(e.clientX)
    thumbRef.current?.focus()
    const move = (ev: PointerEvent): void => commit(ev.clientX)
    const up = (): void => cleanupRef.current?.()
    cleanupRef.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      cleanupRef.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const commitDraft = (): void => {
    if (draft === null) return
    const parsed = Number.parseFloat(draft)
    if (Number.isFinite(parsed)) onChange?.(normalizeSliderValue(parsed, min, max, step))
    setDraft(null)
  }

  const shownValue = formatValue ? formatValue(value) : String(value)

  return (
    <div className={`ap-slider${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}>
      <div ref={trackRef} className="ap-slider-track-wrap" onPointerDown={onPointerDown}>
        <div className="ap-slider-track" />
        <div className="ap-slider-fill" style={{ width: `${percent}%` }} />
        {ticks.map((t, i) => (
          <span key={i} className="ap-slider-tick" style={{ left: `${t}%` }} aria-hidden />
        ))}
        <button
          ref={thumbRef}
          type="button"
          role="slider"
          id={id}
          className="ap-slider-thumb"
          style={{ left: `${percent}%` }}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={formatValue ? formatValue(value) : undefined}
          aria-orientation="horizontal"
          aria-label={ariaLabel}
          aria-describedby={showValue ? valueId : undefined}
          disabled={disabled}
          onKeyDown={onKeyDown}
        />
      </div>
      {showValue ? (
        editable ? (
          <input
            id={valueId}
            className="ap-slider-value"
            inputMode="decimal"
            value={draft ?? String(value)}
            disabled={disabled}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDraft()
              else if (e.key === 'Escape') setDraft(null)
            }}
          />
        ) : (
          <span id={valueId} className="ap-slider-value">
            {shownValue}
          </span>
        )
      ) : null}
    </div>
  )
}
