// Pure model for the Agents screen (PRD §11.7): an Agent Profile is a saved, versioned
// configuration — identity, instructions, defaults (mode/model/computer scope), capability
// classes as tri-state selections over their skills, behaviour limits, and output rules. No
// React, no DOM, and no Date.now / Math.random (screens pass ids/now in), so every function is
// deterministic and unit-testable. Consumed by AgentRow, AgentProfileEditor, AgentTestPanel,
// and AgentsScreen. Reuses the Mode model (§13.7) and Capability Classes (§11.5).
import type { Mode } from '../command/modeModel'
import { MODE_DEFS } from '../command/modeModel'
import type { CapabilityClass } from '../skills/skillsModel'
import { CAPABILITY_CLASS_ORDER, CAPABILITY_CLASS_LABEL } from '../skills/skillsModel'
// Re-exported so agents consumers (editor, screen) can import the class type from one place.
export type { CapabilityClass } from '../skills/skillsModel'

// ---- Behaviour enums (§11.7 Behaviour) ----
export type AskWhenUnsure = 'rarely' | 'sometimes' | 'often'
export const ASK_WHEN_ORDER: readonly AskWhenUnsure[] = ['rarely', 'sometimes', 'often'] as const
export const ASK_WHEN_LABEL: Record<AskWhenUnsure, string> = {
  rarely: 'Rarely', sometimes: 'Sometimes', often: 'Often',
}

/** Computer access scope (§11.7 Defaults): Researcher has none, Operator has control. */
export type ComputerScope = 'none' | 'view' | 'control'
export const COMPUTER_SCOPE_ORDER: readonly ComputerScope[] = ['none', 'view', 'control'] as const
export const COMPUTER_SCOPE_LABEL: Record<ComputerScope, string> = {
  none: 'No computer control', view: 'View screen only', control: 'Full computer control',
}

// ---- Defaults (§11.7 point 5) ----
export const DEFAULT_MAX_STEPS = 40
export const DEFAULT_MAX_RUN_MINUTES = 30
export const DEFAULT_SPEND_CAP_USD = 1.0
export const MAX_MARK_LETTERS = 2

// ---- A capability skill in the catalog (a class expands to its skills; §11.7 point 5) ----
export interface CapabilitySkill {
  id: string
  name: string
  className: CapabilityClass
}

// ---- The profile document (§11.7 point 18: versioned JSON) ----
export interface AgentProfile {
  id: string
  name: string
  description: string
  mark: string               // up to 2 letters shown in the 24 px profile square
  instructions: string       // markdown
  defaultMode: Mode
  modelId: string | null     // Model Selector; null → workspace default
  computerScope: ComputerScope
  allowedSkillIds: readonly string[]
  askWhenUnsure: AskWhenUnsure
  maxSteps: number
  maxRunMinutes: number
  spendCapUsd: number | null // null → "No cap"
  alwaysShowPlan: boolean
  outputFolder: string
  fileNamingPattern: string
  builtIn: boolean           // built-ins are read-only; duplicate to edit
  version: number
}
// @APPEND-AGENTS-1

