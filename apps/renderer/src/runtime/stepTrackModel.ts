// Step Track model (PRD §10.3). Pure + DOM-free helpers the vertical plan track renders with:
// node shapes per step state, the connecting-line segment tone, step-number / action-count
// phrasing, per-step duration, consecutive-action aggregation (≥4 same-kind on one target or
// folder collapse into one counted row), and the auto-scroll "follow live" grace window.
// No Date.now / DOM — every function is a deterministic transform of projected store state.
import type { ActionKind, Id } from './events'
import type { ActionState, StepState, StepStatus } from './runsStore'
import { aggregateVerb, hostOf } from './actionRowModel'

/** Node shape drawn on the 12 px track node for each step state (§10.3 state table). */
export type StepNodeShape = 'ring' | 'volt-ring' | 'diamond' | 'seal' | 'error' | 'dashed-ring' | 'iris-ring'
const NODE_SHAPE: Record<StepStatus, StepNodeShape> = {
  pending: 'ring', active: 'volt-ring', waiting: 'diamond', done: 'seal',
  failed: 'error', skipped: 'dashed-ring', replanned: 'iris-ring',
}
export const stepNodeShape = (status: StepStatus): StepNodeShape => NODE_SHAPE[status]

/** Pending rows render at 56% opacity (§10.3 "Whole row at 56% opacity"). */
export const stepRowDimmed = (status: StepStatus): boolean => status === 'pending'

/** Active/waiting/failed steps expand to show their Action Rows (and error panel) by default. */
export const stepExpandedByDefault = (status: StepStatus): boolean =>
  status === 'active' || status === 'waiting' || status === 'failed'

/** The line segment ABOVE a step: `completed` once the step before it has settled, else default. */
export const segmentTone = (prevStatus: StepStatus | undefined): 'completed' | 'default' =>
  prevStatus === 'done' || prevStatus === 'skipped' ? 'completed' : 'default'

/** Zero-padded two-digit step number, e.g. "03" (§10.3 Line 1). */
export const stepNumberLabel = (index: number): string => String(index + 1).padStart(2, '0')

/** "12 actions" / "1 action" for the right side of Line 1. */
export const actionCountPhrase = (n: number): string => `${n} action${n === 1 ? '' : 's'}`

/** Sum of known action durations in a step (mono duration on the collapsed Step Row). */
export const stepDurationMs = (actions: readonly ActionState[]): number =>
  actions.reduce((sum, a) => sum + (a.durationMs ?? 0), 0)

/** Parent folder of a path (dirname); "/Reports/x.pdf" → "/Reports", root falls back to "/". */
function folderOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

/** The key consecutive actions must share to aggregate: a folder, a host, or an app/label. */
export function actionGroupKey(a: ActionState): string {
  const { kind, target } = a
  if ((kind === 'read' || kind === 'write') && target.path) return folderOf(target.path)
  if (kind === 'navigate' && target.url) return hostOf(target.url) ?? target.url
  return target.app ?? target.url ?? target.label
}

export type ActionRowItem =
  | { type: 'single'; action: ActionState }
  | { type: 'aggregate'; actionKind: ActionKind; count: number; groupKey: string
      actionIds: Id[]; anyOffDevice: boolean; totalDurationMs: number; seq: number }

/** §10.3: aggregate when 4+ same-kind actions hit the same target/folder within one step. */
export const AGG_THRESHOLD = 4

/** Collapse consecutive same-(kind, groupKey) runs of ≥4 into one counted row; else pass through. */
export function aggregateActions(actions: readonly ActionState[]): ActionRowItem[] {
  const out: ActionRowItem[] = []
  let run: ActionState[] = []
  const flush = (): void => {
    if (run.length === 0) return
    if (run.length >= AGG_THRESHOLD) {
      const first = run[0]!
      out.push({
        type: 'aggregate', actionKind: first.kind, count: run.length, groupKey: actionGroupKey(first),
        actionIds: run.map((a) => a.actionId), anyOffDevice: run.some((a) => a.residency !== 'local'),
        totalDurationMs: stepDurationMs(run), seq: first.seq,
      })
    } else {
      for (const a of run) out.push({ type: 'single', action: a })
    }
    run = []
  }
  for (const a of actions) {
    const prev = run[0]
    if (prev && prev.kind === a.kind && actionGroupKey(prev) === actionGroupKey(a)) run.push(a)
    else { flush(); run = [a] }
  }
  flush()
  return out
}

/** Human phrase for an aggregated row: "Read 36 files in /Reports", "Clicked 5 times in Chrome". */
export function aggregatePhrase(item: Extract<ActionRowItem, { type: 'aggregate' }>): string {
  const { actionKind: k, count: n, groupKey: key } = item
  switch (k) {
    case 'read': return `Read ${n} files in ${key}`
    case 'write': return `Wrote ${n} files in ${key}`
    case 'navigate': return `Visited ${n} pages`
    case 'click': return `Clicked ${n} times in ${key}`
    case 'type': return `Typed into ${n} fields`
    case 'command': return `Ran ${n} commands`
    case 'screenshot': return `Captured ${n} screenshots`
    default: return `${aggregateVerb(k)} ${n}× in ${key}`
  }
}

/** §10.3 Auto-scroll: after a manual scroll the track stops following the active step for 8 s. */
export const SCROLL_GRACE_MS = 8000
export function followsLive(lastUserScrollAtMs: number | undefined, nowMs: number): boolean {
  return lastUserScrollAtMs === undefined || nowMs - lastUserScrollAtMs > SCROLL_GRACE_MS
}

/** Restore-confirmation phrasing for a Checkpoint row (§10.3 "listing exactly which files revert"). */
export const restoreConfirmPhrase = (filesChanged: number): string =>
  `Restore reverts ${filesChanged} file${filesChanged === 1 ? '' : 's'} changed since this checkpoint.`

/** StepState + its resolved actions — the shape a StepRow consumes. */
export interface StepView { step: StepState; actions: ActionState[]; rows: ActionRowItem[] }
