// Workspaces model (PRD §11.4). Pure logic for the Workspace Switcher, the /workspaces overview, and
// the New workspace modal: the eight tints (§5.1), residency and computer-scope vocabulary, the three
// permission presets and their matrix (§11.4), workspace filtering/sorting, the switch key hints
// (Ctrl+Shift+1..8), last-active formatting, the switch announcement, and the full T20 choreography
// timings so the switch can be driven faithfully. No DOM, no React, no Date.now (nowMs is passed in;
// `new Date(ms)` with a numeric arg is deterministic and allowed).

export type WorkspaceTint = 'slate' | 'volt' | 'iris' | 'signal' | 'seal' | 'amber' | 'coral' | 'rose'
export const WORKSPACE_TINTS: readonly WorkspaceTint[] = [
  'slate', 'volt', 'iris', 'signal', 'seal', 'amber', 'coral', 'rose',
]
export const TINT_LABEL: Record<WorkspaceTint, string> = {
  slate: 'Slate', volt: 'Volt', iris: 'Iris', signal: 'Signal',
  seal: 'Seal', amber: 'Amber', coral: 'Coral', rose: 'Rose',
}
// The preview swatch hexes mirror the neutral OBSIDIAN tints in tokens.css
// (no electric blue/cyan identity — workspace labels stay graphite/semantic).
export const TINT_HEX: Record<WorkspaceTint, string> = {
  slate: '#B5BBC3', volt: '#E8EAED', iris: '#D4D8DE', signal: '#B5BBC3',
  seal: '#8BB49A', amber: '#C5AE83', coral: '#D09296', rose: '#858D98',
}
/** The token reference a component should prefer (falls back through tokens.css). */
export function workspaceTintVar(tint: WorkspaceTint): string {
  return `var(--tint-${tint})`
}

export type WorkspaceResidency = 'on-device' | 'hybrid'
export const RESIDENCY_LABEL: Record<WorkspaceResidency, string> = {
  'on-device': 'On-device', hybrid: 'Hybrid',
}

// Computer scope shown in the overview as a glyph and a word (§11.4 overview row).
export type ComputerScope = 'none' | 'apps' | 'full'
export const COMPUTER_SCOPE_LABEL: Record<ComputerScope, string> = {
  none: 'No computer', apps: 'Apps only', full: 'Full control',
}

// ---- Permission presets (§11.4). The seven capabilities and the three preset columns, verbatim. ----
export type PermissionCapability =
  | 'read-files' | 'write-files' | 'delete-files' | 'send-messages'
  | 'terminal' | 'purchases' | 'computer-control'
export const PERMISSION_CAPABILITIES: readonly PermissionCapability[] = [
  'read-files', 'write-files', 'delete-files', 'send-messages', 'terminal', 'purchases', 'computer-control',
]
export const PERMISSION_LABEL: Record<PermissionCapability, string> = {
  'read-files': 'Read files',
  'write-files': 'Write or modify files',
  'delete-files': 'Delete files',
  'send-messages': 'Send messages',
  terminal: 'Terminal commands',
  purchases: 'Purchases',
  'computer-control': 'Computer control',
}
export type PermissionPreset = 'careful' | 'balanced' | 'trusted'
export const PRESET_ORDER: readonly PermissionPreset[] = ['careful', 'balanced', 'trusted']
export const PRESET_LABEL: Record<PermissionPreset, string> = {
  careful: 'Careful', balanced: 'Balanced', trusted: 'Trusted',
}
export const DEFAULT_PRESET: PermissionPreset = 'balanced'
/** The exact cell text from the §11.4 preset table; a component renders these words verbatim. */
export const PRESET_MATRIX: Record<PermissionPreset, Record<PermissionCapability, string>> = {
  careful: {
    'read-files': 'Allow', 'write-files': 'Ask', 'delete-files': 'Always ask',
    'send-messages': 'Always ask', terminal: 'Always ask', purchases: 'Always ask', 'computer-control': 'Ask first',
  },
  balanced: {
    'read-files': 'Allow', 'write-files': 'Allow in chosen folders', 'delete-files': 'Always ask',
    'send-messages': 'Always ask', terminal: 'Ask', purchases: 'Always ask', 'computer-control': 'Ask first',
  },
  trusted: {
    'read-files': 'Allow', 'write-files': 'Allow', 'delete-files': 'Ask',
    'send-messages': 'Ask', terminal: 'Allow inside the sandbox folder', purchases: 'Always ask',
    'computer-control': 'Allowed during runs',
  },
}
// "Purchases and typing into password fields can never be set to Allow, in any preset or mode." (§11.4)
export const NEVER_ALLOW_NOTE =
  'Purchases and typing into password fields can never be set to Allow, in any preset or mode.'

