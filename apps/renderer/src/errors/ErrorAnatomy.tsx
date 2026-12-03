// §31 standard error anatomy — the ONE card every surface uses to explain a failure:
// What happened (title) → Why (cause) → What SXCLAW tried → What you can do (1–3 real
// actions) → an expandable, copyable Details view holding the raw cause. Presentation
// only: every decision (title, tone, which actions, whether a Details block exists) comes
// from errorModel/errorStrings over the SxError contract, so this stays a thin DOM view
// (the repo's vitest suite is node-only; the logic is unit-tested, this is covered by
// typecheck + Playwright). Tone follows shape + word first and colour only reinforces
// (§32): the title states the problem, the icon shape distinguishes transient vs hard.
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle } from 'lucide-react'
import type { SxError, SxErrorAction } from '@openassist/shared-contracts'
import { errorView } from './errorModel'
import type { ErrorChrome } from './errorStrings'

export interface ErrorAnatomyProps {
  error: SxError
  /** Localized card chrome (headings + Details controls) — see buildErrorChrome. */
  chrome: ErrorChrome
  /** A Next action was chosen. Omit on surfaces with no real handler for the actions —
   *  the buttons then do not render at all, so there is never a dead control. */
  onAction?: (action: SxErrorAction) => void
  /** Resolves an action id to its localized label — see buildActionLabel. Required
   *  (with onAction) for the actions row to render. */
  actionLabel?: (id: string) => string
  /** Dismiss affordance (the × ). Omit where the host owns dismissal. */
  onDismiss?: () => void
  className?: string
}

export function ErrorAnatomy(props: ErrorAnatomyProps): React.JSX.Element {
  const { error, chrome, onAction, actionLabel, onDismiss, className } = props
  const [showDetails, setShowDetails] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])

  const view = errorView(error)
  // Shape carries meaning before colour (§32): a circle for a transient/retryable
  // warning, a triangle for a hard failure.
  const Icon = view.tone === 'warning' ? AlertCircle : AlertTriangle
  const showActions = Boolean(onAction && actionLabel) && view.actions.length > 0

  const copyRaw = (): void => {
    if (view.raw === null) return
    void navigator.clipboard?.writeText(view.raw)
    setCopied(true)
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopied(false), 1600)
  }

  return (
    <section
      className={`ap-error ap-error--${view.tone}${className ? ` ${className}` : ''}`}
      data-tone={view.tone}
      role="alert"
    >
      <header className="ap-error-h">
        <Icon size={15} absoluteStrokeWidth aria-hidden="true" />
        <p className="ap-error-what t-body-l">{view.title}</p>
        {onDismiss ? (
          <button type="button" className="ap-error-dismiss" onClick={onDismiss} aria-label={chrome.dismiss}>
            ×
          </button>
        ) : null}
      </header>

      <p className="ap-error-why t-body-s">{view.why}</p>

      {view.tried.length > 0 ? (
        <div className="ap-error-tried">
          <h3 className="ap-error-sec-h t-caps-xs">{chrome.tried}</h3>
          <ul className="ap-error-tried-list" role="list">
            {view.tried.map((line, i) => (
              <li className="t-body-s" key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {showActions ? (
        <div className="ap-error-actions">
          {view.actions.map((a) => (
            <button type="button" key={a.id} className="ap-error-btn t-label-s" onClick={() => onAction?.(a)}>
              {actionLabel?.(a.id) ?? a.id}
            </button>
          ))}
        </div>
      ) : null}

      {view.hasDetails ? (
        <div className="ap-error-details-wrap">
          <button
            type="button"
            className="ap-error-showdetails t-label-s"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((v) => !v)}
          >
            {showDetails ? chrome.hideDetails : chrome.showDetails}
          </button>
          {showDetails ? (
            <div className="ap-error-details">
              <pre className="ap-error-raw t-mono-xs">{view.raw}</pre>
              <button type="button" className="ap-error-copy t-label-s" onClick={copyRaw}>
                {copied ? chrome.copied : chrome.copy}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
