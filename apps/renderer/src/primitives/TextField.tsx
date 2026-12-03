// Text field (PRD 13.4). One component covers the field variants — Text, Search,
// Password, Number, Multiline, Markdown, Path, Shortcut — sharing a label, a helper
// line, and an error line wired through fieldModel (aria-describedby + aria-invalid,
// error replacing helper). Heights follow FIELD_SIZE (m 32 default, s 28, xs 24). The
// box carries the 13.1 states via :focus-within; disabled uses aria-disabled colours.
import { useId, useRef, useState } from 'react'
import { Eye, EyeOff, FolderOpen, Search, X } from 'lucide-react'
import { fieldAria } from './fieldModel'
import { detectKbdPlatform } from './kbdModel'
import { Kbd } from './Kbd'
import { type FieldSize } from './interaction'

export type FieldVariant = 'text' | 'search' | 'password' | 'number' | 'multiline' | 'markdown' | 'path' | 'shortcut'

export interface TextFieldProps {
  variant?: FieldVariant
  size?: FieldSize
  label?: string
  helper?: string
  error?: string
  value?: string
  defaultValue?: string
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
  name?: string
  autoFocus?: boolean
  /** Multiline / Markdown row count. */
  rows?: number
  leadingIcon?: React.ReactNode
  onChange?: (value: string) => void
  /** Shortcut variant: fired with a normalised chord like "Ctrl+Shift+N". */
  onShortcutCapture?: (shortcut: string) => void
  /** Path variant: the Browse button handler. */
  onBrowse?: () => void
  className?: string
}

function normaliseChord(e: React.KeyboardEvent): string | null {
  const parts: string[] = []
  if (e.ctrlKey) parts.push('Ctrl')
  if (e.metaKey) parts.push('Cmd')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  const k = e.key
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(k)) return null // wait for a non-modifier
  const key = k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k
  parts.push(key)
  return parts.join('+')
}

export function TextField(props: TextFieldProps): React.JSX.Element {
  const {
    variant = 'text',
    size = 'm',
    label,
    helper,
    error,
    value,
    defaultValue,
    placeholder,
    disabled = false,
    readOnly = false,
    name,
    autoFocus,
    rows = 4,
    leadingIcon,
    onChange,
    onShortcutCapture,
    onBrowse,
    className,
  } = props

  const base = useId().replace(/:/g, '')
  const aria = fieldAria({ base, hasLabel: Boolean(label), helper, error })
  const [reveal, setReveal] = useState(false)
  const [inner, setInner] = useState(defaultValue ?? '')
  const [shortcut, setShortcut] = useState(defaultValue ?? '')
  const controlled = value !== undefined
  const current = controlled ? value : inner
  const inputRef = useRef<HTMLInputElement | null>(null)

  const emit = (next: string): void => {
    if (!controlled) setInner(next)
    onChange?.(next)
  }

  const multiline = variant === 'multiline' || variant === 'markdown'
  const showClear = variant === 'search' && current.length > 0 && !disabled
  const inputType = variant === 'password' ? (reveal ? 'text' : 'password') : variant === 'number' ? 'text' : 'text'
  const leading = variant === 'search' ? <Search size={16} aria-hidden="true" /> : leadingIcon
  const plat = detectKbdPlatform()

  const boxCls = [
    'ap-field-box',
    `ap-field-box--${size}`,
    `ap-field-box--${variant}`,
    aria.invalid ? 'is-invalid' : '',
    disabled ? 'is-disabled' : '',
    multiline ? 'ap-field-box--multi' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={`ap-field${className ? ` ${className}` : ''}`} data-variant={variant}>
      {label && (
        <label id={aria.labelId} htmlFor={aria.inputId} className="ap-field-label">
          {label}
        </label>
      )}
      <div className={boxCls}>
        {leading && <span className="ap-field-lead" aria-hidden="true">{leading}</span>}
        {multiline ? (
          <textarea
            id={aria.inputId}
            name={name}
            className="ap-field-input ap-field-input--multi"
            placeholder={placeholder}
            rows={rows}
            autoFocus={autoFocus}
            value={current}
            readOnly={readOnly}
            aria-labelledby={aria.labelId}
            aria-describedby={aria.describedBy}
            aria-invalid={aria.invalid || undefined}
            aria-disabled={disabled || undefined}
            tabIndex={disabled ? -1 : undefined}
            onChange={(e) => !disabled && emit(e.target.value)}
          />
        ) : variant === 'shortcut' ? (
          <div
            id={aria.inputId}
            className="ap-field-input ap-field-shortcut"
            role="textbox"
            tabIndex={disabled ? -1 : 0}
            aria-labelledby={aria.labelId}
            aria-describedby={aria.describedBy}
            aria-invalid={aria.invalid || undefined}
            aria-disabled={disabled || undefined}
            onKeyDown={(e) => {
              if (disabled || readOnly || e.key === 'Tab') return
              e.preventDefault()
              const chord = normaliseChord(e)
              if (chord) {
                setShortcut(chord)
                onShortcutCapture?.(chord)
                emit(chord)
              }
            }}
          >
            {shortcut ? (
              <Kbd keys={shortcut} platform={plat} />
            ) : (
              <span className="ap-field-placeholder">{placeholder ?? 'Press keys…'}</span>
            )}
          </div>
        ) : (
          <input
            ref={inputRef}
            id={aria.inputId}
            name={name}
            type={inputType}
            inputMode={variant === 'number' ? 'decimal' : undefined}
            className={`ap-field-input${variant === 'number' ? ' ap-field-input--mono' : ''}`}
            placeholder={placeholder}
            autoFocus={autoFocus}
            value={current}
            readOnly={readOnly}
            aria-labelledby={aria.labelId}
            aria-describedby={aria.describedBy}
            aria-invalid={aria.invalid || undefined}
            aria-disabled={disabled || undefined}
            tabIndex={disabled ? -1 : undefined}
            onChange={(e) => !disabled && emit(e.target.value)}
          />
        )}
        {/* @APPEND-FIELD-AFFIX */}
        {showClear && (
          <button
            type="button"
            className="ap-field-affix"
            aria-label="Clear"
            onClick={() => {
              emit('')
              inputRef.current?.focus()
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
        {variant === 'password' && (
          <button
            type="button"
            className="ap-field-affix"
            aria-label={reveal ? 'Hide password' : 'Show password'}
            aria-pressed={reveal}
            onClick={() => setReveal((r) => !r)}
          >
            {reveal ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        )}
        {variant === 'path' && (
          <button
            type="button"
            className="ap-field-affix"
            aria-label="Browse"
            onClick={() => onBrowse?.()}
            {...(disabled ? { 'aria-disabled': true as const, tabIndex: -1 } : {})}
          >
            <FolderOpen size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {aria.message && (
        <p
          id={aria.messageKind === 'error' ? aria.errorId : aria.helperId}
          className={`ap-field-msg ap-field-msg--${aria.messageKind}`}
          role={aria.messageKind === 'error' ? 'alert' : undefined}
        >
          {aria.message}
        </p>
      )}
    </div>
  )
}
