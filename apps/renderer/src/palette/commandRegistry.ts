// Command + keyboard registry (PRD §12). ONE registry feeds both the Command Palette
// (§12.1-12.6) and the keyboard shortcut map (§12.7): every shortcut is discoverable in the
// palette and every Action command shows its shortcut. Pure + DOM-free (renderer node vitest
// env) — no Date.now / Math.random here; callers pass any "now" they need. The live palette
// (CommandPalette.tsx) and shortcut sheet (ShortcutSheet.tsx) render what these return.

/** Result types the palette can show (§12.2), plus the synthetic 'top' hit section (§12.3). */
export type ResultType =
  | 'action' | 'task' | 'file' | 'skill' | 'setting'
  | 'agent' | 'model' | 'automation' | 'context' | 'workspace' | 'ask'
export type PaletteGroup = 'top' | ResultType

/** Fixed group order (§12.3): Top hit first, Ask SXCLAW last. */
export const RESULT_GROUP_ORDER: readonly PaletteGroup[] = [
  'top', 'action', 'task', 'file', 'skill', 'setting',
  'agent', 'model', 'automation', 'context', 'workspace', 'ask',
]

export const GROUP_LABEL: Record<PaletteGroup, string> = {
  top: 'Top hit', action: 'Actions', task: 'Tasks', file: 'Files', skill: 'Skills',
  setting: 'Settings', agent: 'Agents', model: 'Models', automation: 'Automations',
  context: 'Context', workspace: 'Workspaces', ask: 'Ask SXCLAW',
}

/** Five results per group, then a "Show all N" row that scopes to the group (§12.3). */
export const GROUP_PAGE_SIZE = 5

/** The Ask SXCLAW row appears only once the query has this many characters (§12.2). */
export const ASK_MIN_CHARS = 3
export type ScopeKind = ResultType | 'shortcut' | 'go'

export interface ScopePrefix { prefix: string; scope: ScopeKind; label: string }

/** Leading-character scopes (§12.4). '@' covers files and context; '?' searches the shortcut map. */
export const SCOPE_PREFIXES: readonly ScopePrefix[] = [
  { prefix: '>', scope: 'action', label: 'Actions' },
  { prefix: '#', scope: 'task', label: 'Tasks' },
  { prefix: '@', scope: 'file', label: 'Files & Context' },
  { prefix: '/', scope: 'skill', label: 'Skills' },
  { prefix: ':', scope: 'setting', label: 'Settings' },
  { prefix: '?', scope: 'shortcut', label: 'Shortcuts' },
]

export interface ParsedScope { scope: ScopeKind | null; prefix: string | null; term: string }

/** Split a leading scope prefix off the query (§12.4); whitespace after the prefix is dropped. */
export function parseScope(query: string): ParsedScope {
  const first = query.charAt(0)
  const hit = SCOPE_PREFIXES.find((p) => p.prefix === first)
  if (hit) return { scope: hit.scope, prefix: hit.prefix, term: query.slice(1).replace(/^\s+/, '') }
  return { scope: null, prefix: null, term: query }
}

/** Human label for a scope chip / "Show all" target. */
export function scopeLabel(scope: ScopeKind): string {
  const byPrefix = SCOPE_PREFIXES.find((p) => p.scope === scope)
  if (byPrefix) return byPrefix.label
  if (scope === 'go') return 'Go to'
  return GROUP_LABEL[scope as PaletteGroup] ?? scope
}

/** A scope constrains which result types show. 'go' = tasks + files (Ctrl+P), 'shortcut' = the map. */
export function scopeAllows(scope: ScopeKind, type: ResultType): boolean {
  switch (scope) {
    case 'go': return type === 'task' || type === 'file'
    case 'file': return type === 'file' || type === 'context'
    case 'shortcut': return false
    default: return type === scope
  }
}
export type Platform = 'win' | 'mac'

/**
 * Render a stored chord (written Windows-style — "Ctrl", "Alt", "Shift", joined by "+", chord
 * sequences by a space) for a platform (§12.7): on macOS Ctrl→Cmd and Alt→Option. Shortcuts that
 * must NOT auto-map on macOS (the global hotkey, Esc Esc) carry an explicit `mac` string instead.
 */