// ---- Skill catalog (§11.7: each capability class expands to its skills) ----
// A deterministic UI stand-in for the installed-skills registry; screens may pass their own.
export const AGENT_SKILL_CATALOG: readonly CapabilitySkill[] = [
  { id: 'files.read', name: 'Read files', className: 'files' },
  { id: 'files.write', name: 'Write files', className: 'files' },
  { id: 'files.organise', name: 'Organise folders', className: 'files' },
  { id: 'documents.read', name: 'Read documents', className: 'documents' },
  { id: 'documents.summarise', name: 'Summarise documents', className: 'documents' },
  { id: 'documents.draft', name: 'Draft documents', className: 'documents' },
  { id: 'spreadsheets.read', name: 'Read spreadsheets', className: 'spreadsheets' },
  { id: 'spreadsheets.edit', name: 'Edit spreadsheets', className: 'spreadsheets' },
  { id: 'browser.search', name: 'Search the web', className: 'browser' },
  { id: 'browser.read', name: 'Read web pages', className: 'browser' },
  { id: 'browser.fill', name: 'Fill web forms', className: 'browser' },
  { id: 'email.read', name: 'Read email', className: 'email' },
  { id: 'email.send', name: 'Send email', className: 'email' },
  { id: 'calendar.read', name: 'Read calendar', className: 'calendar' },
  { id: 'calendar.schedule', name: 'Schedule events', className: 'calendar' },
  { id: 'code.edit', name: 'Edit code', className: 'code' },
  { id: 'code.terminal', name: 'Run terminal commands', className: 'code' },
  { id: 'system.apps', name: 'Control apps', className: 'system' },
  { id: 'system.click', name: 'Click and type', className: 'system' },
  { id: 'media.view', name: 'View images', className: 'media' },
  { id: 'media.edit', name: 'Edit media', className: 'media' },
  { id: 'data.analyse', name: 'Analyse data', className: 'data' },
  { id: 'data.chart', name: 'Chart data', className: 'data' },
  { id: 'integrations.call', name: 'Call integrations', className: 'integrations' },
]

/** The catalog skill ids belonging to one class, in catalog order. */
export function skillsInClass(
  className: CapabilityClass, catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): CapabilitySkill[] {
  return catalog.filter((s) => s.className === className)
}

/** The classes that actually have skills in the catalog, in fixed class order (§11.5). */
export function populatedClasses(
  catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): CapabilityClass[] {
  return CAPABILITY_CLASS_ORDER.filter((c) => catalog.some((s) => s.className === c))
}
// @APPEND-AGENTS-2

/** All catalog skill ids across the given classes — used to seed a profile's allowed set. */
export function allSkillIdsForClasses(
  classes: readonly CapabilityClass[], catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): string[] {
  return catalog.filter((s) => classes.includes(s.className)).map((s) => s.id)
}

// ---- Built-in profiles (§11.7: read-only, duplicate to edit) ----
// General is the default; the other three scope capabilities and computer access per the PRD.
export const BUILTIN_PROFILES: readonly AgentProfile[] = [
  {
    id: 'builtin.general', name: 'General', builtIn: true, version: 1,
    description: 'A balanced assistant for everyday tasks.',
    mark: 'GE', instructions: 'You are a careful, helpful assistant. Ask before doing anything irreversible.',
    defaultMode: 'act', modelId: null, computerScope: 'none',
    allowedSkillIds: allSkillIdsForClasses(['files', 'documents', 'browser', 'data']),
    askWhenUnsure: 'sometimes', maxSteps: DEFAULT_MAX_STEPS, maxRunMinutes: DEFAULT_MAX_RUN_MINUTES,
    spendCapUsd: DEFAULT_SPEND_CAP_USD, alwaysShowPlan: false,
    outputFolder: 'Outputs', fileNamingPattern: '{date}-{title}',
  },
  {
    id: 'builtin.researcher', name: 'Researcher', builtIn: true, version: 1,
    description: 'Reads and gathers; never touches your mouse or keyboard.',
    mark: 'RE', instructions: 'You research thoroughly using the browser and documents. You never control the computer.',
    defaultMode: 'act', modelId: null, computerScope: 'none',
    allowedSkillIds: allSkillIdsForClasses(['browser', 'documents', 'data']),
    askWhenUnsure: 'often', maxSteps: DEFAULT_MAX_STEPS, maxRunMinutes: DEFAULT_MAX_RUN_MINUTES,
    spendCapUsd: DEFAULT_SPEND_CAP_USD, alwaysShowPlan: false,
    outputFolder: 'Research', fileNamingPattern: '{date}-{title}',
  },
  {
    id: 'builtin.operator', name: 'Operator', builtIn: true, version: 1,
    description: 'Drives apps and fills forms with computer control.',
    mark: 'OP', instructions: 'You operate the computer to complete tasks in apps, asking before sensitive actions.',
    defaultMode: 'act', modelId: null, computerScope: 'control',
    allowedSkillIds: allSkillIdsForClasses(['system', 'browser', 'files']),
    askWhenUnsure: 'sometimes', maxSteps: DEFAULT_MAX_STEPS, maxRunMinutes: DEFAULT_MAX_RUN_MINUTES,
    spendCapUsd: DEFAULT_SPEND_CAP_USD, alwaysShowPlan: true,
    outputFolder: 'Outputs', fileNamingPattern: '{date}-{title}',
  },
  {
    id: 'builtin.builder', name: 'Builder', builtIn: true, version: 1,
    description: 'Writes code and runs the terminal against your files.',
    mark: 'BU', instructions: 'You build software: edit code, run the terminal, and manage files.',
    defaultMode: 'act', modelId: null, computerScope: 'none',
    allowedSkillIds: allSkillIdsForClasses(['code', 'files']),
    askWhenUnsure: 'sometimes', maxSteps: 60, maxRunMinutes: DEFAULT_MAX_RUN_MINUTES,
    spendCapUsd: DEFAULT_SPEND_CAP_USD, alwaysShowPlan: false,
    outputFolder: 'Build', fileNamingPattern: '{title}',
  },
]

