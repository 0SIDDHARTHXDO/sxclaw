// Notification store (PRD §13.22 + §14.5). A module-level observable list, parity with
// toastStore.ts: any code can record a notification without threading a context down, and
// NotificationCenter.tsx subscribes via useSyncExternalStore. Ids are a monotonic counter
// (never Date.now), and the caller passes `time` (epoch ms) — the store stays deterministic
// and testable, and the pure routing/batching/grouping rules live in notificationModel.ts.
import type { NotificationItem, NotificationKind } from './notificationModel'

export interface NotificationOptions {
  kind: NotificationKind
  title: string
  detail?: string
  /** Epoch ms — passed by the caller (no Date.now in the store). */
  time: number
  targetId?: string
  needsReview?: boolean
  read?: boolean
}

type Listener = () => void

let items: NotificationItem[] = []
let counter = 0
const listeners = new Set<Listener>()

function emit(): void {
  for (const l of listeners) l()
}

export function subscribeNotifications(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getNotifications(): NotificationItem[] {
  return items
}

/** Record a notification (level 1 always, §14.5); returns its id for later dismiss/markRead. */
export function pushNotification(opts: NotificationOptions): string {
  const id = `notif-${++counter}`
  const item: NotificationItem = {
    id,
    kind: opts.kind,
    title: opts.title,
    time: opts.time,
    read: opts.read ?? false,
  }
  if (opts.detail !== undefined) item.detail = opts.detail
  if (opts.targetId !== undefined) item.targetId = opts.targetId
  if (opts.needsReview !== undefined) item.needsReview = opts.needsReview
  items = [item, ...items]
  emit()
  return id
}

/** Mark one item read (click-opens-target, §13.22). No-op if already read or absent. */
export function markRead(id: string): void {
  let changed = false
  const next = items.map((i) => {
    if (i.id === id && !i.read) {
      changed = true
      return { ...i, read: true }
    }
    return i
  })
  if (changed) {
    items = next
    emit()
  }
}

/** Mark every item read (the header "Mark all read", §13.22). */
export function markAllRead(): void {
  if (items.every((i) => i.read)) return
  items = items.map((i) => (i.read ? i : { ...i, read: true }))
  emit()
}

/** Remove one item (the hover dismiss button, §13.22). */
export function dismissNotification(id: string): void {
  const next = items.filter((i) => i.id !== id)
  if (next.length !== items.length) {
    items = next
    emit()
  }
}

export function clearNotifications(): void {
  if (items.length === 0) return
  items = []
  emit()
}
