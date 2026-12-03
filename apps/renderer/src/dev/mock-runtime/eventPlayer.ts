// Timed-event replay player (PRD §16.5). The pure, DOM-free core the dev harness drives: it turns
// a scripted AgentEvent stream (eventScenarios.ts) into a schedule and, given a virtual clock,
// reports which events have become due so the harness can fold them into the runs store. All timing
// lives in each event's ISO `at` (offset from the first event); this module never reads a real
// clock, so the same (session, cursor, elapsedMs) always yields the same result. The harness owns
// the store, the wall-clock loop, the speed multiplier, and re-stamps `seq` when it splices an
// injected event, so nothing here depends on Date.now / Math.random.
import type { AgentEvent, Id } from '../../runtime'

/** Speed multipliers the dev panel offers (§16.5: 0.25× to 4×). */
export const REPLAY_SPEEDS: readonly number[] = [0.25, 0.5, 1, 2, 4]
export const DEFAULT_SPEED = 1

/** Absolute virtual offset (ms from the first event) for each event, derived from its ISO `at`. */
export function eventOffsets(events: readonly AgentEvent[]): number[] {
  if (events.length === 0) return []
  const base = Date.parse(events[0]!.at)
  const b = Number.isNaN(base) ? 0 : base
  return events.map((e) => {
    const t = Date.parse(e.at)
    return Number.isNaN(t) ? 0 : Math.max(0, t - b)
  })
}

/** A prepared replay: the stream, its precomputed offsets, and the run it drives. */
export interface ReplaySession { events: readonly AgentEvent[]; offsets: readonly number[]; runId: Id }

/** Prepare a scenario stream for replay (precomputes the schedule once). */
export function makeSession(events: readonly AgentEvent[]): ReplaySession {
  return { events, offsets: eventOffsets(events), runId: events[0]?.runId ?? '' }
}

/** Replay cursor: how many events have been applied, and the virtual clock position (ms). */
export interface PlayerCursor { applied: number; elapsedMs: number }
export const START_CURSOR: PlayerCursor = { applied: 0, elapsedMs: 0 }

/** Newly-due events (to fold into the store) plus the advanced cursor. */
export interface DueResult { events: AgentEvent[]; cursor: PlayerCursor }
/** Advance the virtual clock to `elapsedMs` and return the events that became due (offset ≤ clock),
 *  in order, plus the new cursor. The clock never runs backwards. Pure — the caller applies them. */
export function advanceTo(session: ReplaySession, cursor: PlayerCursor, elapsedMs: number): DueResult {
  const clock = Math.max(cursor.elapsedMs, elapsedMs)
  const { events, offsets } = session
  const due: AgentEvent[] = []
  let i = cursor.applied
  while (i < events.length && offsets[i]! <= clock) { due.push(events[i]!); i++ }
  return { events: due, cursor: { applied: i, elapsedMs: clock } }
}

/** Step exactly one event forward regardless of the clock (dev panel Step button). Snaps the
 *  virtual clock to that event's offset so a later Play resumes cleanly from here. */
export function stepOne(session: ReplaySession, cursor: PlayerCursor): DueResult {
  const i = cursor.applied
  if (i >= session.events.length) return { events: [], cursor }
  const ev = session.events[i]!
  return { events: [ev], cursor: { applied: i + 1, elapsedMs: Math.max(cursor.elapsedMs, session.offsets[i]!) } }
}

/** Have all scripted events been applied? */
export function isComplete(session: ReplaySession, cursor: PlayerCursor): boolean {
  return cursor.applied >= session.events.length
}

/** Total virtual duration of the stream (ms) — the offset of its last event. */
export function totalDurationMs(session: ReplaySession): number {
  return session.offsets.length > 0 ? session.offsets[session.offsets.length - 1]! : 0
}

/** The three things the dev panel can inject "at any moment" (§16.5). */
export type InjectionKind = 'approval' | 'question' | 'error'
export interface InjectionBase { runId: Id; taskId: Id; workspaceId: Id; at: string; stepId?: Id; nonce: number }

/** Build an injected event. `seq` is a placeholder (0): the harness re-stamps it to the run's next
 *  seq so it splices into the live stream contiguously. Deterministic given `nonce`. */
export function buildInjection(kind: InjectionKind, base: InjectionBase): AgentEvent {
  const { runId, taskId, workspaceId, at, nonce } = base
  const stepId = base.stepId ?? ''
  const head = { runId, taskId, workspaceId, seq: 0, at }
  switch (kind) {
    case 'approval':
      return { ...head, type: 'approval.requested', approvalId: `inj-ap-${nonce}`, stepId, actionClass: 'injected.approval', title: 'Injected approval', reason: 'Injected from the dev panel to exercise the approval surface.', payload: { injected: true }, reversible: true, residency: 'local', relaxable: true }
    case 'question':
      return { ...head, type: 'question.asked', questionId: `inj-q-${nonce}`, text: 'Injected question — which option should the agent take?', options: ['Option A', 'Option B'] }
    case 'error':
      return { ...head, type: 'run.failed', error: { code: 'INJECTED', title: 'Injected error', body: 'Injected from the dev panel to exercise the error surface.', retryable: true }, ...(stepId ? { stepId } : {}) }
  }
}
