// Checkbox (PRD 13.31). A 14×14 px box (radius.xs, 1 px line.strong, surface.input) with a
// 24 px hit area. Checked: volt-600 fill with a white 1.75 px check. Indeterminate: a white
// 8 px dash (aria-checked="mixed"). Optional label 8 px to the right in type.body.m. Built as
// a role="checkbox" button so the indeterminate visual and animation aren't tied to a native
// input. Focus ring + disabled per 13.1.
import { useId } from 'react'

export interface CheckboxProps {
  checked?: boolean
  indeterminate?: boolean
  onChange?: (checked: boolean) => void
  disabled?: boolean
  label?: string
  'aria-label'?: string
  id?: string
  className?: string
}

export function Checkbox(props: CheckboxProps): React.JSX.Element {
  const { checked = false, indeterminate = false, onChange, disabled = false, label, id, className } = props
  const ariaLabel = props['aria-label']
  const autoId = useId().replace(/:/g, '')
  const boxId = id ?? autoId
  const labelId = label ? `${boxId}-label` : undefined

  const box = (
    <button
      type="button"
      role="checkbox"
      id={boxId}
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-labelledby={labelId}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      className={`ap-checkbox-box${checked && !indeterminate ? ' is-checked' : ''}${indeterminate ? ' is-indeterminate' : ''}`}
      onClick={() => onChange?.(!checked)}
    >
      {indeterminate ? (
        <span className="ap-checkbox-dash" aria-hidden />
      ) : checked ? (
        <svg className="ap-checkbox-check" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
          <path d="M3 7.2 5.8 10 11 4.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </button>
  )

  if (!label) return <span className={`ap-checkbox${className ? ` ${className}` : ''}`}>{box}</span>
  return (
    <label className={`ap-checkbox${className ? ` ${className}` : ''}`}>
      {box}
      <span id={labelId} className="ap-checkbox-label">
        {label}
      </span>
    </label>
  )
}
