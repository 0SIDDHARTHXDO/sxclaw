// Timed-event mock scenarios (PRD §16.5). Dev-only: the seven §16.5 scenarios expressed as
// scripted `AgentEvent` streams — the exact §16.3 contract shape — so Mission Control (§10) and
// the runs projection can be built, demoed, and stress-tested without the real agent runtime.
// Each builder returns an ordered, seq-contiguous event list whose ISO `at` times encode the
// scenario's virtual schedule (offset from `startMs`); the dev harness replays them through
// applyEvents (runsStore) at a chosen speed. Pure + DOM-free (node vitest env), deterministic
// given `startMs` (no Date.now / Math.random). Never imported by production paths.
import type { AgentEvent, ActionKind, Base, ErrorInfo, Id, Mode, Output, PlanStep, Residency, Target } from '../../runtime'
import { SCENARIO_IDS, type ScenarioId } from './scenarios'

export { SCENARIO_IDS, type ScenarioId } from './scenarios'

// Distributive Omit so each event member keeps its own discriminant when we strip the Base fields.
type DistOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never
/** One AgentEvent minus its Base fields (runId/taskId/workspaceId/seq/at), i.e. the event body. */
export type EventBody = DistOmit<AgentEvent, keyof Base>
/** A scripted event: its body plus the delay (ms) after the previous event before it fires. */
export interface TimedDraft { gapMs: number; body: EventBody }

// Human-paced default gap; long-run runs brisk; stress fires 50/s (20 ms) for 60 s.
const GAP = 600
const LONG_GAP = 60
const STRESS_GAP = 20
const iso = (ms: number): string => new Date(ms).toISOString()

/** Stable per-scenario run identity. The harness renders MissionControl against this runId. */
export function scenarioRunId(id: ScenarioId): Id { return `run-${id}` }
const taskFor = (id: ScenarioId): Id => `task-${id}`
const wsFor = (id: ScenarioId): Id => `ws-${id}`

// Read-only action kinds carry no committed effect (a dot, not a Strike Mark — §10.3).
const READONLY: ReadonlySet<ActionKind> = new Set(['read', 'screenshot', 'wait', 'ask'])

/** One action → started (+ committed unless read-only) + completed drafts. */
function actionDrafts(
  actionId: Id, stepId: Id, kind: ActionKind, target: Target,
  residency: Residency = 'local', destructive = false, gap = GAP,
): TimedDraft[] {
  const drafts: TimedDraft[] = [
    { gapMs: gap, body: { type: 'action.started', actionId, stepId, kind, target, residency, destructive } },
  ]
  if (!READONLY.has(kind)) drafts.push({ gapMs: gap, body: { type: 'action.committed', actionId } })
  drafts.push({ gapMs: gap, body: { type: 'action.completed', actionId, durationMs: 120 } })
  return drafts
}

/** Resolve drafts into a contiguous, base-stamped AgentEvent[] anchored at `startMs`. */
function materialize(id: ScenarioId, startMs: number, drafts: readonly TimedDraft[]): AgentEvent[] {
  const runId = scenarioRunId(id), taskId = taskFor(id), workspaceId = wsFor(id)
  let offset = 0
  return drafts.map((d, i) => {
    offset += d.gapMs
    return { runId, taskId, workspaceId, seq: i, at: iso(startMs + offset), ...d.body } as AgentEvent
  })
}
// Compact draft constructors shared across the hand-authored scenarios.
const started = (mode: Mode, modelId = 'llama-3.1-8b', profileId = 'balanced'): TimedDraft =>
  ({ gapMs: 0, body: { type: 'run.started', mode, modelId, profileId, origin: 'composer' } })
const plan = (steps: PlanStep[]): TimedDraft => ({ gapMs: GAP, body: { type: 'plan.proposed', steps } })
const stepStart = (stepId: Id, index: number, total: number, gap = GAP): TimedDraft =>
  ({ gapMs: gap, body: { type: 'step.started', stepId, index, total } })
const stepDone = (stepId: Id, status: 'done' | 'failed' | 'skipped' = 'done', gap = GAP): TimedDraft =>
  ({ gapMs: gap, body: { type: 'step.completed', stepId, status } })
