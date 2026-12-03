// Pure model for the Skills screen (PRD §11.5): agent abilities shown as modules seated in
// sockets, organised by Capability Class — never app-store cards. No React, no DOM, and no
// Date.now / Math.random (screens pass nowMs in) so every function is deterministic and unit
// -testable. Consumed by CapabilityRow, ClassIndex, SkillsScreen, and SkillAuthoring.

// ---- Capability Classes (§11.5; fixed list, a skill belongs to exactly one) ----
export type CapabilityClass =
  | 'files' | 'documents' | 'spreadsheets' | 'browser' | 'email' | 'calendar'
  | 'code' | 'system' | 'media' | 'data' | 'integrations' | 'custom'

export const CAPABILITY_CLASS_ORDER: readonly CapabilityClass[] = [
  'files', 'documents', 'spreadsheets', 'browser', 'email', 'calendar',
  'code', 'system', 'media', 'data', 'integrations', 'custom',
] as const

export const CAPABILITY_CLASS_LABEL: Record<CapabilityClass, string> = {
  files: 'Files', documents: 'Documents', spreadsheets: 'Spreadsheets', browser: 'Browser',
  email: 'Email and messaging', calendar: 'Calendar', code: 'Code and terminal',
  system: 'System and apps', media: 'Media', data: 'Data and analysis',
  integrations: 'Integrations', custom: 'Custom',
}

// ---- Toolbar tabs (§11.5) ----
export type SkillTab = 'installed' | 'available' | 'updates'
export const SKILL_TABS: readonly SkillTab[] = ['installed', 'available', 'updates'] as const
export const SKILL_TAB_LABEL: Record<SkillTab, string> = {
  installed: 'Installed', available: 'Available', updates: 'Updates',
}

// ---- Permissions: marks on the row + plain-language tooltips (§11.5) ----
export type SkillPermission = 'read-files' | 'write-files' | 'network' | 'computer-control' | 'sends-messages'
export const SKILL_PERMISSION_ORDER: readonly SkillPermission[] = [
  'read-files', 'write-files', 'network', 'computer-control', 'sends-messages',
] as const
export const SKILL_PERMISSION_LABEL: Record<SkillPermission, string> = {
  'read-files': 'Reads files', 'write-files': 'Writes files', 'network': 'Network',
  'computer-control': 'Computer control', 'sends-messages': 'Sends messages',
}
export const SKILL_PERMISSION_TOOLTIP: Record<SkillPermission, string> = {
  'read-files': 'Can read files you point it at.',
  'write-files': 'Can create and change files in folders you allow.',
  'network': 'Can connect to the internet.',
  'computer-control': 'Can control apps and windows on this computer.',
  'sends-messages': 'Can send messages and emails on your behalf.',
}
// ---- Source & residency (§11.5: no coloured badges, plain labels) ----
export type SkillSource = 'built-in' | 'verified' | 'community' | 'yours'
export const SKILL_SOURCE_ORDER: readonly SkillSource[] = ['built-in', 'verified', 'community', 'yours'] as const
export const SKILL_SOURCE_LABEL: Record<SkillSource, string> = {
  'built-in': 'Built-in', verified: 'Verified', community: 'Community', yours: 'Yours',
}

export type SkillResidency = 'on-device' | 'cloud'
export const SKILL_RESIDENCY_LABEL: Record<SkillResidency, string> = {
  'on-device': 'Runs on-device', cloud: 'Uses cloud',
}
/** Map a skill's residency to the aperture ResidencyGlyph kind (§3.7). */
export function skillResidencyGlyph(r: SkillResidency): 'local' | 'cloud' {
  return r === 'on-device' ? 'local' : 'cloud'
}

