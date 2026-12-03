// Custody Pill (PRD 3.6 + 13.30). The small always-on-top controller shown on screen while
// SXCLAW has custody. It lives top-centre in each controlled display's overlay window; here
// it is a self-contained presentational component driven by the custody model, so the same
// pill renders in the overlay, in the onboarding illustration (§12.3), and in Storybook.
//
// Anatomy: a 16 px custody glyph in the state colour, the state text (type.label.m), the
// task title (text.tertiary, max 200 px), then size-s buttons that depend on the state —
// Pause / Take over (Esc Esc) / Hand back (Ctrl+Enter) / Resume / Stop (danger-ghost) /
// Approve / Deny. Awaiting approval expands to a 420 px compact Approval Card with a 400 ms
// arm delay on Approve. It drops in from y -12 with spring.snappy (T26); reduced motion
// makes that a 120 ms opacity fade and it is never removed while custody persists (6.11).
import { useEffect, useRef, useState } from 'react'
import { CUSTODY_ACTION_LABEL, custodyPillVisual, type CustodyAction, type CustodyState } from './custodyModel'
import { CustodyGlyph } from './CustodyGlyph'

export interface CustodyApproval {
  title: string
  consequence: string
}

export interface CustodyPillProps {
  state: CustodyState
  /** The running task title, truncated to 200 px (13.30). */
  taskTitle?: string
  /** Shown in the approval expansion when state is "approval". */
  approval?: CustodyApproval
  /** Fired when a pill button is pressed. */
  onAction?: (action: CustodyAction) => void
  /**
   * §13.30 dodging: horizontal translate (px) the overlay/driver commands (via computeDodge in
   * computer/dodgeModel) when the agent's next action targets a point under the pill. The pill
   * slides here with spring.smooth and the driver returns it to 0 (or omits it) afterwards.
   */
  dodgeOffsetX?: number
  className?: string
}

/** The Take over / Hand back keyboard hints, rendered as kbd caps (13.33). */
const ACTION_KEYS: Partial<Record<CustodyAction, string[]>> = {
  takeover: ['Esc', 'Esc'],
  handback: ['Ctrl', 'Enter'],
}

/** Approve is disabled for 400 ms after an approval appears, to defeat mis-clicks (13.30). */
const APPROVAL_ARM_MS = 400

export function CustodyPill({ state, taskTitle, approval, onAction, dodgeOffsetX, className }: CustodyPillProps): React.JSX.Element | null {
  const visual = custodyPillVisual(state)
  const [armed, setArmed] = useState(false)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (armTimer.current) clearTimeout(armTimer.current)
    if (state === 'approval') {
      setArmed(false)
      armTimer.current = setTimeout(() => setArmed(true), APPROVAL_ARM_MS)
    } else {
      setArmed(true)
    }
    return () => {
      if (armTimer.current) clearTimeout(armTimer.current)
    }
  }, [state])

  if (!visual.visible) return null

  const cls = ['custody-pill', visual.expands ? 'is-expanded' : '', className ?? ''].filter(Boolean).join(' ')

  // §13.30: the dodge offset rides a CSS custom property so the CSS `translate` (not `transform`,
  // which the drop-in animation owns) slides the pill. Omit it at rest so the default 0 applies.
  const rootStyle = {
    color: visual.color,
    ...(dodgeOffsetX ? { '--custody-dodge-x': `${dodgeOffsetX}px` } : {}),
  } as React.CSSProperties & Record<string, string>

  const button = (action: CustodyAction): React.JSX.Element => {
    const keys = ACTION_KEYS[action]
    const danger = action === 'stop'
    const primary = action === 'approve'
    const disabled = primary && !armed
    return (
      <button
        key={action}
        type="button"
        className={`custody-pill-btn${danger ? ' is-danger' : ''}${primary ? ' is-primary' : ''}`}
        onClick={() => onAction?.(action)}
        disabled={disabled}
      >
        <span>{CUSTODY_ACTION_LABEL[action]}</span>
        {keys ? (
          <span className="custody-pill-keys">
            {keys.map((k, i) => (
              <kbd key={`${k}-${i}`} className="custody-pill-kbd">
                {k}
              </kbd>
            ))}
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <div className={cls} data-custody={state} role="group" aria-label="Computer custody controls" style={rootStyle}>
      <div className="custody-pill-head">
        <CustodyGlyph state={state} size={16} />
        <span className="custody-pill-label">{visual.label}</span>
        {taskTitle && !visual.expands ? <span className="custody-pill-task">{taskTitle}</span> : null}
      </div>

      {visual.expands && approval ? (
        <div className="custody-pill-approval">
          <span className="custody-pill-approval-title">{approval.title}</span>
          <span className="custody-pill-approval-consequence">{approval.consequence}</span>
        </div>
      ) : null}

      <div className="custody-pill-actions">{visual.actions.map(button)}</div>
    </div>
  )
}