const target = (label: string, extra: Partial<Target> = {}): Target => ({ label, ...extra })

function organiseDownloads(startMs: number): AgentEvent[] {
  const steps: PlanStep[] = [
    { stepId: 'od-s1', title: 'Scan the Downloads folder' },
    { stepId: 'od-s2', title: 'Group files by type' },
    { stepId: 'od-s3', title: 'Create category folders' },
    { stepId: 'od-s4', title: 'Move files into place' },
    { stepId: 'od-s5', title: 'Write a summary report' },
  ]
  const d: TimedDraft[] = [started('act'), plan(steps)]
  let a = 0
  steps.forEach((s, i) => {
    d.push(stepStart(s.stepId, i, steps.length))
    for (let k = 0; k < 8; k++) {
      const kind: ActionKind = i === 0 ? 'read' : i === 4 ? 'write' : k % 2 ? 'write' : 'read'
      d.push(...actionDrafts(`od-a${a++}`, s.stepId, kind, target(`${s.title} · file ${k + 1}`, { app: 'Files', path: `~/Downloads/item-${a}.pdf` })))
    }
    if (i === 3) d.push({ gapMs: GAP, body: { type: 'checkpoint.created', checkpointId: 'od-cp1', stepId: s.stepId, filesChanged: 40 } })
    d.push(stepDone(s.stepId))
  })
  const outputs: Output[] = [
    { outputId: 'od-o1', kind: 'file', label: 'Sorted report.pdf', path: '~/Downloads/Sorted report.pdf' },
    { outputId: 'od-o2', kind: 'text', label: '40 files organised into 6 folders' },
    { outputId: 'od-o3', kind: 'link', label: 'Open Downloads', url: 'file:///Downloads' },
  ]
  d.push({ gapMs: GAP, body: { type: 'run.completed', outputs, summary: 'Organised 40 files into 6 folders.' } })
  return materialize('organise-downloads', startMs, d)
}
function expenseForm(startMs: number): AgentEvent[] {
  const steps: PlanStep[] = [
    { stepId: 'ef-s1', title: 'Open the expense portal' },
    { stepId: 'ef-s2', title: 'Read the Q3 receipts' },
    { stepId: 'ef-s3', title: 'Fill the expense form' },
    { stepId: 'ef-s4', title: 'Email it to finance' },
    { stepId: 'ef-s5', title: 'Confirm submission' },
  ]
  const d: TimedDraft[] = [started('act'), plan(steps)]
  // Agent takes the computer (custody), works the form, blocks on an email approval, hands back.
  d.push({ gapMs: GAP, body: { type: 'custody.changed', custody: 'agent', displayIds: ['display-1'] } })
  d.push(stepStart('ef-s1', 0, 5))
  d.push(...actionDrafts('ef-a0', 'ef-s1', 'navigate', target('portal.acme.com', { url: 'https://portal.acme.com', app: 'Chrome' }), 'cloud'))
  d.push(stepDone('ef-s1'))
  d.push(stepStart('ef-s2', 1, 5))
  d.push(...actionDrafts('ef-a1', 'ef-s2', 'read', target('Q3 receipts', { path: '~/Finance/Q3' })))
  d.push(stepDone('ef-s2'))
  d.push(stepStart('ef-s3', 2, 5))
  d.push(...actionDrafts('ef-a2', 'ef-s3', 'click', target('Amount field', { app: 'Chrome' })))
  d.push(...actionDrafts('ef-a3', 'ef-s3', 'type', target('$1,240.00', { app: 'Chrome' })))
  d.push(stepDone('ef-s3'))
  d.push(stepStart('ef-s4', 3, 5))
  d.push({ gapMs: GAP, body: { type: 'approval.requested', approvalId: 'ef-ap1', stepId: 'ef-s4', actionClass: 'email.send', title: 'Send the expense report?', reason: 'This emails finance@acme.com and cannot be unsent.', payload: { to: 'finance@acme.com', subject: 'Q3 expense report' }, reversible: false, residency: 'cloud', relaxable: false } })
  d.push({ gapMs: GAP * 2, body: { type: 'approval.resolved', approvalId: 'ef-ap1', decision: 'approved' } })
  d.push(...actionDrafts('ef-a4', 'ef-s4', 'command', target('Send email', { app: 'Mail' }), 'cloud', true))
  d.push({ gapMs: GAP, body: { type: 'egress', bytes: 48213, destination: 'smtp.acme.com' } })
  d.push(stepDone('ef-s4'))
  d.push({ gapMs: GAP, body: { type: 'custody.changed', custody: 'ready', displayIds: [] } })
  d.push(stepStart('ef-s5', 4, 5))
  d.push(...actionDrafts('ef-a5', 'ef-s5', 'read', target('Submission confirmation', { app: 'Chrome' })))
  d.push(stepDone('ef-s5'))
  const outputs: Output[] = [{ outputId: 'ef-o1', kind: 'link', label: 'Expense #Q3-1240', url: 'https://portal.acme.com/exp/Q3-1240' }]
  d.push({ gapMs: GAP, body: { type: 'run.completed', outputs, summary: 'Filed the Q3 expense report and emailed finance.' } })
  return materialize('expense-form', startMs, d)
}
function flakyBrowser(startMs: number): AgentEvent[] {
  const steps: PlanStep[] = [
    { stepId: 'fb-s1', title: 'Open the competitor site' },
    { stepId: 'fb-s2', title: 'Scrape the price table' },
    { stepId: 'fb-s3', title: 'Export the results' },
  ]
  const err: ErrorInfo = { code: 'NET_TIMEOUT', title: 'Page did not load', body: 'competitor.example timed out after 30s.', retryable: true }
  const d: TimedDraft[] = [started('act'), plan(steps)]
  d.push(stepStart('fb-s1', 0, 3))
  d.push(...actionDrafts('fb-a0', 'fb-s1', 'navigate', target('competitor.example', { url: 'https://competitor.example' }), 'cloud'))
  d.push({ gapMs: GAP, body: { type: 'checkpoint.created', checkpointId: 'fb-cp1', stepId: 'fb-s1', filesChanged: 0 } })
  d.push(stepDone('fb-s1'))
  d.push(stepStart('fb-s2', 1, 3))
  // Two automatic retries, then a final failure that fails the step and the run.
  d.push({ gapMs: GAP, body: { type: 'action.started', actionId: 'fb-a1', stepId: 'fb-s2', kind: 'navigate', target: target('/prices', { url: 'https://competitor.example/prices' }), residency: 'cloud', destructive: false } })
  d.push({ gapMs: GAP, body: { type: 'action.failed', actionId: 'fb-a1', error: err, attempt: 1, maxAttempts: 3, retrying: true } })
  d.push({ gapMs: GAP, body: { type: 'action.failed', actionId: 'fb-a1', error: err, attempt: 2, maxAttempts: 3, retrying: true } })
  d.push({ gapMs: GAP, body: { type: 'action.failed', actionId: 'fb-a1', error: { ...err, retryable: false }, attempt: 3, maxAttempts: 3, retrying: false } })
  d.push(stepDone('fb-s2', 'failed'))
  d.push({ gapMs: GAP, body: { type: 'run.failed', error: { ...err, retryable: true }, stepId: 'fb-s2' } })
  return materialize('flaky-browser', startMs, d)
}

