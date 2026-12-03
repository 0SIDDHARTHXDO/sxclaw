/**
 * toast-reduce — the pure queue math behind the shell tier-1 toast store
 * (toast-store.ts). Extracted so the coalesce / cap / count rules of §33
 * ("max 3 stacked, oldest dropped … same-kind completions coalesce into one
 * 'N tasks finished' toast") can be unit-tested without a DOM: the store keeps
 * the impure parts (id minting, window.setTimeout countdowns) and calls this to
 * decide the next list, which countdown to (re)arm, and which evicted toasts'
 * timers to drop. This mirrors the pure-core split code-notifications.ts already
 * uses for the CODE notifier, so both notifier subsystems test the same way.
 *
 * Contract (must match the previous inline reducer EXACTLY):
 *  - Coalesce: when `input.dedupeKey` is set AND a current toast carries the same
 *    key, that toast absorbs the event IN PLACE — count += 1; message, tone
 *    (defaulting to 'default'), actionLabel and onAction refresh to the incoming
 *    values; id, list position and dedupeKey are untouched; NO new toast is added
 *    and NOTHING is evicted (the list length cannot grow, so the cap cannot
 *    trip). `armId` is the absorbing toast's id and `clearedIds` is empty.
 *  - Otherwise a fresh toast (count 1, the given `id`, tone defaulting to
 *    'default') is appended, then while the list is longer than `max` the OLDEST
 *    (front) toast is evicted. `armId` is the new id; `clearedIds` lists every
 *    evicted id oldest-first so the caller can drop their countdowns.
 *  - The FIRST current toast whose dedupeKey matches wins (Array.find semantics);
 *    a later duplicate key in the list is left alone.
 *
 * The returned `toasts` is always a fresh array — the input `current` is never
 * mutated, and on coalesce only the absorbing toast changes identity.
 */
import type { Toast, ToastInput } from './toast-store'

export interface ToastReduceResult {
  /** The next toast list to commit to the store. */
  readonly toasts: readonly Toast[]
  /** Toast id whose auto-dismiss countdown should be (re)armed. */
  readonly armId: string
  /** Evicted toast ids whose countdowns should be cleared (oldest-first). */
  readonly clearedIds: readonly string[]
}

export function reduceToastPush(
  current: readonly Toast[],
  input: ToastInput,
  id: string,
  max: number
): ToastReduceResult {
  // Coalesce path: fold this event into the first same-key toast in place.
  if (input.dedupeKey !== undefined) {
    const existing = current.find((toast) => toast.dedupeKey === input.dedupeKey)
    if (existing !== undefined) {
      const toasts = current.map((toast) =>
        toast.id === existing.id
          ? {
              ...toast,
              count: toast.count + 1,
              message: input.message,
              tone: input.tone ?? 'default',
              actionLabel: input.actionLabel,
              onAction: input.onAction
            }
          : toast
      )
      return { toasts, armId: existing.id, clearedIds: [] }
    }
  }

  // Fresh toast: append, then enforce the cap by evicting oldest-first.
  const toast: Toast = {
    id,
    message: input.message,
    tone: input.tone ?? 'default',
    actionLabel: input.actionLabel,
    onAction: input.onAction,
    dedupeKey: input.dedupeKey,
    count: 1
  }

  let next = [...current, toast]
  const clearedIds: string[] = []
  while (next.length > max) {
    const dropped = next[0]
    if (dropped !== undefined) clearedIds.push(dropped.id)
    next = next.slice(1)
  }
  return { toasts: next, armId: id, clearedIds }
}
