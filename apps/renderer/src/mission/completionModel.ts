// Completion / failure / hand-back model (PRD §10.9). Pure + DOM-free (renderer node vitest env).
// Projects a TERMINAL run (completed / failed / stopped) into the Completion Summary: the outcome
// headline + Core state, the agent's final answer clamped to 6 lines, the Outputs tray, the
// "What changed" counts (which double as timeline filters), the completed / not-completed step
// lists shown on failure or stop, the action buttons per outcome, and the polite hand-back line.
// Presentation only — every value comes from the runtime store; the component stays a thin view.
import {
  actionMark, completedStepCount, elapsedMs, formatRunDuration, runSteps, stepActions,
  type ActionKind, type Output, type RunState, type RunStore, type StepState,
} from '../runtime'

export type SummaryKind = 'completed' | 'failed' | 'stopped'

/** The Completion Summary only exists for a terminal run; null while the run is still live. */
export function summaryKind(run: RunState): SummaryKind | null {
  if (run.status === 'completed') return 'completed'
  if (run.status === 'failed') return 'failed'
  if (run.status === 'stopped') return 'stopped'
  return null
}

/** The agent's final answer is capped at 6 lines with a "Show all" (§10.9). */
export const SUMMARY_LINE_CAP = 6

export interface OutcomeHead {
  kind: SummaryKind
  /** Aperture Core state driving the seal / error / stopped glyph. */
  core: 'completed' | 'error' | 'stopped'
  headline: string
}

/** "Stopped at step 4 of 6" — the step the run ended on. Failure prefers the errored step; a stop
 *  or an errorless failure falls back to the step it was working on (completed + 1). */
function stoppedAtNumber(store: RunStore, run: RunState): { index: number; total: number } {
  const total = run.stepIds.length
  if (run.status === 'failed' && run.errorStepId) {
    const i = run.stepIds.indexOf(run.errorStepId)
    if (i >= 0) return { index: i + 1, total }
  }
  const done = completedStepCount(store, run)
  return { index: Math.min(total, Math.max(total === 0 ? 0 : 1, done + 1)), total }
}
/* @APPEND-COMPLETION-MODEL */

/** The outcome headline + Core state (§10.9). Completed → "Done in 6m 12s"; failed → "Stopped at
 *  step N of M"; stopped → "Stopped by you / by policy at step N of M". */
export function outcomeHead(store: RunStore, run: RunState): OutcomeHead {
  const kind = summaryKind(run) ?? 'completed'
  if (kind === 'completed') {
    return { kind, core: 'completed', headline: `Done in ${formatRunDuration(elapsedMs(run, run.lastEventAtMs))}` }
  }
  const { index, total } = stoppedAtNumber(store, run)
  const at = total > 0 ? ` at step ${index} of ${total}` : ''
  if (kind === 'failed') return { kind, core: 'error', headline: `Stopped${at}` }
  const who = run.stoppedBy === 'policy' ? 'by policy' : 'by you'
  return { kind, core: 'stopped', headline: `Stopped ${who}${at}` }
}

export interface ClampedText { lines: string[]; hiddenCount: number; truncated: boolean }

/** Clamp the final answer to `cap` lines, reporting how many are hidden behind "Show all". Blank
 *  trailing lines are dropped so the count is honest. */
export function clampLines(text: string, cap = SUMMARY_LINE_CAP): ClampedText {
  const all = text.split('\n')
  while (all.length > 0 && all[all.length - 1]!.trim() === '') all.pop()
  if (all.length <= cap) return { lines: all, hiddenCount: 0, truncated: false }
  return { lines: all.slice(0, cap), hiddenCount: all.length - cap, truncated: true }
}

export interface ChangeCount { kind: ActionKind; label: string; count: number }

