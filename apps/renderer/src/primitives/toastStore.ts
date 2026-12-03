// Toast store (PRD 13.21). A tiny module-level observable queue so any code can raise a
// toast without threading a context down: `toast.success('Saved')`. The <Toaster /> (in
// Toast.tsx) subscribes via useSyncExternalStore and owns the timers. Ids are a monotonic
// counter (not Date.now) so the store stays deterministic and testable.
import { toastDuration, type ToastKind } from './toastModel'

export interface ToastAction {
  label: string
  onAction?: () => void
  /** Keep the toast open after the action fires (default: dismiss). */
  keepOpen?: boolean
}

export interface ToastOptions {
  kind?: ToastKind
  title: string
  body?: string
  actions?: ToastAction[]
  /** ms lifetime, or null to stay until dismissed; omit to use the kind default. */
  duration?: number | null
}

export interface ToastEntry {
  id: string
  kind: ToastKind
  title: string
  body?: string
  actions?: ToastAction[]
  /** Resolved lifetime in ms, or null for sticky. */
  duration: number | null
}

type Listener = () => void

let entries: ToastEntry[] = []
let counter = 0
const listeners = new Set<Listener>()

function emit(): void {
  for (const l of listeners) l()
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getToasts(): ToastEntry[] {
  return entries
}

/** Raise a toast; returns its id so callers can dismiss it programmatically. */
export function pushToast(opts: ToastOptions): string {
  const id = `toast-${++counter}`
  const kind = opts.kind ?? 'info'
  const hasAction = (opts.actions?.length ?? 0) > 0
  const duration = toastDuration(kind, hasAction, opts.duration)
  const entry: ToastEntry = { id, kind, title: opts.title, duration }
  if (opts.body !== undefined) entry.body = opts.body
  if (opts.actions !== undefined) entry.actions = opts.actions
  entries = [...entries, entry]
  emit()
  return id
}

export function dismissToast(id: string): void {
  const next = entries.filter((e) => e.id !== id)
  if (next.length !== entries.length) {
    entries = next
    emit()
  }
}

export function clearToasts(): void {
  if (entries.length === 0) return
  entries = []
  emit()
}

type ShorthandOptions = Omit<ToastOptions, 'kind' | 'title'>

function make(kind: ToastKind) {
  return (title: string, opts: ShorthandOptions = {}): string => pushToast({ ...opts, kind, title })
}

/** Ergonomic entry point: `toast.error('Upload failed', { actions: [...] })`. */
export const toast = {
  show: pushToast,
  info: make('info'),
  success: make('success'),
  warning: make('warning'),
  error: make('error'),
  /** The undo pattern (13.21): "Archived 3 tasks" with an Undo action, 8 s. */
  undo(title: string, onUndo: () => void): string {
    return pushToast({ kind: 'info', title, actions: [{ label: 'Undo', onAction: onUndo }] })
  },
  dismiss: dismissToast,
  clear: clearToasts,
}
