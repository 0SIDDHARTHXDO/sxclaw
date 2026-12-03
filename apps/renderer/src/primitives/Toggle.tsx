// Toggle (PRD 13.31). A 28×16 px switch: role="switch" on a button, aria-checked mirrors
// state, an animated 12 px thumb slides between a 2 px inset off/on position. Off track ink.300
// with a neutral-300 thumb; on track volt-600 with a white thumb. Optional visible label sits
// to the right; icon-only toggles must carry an aria-label. Focus ring + disabled per 13.1.
import { useId } from 'react'

export interface ToggleProps {
  checked: boolean
  onChange?: (checked: boolean) => void
  disabled?: boolean
  /** Optional visible label to the right of the track. */
  label?: string
  'aria-label'?: string
  id?: string
  className?: string
}

export function Toggle(props: ToggleProps): React.JSX.Element {
  const { checked, onChange, disabled = false, label, id, className } = props
  const ariaLabel = props['aria-label']
  const autoId = useId().replace(/:/g, '')
  const labelId = label ? `${id ?? autoId}-label` : undefined

  const control = (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      className={`ap-toggle${checked ? ' is-on' : ''}${className && !label ? ` ${className}` : ''}`}
      onClick={() => onChange?.(!checked)}
    >
      <span className="ap-toggle-thumb" aria-hidden />
    </button>
  )

  if (!label) return control
  return (
    <span className={`ap-toggle-row${className ? ` ${className}` : ''}`}>
      {control}
      <span id={labelId} className="ap-toggle-label">
        {label}
      </span>
    </span>
  )
}