export type PermissionTone = 'allow' | 'ask' | 'always-ask'
/** Colour tone for a matrix cell: green-ish Allow, amber Ask, stronger Always ask. */
export function permissionTone(cell: string): PermissionTone {
  if (cell === 'Always ask') return 'always-ask'
  if (cell.startsWith('Allow')) return 'allow'
  return 'ask'
}

// ---- The Workspace record and its list operations. ----
export interface Workspace {
  id: string
  name: string
  tint: WorkspaceTint
  folderCount: number
  residency: WorkspaceResidency
  defaultAgent: string
  defaultModel: string
  computerScope: ComputerScope
  runningCount: number
  waitingCount: number
  lastActiveMs: number
  /** Current permission preset shown in the inspector Permissions tab; defaults to Balanced (§11.4). */
  preset?: PermissionPreset
  /** Any folders unavailable (external drive unplugged) → amber glyph + "N folders offline" (§11.4 pt12). */
  offlineFolderCount?: number
  archived?: boolean
}

/** Case-insensitive substring filter on the workspace name (the switcher combobox and overview). */
export function filterWorkspaces(list: readonly Workspace[], query: string): readonly Workspace[] {
  const q = query.trim().toLowerCase()
  if (!q) return list
  return list.filter((w) => w.name.toLowerCase().includes(q))
}
/** Overview order: most recently active first, ties broken by name (stable, deterministic). */
export function sortWorkspaces(list: readonly Workspace[]): readonly Workspace[] {
  return [...list].sort((a, b) => (b.lastActiveMs - a.lastActiveMs) || a.name.localeCompare(b.name))
}

// The first eight rows get a direct switch shortcut (§11.4 pt6/pt14): Ctrl+Shift+1 .. Ctrl+Shift+8.
export const MAX_SWITCH_HINTS = 8
export function switchShortcut(index: number): string | null {
  return index >= 0 && index < MAX_SWITCH_HINTS ? `Ctrl+Shift+${index + 1}` : null
}

/** Second line of a switcher row: folder count · residency word · last active (§11.4). */
export function switcherSubtitle(ws: Workspace, nowMs: number): string {
  return `${folderCountLabel(ws.folderCount)} · ${RESIDENCY_LABEL[ws.residency]} · ${formatLastActive(ws.lastActiveMs, nowMs)}`
}
export function folderCountLabel(n: number): string {
  return `${n} ${n === 1 ? 'folder' : 'folders'}`
}
/** The §12.2 palette context line for a Workspace result — its running and waiting counts, CLOCK-FREE (no
 *  relative time, so it is safe in a memoized search index). "2 running · 1 waiting", either half dropped when
 *  zero, and "Idle" when the workspace has neither — so the line is never empty. */
export function workspaceActivityLine(ws: Workspace): string {
  const parts: string[] = []
  if (ws.runningCount > 0) parts.push(`${ws.runningCount} running`)
  if (ws.waitingCount > 0) parts.push(`${ws.waitingCount} waiting`)
  return parts.length > 0 ? parts.join(' · ') : 'Idle'
}
/** "N folders offline" when any folder is unavailable, else null (§11.4 pt12). */
export function offlineFoldersNote(ws: Workspace): string | null {
  const n = ws.offlineFolderCount ?? 0
  return n > 0 ? `${n} ${n === 1 ? 'folder' : 'folders'} offline` : null
}

// Relative last-active label, deterministic given nowMs. Recent times read as "ago"; older than a
// week falls back to the ISO date. Mirrors the house relative-time shape used across the screens.
export function formatLastActive(ms: number, nowMs: number): string {
  const diff = nowMs - ms
  if (diff < 0) return 'active soon'
  const min = Math.floor(diff / 60_000)
  if (min < 1) return 'active just now'
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const day = Math.floor(hr / 24)
  if (day < 7) return `${day}d ago`
  const d = new Date(ms)
  const y = d.getFullYear()
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const da = String(d.getDate()).padStart(2, '0')
  return `${y}-${mo}-${da}`
}

// The overview hides the default-model and computer columns under 1280 px (§11.4 pt13).
export const OVERVIEW_COMPACT_BELOW = 1280
export const WORKSPACE_SWITCHER_WIDTH = 560

