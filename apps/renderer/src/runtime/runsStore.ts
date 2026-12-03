// Runs store: the normalised projection of the §16.3 event stream (PRD §10.15 rule 1 —
// "the run is a pure projection of the event stream; the UI never infers state from timing").
// Pure + DOM-free (node vitest env). No Date.now / Math.random — event times come from each
// event's ISO `at` (Date.parse), so a fixed event list always yields identical state.
//
// Projection rules (§16.3):
//   1. `seq` increases by one per event within a run. Already-applied seqs are ignored
//      (idempotent); a forward gap sets `needsReplayFrom` and the event is held (not applied).
//   2. Events are buffered and applied once per animation frame (the caller's concern; this
//      module is a pure reducer — `applyEvent` / `applyEvents`).
//   3. Catch-up never animates — see eventAnimates() in events.ts; rendering decides, not state.
//   4. The store is normalised: runs[runId].stepIds → steps[stepId].actionIds → actions[id].
import type {
  AgentEvent, ActionKind, CustodyState, ErrorInfo, Id, Mode, Output, Residency, Target,
} from './events'
import type { AgentState } from '../aperture/coreState'

export type StepStatus = 'pending' | 'active' | 'waiting' | 'done' | 'failed' | 'skipped' | 'replanned'
export type ActionStatus = 'started' | 'committed' | 'completed' | 'failed'
export type RunStatus =
  | 'starting' | 'planning' | 'running' | 'paused' | 'waiting' | 'completed' | 'failed' | 'stopped'

export interface ActionState {
  actionId: Id; stepId: Id; kind: ActionKind; target: Target; residency: Residency
  destructive: boolean; status: ActionStatus; committed: boolean
  durationMs?: number; screenshotId?: Id; error?: ErrorInfo
  attempt: number; maxAttempts: number; retrying: boolean; seq: number
}

export interface ApprovalState {
  approvalId: Id; stepId: Id; actionClass: string; title: string; reason: string
  payload: unknown; reversible: boolean; residency: Residency; relaxable: boolean
  decision?: 'approved' | 'denied' | 'expired'; seq: number
}

export interface CheckpointState { checkpointId: Id; stepId: Id; filesChanged: number; seq: number }

export interface StepState {
  stepId: Id; title: string; rationale?: string; index: number; total: number
  status: StepStatus; actionIds: Id[]; checkpointId?: Id; error?: ErrorInfo; revisedFrom?: string
}
export interface RunState {
  runId: Id; taskId: Id; workspaceId: Id
  mode: Mode; modelId: Id; profileId: Id; origin: 'composer' | 'automation' | 'palette'
  status: RunStatus; stepIds: Id[]; activeStepId?: Id; custody: CustodyState
  outputs: Output[]; summary?: string; error?: ErrorInfo; errorStepId?: Id
  egressBytes: number; agentMessage: string
  question?: { questionId: Id; text: string; options?: string[] }
  pendingApprovalId?: Id
  startedAtMs: number; lastEventAtMs: number
  lastSeq: number; hasBaseline: boolean; needsReplayFrom?: number
  pausedBy?: 'user' | 'input' | 'approval' | 'error'; stoppedBy?: 'user' | 'policy'
  statusBeforePause?: RunStatus
}

export interface RunStore {
  runs: Record<Id, RunState>
  steps: Record<Id, StepState>
  actions: Record<Id, ActionState>
  approvals: Record<Id, ApprovalState>
  checkpoints: Record<Id, CheckpointState>
  runOrder: Id[]
}

export function emptyRunStore(): RunStore {
  return { runs: {}, steps: {}, actions: {}, approvals: {}, checkpoints: {}, runOrder: [] }
}

const atMs = (at: string): number => {
  const t = Date.parse(at)
  return Number.isNaN(t) ? 0 : t
}
function baseRun(ev: AgentEvent, t: number): RunState {
  return {
    runId: ev.runId, taskId: ev.taskId, workspaceId: ev.workspaceId,
    mode: 'act', modelId: '', profileId: '', origin: 'composer',
    status: 'starting', stepIds: [], custody: 'off', outputs: [], egressBytes: 0,
    agentMessage: '', startedAtMs: t, lastEventAtMs: t, lastSeq: ev.seq, hasBaseline: true,
  }
}

function newStep(stepId: Id, title: string, rationale: string | undefined, index: number, total: number): StepState {
  return { stepId, title, ...(rationale !== undefined ? { rationale } : {}), index, total, status: 'pending', actionIds: [] }
}

