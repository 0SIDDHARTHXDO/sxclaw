// Toast model (PRD 13.21). Pure, DOM-free timing + stacking rules for the toast system.
// Toast.tsx renders; toastStore.ts holds the queue; these helpers decide how long a
// toast lives and which of the queue is on screen. The countdown bar reuses
// progressModel.filledTicks (remaining / duration across 24 ticks).

export type ToastKind = 'info' | 'success' | 'warning' | 'error'

/** At most 3 toasts are visible at once (T22); older ones shift up. */
export const MAX_VISIBLE = 3

/**
 * Effective lifetime in ms, or null for a toast that stays until dismissed.
 * Info/success 5 s; with an action 8 s; warning 10 s; error sticky. An explicit
 * override (a number, or null for sticky) wins over the kind default.
 */
export function toastDuration(kind: ToastKind, hasAction: boolean, override?: number | null): number | null {
  if (override !== undefined) return override
  if (kind === 'error') return null
  if (kind === 'warning') return 10000
  if (hasAction) return 8000
  return 5000
}

/** The tail of the queue that is actually rendered (newest at the bottom). */
export function visibleToasts<T>(toasts: readonly T[]): T[] {
  return toasts.slice(Math.max(0, toasts.length - MAX_VISIBLE))
}
