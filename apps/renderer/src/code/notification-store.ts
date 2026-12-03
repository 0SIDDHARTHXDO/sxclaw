/**
 * Notification store (PRDIDE FR-CODE-073) — a separate zustand domain that
 * turns REAL terminal events into a small, rate-limited stack of toasts.
 *
 * Every notification is tied to something that actually happened in main (RULE
 * B): a finished task run, a finished agent turn, or a failed model call. The
 * rate-limit/coalesce math lives in the pure {@link ./code-notifications} core;
 * this store just subscribes once for the section's lifetime, honours the
 * app-wide notifications toggle and the quiet-hours schedule, and expires rows
 * on a timer.
 *
 * "External file change" (also FR-073) is now wired: the codefs 'tree' event
 * carries an `origin` the main watcher computes with a self-write echo
 * suppressor, so a burst reaches this store as 'external' ONLY when it was not
 * caused by our own write. That is the sole source of the external-change toast
 * — a self-originated echo is dropped in main and never gets here.
 */

import { create } from 'zustand'
import {
  DEFAULT_NOTIFICATION_POLICY,
  agentDoneNotification,
  externalChangeNotification,
  modelUnreachableNotification,
  pruneExpired,
  pushNotification,
  taskRunNotification,
  type CodeNotification
} from './code-notifications'
import { inQuietHours } from '../quiet-hours'

interface NotificationState {
  readonly notifications: readonly CodeNotification[]
  /** Mirrors the app-wide notificationsEnabled setting; false silences new toasts. */
  readonly enabled: boolean
  readonly start: () => void
  readonly dismiss: (id: string) => void
  readonly clear: () => void
}

let started = false
let pruneTimer: ReturnType<typeof setTimeout> | null = null
// Mirrors AppSettings.quietHours*. When the current local time is inside the
// window, new CODE toasts are held back too — the same §33.3 suppression the
// shell ladder applies, through the shared inQuietHours predicate (one source of
// truth, so CODE and the shell can never disagree about "is it quiet right now").
let quietHoursConfig: { enabled: boolean; from: string; to: string } = { enabled: false, from: '22:00', to: '07:00' }

export const useNotificationStore = create<NotificationState>((set, get) => {
  const schedulePrune = (): void => {
    if (pruneTimer !== null) return
    // Renderer setTimeout returns a number (no Node unref); the timer clears
    // itself when the stack empties, so it never keeps anything alive.
    pruneTimer = setTimeout(() => {
      pruneTimer = null
      set((s) => ({ notifications: pruneExpired(s.notifications, Date.now(), DEFAULT_NOTIFICATION_POLICY.ttlMs) }))
      if (get().notifications.length > 0) schedulePrune()
    }, DEFAULT_NOTIFICATION_POLICY.ttlMs + 250)
  }

  const emit = (incoming: CodeNotification | null): void => {
    if (incoming === null || !get().enabled) return
    // §33.3 quiet hours: hold new toasts while the clock is inside the user's
    // window, matching the shell ladder. Evaluated at emit time (these are
    // event-driven, not a persistent readout), so no ticking timer is needed.
    if (inQuietHours(quietHoursConfig.enabled, quietHoursConfig.from, quietHoursConfig.to, new Date())) return
    set((s) => ({ notifications: pushNotification(s.notifications, incoming, Date.now()) }))
    schedulePrune()
  }

  return {
    notifications: [],
    enabled: true,

    start: () => {
      if (started) return
      started = true

      // Build/test results (FR-040..043): only a terminal run state becomes a
      // toast — never the 'running' transition, never an output chunk.
      window.desktopApi.codetasks.onEvent((event) => {
        if (event.type === 'run') emit(taskRunNotification(event.run, Date.now(), crypto.randomUUID()))
      })

      // Agent done/stopped (§7.7): one toast at the END of a turn, not per step.
      window.desktopApi.codeagent.onEvent((event) => {
        if (event.type === 'done') {
          emit(agentDoneNotification(
            { outcome: event.outcome, turnId: event.turnId, summary: event.summary, errorMessage: event.errorMessage },
            Date.now(),
            crypto.randomUUID()
          ))
        }
      })

      // Model unreachable / chat error (§8): a failed model call surfaces once.
      window.desktopApi.codechat.onEvent((event) => {
        if (event.type === 'done' && event.outcome === 'error') {
          emit(modelUnreachableNotification(event.errorMessage, Date.now(), crypto.randomUUID()))
        }
      })

      // External file change (FR-073): the watcher already told self-writes from
      // outside edits, so only an 'external' burst becomes a toast. A constant
      // dedupeKey folds a flurry into one ×N row instead of one per directory.
      window.desktopApi.codefs.onEvent((event) => {
        if (event.type === 'tree' && event.origin === 'external') {
          emit(externalChangeNotification(event.dir ?? '', Date.now(), crypto.randomUUID()))
        }
      })

      // Honour the app-wide toggle AND the quiet-hours schedule; refresh both
      // when the settings surface changes them.
      const refreshEnabled = (): void => {
        void window.desktopApi.app.getSettings().then((result) => {
          if (result.ok) {
            set({ enabled: result.data.notificationsEnabled })
            quietHoursConfig = {
              enabled: result.data.quietHoursEnabled,
              from: result.data.quietHoursFrom,
              to: result.data.quietHoursTo
            }
          }
        })
      }
      refreshEnabled()
      window.addEventListener('openassist:settings-changed', refreshEnabled)
    },

    dismiss: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
    clear: () => set({ notifications: [] })
  }
})
