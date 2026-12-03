// Mission Control model (PRD §10.2 layout / §10.12 responsive / §10.13 keyboard / §10.14 a11y).
// Pure + DOM-free (renderer node vitest env). MissionControl.tsx is the assembly shell that composes
// the Run Header, Step Track, Live Surface, the Steer Bar ↔ Completion Summary swap, the Timeline
// Scrubber and the Inspector (Now / Approvals / Context / Messages / Log). This module owns every
// derivation the shell needs so the component stays a thin view: which bottom surface shows, whether
// the Scrubber is present, the responsive column geometry, the global keyboard map, and the
// polite / assertive live-region announcements.
import {
  activeStepNumber, getStep, isRunTerminal, type RunState, type RunStore,
} from '../runtime'

export type MissionTab = 'now' | 'approvals' | 'context' | 'messages' | 'log'
export interface MissionTabDef { id: MissionTab; label: string }
// The Inspector's five tabs in display order (§10.2). Now + Approvals are live; Context / Messages /
// Log are panel slots the assembling shell fills as those surfaces land (they render an empty state
// until then), so the tab structure is faithful now and the content arrives without a reshuffle.
export const MISSION_TABS: readonly MissionTabDef[] = [
  { id: 'now', label: 'Now' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'context', label: 'Context' },
  { id: 'messages', label: 'Messages' },
  { id: 'log', label: 'Log' },
]

/** Roving tablist keyboard for the Inspector tabs (§10.13): ArrowLeft/Right wrap through the tabs,
 *  Home/End jump to the first/last. Returns the tab to select, or null for any other key so the caller
 *  leaves it to the browser. Keeps MissionControl.tsx's tablist a thin router over this decision. */
export function missionTabByKey(key: string, current: MissionTab): MissionTab | null {
  const i = MISSION_TABS.findIndex((t) => t.id === current)
  const n = MISSION_TABS.length
  let next: number
  switch (key) {
    case 'ArrowRight': next = (i + 1) % n; break
    case 'ArrowLeft': next = (i - 1 + n) % n; break
    case 'Home': next = 0; break
    case 'End': next = n - 1; break
    default: return null
  }
  return MISSION_TABS[next]?.id ?? null
}

// --- Bottom surface (Steer Bar ↔ Completion Summary) ---
export type BottomSurface = 'steer' | 'completion'
/** Terminal runs replace the Steer Bar area with the Completion Summary (§10.9). */
export const bottomSurface = (run: RunState): BottomSurface =>
  isRunTerminal(run) ? 'completion' : 'steer'

/** The Scrubber is hidden in Ask mode — there is no action timeline to transport (§10.11). */
export const scrubberVisible = (run: RunState): boolean => run.mode !== 'ask'

/** Ask mode swaps the Live Surface for a reading column; every other mode drives the Stage (§10.11). */
export type StageKind = 'ask' | 'run'
export const stageKind = (run: RunState): StageKind => (run.mode === 'ask' ? 'ask' : 'run')

// --- Responsive layout (§10.12) ---
export const STEP_TRACK_MIN = 320
export const STEP_TRACK_MAX = 440
export const STEP_TRACK_FRACTION = 0.38
export const DETAIL_COLUMN_PX = 420
export const INSPECTOR_PX = 360
export const RAIL_COLLAPSE_MAX_WIDTH = 1680
export const DETAIL_COLUMN_MIN_WIDTH = 2560
export const INSPECTOR_AUTOCLOSE_MAX_WIDTH = 1439
export const SHORT_HEIGHT = 800
export const SCRUBBER_H = 40
export const SCRUBBER_H_SHORT = 32
export const RUN_HEADER_H = 56
export const RUN_HEADER_H_SHORT = 48
export interface MissionLayout {
  /** Whether the Inspector shows by default at this width (it auto-closes below the reference band). */
  inspectorOpenByDefault: boolean
  /** Step Track width in px: 38% of the Stage clamped 320–440 when open, else the 320 px minimum. */
  stepTrackPx: number
  /** The 420 px Detail column appears between Live Surface and Inspector at 2560 px+ (§10.12). */
  detailColumn: boolean
  /** The Rail auto-collapses to 56 px when a run goes live under 1680 px (§10.2). */
  railCollapsed: boolean
  /** Scrubber height — shrinks on short viewports (§10.12). */
  scrubberH: number
  /** Run Header height — shrinks on short viewports (§10.12). */
  headerH: number
}