/** Apply one event to the store, returning a new store (the input is never mutated).
 *  Idempotent by `seq`; a forward gap is held and `needsReplayFrom` is set (rule 1). */
export function applyEvent(store: RunStore, ev: AgentEvent): RunStore {
  const existing = store.runs[ev.runId]
  if (existing && existing.hasBaseline) {
    if (ev.seq <= existing.lastSeq) return store // already applied — idempotent
    if (ev.seq > existing.lastSeq + 1) {
      return { ...store, runs: { ...store.runs, [ev.runId]: { ...existing, needsReplayFrom: existing.lastSeq + 1 } } }
    }
  }
  const t = atMs(ev.at)
  const next: RunStore = {
    runs: { ...store.runs }, steps: { ...store.steps }, actions: { ...store.actions },
    approvals: { ...store.approvals }, checkpoints: { ...store.checkpoints }, runOrder: store.runOrder,
  }
  const r: RunState = existing ? { ...existing } : baseRun(ev, t)
  r.lastSeq = ev.seq; r.hasBaseline = true; r.lastEventAtMs = t
  delete r.needsReplayFrom
  if (!existing) next.runOrder = [...next.runOrder, ev.runId]
  applyToRun(next, r, ev, t)
  next.runs[ev.runId] = r
  return next
}
function applyToRun(next: RunStore, r: RunState, ev: AgentEvent, t: number): void {
  switch (ev.type) {
    case 'run.started': {
      r.mode = ev.mode; r.modelId = ev.modelId; r.profileId = ev.profileId; r.origin = ev.origin
      r.status = 'starting'; r.startedAtMs = t
      return
    }
    case 'plan.proposed': {
      const total = ev.steps.length
      r.stepIds = ev.steps.map((s) => s.stepId)
      ev.steps.forEach((s, i) => { next.steps[s.stepId] = newStep(s.stepId, s.title, s.rationale, i, total) })
      if (r.status === 'starting') r.status = 'planning'
      return
    }
    case 'plan.updated': {
      const total = ev.steps.length
      r.stepIds = ev.steps.map((s) => s.stepId)
      ev.steps.forEach((s, i) => {
        const prior = next.steps[s.stepId]
        if (!prior) { next.steps[s.stepId] = newStep(s.stepId, s.title, s.rationale, i, total); return }
        const revised = prior.title !== s.title
        next.steps[s.stepId] = {
          ...prior, title: s.title, index: i, total,
          ...(s.rationale !== undefined ? { rationale: s.rationale } : {}),
          ...(revised && prior.status !== 'active' ? { status: 'replanned', revisedFrom: prior.title } : {}),
        }
      })
      return
    }
    case 'step.started': {
      const prior = next.steps[ev.stepId]
      const base = prior ?? newStep(ev.stepId, '', undefined, ev.index, ev.total)
      next.steps[ev.stepId] = { ...base, index: ev.index, total: ev.total, status: 'active' }
      r.activeStepId = ev.stepId
      if (r.status === 'planning' || r.status === 'starting' || r.status === 'waiting') r.status = 'running'
      return
    }
    case 'step.completed': {
      const prior = next.steps[ev.stepId]
      if (prior) next.steps[ev.stepId] = { ...prior, status: ev.status, ...(ev.error !== undefined ? { error: ev.error } : {}) }
      if (r.activeStepId === ev.stepId) delete r.activeStepId
      return
    }
    case 'action.started': {
      next.actions[ev.actionId] = {
        actionId: ev.actionId, stepId: ev.stepId, kind: ev.kind, target: ev.target,
        residency: ev.residency, destructive: ev.destructive, status: 'started', committed: false,
        attempt: 1, maxAttempts: 1, retrying: false, seq: ev.seq,
      }
      const step = next.steps[ev.stepId]
      if (step && !step.actionIds.includes(ev.actionId)) {
        next.steps[ev.stepId] = { ...step, actionIds: [...step.actionIds, ev.actionId] }
      }
      if (r.status !== 'waiting' && r.status !== 'paused') r.status = 'running'
      return
    }
    case 'action.committed': {
      const a = next.actions[ev.actionId]
      if (a) next.actions[ev.actionId] = { ...a, committed: true, status: a.status === 'completed' ? 'completed' : 'committed' }
      return
    }
    case 'action.completed': {
      const a = next.actions[ev.actionId]
      if (a) next.actions[ev.actionId] = { ...a, status: 'completed', durationMs: ev.durationMs, ...(ev.screenshotId !== undefined ? { screenshotId: ev.screenshotId } : {}) }
      return
    }
    case 'action.failed': {
      const a = next.actions[ev.actionId]
      if (a) next.actions[ev.actionId] = { ...a, status: ev.retrying ? a.status : 'failed', error: ev.error, attempt: ev.attempt, maxAttempts: ev.maxAttempts, retrying: ev.retrying }
      return
    }
    case 'approval.requested': {
      next.approvals[ev.approvalId] = {
        approvalId: ev.approvalId, stepId: ev.stepId, actionClass: ev.actionClass, title: ev.title,
        reason: ev.reason, payload: ev.payload, reversible: ev.reversible, residency: ev.residency,
        relaxable: ev.relaxable, seq: ev.seq,
      }
      r.pendingApprovalId = ev.approvalId; r.status = 'waiting'
      const step = next.steps[ev.stepId]
      if (step) next.steps[ev.stepId] = { ...step, status: 'waiting' }
      return
    }
    case 'approval.resolved': {
      const ap = next.approvals[ev.approvalId]
      if (ap) {
        next.approvals[ev.approvalId] = { ...ap, decision: ev.decision }
        const step = next.steps[ap.stepId]
        if (step && step.status === 'waiting') next.steps[ap.stepId] = { ...step, status: 'active' }
      }
      if (r.pendingApprovalId === ev.approvalId) delete r.pendingApprovalId
      if (!r.question && r.status === 'waiting') r.status = 'running'
      return
    }
    case 'message.agent': {
      r.agentMessage = ev.final && r.agentMessage === '' ? ev.delta : r.agentMessage + ev.delta
      return
    }
    case 'question.asked': {
      r.question = { questionId: ev.questionId, text: ev.text, ...(ev.options !== undefined ? { options: ev.options } : {}) }
      r.status = 'waiting'
      return
    }
    case 'checkpoint.created': {
      next.checkpoints[ev.checkpointId] = { checkpointId: ev.checkpointId, stepId: ev.stepId, filesChanged: ev.filesChanged, seq: ev.seq }
      const step = next.steps[ev.stepId]
      if (step) next.steps[ev.stepId] = { ...step, checkpointId: ev.checkpointId }
      return
    }
    case 'custody.changed': { r.custody = ev.custody; return }
    case 'egress': { r.egressBytes += ev.bytes; return }
    case 'run.paused': {
      if (r.status !== 'paused') r.statusBeforePause = r.status
      r.status = 'paused'; r.pausedBy = ev.by
      return
    }
    case 'run.resumed': {
      r.status = r.pendingApprovalId || r.question ? 'waiting' : (r.statusBeforePause && r.statusBeforePause !== 'paused' ? r.statusBeforePause : 'running')
      delete r.statusBeforePause; delete r.pausedBy
      return
    }
    case 'run.completed': {
      r.status = 'completed'; r.outputs = ev.outputs; r.summary = ev.summary
      delete r.activeStepId; delete r.pendingApprovalId; delete r.question
      return
    }
    case 'run.failed': {
      r.status = 'failed'; r.error = ev.error
      if (ev.stepId !== undefined) r.errorStepId = ev.stepId
      return
    }
    case 'run.stopped': { r.status = 'stopped'; r.stoppedBy = ev.by; return }
  }
}
/** Fold a batch of events into the store (used by the mock runtime and per-frame flush). */
export function applyEvents(store: RunStore, events: readonly AgentEvent[]): RunStore {
  return events.reduce(applyEvent, store)
}

