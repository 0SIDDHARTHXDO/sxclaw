/**
 * Startup tracing (Milestone 32).
 *
 * A measurement instrument, not a feature: it exists to attribute the interval
 * between "the renderer starts executing" and "the auth gate is interactive" to
 * concrete phases (module evaluation, React mount, first frame, auth IPC) and to
 * record main-thread long tasks during that window.
 *
 * THREE RULES
 *  1. **Off by default.** `OPENASSIST_STARTUP_TRACE=1` is read once in the preload
 *     and surfaced to this module; with the flag unset nothing here runs beyond a
 *     single property read, so production startup is untouched.
 *  2. **Bounded.** It reports ONCE, at most 2 s after load, and then disconnects
 *     every observer. There is no periodic logging and no sampling in steady state.
 *  3. **The numbers are raw.** Marks are `performance.now()` values in the renderer's
 *     own time origin; the main process timestamps arrival separately. Nothing here
 *     computes or adjusts a duration it did not observe.
 */

export interface StartupMark {
  readonly name: string
  /** Milliseconds since the renderer's performance time origin. */
  readonly at: number
}

export interface LongTaskSample {
  readonly startTime: number
  readonly duration: number
  readonly name: string
  readonly containerType: string
}

export interface StartupTimeline {
  /** The renderer's performance.timeOrigin (epoch ms) — the shared anchor. */
  readonly timeOrigin: number
  readonly marks: readonly StartupMark[]
  readonly longTasks: readonly LongTaskSample[]
  /** Total long-task time observed during the traced window. */
  readonly longTaskTotalMs: number
  /** How long the trace window stayed open. */
  readonly windowMs: number
}

const marks: StartupMark[] = []
const longTasks: LongTaskSample[] = []
let startedAt: number | null = null
let reported = false

/** True when the preload reported the flag; otherwise every function is a no-op. */
export const startupTraceEnabled = (): boolean => {
  try {
    return window.desktopApi.perf?.startupTrace === true
  } catch {
    return false
  }
}

/** Record one phase boundary. Safe to call when tracing is off. */
export const markStartup = (name: string): void => {
  if (startedAt === null) return
  // First occurrence wins: components can render more than once (StrictMode in a
  // dev build), and the phase boundary is the first time it happened.
  if (marks.some((mark) => mark.name === name)) return
  marks.push({ name, at: Math.round(performance.now() * 10) / 10 })
}

const report = (): void => {
  if (reported || startedAt === null) return
  reported = true
  const timeline: StartupTimeline = {
    timeOrigin: Math.round(performance.timeOrigin * 10) / 10,
    marks,
    longTasks,
    longTaskTotalMs: Math.round(longTasks.reduce((sum, task) => sum + task.duration, 0) * 10) / 10,
    windowMs: Math.round((performance.now() - startedAt) * 10) / 10
  }
  try {
    void window.desktopApi.perf?.reportStartup(timeline).catch(() => undefined)
  } catch {
    // A measurement must never break the app it measures.
  }
}

/**
 * Begin tracing. Called once from the renderer entry, before React mounts.
 *
 * `reportAfterMs` is the window the long-task observer watches; 2 s covers the
 * auth gate plus the environment's first background IPC on this machine.
 */
export const beginStartupTrace = (reportAfterMs = 2_000): void => {
  if (startedAt !== null || !startupTraceEnabled()) return
  startedAt = performance.now()
  markStartup('trace-start')
  // First pointer input: distinguishes "the app took this long" from "the harness's
  // click arrived this late". Without it a gap between two marks is unattributable.
  window.addEventListener('pointerdown', () => markStartup('first-pointerdown'), { capture: true, once: true })
  window.addEventListener('keydown', () => markStartup('first-keydown'), { capture: true, once: true })
  if (typeof PerformanceObserver === 'function') {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const attributed = entry as PerformanceEntry & { readonly containerType?: string }
          longTasks.push({
            startTime: Math.round(entry.startTime * 10) / 10,
            duration: Math.round(entry.duration * 10) / 10,
            name: entry.name || 'longtask',
            containerType: attributed.containerType ?? 'unknown'
          })
        }
      })
      observer.observe({ entryTypes: ['longtask'] })
      setTimeout(() => observer.disconnect(), reportAfterMs)
    } catch {
      // Long-task entries are not available on every build; the timeline still works.
    }
  }
  setTimeout(report, reportAfterMs)
}