export function formatChord(chord: string, platform: Platform = 'win'): string {
  if (platform !== 'mac') return chord
  return chord
    .split(' ')
    .map((seg) => seg.split('+').map((k) => (k === 'Ctrl' ? 'Cmd' : k === 'Alt' ? 'Option' : k)).join('+'))
    .join(' ')
}

export type ShortcutCategory =
  | 'global' | 'navigation' | 'layout' | 'composer' | 'runs' | 'lists' | 'palette'

export const SHORTCUT_CATEGORY_ORDER: readonly ShortcutCategory[] = [
  'global', 'navigation', 'layout', 'composer', 'runs', 'lists', 'palette',
]
export const SHORTCUT_CATEGORY_LABEL: Record<ShortcutCategory, string> = {
  global: 'Global', navigation: 'Navigation', layout: 'Layout & system',
  composer: 'Composer', runs: 'Runs & Mission Control', lists: 'Lists', palette: 'Palette',
}

export interface ShortcutDef {
  id: string
  /** What it does — the palette/sheet label. */
  action: string
  /** Windows/Linux chord, the canonical stored form. */
  keys: string
  /** macOS override, only when it is NOT the plain Ctrl→Cmd / Alt→Option map. */
  mac?: string
  /** When it applies (a note in the sheet), e.g. "While a run is live". */
  when?: string
  category: ShortcutCategory
  /** Stop/Pause/Take over can be remapped but never removed (§12.7). */
  removable: boolean
  remappable: boolean
}

