// Control sessions model (PRD §11.2 point 7). Pure/DOM-free, node-testable. The Computer screen keeps
// the last 20 control sessions as rows (start time, task, duration, action count, displays); Enter opens
// the run at that moment (`/tasks/:taskId/runs/:runId?at=`). Times/durations arrive pre-formatted (no
// Date in the pure layer); this module owns the row derivations and the accessible name.

/** The Computer screen keeps at most the last 20 sessions (§11.2 point 7). */
export const CONTROL_SESSION_LIMIT = 20

export interface ControlSession {
  id: string
  taskId: string
  runId: string
  taskTitle: string
  /** Pre-formatted start time (mono), e.g. "Today 14:52" or "2h ago". */
  startTime: string
  /** Pre-formatted duration (mono), e.g. "4m 12s". */
  duration: string
  actionCount: number
  /** Display names the session used. */
  displays: readonly string[]
}

/** Deep link to reopen the run at the recorded moment. */
export function controlSessionHref(s: Pick<ControlSession, 'taskId' | 'runId'>): string {
  return `/tasks/${s.taskId}/runs/${s.runId}?at=`
}

export function formatActionCount(n: number): string {
  return `${n} ${n === 1 ? 'action' : 'actions'}`
}

/** Human-readable display list; an em dash when none were recorded. */
export function formatDisplayList(displays: readonly string[]): string {
  return displays.length === 0 ? '—' : displays.join(', ')
}

/** The most recent CONTROL_SESSION_LIMIT sessions, newest first preserved as given. */
export function recentControlSessions(sessions: readonly ControlSession[]): readonly ControlSession[] {
  return sessions.slice(0, CONTROL_SESSION_LIMIT)
}

/** Accessible row name: "Rename invoices, 14:52, 4m 12s, 12 actions". */
export function controlSessionLabel(s: ControlSession): string {
  return `${s.taskTitle}, ${s.startTime}, ${s.duration}, ${formatActionCount(s.actionCount)}`
}
