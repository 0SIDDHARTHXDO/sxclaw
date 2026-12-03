/**
 * Pure projections for the Environment surface (arreui Part E: E15 indicator, E16
 * Runtime Manager, E17 dependency health).
 *
 * Everything here is a function of records the backend already proved:
 *
 *  - a health word is only `healthy` when the persisted toolchain row says so, and a
 *    row can only say so through `EnvironmentRepository.recordProbe` after a passing
 *    probe (ER1). This module never derives "installed" or "ready" by looking at a
 *    path;
 *  - a project requirement exists only when a manifest is present (`analyzeWorkspaceRequirements`),
 *    so the E15 chips answer "what does THIS project need", not "what is installed";
 *  - PATH order and origin labels come from the composed `EnvPlan`, the same plan the
 *    terminal, runner, Git, LSP and agent tools use (E2's main rule), so the panel can
 *    never disagree with the processes it describes.
 *
 * Locale keys are returned as ids and resolved by the view (the repo keeps models
 * locale-free so they are unit-testable in node).
 */

import type {
  EnvConsumerStatus,
  EnvDependencyState,
  EnvHealthState,
  EnvHealthSummary,
  EnvOrigin,
  EnvPathEntry,
  EnvPinTool,
  EnvPlan,
  EnvPlanToolStatus,
  EnvPlatformProfile,
  EnvProjectRequirement,
  EnvSpawnConsumer,
  EnvToolchain,
  EnvToolchainSource,
  EnvToolId
} from '@openassist/shared-contracts'
import { ENV_PIN_TOOLS, isSensitiveEnvKey } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'

type Text = Record<keyof typeof en, string>

// ---------------------------------------------------------------------------
// E17 health vocabulary
// ---------------------------------------------------------------------------

export type HealthTone = 'success' | 'warning' | 'danger' | 'info' | 'muted'

export type HealthKey =
  | 'envHealthHealthy'
  | 'envHealthMissing'
  | 'envHealthOutdated'
  | 'envHealthBroken'
  | 'envHealthIncompatible'
  | 'envHealthMisconfigured'
  | 'envHealthPermissionDenied'
  | 'envHealthUnverified'

export interface HealthMeta {
  /** Shape + text, never colour alone (arreui §11 / P3). */
  readonly glyph: string
  readonly tone: HealthTone
  readonly key: HealthKey
}

/**
 * The eight E17 states, verbatim. There is deliberately no ninth "ready": `healthy`
 * already means the probe passed, and `unverified` is a first-class visible state.
 */
export const HEALTH_META: Readonly<Record<EnvHealthState, HealthMeta>> = {
  healthy: { glyph: '✓', tone: 'success', key: 'envHealthHealthy' },
  missing: { glyph: '○', tone: 'warning', key: 'envHealthMissing' },
  outdated: { glyph: '↑', tone: 'info', key: 'envHealthOutdated' },
  broken: { glyph: '✕', tone: 'danger', key: 'envHealthBroken' },
  incompatible: { glyph: '⚠', tone: 'warning', key: 'envHealthIncompatible' },
  misconfigured: { glyph: '⚠', tone: 'warning', key: 'envHealthMisconfigured' },
  'permission-denied': { glyph: '✕', tone: 'danger', key: 'envHealthPermissionDenied' },
  unverified: { glyph: '◌', tone: 'muted', key: 'envHealthUnverified' }
}

/** The states that need a human. E17 groups them under "needs attention". */
export const ATTENTION_STATES: readonly EnvHealthState[] = [
  'missing',
  'outdated',
  'broken',
  'incompatible',
  'misconfigured',
  'permission-denied'
]

export const healthMeta = (state: EnvHealthState): HealthMeta => HEALTH_META[state]

export const healthLabel = (state: EnvHealthState, text: Text): string => text[HEALTH_META[state].key]

/**
 * The E17 header line: "11 healthy · 1 needs attention".
 *
 * With no tracked candidates it says so instead of rendering "0 healthy · 0 need
 * attention", which reads like a pass.
 */
export function healthSummaryLine(summary: EnvHealthSummary, text: Text): string {
  if (summary.total === 0) return text.envHealthNone
  return fill(text.envHealthSummary, {
    healthy: String(summary.counts.healthy ?? 0),
    attention: String(summary.needsAttention)
  })
}

// ---------------------------------------------------------------------------
// Tool and source vocabulary
// ---------------------------------------------------------------------------

