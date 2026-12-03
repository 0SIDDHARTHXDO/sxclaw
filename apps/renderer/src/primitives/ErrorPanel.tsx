// Error Panel (PRD 13.35). A surface.errorSubtle box (1px red-400 @35%, radius.m, 12px
// pad) with a 16px red cross glyph, a title (type.label.m) saying what happened, and a
// body (type.body.s) saying why and what to do. Actions: Retry (secondary s), an
// optional fixing action ("Open settings"), Show details (ghost) revealing code/message/
// time/correlation id in mono.xs with Copy details, and Report (a prefilled report the
// user reviews). Network errors auto-retry with 1/2/5/10s backoff, showing "Retrying in
// N s" in mono. Variants: inline (one 32px row), panel (default), blocking (fills the
// reading column with e.g. Restart runtime + Open logs). role=alert when the user's
// action caused it, else role=status. Arithmetic lives in errorPanelModel; DOM is here.
import { useEffect, useRef, useState } from 'react'
import { XCircle } from 'lucide-react'
import { Button, type ButtonVariant } from './Button'
import {
  errorRole,
  formatErrorDetails,
  initAutoRetry,
  retryCountdownLabel,
  retryFailed,
  tickAutoRetry,
  type AutoRetryState,
  type ErrorCause,
  type ErrorDetails,
  type ErrorPanelVariant,
} from './errorPanelModel'

export interface ErrorPanelAction {
  label: string
  onClick?: () => void
  variant?: ButtonVariant
  leadingIcon?: React.ReactNode
}

export interface ErrorPanelLabels {
  retry?: string
  showDetails?: string
  hideDetails?: string
  copyDetails?: string
  copied?: string
  report?: string
}

