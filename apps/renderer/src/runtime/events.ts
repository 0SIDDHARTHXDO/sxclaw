// Agent runtime event contract (PRD §16.3). The agent runtime streams AgentEvents to the
// main process, which validates them and forwards them to every window; the renderer projects
// them into the normalised `runs` store (runsStore.ts). RuntimeCommands travel the other way
// (renderer → main → runtime). This is the canonical PRD `src/ipc/events.ts` shape, kept as a
// pure type module (no runtime code) so both the mock runtime (§16.5) and the real IPC path
// share one contract. Additive/dev-safe: nothing here imports DOM or touches apps/desktop.
export type Id = string
export type Mode = 'ask' | 'plan' | 'act' | 'autopilot'
export type Residency = 'local' | 'lan' | 'cloud'
export type ActionKind =
  | 'click' | 'type' | 'read' | 'write' | 'navigate' | 'command' | 'screenshot' | 'wait' | 'ask' | 'request'
// Structurally identical to aperture/custodyModel.ts CustodyState (the custody surfaces reuse
// that one); redeclared here so the event contract stays self-contained per the PRD listing.
export type CustodyState = 'off' | 'permission' | 'ready' | 'agent' | 'user' | 'paused' | 'approval' | 'denied'

export interface ErrorInfo { code: string; title: string; body: string; details?: string; retryable: boolean }
export interface Target { label: string; app?: string; point?: { x: number; y: number; displayId: Id }; path?: string; url?: string }
export interface PlanStep { stepId: Id; title: string; rationale?: string }
export interface Output { outputId: Id; kind: 'file' | 'text' | 'link'; label: string; path?: string; url?: string }

export interface Base { runId: Id; taskId: Id; workspaceId: Id; seq: number; at: string }

export type AgentEvent = Base & (
  | { type: 'run.started'; mode: Mode; modelId: Id; profileId: Id; origin: 'composer' | 'automation' | 'palette' }
  | { type: 'plan.proposed'; steps: PlanStep[] }
  | { type: 'plan.updated'; steps: PlanStep[]; reason: string }
  | { type: 'step.started'; stepId: Id; index: number; total: number }
  | { type: 'step.completed'; stepId: Id; status: 'done' | 'failed' | 'skipped'; error?: ErrorInfo }
  | { type: 'action.started'; actionId: Id; stepId: Id; kind: ActionKind; target: Target; residency: Residency; destructive: boolean }
  | { type: 'action.committed'; actionId: Id }
  | { type: 'action.completed'; actionId: Id; screenshotId?: Id; durationMs: number }
  | { type: 'action.failed'; actionId: Id; error: ErrorInfo; attempt: number; maxAttempts: number; retrying: boolean }
  | { type: 'approval.requested'; approvalId: Id; stepId: Id; actionClass: string; title: string; reason: string;
      payload: unknown; reversible: boolean; residency: Residency; relaxable: boolean }
  | { type: 'approval.resolved'; approvalId: Id; decision: 'approved' | 'denied' | 'expired' }
  | { type: 'message.agent'; messageId: Id; delta: string; final: boolean }
  | { type: 'question.asked'; questionId: Id; text: string; options?: string[] }
  | { type: 'checkpoint.created'; checkpointId: Id; stepId: Id; filesChanged: number }
  | { type: 'custody.changed'; custody: CustodyState; displayIds: Id[] }
  | { type: 'egress'; bytes: number; destination: string; modelId?: Id }
  | { type: 'run.paused'; by: 'user' | 'input' | 'approval' | 'error' }
  | { type: 'run.resumed' }
  | { type: 'run.completed'; outputs: Output[]; summary: string }
  | { type: 'run.failed'; error: ErrorInfo; stepId?: Id }
  | { type: 'run.stopped'; by: 'user' | 'policy' }
)
export type RuntimeCommand =
  | { type: 'run.launch'; intent: string; context: Id[]; mode: Mode; modelId: Id; profileId: Id; background: boolean }
  | { type: 'run.pause' | 'run.resume' | 'run.stop'; runId: Id }
  | { type: 'run.steer'; runId: Id; text: string; context: Id[] }
  | { type: 'approval.resolve'; approvalId: Id; decision: 'approved' | 'denied'; editedPayload?: unknown; remember?: boolean }
  | { type: 'custody.takeOver' | 'custody.handBack'; runId: Id }
  | { type: 'step.retry' | 'step.skip'; runId: Id; stepId: Id }
  | { type: 'checkpoint.restore'; runId: Id; checkpointId: Id }
  | { type: 'estimate.request'; intent: string; context: Id[]; mode: Mode }

/** Discriminant union of every event `type`, handy for exhaustive tests and dev tooling. */
export type AgentEventType = AgentEvent['type']

/** The event types the projection treats as terminal for a run (no further steps expected). */
export const TERMINAL_EVENT_TYPES: readonly AgentEventType[] = ['run.completed', 'run.failed', 'run.stopped']

/** Narrowing helper: is this a terminal run event? */
export function isTerminalEvent(ev: AgentEvent): boolean {
  return (TERMINAL_EVENT_TYPES as readonly string[]).includes(ev.type)
}

/** PRD §16.3 rule 3: catch-up never animates. Events older than 2 s (reconnect, opening a
 *  finished task, or a replay) apply as final state with no Strikes, ripples, or staggers. */
export const CATCH_UP_MS = 2000
export function eventAnimates(eventAtMs: number, nowMs: number): boolean {
  return nowMs - eventAtMs <= CATCH_UP_MS
}
