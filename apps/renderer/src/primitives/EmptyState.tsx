// Empty State Block (PRD 13.34). Placed where the first row would be, left-aligned to
// the grid, max 480px wide: a 20px glyph (the screen's own icon) in text.tertiary, a
// headline (type.title.s) saying what the place is for, one line (type.body.s) saying
// what to do, one primary/secondary button with its shortcut hint, and optionally up to
// 3 REAL suggestion rows. No illustrations, mascots, or centred art. Copy is the
// caller's job (explain value, never absence; no exclamation marks — 13.34). Enters
// with T1 (opacity 0->1, y 8->0, 220ms ease.enter, 60ms in). This file owns the DOM.
import { Button } from './Button'
import { Kbd } from './Kbd'

export interface EmptyStateAction {
  label: string
  onClick?: () => void
  /** One button only; primary or secondary per 13.34. */
  variant?: 'primary' | 'secondary'
  /** Shortcut hint shown beside the button (e.g. "Ctrl+N"). */
  shortcut?: string
  leadingIcon?: React.ReactNode
}

export interface EmptyStateSuggestion {
  id: string
  label: string
  /** A real action the user can take; suggestions are never filler. */
  onSelect?: () => void
  /** 16px leading glyph. */
  icon?: React.ReactNode
  /** Trailing shortcut hint (takes precedence over `hint`). */
  shortcut?: string
  /** Trailing plain-text hint (e.g. a timestamp) when there is no shortcut. */
  hint?: string
}

export interface EmptyStateProps {
  /** The screen's own 20px icon (Lucide node). */
  icon: React.ReactNode
  /** Headline: what this place is for. */
  title: string
  /** One line: what to do. */
  description: string
  /** The single call-to-action. */
  action?: EmptyStateAction
  /** Up to 3 real suggestion rows; extras are dropped (13.34). */
  suggestions?: EmptyStateSuggestion[]
  /** Announced as a labelled group when set. */
  'aria-label'?: string
  className?: string
  id?: string
}

export function EmptyState(props: EmptyStateProps): React.JSX.Element {
  const { icon, title, description, action, suggestions, className, id } = props
  const ariaLabel = props['aria-label']
  const rows = (suggestions ?? []).slice(0, 3)

  return (
    <div
      id={id}
      className={`ap-empty${className ? ` ${className}` : ''}`}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
    >
      <span className="ap-empty-glyph" aria-hidden="true">{icon}</span>
      <p className="ap-empty-title">{title}</p>
      <p className="ap-empty-body">{description}</p>
      {action ? (
        <div className="ap-empty-action">
          <Button
            variant={action.variant ?? 'primary'}
            size="m"
            leadingIcon={action.leadingIcon}
            onClick={action.onClick}
          >
            {action.label}
          </Button>
          {action.shortcut ? <Kbd keys={action.shortcut} size="small" /> : null}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <ul className="ap-empty-suggestions">
          {rows.map((s) => (
            <li key={s.id}>
              <button type="button" className="ap-empty-suggestion" onClick={s.onSelect}>
                {s.icon != null ? <span className="ap-empty-suggestion-icon" aria-hidden="true">{s.icon}</span> : null}
                <span className="ap-empty-suggestion-label">{s.label}</span>
                {s.shortcut ? (
                  <Kbd keys={s.shortcut} size="small" className="ap-empty-suggestion-kbd" />
                ) : s.hint ? (
                  <span className="ap-empty-suggestion-hint">{s.hint}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