export const getRun = (store: RunStore, runId: Id): RunState | undefined => store.runs[runId]
export const getStep = (store: RunStore, stepId: Id): StepState | undefined => store.steps[stepId]
export const getAction = (store: RunStore, actionId: Id): ActionState | undefined => store.actions[actionId]
export const runSteps = (store: RunStore, run: RunState): StepState[] =>
  run.stepIds.map((id) => store.steps[id]).filter((s): s is StepState => s !== undefined)
export const stepActions = (store: RunStore, step: StepState): ActionState[] =>
  step.actionIds.map((id) => store.actions[id]).filter((a): a is ActionState => a !== undefined)

/** Steps that are settled toward completion (PRD Core progress = completed steps / total). */
export function completedStepCount(store: RunStore, run: RunState): number {
  return run.stepIds.reduce((n, id) => {
    const s = store.steps[id]
    return s && (s.status === 'done' || s.status === 'skipped') ? n + 1 : n
  }, 0)
}
export function runProgress(store: RunStore, run: RunState): number {
  const total = run.stepIds.length
  return total === 0 ? 0 : completedStepCount(store, run) / total
}

/** Map run status to the Aperture Core state (§16.3 event→visual mapping). */
export function runCoreState(run: RunState): AgentState {
  switch (run.status) {
    case 'starting': case 'planning': return 'thinking'
    case 'running': return 'executing'
    case 'waiting': return 'waiting'
    case 'paused': return 'paused'
    case 'completed': return 'completed'
    case 'failed': return 'error'
    case 'stopped': return 'stopped'
  }
}

