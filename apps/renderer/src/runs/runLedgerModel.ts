import { MODE_CAPABILITIES, resolveExecutionMode } from '@openassist/shared-contracts'
import type { ActionCategory, ExecutionMode, ModePermissionCeiling, PermissionDecision, PermissionDecisionOutcome, RunEventRecord, RunLedgerMode, RunRecord } from '@openassist/shared-contracts'

export type RunEventFilter = 'all' | 'messages' | 'reads' | 'edits' | 'commands' | 'approvals' | 'errors'

export type RunStatusTone = 'live' | 'success' | 'warning' | 'danger' | 'muted'

export function runStatusTone(status: RunRecord['status']): RunStatusTone {
  switch (status) {
    case 'starting': case 'planning': case 'running': case 'waiting': return 'live'
    case 'completed': return 'success'
    case 'failed': return 'danger'
    case 'paused': case 'interrupted': return 'warning'
    case 'stopped': return 'muted'
  }
}

export function nextRunId(ids: readonly string[], currentId: string | null, delta: number): string | null {
  if (ids.length === 0) return null
  const current = currentId === null ? -1 : ids.indexOf(currentId)
  const next = current < 0 ? (delta >= 0 ? 0 : ids.length - 1) : (current + delta + ids.length) % ids.length
  return ids[next] ?? null
}

export function formatRunTimestamp(timestamp: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
}

export function taskTitle(tasks: readonly { id: string; title: string }[], taskId: string): string {
  return tasks.find((task) => task.id === taskId)?.title ?? taskId
}

export function eventLabel(type: string): string {
  // Event type is a backend-owned technical identifier. Keep it visible for
  // inspectability, but never stringify payloads or raw provider output here.
  return type.replaceAll('.', ' · ')
}

/**
 * Event filtering is a projection concern, not a second source of runtime
 * state. Keep the classification derived from the persisted event type so a
 * refresh cannot make an event disappear merely because a local flag changed.
 */
export function eventMatches(event: RunEventRecord, filter: RunEventFilter): boolean {
  if (filter === 'all') return true
  const type = event.type.toLowerCase()
  const tool = typeof event.payload.tool === 'string' ? event.payload.tool : ''
  const category = ['read_file', 'list_dir', 'search_code', 'search_files', 'list_files'].includes(tool) ? 'reads'
    : ['propose_patch', 'write_file', 'edit_file', 'delete_file', 'move_file'].includes(tool) ? 'edits'
    : ['run_task', 'verify', 'browser_verify', 'exec', 'run_command'].includes(tool) ? 'commands' : null
  if (type.startsWith('tool.') && filter === category) return true
  if (filter === 'errors') return type.includes('failed') || type.includes('error')
  if (filter === 'approvals') return type.includes('approval') || type.includes('permission') || type.includes('question')
  // E25 install events (env origin) belong under Commands: an install job's state
  // timeline and its verify records are the run's executed actions, and without
  // these terms they only appear under All.
  if (filter === 'commands') {
    return type.includes('command') || type.includes('exec') || type.includes('verification') ||
      type.includes('terminal') || type.includes('install.job') || type.includes('verify.result') ||
      type.includes('probe.result') || type.includes('env.')
  }
  if (filter === 'edits') return type.includes('edit') || type.includes('patch') || type.includes('checkpoint') || type.includes('write')
  if (filter === 'reads') return type.includes('read') || type.includes('search') || type.includes('context') || type.includes('inspect')
  return type.includes('message') || type.includes('model') || type.includes('plan') || type.includes('run.')
}

export type PermissionDecisionTone = 'success' | 'danger' | 'warning'

/**
 * Semantic tone for an authorization outcome — never colour alone. An allowed,
 * granted, or user-confirmed action reads as success; a denial or policy block
 * as danger; an expiry/abort as a warning.
 */
export function permissionOutcomeTone(outcome: PermissionDecisionOutcome): PermissionDecisionTone {
  switch (outcome) {
    case 'allowed': case 'granted': case 'confirmed': return 'success'
    case 'denied': case 'blocked': return 'danger'
    case 'timeout': return 'warning'
  }
}

