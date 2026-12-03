// Task Summary header model (PRD §10.10 + the /tasks/:taskId route table). Pure, node-tested, DOM-free
// (renderer node vitest env). Decides whether the Task screen shows Mission Control (a run is live) or
// the Summary layout (no live run), and projects the task's last run into the Summary header strip
// (objective, state, last-run time, step progress). No Date.now — callers pass nowMs. The Outcome /
// Outputs tray + action buttons come from completionModel; this owns only the header above them.
import {
  getRun, completedStepCount,
  type RunState, type RunStore, type Id, type RunStatus,
} from '../runtime'
import { formatRelativeTime } from './taskFormat'

// A run is "live" (→ Mission Control layout) until it reaches a terminal state; a terminal run
// (completed / failed / stopped) shows the Summary layout instead.
const LIVE_STATUSES: ReadonlySet<RunStatus> = new Set(['starting', 'planning', 'running', 'paused', 'waiting'])

/** True while the run is live — the Task screen should mount Mission Control, not the Summary layout. */
export const isLiveRun = (run: RunState): boolean => LIVE_STATUSES.has(run.status)

/** Title-case a single status token ("completed" → "Completed"). */
function humanizeStatus(status: RunStatus): string {
  return status.length === 0 ? status : status[0]!.toUpperCase() + status.slice(1)
}

/** The Summary-layout header strip for a task's last run. */
export interface TaskSummaryHeader {
  objective: string
  /** Humanized run status ("Completed", "Stopped"). */
  stateLabel: string
  /** "Last run 2 hours ago" — relative to nowMs. */
  lastRunLabel: string
  /** "5 of 5 steps" — completed vs planned. */
  stepProgress: string
}

/** The Summary header for a task's last run, or null when the task has no run yet. */
export function taskSummaryHeader(
  store: RunStore,
  runId: Id,
  objective: string,
  nowMs: number,
): TaskSummaryHeader | null {
  const run = getRun(store, runId)
  if (!run) return null
  const total = run.stepIds.length
  const done = completedStepCount(store, run)
  return {
    objective,
    stateLabel: humanizeStatus(run.status),
    lastRunLabel: `Last run ${formatRelativeTime(run.lastEventAtMs, nowMs)}`,
    stepProgress: `${done} of ${total} step${total === 1 ? '' : 's'}`,
  }
}