/** Stable display order, independent of discovery order. */
export const TOOL_ORDER: readonly EnvToolId[] = [
  'node',
  'python',
  'jdk',
  'go',
  'rust',
  'dotnet',
  'php',
  'ruby',
  'c-compiler',
  'git'
]

export type ToolNameKey =
  | 'envToolGit'
  | 'envToolNode'
  | 'envToolPython'
  | 'envToolJdk'
  | 'envToolGo'
  | 'envToolRust'
  | 'envToolDotnet'
  | 'envToolCCompiler'
  | 'envToolPhp'
  | 'envToolRuby'

export const TOOL_NAME_KEY: Readonly<Record<EnvToolId, ToolNameKey>> = {
  git: 'envToolGit',
  node: 'envToolNode',
  python: 'envToolPython',
  jdk: 'envToolJdk',
  go: 'envToolGo',
  rust: 'envToolRust',
  dotnet: 'envToolDotnet',
  'c-compiler': 'envToolCCompiler',
  php: 'envToolPhp',
  ruby: 'envToolRuby'
}

export const toolName = (tool: EnvToolId, text: Text): string => text[TOOL_NAME_KEY[tool]]

/**
 * E15 pinning is available only where the ecosystem has a project version file this
 * build can rewrite losslessly. Go/JDK/PHP pins live inside manifests and are not
 * offered here rather than being written half-correctly.
 */
export const isPinnableTool = (tool: EnvToolId): tool is EnvPinTool =>
  (ENV_PIN_TOOLS as readonly EnvToolId[]).includes(tool)

export type SourceKey =
  | 'envSourceStore'
  | 'envSourceVersionManager'
  | 'envSourcePath'
  | 'envSourceStandard'
  | 'envSourceRegistry'
  | 'envSourceVenv'

export const SOURCE_KEY: Readonly<Record<EnvToolchainSource, SourceKey>> = {
  store: 'envSourceStore',
  'version-manager': 'envSourceVersionManager',
  path: 'envSourcePath',
  standard: 'envSourceStandard',
  registry: 'envSourceRegistry',
  venv: 'envSourceVenv'
}

export const sourceName = (source: EnvToolchainSource, text: Text): string => text[SOURCE_KEY[source]]

export type OriginKey =
  | 'envOriginProject'
  | 'envOriginStore'
  | 'envOriginVenv'
  | 'envOriginSystem'
  | 'envOriginInherited'
  | 'envOriginComposer'

export const ORIGIN_KEY: Readonly<Record<EnvOrigin, OriginKey>> = {
  project: 'envOriginProject',
  store: 'envOriginStore',
  venv: 'envOriginVenv',
  system: 'envOriginSystem',
  inherited: 'envOriginInherited',
  composer: 'envOriginComposer'
}

export const originName = (origin: EnvOrigin, text: Text): string => text[ORIGIN_KEY[origin]]

/** Ecosystem → the runtime it needs (the composer owns the same mapping). */
export const ECOSYSTEM_TOOL: Readonly<Record<string, EnvToolId>> = {
  node: 'node',
  nodejs: 'node',
  npm: 'node',
  javascript: 'node',
  typescript: 'node',
  python: 'python',
  py: 'python',
  java: 'jdk',
  jdk: 'jdk',
  maven: 'jdk',
  gradle: 'jdk',
  go: 'go',
  golang: 'go',
  rust: 'rust',
  cargo: 'rust',
  dotnet: 'dotnet',
  csharp: 'dotnet',
  'c#': 'dotnet',
  php: 'php',
  ruby: 'ruby',
  cpp: 'c-compiler',
  c: 'c-compiler',
  'c++': 'c-compiler',
  'c/c++': 'c-compiler'
}

const toolRank = (tool: EnvToolId): number => {
  const index = TOOL_ORDER.indexOf(tool)
  return index === -1 ? TOOL_ORDER.length : index
}

const healthRank = (state: EnvHealthState): number => {
  switch (state) {
    case 'healthy':
      return 0
    case 'outdated':
      return 1
    case 'unverified':
      return 2
    case 'misconfigured':
      return 3
    case 'incompatible':
      return 4
    case 'broken':
      return 5
    case 'permission-denied':
      return 6
    case 'missing':
      return 7
    default:
      return 8
  }
}

export const isAttentionState = (state: EnvHealthState): boolean => ATTENTION_STATES.includes(state)

// ---------------------------------------------------------------------------
// E15 indicator chips
// ---------------------------------------------------------------------------