// Inspector tabs when a workspace is selected in the overview (§11.4 overview).
export type WorkspaceInspectorTab = 'general' | 'folders' | 'apps' | 'permissions' | 'defaults' | 'danger'
export const WORKSPACE_INSPECTOR_TABS: readonly WorkspaceInspectorTab[] = [
  'general', 'folders', 'apps', 'permissions', 'defaults', 'danger',
]
export const INSPECTOR_TAB_LABEL: Record<WorkspaceInspectorTab, string> = {
  general: 'General', folders: 'Folders', apps: 'Apps',
  permissions: 'Permissions', defaults: 'Defaults', danger: 'Danger',
}

// ---- New workspace draft (§11.4 modal: Name and tint; Folders; Permission preset; Defaults). ----
export interface NewFolderDraft { path: string; access: 'read' | 'read-write' }
export interface NewWorkspaceDraft {
  name: string
  tint: WorkspaceTint
  folders: NewFolderDraft[]
  preset: PermissionPreset
  defaultAgent: string
  defaultModel: string
  defaultMode: string
}
export function newWorkspaceDraft(): NewWorkspaceDraft {
  return { name: '', tint: 'slate', folders: [], preset: DEFAULT_PRESET, defaultAgent: '', defaultModel: '', defaultMode: 'ask' }
}
/** Create enables once the name is non-empty after trimming (§11.4 modal). */
export function canCreateWorkspace(draft: Pick<NewWorkspaceDraft, 'name'>): boolean {
  return draft.name.trim().length > 0
}

// ---- T20 switch choreography (§11.4). The full timeline so the switch can be driven faithfully. ----
export interface T20Step { atMs: number; durationMs: number; what: string }
export const T20_TIMELINE: readonly T20Step[] = [
  { atMs: 0, durationMs: 140, what: 'Switcher exits: opacity 0, scale 0.98, ease.exit.' },
  { atMs: 0, durationMs: 160, what: 'Stage content exits: opacity 0, scale 0.99; Rail workspace items fade to 40%.' },
  { atMs: 60, durationMs: 360, what: 'Top Chrome dot mini aperture shutter: 3 arcs close, dot recolours, arcs open.' },
  { atMs: 160, durationMs: 0, what: 'Data swap: store switches workspace in one transaction; route keeps its destination.' },
  { atMs: 160, durationMs: 900, what: 'State Light neutral layer cross-fades to the new tint (ease.inOut).' },
  { atMs: 180, durationMs: 0, what: 'New content enters with T1 timing, rows staggered; Rail label rolls to the new name (T25).' },
  { atMs: 520, durationMs: 0, what: 'The switch feels complete. Other workspaces keep running; Spine run count stays global.' },
]
export const T20_SWITCHER_EXIT_MS = 140
export const T20_STAGE_EXIT_MS = 160
export const T20_SHUTTER_MS = 360
export const T20_STATE_LIGHT_CROSSFADE_MS = 900
export const T20_COMPLETE_MS = 520
/** Tint preview: hovering/arrowing a row shifts State Light 30% toward that tint over 220 ms (§11.4). */
export const TINT_PREVIEW_BLEND = 0.3
export const TINT_PREVIEW_MS = 220
/** If the swap takes longer than this the dot's shutter holds closed, arcs spin one turn / 1.2 s (§11.4 pt10). */
export const WORKSPACE_LOADING_THRESHOLD_MS = 300
export const WORKSPACE_LOADING_SPIN_MS = 1200

// ---- Copy + accessibility. ----
export const SWITCHER_EMPTY_HINT =
  'Workspaces keep folders, context, and permissions separate. Create one for each area of work.'
/** Announced on switch for screen readers (§11.4 pt15). */
export function switchAnnouncement(ws: Workspace): string {
  return `Switched to ${ws.name} workspace`
}
/** Switcher row name — tint is never the only identifier; the name is always spoken (§11.4 pt15). */
export function switcherRowAccessibleName(ws: Workspace, nowMs: number): string {
  const parts = [ws.name, switcherSubtitle(ws, nowMs)]
  if (ws.runningCount > 0) parts.push(`${ws.runningCount} running`)
  if (ws.waitingCount > 0) parts.push(`${ws.waitingCount} need you`)
  const off = offlineFoldersNote(ws)
  if (off) parts.push(off)
  return parts.join(', ')
}
/** Overview row name: name plus the metadata columns, spoken in reading order. */
export function overviewRowAccessibleName(ws: Workspace, nowMs: number): string {
  const parts = [
    ws.name, folderCountLabel(ws.folderCount), ws.defaultAgent, ws.defaultModel,
    COMPUTER_SCOPE_LABEL[ws.computerScope],
  ]
  if (ws.runningCount > 0) parts.push(`${ws.runningCount} running`)
  if (ws.waitingCount > 0) parts.push(`${ws.waitingCount} waiting`)
  parts.push(formatLastActive(ws.lastActiveMs, nowMs))
  return parts.join(', ')
}

