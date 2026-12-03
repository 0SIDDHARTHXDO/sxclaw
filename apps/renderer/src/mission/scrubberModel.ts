// Timeline Scrubber model (PRD §10.5 / §13.29). Pure + DOM-free helpers the Scrubber renders with:
// tick tone → colour/opacity, the action-tick units the playhead steps across, step-boundary indices
// for Shift+arrow jumps, and the tick layout — placed at a fixed pitch by action index, binned into
// count-scaled columns when there are more actions than fit. Projects runsStore.scrubberTicks; adds no
// timing of its own (positions are index-based, deterministic). Screenshots/thumbnails are the view's.
import type { ScrubberTick, ScrubberTickKind, ScrubberTone } from '../runtime'

export const SCRUBBER_BOX_H = 40
export const TRACK_INSET = 16 // 16 px each side → Stage width − 32 (§13.29)
export const ACTION_PITCH = 4 // px per action tick before binning
export const TICK_H: Record<ScrubberTickKind, number> = { step: 12, action: 8, checkpoint: 6 }
export const BIN_MIN_H = 6
export const BIN_MAX_H = 12

/** Tick colour (§13.29): default text.tertiary, committed volt-500 @70%, destructive amber, failed red, seal. */
export function toneColor(tone: ScrubberTone): string {
  switch (tone) {
    case 'committed': return 'var(--volt-500)'
    case 'destructive': return 'var(--amber-400)'
    case 'failed': return 'var(--red-500)'
    case 'seal': return 'var(--seal-400)'
    case 'default': return 'var(--text-tertiary)'
  }
}
export const toneOpacity = (tone: ScrubberTone): number => (tone === 'committed' ? 0.7 : 1)

/** The action ticks in timeline order — the units the playhead and Left/Right step across. */
export const actionTicks = (ticks: readonly ScrubberTick[]): ScrubberTick[] => ticks.filter((t) => t.kind === 'action')

/** Index (into actionTicks) of the first action of each step, for Shift+Left/Right step jumps. */
export function stepStartActionIndices(ticks: readonly ScrubberTick[]): number[] {
  const starts: number[] = []
  let ai = 0
  let lastStep = -1
  for (const t of ticks) {
    if (t.kind !== 'action') continue
    if (t.stepIndex !== lastStep) { starts.push(ai); lastStep = t.stepIndex }
    ai += 1
  }
  return starts
}

export function clampIndex(i: number, n: number): number {
  return n <= 0 ? 0 : Math.max(0, Math.min(n - 1, i))
}
/** Nearest step-start action index at or before `cur` (Shift+Left); the run's first action if none precede. */
export function prevStepIndex(starts: readonly number[], cur: number): number {
  let best = 0
  for (const s of starts) {
    if (s < cur) best = s
    else break
  }
  return best
}
/** First step-start action index strictly after `cur` (Shift+Right); the last action if none follow. */
export function nextStepIndex(starts: readonly number[], cur: number, n: number): number {
  for (const s of starts) if (s > cur) return s
  return clampIndex(n - 1, n)
}

/** `role="slider"` announcement (§13.29): "Action 42 of 118, clicked Submit". */
export function scrubberValueText(actionIndex: number, total: number, tick: ScrubberTick | undefined): string {
  if (total === 0 || !tick) return 'No actions yet'
  return `Action ${actionIndex + 1} of ${total}, ${tick.label}`
}

const TONE_RANK: Record<ScrubberTone, number> = { failed: 4, destructive: 3, committed: 2, seal: 1, default: 0 }
/** The most noteworthy tone in a bin — a failed/destructive action must still read through its column. */
export function dominantTone(tones: readonly ScrubberTone[]): ScrubberTone {
  return tones.reduce<ScrubberTone>((best, t) => (TONE_RANK[t] > TONE_RANK[best] ? t : best), 'default')
}

export interface PlacedTick {
  key: string
  kind: ScrubberTickKind
  tone: ScrubberTone
  x: number // px from track content left, tick centre
  height: number
  count: number // 1 for a single tick, >1 for a bin
  label: string
  actionIndex: number | undefined // set for single action ticks; the playhead lands here on click
}
export interface ScrubberLayout {
  placed: PlacedTick[]
  contentWidth: number
  binned: boolean
  actionCount: number
}

const lastActionIndexOfStep = (acts: readonly ScrubberTick[], stepIndex: number): number => {
  let last = -1
  acts.forEach((a, i) => { if (a.stepIndex === stepIndex) last = i })
  return last
}
/** Lay the ticks out along the track. Below the fold width they sit at a fixed `pitch` by action index
 *  (step boundaries left of their first action, checkpoints just past their step's last); above it the
 *  action ticks bin into `floor(available/pitch)` columns whose height scales 6→12 px with their count. */