export interface RuntimeChip {
  readonly tool: EnvToolId
  readonly health: EnvHealthState
  /** The resolved runtime for this workspace, or null when the project's tool did not resolve. */
  readonly resolved: {
    readonly toolchainId: string
    readonly version: string | null
    readonly path: string
    readonly source: EnvToolchainSource
    readonly reason: string
  } | null
}

/** The distinct tools the project's manifests actually asked for, in stable order. */
export function projectTools(requirements: readonly EnvProjectRequirement[]): EnvToolId[] {
  const tools = new Set<EnvToolId>()
  for (const requirement of requirements) {
    const tool = ECOSYSTEM_TOOL[requirement.ecosystem.trim().toLowerCase()]
    if (tool !== undefined) tools.add(tool)
  }
  return [...tools].sort((a, b) => toolRank(a) - toolRank(b))
}

/**
 * The E15 chips: only runtimes relevant to the active project, at most `limit`, with
 * the rest available through an overflow count.
 *
 * A project requirement with no resolved runtime becomes a warning chip (Missing, or
 * the candidate's real failing health) instead of silently disappearing - E15 names
 * Missing, Incompatible and Installing as the three warning states a chip must show.
 * Warning chips sort before healthy ones so the thing that needs attention is what a
 * cramped status bar shows first.
 */
export function runtimeChips(
  plan: EnvPlan | null,
  requirements: readonly EnvProjectRequirement[],
  toolchains: readonly EnvToolchain[],
  limit = 2
): { readonly visible: readonly RuntimeChip[]; readonly overflow: number; readonly total: number } {
  const resolvedByTool = new Map<EnvToolId, RuntimeChip['resolved']>()
  for (const entry of plan?.resolved ?? []) {
    resolvedByTool.set(entry.tool, {
      toolchainId: entry.toolchainId,
      version: entry.version,
      path: entry.path,
      source: entry.source,
      reason: entry.reason
    })
  }

  const chips: RuntimeChip[] = []
  for (const tool of projectTools(requirements)) {
    const resolved = resolvedByTool.get(tool) ?? null
    if (resolved !== null) {
      const stored = toolchains.find((candidate) => candidate.id === resolved.toolchainId)
      chips.push({ tool, health: stored?.health ?? 'unverified', resolved })
      continue
    }
    const candidates = toolchains.filter((candidate) => candidate.tool === tool)
    // A candidate exists but did not resolve: report the most severe REAL state
    // (broken, incompatible, permission-denied...) rather than "missing" or a softer
    // "unverified" that hides a known failure. With no candidate at all, "missing" is
    // the honest word.
    const best = [...candidates].sort((a, b) => healthRank(b.health) - healthRank(a.health))[0]
    chips.push({ tool, health: best?.health ?? 'missing', resolved: null })
  }

  chips.sort((a, b) => {
    // Attention first, then runtimes that were never proved (unverified is not a
    // success), then healthy ones. Within a bucket the stable tool order applies.
    const bucket = (state: EnvHealthState): number =>
      isAttentionState(state) ? 0 : state === 'unverified' ? 1 : 2
    const byBucket = bucket(a.health) - bucket(b.health)
    if (byBucket !== 0) return byBucket
    return toolRank(a.tool) - toolRank(b.tool)
  })

  const capped = Math.max(0, limit)
  return {
    visible: chips.slice(0, capped),
    overflow: Math.max(0, chips.length - capped),
    total: chips.length
  }
}

/**
 * The chip's visible text: "Python 3.12.4 (venv)" for a resolved runtime, or
 * "Python — Missing" for a project tool that did not resolve.
 */
export function chipText(chip: RuntimeChip, text: Text): string {
  const name = toolName(chip.tool, text)
  if (chip.resolved === null) return `${name} — ${healthLabel(chip.health, text)}`
  const version = chip.resolved.version ?? '—'
  const suffix =
    chip.resolved.source === 'venv' || chip.resolved.source === 'version-manager'
      ? ` (${sourceName(chip.resolved.source, text)})`
      : ''
  return `${name} ${version}${suffix}`
}

/** The reason a chip shows, preferring the composer's real reason over a generic one. */
export function chipReason(chip: RuntimeChip, text: Text): string {
  if (chip.resolved !== null) return chip.resolved.reason
  return text.envChipMissingReason
}

// ---------------------------------------------------------------------------
// E16 Runtimes table
// ---------------------------------------------------------------------------

export interface ToolchainRow {
  readonly toolchain: EnvToolchain
  /** True when the active workspace's composed plan resolved to this exact candidate. */
  readonly usedByProject: boolean
}

