/**
 * Session-summary helpers (PRDIDE §7.10 / §11.5, FR-CODE-071 session detail) —
 * pure, DOM-free.
 *
 * Rolls the persisted, hash-chained agent audit trail up into per-session
 * totals: how many turns ran, how many patches were proposed, how many tasks
 * and verifications executed, how many approvals and permission denials, and
 * the wall-clock span the trail covers. Every number here is a COUNT of rows
 * the main process actually persisted — this layer invents nothing (RULE A).
 * `verify.result` carries only a redacted free-text summary, so we count
 * verifications but never parse their text to guess a pass/fail split.
 */

import type { CodeAgentAuditEvent } from '@openassist/shared-contracts'

export interface CodeSessionSummary {
  /** Completed turns (turn.done rows). */
  readonly turns: number
  /** Turns that started (turn.start rows) — may exceed `turns` if one is still running. */
  readonly turnsStarted: number
  readonly patchesProposed: number
  readonly tasksRun: number
  /** Code verifications + browser verifications, combined. */
  readonly verifications: number
  readonly approvalsRequested: number
  readonly approvalsDecided: number
  readonly permissionDenials: number
  /** Rows whose type is none of the known categories — keeps the total honest. */
  readonly other: number
  /** Total persisted rows. */
  readonly total: number
  /** Earliest / latest finite timestamp across the trail, or null when none is finite. */
  readonly firstAt: number | null
  readonly lastAt: number | null
  /** lastAt − firstAt in ms, or null when either bound is missing. */
  readonly durationMs: number | null
}

const EMPTY: CodeSessionSummary = {
  turns: 0,
  turnsStarted: 0,
  patchesProposed: 0,
  tasksRun: 0,
  verifications: 0,
  approvalsRequested: 0,
  approvalsDecided: 0,
  permissionDenials: 0,
  other: 0,
  total: 0,
  firstAt: null,
  lastAt: null,
  durationMs: null
}

/**
 * Fold an audit trail into per-session totals. The counts are exhaustive over
 * the known audit types (see auditTypeLabel in CodeAgentPanel); anything else
 * falls into `other` so `total` always equals `events.length`.
 */
export function summarizeAudit(events: readonly CodeAgentAuditEvent[]): CodeSessionSummary {
  if (events.length === 0) return EMPTY

  let turns = 0
  let turnsStarted = 0
  let patchesProposed = 0
  let tasksRun = 0
  let verifications = 0
  let approvalsRequested = 0
  let approvalsDecided = 0
  let permissionDenials = 0
  let other = 0
  let firstAt: number | null = null
  let lastAt: number | null = null

  for (const event of events) {
    switch (event.type) {
      case 'turn.start': turnsStarted += 1; break
      case 'turn.done': turns += 1; break
      case 'patch.proposed': patchesProposed += 1; break
      case 'task.run': tasksRun += 1; break
      case 'verify.result':
      case 'browser_verify.result': verifications += 1; break
      case 'approval.requested': approvalsRequested += 1; break
      case 'approval.decided': approvalsDecided += 1; break
      case 'permission.denied': permissionDenials += 1; break
      default: other += 1; break
    }

    if (Number.isFinite(event.at)) {
      if (firstAt === null || event.at < firstAt) firstAt = event.at
      if (lastAt === null || event.at > lastAt) lastAt = event.at
    }
  }

  const durationMs = firstAt !== null && lastAt !== null ? Math.max(0, lastAt - firstAt) : null

  return {
    turns,
    turnsStarted,
    patchesProposed,
    tasksRun,
    verifications,
    approvalsRequested,
    approvalsDecided,
    permissionDenials,
    other,
    total: events.length,
    firstAt,
    lastAt,
    durationMs
  }
}

/**
 * A compact wall-clock span: "—" when unknown, "<1s" under a second, else the
 * largest two units (e.g. "2h 5m", "3m 12s", "45s").
 */
export function formatDuration(ms: number | null, unknown: string): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return unknown
  if (ms < 1_000) return '<1s'
  const totalSeconds = Math.floor(ms / 1_000)
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  return `${seconds}s`
}