function takeover(startMs: number): AgentEvent[] {
  const steps: PlanStep[] = [
    { stepId: 'to-s1', title: 'Open the invoice portal' },
    { stepId: 'to-s2', title: 'Reconcile line items' },
    { stepId: 'to-s3', title: 'Submit the reconciliation' },
  ]
  const d: TimedDraft[] = [started('act'), plan(steps)]
  d.push(stepStart('to-s1', 0, 3))
  d.push(...actionDrafts('to-a0', 'to-s1', 'navigate', target('invoices.acme.com', { url: 'https://invoices.acme.com', app: 'Chrome' }), 'cloud'))
  d.push(stepDone('to-s1'))
  d.push(stepStart('to-s2', 1, 3))
  d.push(...actionDrafts('to-a1', 'to-s2', 'click', target('Line 3', { app: 'Chrome' })))
  // User takes over the computer mid-run; the run pauses. …then hands back and the agent resumes.
  d.push({ gapMs: GAP, body: { type: 'custody.changed', custody: 'user', displayIds: ['display-1'] } })
  d.push({ gapMs: GAP, body: { type: 'run.paused', by: 'user' } })
  d.push({ gapMs: GAP * 3, body: { type: 'custody.changed', custody: 'agent', displayIds: ['display-1'] } })
  d.push({ gapMs: GAP, body: { type: 'run.resumed' } })
  d.push(...actionDrafts('to-a2', 'to-s2', 'type', target('Adjusted total', { app: 'Chrome' })))
  d.push(stepDone('to-s2'))
  d.push({ gapMs: GAP, body: { type: 'custody.changed', custody: 'ready', displayIds: [] } })
  d.push(stepStart('to-s3', 2, 3))
  d.push(...actionDrafts('to-a3', 'to-s3', 'command', target('Submit', { app: 'Chrome' }), 'cloud', true))
  d.push(stepDone('to-s3'))
  const outputs: Output[] = [{ outputId: 'to-o1', kind: 'text', label: 'Reconciled 14 line items' }]
  d.push({ gapMs: GAP, body: { type: 'run.completed', outputs, summary: 'Reconciled the invoice portal after a manual takeover.' } })
  return materialize('takeover', startMs, d)
}
function offlineModel(startMs: number): AgentEvent[] {
  const steps: PlanStep[] = [
    { stepId: 'om-s1', title: 'Reach the cloud model' },
    { stepId: 'om-s2', title: 'Fall back to on-device' },
    { stepId: 'om-s3', title: 'Draft the reply' },
  ]
  const netErr: ErrorInfo = { code: 'MODEL_UNREACHABLE', title: 'Cloud model unreachable', body: 'api.model.cloud did not respond.', retryable: true }
  const d: TimedDraft[] = [started('act', 'gpt-cloud-xl', 'quality'), plan(steps)]
  d.push(stepStart('om-s1', 0, 3))
  d.push({ gapMs: GAP, body: { type: 'egress', bytes: 1200, destination: 'api.model.cloud', modelId: 'gpt-cloud-xl' } })
  d.push({ gapMs: GAP, body: { type: 'action.started', actionId: 'om-a0', stepId: 'om-s1', kind: 'request', target: target('api.model.cloud', { url: 'https://api.model.cloud' }), residency: 'cloud', destructive: false } })
  d.push({ gapMs: GAP, body: { type: 'action.failed', actionId: 'om-a0', error: netErr, attempt: 1, maxAttempts: 2, retrying: true } })
  d.push({ gapMs: GAP, body: { type: 'action.failed', actionId: 'om-a0', error: { ...netErr, retryable: false }, attempt: 2, maxAttempts: 2, retrying: false } })
  d.push(stepDone('om-s1', 'failed'))
  d.push({ gapMs: GAP, body: { type: 'plan.updated', steps, reason: 'Cloud model unreachable — switching to the on-device model.' } })
  d.push({ gapMs: GAP, body: { type: 'message.agent', messageId: 'om-m1', delta: 'Cloud model unreachable. Falling back to the on-device model (Llama 3.1 8B).', final: true } })
  d.push(stepStart('om-s2', 1, 3))
  d.push(...actionDrafts('om-a1', 'om-s2', 'read', target('on-device model')))
  d.push(stepDone('om-s2'))
  d.push(stepStart('om-s3', 2, 3))
  d.push(...actionDrafts('om-a2', 'om-s3', 'write', target('reply.txt', { path: '~/Drafts/reply.txt' })))
  d.push(stepDone('om-s3'))
  const outputs: Output[] = [{ outputId: 'om-o1', kind: 'file', label: 'reply.txt', path: '~/Drafts/reply.txt' }]
  d.push({ gapMs: GAP, body: { type: 'run.completed', outputs, summary: 'Cloud model was unreachable; drafted the reply on-device.' } })
  return materialize('offline-model', startMs, d)
}