/**
 * Every discovered candidate, one row each, sorted by tool then by health so the
 * healthy candidate for a tool appears above its broken ones. Duplicate installs stay
 * visible: hiding them would hide the PATH-shadowing case E17 calls Misconfigured.
 */
export function toolchainRows(
  toolchains: readonly EnvToolchain[],
  plan: EnvPlan | null
): ToolchainRow[] {
  const used = new Set((plan?.resolved ?? []).map((entry) => entry.toolchainId))
  return [...toolchains]
    .sort((a, b) => {
      const byTool = toolRank(a.tool) - toolRank(b.tool)
      if (byTool !== 0) return byTool
      const byHealth = healthRank(a.health) - healthRank(b.health)
      if (byHealth !== 0) return byHealth
      return a.path.localeCompare(b.path)
    })
    .map((toolchain) => ({ toolchain, usedByProject: used.has(toolchain.id) }))
}

// ---------------------------------------------------------------------------
// E11 effective environment
// ---------------------------------------------------------------------------

export interface PlanPathRow extends EnvPathEntry {
  /** 1-based position in the composed PATH; the UI shows it as machine truth. */
  readonly position: number
}

export function planPathRows(plan: EnvPlan | null): PlanPathRow[] {
  return (plan?.path ?? []).map((entry, index) => ({ ...entry, position: index + 1 }))
}

export interface PlanVariableRow {
  readonly key: string
  readonly value: string
  readonly origin: EnvOrigin
  readonly reason: string | null
}

/**
 * The variables the composer set for this workspace.
 *
 * Sensitive keys are filtered even though the composer already refuses to emit them:
 * a UI that could copy a credential into the clipboard would undo the boundary the
 * composer keeps (arreui §34 / Part F §4).
 */
export function planVariableRows(plan: EnvPlan | null): PlanVariableRow[] {
  return (plan?.variables ?? [])
    .filter((entry) => !isSensitiveEnvKey(entry.key))
    .map((entry) => ({
      key: entry.key,
      value: entry.value,
      origin: entry.origin,
      reason: entry.reason
    }))
}

export type ShellPlatform = 'win32' | 'darwin' | 'linux'

const quotePosix = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
const quotePowerShell = (value: string): string => `'${value.replaceAll("'", "''")}'`

/**
 * E11's "Copy as shell export": the exact commands that reproduce this environment
 * outside SXCLAW.
 *
 * The PATH line is built from the composed path ENTRIES (not by re-parsing env), so
 * the export preserves the composer's order - project venv/bin first, inherited PATH
 * last. A sensitive assignment is never exported.
 */
