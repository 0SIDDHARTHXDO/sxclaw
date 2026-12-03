/**
 * Code notification model + rate-limiting policy (PRDIDE FR-CODE-073).
 *
 * The tasks/agent/chat surfaces all emit real TERMINAL events; this module turns
 * a chosen few of them into at most a handful of visible toasts. Two honest
 * guarantees, both PURE and unit-tested here so the UI stays dumb:
 *
 *  1. RULE A/B — a notification is only ever built from a REAL terminal event
 *     (a finished task run, a finished agent turn, a failed model call). Nothing
 *     here fabricates a state; each builder maps one event to one descriptor and
 *     carries only that event's own data.
 *  2. "never one toast per tool call" (FR-073) — bursts collapse. Repeats of the
 *     same event identity fold into one row (a ×N counter), and a flurry of the
 *     same KIND inside a short window collapses into a single updating row rather
 *     than stacking. A hard cap and a TTL bound the stack either way.
 *
 * NOTE: FR-073 also lists "external file change". That is now built: the main
 * watcher tags each 'tree' event with an origin (self vs. external) via a
 * self-write echo suppressor, and {@link externalChangeNotification} turns an
 * `origin: 'external'` burst into a single coalescing toast. A self-originated
 * echo never reaches here, so the toast means a real outside modification.
 */

import type { CodeTaskRun } from '@openassist/shared-contracts'

export type CodeNotificationTone = 'success' | 'error' | 'info'

export type CodeNotificationData =
  | { readonly kind: 'task'; readonly label: string; readonly state: 'passed' | 'failed' | 'stopped'; readonly exitCode: number | null; readonly durationMs: number | null }
  | { readonly kind: 'agent'; readonly outcome: 'completed' | 'stopped' | 'failed'; readonly detail: string }
  | { readonly kind: 'model-unreachable'; readonly detail: string }
  | { readonly kind: 'external-change'; readonly dir: string }

export interface CodeNotification {
  readonly id: string
  readonly tone: CodeNotificationTone
  /** Same identity coalesces into one row instead of stacking. */
  readonly dedupeKey: string
  /** Wall-clock ms the (latest) event arrived; drives TTL + ordering. */
  readonly at: number
  /** How many further same-key/same-kind events folded into this row (0 = shown once). */
  readonly coalescedCount: number
  readonly data: CodeNotificationData
}

export interface NotificationPolicy {
  readonly ttlMs: number
  readonly maxVisible: number
  readonly coalesceWindowMs: number
}

export const DEFAULT_NOTIFICATION_POLICY: NotificationPolicy = {
  ttlMs: 9_000,
  maxVisible: 4,
  coalesceWindowMs: 2_500
}

/** Drop notifications whose TTL has elapsed relative to `now`. */
export function pruneExpired(list: readonly CodeNotification[], now: number, ttlMs: number): readonly CodeNotification[] {
  return list.filter((n) => now - n.at < ttlMs)
}

/**
 * Fold `incoming` into the currently visible set under the rate-limit policy.
 * Order of precedence: same identity replaces in place (×N); else a same-kind
 * row still inside the coalesce window absorbs it (×N); else it is appended and
 * the oldest row is dropped once the cap is exceeded. Pure — the store supplies
 * `now` and the notification's id.
 */
export function pushNotification(
  current: readonly CodeNotification[],
  incoming: CodeNotification,
  now: number,
  policy: NotificationPolicy = DEFAULT_NOTIFICATION_POLICY
): readonly CodeNotification[] {
  const live = pruneExpired(current, now, policy.ttlMs)

  // 1. Same event identity → replace in place, bump the fold counter.
  const sameKey = live.findIndex((n) => n.dedupeKey === incoming.dedupeKey)
  if (sameKey !== -1) {
    const prev = live[sameKey]!
    const merged: CodeNotification = { ...incoming, coalescedCount: prev.coalescedCount + 1 }
    return live.map((n, i) => (i === sameKey ? merged : n))
  }

  // 2. Same kind within the window → collapse into the most recent such row so a
  //    flurry of finishes never stacks one toast per event.
  let recentIdx = -1
  let recentAt = -1
  for (let i = 0; i < live.length; i += 1) {
    const n = live[i]!
    if (n.data.kind === incoming.data.kind && now - n.at < policy.coalesceWindowMs && n.at > recentAt) {
      recentIdx = i
      recentAt = n.at
    }
  }
  if (recentIdx !== -1) {
    const prev = live[recentIdx]!
    const merged: CodeNotification = { ...incoming, coalescedCount: prev.coalescedCount + 1 }
    return live.map((n, i) => (i === recentIdx ? merged : n))
  }

  // 3. A genuinely new row; cap the stack by evicting the oldest.
  const next = [...live, incoming]
  if (next.length <= policy.maxVisible) return next
  const oldest = next.reduce((min, n) => (n.at < min.at ? n : min), next[0]!)
  return next.filter((n) => n !== oldest)
}

/** Build a toast from a finished task run; null for a run that is still going. */
export function taskRunNotification(run: CodeTaskRun, now: number, id: string): CodeNotification | null {
  if (run.state !== 'passed' && run.state !== 'failed' && run.state !== 'stopped') return null
  const tone: CodeNotificationTone = run.state === 'passed' ? 'success' : run.state === 'failed' ? 'error' : 'info'
  return {
    id,
    tone,
    dedupeKey: `task:${run.id}`,
    at: now,
    coalescedCount: 0,
    data: { kind: 'task', label: run.label, state: run.state, exitCode: run.exitCode, durationMs: run.durationMs }
  }
}

/** Build a toast from a finished agent turn (completed / stopped / failed). */
export function agentDoneNotification(
  input: { readonly outcome: 'completed' | 'stopped' | 'failed'; readonly turnId: string; readonly summary: string; readonly errorMessage: string | null },
  now: number,
  id: string
): CodeNotification {
  const tone: CodeNotificationTone = input.outcome === 'completed' ? 'success' : input.outcome === 'failed' ? 'error' : 'info'
  const detail = input.outcome === 'failed' ? (input.errorMessage ?? input.summary) : input.summary
  return {
    id,
    tone,
    dedupeKey: `agent:${input.turnId}`,
    at: now,
    coalescedCount: 0,
    data: { kind: 'agent', outcome: input.outcome, detail: detail.trim() }
  }
}

/** Build a toast from a failed chat/model call (FR-073 "model unreachable"). */
export function modelUnreachableNotification(detail: string | null, now: number, id: string): CodeNotification {
  return {
    id,
    tone: 'error',
    dedupeKey: 'model-unreachable',
    at: now,
    coalescedCount: 0,
    data: { kind: 'model-unreachable', detail: (detail ?? '').trim() }
  }
}

/**
 * Build a toast from a REAL external file change (FR-073). Only reached when the
 * watcher classified the burst `origin: 'external'` — a self-write echo is
 * suppressed upstream. A constant dedupeKey folds a flurry of outside edits into
 * a single ×N row rather than one toast per changed directory; `dir` carries the
 * latest changed directory ('' = workspace root) for the body.
 */
export function externalChangeNotification(dir: string, now: number, id: string): CodeNotification {
  return {
    id,
    tone: 'info',
    dedupeKey: 'external-change',
    at: now,
    coalescedCount: 0,
    data: { kind: 'external-change', dir }
  }
}