// ---- Moving a task between workspaces (§11.4 pt6) + switcher hover pre-fetch (§11.4 pt18). ----
/** Outcome of dropping a task onto a workspace row: nothing to do, move now, or confirm first. */
export type WorkspaceTaskMovePlan = 'noop' | 'move' | 'confirm'
/**
 * Decide what dropping a task onto a workspace row does (§11.4 pt6). Same workspace → 'noop' (the drop
 * is a no-op, not a move); a RUNNING task → 'confirm' (moving mid-run is disruptive, so the switcher asks
 * first); any other task → 'move' immediately. Pure and copy-free: the caller supplies the task's running
 * state and the two workspace ids, and owns the confirmation dialog's (localised) wording.
 */
export function planWorkspaceTaskMove(args: {
  fromWorkspaceId: string
  toWorkspaceId: string
  isRunning: boolean
}): WorkspaceTaskMovePlan {
  if (args.fromWorkspaceId === args.toWorkspaceId) return 'noop'
  return args.isRunning ? 'confirm' : 'move'
}

/** §11.4 pt18: pre-fetch the first page of a workspace's tasks once its switcher row has been hovered this long. */
export const WORKSPACE_HOVER_PREFETCH_MS = 150

// ---- Switcher combobox keyboard (§11.4 pt9 combobox pattern / pt14 Up·Down·Enter·Esc + Ctrl+Shift+1..8). ----
// The switcher's key handling as pure decisions so WorkspaceSwitcher.tsx stays a thin projection and the
// navigation is stated + tested once in node (the house resolver split used by paletteNav / stepTreeModel).
// Two index spaces meet here: the arrows and Enter move within the FILTERED (shown) list, while the direct
// Ctrl+Shift+1..8 switch indexes the FULL workspace list — the row hint switchShortcut() is likewise keyed to
// the full-list position — so each decision names which space its index belongs to. The listbox clamps at
// both ends (it is not the palette's wrapping list): a combobox with focus held in the field (§11.4 pt9).

/** Clamp a switcher focus into the shown-list bounds (after a filter change or an arrow move). Empty → 0. */
export function clampSwitcherFocus(focus: number, shownCount: number): number {
  if (shownCount <= 0) return 0
  return Math.min(Math.max(0, focus), shownCount - 1)
}

/** Arrow move over the shown list: clamped at both ends, never wrapping (§11.4 pt9 combobox). */
export function moveSwitcherFocus(focus: number, delta: 1 | -1, shownCount: number): number {
  if (shownCount <= 0) return 0
  return Math.min(shownCount - 1, Math.max(0, focus + delta))
}

export interface SwitcherKeyEvent { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }

/** A resolved switcher keydown. `move` carries a new focus into the SHOWN list; `confirm` the SHOWN row to
 *  switch to; `switch` a direct Ctrl+Shift+N target in the FULL list (the caller bounds-checks its own list). */
export type SwitcherKeyDecision =
  | { kind: 'move'; focus: number }
  | { kind: 'confirm'; shownIndex: number }
  | { kind: 'switch'; fullIndex: number }
  | { kind: 'close' }

/**
 * Resolve a switcher keydown to a pure decision (§11.4 pt9/pt14). Ctrl/Cmd+Shift+1..8 → a direct switch to
 * that FULL-list position (checked first so the chord is claimed even before the arrows); ArrowDown/ArrowUp →
 * a new clamped focus in the shown list; Enter → confirm the focused shown row; Escape → close. Anything else
 * → null, so the caller lets the key fall through to the filter field (typing, Home/End, IME, …). A matched
 * chord is always "handled" even if the target is out of range — the caller resolves and no-ops a gap — which
 * mirrors the field's behaviour and stops a stray Ctrl+Shift+N from leaking into the input.
 */
export function switcherKeyDecision(
  e: SwitcherKeyEvent, focus: number, shownCount: number,
): SwitcherKeyDecision | null {
  if ((e.ctrlKey === true || e.metaKey === true) && e.shiftKey === true && /^[1-8]$/.test(e.key)) {
    return { kind: 'switch', fullIndex: Number(e.key) - 1 }
  }
  switch (e.key) {
    case 'ArrowDown': return { kind: 'move', focus: moveSwitcherFocus(focus, 1, shownCount) }
    case 'ArrowUp': return { kind: 'move', focus: moveSwitcherFocus(focus, -1, shownCount) }
    case 'Enter': return { kind: 'confirm', shownIndex: clampSwitcherFocus(focus, shownCount) }
    case 'Escape': return { kind: 'close' }
    default: return null
  }
}