/**
 * Index the run's durable decision trace by id so an event can surface the
 * authorization that gated it. This is a projection of persisted records; a
 * missing id simply means that event carries no decision, never a fabricated one.
 */
export function indexDecisions(decisions: readonly PermissionDecision[]): Map<string, PermissionDecision> {
  const byId = new Map<string, PermissionDecision>()
  for (const decision of decisions) byId.set(decision.id, decision)
  return byId
}

export interface RunModeCapability {
  /** The execution-mode profile the run's recorded ledger mode resolves to (arreui §17.1). */
  readonly executionMode: ExecutionMode
  readonly ceiling: ModePermissionCeiling
  /** The mode's enforced tool allowlist, in the Sentinel action taxonomy. */
  readonly categories: readonly ActionCategory[]
}

/**
 * Project a run's recorded ledger mode onto the execution-mode profile that governs its tool
 * allowlist, so the Ledger header can show the mode and its enforced allowlist (arreui §17.1 /
 * §30.3 rule 1). `categories` comes straight from MODE_CAPABILITIES — the SAME contract the
 * ToolRunner enforces as its first decisive gate — so this is a faithful projection of the
 * mode's capability, never a per-run guess about what any individual action was allowed to do
 * (that truth lives in the durable decision trace). The legacy ledger enum is resolved through
 * the shared alias (act/autopilot → agent) exactly as enforcement does. When the run recorded an
 * explicit `executionMode` (a §17.1 mode the user selected), that is authoritative and the legacy
 * enum is not consulted.
 */
export function runModeCapability(mode: RunLedgerMode, executionMode?: ExecutionMode | null): RunModeCapability {
  const effective = executionMode ?? resolveExecutionMode(mode)
  const capability = MODE_CAPABILITIES[effective]
  return { executionMode: effective, ceiling: capability.ceiling, categories: capability.allowedCategories }
}

/** Injectable timers so the coalescer is unit-testable without real time. */
export interface CoalescerTimers {
  set: (callback: () => void, delayMs: number) => unknown
  clear: (handle: unknown) => void
}

export interface Coalescer {
  /** Requests a run; a call inside an open window joins the pending one (no extra run). */
  readonly schedule: () => void
  /** Drops any pending run (call on unmount). */
  readonly dispose: () => void
}

const realTimers: CoalescerTimers = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

/**
 * Coalesces a burst of triggers into at most one `run` per `delayMs` window (arreui §33's
 * "50 ms Ledger batching"). A run that arrives while the window is open is folded into it;
 * only once the window closes can a new one be scheduled. This keeps a fast stream of ledger
 * events from reloading the list once per event.
 */
export function createCoalescer(run: () => void, delayMs = 50, timers: CoalescerTimers = realTimers): Coalescer {
  let handle: unknown = null
  return {
    schedule(): void {
      if (handle !== null) return
      handle = timers.set(() => {
        handle = null
        run()
      }, delayMs)
    },
    dispose(): void {
      if (handle === null) return
      timers.clear(handle)
      handle = null
    }
  }
}

export interface AnnouncementThrottle {
  /** Queues the LATEST message; only one announcement is delivered per window (arreui §32). */
  readonly push: (message: string) => void
  /** Cancels any pending announcement (call on unmount). */
  readonly dispose: () => void
}

/**
 * Throttles screen-reader announcements so a burst of Ledger events produces ONE polite
 * message instead of one per event. The newest message in a window wins (a summary beats a
 * stale count). Timers are injectable so this is unit-tested without real time.
 */
export function createAnnouncementThrottle(
  deliver: (message: string) => void,
  delayMs = 1_000,
  setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = setTimeout,
  clearTimer: (handle: ReturnType<typeof setTimeout>) => void = clearTimeout
): AnnouncementThrottle {
  let pending: string | null = null
  let handle: ReturnType<typeof setTimeout> | null = null
  return {
    push(message: string): void {
      pending = message
      if (handle !== null) return
      handle = setTimer(() => {
        handle = null
        const latest = pending
        pending = null
        if (latest !== null) deliver(latest)
      }, delayMs)
    },
    dispose(): void {
      if (handle !== null) { clearTimer(handle); handle = null }
      pending = null
    }
  }
}