const READ_ONLY_KINDS: ReadonlySet<ActionKind> = new Set(['read', 'screenshot', 'wait', 'ask'])
/** Action Row Mark (§10.3): Strike Mark for committed effects, a dot for read-only actions. */
export function actionMark(a: ActionState): 'strike' | 'dot' | 'pending' {
  if (READ_ONLY_KINDS.has(a.kind)) return 'dot'
  return a.committed ? 'strike' : 'pending'
}
const TERMINAL_STATUSES: ReadonlySet<RunStatus> = new Set(['completed', 'failed', 'stopped'])
export const isRunTerminal = (run: RunState): boolean => TERMINAL_STATUSES.has(run.status)

/** Wall-clock elapsed for the run header; frozen at the last event once the run has ended. */
export function elapsedMs(run: RunState, nowMs: number): number {
  const end = isRunTerminal(run) ? run.lastEventAtMs : nowMs
  return Math.max(0, end - run.startedAtMs)
}

/** "2m 14s" / "1h 3m" / "12s" — matches the Run Header and Completion Summary phrasing. */
export function formatRunDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

/** 1-based "Step N of M" for the active (or, if none, the next unsettled) step. */
export function activeStepNumber(store: RunStore, run: RunState): { index: number; total: number } {
  const total = run.stepIds.length
  if (run.activeStepId) {
    const i = run.stepIds.indexOf(run.activeStepId)
    return { index: i >= 0 ? i + 1 : 1, total }
  }
  return { index: Math.min(total, completedStepCount(store, run) + (isRunTerminal(run) ? 0 : 1)), total }
}

const MODE_WORD: Record<Mode, string> = { ask: 'Ask', plan: 'Plan', act: 'Act', autopilot: 'Autopilot' }

/** Run Header status line (§10.2): "Step 3 of 6 · 2m 14s · Act · Llama 3.1 8B, on-device". */
export function runStatusLine(store: RunStore, run: RunState, nowMs: number, modelLabel: string): string {
  const { index, total } = activeStepNumber(store, run)
  const parts = [total > 0 ? `Step ${index} of ${total}` : 'Preparing', formatRunDuration(elapsedMs(run, nowMs)), MODE_WORD[run.mode]]
  if (modelLabel) parts.push(modelLabel)
  return parts.join(' · ')
}
export type ScrubberTickKind = 'action' | 'step' | 'checkpoint'
export type ScrubberTone = 'default' | 'committed' | 'destructive' | 'failed' | 'seal'
export interface ScrubberTick { id: Id; kind: ScrubberTickKind; tone: ScrubberTone; seq: number; stepIndex: number; label: string }

function actionTone(a: ActionState, isFinalOfCompleted: boolean): ScrubberTone {
  if (a.status === 'failed') return 'failed'
  if (isFinalOfCompleted) return 'seal'
  if (a.committed && a.destructive) return 'destructive'
  if (a.committed) return 'committed'
  return 'default'
}

/** Ticks for the Timeline Scrubber (§10.5 / §13.29), in timeline order (step then its actions,
 *  then its checkpoint). One tick per action; step boundaries and checkpoints interleaved. */