// Long run: 1,000 actions across 30 steps (memory + list virtualisation). Deterministic, index-based.
function longRun(startMs: number): AgentEvent[] {
  const STEPS = 30, ACTIONS = 1000
  const steps: PlanStep[] = Array.from({ length: STEPS }, (_, i) => ({ stepId: `lr-s${i}`, title: `Batch ${i + 1} of ${STEPS}` }))
  const d: TimedDraft[] = [started('act'), plan(steps)]
  let done = 0
  for (let i = 0; i < STEPS; i++) {
    const stepId = `lr-s${i}`
    d.push(stepStart(stepId, i, STEPS, LONG_GAP))
    const n = Math.floor(ACTIONS / STEPS) + (i < ACTIONS % STEPS ? 1 : 0)
    for (let k = 0; k < n; k++) {
      const idx = done + k
      d.push(...actionDrafts(`lr-a${idx}`, stepId, idx % 3 === 0 ? 'read' : 'write', target(`record ${idx + 1}`, { path: `~/crm/rec-${idx + 1}.json` }), 'local', false, LONG_GAP))
    }
    done += n
    if (i % 5 === 4) d.push({ gapMs: LONG_GAP, body: { type: 'checkpoint.created', checkpointId: `lr-cp${i}`, stepId, filesChanged: done } })
    d.push(stepDone(stepId, 'done', LONG_GAP))
  }
  d.push({ gapMs: LONG_GAP, body: { type: 'run.completed', outputs: [{ outputId: 'lr-o1', kind: 'text', label: `Migrated ${ACTIONS} records` }], summary: `Migrated ${ACTIONS} CRM records across ${STEPS} steps.` } })
  return materialize('long-run', startMs, d)
}

