// Completion Summary (PRD §10.9) — the terminal-run surface. When a run reaches completed / failed /
// stopped, the Steer Bar area gives way to this: the outcome headline with its Aperture Core glyph,
// the agent's final answer (completed) or one-sentence "what happened" (failed/stopped) with an
// expander, the Outputs tray, the "What changed" counts that double as timeline filters, the
// completed / not-completed step lists (failure & stop), the per-outcome action buttons, and a polite
// live-region hand-back line announced once as custody returns. Presentation only — every value comes
// from completionModel over the runtime store; this component stays a thin, DOM-only view.
import { useState } from 'react'
import { Check, File, FileText, Link2, Minus } from 'lucide-react'
import { StateDot } from '../aperture'
import { getRun, type ActionKind, type Id, type Output, type RunStore } from '../runtime'
import {
  HANDBACK_ANNOUNCEMENT, clampLines, outcomeHead, outputActions, stepBreakdown, summaryActions,
  summaryKind, summaryRegionLabel, whatChanged, type OutputActionId,
} from './completionModel'

export interface CompletionSummaryProps {
  store: RunStore
  runId: Id
  /** A "What changed" chip was clicked — the count row doubles as a Step Track / Scrubber filter. */
  onFilter?: (kind: ActionKind) => void
  /** A summary action button (Re-run, Retry step, Resume from here, …) was chosen. */
  onAction?: (id: string) => void
  /** An output-chip action (Open, Reveal in folder, Copy path, Copy, Copy link) was chosen. */
  onOutputAction?: (output: Output, action: OutputActionId) => void
  className?: string
}

const OUTPUT_GLYPH = { file: File, text: FileText, link: Link2 } as const

export function CompletionSummary(props: CompletionSummaryProps): React.JSX.Element | null {
  const { store, runId, onFilter, onAction, onOutputAction, className } = props
  const [showAll, setShowAll] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const run = getRun(store, runId)
  const kind = run ? summaryKind(run) : null
  if (!run || !kind) return null

  const head = outcomeHead(store, run)
  const actions = summaryActions(kind)
  const changes = whatChanged(store, run)
  const outputs = run.outputs
  const answer = kind === 'completed' ? clampLines(run.summary ?? '') : null
  const fullAnswer = kind === 'completed' ? clampLines(run.summary ?? '', Number.POSITIVE_INFINITY) : null
  const breakdown = kind === 'completed' ? null : stepBreakdown(store, run)
  const answerLines = showAll && fullAnswer ? fullAnswer.lines : answer?.lines ?? []
  /* @APPEND-SUMMARY-BODY */
  return (
    <section
      className={`ap-summary ap-summary--${kind}${className ? ` ${className}` : ''}`}
      data-kind={kind}
      role="region"
      aria-label={summaryRegionLabel(head)}
    >
      <header className="ap-summary-h">
        <StateDot state={head.core} size={22} />
        <h2 className="ap-summary-headline t-title-l">{head.headline}</h2>
      </header>

      {answer ? (
        <div className="ap-summary-answer">
          <div className="ap-summary-answer-body t-body-l">
            {answerLines.length > 0
              ? answerLines.map((ln, i) => (
                  <p className="ap-summary-answer-line" key={i}>{ln === '' ? ' ' : ln}</p>
                ))
              : <p className="ap-summary-answer-line ap-summary-answer-empty">No summary.</p>}
          </div>
          {answer.truncated ? (
            <button type="button" className="ap-summary-showall t-label-s" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show less' : `Show all (${answer.hiddenCount} more)`}
            </button>
          ) : null}
        </div>
      ) : null}

      {kind !== 'completed' && run.error ? (
        <div className="ap-summary-answer">
          <p className="ap-summary-what t-body-l">{run.error.title}</p>
          {run.error.body || run.error.details ? (
            <>
              <button type="button" className="ap-summary-showall t-label-s" onClick={() => setShowDetails((v) => !v)}>
                {showDetails ? 'Hide details' : 'Show details'}
              </button>
              {showDetails ? (
                <pre className="ap-summary-details t-mono-xs">
                  {run.error.body}{run.error.details ? `\n\n${run.error.details}` : ''}
                </pre>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      {/* @APPEND-SUMMARY-BODY-2 */}
      {outputs.length > 0 ? (
        <div className="ap-summary-sec">
          <h3 className="ap-summary-sec-h t-caps-xs">Outputs</h3>
          <ul className="ap-summary-outputs" role="list">
            {outputs.map((o) => {
              const Glyph = OUTPUT_GLYPH[o.kind]
              return (
                <li className="ap-summary-output" key={o.outputId} data-kind={o.kind}>
                  <span className="ap-summary-output-face">
                    <Glyph size={14} absoluteStrokeWidth aria-hidden="true" />
                    <span className="ap-summary-output-label t-body-s" title={o.label}>{o.label}</span>
                  </span>
                  <div className="ap-summary-output-actions">
                    {outputActions(o).map((a) => (
                      <button
                        type="button"
                        key={a.id}
                        className="ap-summary-output-btn t-label-s"
                        onClick={() => onOutputAction?.(o, a.id)}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {changes.length > 0 ? (
        <div className="ap-summary-sec">
          <h3 className="ap-summary-sec-h t-caps-xs">What changed</h3>
          <div className="ap-summary-changes">
            {changes.map((c) => (
              <button
                type="button"
                key={c.kind}
                className="ap-summary-change t-body-s"
                onClick={() => onFilter?.(c.kind)}
                title={`Filter the timeline to ${c.label}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {/* @APPEND-SUMMARY-BODY-3 */}
      {breakdown ? (
        <div className="ap-summary-sec ap-summary-breakdown">
          <div className="ap-summary-col">
            <h3 className="ap-summary-sec-h t-caps-xs">Completed</h3>
            {breakdown.completed.length > 0 ? (
              <ul className="ap-summary-steps" role="list">
                {breakdown.completed.map((s) => (
                  <li className="ap-summary-step" key={s.stepId} data-done="true">
                    <Check size={13} absoluteStrokeWidth aria-hidden="true" />
                    <span className="t-body-s">{s.title}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="ap-summary-note t-body-s">Nothing completed.</p>}
          </div>
          <div className="ap-summary-col">
            <h3 className="ap-summary-sec-h t-caps-xs">Not completed</h3>
            {breakdown.notCompleted.length > 0 ? (
              <ul className="ap-summary-steps" role="list">
                {breakdown.notCompleted.map((s) => (
                  <li className="ap-summary-step" key={s.stepId} data-done="false">
                    <Minus size={13} absoluteStrokeWidth aria-hidden="true" />
                    <span className="t-body-s">{s.title}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="ap-summary-note t-body-s">Everything completed.</p>}
          </div>
        </div>
      ) : null}

      <div className="ap-summary-actions">
        {actions.map((a) => (
          <button
            type="button"
            key={a.id}
            className="ap-summary-btn"
            data-primary={a.primary ? 'true' : 'false'}
            onClick={() => onAction?.(a.id)}
          >
            {a.label}
          </button>
        ))}
      </div>

      <div className="visually-hidden" role="status" aria-live="polite">{HANDBACK_ANNOUNCEMENT}</div>
    </section>
  )
}
