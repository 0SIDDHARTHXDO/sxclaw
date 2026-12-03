// Task Summary screen (PRD §10.10) — the Task screen when no run is live. A header strip (objective,
// state, last-run time, step progress), then the Completion Summary (Outcome + Outputs tray + actions,
// §10.9), then the last run's Step Track on the left with the Live Surface Replay pane on the right,
// and the Scrubber at the end of the run. Additive Aperture screen composed from the tested mission
// building blocks. The Replay pane is an honest foundation placeholder until §10.4 Live Surface
// streaming lands — it is NOT a faked replay. Older runs would live in the Inspector Overview tab.
import './tasks.css'
import { CompletionSummary } from '../mission/CompletionSummary'
import { StepTrack } from '../mission/StepTrack'
import { Scrubber } from '../mission/Scrubber'
import { taskSummaryHeader } from './taskSummaryModel'
import type { RunStore, Id } from '../runtime'

export interface TaskSummaryScreenProps {
  store: RunStore
  runId: Id
  /** Task objective headline (one-line ellipsis). */
  objective: string
  /** Injected clock for the "last run" relative time (determinism). */
  nowMs: number
}

export function TaskSummaryScreen({ store, runId, objective, nowMs }: TaskSummaryScreenProps): React.JSX.Element {
  const header = taskSummaryHeader(store, runId, objective, nowMs)
  if (!header) {
    return (
      <div className="ap-task-summary ap-task-summary--empty">
        <p className="ap-task-summary-note" role="note">This task has no run yet.</p>
      </div>
    )
  }
  return (
    <div className="ap-task-summary">
      <header className="ap-task-summary-head">
        <h1 className="ap-task-summary-objective" title={header.objective}>{header.objective}</h1>
        <div className="ap-task-summary-meta">
          <span className="ap-task-summary-state">{header.stateLabel}</span>
          <span className="ap-task-summary-sep" aria-hidden="true">·</span>
          <span className="ap-task-summary-lastrun">{header.lastRunLabel}</span>
          <span className="ap-task-summary-sep" aria-hidden="true">·</span>
          <span className="ap-task-summary-steps t-mono-xs">{header.stepProgress}</span>
        </div>
      </header>
      <CompletionSummary store={store} runId={runId} />
      <div className="ap-task-summary-body">
        <div className="ap-task-summary-track">
          <StepTrack store={store} runId={runId} />
        </div>
        <div className="ap-task-summary-replay" role="img" aria-label="Live Surface replay (foundation)">
          <span className="ap-task-summary-replay-label">Replay</span>
          <span className="ap-task-summary-replay-note">Live Surface replay arrives with §10.4 streaming.</span>
        </div>
      </div>
      <Scrubber store={store} runId={runId} />
    </div>
  )
}