/** The chord to display for a shortcut on a platform (explicit `mac` wins over the auto-map). */
export function displayChord(def: ShortcutDef, platform: Platform = 'win'): string {
  if (platform === 'mac' && def.mac != null) return def.mac
  return formatChord(def.keys, platform)
}
/** The full keyboard shortcut map (§12.7). Chords are stored Windows-style; macOS is derived. */
export const SHORTCUT_MAP: readonly ShortcutDef[] = [
  // Global — work when SXCLAW is not the focused app.
  { id: 'global.summon', action: 'Summon SXCLAW and focus the Composer', keys: 'Ctrl+Space', mac: 'Option+Space', when: 'Always', category: 'global', removable: false, remappable: true },
  { id: 'global.pauseResume', action: 'Pause or resume the active run', keys: 'Ctrl+Shift+.', when: 'While a run is live', category: 'global', removable: false, remappable: true },
  { id: 'global.stop', action: 'Stop the active run', keys: 'Ctrl+.', when: 'While SXCLAW has custody (in app: always)', category: 'global', removable: false, remappable: true },
  { id: 'global.takeOver', action: 'Take over (pause and give the user control)', keys: 'Esc Esc', mac: 'Esc Esc', when: 'While SXCLAW has custody', category: 'global', removable: false, remappable: true },
  // Navigation.
  { id: 'nav.palette', action: 'Command Palette', keys: 'Ctrl+K', category: 'navigation', removable: false, remappable: true },
  { id: 'nav.goto', action: 'Go to (tasks and files)', keys: 'Ctrl+P', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.actions', action: 'Actions only', keys: 'Ctrl+Shift+P', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.screens', action: 'Go to a screen (Command … Models)', keys: 'Ctrl+1–9', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.settings', action: 'Settings', keys: 'Ctrl+,', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.workspaceSwitcher', action: 'Workspace Switcher', keys: 'Ctrl+Shift+W', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.switchWorkspace', action: 'Switch to workspace 1–8', keys: 'Ctrl+Shift+1–8', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.back', action: 'Back', keys: 'Alt+Left', mac: 'Cmd+[', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.forward', action: 'Forward', keys: 'Alt+Right', mac: 'Cmd+]', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.newTask', action: 'New task', keys: 'Ctrl+N', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.focusComposer', action: 'Focus the Composer', keys: 'Ctrl+L', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.needsYou', action: 'Jump to the next item that needs you', keys: 'Ctrl+J', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.notifications', action: 'Notification Center', keys: 'Ctrl+Shift+N', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.shortcutSheet', action: 'Shortcut sheet', keys: 'Ctrl+Shift+/', when: 'or ? with no input focused', category: 'navigation', removable: true, remappable: true },
  { id: 'nav.regions', action: 'Move between regions', keys: 'F6', when: 'Shift+F6 goes back', category: 'navigation', removable: false, remappable: false },
  // Layout & system.
  { id: 'layout.rail', action: 'Collapse or expand the Rail', keys: 'Ctrl+B', category: 'layout', removable: true, remappable: true },
  { id: 'layout.inspector', action: 'Toggle the Inspector', keys: 'Ctrl+Alt+I', category: 'layout', removable: true, remappable: true },
  { id: 'layout.focusMode', action: 'Focus mode (hide the Rail and Inspector)', keys: 'Ctrl+Shift+F', category: 'layout', removable: true, remappable: true },
  { id: 'layout.computerAccess', action: 'Computer access on or off', keys: 'Ctrl+Shift+X', category: 'layout', removable: true, remappable: true },
  { id: 'layout.zoomIn', action: 'Zoom the UI in', keys: 'Ctrl+=', category: 'layout', removable: true, remappable: true },
  { id: 'layout.zoomOut', action: 'Zoom the UI out', keys: 'Ctrl+-', category: 'layout', removable: true, remappable: true },
  { id: 'layout.zoomReset', action: 'Reset the UI zoom', keys: 'Ctrl+0', category: 'layout', removable: true, remappable: true },
  // Composer.
  { id: 'composer.launch', action: 'Launch', keys: 'Enter', when: 'Composer focused', category: 'composer', removable: false, remappable: false },
  { id: 'composer.launchBg', action: 'Launch in the background', keys: 'Ctrl+Enter', when: 'Composer focused', category: 'composer', removable: true, remappable: true },
  { id: 'composer.newline', action: 'New line', keys: 'Shift+Enter', when: 'Composer focused', category: 'composer', removable: false, remappable: false },
  { id: 'composer.mode', action: 'Set mode (Ask, Plan, Act, Autopilot)', keys: 'Alt+1–4', when: 'Composer focused', category: 'composer', removable: true, remappable: true },
  { id: 'composer.model', action: 'Model Selector', keys: 'Ctrl+M', when: 'Composer focused', category: 'composer', removable: true, remappable: true },
  { id: 'composer.addContext', action: 'Add context', keys: 'Ctrl+Shift+A', when: 'Composer focused', category: 'composer', removable: true, remappable: true },
  { id: 'composer.pickers', action: 'Context Picker, Skill Picker', keys: '@ /', when: 'Composer focused', category: 'composer', removable: false, remappable: false },
  { id: 'composer.recall', action: 'Recall the previous intent', keys: 'Up', when: 'Composer empty', category: 'composer', removable: true, remappable: true },
  { id: 'composer.cancelLaunch', action: 'Cancel a launch (within 3 s)', keys: 'Ctrl+Z', when: 'Just launched', category: 'composer', removable: true, remappable: true },
  // Runs & Mission Control.
  { id: 'runs.pauseResume', action: 'Pause or resume', keys: 'Space', when: 'Stage focused', category: 'runs', removable: false, remappable: true },
  { id: 'runs.handBack', action: 'Hand control back', keys: 'Ctrl+Enter', when: 'Stage focused', category: 'runs', removable: false, remappable: true },
  { id: 'runs.stepNav', action: 'Next and previous step', keys: 'J K', when: 'Stage focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.actionNav', action: 'Next and previous action', keys: 'Shift+J Shift+K', when: 'Stage focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.jumpLive', action: 'Jump to live', keys: 'L', when: 'Stage focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.followLive', action: 'Toggle Follow live', keys: 'F', when: 'Stage focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.surfaceView', action: 'Switch Live Surface view', keys: '1–5', when: 'Live Surface focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.steerBar', action: 'Focus the Steer Bar', keys: 'Ctrl+/', when: 'Stage focused', category: 'runs', removable: true, remappable: true },
  { id: 'runs.approve', action: 'Approve, Edit, Deny', keys: 'A E D', when: 'Approval Card focused', category: 'runs', removable: false, remappable: true },
  // Lists.
  { id: 'lists.move', action: 'Move', keys: 'J K', when: 'List focused', category: 'lists', removable: true, remappable: true },
  { id: 'lists.openPreview', action: 'Open, preview', keys: 'Enter Space', when: 'List focused', category: 'lists', removable: false, remappable: false },
  { id: 'lists.select', action: 'Select, select range, select all visible', keys: 'X Shift+X Ctrl+A', when: 'List focused', category: 'lists', removable: true, remappable: true },
  { id: 'lists.firstLast', action: 'First and last row', keys: 'Home End', when: 'List focused', category: 'lists', removable: true, remappable: true },
  { id: 'lists.rowActions', action: 'Archive, retry, re-run', keys: 'E Ctrl+R Ctrl+Shift+R', when: 'List focused', category: 'lists', removable: true, remappable: true },
  { id: 'lists.views', action: 'Previous, next, toggle view', keys: '[ ] V', when: 'List focused', category: 'lists', removable: true, remappable: true },
  { id: 'lists.filter', action: 'Filter, clear selection or filter', keys: 'Ctrl+F Esc', when: 'List focused', category: 'lists', removable: true, remappable: true },
  // Palette.
  { id: 'palette.move', action: 'Move', keys: 'Up Down', when: 'Palette open', category: 'palette', removable: false, remappable: false },
  { id: 'palette.open', action: 'Open the selected result', keys: 'Enter', when: 'Palette open', category: 'palette', removable: false, remappable: false },
  { id: 'palette.alternate', action: 'Alternate action', keys: 'Ctrl+Enter', when: 'Palette open', category: 'palette', removable: false, remappable: false },
  { id: 'palette.groupJump', action: 'Jump to previous and next group', keys: 'Ctrl+Up Ctrl+Down', when: 'Palette open', category: 'palette', removable: true, remappable: true },
  { id: 'palette.scope', action: 'Scope to type, remove scope', keys: 'Tab Backspace', when: 'Palette open', category: 'palette', removable: false, remappable: false },
  { id: 'palette.close', action: 'Close', keys: 'Esc', when: 'Palette open', category: 'palette', removable: false, remappable: false },
] as const
/** Look up a shortcut by id (bindings + command cross-refs resolve through this). */
export function shortcutById(id: string): ShortcutDef | undefined {
  return SHORTCUT_MAP.find((s) => s.id === id)
}