export const DEFAULT_PROFILE_ID = 'builtin.general'
// @APPEND-AGENTS-3

// ---- Capability tri-state (§11.7 point 15: aria-checked="mixed") ----
export type TriState = 'on' | 'off' | 'mixed'

/** A class is 'on' when all its skills are allowed, 'off' when none, 'mixed' otherwise. */
export function classTriState(
  profile: AgentProfile, className: CapabilityClass,
  catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): TriState {
  const ids = skillsInClass(className, catalog).map((s) => s.id)
  if (ids.length === 0) return 'off'
  const on = ids.filter((id) => profile.allowedSkillIds.includes(id)).length
  if (on === 0) return 'off'
  if (on === ids.length) return 'on'
  return 'mixed'
}

/** Toggling a class checkbox: if not fully on, select all its skills; if fully on, clear them. */
export function toggleClass(
  profile: AgentProfile, className: CapabilityClass,
  catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): AgentProfile {
  const ids = skillsInClass(className, catalog).map((s) => s.id)
  const fullyOn = classTriState(profile, className, catalog) === 'on'
  const rest = profile.allowedSkillIds.filter((id) => !ids.includes(id))
  const next = fullyOn ? rest : [...rest, ...ids]
  return { ...profile, allowedSkillIds: dedupeInCatalogOrder(next, catalog) }
}

/** Toggling one skill adds or removes it from the allowed set. */
export function toggleSkill(profile: AgentProfile, skillId: string): AgentProfile {
  const has = profile.allowedSkillIds.includes(skillId)
  const next = has
    ? profile.allowedSkillIds.filter((id) => id !== skillId)
    : [...profile.allowedSkillIds, skillId]
  return { ...profile, allowedSkillIds: dedupeInCatalogOrder(next, AGENT_SKILL_CATALOG) }
}

/** Keep allowed ids unique and in catalog order for stable rendering + comparisons. */
export function dedupeInCatalogOrder(
  ids: readonly string[], catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG,
): string[] {
  const set = new Set(ids)
  return catalog.filter((s) => set.has(s.id)).map((s) => s.id)
}

/** The capability-class glyphs shown on a row: populated classes with any allowed skill, capped. */
export function capabilityClassGlyphs(
  profile: AgentProfile, catalog: readonly CapabilitySkill[] = AGENT_SKILL_CATALOG, cap = 6,
): CapabilityClass[] {
  const on = populatedClasses(catalog).filter((c) => classTriState(profile, c, catalog) !== 'off')
  return on.slice(0, cap)
}
// @APPEND-AGENTS-4

// ---- Identity helpers (§11.7 Identity: mark = up to 2 letters) ----
/** Default mark: the first letters of the first two words, else the first two letters, uppercased. */
export function markFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const letters = words.length >= 2 && words[0] && words[1]
    ? (words[0][0] ?? '') + (words[1][0] ?? '')
    : (words[0] ?? '').slice(0, MAX_MARK_LETTERS)
  return letters.toUpperCase().slice(0, MAX_MARK_LETTERS)
}

