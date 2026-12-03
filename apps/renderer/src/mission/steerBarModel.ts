// Steer Bar model (PRD §10.6 / §13.5 steer variant). Pure + DOM-free (renderer node vitest env).
// The Steer Bar is the Composer's compact `steer` variant floating above the Scrubber: Enter sends
// guidance to the live run (run.steer); when the agent asks a question it flips to Answer mode
// (amber-60% border, the question above, suggested-answer chips). Esc blurs, then a second Esc
// within 400 ms takes over — but only while SXCLAW holds custody. This module is the source of
// truth for those derivations so the component stays a thin projection; the `@` context mentions
// reuse command/composerModel wholesale.
import type { CustodyState, RunStatus } from '../runtime'

/** A second Esc inside this window (from the first) triggers Take over (§10.6). */
export const ESC_DOUBLE_MS = 400

/** SXCLAW is actively driving — custody 'agent' — the only state where Take over is offered
 *  (matches custodyModel PILL_ACTIONS.agent = ['pause','takeover'], §3.6/§13.30). */
export const sxclawHoldsCustody = (custody: CustodyState): boolean => custody === 'agent'

/** Second-Esc Take over: within ESC_DOUBLE_MS of the first Esc AND SXCLAW holds custody (§10.6).
 *  Any other second press (too slow, or SXCLAW does not hold custody) does nothing. */
export const escTakeOver = (gapMs: number, custody: CustodyState): boolean =>
  gapMs >= 0 && gapMs <= ESC_DOUBLE_MS && sxclawHoldsCustody(custody)

export type SteerMode = 'steer' | 'answer'

/** Answer mode when the agent has asked a question and the run is still live (§10.6). A terminal
 *  run never shows Answer mode even if a stale question lingers. */
export const steerMode = (hasQuestion: boolean, terminal: boolean): SteerMode =>
  hasQuestion && !terminal ? 'answer' : 'steer'

/** Suggested-answer chips: the question's provided options, else none (§10.6). */
export const answerChips = (options: readonly string[] | undefined): string[] =>
  options ? options.filter((o) => o.trim().length > 0) : []

/** Steering / answering sends only with non-blank text (§10.6 Enter sends guidance). */
export const steerSendEnabled = (text: string): boolean => text.trim().length > 0

/** Live-run controls (Pause / Stop) are offered until the run reaches a terminal state (§10.6). */
export const steerControlsEnabled = (terminal: boolean): boolean => !terminal

/** The Pause button flips to Resume while the run is paused (§10.6 Pause/Stop icon buttons). */
export const isSteerPaused = (status: RunStatus): boolean => status === 'paused'

/** aria-label for the pause/resume toggle. */
export const pauseToggleLabel = (paused: boolean): string => (paused ? 'Resume run' : 'Pause run')

/** Screen-reader announcement for the Answer-mode question line. */
export const answerAnnounce = (text: string): string => `SXCLAW asks: ${text}`
