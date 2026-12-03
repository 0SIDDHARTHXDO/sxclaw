// Command Center section wrapper (PRD §9.6, §9.7, §9.8). A labelled region below the
// Composer: a caps.xs label (with an optional right-aligned header action such as Recent's
// "View all"), the rows themselves, and an optional footer affordance ("Show all N" for
// Needs You). It carries the §9.7 dim (everything below the Composer dims to 60% while the
// Composer is focused with text — Needs You never dims) via a data attribute the CSS
// transitions, and the §9.8 entry stagger via an animation-delay set by the caller.
import type { SectionId } from './sectionsModel'
import { SECTION_LABEL } from './sectionsModel'

export interface SectionAction {
  label: string
  onClick: () => void
}

export interface CommandSectionProps {
  id: SectionId
  /** Dims to 60% when true (§9.7); the caller never passes true for Needs You. */
  dimmed?: boolean
  /** Entry animation delay in ms (§9.8 stagger). */
  staggerDelayMs?: number
  /** Right-aligned link beside the label — Recent's "View all" (§9.6). */
  headerAction?: SectionAction
  /** Below-rows affordance — Needs You's "Show all N" (§9.6). */
  footerAction?: SectionAction
  /** Marks the row list as an assertive live region — Needs You (§9.13). */
  live?: 'assertive'
  children: React.ReactNode
  className?: string
}

export function CommandSection(props: CommandSectionProps): React.JSX.Element {
  const { id, dimmed = false, staggerDelayMs = 0, headerAction, footerAction, live, children, className } = props
  const label = SECTION_LABEL[id]
  return (
    <section
      className={`ap-section ap-section--${id}${className ? ` ${className}` : ''}`}
      aria-label={label}
      data-dim={dimmed ? 'true' : 'false'}
      style={{ animationDelay: `${staggerDelayMs}ms` }}
    >
      <div className="ap-section-head">
        <span className="ap-section-label" aria-hidden="true">
          {label}
        </span>
        {headerAction ? (
          <button type="button" className="ap-section-action" onClick={headerAction.onClick}>
            {headerAction.label}
          </button>
        ) : null}
      </div>
      <div className="ap-section-rows" {...(live !== undefined ? { role: 'list', 'aria-live': live } : { role: 'list' })}>
        {children}
      </div>
      {footerAction ? (
        <button type="button" className="ap-section-showall" onClick={footerAction.onClick}>
          {footerAction.label}
        </button>
      ) : null}
    </section>
  )
}