/** Normalise a user-typed mark to at most 2 letters, uppercased (drops non-letters). */
export function normaliseMark(raw: string): string {
  return raw.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, MAX_MARK_LETTERS)
}

// ---- Instruction token count (§11.7: live count; deterministic estimate, ~4 chars/token) ----
export function tokenCount(text: string): number {
  const trimmed = text.trim()
  if (trimmed.length === 0) return 0
  return Math.max(1, Math.ceil(trimmed.length / 4))
}
export function tokenCountLabel(text: string): string {
  const n = tokenCount(text)
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'token' : 'tokens'}`
}

// ---- Chips (§11.7 point 5) ----
export function modeChipLabel(mode: Mode): string { return MODE_DEFS[mode].label }

/** Model chip: resolves the id to a name, flagging a removed model (§11.7 point 12). */
export function modelChipState(
  modelId: string | null, models: readonly { id: string; name: string }[],
): { label: string; available: boolean } {
  if (modelId === null) return { label: 'Workspace default', available: true }
  const m = models.find((x) => x.id === modelId)
  if (!m) return { label: 'Model not available', available: false }
  return { label: m.name, available: true }
}

export function computerScopeLabel(scope: ComputerScope): string { return COMPUTER_SCOPE_LABEL[scope] }
// @APPEND-AGENTS-5

// ---- Validation (§11.7 point 12: invalid limits show inline errors) ----
export interface ProfileFieldErrors {
  name?: string
  mark?: string
  maxSteps?: string
  maxRunMinutes?: string
  spendCap?: string
}

export function profileFieldErrors(profile: AgentProfile): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {}
  if (profile.name.trim().length === 0) errors.name = 'Name is required.'
  if (normaliseMark(profile.mark).length === 0) errors.mark = 'Add one or two letters.'
  if (!Number.isInteger(profile.maxSteps) || profile.maxSteps < 1) {
    errors.maxSteps = 'Use a whole number of at least 1.'
  }
  if (!Number.isInteger(profile.maxRunMinutes) || profile.maxRunMinutes < 1) {
    errors.maxRunMinutes = 'Use a whole number of minutes, at least 1.'
  }
  if (profile.spendCapUsd !== null && (Number.isNaN(profile.spendCapUsd) || profile.spendCapUsd < 0)) {
    errors.spendCap = 'Use a non-negative amount, or No cap.'
  }
  return errors
}

export function hasFieldErrors(errors: ProfileFieldErrors): boolean {
  return Object.keys(errors).length > 0
}

/** A profile can save when it is editable and every field validates. */
export function canSaveProfile(profile: AgentProfile): boolean {
  return !profile.builtIn && !hasFieldErrors(profileFieldErrors(profile))
}

// ---- Duplicate + new (§11.7 point 6: duplicate a built-in to edit it) ----
/** A unique "<name> copy" (then "copy 2", …) that avoids collisions with existing names. */
export function duplicateName(base: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map((n) => n.toLowerCase()))
  const first = `${base} copy`
  if (!taken.has(first.toLowerCase())) return first
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} copy ${i}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `${base} copy`
}

/** Duplicate any profile into an editable copy with a fresh id and a unique name. */
export function duplicateProfile(
  profile: AgentProfile, newId: string, existingNames: readonly string[],
): AgentProfile {
  return {
    ...profile, id: newId, name: duplicateName(profile.name, existingNames),
    builtIn: false, version: 1,
  }
}

/** A blank editable profile (screens supply the id; deterministic, no clocks). */
export function newAgentProfile(id: string): AgentProfile {
  return {
    id, name: '', description: '', mark: '', instructions: '',
    defaultMode: 'act', modelId: null, computerScope: 'none', allowedSkillIds: [],
    askWhenUnsure: 'sometimes', maxSteps: DEFAULT_MAX_STEPS, maxRunMinutes: DEFAULT_MAX_RUN_MINUTES,
    spendCapUsd: DEFAULT_SPEND_CAP_USD, alwaysShowPlan: false,
    outputFolder: 'Outputs', fileNamingPattern: '{date}-{title}', builtIn: false, version: 1,
  }
}
// @APPEND-AGENTS-6

// ---- List ordering + accessible names (§11.7 List layout) ----
/** Built-ins first (in their fixed order), then custom profiles alphabetically. */
export function sortProfiles(profiles: readonly AgentProfile[]): AgentProfile[] {
  const builtinRank = new Map(BUILTIN_PROFILES.map((p, i) => [p.id, i]))
  return [...profiles].sort((a, b) => {
    if (a.builtIn !== b.builtIn) return a.builtIn ? -1 : 1
    if (a.builtIn && b.builtIn) return (builtinRank.get(a.id) ?? 0) - (builtinRank.get(b.id) ?? 0)
    return a.name.localeCompare(b.name)
  })
}

/** The row's accessible name (§11.7 point 9/15): name, mode, model, and read-only note. */
export function agentRowAccessibleLabel(
  profile: AgentProfile, models: readonly { id: string; name: string }[],
): string {
  const model = modelChipState(profile.modelId, models)
  const parts = [
    profile.name, profile.description,
    `${modeChipLabel(profile.defaultMode)} mode`, model.label,
  ]
  if (profile.builtIn) parts.push('built-in, read-only')
  return parts.filter(Boolean).join(', ')
}

/** Only built-ins present → the list is "empty" of custom profiles (§11.7 point 11). */
export function isCustomEmpty(profiles: readonly AgentProfile[]): boolean {
  return profiles.every((p) => p.builtIn)
}
export const AGENTS_EMPTY_HINT =
  'Duplicate a profile to shape how SXCLAW works for a kind of task.'

// ---- Editor sections (§11.7: anchors scroll smoothly) ----
export type AgentSection =
  | 'identity' | 'instructions' | 'defaults' | 'capabilities' | 'behaviour' | 'outputs' | 'test'
export const AGENT_SECTION_ORDER: readonly AgentSection[] = [
  'identity', 'instructions', 'defaults', 'capabilities', 'behaviour', 'outputs', 'test',
] as const
export const AGENT_SECTION_LABEL: Record<AgentSection, string> = {
  identity: 'Identity', instructions: 'Instructions', defaults: 'Defaults',
  capabilities: 'Capabilities', behaviour: 'Behaviour', outputs: 'Outputs', test: 'Test',
}

// ---- Responsive (§11.7 point 13: under 1440 the Test panel becomes a tab) ----
export const AGENT_TEST_DOCK_AT = 1440
export function testPanelDocks(width: number): boolean { return width >= AGENT_TEST_DOCK_AT }
// @APPEND-AGENTS-7

// ---- Spending cap formatting (§11.7 Behaviour: default 1.00 or No cap) ----
export function spendCapLabel(cap: number | null, currency = 'USD'): string {
  if (cap === null) return 'No cap'
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cap)
  } catch {
    return `${cap.toFixed(2)}`
  }
}
export function maxRunLabel(minutes: number): string {
  if (minutes % 60 === 0 && minutes >= 60) {
    const h = minutes / 60
    return `${h} ${h === 1 ? 'hour' : 'hours'}`
  }
  return `${minutes} min`
}

// ---- Auto-save (§11.7 / §11.9 Saved confirmation) ----
export type SaveState = 'idle' | 'pending' | 'saved'
export const AGENT_AUTOSAVE_DELAY_MS = 500
export function saveStateLabel(state: SaveState): string {
  return state === 'pending' ? 'Saving…' : state === 'saved' ? 'Saved' : ''
}

// ---- Test run sequencing (§11.7 point 7: streams a compact Step Track) ----
export type AgentStepState = 'pending' | 'running' | 'done'
export const AGENT_TEST_STEPS: readonly string[] = [
  'Reading your request',
  'Checking allowed capabilities',
  'Planning the steps',
  'Running the first step',
  'Writing the result',
] as const
export const AGENT_TEST_STEP_MS = 480

/** Per-step state for a run that has completed `stepIndex` steps (cursor step is 'running'). */
export function agentTestStepStates(stepIndex: number): AgentStepState[] {
  return AGENT_TEST_STEPS.map((_, i) => (i < stepIndex ? 'done' : i === stepIndex ? 'running' : 'pending'))
}
export function agentTestComplete(stepIndex: number): boolean {
  return stepIndex >= AGENT_TEST_STEPS.length
}
export function agentTestStepLabel(index: number, state: AgentStepState): string {
  const name = AGENT_TEST_STEPS[index] ?? ''
  return `${name}: ${state === 'done' ? 'done' : state === 'running' ? 'in progress' : 'waiting'}`
}

// ---- Keyboard (§11.7 point 14) ----
export type AgentShortcut = 'open' | 'down' | 'up' | 'enter' | 'duplicate' | 'run-test'
export function matchAgentShortcut(key: string, ctrlOrMeta: boolean): AgentShortcut | null {
  if (ctrlOrMeta && key === '8') return 'open'
  if (ctrlOrMeta && (key === 'd' || key === 'D')) return 'duplicate'
  if (ctrlOrMeta && key === 'Enter') return 'run-test'
  if (key === 'j' || key === 'J') return 'down'
  if (key === 'k' || key === 'K') return 'up'
  if (key === 'Enter') return 'enter'
  return null
}

/** Move selection through a flat id list, clamping at the ends (J/K; §11.7 point 14). */
export function moveAgentSelection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null
  if (current === null) return dir === 1 ? (order[0] ?? null) : (order[order.length - 1] ?? null)
  const i = order.indexOf(current)
  if (i === -1) return order[0] ?? null
  const next = Math.max(0, Math.min(order.length - 1, i + dir))
  return order[next] ?? null
}

// ---- Deleting a profile (§11.7 point 6: a profile in use asks which profile replaces it) ----
/** One place a profile is referenced: a workspace default, an automation's agent, or a saved task. */
export type ProfileUsageKind = 'workspace' | 'automation' | 'task'
export const PROFILE_USAGE_ORDER: readonly ProfileUsageKind[] = ['workspace', 'automation', 'task'] as const
export interface ProfileUsage {
  kind: ProfileUsageKind
  /** The referrer's own id (a workspace / automation / task id), so the caller can re-point it. */
  refId: string
}

/**
 * What deleting a profile requires (§11.7 point 6). Copy-free so the caller owns the (localised)
 * dialog wording, mirroring planWorkspaceTaskMove (§11.4). Built-ins are read-only → 'blocked'.
 * A profile nothing references → 'confirm' (a plain delete confirmation). A profile in use →
 * 'reassign': the caller must pick a replacement before the delete lands, so this returns the
 * ordered replacement ids (every OTHER profile, in list order) and the recommended default (General
 * when it survives, else the first remaining profile).
 */
export type ProfileDeletePlan =
  | { action: 'blocked' }
  | { action: 'confirm' }
  | { action: 'reassign'; usageCount: number; replacementIds: readonly string[]; defaultReplacementId: string | null }

/** Built-ins are read-only (duplicate to edit); only custom profiles can be deleted. */
export function canDeleteProfile(profile: AgentProfile): boolean {
  return !profile.builtIn
}

export function planProfileDeletion(
  target: AgentProfile,
  usages: readonly ProfileUsage[],
  allProfiles: readonly AgentProfile[],
): ProfileDeletePlan {
  if (target.builtIn) return { action: 'blocked' }
  if (usages.length === 0) return { action: 'confirm' }
  const replacementIds = sortProfiles(allProfiles.filter((p) => p.id !== target.id)).map((p) => p.id)
  const defaultReplacementId =
    replacementIds.includes(DEFAULT_PROFILE_ID) ? DEFAULT_PROFILE_ID : (replacementIds[0] ?? null)
  return { action: 'reassign', usageCount: usages.length, replacementIds, defaultReplacementId }
}

/** Tally how many places use the profile, by kind, for the reassignment dialog (§11.7 point 6). */
export function usageCountsByKind(usages: readonly ProfileUsage[]): Record<ProfileUsageKind, number> {
  const counts: Record<ProfileUsageKind, number> = { workspace: 0, automation: 0, task: 0 }
  for (const u of usages) counts[u.kind] += 1
  return counts
}