export interface ShortcutGroupView { category: ShortcutCategory; label: string; items: readonly ShortcutDef[] }

/** Group the map into the fixed category order (§12.7 / §12.8), dropping empty categories. */
export function shortcutsByCategory(map: readonly ShortcutDef[] = SHORTCUT_MAP): ShortcutGroupView[] {
  return SHORTCUT_CATEGORY_ORDER
    .map((category) => ({
      category,
      label: SHORTCUT_CATEGORY_LABEL[category],
      items: map.filter((s) => s.category === category),
    }))
    .filter((g) => g.items.length > 0)
}

/** Case-insensitive search across a shortcut's action, chord, and category label (§12.8 field). */
export function filterShortcuts(term: string, map: readonly ShortcutDef[] = SHORTCUT_MAP): ShortcutDef[] {
  const q = term.trim().toLowerCase()
  if (q === '') return [...map]
  return map.filter((s) =>
    s.action.toLowerCase().includes(q) ||
    s.keys.toLowerCase().includes(q) ||
    SHORTCUT_CATEGORY_LABEL[s.category].toLowerCase().includes(q))
}
/** The screens the palette jumps to and scopes shortcuts to (§12.7 Ctrl+1–9, §12.8 "On this screen"). */
export type PaletteScreen =
  | 'command' | 'tasks' | 'computer' | 'files' | 'context'
  | 'automations' | 'skills' | 'agents' | 'models' | 'settings' | 'run'

/** Which shortcut categories are relevant on each screen; drives the sheet's "On this screen" group. */
export const SCREEN_SHORTCUT_CATEGORIES: Record<PaletteScreen, readonly ShortcutCategory[]> = {
  command: ['composer', 'navigation'],
  run: ['runs', 'global'],
  computer: ['runs', 'navigation'],
  tasks: ['lists', 'navigation'],
  files: ['lists', 'navigation'],
  context: ['lists', 'navigation'],
  automations: ['lists', 'navigation'],
  skills: ['lists', 'navigation'],
  agents: ['lists', 'navigation'],
  models: ['lists', 'navigation'],
  settings: ['navigation'],
}

