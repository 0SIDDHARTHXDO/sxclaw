import type { Observation } from './types'

export interface BusySignal {
  readonly kind: 'spinner' | 'progress' | 'not_responding' | 'animated_frame'
  readonly note: string
  readonly progressPct: number | null
}

export interface BusyVerdict {
  readonly busy: boolean
  readonly signals: readonly BusySignal[]
  readonly progressPct: number | null
}

const SPINNER_GLYPHS = /(?:[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]|[◐◓◑◒]|(?:^|\s)[|\\/](?:\s|$)|…$)/u
const BUSY_PHRASES = /(?:loading|please wait|working|saving|exporting|rendering|installing|downloading|connecting|processing)/iu
const NOT_RESPONDING = /\(not responding\)/iu
const PROGRESS_PCT = /(\d{1,3})\s*%/u
const PROGRESS_FRACTION = /\b(\d{1,4})\s*(?:of|\/)\s*(\d{1,4})\b/iu

/**
 * Busy-indicator classifier (Phase 5). Reads structured state text, window
 * titles, and the pixel diff to decide whether the UI is mid-work — without
 * a VLM call. Progress is extracted so settle deadlines can be extended
 * while genuine work continues.
 */
export function classifyBusy(observation: Pick<Observation, 'stateText' | 'windows' | 'diff'>): BusyVerdict {
  const signals: BusySignal[] = []
  const stateText = observation.stateText ?? ''

  const pctMatch = PROGRESS_PCT.exec(stateText)
  if (pctMatch !== null) {
    const pct = clampPct(Number(pctMatch[1]))
    signals.push({ kind: 'progress', note: `progress text reports ${pct}%`, progressPct: pct })
  } else {
    const fracMatch = PROGRESS_FRACTION.exec(stateText)
    if (fracMatch !== null) {
      const done = Number(fracMatch[1])
      const total = Number(fracMatch[2])
      const pct = total > 0 && done <= total ? Math.round((done / total) * 100) : null
      if (pct !== null) {
        signals.push({ kind: 'progress', note: `progress text reports ${done}/${total}`, progressPct: pct })
      }
    }
  }

  if (SPINNER_GLYPHS.test(stateText) || BUSY_PHRASES.test(stateText)) {
    signals.push({ kind: 'spinner', note: 'spinner glyph or busy phrase in state text', progressPct: null })
  }

  for (const window of observation.windows) {
    if (window.visible && NOT_RESPONDING.test(window.title)) {
      signals.push({ kind: 'not_responding', note: `window "${window.title}" is not responding`, progressPct: null })
    }
  }

  const changed = observation.diff?.changedPercent ?? 0
  if (changed >= 1) {
    signals.push({ kind: 'animated_frame', note: `frame still animating (${changed}% changed)`, progressPct: null })
  }

  const busy = signals.some((signal) => signal.kind !== 'animated_frame') || changed >= 15
  const progress = signals
    .map((signal) => signal.progressPct)
    .filter((pct): pct is number => pct !== null)
  return {
    busy,
    signals,
    progressPct: progress.length > 0 ? Math.max(...progress) : null
  }
}

function clampPct(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.min(100, Math.round(value))
}
