// Chips (PRD 13.28). Four variants sharing the `.ap-chip` shell: a Context chip (WITH row —
// glyph or workspace tint dot, ellipsised label, remove x on hover/focus), a Filter chip
// (toolbar toggle — dashed "＋ Status" when inactive, filled "Status: Running ✕" when active),
// a Capability chip (Models — small static label), and a Mention token (inline, drawn by the
// intent field overlay). Adding/removing animations come from is-adding/is-removing classes.
// Remove buttons are named ("Remove Q3-report.pdf") and Backspace removes a focused chip.
import { X, Plus } from 'lucide-react'
import { IconButton } from './IconButton'
import { removeChipLabel } from './chipModel'

export type ChipVariant = 'context' | 'filter' | 'capability' | 'mention'

export interface ChipProps {
  variant?: ChipVariant
  label: string
  /** 12 px leading glyph (residency / kind). Ignored for mention tokens. */
  glyph?: React.ReactNode
  /** Context "workspace" chip: a tint dot instead of a glyph, and never removable. */
  tint?: string
  /** Filter chip active (selected) state; renders the value and a remove x. */
  active?: boolean
  /** Selected styling for a context chip. */
  selected?: boolean
  disabled?: boolean
  /** Filter chip toggle / general click. */
  onClick?: () => void
  /** When set (and not a workspace tint chip), a remove x appears; Backspace also removes. */
  onRemove?: () => void
  /** Override the "Remove <label>" accessible name. */
  removeLabel?: string
  /** Entering animation (scale 0.9→1, spring.snappy). */
  adding?: boolean
  /** Leaving animation (scale 0.9 + fade over 120 ms). */
  removing?: boolean
  className?: string
}

export function Chip(props: ChipProps): React.JSX.Element {
  const { variant = 'context', label, glyph, tint, active = false, selected = false, disabled = false } = props
  const { onClick, onRemove, removeLabel, adding = false, removing = false, className } = props

  const cx =
    `ap-chip ap-chip--${variant}` +
    `${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}` +
    `${adding ? ' is-adding' : ''}${removing ? ' is-removing' : ''}${disabled ? ' is-disabled' : ''}` +
    `${className ? ` ${className}` : ''}`

  if (variant === 'filter') {
    return (
      <button type="button" className={cx} data-variant="filter" aria-pressed={active} disabled={disabled} onClick={onClick ?? onRemove}>
        {active ? (
          <>
            <span className="ap-chip-label">{label}</span>
            <X size={12} aria-hidden className="ap-chip-x" />
          </>
        ) : (
          <>
            <Plus size={12} aria-hidden className="ap-chip-x" />
            <span className="ap-chip-label">{label}</span>
          </>
        )}
      </button>
    )
  }

  if (variant === 'capability' || variant === 'mention') {
    return (
      <span className={cx} data-variant={variant}>
        {variant === 'capability' && glyph != null ? (
          <span className="ap-chip-glyph" aria-hidden>
            {glyph}
          </span>
        ) : null}
        <span className="ap-chip-label">{label}</span>
      </span>
    )
  }

  // Context chip. Workspace chips (tint) are never removable.
  const removable = onRemove != null && tint == null && !disabled
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (removable && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault()
      onRemove?.()
    }
  }
  return (
    <span
      className={cx}
      data-variant="context"
      tabIndex={removable ? 0 : undefined}
      aria-disabled={disabled || undefined}
      onKeyDown={removable ? onKeyDown : undefined}
    >
      {tint != null ? (
        <span className="ap-chip-tint" style={{ background: tint }} aria-hidden />
      ) : glyph != null ? (
        <span className="ap-chip-glyph" aria-hidden>
          {glyph}
        </span>
      ) : null}
      <span className="ap-chip-label">{label}</span>
      {removable ? (
        <IconButton
          className="ap-chip-remove"
          label={removeLabel ?? removeChipLabel(label)}
          icon={<X size={12} aria-hidden />}
          variant="ghost"
          size="xs"
          onClick={() => onRemove?.()}
        />
      ) : null}
    </span>
  )
}

export type ChipGroupProps = React.HTMLAttributes<HTMLDivElement>

/** Flex-wrap container for a row of chips. Consumers own list state, overflow (splitChipOverflow) and focus movement (focusAfterRemove). */
export function ChipGroup({ className, children, ...rest }: ChipGroupProps): React.JSX.Element {
  return (
    <div className={`ap-chip-group${className ? ` ${className}` : ''}`} {...rest}>
      {children}
    </div>
  )
}
