import type { BatchConfirmationRequest, PermissionGrantScope, RiskLevel } from '@openassist/shared-contracts'
import { ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface BatchApprovalDialogProps {
  request: BatchConfirmationRequest
  labels: {
    eyebrow: string
    approve: string // contains {count}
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
    batchIntro: string
    batchItems: string
    batchChecked: string
  }
  onApprove: (approvedItemIds: readonly string[], grantScope: PermissionGrantScope | null) => void
  onDeny: () => void
}

const RISK_TIER: Record<RiskLevel, string> = {
  low: 'T0',
  medium: 'T1',
  high: 'T2',
  destructive: 'T3'
}

const fillCount = (template: string, count: number): string => template.replace('{count}', String(count))

/**
 * §30.2 "Batching": consecutive same-category actions within one agent step are one
 * approval with an expandable list and per-item checkboxes. Every item starts checked
 * (the common case is "do all of these"); unchecking an item denies exactly that
 * action. The same focus-trap / Escape-denies / focus-restore contract as the single
 * ApprovalDialog applies here.
 */
export function BatchApprovalDialog({ request, labels, onApprove, onDeny }: BatchApprovalDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLElement | null>(null)
  const denyRef = useRef<HTMLButtonElement | null>(null)
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(request.items.map((item) => item.id)))
  const [remember, setRemember] = useState<PermissionGrantScope | 'once'>(() =>
    request.permissionMode === 'trust-task' && request.taskScoped === true
      ? 'task'
      : request.permissionMode === 'trust-workspace'
        ? 'workspace'
        : 'once'
  )
  const titleId = `batch-approval-title-${request.id}`
  const descriptionId = `batch-approval-description-${request.id}`
  const tier = RISK_TIER[request.risk]

  // Restore focus to the pre-prompt element once this dialog closes (WCAG 2.4.3).
  useEffect(() => {
    const restoreTo = document.activeElement as HTMLElement | null
    return () => { restoreTo?.focus?.() }
  }, [])

  useEffect(() => {
    denyRef.current?.focus()
  }, [request.id])

  // Escape denies ALL; Tab stays trapped inside a live permission prompt.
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

  const toggle = (id: string, next: boolean): void => {
    setChecked((current) => {
      const updated = new Set(current)
      if (next) updated.add(id)
      else updated.delete(id)
      return updated
    })
  }

  const checkedCount = checked.size
  // Never offer "approve 0": with nothing checked the only honest action is deny all.
  const canApprove = checkedCount > 0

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
        className="approval-dialog approval-dialog--batch"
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
          <span className="approval-tier" data-risk={request.risk} title={`${labels.risk}: ${labels.risks[request.risk]}`}>
            <span className="approval-tier-code">{tier}</span>
            <span className="approval-tier-risk">{labels.risks[request.risk]}</span>
          </span>
        </header>

        <div className="approval-body">
          <div className="approval-reach">
            <span className="approval-reach-label">{labels.reach}</span>
            <code className="approval-reach-value">{request.category}</code>
          </div>

          <p id={descriptionId} className="approval-description">
            {labels.batchIntro} {request.description}
          </p>

          <section className="approval-section" aria-label={labels.batchItems}>
            <h3>{labels.batchItems}</h3>
            <ul className="approval-batch-items">
              {request.items.map((item) => {
                const itemChecked = checked.has(item.id)
                return (
                  <li key={item.id} className="approval-batch-item" data-checked={itemChecked}>
                    <label className="approval-batch-check">
                      <input
                        type="checkbox"
                        checked={itemChecked}
                        onChange={(event) => toggle(item.id, event.target.checked)}
                        aria-label={`${labels.batchChecked}: ${item.title}`}
                      />
                      <span className="approval-batch-text">
                        <strong>{item.title}</strong>
                        <small>{item.description}</small>
                        {item.paths.length > 0 && (
                          <details>
                            <summary>{labels.paths}</summary>
                            <ul className="approval-paths">
                              {item.paths.map((path) => (
                                <li key={path}>{path}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {item.preview !== undefined && item.preview.length > 0 && (
                          <details>
                            <summary>{labels.preview}</summary>
                            <pre className="approval-preview" tabIndex={0}>
                              {item.preview}
                            </pre>
                          </details>
                        )}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>

          <small className="approval-expiry">{labels.expires}</small>
        </div>

        <fieldset className="approval-remember">
          <legend>{labels.remember}</legend>
          {([
            ['once', labels.scopeOnce],
            ...(request.taskScoped === true ? ([[ 'task', labels.scopeTask ]] as const) : []),
            ['workspace', labels.scopeWorkspace],
            ['global', labels.scopeGlobal]
          ] as const).map(([value, label]) => (
            <label key={value} className="approval-remember-option">
              <input
                type="radio"
                name={`batch-approval-remember-${request.id}`}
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
            disabled={!canApprove}
            onClick={() => onApprove([...checked], remember === 'once' ? null : remember)}
          >
            {fillCount(labels.approve, checkedCount)}
          </button>
        </div>
      </section>
    </div>
  )
}