/** Clamp the Step Track to 38% of the Stage, min 320 / max 440 (§10.2 / §10.12). */
export function stepTrackWidthPx(stageWidth: number): number {
  const raw = stageWidth * STEP_TRACK_FRACTION
  return Math.round(Math.max(STEP_TRACK_MIN, Math.min(STEP_TRACK_MAX, raw)))
}

/**
 * Column geometry for the current viewport (§10.12). `live` collapses the Rail under 1680 px. Below
 * the reference band the Inspector auto-closes (its Now content moves into the Step Track) and the
 * Step Track sits at its 320 px minimum; at 2560 px+ the Detail column appears; a short viewport
 * shrinks the Scrubber and Run Header. `stageWidth` is the width the Stage actually got (viewport
 * minus Rail and any open Inspector) — the caller measures it; the model just clamps against it.
 */
export function missionLayout(width: number, height: number, live: boolean, stageWidth: number): MissionLayout {
  const inspectorOpenByDefault = width > INSPECTOR_AUTOCLOSE_MAX_WIDTH
  const short = height < SHORT_HEIGHT
  return {
    inspectorOpenByDefault,
    stepTrackPx: inspectorOpenByDefault ? stepTrackWidthPx(stageWidth) : STEP_TRACK_MIN,
    detailColumn: width >= DETAIL_COLUMN_MIN_WIDTH,
    railCollapsed: live && width < RAIL_COLLAPSE_MAX_WIDTH,
    scrubberH: short ? SCRUBBER_H_SHORT : SCRUBBER_H,
    headerH: short ? RUN_HEADER_H_SHORT : RUN_HEADER_H,
  }
}

// --- Keyboard (§10.13) ---
export type MissionHotkey =
  | 'pause-resume' | 'stop' | 'hand-back' | 'focus-steer'
  | 'next-step' | 'prev-step' | 'next-action' | 'prev-action'
  | 'jump-live' | 'toggle-follow'

export interface HotkeyInput {
  /** The logical key. The caller normalises the physical `Period`/`Slash` codes to '.' / '/' so the
   *  chords survive Shift (which would otherwise rewrite '.' to '>' etc.); letters stay as e.key. */
  key: string
  /** Ctrl on Windows/Linux, or Cmd (meta) on macOS — the platform "command" modifier. */
  mod: boolean
  shift: boolean
  /** Focus is inside a text input / textarea / select / contenteditable — bare keys are suppressed. */
  inInput: boolean
  /** The Stage (not an input) holds focus — enables the bare Space pause toggle. */
  stageFocused: boolean
  /** The user currently holds custody — enables Ctrl+Enter hand-back. */
  hasCustody: boolean
}

/**
 * Map a keydown to a Mission Control action, or null when the key is not a shortcut here (§10.13).
 * Esc-twice Take over is owned by the Steer Bar; the 1–5 view digits and Scrubber Left/Right by their
 * own surfaces. Modifier chords fire even while typing (they can't be mistaken for text); bare keys
 * are suppressed inside inputs, and Space only pauses from the Stage.
 */
export function missionHotkey(input: HotkeyInput): MissionHotkey | null {
  const { key, mod, shift, inInput, stageFocused, hasCustody } = input
  if (mod) {
    if (key === '.') return shift ? 'pause-resume' : 'stop'
    if (key === '/') return 'focus-steer'
    if (key === 'Enter') return hasCustody ? 'hand-back' : null
    return null
  }
  if (key === ' ') return stageFocused && !inInput ? 'pause-resume' : null
  if (inInput) return null
  switch (key) {
    case 'j': case 'J': return shift ? 'next-action' : 'next-step'
    case 'k': case 'K': return shift ? 'prev-action' : 'prev-step'
    case 'l': case 'L': return 'jump-live'
    case 'f': case 'F': return 'toggle-follow'
    default: return null
  }
}

// --- Live-region announcements (§10.14) ---
/** Polite step-change announcement: "Step 3 of 6 started: Fill the expense form" (§10.14). */
export function stepChangeAnnouncement(store: RunStore, run: RunState): string {
  const active = run.activeStepId ? getStep(store, run.activeStepId) : undefined
  if (!active) return ''
  const { index, total } = activeStepNumber(store, run)
  const title = active.title.trim()
  return title ? `Step ${index} of ${total} started: ${title}` : `Step ${index} of ${total} started`
}

/** Assertive announcement when the run blocks on an approval (§10.14 — approvals announce assertively). */
export const approvalNeededAnnouncement = (hasApproval: boolean): string =>
  hasApproval ? 'SXCLAW needs your approval' : ''
