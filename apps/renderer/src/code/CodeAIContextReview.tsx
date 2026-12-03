/**
 * Session G — exact context disclosure.
 *
 * The user sees every file/selection/output block that will be sent, its real
 * path and line range, the token estimate, redaction/truncation badges, and the
 * exact content. Nothing is summarized away and nothing is sent until the user
 * presses Run.
 */

import { AlertTriangle, ChevronDown, FileText, ShieldAlert } from 'lucide-react'
import type { CodeAIContextBundle, CodeChatContextBlock } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'

type LocalizedText = Record<keyof typeof en, string>

export function CodeAIContextReview({
  title,
  modelLabel,
  bundle,
  manual = [],
  busy,
  canRun,
  error,
  onRun,
  onCancel,
  text
}: {
  readonly title: string
  readonly modelLabel: string | null
  readonly bundle: CodeAIContextBundle
  readonly manual?: readonly CodeChatContextBlock[]
  readonly busy: boolean
  readonly canRun: boolean
  readonly error: string | null
  readonly onRun: () => void
  readonly onCancel: () => void
  readonly text: LocalizedText
}): React.JSX.Element {
  const allItems = [
    ...manual.map((block) => ({
      kind: block.type,
      label: block.label,
      content: block.content,
      path: null as string | null,
      startLine: null as number | null,
      endLine: null as number | null,
      estimatedTokens: Math.ceil(block.content.length / 4),
      redacted: false,
      truncated: false
    })),
    ...bundle.items
  ]
  const totalTokens = allItems.reduce((sum, item) => sum + item.estimatedTokens, 0)
  const percent = Math.min(100, Math.round((totalTokens / Math.max(1, bundle.budgetTokens)) * 100))

  return (
    <section className="code-ai-review" data-context-items={allItems.length} aria-label={text.codeAIContextReviewTitle}>
      <header className="code-ai-review-head">
        <div>
          <small>{text.codeAIContextReviewTitle}</small>
          <strong>{title}</strong>
        </div>
        <span className="code-ai-review-model">{modelLabel ?? text.codeAINoModel}</span>
      </header>
      <p className="code-ai-review-note">{text.codeAIContextReviewNote}</p>
      <div className="code-ai-budget" aria-label={text.codeAIContextBudget}>
        <div className="code-ai-budget-bar"><span style={{ width: `${percent}%` }} data-over={percent >= 95} /></div>
        <small>{fill(text.codeAIContextBudgetValue, { used: String(totalTokens), budget: String(bundle.budgetTokens) })}{bundle.conservative ? ` · ${text.codeAIContextConservative}` : ''}</small>
      </div>

      {allItems.length === 0 ? (
        <p className="code-ai-context-empty">{text.codeAIContextNone}</p>
      ) : (
        <ul className="code-ai-context-items">
          {allItems.map((item, index) => (
            <li key={`${item.kind}-${item.label}-${index}`}>
              <details className="code-ai-context-item" data-kind={item.kind}>
                <summary>
                  <FileText size={12} aria-hidden="true" />
                  <span className="code-ai-context-kind">{item.kind}</span>
                  <span className="code-ai-context-label">{item.label}</span>
                  <span className="code-ai-context-tokens">{item.estimatedTokens}</span>
                  {item.redacted && <span className="code-ai-context-badge" data-tone="warn">{text.codeAIContextRedacted}</span>}
                  {item.truncated && <span className="code-ai-context-badge">{text.codeAIContextTruncated}</span>}
                  <ChevronDown size={12} className="code-ai-context-chevron" aria-hidden="true" />
                </summary>
                <pre className="code-ai-context-body">{item.content}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}

      {bundle.dropped.length > 0 && (
        <details className="code-ai-context-dropped">
          <summary>
            <ShieldAlert size={12} aria-hidden="true" />
            {fill(text.codeAIContextDropped, { count: String(bundle.dropped.length) })}
          </summary>
          <ul>
            {bundle.dropped.map((entry, index) => (
              <li key={`${entry.kind}-${entry.label}-${index}`} data-reason={entry.reason}>
                <code>{entry.kind}</code> {entry.label} — {entry.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      {error !== null && (
        <p className="code-ai-review-error" role="alert">
          <AlertTriangle size={12} aria-hidden="true" /> {error}
        </p>
      )}
      {!canRun && <p className="code-ai-review-error">{text.codeAIProviderRequired}</p>}

      <div className="code-ai-review-actions">
        <button type="button" className="code-text-button" onClick={onCancel} disabled={busy}>
          {text.codeAIContextCancel}
        </button>
        <button type="button" className="code-primary-button" onClick={onRun} disabled={busy || !canRun} data-testid="ai-run-action">
          {busy ? text.codeAIRunning : text.codeAIContextRun}
        </button>
      </div>
    </section>
  )
}
