// Automation run history (PRD §11.8): the 360 px right column of the detail — the last 50 runs,
// each showing a result state glyph, the result word, the absolute start time, the run duration,
// and a one-line output summary. A failed run surfaces its reason on the second line. The list is
// already most-recent-first from the model; it is capped at MAX_RUN_HISTORY for display. Docks as
// a fixed right column at ≥1280 px and folds below the Automation Sentence under that (§11.8 §13).
import {
  CheckCircle2, XCircle, Loader, MinusCircle, History, type LucideIcon,
} from 'lucide-react'
import {
  type AutomationRun, type RunResult,
  RESULT_WORD, MAX_RUN_HISTORY, absoluteTimeLabel, durationLabel, runOutputsLabel,
} from './automationsModel'

const RESULT_ICON: Record<RunResult, LucideIcon> = {
  ok: CheckCircle2, failed: XCircle, running: Loader, skipped: MinusCircle,
}

export interface AutomationRunHistoryProps {
  runs: readonly AutomationRun[]
  now: number
}
// @APPEND-AUTOHISTORY
export function AutomationRunHistory(props: AutomationRunHistoryProps): React.JSX.Element {
  const { runs } = props
  const shown = runs.slice(0, MAX_RUN_HISTORY)

  return (
    <div className="ap-auto-history" aria-label="Run history">
      <div className="ap-auto-history-head">
        <History size={13} aria-hidden />
        <span className="ap-auto-history-title t-label-m">Last {MAX_RUN_HISTORY} runs</span>
        <span className="ap-auto-history-count t-mono-xs">{shown.length}</span>
      </div>
      {shown.length === 0 ? (
        <p className="ap-auto-history-empty t-body-s">No runs yet. This automation hasn’t fired.</p>
      ) : (
        <ol className="ap-auto-history-list">
          {shown.map((r) => {
            const Glyph = RESULT_ICON[r.result]
            return (
              <li key={r.id} className="ap-auto-run">
                <span className={`ap-auto-run-glyph is-${r.result}`} aria-hidden>
                  <Glyph size={14} {...(r.result === 'running' ? { className: 'ap-spin' } : {})} />
                </span>
                <span className="ap-auto-run-main">
                  <span className="ap-auto-run-line1">
                    <span className="ap-auto-run-word t-label-m">{RESULT_WORD[r.result]}</span>
                    <span className="ap-auto-run-time t-mono-xs">{absoluteTimeLabel(r.startedAt)}</span>
                  </span>
                  <span className="ap-auto-run-line2 t-mono-xs">
                    <span className="ap-auto-run-dur">{durationLabel(r.durationMs)}</span>
                    <span className="ap-auto-run-sep" aria-hidden>·</span>
                    <span className="ap-auto-run-outputs">{runOutputsLabel(r)}</span>
                  </span>
                  {r.reason ? <span className="ap-auto-run-reason t-body-s">{r.reason}</span> : null}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