// ---- A skill module (manifest surface the UI reads) ----
export interface Skill {
  id: string
  name: string
  version: string
  className: CapabilityClass
  description: string
  slashCommand: string
  permissions: readonly SkillPermission[]
  residency: SkillResidency
  source: SkillSource
  publisher: string
  verified: boolean
  installed: boolean
  /** Enabled in the current workspace (drives the Power Rail + Toggle). */
  enabledHere: boolean
  runsLast30Days: number
  /** Epoch ms of last run; omitted when never run (drives Recently used + Usage). */
  lastUsedMs?: number
  updateAvailable?: boolean
  /** Plain-language note when an update requests a new permission, e.g. "network access to api.example.com". */
  wantsNewPermission?: string
  /** Startup load failure → red Power Rail tick + "Failed to load". */
  failedToLoad?: boolean
  medianDurationMs?: number
  failureRatePct?: number
  /** Network destinations by domain, shown in the Permission Review modal. */
  networkDomains?: readonly string[]
}
// ---- Power Rail (§13.25): three vertical ticks encode install/enable state ----
export type PowerTick = 'ready' | 'dim' | 'off' | 'failed'
/** Bottom-to-top tick states. All ready when enabled; one dim when installed-but-disabled;
 *  none when not installed; a single red 'failed' tick on startup load failure. */
export function powerRailTicks(skill: Skill): [PowerTick, PowerTick, PowerTick] {
  if (skill.failedToLoad) return ['failed', 'off', 'off']
  if (!skill.installed) return ['off', 'off', 'off']
  if (skill.enabledHere) return ['ready', 'ready', 'ready']
  return ['dim', 'off', 'off']
}
export function powerRailLitCount(skill: Skill): 0 | 1 | 3 {
  if (skill.failedToLoad) return 1
  if (!skill.installed) return 0
  return skill.enabledHere ? 3 : 1
}

// ---- Row control: a workspace Toggle, an Install button, or an Update button ----
export type SkillControlKind = 'toggle' | 'install' | 'update'
export function skillControlKind(skill: Skill, tab: SkillTab): SkillControlKind {
  if (tab === 'available' && !skill.installed) return 'install'
  if (tab === 'updates' && skill.updateAvailable) return 'update'
  return 'toggle'
}

// ---- Accessible names (§11.5 pt15: toggle name includes skill + workspace) ----
export function toggleAccessibleName(skill: Skill, workspaceName: string): string {
  return `Enable ${skill.name} in ${workspaceName}`
}
export function skillRowAccessibleName(skill: Skill): string {
  const state = skill.failedToLoad ? 'failed to load'
    : !skill.installed ? 'not installed'
      : skill.enabledHere ? 'enabled' : 'installed, disabled'
  return `${skill.name}, ${CAPABILITY_CLASS_LABEL[skill.className]}, ${state}`
}

// ---- Formatting ----
export function skillVersionLabel(version: string): string { return `v${version}` }
export function usageLabel(runs: number): string {
  return `${runs} ${runs === 1 ? 'run' : 'runs'} in 30 days`
}
export function slashCommandLabel(cmd: string): string {
  const trimmed = cmd.trim()
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}
// ---- Permission marks (row) + review items (install modal) ----
export function permissionMarks(skill: Skill): SkillPermission[] {
  return SKILL_PERMISSION_ORDER.filter((p) => skill.permissions.includes(p))
}
export interface PermissionReviewItem { permission: SkillPermission; label: string; tooltip: string }
export function permissionReviewItems(skill: Skill): PermissionReviewItem[] {
  return permissionMarks(skill).map((p) => ({ permission: p, label: SKILL_PERMISSION_LABEL[p], tooltip: SKILL_PERMISSION_TOOLTIP[p] }))
}

// ---- Filters (§11.5 toolbar) ----
export interface SkillFilters {
  /** Skill must carry ALL selected permissions. */
  permissions: readonly SkillPermission[]
  /** Skill source must be one of the selected (OR). */
  sources: readonly SkillSource[]
  residency: SkillResidency | null
  /** "Enabled in this workspace". */
  enabledOnly: boolean
}
export const EMPTY_SKILL_FILTERS: SkillFilters = { permissions: [], sources: [], residency: null, enabledOnly: false }
export function hasActiveFilters(f: SkillFilters): boolean {
  return f.permissions.length > 0 || f.sources.length > 0 || f.residency !== null || f.enabledOnly
}

// ---- Fuzzy search over name / description / command (search-worker parity) ----
function subsequenceMatch(hay: string, needle: string): boolean {
  let i = 0
  for (const ch of hay) {
    if (ch === needle[i]) i += 1
    if (i === needle.length) return true
  }
  return i === needle.length
}
export function matchesSkillQuery(skill: Skill, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const cmd = slashCommandLabel(skill.slashCommand).toLowerCase()
  const hay = `${skill.name} ${skill.description} ${cmd}`.toLowerCase()
  if (hay.includes(q)) return true
  return subsequenceMatch(skill.name.toLowerCase(), q) || subsequenceMatch(cmd, q)
}