export function layoutScrubber(ticks: readonly ScrubberTick[], available: number, pitch = ACTION_PITCH): ScrubberLayout {
  const acts = actionTicks(ticks)
  const actionCount = acts.length
  const natural = actionCount * pitch

  if (available <= 0 || natural <= available) {
    const indexOf = new Map<string, number>()
    let ai = 0
    for (const t of ticks) if (t.kind === 'action') { indexOf.set(t.id, ai); ai += 1 }
    const placed: PlacedTick[] = ticks.map((t): PlacedTick => {
      if (t.kind === 'action') {
        const idx = indexOf.get(t.id) ?? 0
        return { key: t.id, kind: t.kind, tone: t.tone, x: (idx + 0.5) * pitch, height: TICK_H.action, count: 1, label: t.label, actionIndex: idx }
      }
      if (t.kind === 'step') {
        const first = acts.findIndex((a) => a.stepIndex === t.stepIndex)
        return { key: t.id, kind: t.kind, tone: t.tone, x: Math.max(0, first) * pitch, height: TICK_H.step, count: 1, label: t.label, actionIndex: undefined }
      }
      const last = lastActionIndexOfStep(acts, t.stepIndex)
      return { key: t.id, kind: t.kind, tone: t.tone, x: (last < 0 ? 0 : last + 1) * pitch, height: TICK_H.checkpoint, count: 1, label: t.label, actionIndex: undefined }
    })
    const contentWidth = placed.reduce((w, p) => Math.max(w, p.x), natural)
    return { placed, contentWidth, binned: false, actionCount }
  }

  const bins = Math.max(1, Math.floor(available / pitch))
  const groups: ScrubberTick[][] = Array.from({ length: bins }, () => [])
  acts.forEach((a, i) => { const b = Math.min(bins - 1, Math.floor((i / actionCount) * bins)); (groups[b] as ScrubberTick[]).push(a) })
  const maxCount = groups.reduce((m, g) => Math.max(m, g.length), 1)
  const placed: PlacedTick[] = []
  groups.forEach((g, b) => {
    if (g.length === 0) return
    const height = BIN_MIN_H + (BIN_MAX_H - BIN_MIN_H) * (g.length / maxCount)
    placed.push({ key: `bin:${b}`, kind: 'action', tone: dominantTone(g.map((t) => t.tone)), x: (b + 0.5) * pitch, height, count: g.length, label: `${g.length} actions`, actionIndex: undefined })
  })
  for (const t of ticks) {
    if (t.kind !== 'checkpoint') continue
    const last = lastActionIndexOfStep(acts, t.stepIndex)
    const b = last < 0 ? 0 : Math.min(bins - 1, Math.floor((last / actionCount) * bins))
    placed.push({ key: t.id, kind: 'checkpoint', tone: t.tone, x: (b + 0.5) * pitch, height: TICK_H.checkpoint, count: 1, label: t.label, actionIndex: undefined })
  }
  return { placed, contentWidth: bins * pitch, binned: true, actionCount }
}

/** Playhead centre x for an action index, honouring the current binning. */
export function playheadX(layout: ScrubberLayout, actionIndex: number, available: number, pitch = ACTION_PITCH): number {
  const n = layout.actionCount
  if (n === 0) return 0
  const i = clampIndex(actionIndex, n)
  if (!layout.binned) return (i + 0.5) * pitch
  const bins = Math.max(1, Math.floor(available / pitch))
  return (Math.min(bins - 1, Math.floor((i / n) * bins)) + 0.5) * pitch
}
/** Action index nearest a track x — the inverse of playheadX, for click/drag scrubbing. */
export function indexFromX(x: number, layout: ScrubberLayout, available: number, pitch = ACTION_PITCH): number {
  const n = layout.actionCount
  if (n === 0) return 0
  if (!layout.binned) return clampIndex(Math.floor(x / pitch), n)
  const bins = Math.max(1, Math.floor(available / pitch))
  const b = clampIndex(Math.floor(x / pitch), bins)
  return clampIndex(Math.round(((b + 0.5) / bins) * n - 0.5), n)
}

// ---- Transport keyboard (§10.5 "Left/Right one action, Shift+Left/Right a step" / §13.29). ----
// The Scrubber's key handling as one pure decision so the component (Scrubber.tsx) stays a thin
// projection and the transport map — including the two "follow the live edge" keys — is tested once in
// node, matching the resolver split used across the screen models (paletteNav, stepTreeModel, the
// Workspace Switcher). It is NOT a thin ±1 wrapper: it folds the Shift step-jumps, Home/End, the L
// glue-to-live key, clamping, AND the `follow` flag (End re-attaches to live only on a live run; L
// always) into a single result the caller commits verbatim.
export interface ScrubberKeyEvent { key: string; shiftKey?: boolean }
/** Where the playhead lands, and whether it re-glues to the live edge (§10.5 "glues to the live edge
 *  until you scrub"). `index` is already clamped into [0, n-1]. */
export interface ScrubberKeyResult { index: number; follow: boolean }

/**
 * Resolve a Scrubber transport keydown to a (target index, follow) decision (§10.5 / §13.29). Right/Left
 * move one action (Shift+Right/Left jump to the next/previous STEP boundary); Home → the first action;
 * End → the last action, re-attaching to the LIVE edge only while the run is still live; L → the last
 * action and always follow (the explicit "jump back to live" key). Returns null for any non-transport key
 * (and for an empty track), so the caller leaves that key for the browser.
 */
export function scrubberKeyDecision(
  e: ScrubberKeyEvent, current: number, starts: readonly number[], n: number, live: boolean,
): ScrubberKeyResult | null {
  if (n <= 0) return null
  switch (e.key) {
    case 'ArrowRight': return { index: clampIndex(e.shiftKey === true ? nextStepIndex(starts, current, n) : current + 1, n), follow: false }
    case 'ArrowLeft': return { index: clampIndex(e.shiftKey === true ? prevStepIndex(starts, current) : current - 1, n), follow: false }
    case 'Home': return { index: 0, follow: false }
    case 'End': return { index: clampIndex(n - 1, n), follow: live }
    case 'l': case 'L': return { index: clampIndex(n - 1, n), follow: true }
    default: return null
  }
}