// Stress: ~50 events per second for 60 s (≈3,000 timed events at 20 ms spacing) for the frame budget.
function stress(startMs: number): AgentEvent[] {
  const STEPS = 12, ACTIONS = 1500
  const steps: PlanStep[] = Array.from({ length: STEPS }, (_, i) => ({ stepId: `st-s${i}`, title: `Phase ${i + 1}` }))
  const d: TimedDraft[] = [
    { gapMs: 0, body: { type: 'run.started', mode: 'act', modelId: 'llama-3.1-8b', profileId: 'fast', origin: 'composer' } },
    { gapMs: STRESS_GAP, body: { type: 'plan.proposed', steps } },
  ]
  const per = Math.ceil(ACTIONS / STEPS)
  let a = 0
  for (let i = 0; i < STEPS; i++) {
    const stepId = `st-s${i}`
    d.push({ gapMs: STRESS_GAP, body: { type: 'step.started', stepId, index: i, total: STEPS } })
    for (let k = 0; k < per && a < ACTIONS; k++) {
      const id = `st-a${a++}`
      d.push({ gapMs: STRESS_GAP, body: { type: 'action.started', actionId: id, stepId, kind: 'read', target: target(`event ${a}`), residency: 'local', destructive: false } })
      d.push({ gapMs: STRESS_GAP, body: { type: 'action.completed', actionId: id, durationMs: 8 } })
    }
    d.push({ gapMs: STRESS_GAP, body: { type: 'step.completed', stepId, status: 'done' } })
  }
  d.push({ gapMs: STRESS_GAP, body: { type: 'run.completed', outputs: [{ outputId: 'st-o1', kind: 'text', label: `${a} events replayed` }], summary: 'Sustained roughly 50 events per second for 60 seconds.' } })
  return materialize('stress', startMs, d)
}
/** Build one scenario's scripted event stream, anchored at `startMs` (deterministic given it). */
export function buildEventScenario(id: ScenarioId, startMs: number): AgentEvent[] {
  switch (id) {
    case 'organise-downloads': return organiseDownloads(startMs)
    case 'expense-form': return expenseForm(startMs)
    case 'flaky-browser': return flakyBrowser(startMs)
    case 'long-run': return longRun(startMs)
    case 'stress': return stress(startMs)
    case 'takeover': return takeover(startMs)
    case 'offline-model': return offlineModel(startMs)
  }
}

/** Every scenario's stream keyed by id, sharing one `startMs`. */
export function buildAllEventScenarios(startMs: number): Record<ScenarioId, AgentEvent[]> {
  const out = {} as Record<ScenarioId, AgentEvent[]>
  for (const id of SCENARIO_IDS) out[id] = buildEventScenario(id, startMs)
  return out
}