export interface ErrorPanelProps {
  /** What happened, e.g. "Couldn't load tasks". */
  title: string
  /** Why, in plain language, and what to do. Omitted on inline rows. */
  description?: string
  variant?: ErrorPanelVariant
  /** `user` => role=alert (assertive); `system` (default) => role=status. */
  cause?: ErrorCause
  /** Shows Retry (secondary s) and, with `autoRetry`, drives the backoff countdown. */
  onRetry?: () => void
  /** A single fixing action when one exists ("Open settings"). */
  fixAction?: ErrorPanelAction
  /** Extra actions, e.g. blocking's Restart runtime + Open logs. */
  actions?: ErrorPanelAction[]
  /** Reveals code/message/time/correlation id with Copy details. */
  details?: ErrorDetails
  /** Opens a prefilled report the user reviews before anything is sent. */
  onReport?: () => void
  /** Enable network auto-retry (1/2/5/10s then stop); fires onRetry each time. */
  autoRetry?: boolean
  labels?: ErrorPanelLabels
  className?: string
  id?: string
  'aria-label'?: string
}
export function ErrorPanel(props: ErrorPanelProps): React.JSX.Element {
  const { title, description, variant = 'panel', cause = 'system' } = props
  const { onRetry, fixAction, actions, details, onReport, autoRetry = false, className, id } = props
  const ariaLabel = props['aria-label']
  const role = errorRole(cause)

  const L = {
    retry: props.labels?.retry ?? 'Retry',
    showDetails: props.labels?.showDetails ?? 'Show details',
    hideDetails: props.labels?.hideDetails ?? 'Hide details',
    copyDetails: props.labels?.copyDetails ?? 'Copy details',
    copied: props.labels?.copied ?? 'Copied',
    report: props.labels?.report ?? 'Report',
  }

  const [showDetails, setShowDetails] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)
  useEffect(() => () => { if (copyTimer.current != null) window.clearTimeout(copyTimer.current) }, [])

  const detailsText = details ? formatErrorDetails(details) : ''
  const copyDetails = (): void => {
    try { void navigator.clipboard?.writeText(detailsText) } catch { /* clipboard unavailable */ }
    setCopied(true)
    if (copyTimer.current != null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopied(false), 1500)
  }

  // Network auto-retry: tick once a second; fire onRetry at zero, then schedule the next
  // backoff (optimistic — a successful retry unmounts this panel and clears the timer).
  const onRetryRef = useRef(onRetry)
  onRetryRef.current = onRetry
  const [retry, setRetry] = useState<AutoRetryState | null>(() => (autoRetry && onRetry ? initAutoRetry() : null))
  useEffect(() => {
    setRetry(autoRetry && onRetryRef.current ? initAutoRetry() : null)
  }, [autoRetry])
  useEffect(() => {
    if (!autoRetry) return
    const timer = window.setInterval(() => {
      setRetry((prev) => {
        if (!prev || prev.phase === 'stopped') return prev
        const next = tickAutoRetry(prev)
        if (next.phase === 'firing') {
          onRetryRef.current?.()
          return retryFailed(next)
        }
        return next
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [autoRetry])

  const handleRetry = (): void => {
    onRetryRef.current?.()
    if (autoRetry) setRetry(initAutoRetry())
  }
  const countdown = retry && retry.phase === 'counting' ? retryCountdownLabel(retry.secondsLeft) : null
// @ERR-RENDER
  const glyph = <XCircle className="ap-errpanel-glyph" size={16} strokeWidth={2} aria-hidden="true" />

  if (variant === 'inline') {
    return (
      <div
        id={id}
        role={role}
        aria-atomic={false}
        aria-label={ariaLabel}
        className={`ap-errpanel is-inline${className ? ` ${className}` : ''}`}
      >
        {glyph}
        <span className="ap-errpanel-inline-msg">{title}</span>
        <div className="ap-errpanel-actions">
          {countdown ? <span className="ap-errpanel-countdown" aria-live="off">{countdown}</span> : null}
          {onRetry ? <Button variant="secondary" size="s" onClick={handleRetry}>{L.retry}</Button> : null}
          {fixAction ? (
            <Button variant={fixAction.variant ?? 'secondary'} size="s" leadingIcon={fixAction.leadingIcon} onClick={fixAction.onClick}>
              {fixAction.label}
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div
      id={id}
      role={role}
      aria-atomic={false}
      aria-label={ariaLabel}
      className={`ap-errpanel${variant === 'blocking' ? ' is-blocking' : ''}${className ? ` ${className}` : ''}`}
    >
      <div className="ap-errpanel-head">
        {glyph}
        <p className="ap-errpanel-title">{title}</p>
      </div>
      {description ? <p className="ap-errpanel-body">{description}</p> : null}
      {details && showDetails ? (
        <div className="ap-errpanel-details" aria-live="off">
          <pre className="ap-errpanel-detail-text">{detailsText}</pre>
          <div className="ap-errpanel-detail-actions">
            <Button variant="ghost" size="s" onClick={copyDetails}>{copied ? L.copied : L.copyDetails}</Button>
          </div>
        </div>
      ) : null}
      <div className="ap-errpanel-actions">
        {countdown ? <span className="ap-errpanel-countdown" aria-live="off">{countdown}</span> : null}
        {onRetry ? <Button variant="secondary" size="s" onClick={handleRetry}>{L.retry}</Button> : null}
        {fixAction ? (
          <Button variant={fixAction.variant ?? 'secondary'} size="s" leadingIcon={fixAction.leadingIcon} onClick={fixAction.onClick}>
            {fixAction.label}
          </Button>
        ) : null}
        {(actions ?? []).map((a, i) => (
          <Button key={i} variant={a.variant ?? 'secondary'} size="s" leadingIcon={a.leadingIcon} onClick={a.onClick}>
            {a.label}
          </Button>
        ))}
        {details ? (
          <Button variant="ghost" size="s" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>
            {showDetails ? L.hideDetails : L.showDetails}
          </Button>
        ) : null}
        {onReport ? <Button variant="ghost" size="s" onClick={onReport}>{L.report}</Button> : null}
      </div>
    </div>
  )
}
