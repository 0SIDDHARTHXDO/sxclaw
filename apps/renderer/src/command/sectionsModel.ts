// Command Center sections model (PRD §9.1, §9.2, §9.6-9.8, §9.11, §13.11). Pure + DOM-free
// (renderer node vitest env). Derives the five sections below the Composer (Needs You /
// Running Now / Recent / Quick Starts / Readiness), the one-line system readout segments
// (§9.2), the §9.7 dim rule, the §9.8 stagger, the §9.11 responsive column split, and the
// small formatting helpers the rows render (step phrase, elapsed clock, relative time,
// output count, 48-tick progress). No React, no DOM — the section components read these.
import type { AgentState } from '../aperture/coreState'
import type { Residency } from '../aperture/ResidencyGlyph'
import type { CapabilityClass } from './estimateModel'
import type { ComputerAccess } from './composerModel'
import type { WorkspaceTint } from './workspaceSelectorModel'
import { modeFromAltKey, type Mode } from './modeModel'

/** A pending approval or question, shown in Needs You (§9.6). */
export interface NeedsYouItem {
  id: string
  taskId: string
  title: string
  /** The pending question ("Send email to 14 recipients?"). */
  question: string
  /** Approve (primary) is offered only when the pending action is low risk (§9.6). */
  lowRisk: boolean
  /** Cross-workspace viewing: the owning workspace's tint for the row dot. */
  workspaceTint?: WorkspaceTint
}

/** One live run, shown in Running Now as a 52 px two-line row (§9.6). */
export interface RunningItem {
  id: string
  title: string
  /** Current step and total for "Step 3 of 6: …". */
  step: number
  totalSteps: number
  /** The current step's short description ("Filling the expense form"). */
  stepLabel: string
  /** Overall progress 0..1 for the 48-tick bar and the Core dial. */
  progress: number
  /** Seconds elapsed, rendered mono as m:ss. */
  elapsedSeconds: number
  /** This run currently holds the computer (custody glyph shown). */
  holdsComputer: boolean
  /** Usually 'executing' or 'thinking'. */
  state: AgentState
}
/** A finished task, shown in Recent as a 32 px compact row (§9.6). */
export interface RecentItem {
  id: string
  title: string
  /** completed / error / stopped — the state glyph that leads the row. */
  state: AgentState
  outputCount: number
  /** Epoch ms the task finished; rendered as relative time in mono. */
  finishedAtMs: number
  /** Cross-workspace viewing: the owning workspace's tint for the row dot. */
  workspaceTint?: WorkspaceTint
}

/** Where a Quick Start came from — real signals only, never canned examples (§9.6). */
export type QuickStartSource = 'pinned-skill' | 'repeat' | 'automation'

/** A one-line Quick Start; choosing it fills the Composer, it does not launch (§9.6). */
export interface QuickStartItem {
  id: string
  /** The phrase inserted into the Composer ("Weekly: summarise new PDFs in Reports"). */
  phrase: string
  capability: CapabilityClass
  source: QuickStartSource
}

/** The kinds of not-ready state Readiness surfaces (§9.6, §9.10). */
export type ReadinessKind = 'model' | 'computer' | 'index' | 'reauth'

/** A Readiness row: a problem line plus one action button (§9.6). */
export interface ReadinessItem {
  id: string
  kind: ReadinessKind
  /** The problem line ("Files not indexed yet"). */
  label: string
  /** The single action button's label ("Connect a model", "Grant access"). */
  actionLabel: string
  /** Indexing progress 0..1 (kind === 'index' only) — shows a tick bar + percent. */
  progress?: number
}

/** The five sections below the Composer, in vertical order (§9.1). */
export type SectionId = 'needs-you' | 'running' | 'recent' | 'quick-starts' | 'readiness'
export const SECTION_ORDER: SectionId[] = ['needs-you', 'running', 'recent', 'quick-starts', 'readiness']
/** At >=1920 px the sections split into two columns (§9.11). */
export const LEFT_SECTIONS: SectionId[] = ['needs-you', 'running', 'recent']
export const RIGHT_SECTIONS: SectionId[] = ['quick-starts', 'readiness']

/** The caps.xs section labels (§9.6). */
export const SECTION_LABEL: Record<SectionId, string> = {
  'needs-you': 'Needs you',
  running: 'Running now',
  recent: 'Recent',
  'quick-starts': 'Quick starts',
  readiness: 'Readiness',
}
// --- Section visibility (§9.1, §9.10) ---

/** The counts that decide which sections render. Recent always shows (may be an empty line). */
export interface SectionCounts {
  needsYou: number
  running: number
  recent: number
  quickStarts: number
  readiness: number
}

/** Whether a given section renders at all (§9.1: Needs You / Running / Quick Starts /
 *  Readiness only when they have content; Recent always, even if it shows one empty line). */
