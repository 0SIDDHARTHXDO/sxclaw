import type { ConfirmationRequest, PermissionGrantScope, RiskLevel } from '@openassist/shared-contracts'
import { ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface ApprovalDialogProps {
  request: ConfirmationRequest
  labels: {
    eyebrow: string
    approve: string
    deny: string
    paths: string
    scopes: string
    preview: string
    risk: string
    risks: Record<RiskLevel, string>
    reach: string
    expires: string
    remember: string
    rememberHint: string
    scopeOnce: string
    scopeTask: string
    scopeWorkspace: string
    scopeGlobal: string
  }
  onApprove: (grantScope: PermissionGrantScope | null) => void
  onDeny: () => void
}

// PRD §P8 risk tiers T0–T3 mapped HONESTLY onto the app's real four RiskLevels
// (no fabricated tier — this is a display of the real gateway value, RULE A/B).
const RISK_TIER: Record<RiskLevel, string> = {
  low: 'T0',
  medium: 'T1',
  high: 'T2',
  destructive: 'T3'
}

// The run's §30.1 permission mode chooses the DEFAULT "remember" scope. Trust this task means
// approvals persist for the task — so the dialog defaults to a task grant (its whole meaning),
// but only when a task actually exists. Otherwise 'once' is the safe default (nothing is
// remembered unless deliberately widened). The user can always change it.
const defaultRemember = (request: ConfirmationRequest): PermissionGrantScope | 'once' =>
  request.permissionMode === 'trust-task' && request.taskScoped === true
    ? 'task'
    : request.permissionMode === 'trust-workspace'
      ? 'workspace'
      : 'once'

export function ApprovalDialog({ request, labels, onApprove, onDeny }: ApprovalDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLElement | null>(null)
  const denyRef = useRef<HTMLButtonElement | null>(null)
  // Defaults from the run's permission mode; resets per request so a prior "Everywhere"
  // never carries over.
  const [remember, setRemember] = useState<PermissionGrantScope | 'once'>(() => defaultRemember(request))
  const titleId = `approval-title-${request.id}`
  const descriptionId = `approval-description-${request.id}`
  const preview = request.preview
  const tier = RISK_TIER[request.risk]
  // The tier CODE (T0–T3) is machine truth and stays literal (law 9), but the
  // risk WORD is a human classification, so it's localized (RULE B / R5) — a
  // Hindi user must not read a raw English enum on the safety-critical card.
  const riskLabel = labels.risks[request.risk]

  useEffect(() => {
    setRemember(defaultRemember(request))
  }, [request.id, request.permissionMode, request.taskScoped])

  // Return focus to wherever it was when the prompt appeared, once it closes.
  // The dialog mounts per request and unmounts on approve/deny, so a mount-only
  // capture restores the pre-prompt focus (WCAG 2.4.3). Declared before the
  // deny-focus effect so it captures the caller's focus, not the deny button.
  useEffect(() => {
    const restoreTo = document.activeElement as HTMLElement | null
    return () => { restoreTo?.focus?.() }
  }, [])

  useEffect(() => {
    denyRef.current?.focus()
  }, [request.id])

  // Escape denies; Tab is trapped inside the overlay so keyboard focus can never
  // slip behind a live permission prompt (PRD laws 12 + 15).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDeny()
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (root === null) return
      const focusable = root.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) return
      const active = document.activeElement
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onDeny])

  return (
    <div
      className="modal-backdrop approval-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDeny()
      }}
    >
      <section
        ref={dialogRef}
        className="approval-dialog"
        data-risk={request.risk}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <header>
          <span className="approval-icon" aria-hidden>
            <ShieldAlert size={17} />
          </span>
          <div>
            <small>{labels.eyebrow}</small>
            <h2 id={titleId}>{request.title}</h2>
          </div>
          <span className="approval-tier" data-risk={request.risk} title={`${labels.risk}: ${riskLabel}`}>
            <span className="approval-tier-code">{tier}</span>
            <span className="approval-tier-risk">{riskLabel}</span>
          </span>
        </header>

        <div className="approval-body">
          {/* Two-axis scoped trust (PRD law 7): Reach = what it can touch (real
              action category, shown as machine truth, law 9) × Risk tier above. */}
          <div className="approval-reach">
            <span className="approval-reach-label">{labels.reach}</span>
            <code className="approval-reach-value">{request.category}</code>
          </div>

          <p id={descriptionId} className="approval-description">
            {request.description}
          </p>

          {request.paths.length > 0 && (
            <section className="approval-section">
              <h3>{labels.paths}</h3>
              <ul className="approval-paths">
                {request.paths.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            </section>
          )}

          {request.scopes.length > 0 && (
            <section className="approval-section">
              <h3>{labels.scopes}</h3>
              <ul className="approval-scopes">
                {request.scopes.map((scope) => (
                  <li key={scope}>{scope}</li>
                ))}
              </ul>
            </section>
          )}

          {preview !== undefined && preview.length > 0 && (
            <section className="approval-section">
              <h3>{labels.preview}</h3>
              <pre className="approval-preview" tabIndex={0}>
                {preview}
              </pre>
            </section>
          )}

          <small className="approval-expiry">{labels.expires}</small>
        </div>

        <fieldset className="approval-remember">
          <legend>{labels.remember}</legend>
          {([
            ['once', labels.scopeOnce],
            // A task-scoped grant only means something when this action belongs to a durable
            // task, so the option is hidden otherwise rather than silently degrading.
            ...(request.taskScoped === true ? ([[ 'task', labels.scopeTask ]] as const) : []),
            ['workspace', labels.scopeWorkspace],
            ['global', labels.scopeGlobal]
          ] as const).map(([value, label]) => (
            <label key={value} className="approval-remember-option">
              <input
                type="radio"
                name={`approval-remember-${request.id}`}
                value={value}
                checked={remember === value}
                onChange={() => setRemember(value)}
              />
              <span>{label}</span>
            </label>
          ))}
          <small className="approval-remember-hint">{labels.rememberHint}</small>
        </fieldset>

        <div className="dialog-actions approval-actions">
          <button ref={denyRef} type="button" className="secondary-button" onClick={onDeny}>
            {labels.deny}
          </button>
          <button
            type="button"
            className={
              request.risk === 'destructive'
                ? 'primary-button approval-danger'
                : request.risk === 'high'
                  ? 'primary-button approval-caution'
                  : 'primary-button'
            }
            onClick={() => onApprove(remember === 'once' ? null : remember)}
          >
            {labels.approve}
          </button>
        </div>
      </section>
    </div>
  )
}
