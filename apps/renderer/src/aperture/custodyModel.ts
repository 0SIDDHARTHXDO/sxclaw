// Custody model (PRD 3.6, signature element 5). Custody answers "who controls this
// computer right now" in under one second, using frame colour, frame shape, a pill, and
// words. This module is the pure, DOM-free source of truth for every custody surface:
// the app-window Custody Frame, the per-display screen overlay, the Custody Pill, the
// cursor halo, and the Spine segment. It mirrors the coreState.ts / coreGeometry.ts split
// so the mapping can be unit-tested in the node env, while the React components in
// CustodyFrame.tsx / CustodyPill.tsx / CursorHalo.tsx / CustodyGlyph.tsx render it.
//
// The canonical state union matches the runtime contract in PRD §16 (custody.changed):
// the eight persistent states. "Action completed" is not a persistent state but a 1.2 s
// seal-tinted transient played by the frame on hand-back (custodyCompletedVisual + the
// frame's removal sequence), so it lives here as a helper rather than in the union.

export type CustodyState = 'off' | 'permission' | 'ready' | 'agent' | 'user' | 'paused' | 'approval' | 'denied'

/** The order the states appear in the 3.6 table; handy for exhaustive tests/menus. */
export const CUSTODY_STATES: readonly CustodyState[] = ['off', 'permission', 'ready', 'agent', 'user', 'paused', 'approval', 'denied']

// ── Timing (3.6 "How the frame appears" + 6.11 reduced motion) ───────────────────
/** Corner brackets scale 0.6 → 1 anchored at their corners with spring.snappy. */
export const CUSTODY_BRACKET_MS = 220
/** Then the edges draw from each corner toward the midpoints with ease.enter. */
export const CUSTODY_EDGE_MS = 280
/** Removal runs the appear sequence in reverse at 0.66× the duration (matches 6.1.3). */
export const CUSTODY_REMOVE_FACTOR = 0.66
/** Action-completed transient: frame turns seal-400 then fades out over 600 ms. */
export const CUSTODY_SEAL_FADE_MS = 600
/** Access-denied transient: red corner brackets only, then gone. */
export const CUSTODY_DENIED_MS = 1200
/** Awaiting-approval brackets breathe 50 → 100% on this period. */
export const CUSTODY_APPROVAL_BREATHE_MS = 1400
/** Reduced motion: the frame appears/updates with a flat opacity fade, never removed. */
export const CUSTODY_REDUCED_FADE_MS = 120

// ── Cursor halo (3.6 "Agent cursor halo") ────────────────────────────────────────
/** Ring diameter around the real cursor while the agent moves it. */
export const HALO_RING_PX = 28
/** Three aperture arcs inside the ring. */
export const HALO_ARC_PX = 4
export const HALO_RING_COLOR = 'var(--volt-500)'
export const HALO_RING_OPACITY = 0.6

// The completed-transient duration is derived so the frame can schedule its own teardown.
export const custodyRemoveMs = (appearMs: number): number => Math.round(appearMs * CUSTODY_REMOVE_FACTOR)

// ── Colours (3.6 table, resolved to design tokens in styles/tokens.css) ──────────
const VOLT_500 = 'var(--volt-500)'
const VOLT_400 = 'var(--volt-400)'
const VOLT_300 = 'var(--volt-300)'
const TEXT_PRIMARY = 'var(--text-primary)'
const WHITE = '#FFFFFF'
const NEUTRAL_300 = 'var(--neutral-300)'
const AMBER_400 = 'var(--amber-400)'
const SEAL_400 = 'var(--seal-400)'
const RED_400 = 'var(--red-400)'
const TEXT_TERTIARY = 'var(--text-tertiary)'

// ── Frame visual ─────────────────────────────────────────────────────────────────
export interface CustodyFrameVisual {
  /** off/permission/ready show no frame at all. */
  visible: boolean
  /** The inset edge-line colour (app window) / border colour (screen overlay). */
  edgeColor: string
  /** The four corner brackets' colour (may differ from the edge, e.g. user = white). */
  bracketColor: string
  /** App-window inset line width in px. */
  windowStroke: number
  /** Screen-overlay border width in px. */
  screenStroke: number
  /** Screen-overlay border opacity (agent 0.70, user 0.35, paused 0.60). */
  screenOpacity: number
  /** App-window edge opacity (user 0.60, else 1). */
  windowOpacity: number
  /** Paused draws a 6 px dash / 4 px gap dashed border. */
  dashed: boolean
  /** Awaiting approval: brackets breathe 50 → 100% on CUSTODY_APPROVAL_BREATHE_MS. */
  breathe: boolean
  /** Access denied: corner brackets only (no edge lines), shown briefly then gone. */
  bracketsOnly: boolean
  /** denied is a self-clearing transient; agent/user/paused/approval persist. */
  transient: boolean
}

const HIDDEN_FRAME: CustodyFrameVisual = {
  visible: false, edgeColor: 'transparent', bracketColor: 'transparent',
  windowStroke: 0, screenStroke: 0, screenOpacity: 0, windowOpacity: 0,
  dashed: false, breathe: false, bracketsOnly: false, transient: false,
}