export function sectionVisible(id: SectionId, counts: SectionCounts): boolean {
  switch (id) {
    case 'needs-you':
      return counts.needsYou > 0
    case 'running':
      return counts.running > 0
    case 'recent':
      return true
    case 'quick-starts':
      return counts.quickStarts > 0
    case 'readiness':
      return counts.readiness > 0
  }
}

/** The ordered, visible section ids for a single column (§9.1). */
export function visibleSections(counts: SectionCounts): SectionId[] {
  return SECTION_ORDER.filter((id) => sectionVisible(id, counts))
}

/** Visible ids split into the two-column layout (§9.11); each side keeps §9.1 order. */
export function visibleSectionColumns(counts: SectionCounts): { left: SectionId[]; right: SectionId[] } {
  return {
    left: LEFT_SECTIONS.filter((id) => sectionVisible(id, counts)),
    right: RIGHT_SECTIONS.filter((id) => sectionVisible(id, counts)),
  }
}

// --- Row limiting (§9.6 "Up to 3 rows, then Show all 5") ---

export const NEEDS_YOU_VISIBLE = 3

export interface RowLimit<T> {
  visible: T[]
  /** Total count when it exceeds the cap, for "Show all N"; null when everything fits. */
  overflowTotal: number | null
  /** The "Show all N" label, or null when everything fits. */
  overflowLabel: string | null
}

/** Show the first `max` rows; fold the rest behind a "Show all N" affordance (§9.6). */
export function limitRows<T>(items: readonly T[], max: number): RowLimit<T> {
  if (max <= 0 || items.length <= max) {
    return { visible: [...items], overflowTotal: null, overflowLabel: null }
  }
  return { visible: items.slice(0, max), overflowTotal: items.length, overflowLabel: `Show all ${items.length}` }
}
// --- Row content formatting (§9.6, §13.11, §13.20) ---

/** The Running Now progress bar has 48 ticks (§13.20). */
export const RUN_PROGRESS_TICKS = 48

/** How many of the 48 ticks are lit for a 0..1 progress value. */
export function progressTickCount(progress: number, ticks: number = RUN_PROGRESS_TICKS): number {
  const p = Math.max(0, Math.min(1, progress))
  return Math.round(p * ticks)
}

/** "Step 3 of 6: Filling the expense form" (§9.6 Running Now). */
export function stepPhrase(item: Pick<RunningItem, 'step' | 'totalSteps' | 'stepLabel'>): string {
  return `Step ${item.step} of ${item.totalSteps}: ${item.stepLabel}`
}

/** Elapsed seconds as a mono m:ss clock ("3:07", "12:45", "65:03"). */
export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60)
  const rem = total % 60
  return `${minutes}:${String(rem).padStart(2, '0')}`
}

/** "3 outputs" / "1 output" (§9.6 Recent). */
export function outputCountPhrase(count: number): string {
  return `${count} output${count === 1 ? '' : 's'}`
}

/** Relative finish time in the compact mono form Recent uses ("just now", "2m ago", "3h
 *  ago", "5d ago", "2w ago"). `nowMs` is passed in so the function stays pure/testable. */
export function relativeTime(finishedAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - finishedAtMs) / 1000))
  if (diffSec < 45) return 'just now'
  const min = Math.floor(diffSec / 60)
  if (min < 1) return '1m ago'
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const days = Math.floor(hr / 24)
  if (days < 7) return `${days}d ago`
  const weeks = Math.floor(days / 7)
  return `${weeks}w ago`
}

/** "72%" for the Readiness index tick bar (§9.6 / §9.10). */
export function percentPhrase(progress: number): string {
  return `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`
}
// --- System readout line (§9.2: "RESEARCH · ON-DEVICE · COMPUTER READY · 2 RUNNING") ---

/** Which popover a readout segment opens when clicked (§9.7). */
export type ReadoutSegmentKind = 'workspace' | 'residency' | 'computer' | 'runs'

/** One caps.xs segment of the system readout; each is a popover button (§9.2). */
export interface ReadoutSegment {
  kind: ReadoutSegmentKind
  /** Uppercase display text. */
  label: string
  /** The workspace tint for the leading dot (kind === 'workspace' only). */
  tint?: WorkspaceTint
}

export interface ReadoutInput {
  workspaceName: string
  workspaceTint: WorkspaceTint
  /** The active model's residency → ON-DEVICE / CLOUD / HYBRID / OFFLINE. */
  residency: Residency
  computerAccess: ComputerAccess
  runningCount: number
}

const RESIDENCY_READOUT: Record<Residency, string> = {
  local: 'ON-DEVICE',
  cloud: 'CLOUD',
  hybrid: 'HYBRID',
  offline: 'OFFLINE',
  permission: 'NEEDS ACCESS',
}
const COMPUTER_READOUT: Record<ComputerAccess, string> = {
  ready: 'COMPUTER READY',
  off: 'COMPUTER OFF',
  ask: 'ASK FIRST',
}

