// Composer model (PRD §9.3-9.5, §9.7, §9.14, §6.9). Pure + DOM-free (renderer node vitest
// env). Drives the four Composer variants (§13.5); the Command Center wires the 'command'
// variant. Mention ranges, the visual-state machine, launch-key routing, inline pickers,
// draft persistence, and the responsive column geometry all live here.
import type { AgentState } from '../aperture/coreState'
import type { Residency } from '../aperture/ResidencyGlyph'
import type { Mode } from './modeModel'

/** The Composer is one component in four sizes (§13.5). */
export type ComposerVariant = 'command' | 'steer' | 'follow-up' | 'compact'

/** Computer-access setting in the HOW row (§9.4 item 3). */
export type ComputerAccess = 'ready' | 'off' | 'ask'

/** A mention token stored as a range over the intent text (§9.14). */
export interface MentionRange {
  start: number
  end: number
  type: 'file' | 'folder' | 'app' | 'task' | 'context' | 'skill'
  id: string
  label: string
}

/** The HOW row's settings (§9.3 HOW row). Persisted per workspace (§9.14). */
export interface HowSettings {
  mode: Mode
  agentProfileId: string
  modelId: string
  computerAccess: ComputerAccess
}

/** The Composer's visual states (§9.5). */
export type ComposerVisualState =
  | 'idle-empty'
  | 'focused-empty'
  | 'typing'
  | 'estimating'
  | 'ready'
  | 'drag-over'
  | 'launching'
  | 'blocked'
  | 'launch-failed'
  | 'read-only'

export interface ComposerFlags {
  focused: boolean
  hasText: boolean
  estimating: boolean
  hasEstimate: boolean
  dragOver: boolean
  launching: boolean
  launchFailed: boolean
  /** No model connected at all (§9.5 Blocked). */
  blocked: boolean
  readOnly: boolean
}
/* @APPEND-COMPOSER-1 */

/** Derive the current visual state from the flags, most-specific first (§9.5). */
export function composerVisualState(f: ComposerFlags): ComposerVisualState {
  if (f.readOnly) return 'read-only'
  if (f.launchFailed) return 'launch-failed'
  if (f.launching) return 'launching'
  if (f.blocked) return 'blocked'
  if (f.dragOver) return 'drag-over'
  if (!f.hasText) return f.focused ? 'focused-empty' : 'idle-empty'
  if (f.estimating) return 'estimating'
  if (f.hasEstimate) return 'ready'
  return 'typing'
}

/** The Core state the Composer shows for each visual state (§9.5 Core column). */
export function composerCoreState(v: ComposerVisualState): AgentState {
  switch (v) {
    case 'idle-empty':
    case 'focused-empty':
    case 'read-only':
      return 'idle'
    case 'typing':
    case 'estimating':
    case 'ready':
    case 'drag-over':
      return 'ready'
    case 'launching':
      return 'thinking'
    case 'blocked':
      return 'offline'
    case 'launch-failed':
      return 'error'
  }
}

/** Launch is enabled only when there is intent text and nothing blocks it (§9.5). */
export function launchEnabled(v: ComposerVisualState): boolean {
  return v === 'typing' || v === 'estimating' || v === 'ready' || v === 'drag-over'
}

export type LaunchIntent = 'foreground' | 'background' | 'newline' | null

/** Route an Enter keypress in the intent field (§9.4 item 5, §9.12). */
export function launchIntent(e: {
  key: string
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}): LaunchIntent {
  if (e.key !== 'Enter') return null
  if (e.shiftKey) return 'newline'
  if (e.ctrlKey || e.metaKey) return 'background'
  return 'foreground'
}

/** Everything below the Composer dims to 60% while it is focused with text (§9.7). Needs You never dims. */
export function sectionsDimmed(focused: boolean, hasText: boolean): boolean {
  return focused && hasText
}

/** Up arrow in an empty Composer recalls the previous intent (§9.4 item 6, §9.12). */
export function shouldRecall(e: { key: string }, hasText: boolean): boolean {
  return e.key === 'ArrowUp' && !hasText
}
/* @APPEND-COMPOSER-2 */

// --- Sizing & geometry (§9.2, §9.3, §9.11, T5) ---

export const COMPOSER_REST_HEIGHT = 152
export const COMPOSER_MAX_HEIGHT = 306
export const INTENT_ROW_MIN = 56
export const INTENT_ROW_MAX = 210
export const ESTIMATE_PREVIEW_DELAY_MS = 600
export const REESTIMATE_DEBOUNCE_MS = 250
export const COMPOSER_DRAFT_DEBOUNCE_MS = 300

