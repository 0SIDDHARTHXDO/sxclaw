// Radio + RadioGroup (PRD 13.31). A 14 px circle (1 px line.strong); when selected the border
// turns volt-500 and a 6 px volt-400 inner dot scales from 0→1 (spring.snappy). Built as
// role="radio" buttons. RadioGroup wires the WAI-ARIA radiogroup pattern: roving tabindex
// (only the selected radio is tabbable) and arrow keys that move the selection and focus,
// wrapping around and skipping disabled options. Focus ring + disabled per 13.1.
import { useId, useRef } from 'react'
import { radioGroupKeyDecision } from './radioModel'

export interface RadioProps {
  checked?: boolean
  onChange?: () => void
  disabled?: boolean
  label?: string
  value?: string
  tabIndex?: number
  'aria-label'?: string
  id?: string
  className?: string
}

export function Radio(props: RadioProps): React.JSX.Element {
  const { checked = false, onChange, disabled = false, label, value, tabIndex, id, className } = props
  const ariaLabel = props['aria-label']
  const autoId = useId().replace(/:/g, '')
  const boxId = id ?? autoId
  const labelId = label ? `${boxId}-label` : undefined

  const box = (
    <button
      type="button"
      role="radio"
      id={boxId}
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      tabIndex={tabIndex}
      data-value={value}
      className={`ap-radio-box${checked ? ' is-checked' : ''}`}
      onClick={() => onChange?.()}
    >
      <span className="ap-radio-dot" aria-hidden />
    </button>
  )

  if (!label) return <span className={`ap-radio${className ? ` ${className}` : ''}`}>{box}</span>
  return (
    <label className={`ap-radio${className ? ` ${className}` : ''}`}>
      {box}
      <span id={labelId} className="ap-radio-label">
        {label}
      </span>
    </label>
  )
}

export interface RadioOption {
  value: string
  label: string
  disabled?: boolean
}

export interface RadioGroupProps {
  value: string
  onChange?: (value: string) => void
  options: RadioOption[]
  disabled?: boolean
  name?: string
  'aria-label'?: string
  className?: string
}

export function RadioGroup(props: RadioGroupProps): React.JSX.Element {
  const { value, onChange, options, disabled = false, className } = props
  const ariaLabel = props['aria-label']
  const groupRef = useRef<HTMLDivElement | null>(null)
  const enabledValues = options.filter((o) => !o.disabled && !disabled).map((o) => o.value)

  // Transport map lives in the pure model (radioGroupKeyDecision, §13.31); this stays a thin router
  // that owns only the focus move.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const decision = radioGroupKeyDecision(e.key, value, enabledValues)
    if (!decision) return
    e.preventDefault()
    if (decision.value === null) return
    onChange?.(decision.value)
    groupRef.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(decision.value)}"]`)?.focus()
  }

  const rovingValue = enabledValues.includes(value) ? value : enabledValues[0]
  return (
    <div ref={groupRef} role="radiogroup" aria-label={ariaLabel} className={`ap-radio-group${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <Radio
          key={o.value}
          value={o.value}
          label={o.label}
          checked={o.value === value}
          disabled={disabled || !!o.disabled}
          tabIndex={o.value === rovingValue ? 0 : -1}
          onChange={() => onChange?.(o.value)}
        />
      ))}
    </div>
  )
}