/** Build the readout segments (§9.2). The runs segment appears only when a run is live. */
export function systemReadoutSegments(input: ReadoutInput): ReadoutSegment[] {
  const segments: ReadoutSegment[] = [
    { kind: 'workspace', label: input.workspaceName.toUpperCase(), tint: input.workspaceTint },
    { kind: 'residency', label: RESIDENCY_READOUT[input.residency] },
    { kind: 'computer', label: COMPUTER_READOUT[input.computerAccess] },
  ]
  if (input.runningCount > 0) {
    segments.push({ kind: 'runs', label: `${input.runningCount} RUNNING` })
  }
  return segments
}

// --- Entry stagger (§9.8) & responsive layout (§9.11) ---

/** Sections below the Composer stagger 24 ms each on screen entry (§9.8). */
export const SECTION_STAGGER_MS = 24
export function sectionStaggerDelay(index: number): number {
  return Math.max(0, index) * SECTION_STAGGER_MS
}

/** The layout mode for the sections at a given Stage width (§9.11). */
export type CommandLayout = 'narrow' | 'single' | 'two-column'
export function commandLayout(stageWidth: number): CommandLayout {
  if (stageWidth >= 1920) return 'two-column'
  if (stageWidth < 1280) return 'narrow'
  return 'single'
}

/** Recent shows 6 rows normally, 4 when the Stage is under 800 px tall (§9.11). */
export const RECENT_ROWS_DEFAULT = 6
export const RECENT_ROWS_SHORT = 4
export function recentRowLimit(stageHeight: number): number {
  return stageHeight < 800 ? RECENT_ROWS_SHORT : RECENT_ROWS_DEFAULT
}

/** §9.7 "attention follows intent": while the Composer is focused *and* has text, every
 *  section below it dims to 60%. Needs You never dims. `composerActive` = focused && hasText. */
export function sectionDimmed(id: SectionId, composerActive: boolean): boolean {
  return composerActive && id !== 'needs-you'
}
// --- Copy & accessibility text (§9.6, §9.10, §9.13) ---

/** Quick Start rows hint at Tab-to-insert on hover (§9.6). */
export const QUICK_START_HINT = 'Tab to insert'

/** Recent's one-line empty state for a workspace with no history (§9.10). */
export function recentEmptyLine(workspaceName: string): string {
  return `Tasks you run in ${workspaceName} appear here.`
}

/** The assertive announcement a new Needs You row makes (§9.13). */
export function needsYouAnnouncement(item: Pick<NeedsYouItem, 'question'>): string {
  const q = item.question.trim().replace(/\?+$/, '')
  return `Approval needed: ${q}`
}

/** The polite live-region text for the Composer Core's state change (§9.13). */
export function coreLiveText(state: AgentState): string {
  switch (state) {
    case 'idle':
      return 'SXCLAW is idle'
    case 'ready':
      return 'SXCLAW is ready'
    case 'thinking':
      return 'Thinking'
    case 'executing':
      return 'Running'
    case 'waiting':
      return 'Needs you'
    case 'completed':
      return 'Done'
    case 'error':
      return 'SXCLAW hit an error'
    case 'paused':
      return 'Paused'
    case 'stopped':
      return 'Stopped'
    case 'offline':
      return 'Offline'
  }
}

/** A run just launched: the toast copy for a background (Ctrl+Enter) launch (§9.8/§9.12). */
export function backgroundLaunchToast(title: string): string {
  const t = title.trim()
  return t ? `Running in the background: ${t}` : 'Running in the background'
}
/* @APPEND-SECTIONS-5 */

// --- Command Center keyboard map (§9.12) ---

/**
 * The Command Center's screen-level keyboard actions (§9.12). Enter / Ctrl+Enter /
 * Shift+Enter, `@`/`/`, Up-to-recall, and the picker keys are owned by the Composer and
 * IntentField; this covers the shortcuts that act from anywhere on the screen plus the
 * J/K row walk that only runs while the Composer is not focused.
 */
export type CommandKeyIntent =
  | { kind: 'focus-composer' }
  | { kind: 'set-mode'; mode: Mode }
  | { kind: 'open-model' }
  | { kind: 'add-context' }
  | { kind: 'escape' }
  | { kind: 'rows-move'; delta: 1 | -1 }
  | null

export function commandKeyIntent(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean },
  composerFocused: boolean,
): CommandKeyIntent {
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  // Alt+1..4 select a mode (§9.12); checked first so a stray Ctrl doesn't swallow it.
  const mode = modeFromAltKey(e)
  if (mode) return { kind: 'set-mode', mode }
  if (mod && !e.altKey) {
    if (!e.shiftKey && (k === 'n' || k === 'l')) return { kind: 'focus-composer' }
    if (!e.shiftKey && k === 'm') return { kind: 'open-model' }
    if (e.shiftKey && k === 'a') return { kind: 'add-context' }
    return null
  }
  if (e.key === 'Escape') return { kind: 'escape' }
  if (!composerFocused && !mod && !e.altKey) {
    if (k === 'j') return { kind: 'rows-move', delta: 1 }
    if (k === 'k') return { kind: 'rows-move', delta: -1 }
  }
  return null
}