export function shellExport(plan: EnvPlan, platform: ShellPlatform): string {
  const separator = platform === 'win32' ? ';' : ':'
  const pathValue = plan.path.map((entry) => entry.directory).join(separator)
  const variables = plan.variables
    .filter((entry) => !isSensitiveEnvKey(entry.key) && entry.key.toUpperCase() !== 'PATH')
    .map((entry) => [entry.key, entry.value] as const)

  if (platform === 'win32') {
    return [
      ...variables.map(([key, value]) => `$env:${key} = ${quotePowerShell(value)}`),
      `$env:PATH = ${quotePowerShell(pathValue)}`
    ].join('\n')
  }
  return [
    ...variables.map(([key, value]) => `export ${key}=${quotePosix(value)}`),
    `export PATH=${quotePosix(pathValue)}`
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Platform probe facts (E5.1)
// ---------------------------------------------------------------------------

export interface PlatformFact {
  readonly id: 'os' | 'arch' | 'shells' | 'disk' | 'memory' | 'proxy' | 'ca' | 'admin'
  readonly value: string
}

const bytesOrUnknown = (bytes: number | null, unknown: string, format: (value: number) => string): string =>
  bytes === null ? unknown : format(bytes)

/** The platform card's rows. Missing measurements say "Not measured", never zero. */
export function platformFacts(
  profile: EnvPlatformProfile | null,
  text: Text,
  formatBytes: (bytes: number) => string
): PlatformFact[] {
  if (profile === null) return []
  const yesNo = (value: boolean): string => (value ? text.envPlatformYes : text.envPlatformNo)
  return [
    { id: 'os', value: `${profile.os} ${profile.osVersion}`.trim() },
    { id: 'arch', value: profile.emulated ? `${profile.arch} (${text.envPlatformEmulated})` : profile.arch },
    {
      id: 'shells',
      value: profile.shells.filter((shell) => shell.available).map((shell) => shell.label).join(', ') ||
        text.envPlatformNone
    },
    {
      id: 'disk',
      value: `${text.envPlatformStoreShort}: ${bytesOrUnknown(profile.storeFreeBytes, text.envPlatformUnknown, formatBytes)} · ${text.envPlatformWorkspaceShort}: ${bytesOrUnknown(profile.workspaceFreeBytes, text.envPlatformUnknown, formatBytes)}`
    },
    {
      id: 'memory',
      value: `${bytesOrUnknown(profile.totalMemoryBytes, text.envPlatformUnknown, formatBytes)} · ${bytesOrUnknown(profile.availableMemoryBytes, text.envPlatformUnknown, formatBytes)} ${text.envPlatformAvailable}`
    },
    {
      id: 'proxy',
      value: Object.keys(profile.proxy).length === 0 ? text.envPlatformNone : Object.keys(profile.proxy).join(', ')
    },
    { id: 'ca', value: profile.caSource === null ? text.envPlatformNone : profile.caSource },
    { id: 'admin', value: yesNo(profile.adminCapable) }
  ]
}

// ---------------------------------------------------------------------------
// Same-environment verification (E2)
// ---------------------------------------------------------------------------

export type ConsumerNameKey =
  | 'envConsumerTerminal'
  | 'envConsumerRun'
  | 'envConsumerGit'
  | 'envConsumerLsp'
  | 'envConsumerDap'
  | 'envConsumerAgent'

export const CONSUMER_NAME_KEY: Readonly<Record<EnvSpawnConsumer, ConsumerNameKey>> = {
  terminal: 'envConsumerTerminal',
  run: 'envConsumerRun',
  git: 'envConsumerGit',
  lsp: 'envConsumerLsp',
  dap: 'envConsumerDap',
  agent: 'envConsumerAgent'
}

export const consumerName = (consumer: EnvSpawnConsumer, text: Text): string =>
  text[CONSUMER_NAME_KEY[consumer]]

export type ConsumerStatusKey =
  | 'envCheckSame'
  | 'envCheckDifferent'
  | 'envCheckUnavailable'

const CONSUMER_STATUS_KEY: Readonly<Record<EnvConsumerStatus, ConsumerStatusKey>> = {
  same: 'envCheckSame',
  different: 'envCheckDifferent',
  unavailable: 'envCheckUnavailable'
}

export const consumerStatusName = (status: EnvConsumerStatus, text: Text): string =>
  text[CONSUMER_STATUS_KEY[status]]

export type ToolStatusKey =
  | 'envCheckSame'
  | 'envCheckDifferent'
  | 'envCheckNotFound'
  | 'envCheckUnverified'

const TOOL_STATUS_KEY: Readonly<Record<EnvPlanToolStatus, ToolStatusKey>> = {
  same: 'envCheckSame',
  different: 'envCheckDifferent',
  'not-found': 'envCheckNotFound',
  unverified: 'envCheckUnverified'
}

export const toolStatusName = (status: EnvPlanToolStatus, text: Text): string =>
  text[TOOL_STATUS_KEY[status]]

/** True when a saved result describes a plan other than the one currently composed. */
export const verificationIsStale = (
  verification: { readonly planId: string } | null,
  planId: string | null
): boolean => verification !== null && planId !== null && verification.planId !== planId


// ---------------------------------------------------------------------------
// Requirements (E7)
// ---------------------------------------------------------------------------

export interface RequirementRow {
  readonly id: string
  readonly tool: EnvToolId | null
  readonly ecosystem: string
  readonly constraint: string | null
  readonly source: string | null
  readonly pkgManager: string | null
  readonly deps: EnvDependencyState | null
  /** The project root when it is a monorepo sub-project, otherwise null. */
  readonly projectRoot: string
}

/**
 * E7 dependency state as the five words the UI is allowed to say.
 *
 * `null` is "unknown", not "installed": the analyzer returns null when there is no
 * lockfile and no install marker to compare. `missing` also covers a lockfile whose
 * install marker is absent, and `stale` is the lockfile-newer-than-marker case.
 */
export type DependencyState = 'installed' | 'missing' | 'stale' | 'unknown'

export const dependencyState = (deps: EnvDependencyState | null): DependencyState => {
  if (deps === null) return 'unknown'
  if (!deps.installed) return 'missing'
  if (deps.stale || deps.missing.length > 0) return 'stale'
  return 'installed'
}

const DEPENDENCY_KEY: Readonly<Record<DependencyState, DependencyKey>> = {
  installed: 'envDepsInstalled',
  missing: 'envDepsMissing',
  stale: 'envDepsStale',
  unknown: 'envDepsUnknown'
}

const DEPENDENCY_TONE: Readonly<Record<DependencyState, HealthTone>> = {
  installed: 'success',
  missing: 'danger',
  stale: 'warning',
  unknown: 'muted'
}

export const dependencyTone = (state: DependencyState): HealthTone => DEPENDENCY_TONE[state]

/**
 * E9.1: whether the row's dependencies can be installed from this panel. Only the
 * Node ecosystem has a derived install task today (Python needs venv handling, E9.2),
 * and only an actually missing/stale state gives the action a reason to exist — an
 * "Install" button next to "installed" would be a dead control (P1).
 */
export const dependencyInstallable = (
  ecosystem: string,
  state: DependencyState
): boolean =>
  (ecosystem === 'node' && (state === 'missing' || state === 'stale')) ||
  // E9.2: python rows get a real action too — create the venv, or install the
  // requirements into the venv that exists (dependencyInstallTask picks which).
  (ecosystem === 'python' && (state === 'missing' || state === 'stale'))

/**
 * E10: whether a lower-execution variant can be offered next to the plain install.
 * For Node the `--ignore-scripts` flag exists for npm/pnpm/yarn; bun decides script
 * execution by dependency trust and has no such flag, so a bun row would be a dead
 * control. For Python the variant is wheel-only (pip refuses source builds).
 */
export const dependencySafeInstallable = (
  ecosystem: string,
  state: DependencyState,
  pkgManager: string | null
): boolean => {
  // E10: for Python the safe choice is the WHEEL-ONLY install — pip refuses an sdist
  // instead of executing its build backend. It only exists once a venv holds the
  // requirements install (the venv-creation step has no such choice).
  if (ecosystem === 'python') return state === 'stale'
  return dependencyInstallable(ecosystem, state) && ['npm', 'pnpm', 'yarn'].includes(pkgManager ?? '')
}

/** Which detected task an installable row runs. Node rows use the lockfile install;
 *  a Python row without a venv creates one, and with a venv installs requirements
 *  through it (E9.2 — never into the system Python). Null = no action for this row. */
export type DependencyInstallTask =
  | 'deps:install'
  | 'deps:install-safe'
  | 'deps:venv'
  | 'deps:install-python'
  | 'deps:install-python-wheels'

export const dependencyInstallTask = (
  ecosystem: string,
  state: DependencyState,
  safe = false
): DependencyInstallTask | null => {
  if (ecosystem === 'node') {
    if (state !== 'missing' && state !== 'stale') return null
    return safe ? 'deps:install-safe' : 'deps:install'
  }
  if (ecosystem === 'python') {
    if (state === 'missing') return 'deps:venv'
    if (state === 'stale') return safe ? 'deps:install-python-wheels' : 'deps:install-python'
    return null
  }
  return null
}

export type DependencyKey =
  | 'envDepsInstalled'
  | 'envDepsMissing'
  | 'envDepsStale'
  | 'envDepsUnknown'

export const dependencyName = (state: DependencyState, text: Text): string => text[DEPENDENCY_KEY[state]]

/** One row per manifest-derived requirement, in stable tool order. */
export function requirementRows(requirements: readonly EnvProjectRequirement[]): RequirementRow[] {
  return requirements
    .map((requirement) => ({
      id: requirement.id,
      tool: ECOSYSTEM_TOOL[requirement.ecosystem.trim().toLowerCase()] ?? null,
      ecosystem: requirement.ecosystem,
      constraint: requirement.runtimeConstraint,
      source: requirement.constraintSource,
      pkgManager: requirement.pkgManager,
      deps: requirement.depsState,
      projectRoot: requirement.root
    }))
    .sort((a, b) => {
      const aRank = a.tool === null ? TOOL_ORDER.length : toolRank(a.tool)
      const bRank = b.tool === null ? TOOL_ORDER.length : toolRank(b.tool)
      if (aRank !== bRank) return aRank - bRank
      return a.ecosystem.localeCompare(b.ecosystem)
    })
}

/** The project's tools that the plan could not resolve (E15 Missing / warning chips). */
export function unresolvedProjectTools(
  plan: EnvPlan | null,
  requirements: readonly EnvProjectRequirement[]
): EnvToolId[] {
  const resolved = new Set((plan?.resolved ?? []).map((entry) => entry.tool))
  return projectTools(requirements).filter((tool) => !resolved.has(tool))
}