// The effectful action kinds and their human nouns, in display order. Read-only kinds (read /
// screenshot / wait / ask) never commit an effect, so they never appear in "What changed".
const CHANGE_NOUN: ReadonlyArray<{ kind: ActionKind; one: string; many: string }> = [
  { kind: 'write', one: 'file changed', many: 'files changed' },
  { kind: 'command', one: 'command run', many: 'commands run' },
  { kind: 'navigate', one: 'page visited', many: 'pages visited' },
  { kind: 'request', one: 'request sent', many: 'requests sent' },
  { kind: 'click', one: 'click', many: 'clicks' },
  { kind: 'type', one: 'field filled', many: 'fields filled' },
]

/** "14 files changed · 1 request sent · 2 fields filled" — counts of COMMITTED effects, grouped by
 *  kind (§10.9). Each row doubles as a Step Track / Scrubber filter (the component passes `kind`). */
export function whatChanged(store: RunStore, run: RunState): ChangeCount[] {
  const counts = new Map<ActionKind, number>()
  for (const step of runSteps(store, run)) {
    for (const a of stepActions(store, step)) {
      if (actionMark(a) === 'strike') counts.set(a.kind, (counts.get(a.kind) ?? 0) + 1)
    }
  }
  const out: ChangeCount[] = []
  for (const spec of CHANGE_NOUN) {
    const n = counts.get(spec.kind) ?? 0
    if (n > 0) out.push({ kind: spec.kind, count: n, label: `${n} ${n === 1 ? spec.one : spec.many}` })
  }
  return out
}
/* @APPEND-COMPLETION-MODEL-2 */

export interface StepBreakdown { completed: StepState[]; notCompleted: StepState[] }

const DONE_STATUSES: ReadonlySet<StepState['status']> = new Set(['done', 'skipped'])

/** What was completed vs what was not (§10.9 failure / stop lists), in plan order. */
export function stepBreakdown(store: RunStore, run: RunState): StepBreakdown {
  const completed: StepState[] = []
  const notCompleted: StepState[] = []
  for (const s of runSteps(store, run)) (DONE_STATUSES.has(s.status) ? completed : notCompleted).push(s)
  return { completed, notCompleted }
}

export interface SummaryAction { id: string; label: string; primary: boolean }

/** The action buttons per outcome (§10.9). Completed: Re-run / Save as automation / Share summary.
 *  Failed: Retry step / Retry from last checkpoint / Edit plan / Open log. Stopped: Resume / Re-run. */
export function summaryActions(kind: SummaryKind): SummaryAction[] {
  if (kind === 'completed') {
    return [
      { id: 'rerun', label: 'Re-run', primary: true },
      { id: 'save-automation', label: 'Save as automation', primary: false },
      { id: 'share', label: 'Share summary', primary: false },
    ]
  }
  if (kind === 'failed') {
    return [
      { id: 'retry-step', label: 'Retry step', primary: true },
      { id: 'retry-checkpoint', label: 'Retry from last checkpoint', primary: false },
      { id: 'edit-plan', label: 'Edit plan', primary: false },
      { id: 'open-log', label: 'Open log', primary: false },
    ]
  }
  return [
    { id: 'resume', label: 'Resume from here', primary: true },
    { id: 'rerun', label: 'Re-run', primary: false },
  ]
}

export type OutputActionId = 'open' | 'reveal' | 'copy-path' | 'copy' | 'copy-link'
export interface OutputAction { id: OutputActionId; label: string }

/** The per-output-chip actions (§10.9 Outputs tray): files Open / Reveal / Copy path, text Copy,
 *  links Open / Copy link. */
export function outputActions(output: Output): OutputAction[] {
  if (output.kind === 'file') {
    return [{ id: 'open', label: 'Open' }, { id: 'reveal', label: 'Reveal in folder' }, { id: 'copy-path', label: 'Copy path' }]
  }
  if (output.kind === 'link') return [{ id: 'open', label: 'Open' }, { id: 'copy-link', label: 'Copy link' }]
  return [{ id: 'copy', label: 'Copy' }]
}

/** The polite live-region hand-back line, announced once when custody returns (§10.9 / 3.6). */
export const HANDBACK_ANNOUNCEMENT = 'SXCLAW finished and returned control'

/** The Completion Summary region name for assistive tech. */
export const summaryRegionLabel = (head: OutcomeHead): string => `Run summary: ${head.headline}`