/** The shortcuts to surface first for a screen (§12.8), preserving map order. */
export function shortcutsForScreen(screen: PaletteScreen, map: readonly ShortcutDef[] = SHORTCUT_MAP): ShortcutDef[] {
  const cats = SCREEN_SHORTCUT_CATEGORIES[screen] ?? []
  return map.filter((s) => cats.includes(s.category))
}
/** Live-context keys the palette can boost on (§12.3): a run is live, a list is focused, etc. */
export type PaletteContext = 'run-live' | 'run-custody' | 'list-focused' | 'composer-focused'

/** An Action command (§12.2 'action' results): runnable, cross-referenced to a shortcut when one exists. */
export type CommandSection = 'navigate' | 'run' | 'compose' | 'layout' | 'workspace' | 'system'
export const COMMAND_SECTION_ORDER: readonly CommandSection[] = [
  'navigate', 'run', 'compose', 'layout', 'workspace', 'system',
]
export const COMMAND_SECTION_LABEL: Record<CommandSection, string> = {
  navigate: 'Navigate', run: 'Run control', compose: 'Compose',
  layout: 'Layout', workspace: 'Workspaces', system: 'System',
}
export interface CommandDef {
  id: string
  /** Palette label. */
  title: string
  section: CommandSection
  /** lucide-react icon name (resolved by the palette renderer). */
  glyph: string
  /** Cross-ref into SHORTCUT_MAP; the palette shows this command's chord. */
  shortcutId?: string
  /** True when running it opens a submenu / needs a target (model, workspace, mode). */
  hasOptions?: boolean
  /** Extra search terms beyond the title. */
  keywords?: readonly string[]
  /** Context key that boosts this command's rank when active (§12.3 context boost). */
  boostOn?: PaletteContext
}
/** The Action command registry (§12.2). One entry per runnable command; ids are stable. */
export const COMMAND_REGISTRY: readonly CommandDef[] = [
  // Navigate — Ctrl+1–9 land on these screens.
  { id: 'go.command', title: 'Go to Command', section: 'navigate', glyph: 'terminal', keywords: ['home', 'composer', 'launch'] },
  { id: 'go.tasks', title: 'Go to Tasks', section: 'navigate', glyph: 'list-checks', keywords: ['runs', 'history'] },
  { id: 'go.computer', title: 'Go to Computer', section: 'navigate', glyph: 'monitor', keywords: ['desktop', 'access'] },
  { id: 'go.files', title: 'Go to Files', section: 'navigate', glyph: 'folder', keywords: ['workspace', 'tree'] },
  { id: 'go.context', title: 'Go to Context', section: 'navigate', glyph: 'layers', keywords: ['memory', 'sources'] },
  { id: 'go.automations', title: 'Go to Automations', section: 'navigate', glyph: 'workflow', keywords: ['schedule', 'triggers'] },
  { id: 'go.skills', title: 'Go to Skills', section: 'navigate', glyph: 'sparkles', keywords: ['tools'] },
  { id: 'go.agents', title: 'Go to Agents', section: 'navigate', glyph: 'bot', keywords: ['fleet'] },
  { id: 'go.models', title: 'Go to Models', section: 'navigate', glyph: 'cpu', keywords: ['llm'] },
  { id: 'go.settings', title: 'Go to Settings', section: 'navigate', glyph: 'settings', shortcutId: 'nav.settings', keywords: ['preferences', 'config'] },
  // Run control — boosted while a run is live (§12.3).
  { id: 'run.new', title: 'New task', section: 'run', glyph: 'plus', shortcutId: 'nav.newTask', keywords: ['create', 'start'] },
  { id: 'run.pauseResume', title: 'Pause or resume the run', section: 'run', glyph: 'pause', shortcutId: 'global.pauseResume', boostOn: 'run-live' },
  { id: 'run.stop', title: 'Stop the run', section: 'run', glyph: 'square', shortcutId: 'global.stop', boostOn: 'run-live' },
  { id: 'run.takeOver', title: 'Take over', section: 'run', glyph: 'hand', shortcutId: 'global.takeOver', boostOn: 'run-custody' },
  { id: 'run.handBack', title: 'Hand control back', section: 'run', glyph: 'reply', shortcutId: 'runs.handBack', boostOn: 'run-custody' },
  // Compose.
  { id: 'compose.model', title: 'Switch model…', section: 'compose', glyph: 'cpu', shortcutId: 'composer.model', hasOptions: true, boostOn: 'composer-focused' },
  { id: 'compose.mode', title: 'Set mode…', section: 'compose', glyph: 'sliders-horizontal', shortcutId: 'composer.mode', hasOptions: true, boostOn: 'composer-focused' },
  { id: 'compose.addContext', title: 'Add context…', section: 'compose', glyph: 'paperclip', shortcutId: 'composer.addContext', hasOptions: true, boostOn: 'composer-focused' },
  // Layout.
  { id: 'layout.rail', title: 'Toggle the Rail', section: 'layout', glyph: 'panel-left', shortcutId: 'layout.rail' },
  { id: 'layout.inspector', title: 'Toggle the Inspector', section: 'layout', glyph: 'panel-right', shortcutId: 'layout.inspector' },
  { id: 'layout.focusMode', title: 'Focus mode', section: 'layout', glyph: 'maximize', shortcutId: 'layout.focusMode' },
  { id: 'layout.computerAccess', title: 'Computer access on or off', section: 'layout', glyph: 'monitor-dot', shortcutId: 'layout.computerAccess' },
  { id: 'layout.zoomIn', title: 'Zoom in', section: 'layout', glyph: 'zoom-in', shortcutId: 'layout.zoomIn' },
  { id: 'layout.zoomOut', title: 'Zoom out', section: 'layout', glyph: 'zoom-out', shortcutId: 'layout.zoomOut' },
  { id: 'layout.zoomReset', title: 'Reset zoom', section: 'layout', glyph: 'scan', shortcutId: 'layout.zoomReset' },
  // Workspaces.
  { id: 'workspace.switcher', title: 'Switch workspace…', section: 'workspace', glyph: 'grid-2x2', shortcutId: 'nav.workspaceSwitcher', hasOptions: true },
  { id: 'workspace.new', title: 'New workspace', section: 'workspace', glyph: 'folder-plus' },
  // System.
  { id: 'system.notifications', title: 'Notification Center', section: 'system', glyph: 'bell', shortcutId: 'nav.notifications' },
  { id: 'system.shortcutSheet', title: 'Keyboard shortcuts', section: 'system', glyph: 'keyboard', shortcutId: 'nav.shortcutSheet', keywords: ['cheatsheet', 'keys'] },
  { id: 'system.checkUpdates', title: 'Check for updates', section: 'system', glyph: 'refresh-cw', keywords: ['version', 'upgrade'] },
] as const
/** Resolve the chord to show for a command (via its shortcutId), or null when it has none. */
export function commandChord(cmd: CommandDef, platform: Platform = 'win'): string | null {
  if (cmd.shortcutId == null) return null
  const def = shortcutById(cmd.shortcutId)
  return def ? displayChord(def, platform) : null
}

/** Look up a command by id. */
export function commandById(id: string): CommandDef | undefined {
  return COMMAND_REGISTRY.find((c) => c.id === id)
}

export interface CommandSectionView { section: CommandSection; label: string; items: readonly CommandDef[] }

/** Group the registry into the fixed section order, dropping empty sections. */
export function commandsBySection(cmds: readonly CommandDef[] = COMMAND_REGISTRY): CommandSectionView[] {
  return COMMAND_SECTION_ORDER
    .map((section) => ({
      section,
      label: COMMAND_SECTION_LABEL[section],
      items: cmds.filter((c) => c.section === section),
    }))
    .filter((g) => g.items.length > 0)
}

/** The commands boosted for a live context (§12.3), matched by their boostOn key. */
export function commandsBoostedBy(context: PaletteContext, cmds: readonly CommandDef[] = COMMAND_REGISTRY): CommandDef[] {
  return cmds.filter((c) => c.boostOn === context)
}