// ---- Tab membership ----
export function skillInTab(skill: Skill, tab: SkillTab): boolean {
  switch (tab) {
    case 'installed': return skill.installed
    case 'available': return !skill.installed
    case 'updates': return skill.installed && skill.updateAvailable === true
  }
}
export function filterSkills(
  skills: readonly Skill[], tab: SkillTab, query: string, filters: SkillFilters,
): Skill[] {
  return skills.filter((s) =>
    skillInTab(s, tab) &&
    matchesSkillQuery(s, query) &&
    (filters.permissions.length === 0 || filters.permissions.every((p) => s.permissions.includes(p))) &&
    (filters.sources.length === 0 || filters.sources.includes(s.source)) &&
    (filters.residency === null || s.residency === filters.residency) &&
    (!filters.enabledOnly || s.enabledHere),
  )
}

// ---- Grouping: sticky class headers + a "Recently used" group of 5 above the first class ----
export const RECENTLY_USED_LIMIT = 5
export interface SkillGroup {
  key: string
  label: string
  /** null for the synthetic "Recently used" group. */
  className: CapabilityClass | null
  skills: Skill[]
}
export function recentlyUsedSkills(skills: readonly Skill[], limit = RECENTLY_USED_LIMIT): Skill[] {
  return skills
    .filter((s) => s.installed && typeof s.lastUsedMs === 'number')
    .slice()
    .sort((a, b) => (b.lastUsedMs ?? 0) - (a.lastUsedMs ?? 0) || a.name.localeCompare(b.name))
    .slice(0, limit)
}
export function groupSkillsByClass(skills: readonly Skill[], opts?: { includeRecent?: boolean }): SkillGroup[] {
  const groups: SkillGroup[] = []
  if (opts?.includeRecent) {
    const recent = recentlyUsedSkills(skills)
    if (recent.length > 0) groups.push({ key: 'recent', label: 'Recently used', className: null, skills: recent })
  }
  for (const cls of CAPABILITY_CLASS_ORDER) {
    const inClass = skills.filter((s) => s.className === cls).slice().sort((a, b) => a.name.localeCompare(b.name))
    if (inClass.length > 0) groups.push({ key: cls, label: CAPABILITY_CLASS_LABEL[cls], className: cls, skills: inClass })
  }
  return groups
}

// ---- Class Index (§11.5 left rail): one 30px row per class with an "enabled/installed" count ----
export interface ClassIndexEntry {
  className: CapabilityClass
  label: string
  enabled: number
  installed: number
  countLabel: string
}
export function enabledOfInstalledLabel(enabled: number, installed: number): string {
  return `${enabled}/${installed}`
}
export function classIndexEntries(skills: readonly Skill[]): ClassIndexEntry[] {
  const entries: ClassIndexEntry[] = []
  for (const cls of CAPABILITY_CLASS_ORDER) {
    const inClass = skills.filter((s) => s.className === cls && s.installed)
    if (inClass.length === 0) continue
    const enabled = inClass.filter((s) => s.enabledHere).length
    entries.push({
      className: cls, label: CAPABILITY_CLASS_LABEL[cls],
      enabled, installed: inClass.length, countLabel: enabledOfInstalledLabel(enabled, inClass.length),
    })
  }
  return entries
}

// ---- Updates tab badge + new-permission note ----
export function updatesCount(skills: readonly Skill[]): number {
  return skills.filter((s) => s.installed && s.updateAvailable === true).length
}
export function updatePermissionNote(skill: Skill): string | null {
  return skill.wantsNewPermission ? `Wants a new permission: ${skill.wantsNewPermission}` : null
}

// ---- Install flow (§11.5): three-phase tick bar, then seating ----
export type InstallPhase = 'downloading' | 'verifying' | 'unpacking'
export const INSTALL_PHASES: readonly InstallPhase[] = ['downloading', 'verifying', 'unpacking'] as const
export const INSTALL_PHASE_LABEL: Record<InstallPhase, string> = {
  downloading: 'Downloading', verifying: 'Verifying signature', unpacking: 'Unpacking',
}
/** Completed-phase count (0..3) for the install tick bar. */
export function installProgress(phaseIndex: number): number {
  return Math.max(0, Math.min(INSTALL_PHASES.length, phaseIndex))
}

