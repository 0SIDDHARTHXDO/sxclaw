// Segmented control for the Settings screen (PRD §11.9): Density, Motion, Rail, Placement,
// Channel, etc. No primitive exists for this, so it lives with the feature. A role="radiogroup"
// of equal-width segments with a single sliding volt indicator behind the active one (point 7 —
// the indicator glides; it never pops), roving tabindex, and arrow/Home/End selection. Motion is
// transform-only and disabled under prefers-reduced-motion via settings.css.
import { useRef } from 'react'
import { segmentedKeyIndex } from './settingsModel'

export interface SegmentedOption { value: string; label: string }

export interface SegmentedProps {
  options: readonly SegmentedOption[]
  value: string
  onChange: (value: string) => void
  'aria-label'?: string
  disabled?: boolean
  id?: string
  className?: string
}

export function Segmented(props: SegmentedProps): React.JSX.Element {
  const { options, value, onChange, disabled = false, id, className } = props
  const ariaLabel = props['aria-label']
  const btns = useRef<(HTMLButtonElement | null)[]>([])

  const activeIndex = Math.max(0, options.findIndex((o) => o.value === value))
  const count = Math.max(1, options.length)

  const focusAt = (i: number): void => {
    const clamped = (i + count) % count
    const opt = options[clamped]
    if (!opt) return
    onChange(opt.value)
    btns.current[clamped]?.focus()
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number): void => {
    if (disabled) return
    // Navigation map lives in the pure model (segmentedKeyIndex, §11.9 pt7); focusAt owns the side effect.
    const next = segmentedKeyIndex(e.key, i, count)
    if (next === null) return
    e.preventDefault()
    focusAt(next)
  }

  const cls = ['ap-seg', disabled ? 'is-disabled' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <div
      role="radiogroup"
      id={id}
      aria-label={ariaLabel}
      className={cls}
      style={{ ['--seg-count' as string]: count, ['--seg-index' as string]: activeIndex }}
    >
      <span className="ap-seg-indicator" aria-hidden />
      {options.map((o, i) => {
        const selected = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => { btns.current[i] = el }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            className={`ap-seg-item${selected ? ' is-active' : ''}`}
            onClick={() => !disabled && onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
