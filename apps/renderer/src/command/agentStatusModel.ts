// Agent Status model (PRD §13.10). Pure logic for the Top Chrome status button: which
// live run is most urgent, the "state word + detail" split, the multi-run summary
// ("2 running, 1 needs you"), and the button's aria label. The Core shows the most
// urgent run's state. No DOM, no React.
import type { AgentState } from '../aperture'

export interface AgentRun {
  id: string
  state: AgentState
  title: string
  /** Detail after the state word ("approve sending email", "planning 4 steps"). */
  detail?: string
  /** Executing runs: current/total for "step 2 of 5". */
  step?: number
  totalSteps?: number
  /** An acknowledged Error is no longer urgent (drops below Ready in the ordering). */
  errorAcknowledged?: boolean
}

// Most-urgent priority (§13.10). Lower index = more urgent. States not listed here
// (completed/paused/stopped/offline) rank below Idle.
export const AGENT_STATUS_PRIORITY: AgentState[] = [
  'waiting',
  'error',
  'executing',
  'thinking',
  'ready',
  'idle',
]

// Live states that count toward the multi-run summary and priority.
const LIVE_STATES: AgentState[] = ['waiting', 'error', 'executing', 'thinking', 'ready']

// An acknowledged error is demoted for ranking/summary only; display stays truthful.
function effectiveState(run: AgentRun): AgentState {
  if (run.state === 'error' && run.errorAcknowledged === true) return 'idle'
  return run.state
}
function priorityIndex(state: AgentState): number {
  const i = AGENT_STATUS_PRIORITY.indexOf(state)
  return i === -1 ? AGENT_STATUS_PRIORITY.length : i
}

export function liveRuns(runs: AgentRun[]): AgentRun[] {
  return runs.filter((r) => LIVE_STATES.includes(effectiveState(r)))
}

export function mostUrgentRun(runs: AgentRun[]): AgentRun | null {
  let best: AgentRun | null = null
  let bestIdx = Number.POSITIVE_INFINITY
  for (const r of runs) {
    const idx = priorityIndex(effectiveState(r))
    if (idx < bestIdx) {
      bestIdx = idx
      best = r
    }
  }
  return best
}

export function mostUrgentCoreState(runs: AgentRun[]): AgentState {
  const run = mostUrgentRun(runs)
  return run ? run.state : 'idle'
}

// The leading state word, in text.primary (§13.10 Text).
const STATE_WORD: Record<AgentState, string> = {
  idle: 'Idle',
  ready: 'Ready',
  thinking: 'Thinking',
  executing: 'Running',
  waiting: 'Needs you',
  completed: 'Done',
  error: 'Error',
  paused: 'Paused',
  stopped: 'Stopped',
  offline: 'Offline',
}
export function agentStatusStateWord(state: AgentState): string {
  return STATE_WORD[state]
}

export function agentStatusDetail(run: AgentRun): string | null {
  if (run.detail && run.detail.trim()) return run.detail.trim()
  if (run.state === 'executing' && run.step !== undefined && run.totalSteps !== undefined) {
    return `step ${run.step} of ${run.totalSteps}`
  }
  return null
}

// Multi-run summary: "2 running, 1 needs you" (§13.10). Null for zero or one live run —
// the caller then shows that single run's word + detail instead.
export function agentStatusSummary(runs: AgentRun[]): string | null {
  const live = liveRuns(runs)
  if (live.length <= 1) return null
  let running = 0
  let needsYou = 0
  let errors = 0
  for (const r of live) {
    const s = effectiveState(r)
    if (s === 'waiting') needsYou += 1
    else if (s === 'error') errors += 1
    else if (s === 'executing' || s === 'thinking') running += 1
  }
  const parts: string[] = []
  if (running > 0) parts.push(`${running} running`)
  if (needsYou > 0) parts.push(`${needsYou} needs you`)
  if (errors > 0) parts.push(`${errors} ${errors === 1 ? 'error' : 'errors'}`)
  return parts.length ? parts.join(', ') : `${live.length} ready`
}

export function agentStatusAriaLabel(runs: AgentRun[]): string {
  const run = mostUrgentRun(runs)
  if (!run) return 'Agent status: idle. Open task.'
  const word = agentStatusStateWord(run.state).toLowerCase()
  const detail = agentStatusDetail(run)
  return detail ? `Agent status: ${word}, ${detail}. Open task.` : `Agent status: ${word}. Open task.`
}

// Everything the component needs in one call.
export interface AgentStatusDisplay {
  core: AgentState
  word: string
  detail: string | null
  summary: string | null
  ariaLabel: string
}
export function agentStatusDisplay(runs: AgentRun[]): AgentStatusDisplay {
  const run = mostUrgentRun(runs)
  return {
    core: run ? run.state : 'idle',
    word: run ? agentStatusStateWord(run.state) : 'Idle',
    detail: run ? agentStatusDetail(run) : null,
    summary: agentStatusSummary(runs),
    ariaLabel: agentStatusAriaLabel(runs),
  }
}
