// Notification model (PRD §13.22 + §14.5). Pure, DOM-free rules for the notification system:
// which channels an event fires on (levels 1–4), how completions batch, the system-notification
// rate limit, and how the Notification Center groups items into Today / Earlier with relative
// time stamps. No Date.now / Math.random here — callers pass `now` (epoch ms); only the explicit
// `new Date(now)` day boundary is used, which is deterministic. NotificationCenter.tsx renders;
// notificationStore.ts holds the list. Toasts are the separate §13.21 primitive (Toast.tsx).

/** The kinds the Notification Center shows (§13.22 item glyphs). */
export type NotificationKind =
  | 'approval' | 'completed' | 'failed' | 'automation' | 'update' | 'system'

/** §14.5 channels: 1 Ambient, 2 In-app (toast), 3 Attention, 4 System (OS). */
export type NotificationLevel = 1 | 2 | 3 | 4

/** The events that route to channels (§14.5 event table). */
export type NotificationEvent =
  | 'approval-needed' | 'run-completed' | 'run-failed' | 'automation-failed' | 'update-available'

export interface NotificationItem {
  id: string
  kind: NotificationKind
  title: string
  detail?: string
  /** Epoch ms. */
  time: number
  read: boolean
  /** The object this opens (a task, automation, …) when clicked (§13.22). */
  targetId?: string
  /** Approval items carry a Review button (§13.22). */
  needsReview?: boolean
}

export interface NotificationContext {
  /** SXCLAW is in the background (§14.5 background column). */
  background: boolean
  /** run-completed in the foreground fires a toast only when the user is on another screen. */
  onOtherScreen?: boolean
}

/** The channels an event fires on (§14.5), ascending and de-duplicated. Level 1 always fires. */
export function notificationLevels(event: NotificationEvent, ctx: NotificationContext): NotificationLevel[] {
  const { background, onOtherScreen = false } = ctx
  const s = new Set<NotificationLevel>([1]) // ambient — everything that changes state
  switch (event) {
    case 'approval-needed':
      s.add(3)
      if (background) s.add(4) // always in the background, unless the OS is in do-not-disturb
      break
    case 'run-completed':
      if (background) s.add(4)
      else if (onOtherScreen) s.add(2) // toast only when the user is on another screen
      break
    case 'run-failed':
    case 'automation-failed':
      if (background) s.add(4)
      else s.add(2)
      break
    case 'update-available':
      break // level 1 only, in both states
  }
  return [...s].sort((a, b) => a - b)
}
/** At most one system notification per 10 s, except approvals (§14.5). */
export const SYSTEM_MIN_GAP_MS = 10000

/** Whether a system (level 4) notification may fire now given the last one's time (§14.5). */
export function shouldEmitSystem(
  kind: NotificationKind,
  lastSystemAt: number | null,
  now: number,
  minGapMs: number = SYSTEM_MIN_GAP_MS,
): boolean {
  if (kind === 'approval') return true // approvals are never batched or delayed
  if (lastSystemAt == null) return true
  return now - lastSystemAt >= minGapMs
}

/** Completions within 10 s of each other merge into one item (§14.5). */
export const COMPLETION_BATCH_MS = 10000

/**
 * Merge runs of 'completed' items whose gaps are within `windowMs` into a single
 * "N tasks completed" item (§14.5); other kinds pass through. Result is newest-first.
 */
export function batchCompletions(
  items: readonly NotificationItem[],
  windowMs: number = COMPLETION_BATCH_MS,
): NotificationItem[] {
  const completed = items.filter((i) => i.kind === 'completed').slice().sort((a, b) => a.time - b.time)
  const out: NotificationItem[] = items.filter((i) => i.kind !== 'completed')
  let cluster: NotificationItem[] = []
  const flush = (): void => {
    if (cluster.length === 0) return
    if (cluster.length === 1) {
      out.push(cluster[0]!)
    } else {
      const last = cluster[cluster.length - 1]!
      out.push({
        id: `batch-completed-${last.id}`,
        kind: 'completed',
        title: `${cluster.length} tasks completed`,
        time: last.time,
        read: cluster.every((c) => c.read),
      })
    }
    cluster = []
  }
  for (const item of completed) {
    const prev = cluster[cluster.length - 1]
    if (prev == null || item.time - prev.time <= windowMs) cluster.push(item)
    else { flush(); cluster.push(item) }
  }
  flush()
  return out.sort((a, b) => b.time - a.time)
}

export interface NotificationGroups { today: NotificationItem[]; earlier: NotificationItem[] }

/** Start of the local calendar day containing `now` (epoch ms); deterministic given `now`. */
function startOfDay(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Split into Today / Earlier (§13.22), each newest-first. */
export function groupByDay(items: readonly NotificationItem[], now: number): NotificationGroups {
  const start = startOfDay(now)
  const sorted = items.slice().sort((a, b) => b.time - a.time)
  return {
    today: sorted.filter((i) => i.time >= start),
    earlier: sorted.filter((i) => i.time < start),
  }
}

/** Compact relative stamp for the mono.xs time (§13.22): now, 5m, 3h, 2d, 1w. */
export function relativeTime(time: number, now: number): string {
  const diff = Math.max(0, now - time)
  const secs = Math.floor(diff / 1000)
  if (secs < 60) return 'now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return `${Math.floor(days / 7)}w`
}

/** How many items are unread (drives the Spine bell's level-1 ambient counter, §14.5). */
export function unreadCount(items: readonly NotificationItem[]): number {
  return items.reduce((n, i) => (i.read ? n : n + 1), 0)
}
