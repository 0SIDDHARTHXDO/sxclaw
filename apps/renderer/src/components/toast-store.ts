/**
 * toast-store — the shell-level toast queue behind the §33 notification ladder's
 * tier-1 ("P10: quiet by default, loud when it matters"). Deliberately separate
 * from the CODE surface's own `code/notification-store` (that one drives the
 * in-editor CodeNotifications stack): this store is shell-global and its only
 * consumer is the <Toaster> overlay mounted outside CODE, so the two notifier
 * subsystems never fight over the same corner.
 *
 * Behaviour is the §33 spec for a tier-1 toast: at most 3 stacked (oldest is
 * dropped), auto-dismiss after 5 s, the countdown PAUSES while the pointer is
 * over a toast (pause/resume), and same-kind completions arriving in quick
 * succession COALESCE into one "N tasks finished" toast (via `dedupeKey`) rather
 * than flooding the corner. Timers live in a module-level map keyed by toast id
 * (not in the reactive state) so re-renders never disturb a running countdown;
 * window.setTimeout returns a number in the renderer (no .unref — see
 * [[renderer-settimeout-unref-typecheck]]).
 */

import { create } from 'zustand'
import { reduceToastPush } from './toast-reduce'

/** Auto-dismiss delay for a tier-1 toast (§33: "auto-dismiss 5 s"). */
const TTL_MS = 5000
/** §33: "max 3 stacked" — beyond this the oldest toast is evicted. */
const MAX_TOASTS = 3

export interface Toast {
  readonly id: string
  readonly message: string
  readonly tone: 'default' | 'danger'
  readonly actionLabel?: string | undefined
  readonly onAction?: (() => void) | undefined
  /** When set, a later push with the same key coalesces into this toast. */
  readonly dedupeKey?: string | undefined
  /** How many events folded into this toast (1 = a single event). */
  readonly count: number
}

export interface ToastInput {
  readonly message: string
  readonly tone?: 'default' | 'danger'
  readonly actionLabel?: string
  readonly onAction?: () => void
  readonly dedupeKey?: string
}

interface ToastState {
  readonly toasts: readonly Toast[]
  push: (input: ToastInput) => void
  dismiss: (id: string) => void
  /** Pointer entered a toast — freeze its auto-dismiss (§33 "pauses on hover"). */
  pause: (id: string) => void
  /** Pointer left — restart a fresh full countdown. */
  resume: (id: string) => void
}

// Countdown handles, keyed by toast id. Kept out of the store so hover
// pause/resume and coalesce can re-arm without churning reactive state.
const timers = new Map<string, number>()

const clearTimer = (id: string): void => {
  const handle = timers.get(id)
  if (handle !== undefined) {
    window.clearTimeout(handle)
    timers.delete(id)
  }
}

export const useToasts = create<ToastState>((set, get) => {
  const armTimer = (id: string): void => {
    clearTimer(id)
    timers.set(id, window.setTimeout(() => get().dismiss(id), TTL_MS))
  }

  return {
    toasts: [],
    push: (input) => {
      // Mint the id here (impure) and let the pure reducer decide the next list,
      // which countdown to (re)arm, and which evicted toasts' timers to drop.
      const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const result = reduceToastPush(get().toasts, input, id, MAX_TOASTS)
      for (const cleared of result.clearedIds) clearTimer(cleared)
      set({ toasts: result.toasts })
      armTimer(result.armId)
    },
    dismiss: (id) => {
      clearTimer(id)
      set({ toasts: get().toasts.filter((toast) => toast.id !== id) })
    },
    pause: (id) => clearTimer(id),
    resume: (id) => armTimer(id)
  }
})