// ---- Error copy (§11.5) ----
export const SKILL_ERROR_INVALID_SIGNATURE =
  "This skill's signature doesn't match its publisher. It was not installed."
export const SKILL_ERROR_FAILED_TO_LOAD = 'Failed to load'

// ---- Skill detail Inspector tabs (§11.5) ----
export type SkillInspectorTab = 'about' | 'permissions' | 'settings' | 'usage'
export const SKILL_INSPECTOR_TABS: readonly SkillInspectorTab[] = ['about', 'permissions', 'settings', 'usage'] as const
export const SKILL_INSPECTOR_TAB_LABEL: Record<SkillInspectorTab, string> = {
  about: 'About', permissions: 'Permissions', settings: 'Settings', usage: 'Usage',
}
// ---- Empty-state copy (§11.5) ----
export const SKILLS_EMPTY_UPDATES = 'All skills are up to date.'
export const SKILLS_EMPTY_CUSTOM = 'Skills you create appear here.'
export const SKILLS_EMPTY_NO_MATCH = 'No skills match. Try another class or clear filters.'
export interface SkillsEmptyCopy { title: string; description: string; showNewSkill: boolean }
export function skillsEmptyCopy(tab: SkillTab, hasFilters: boolean): SkillsEmptyCopy {
  if (hasFilters) return { title: 'No matches', description: SKILLS_EMPTY_NO_MATCH, showNewSkill: false }
  if (tab === 'updates') return { title: 'Up to date', description: SKILLS_EMPTY_UPDATES, showNewSkill: false }
  if (tab === 'available') return { title: 'Nothing to install', description: 'Every available skill is already installed.', showNewSkill: false }
  return { title: 'No skills yet', description: SKILLS_EMPTY_CUSTOM, showNewSkill: true }
}

// ---- Layout + responsive breakpoints (§11.5) ----
export const CLASS_INDEX_WIDTH = 200
export const SKILL_INSPECTOR_WIDTH = 340
export const PERMISSION_REVIEW_MODAL_WIDTH = 520
export const AUTHORING_TEST_PANEL_WIDTH = 360
export const SKILLS_COMPACT_BELOW = 1280      // Class Index → toolbar dropdown; Usage hides
export const SKILLS_USAGE_HIDE_BELOW = 1440   // Usage column hides
export const SKILLS_TEST_ALWAYS_VISIBLE_AT = 1920

// ---- Seating microinteraction (§11.5); reduced motion → instant ----
export const SEAT_GLYPH_SLIDE_PX = 3          // class glyph x −3 → 0 (spring.snappy)
export const SEAT_TICK_STAGGER_ON_MS = 40     // rail lights bottom → top, 40 ms apart
export const SEAT_TICK_FADE_MS = 80
export const SEAT_SOCKET_BORDER_MS = 320      // line.strong → line.default
export const SEAT_TICK_STAGGER_OFF_MS = 30    // on-disable ticks out top → bottom

// ---- Keyboard map (§11.5) ----
export const SKILLS_SHORTCUTS: Record<string, string> = {
  open: 'Ctrl+7', move: 'J / K', openDetail: 'Enter', toggle: 'Space',
  insertCommand: 'Ctrl+Enter', filter: 'Ctrl+F', jumpClass: 'Alt+Up / Alt+Down',
}
// ---- Authoring (§11.5: /skills/new and /skills/:skillId for Yours) ----
export type ParamType = 'string' | 'number' | 'boolean' | 'enum'
export const PARAM_TYPES: readonly ParamType[] = ['string', 'number', 'boolean', 'enum'] as const
export const PARAM_TYPE_LABEL: Record<ParamType, string> = {
  string: 'Text', number: 'Number', boolean: 'Yes / no', enum: 'Choice',
}
export interface ParameterDraft {
  id: string
  name: string
  type: ParamType
  required: boolean
  defaultValue: string
}
export function newParameterDraft(id: string): ParameterDraft {
  return { id, name: '', type: 'string', required: false, defaultValue: '' }
}
export interface SkillDraft {
  name: string
  slashCommand: string
  className: CapabilityClass
  description: string
  instructions: string
  parameters: ParameterDraft[]
  permissions: SkillPermission[]
  tools: string[]
}
export function newSkillDraft(): SkillDraft {
  return {
    name: '', slashCommand: '', className: 'custom', description: '', instructions: '',
    parameters: [], permissions: [], tools: [],
  }
}
export function canSaveSkill(d: SkillDraft): boolean {
  return d.name.trim().length > 0 && d.slashCommand.trim().length > 0 && d.instructions.trim().length > 0
}
/** A skill that writes files runs its test against a sandbox folder (§11.5 Test panel). */
export function skillWritesFiles(d: SkillDraft): boolean {
  return d.permissions.includes('write-files')
}
export type SkillTestMode = 'ask' | 'sandbox'
export function defaultTestMode(d: SkillDraft): SkillTestMode {
  return skillWritesFiles(d) ? 'sandbox' : 'ask'
}