/** Composer top edge: larger of 96px or 22% of stage height; fixed 64px under 800px tall (§9.2/§9.11). */
export function composerTopOffset(stageHeight: number): number {
  if (stageHeight < 800) return 64
  return Math.max(96, Math.round(stageHeight * 0.22))
}

/** Command column width by stage width (§9.2/§9.11): 960 at >=1920, else up to 760. */
export function commandColumnWidth(stageWidth: number): number {
  if (stageWidth >= 1920) return 960
  return Math.min(760, stageWidth)
}

/** Below the Composer splits into two columns at >=1920 px (§9.2/§9.11). */
export function commandTwoColumn(stageWidth: number): boolean {
  return stageWidth >= 1920
}

/** Recent shows fewer rows on short windows (§9.11). */
export function recentRowLimit(stageHeight: number): number {
  return stageHeight < 800 ? 4 : 6
}

/** Draft text + chips + HOW settings persist per workspace (§9.14). */
export function composerDraftKey(workspaceId: string): string {
  return `sxclaw.composer.draft.${workspaceId}`
}

/** Intent placeholder per variant (§13.5, §9.3). */
export function intentPlaceholder(variant: ComposerVariant): string {
  switch (variant) {
    case 'command':
      return 'Tell SXCLAW what you want done'
    case 'steer':
      return 'Steer: add an instruction, answer, or correct'
    case 'follow-up':
      return 'Ask a follow-up or start a related task'
    case 'compact':
      return 'Tell SXCLAW what you want done'
  }
}

/** The HOW row key hint (§9.3): platform-aware launch keys. */
export function launchKeyHint(mac: boolean): string {
  return mac ? 'Enter launch · Cmd+Enter background' : 'Enter launch · Ctrl+Enter background'
}
/* @APPEND-COMPOSER-3 */

// --- Inline pickers (§9.4 items 2 & 4) ---

export type PickerKind = 'context' | 'skill'

export interface PickerQuery {
  kind: PickerKind
  /** The typed query after the trigger char (may be empty right after `@` or `/`). */
  query: string
  /** Index of the trigger char in the text; the token is [tokenStart, caret). */
  tokenStart: number
}

/**
 * Scan back from the caret to find an open inline picker (§9.4). `@` opens the Context
 * Picker anywhere; `/` opens the Skill Picker only as the first character. The scan stops
 * at whitespace, so a completed mention doesn't keep the picker open.
 */
export function activePicker(text: string, caret: number): PickerQuery | null {
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i]
    if (ch === undefined) break
    if (ch === '@') return { kind: 'context', query: text.slice(i + 1, caret), tokenStart: i }
    if (ch === '/' && i === 0) return { kind: 'skill', query: text.slice(1, caret), tokenStart: 0 }
    if (ch === ' ' || ch === '\n' || ch === '\t') break
  }
  return null
}

export interface MentionInsert {
  text: string
  mention: MentionRange
  caret: number
}

/**
 * Replace the picker token [tokenStart, caret) with a chosen item's label plus a trailing
 * space, returning the new text, the mention range, and the new caret position (§9.4).
 */
export function insertMention(
  text: string,
  tokenStart: number,
  caret: number,
  item: { type: MentionRange['type']; id: string; label: string },
): MentionInsert {
  const before = text.slice(0, tokenStart)
  const after = text.slice(caret)
  const inserted = `${item.label} `
  return {
    text: before + inserted + after,
    mention: {
      start: tokenStart,
      end: tokenStart + item.label.length,
      type: item.type,
      id: item.id,
      label: item.label,
    },
    caret: tokenStart + inserted.length,
  }
}

/** Drop mention ranges the edit invalidated (start/end no longer bounding the same label). */
export function pruneMentions(text: string, mentions: readonly MentionRange[]): MentionRange[] {
  return mentions.filter((m) => text.slice(m.start, m.end) === m.label)
}

// --- WITH row: context chips (§9.3 WITH row, §9.4 item 2) ---

/** Kinds of context a chip can carry (the workspace chip is rendered separately). */
export type ContextItemType = 'file' | 'folder' | 'app' | 'url' | 'screenshot' | 'task' | 'context'

/** One attached context item, rendered as a 24 px chip led by its residency glyph. */
export interface ContextItem {
  id: string
  type: ContextItemType
  label: string
  /** Overrides the type's default residency when set. */
  residency?: Residency
}

/** Default residency per context type (§9.3 "each led by its residency glyph"). */
export const CONTEXT_TYPE_RESIDENCY: Record<ContextItemType, Residency> = {
  file: 'local',
  folder: 'local',
  app: 'local',
  screenshot: 'local',
  task: 'local',
  context: 'local',
  url: 'cloud',
}