export function scrubberTicks(store: RunStore, runId: Id): ScrubberTick[] {
  const run = store.runs[runId]
  if (!run) return []
  const completed = run.status === 'completed'
  let finalSeq = -1; let finalId = ''
  for (const id of run.stepIds) {
    const step = store.steps[id]
    if (!step) continue
    for (const aid of step.actionIds) {
      const a = store.actions[aid]
      if (a && a.seq > finalSeq) { finalSeq = a.seq; finalId = aid }
    }
  }
  const ticks: ScrubberTick[] = []
  run.stepIds.forEach((stepId, si) => {
    const step = store.steps[stepId]
    if (!step) return
    const firstSeq = step.actionIds.length > 0 ? (store.actions[step.actionIds[0]!]?.seq ?? 0) : 0
    ticks.push({ id: `step:${stepId}`, kind: 'step', tone: 'default', seq: firstSeq, stepIndex: si, label: `Step ${si + 1}` })
    for (const aid of step.actionIds) {
      const a = store.actions[aid]
      if (!a) continue
      ticks.push({ id: aid, kind: 'action', tone: actionTone(a, completed && aid === finalId), seq: a.seq, stepIndex: si, label: a.target.label })
    }
    if (step.checkpointId) {
      const cp = store.checkpoints[step.checkpointId]
      ticks.push({ id: step.checkpointId, kind: 'checkpoint', tone: 'seal', seq: cp?.seq ?? firstSeq, stepIndex: si, label: 'Checkpoint' })
    }
  })
  return ticks
}
export interface LedgerItem { label: string; residency: Residency; count: number; offDevice: boolean }
export interface AccessLedger {
  filesRead: LedgerItem[]; filesWritten: LedgerItem[]; appsControlled: LedgerItem[]
  sitesVisited: LedgerItem[]; dataSentOffDevice: LedgerItem[]
}

function bump(map: Map<string, LedgerItem>, label: string, residency: Residency): void {
  const prior = map.get(label)
  if (prior) prior.count += 1
  else map.set(label, { label, residency, count: 1, offDevice: residency !== 'local' })
}

/** Access Ledger (§10.7): everything a run has touched, grouped by kind. "Data sent off-device"
 *  is always present even when empty, because its emptiness is information. */
export function accessLedger(store: RunStore, runId: Id): AccessLedger {
  const run = store.runs[runId]
  const read = new Map<string, LedgerItem>(); const written = new Map<string, LedgerItem>()
  const apps = new Map<string, LedgerItem>(); const sites = new Map<string, LedgerItem>()
  const egress = new Map<string, LedgerItem>()
  if (run) {
    for (const stepId of run.stepIds) {
      const step = store.steps[stepId]
      if (!step) continue
      for (const aid of step.actionIds) {
        const a = store.actions[aid]
        if (!a) continue
        const { target: tg, residency } = a
        if (a.kind === 'read' && tg.path) bump(read, tg.path, residency)
        if (a.kind === 'write' && tg.path) bump(written, tg.path, residency)
        if (a.kind === 'navigate' && tg.url) bump(sites, tg.url, residency)
        if (tg.app && a.kind !== 'read' && a.kind !== 'navigate') bump(apps, tg.app, residency)
        if (residency !== 'local') bump(egress, tg.app ?? tg.url ?? tg.label, residency)
      }
    }
  }
  const vals = (m: Map<string, LedgerItem>): LedgerItem[] => [...m.values()]
  return { filesRead: vals(read), filesWritten: vals(written), appsControlled: vals(apps), sitesVisited: vals(sites), dataSentOffDevice: vals(egress) }
}
/* @APPEND-STORE-SELECTORS-5 */

/** Every approval raised during a run, oldest first (§10.8). Approvals are keyed globally; a run's
 *  are the ones whose step belongs to it. The active one is first, the rest queue behind it. */
export function runApprovals(store: RunStore, runId: Id): ApprovalState[] {
  const run = store.runs[runId]
  if (!run) return []
  const inRun = new Set(run.stepIds)
  return Object.values(store.approvals)
    .filter((a) => inRun.has(a.stepId))
    .sort((x, y) => x.seq - y.seq)
}

/** Approvals still awaiting a decision, oldest first (§10.8). */
export function pendingApprovals(store: RunStore, runId: Id): ApprovalState[] {
  return runApprovals(store, runId).filter((a) => a.decision === undefined)
}

/** The approval the run is blocked on (§10.8): its `pendingApprovalId` if still open, else the
 *  oldest undecided one. Undefined when nothing is awaiting the user. */
export function activeApproval(store: RunStore, runId: Id): ApprovalState | undefined {
  const run = store.runs[runId]
  if (!run) return undefined
  if (run.pendingApprovalId) {
    const a = store.approvals[run.pendingApprovalId]
    if (a && a.decision === undefined) return a
  }
  return pendingApprovals(store, runId)[0]
}

/** Direct approval lookup by id. */
export const getApproval = (store: RunStore, approvalId: Id): ApprovalState | undefined => store.approvals[approvalId]