// ---- Keyboard + selection (§11.5 pt6/pt9/pt14) ----
// Resolver mirrors the sibling screen models (modelsModel.matchShortcut,
// agentsModel.matchAgentShortcut, automationsModel.matchAutomationShortcut). Returns a
// discriminated action id — never a localized string — so the .tsx layer owns the wording
// via SKILLS_SHORTCUTS, and this increment adds no new user-facing string. Alt+Up / Alt+Down
// jump between classes (§11.5 pt14); Ctrl+Enter inserts the command; Space toggles (pt9).
export type SkillsShortcut =
  | 'open' | 'down' | 'up' | 'open-detail' | 'toggle'
  | 'insert-command' | 'filter' | 'jump-class-up' | 'jump-class-down'
export function matchSkillsShortcut(key: string, ctrlOrMeta: boolean, alt = false): SkillsShortcut | null {
  if (alt && !ctrlOrMeta) {
    if (key === 'ArrowUp') return 'jump-class-up'
    if (key === 'ArrowDown') return 'jump-class-down'
    return null
  }
  if (ctrlOrMeta) {
    if (key === '7') return 'open'
    if (key === 'Enter') return 'insert-command'
    if (key === 'f' || key === 'F') return 'filter'
    return null
  }
  if (key === 'j' || key === 'J' || key === 'ArrowDown') return 'down'
  if (key === 'k' || key === 'K' || key === 'ArrowUp') return 'up'
  if (key === 'Enter') return 'open-detail'
  if (key === ' ' || key === 'Spacebar' || key === 'Space') return 'toggle'
  return null
}

/** Flat skill-id order for J / K navigation: the canonical class-grouped order (name-sorted
 *  within each populated class). The synthetic "Recently used" group is a display shortcut,
 *  so selection tracks the distinct class order rather than duplicating rows. */
export function flatSkillOrder(skills: readonly Skill[]): string[] {
  return groupSkillsByClass(skills).flatMap((g) => g.skills.map((s) => s.id))
}
/** J / K move, clamped; from null lands on the first (down) or last (up) row. */
export function moveSkillSelection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null
  if (current === null) return dir === 1 ? order[0]! : order[order.length - 1]!
  const i = order.indexOf(current)
  if (i === -1) return dir === 1 ? order[0]! : order[order.length - 1]!
  const next = Math.max(0, Math.min(order.length - 1, i + dir))
  return order[next]!
}
/** Alt+Up / Alt+Down: jump to the first skill of the previous/next populated class.
 *  Clamped at the ends; from an unknown selection lands on the first (down) or last (up) class. */
export function jumpToClass(skills: readonly Skill[], current: string | null, dir: 1 | -1): string | null {
  const groups = groupSkillsByClass(skills)
  if (groups.length === 0) return null
  const gi = current === null ? -1 : groups.findIndex((g) => g.skills.some((s) => s.id === current))
  if (gi === -1) return (dir === 1 ? groups[0] : groups[groups.length - 1])!.skills[0]?.id ?? null
  const target = gi + dir
  if (target < 0 || target >= groups.length) return null
  return groups[target]!.skills[0]?.id ?? null
}
/** Shift+click range (§11.5 pt6): the ids between the anchor and the clicked row, inclusive,
 *  in visual order — the caller applies the anchor's resulting on/off state to all of them. */
export function skillRangeIds(order: readonly string[], anchorId: string, clickedId: string): string[] {
  const b = order.indexOf(clickedId)
  if (b === -1) return []
  const a = order.indexOf(anchorId)
  if (a === -1) return [clickedId]
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return order.slice(lo, hi + 1)
}







