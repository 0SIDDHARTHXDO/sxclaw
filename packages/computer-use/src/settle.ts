import { classifyBusy } from './busy-indicator'
import type { DesktopHost, Observation, WindowInfo } from './types'
import { LOOP_CAPS } from './types'

/** Progress can extend the settle window, but never past this hard cap. */
const EXTENDED_SETTLE_MAX_MS = 10_000
const NOT_RESPONDING_GRACE_POLLS = 3

export async function settleAfterAction(input: {
  readonly host: DesktopHost
  readonly observationOnly?: boolean
  readonly actionName: string
  readonly beforeWindows: readonly WindowInfo[]
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly signal: AbortSignal
  readonly observe: () => Promise<Observation>
}): Promise<Observation> {
  if (input.observationOnly) {
    input.signal.throwIfAborted()
    return input.observe()
  }
  const budget =
    input.actionName === 'left_click' || input.actionName === 'element_click' || input.actionName === 'open_application'
      ? LOOP_CAPS.settleClickMs
      : LOOP_CAPS.settleDefaultMs
  await input.sleep(Math.min(budget, LOOP_CAPS.settleDefaultMs), input.signal)

  // Adaptive ladder (Phase 5): the base deadline comes from LOOP_CAPS; while
  // the busy classifier sees genuine progress (extracted percentages rising,
  // frames still changing) the deadline extends up to the extended cap. A
  // "not responding" window stops the wait early — recovery owns hung apps.
  const startedAt = Date.now()
  let deadline = startedAt + LOOP_CAPS.settleMaxMs
  let notRespondingPolls = 0
  let lastProgressPct: number | null = null
  let sawTransition = false
  const titles = new Set(input.beforeWindows.map((window) => window.title))
  let observation = await input.observe()
  while (Date.now() < deadline && !input.signal.aborted) {
    // WorldModel.stateText includes our step 1/40, frame delta percentages
    // and unrelated apps. None are progress signals from the target.
    const target = observation.focused
    const busy = classifyBusy({
      stateText: target?.title ?? '',
      windows: target ? [target] : [],
      diff: observation.diff
    })

    if (busy.signals.some((signal) => signal.kind === 'not_responding')) {
      notRespondingPolls += 1
      if (notRespondingPolls >= NOT_RESPONDING_GRACE_POLLS) return observation
    } else {
      notRespondingPolls = 0
    }

    if (busy.progressPct !== null) {
      const progressed = lastProgressPct === null || busy.progressPct > lastProgressPct
      if (progressed && Date.now() + LOOP_CAPS.settlePollMs * 4 > deadline && deadline < startedAt + EXTENDED_SETTLE_MAX_MS) {
        deadline = Math.min(startedAt + EXTENDED_SETTLE_MAX_MS, deadline + LOOP_CAPS.settleMaxMs / 2)
      }
      lastProgressPct = busy.progressPct
    }

    const gained = target?.visible && !target.cloaked && !titles.has(target.title)
    // Remember a large redraw across polls. The next stable frame may
    // have zero delta. Actual success still needs the independent verifier.
    sawTransition ||= !!gained || (observation.diff?.changedPercent ?? 0) >= 1
    if (!busy.busy && sawTransition) return observation
    await input.sleep(LOOP_CAPS.settlePollMs, input.signal)
    observation = await input.observe()
  }
  return observation
}