/** The 3.6 frame spec for a state. off/permission/ready return a hidden frame. */
export function custodyFrameVisual(state: CustodyState): CustodyFrameVisual {
  switch (state) {
    case 'agent':
      return { visible: true, edgeColor: VOLT_500, bracketColor: VOLT_400, windowStroke: 2, screenStroke: 3, screenOpacity: 0.7, windowOpacity: 1, dashed: false, breathe: false, bracketsOnly: false, transient: false }
    case 'user':
      return { visible: true, edgeColor: TEXT_PRIMARY, bracketColor: WHITE, windowStroke: 2, screenStroke: 3, screenOpacity: 0.35, windowOpacity: 0.6, dashed: false, breathe: false, bracketsOnly: false, transient: false }
    case 'paused':
      return { visible: true, edgeColor: NEUTRAL_300, bracketColor: NEUTRAL_300, windowStroke: 2, screenStroke: 3, screenOpacity: 0.6, windowOpacity: 1, dashed: true, breathe: false, bracketsOnly: false, transient: false }
    case 'approval':
      return { visible: true, edgeColor: AMBER_400, bracketColor: AMBER_400, windowStroke: 2, screenStroke: 3, screenOpacity: 0.8, windowOpacity: 1, dashed: false, breathe: true, bracketsOnly: false, transient: false }
    case 'denied':
      return { visible: true, edgeColor: RED_400, bracketColor: RED_400, windowStroke: 0, screenStroke: 0, screenOpacity: 0, windowOpacity: 1, dashed: false, breathe: false, bracketsOnly: true, transient: true }
    default:
      return HIDDEN_FRAME
  }
}

/** The 1.2 s "Action completed" transient (seal-400): the frame's hand-back fade. */
export function custodyCompletedVisual(): CustodyFrameVisual {
  return { visible: true, edgeColor: SEAL_400, bracketColor: SEAL_400, windowStroke: 2, screenStroke: 3, screenOpacity: 0.6, windowOpacity: 1, dashed: false, breathe: false, bracketsOnly: false, transient: true }
}

/** True while the app window / screen shows any Custody Frame (drives overlay mounting). */
export const custodyHasFrame = (state: CustodyState): boolean => custodyFrameVisual(state).visible

// ── Pill visual ──────────────────────────────────────────────────────────────────
export type CustodyAction = 'pause' | 'takeover' | 'handback' | 'resume' | 'stop' | 'approve' | 'deny' | 'opensettings'

export interface CustodyPillVisual {
  /** Hidden for off/permission/ready (no control session on screen). */
  visible: boolean
  color: string
  /** State text in type.label.m. */
  label: string
  /** Buttons at size s, in display order (3.6 + 13.30). */
  actions: readonly CustodyAction[]
  /** Approval grows to 420 px with a compact Approval Card (13.30). */
  expands: boolean
}

const PILL_LABEL: Record<CustodyState, string> = {
  off: '', permission: '', ready: '',
  agent: 'SXCLAW has control',
  user: 'You have control',
  paused: 'Paused',
  approval: 'Needs you',
  denied: 'Access denied by the operating system',
}

const PILL_ACTIONS: Record<CustodyState, readonly CustodyAction[]> = {
  off: [], permission: [], ready: [],
  agent: ['pause', 'takeover'],
  user: ['handback'],
  paused: ['resume', 'stop'],
  approval: ['deny', 'approve'],
  denied: ['opensettings'],
}

/** The 3.6 / 13.30 Custody Pill spec for a state. */
export function custodyPillVisual(state: CustodyState): CustodyPillVisual {
  const visible = state === 'agent' || state === 'user' || state === 'paused' || state === 'approval' || state === 'denied'
  return { visible, color: custodyColor(state), label: PILL_LABEL[state], actions: PILL_ACTIONS[state], expands: state === 'approval' }
}

/** Human label for a pill action button (Esc Esc / Ctrl+Enter hints live in the TSX). */
export const CUSTODY_ACTION_LABEL: Record<CustodyAction, string> = {
  pause: 'Pause', takeover: 'Take over', handback: 'Hand back', resume: 'Resume',
  stop: 'Stop', approve: 'Approve', deny: 'Deny', opensettings: 'Open settings',
}

// ── Spine segment (3.6 table, column 5) ──────────────────────────────────────────
export interface CustodySpineVisual {
  glyph: CustodyState
  text: string
  color: string
}

const SPINE_TEXT: Record<CustodyState, string> = {
  off: 'Computer off', permission: 'Needs permission', ready: 'Ready',
  agent: 'Agent control', user: 'You', paused: 'Paused', approval: 'Needs you', denied: 'Denied',
}

export function custodySpineVisual(state: CustodyState): CustodySpineVisual {
  return { glyph: state, text: SPINE_TEXT[state], color: custodyColor(state) }
}

/** The single accent colour that carries a custody state across glyph, pill, and spine. */
export function custodyColor(state: CustodyState): string {
  switch (state) {
    case 'off': return TEXT_TERTIARY
    case 'permission': return AMBER_400
    case 'ready': return VOLT_300
    case 'agent': return VOLT_500
    case 'user': return WHITE
    case 'paused': return NEUTRAL_300
    case 'approval': return AMBER_400
    case 'denied': return RED_400
  }
}