const CONTEXT_TYPE_WORD: Record<ContextItemType, string> = {
  file: 'File',
  folder: 'Folder',
  app: 'App',
  url: 'Link',
  screenshot: 'Screenshot',
  task: 'Task',
  context: 'Context',
}

export function contextItemResidency(item: ContextItem): Residency {
  return item.residency ?? CONTEXT_TYPE_RESIDENCY[item.type]
}

/** "File: report.pdf. Remove." — the chip's remove-button aria-label. */
export function contextChipAriaLabel(item: ContextItem): string {
  return `${CONTEXT_TYPE_WORD[item.type]}: ${item.label}. Remove.`
}

export interface VisibleContext {
  visible: ContextItem[]
  /** Count folded into the "+N" chip that opens the full list. */
  overflow: number
}

/** Show as many chips as fit; fold the rest into a "+N" chip (§9.3). maxVisible <= 0 shows all. */
export function visibleContextChips(items: readonly ContextItem[], maxVisible: number): VisibleContext {
  if (maxVisible <= 0 || items.length <= maxVisible) return { visible: [...items], overflow: 0 }
  return { visible: items.slice(0, maxVisible), overflow: items.length - maxVisible }
}
// --- HOW row: computer access + agent profile + launch (§9.3, §9.4 items 3 & 5) ---

export interface ComputerAccessOption {
  value: ComputerAccess
  label: string
}

/** The Computer chip's access popover options (§9.4 item 3). */
export const COMPUTER_ACCESS_OPTIONS: ComputerAccessOption[] = [
  { value: 'ready', label: 'Ready' },
  { value: 'off', label: 'Off' },
  { value: 'ask', label: 'Ask me first' },
]

/** The Computer chip's state word (§9.3 "custody glyph and state word"). */
export function computerChipWord(access: ComputerAccess): string {
  switch (access) {
    case 'ready':
      return 'Computer ready'
    case 'off':
      return 'Computer off'
    case 'ask':
      return 'Ask first'
  }
}

/** The option label for the popover / aria. */
export function computerAccessLabel(access: ComputerAccess): string {
  return COMPUTER_ACCESS_OPTIONS.find((o) => o.value === access)?.label ?? 'Off'
}

/** An agent profile referenced by the HOW row's Agent chip. */
export interface AgentProfile {
  id: string
  name: string
}

/** The launch button's aria-label per enabled/launching state (§9.3). */
export function launchButtonAriaLabel(enabled: boolean, launching: boolean): string {
  if (launching) return 'Launching'
  return enabled ? 'Launch (Enter)' : 'Launch. Type a task first.'
}

/** The estimate preview's lead-in label (§9.3). */
export const ESTIMATE_PREVIEW_LEAD = 'Likely uses'

/** Default HOW settings for a fresh command Composer (workspace overrides in §9.14). */
export function defaultHowSettings(modelId: string, agentProfileId: string): HowSettings {
  return { mode: 'act', agentProfileId, modelId, computerAccess: 'ask' }
}
// --- Inline picker candidates (§9.4 items 2 & 4) ---

/** A selectable item in the Context (`@`) or Skill (`/`) picker. */
export interface MentionCandidate {
  type: MentionRange['type']
  id: string
  label: string
  /** Optional second line ("~/Reports/2026", "Summarise new PDFs"). */
  detail?: string
  /** Context items carry a residency glyph; skills don't. */
  residency?: Residency
}

/** The picker's title per kind (§9.4). */
export function pickerTitle(kind: PickerKind): string {
  return kind === 'context' ? 'Add context' : 'Run a skill'
}

/**
 * Case-insensitive filter for the inline picker: keep candidates whose label contains the
 * query, ranked by match position then alphabetically, capped at `limit` (§9.4). An empty
 * query keeps everything in alphabetical order.
 */
export function filterCandidates(
  candidates: readonly MentionCandidate[],
  query: string,
  limit = 8,
): MentionCandidate[] {
  const q = query.trim().toLowerCase()
  return candidates
    .map((c) => ({ c, idx: q ? c.label.toLowerCase().indexOf(q) : 0 }))
    .filter((s) => s.idx !== -1)
    .sort((a, b) => a.idx - b.idx || a.c.label.localeCompare(b.c.label))
    .slice(0, Math.max(0, limit))
    .map((s) => s.c)
}

/** Move the active index within a list of length `count`, wrapping at both ends (§9.4). */
export function nextPickerIndex(current: number, count: number, delta: number): number {
  if (count <= 0) return 0
  return (((current + delta) % count) + count) % count
}
/* @APPEND-COMPOSER-6 */
