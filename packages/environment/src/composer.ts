/**
 * The Env Composer (E11, and the "main rule" of E2).
 *
 * E2: "every process SXCLAW starts goes through the Env Composer, so all of them use the
 * same resolved environment. That covers terminals, runs, tests, language servers,
 * debuggers, the agent's exec tools, and Git. This one choice removes the 'works in my
 * terminal but not in Run' class of bugs."
 *
 * So this module produces ONE artifact — an `EnvPlan` — and every spawn site consumes
 * that same plan. It does not spawn anything, does not touch the database and does not
 * mutate the host: it is a pure function from (platform profile, requirements, toolchains)
 * to (variables, ordered PATH, resolved tools).
 *
 * Two rules from the PRD shape the whole design:
 *
 *  1. **PATH order (E11):** "PATH prepends, in order: project venv or bin dirs, then store
 *     toolchain bins for the resolved versions. Then the user's inherited PATH." The
 *     inherited PATH goes LAST, and the project/store entries go FIRST.
 *  2. **Origins (E11):** "Each entry is labeled with its origin." Every variable and every
 *     PATH directory carries its origin and a human reason, so the UI can explain *why*
 *     a process saw what it saw — and so a later run can be explained from a record
 *     rather than from a memory.
 *
 * ER4 is respected by construction: the composer returns a plan; it never edits the
 * global PATH and never writes to a profile or registry. Exposing the store to other
 * terminals is a separate, explicitly consented operation (E11's "System exposure
 * (opt-in)"), not something this module may do on its own.
 */

import {
  envPlanSchema,
  isSensitiveEnvKey,
  type EnvEntry,
  type EnvOrigin,
  type EnvPathEntry,
  type EnvPlan,
  type EnvPlatformProfile,
  type EnvProjectRequirement,
  type EnvToolchain,
  type EnvToolId
} from '@openassist/shared-contracts'

/**
 * The toolchains the composer may consider. A toolchain is only eligible when it has a
 * recorded probe that passed (ER1): an unverified candidate is a *candidate*, not a
 * runtime, and putting an unverified binary on a child's PATH would be exactly the
 * "looks installed but does not work" failure the PRD is trying to remove.
 */
export interface ComposerToolchain {
  readonly tool: EnvToolId
  readonly id: string
  readonly version: string | null
  readonly path: string
  readonly source: EnvToolchainSource
  /** True only when a probe for this toolchain passed. */
  readonly probed: boolean
  /** True when the probe passed but the version is behind the project's requirement. */
  readonly outdated?: boolean
}

export type EnvToolchainSource = 'store' | 'version-manager' | 'path' | 'standard' | 'registry' | 'venv'

/** One project's declared requirement (E7). */
export interface ComposerRequirement {
  readonly ecosystem: string
  readonly runtimeConstraint: string | null
  readonly constraintSource: string | null
  /** The project's virtual environment, when it has one (E11: `<root>/.venv`). */
  readonly venvPath?: string | null
  /**
   * The project's own bin directories, which E11 puts FIRST on the PATH
   * ("PATH prepends, in order: project venv or bin dirs, ..."). A Node project
   * contributes `node_modules/.bin`; a Maven project contributes `target/...`. The
   * analyzer (E7) decides which directories exist, so the composer never guesses.
   */
  readonly projectBinDirs?: readonly string[]
}

/** Everything the composer needs. Nothing here is optional-and-guessed: a missing
 *  platform profile yields an inherited-only plan, and a missing requirement yields no
 *  constraint, never an invented one. */
export interface ComposeEnvironmentInput {
  /** The measured platform facts (E5.1). Null means "never probed". */
  readonly platformProfile: EnvPlatformProfile | null
  /** The project's requirements (E7). Empty means "no project constraint". */
  readonly requirements: readonly ComposerRequirement[]
  /** Every known toolchain candidate (E5.2). */
  readonly toolchains: readonly ComposerToolchain[]
  /** The workspace root, or null for a global plan. */
  readonly workspaceRoot: string | null
  /** The environment to inherit from (the parent's). */
  readonly baseEnv: NodeJS.ProcessEnv
  /**
   * E16 "Set default": the user's per-tool preferred toolchain id. This is only a
   * tie-breaker among candidates that already passed a probe AND (when the project
   * declares one) satisfy the project's constraint. It can never make an unverified
   * or broken candidate usable, and it never overrides a project requirement.
   */
  readonly preferredToolchainIds?: Readonly<Partial<Record<EnvToolId, string>>>
  /** The current time; injected so a plan is reproducible in a test. */
  readonly now?: number
  /** The platform's PATH separator. Injected so the plan is testable on any host. */
  readonly pathSeparator?: string
}

/** The result of composing: the plan plus the flat environment to hand to a child. */
export interface ComposedEnvironment {
  readonly plan: EnvPlan
  /** The exact environment for a child process: every variable, plus the composed PATH. */
  readonly env: Record<string, string>
  /** The composed PATH string, in order. */
  readonly path: string
  /** The tools that resolved to a probed toolchain, with the reason for each. */
  readonly resolved: readonly ResolvedTool[]
  /** The tools the project asked for that have NO probed toolchain. */
  readonly unresolved: readonly UnresolvedTool[]
}

export interface ResolvedTool {
  readonly tool: EnvToolId
  readonly toolchainId: string
  readonly version: string | null
  readonly path: string
  readonly source: EnvToolchainSource
  readonly reason: string
}

export interface UnresolvedTool {
  readonly tool: EnvToolId
  readonly reason: string
}

/** The ecosystem names the composer understands, mapped to their tool id. */
const ECOSYSTEM_TOOL: Readonly<Record<string, EnvToolId>> = {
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

/** The variables E11 requires the composer to resolve. */
export const COMPOSED_HOME_VARIABLES = [
  'JAVA_HOME',
  'GOROOT',
  'DOTNET_ROOT',
  'VIRTUAL_ENV',
  'GOTOOLCHAIN'
] as const

/** The proxy and CA variables E11 requires. */
export const COMPOSED_PROXY_VARIABLES = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'SSL_CERT_FILE',
  'REQUESTS_CA_BUNDLE',
  'NODE_EXTRA_CA_CERTS',
  'CURL_CA_BUNDLE'
] as const

/**
 * Variables that are never inherited into a child: the provider's own credentials.
 *
 * The rule itself lives in `@openassist/shared-contracts` so the desktop spawn helper and the
 * probe engine enforce the SAME list — three byte-identical copies of a security rule is
 * how a security rule drifts.
 */

/**
 * The version of a toolchain, compared against a constraint.
 *
 * The constraint syntax the PRD's manifests use is small: `>=3.12`, `20.11.x`, `^18.0.0`,
 * `~3.10`, `21`. A constraint that cannot be understood is NOT treated as satisfied or
 * violated: it is reported as unknown so the UI can say "this constraint was not
 * understood" instead of silently picking a runtime.
 */
export type ConstraintVerdict = 'satisfied' | 'violated' | 'unknown'

export const compareVersionToConstraint = (
  version: string | null,
  constraint: string | null
): ConstraintVerdict => {
  if (constraint === null) return 'unknown'
  const trimmed = constraint.trim()
  if (trimmed.length === 0) return 'unknown'
  if (trimmed.includes('||')) {
    const verdicts = trimmed.split('||').map(part => compareVersionToConstraint(version, part))
    return verdicts.includes('satisfied') ? 'satisfied' : verdicts.every(verdict => verdict === 'violated') ? 'violated' : 'unknown'
  }
  const combined = trimmed.replace(/([<>~=^]+)\s+(?=\d)/gu, '$1').split(/\s*,\s*|\s+(?=[<>~=^]|\d)/u).filter(Boolean)
  if (combined.length > 1) {
    const verdicts = combined.map(part => compareVersionToConstraint(version, part))
    return verdicts.includes('violated') ? 'violated' : verdicts.every(verdict => verdict === 'satisfied') ? 'satisfied' : 'unknown'
  }
  if (version === null) return 'violated'
  const actual = parseVersionParts(version)
  if (actual === null) return 'unknown'

  const operatorMatch = /^(>=|<=|>|<|==|=|\^|~)?\s*(.+)$/.exec(trimmed)
  if (operatorMatch === null) return 'unknown'
  const operator = operatorMatch[1] ?? '='
  const rawTarget = (operatorMatch[2] ?? '').trim()
  const wildcard = /^(.*?)x(\.x)*$/.exec(rawTarget)
  const targetText = wildcard?.[1] ?? rawTarget
  const target = parseVersionParts(targetText)
  if (target === null) return 'unknown'

  const comparison = compareVersionParts(actual, target)
  const isWildcard = wildcard !== null

  switch (operator) {
    case '>=':
      return comparison >= 0 ? 'satisfied' : 'violated'
    case '<=':
      return comparison <= 0 ? 'satisfied' : 'violated'
    case '>':
      return comparison > 0 ? 'satisfied' : 'violated'
    case '<':
      return comparison < 0 ? 'satisfied' : 'violated'
    case '==':
    case '=':
      if (isWildcard) {
        return actual.slice(0, target.length).join('.') === target.join('.')
          ? 'satisfied'
          : 'violated'
      }
      // A partial version is a prefix match: "21" means 21.x.x, which is what a
      // manifest that pins only the major version means.
      if (target.length < actual.length) {
        const prefix = actual.slice(0, target.length)
        return compareVersionParts(prefix, target) === 0 ? 'satisfied' : 'violated'
      }
      return comparison === 0 ? 'satisfied' : 'violated'
    case '^':
      // Caret: the first non-zero part may not increase.  ^1.2.3 → >=1.2.3 <2.0.0;
      // ^0.2.3 → >=0.2.3 <0.3.0; ^0.0.3 → exactly 0.0.3.
      if (comparison < 0) return 'violated'
      if (target[0] !== 0) {
        return actual[0] === target[0] ? 'satisfied' : 'violated'
      }
      if (target.length > 1 && target[1] !== 0) {
        return actual[0] === 0 && actual[1] === target[1] ? 'satisfied' : 'violated'
      }
      return actual[0] === 0 && actual[1] === target[1] && actual[2] === target[2]
        ? 'satisfied'
        : 'violated'
    case '~':
      // Tilde: patch-level changes are allowed, minor-level changes are not.
      if (comparison < 0) return 'violated'
      return actual[0] === target[0] && actual[1] === target[1] ? 'satisfied' : 'violated'
    default:
      return 'unknown'
  }
}

/** `22.11.0` → `[22, 11, 0]`; `3.12` → `[3, 12]`. */
const parseVersionParts = (text: string): number[] | null => {
  const match = /^v?(\d+(?:\.\d+)*)/.exec(text.trim())
  if (match?.[1] === undefined) return null
  return match[1].split('.').map((part) => Number.parseInt(part, 10))
}

const compareVersionParts = (a: readonly number[], b: readonly number[]): number => {
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0
    const right = b[index] ?? 0
    if (left !== right) return left < right ? -1 : 1
  }
  return 0
}

/**
 * The directory that holds a toolchain's executables.
 *
 * The composer derives this from the toolchain's executable path rather than from a
 * store layout assumption, because the sources differ: a `path` candidate is
 * `C:\Program Files\nodejs\node.exe` (the directory IS the bin dir), while a `store`
 * candidate is `...\store\node\22.11.0\node.exe` (the bin dir is the version root).
 * The only reliable rule that works for both is: the directory that contains the
 * executable, plus its parent when the executable sits in a `bin`/`bin` subdirectory
 * convention that the tool expects.
 */
const binDirectoryFor = (toolchain: ComposerToolchain): string => {
  const separatorIndex = Math.max(toolchain.path.lastIndexOf('/'), toolchain.path.lastIndexOf('\\'))
  const directory = separatorIndex <= 0 ? toolchain.path : toolchain.path.slice(0, separatorIndex)
  // A tool whose executable lives in a `bin` directory also wants its parent on the
  // PATH (that parent is the install root, which is where `GOROOT`-style tools and
  // version managers expect to find their siblings).
  const parent = parentDirectory(directory)
  if (parent === null) return directory
  const leaf = directory.slice(parent.length + 1).toLowerCase()
  return leaf === 'bin' ? parent : directory
}

const parentDirectory = (path: string): string | null => {
  const separatorIndex = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  if (separatorIndex <= 0) return null
  return path.slice(0, separatorIndex)
}

/**
 * Pick the toolchain for a tool.
 *
 * Preference order, and the reason for each step:
 *  1. A PROBED toolchain that satisfies the constraint wins. `probed` is required —
 *     an unverified candidate never reaches a child's PATH (ER1).
 *  2. Among satisfying candidates, the store comes first (E5.2's priority), then a
 *     project venv, then a version manager, then a plain PATH entry, then a standard
 *     install location.
 *  3. An incompatible runtime stays unresolved; having some executable is not
 *     permission to ignore the project's declared version requirement.
 */
const selectToolchain = (
  tool: EnvToolId,
  candidates: readonly ComposerToolchain[],
  constraint: string | null,
  preferredId: string | null
): { readonly toolchain: ComposerToolchain | null; readonly reason: string; readonly outdated: boolean } => {
  const probed = candidates.filter((candidate) => candidate.probed)
  if (probed.length === 0) {
    return { toolchain: null, reason: 'No candidate for this tool has passed a probe.', outdated: false }
  }

  // E16: a saved default is a preference, never a promotion. It is considered only
  // when the named candidate itself passed a probe; when the row is gone or unprobed
  // the plan says so instead of silently using something else.
  const preferred = preferredId === null
    ? undefined
    : probed.find((candidate) => candidate.id === preferredId)
  const preferredGap = preferredId === null || preferred !== undefined
    ? ''
    : candidates.some((candidate) => candidate.id === preferredId)
      ? ` The saved default ${tool} runtime is no longer usable because it has not passed a probe.`
      : ` The saved default ${tool} runtime no longer exists.`

  const satisfying = probed.filter(
    (candidate) => compareVersionToConstraint(candidate.version, constraint) === 'satisfied'
  )
  if (satisfying.length > 0) {
    if (preferred !== undefined && satisfying.includes(preferred)) {
      return {
        toolchain: preferred,
        reason: `Selected as the default ${tool} runtime.${constraint === null ? '' : ` It satisfies ${constraint}.`}`,
        outdated: false
      }
    }
    const best = sortByPreference(satisfying)[0] as ComposerToolchain
    const ignoredDefault = preferred === undefined
      ? preferredGap
      : ` The saved default ${tool} runtime does not satisfy ${constraint}, so it was not used.`
    return {
      toolchain: best,
      reason:
        constraint === null
          ? `Highest-priority probed ${tool} candidate.${preferredGap}`
          : `Probed ${tool} ${best.version ?? 'version unknown'} satisfies ${constraint}.${ignoredDefault}`,
      outdated: false
    }
  }

  const verdicts = probed.map((candidate) => compareVersionToConstraint(candidate.version, constraint))
  if (verdicts.every((verdict) => verdict === 'unknown')) {
    if (preferred !== undefined) {
      return {
        toolchain: preferred,
        reason: `Selected as the default ${tool} runtime; the constraint "${constraint}" was not understood.`,
        outdated: false
      }
    }
    const best = sortByPreference(probed)[0] as ComposerToolchain
    return {
      toolchain: best,
      reason: `The constraint "${constraint}" was not understood; the highest-priority probed ${tool} was used.${preferredGap}`,
      outdated: false
    }
  }

  return {
    toolchain: null,
    reason: `No probed ${tool} satisfies ${constraint}; select or install a compatible runtime. No incompatible candidate was substituted.`,
    outdated: true
  }
}

/** E5.2's discovery priority, applied to the candidates that are actually usable. */
const SOURCE_RANK: Readonly<Record<EnvToolchainSource, number>> = {
  store: 0,
  venv: 1,
  'version-manager': 2,
  path: 3,
  standard: 4,
  registry: 5
}

const sortByPreference = (candidates: readonly ComposerToolchain[]): ComposerToolchain[] =>
  [...candidates].sort((a, b) => {
    const rank = (SOURCE_RANK[a.source] ?? 99) - (SOURCE_RANK[b.source] ?? 99)
    if (rank !== 0) return rank
    return a.path.localeCompare(b.path)
  })

/**
 * Compose the environment for one process.
 *
 * The plan is deterministic: the same input always produces the same output, which is
 * what makes the E2 acceptance ("the same workspace Node/Python/Java path reported by
 * terminal/run/LSP/DAP/agent/Git") checkable rather than a matter of luck.
 */
export const composeEnvironment = (input: ComposeEnvironmentInput): ComposedEnvironment => {
  const separator = input.pathSeparator ?? (process.platform === 'win32' ? ';' : ':')
  const now = input.now ?? Date.now()

  const variables: EnvEntry[] = []
  const pathEntries: EnvPathEntry[] = []
  const resolved: ResolvedTool[] = []
  const unresolved: UnresolvedTool[] = []

  // --- 1. The inherited environment -----------------------------------------
  // Everything the parent had is inherited EXCEPT the provider's own credentials
  // and except PATH, which is composed below in the PRD's order.
  const inherited: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.baseEnv)) {
    if (value === undefined) continue
    if (isSensitiveEnvKey(key)) continue
    if (key === 'PATH' || key === 'Path') continue
    inherited[key] = value
  }

  // --- 2. Project-local entries come FIRST on the PATH (E11) ------------------
  // E11's exact order: "PATH prepends, in order: project venv or bin dirs, then store
  // toolchain bins for the resolved versions. Then the user's inherited PATH." So the
  // project's virtual environment and its own bin dirs go first, the toolchain bins go
  // next, and the inherited PATH goes last.
  const venvRequirement = input.requirements.find((requirement) => requirement.venvPath != null)
  const venvPath = venvRequirement?.venvPath ?? null
  if (venvPath !== null) {
    for (const [directory, label] of [
      [joinPath(venvPath, 'bin'), 'bin'],
      [joinPath(venvPath, 'Scripts'), 'Scripts']
    ] as const) {
      if (pathEntries.some((entry) => entry.directory === directory)) continue
      pathEntries.push({
        directory,
        origin: 'venv',
        reason: `Project virtual environment (${venvPath}, ${label})`
      })
    }
  }
  for (const entry of projectPathEntries(input.requirements)) pathEntries.push(entry)

  // --- 3. Resolve each required tool ----------------------------------------
  const byTool = new Map<EnvToolId, ComposerToolchain[]>()
  for (const toolchain of input.toolchains) {
    const list = byTool.get(toolchain.tool) ?? []
    list.push(toolchain)
    byTool.set(toolchain.tool, list)
  }

  const requirementsByTool = new Map<EnvToolId, ComposerRequirement>()
  for (const requirement of input.requirements) {
    const tool = ECOSYSTEM_TOOL[requirement.ecosystem.trim().toLowerCase()]
    if (tool === undefined) continue
    if (!requirementsByTool.has(tool)) requirementsByTool.set(tool, requirement)
  }

  // The tools that have a candidate but no project requirement still get resolved:
  // a workspace that runs `git` needs git on the PATH, requirement or not. A tool
  // whose ONLY candidate is unprobed is resolved too, so the plan can SAY so —
  // "a candidate exists but it was never verified" — instead of staying silent.
  const toolsToResolve = new Set<EnvToolId>(requirementsByTool.keys())
  for (const toolchain of input.toolchains) {
    toolsToResolve.add(toolchain.tool)
  }

  for (const tool of [...toolsToResolve].sort()) {
    const requirement = requirementsByTool.get(tool)
    const constraint = requirement?.runtimeConstraint ?? null
    const candidates = byTool.get(tool) ?? []
    const selection = selectToolchain(
      tool,
      candidates,
      constraint,
      input.preferredToolchainIds?.[tool] ?? null
    )
    if (selection.toolchain === null) {
      const unverified = candidates.length > 0
      unresolved.push({
        tool,
        reason: selection.outdated ? selection.reason : requirement === undefined
          ? unverified
            ? `A ${tool} candidate was found but never passed a probe, so it cannot be used.`
            : `No probed ${tool} is available on this machine.`
          : unverified
            ? `A ${tool} candidate was found but never passed a probe, so ${requirement.runtimeConstraint ?? 'the project requirement'} cannot be satisfied.`
            : `No probed ${tool} is available on this machine, so ${requirement.runtimeConstraint ?? 'the project requirement'} cannot be satisfied.`
      })
      continue
    }
    const toolchain = selection.toolchain
    resolved.push({
      tool,
      toolchainId: toolchain.id,
      version: toolchain.version,
      path: toolchain.path,
      source: toolchain.source,
      reason: selection.reason
    })
    // Store/toolchain bins come after the project's own dirs but before the
    // inherited PATH (E11's order).
    const binDirectory = binDirectoryFor(toolchain)
    if (!pathEntries.some((entry) => entry.directory === binDirectory)) {
      pathEntries.push({
        directory: binDirectory,
        origin: originForSource(toolchain.source),
        reason: `${tool} ${toolchain.version ?? 'version unknown'} (${toolchain.source})`
      })
    }
  }

  // --- 4. The project's virtual environment ---------------------------------
  // The PATH entries were prepended in step 2; the variable is set here.
  if (venvPath !== null) {
    variables.push({
      key: 'VIRTUAL_ENV',
      value: venvPath,
      origin: 'project',
      reason: `Project virtual environment${venvRequirement?.constraintSource == null ? '' : ` (from ${venvRequirement.constraintSource})`}`
    })
  }

  // --- 5. The toolchain home variables E11 names ----------------------------
  for (const [tool, variable] of [
    ['jdk', 'JAVA_HOME'],
    ['go', 'GOROOT'],
    ['dotnet', 'DOTNET_ROOT']
  ] as const) {
    const match = resolved.find((entry) => entry.tool === tool)
    if (match === undefined) continue
    const home = homeDirectoryFor(match.path)
    if (home === null) continue
    variables.push({
      key: variable,
      value: home,
      origin: originForSource(match.source),
      reason: match.reason
    })
  }

  // GOTOOLCHAIN: Go reads it to pick a toolchain. When the resolved Go toolchain
  // pins a version, the variable names it so a child `go` invocation agrees with
  // the toolchain the composer picked.
  const go = resolved.find((entry) => entry.tool === 'go')
  if (go?.version != null) {
    variables.push({
      key: 'GOTOOLCHAIN',
      value: go.version.startsWith('go') ? go.version : `go${go.version}`,
      origin: originForSource(go.source),
      reason: go.reason
    })
  }

  // --- 6. Proxy and CA variables --------------------------------------------
  for (const [key, value] of Object.entries(input.platformProfile?.proxy ?? {})) {
    if (value === undefined || value.length === 0) continue
    variables.push({
      key,
      value,
      origin: 'system',
      reason: 'Proxy setting detected on this machine.'
    })
  }
  const caSource = input.platformProfile?.caSource ?? null
  if (caSource === 'env') {
    const caBundle = inherited['SSL_CERT_FILE'] ?? inherited['REQUESTS_CA_BUNDLE'] ?? inherited['CURL_CA_BUNDLE']
    if (caBundle !== undefined) {
      variables.push({
        key: 'SSL_CERT_FILE',
        value: caBundle,
        origin: 'system',
        reason: 'A custom certificate bundle was found in the environment.'
      })
    }
  }

  // --- 7. The inherited environment, with the composed variables on top ------
  const env: Record<string, string> = { ...inherited }
  for (const entry of variables) env[entry.key] = entry.value

  // --- 8. The inherited PATH goes LAST (E11) --------------------------------
  const inheritedPath = readPath(input.baseEnv)
  const inheritedDirectories = inheritedPath
    .split(separator)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  for (const directory of inheritedDirectories) {
    if (pathEntries.some((entry) => entry.directory === directory)) continue
    pathEntries.push({
      directory,
      origin: 'inherited',
      reason: "Inherited from the parent process's PATH."
    })
  }

  const path = pathEntries.map((entry) => entry.directory).join(separator)
  const pathKey = pathKeyFor(input.baseEnv)
  env[pathKey] = path

  // --- 9. The variable list the UI shows ------------------------------------
  // E11 asks for the composed variables — PATH, the *_HOME overrides, proxy and CA —
  // each labelled with its origin. The inherited variables are NOT listed one by
  // one: they are passed through untouched, they are not the composer's output, and
  // a host with a hundred inherited variables would swamp the list. The PATH is
  // listed separately in `path`, with an origin for every directory.
  const shownVariables: EnvEntry[] = [...variables].sort((a, b) => a.key.localeCompare(b.key))

  const plan = envPlanSchema.parse({
    workspaceRoot: input.workspaceRoot,
    variables: shownVariables,
    path: pathEntries,
    resolved: resolved.map((entry) => ({
      tool: entry.tool,
      toolchainId: entry.toolchainId,
      version: entry.version,
      path: entry.path,
      source: entry.source,
      reason: entry.reason
    })),
    computedAt: now
  })

  return { plan, env, path, resolved, unresolved }
}

/**
 * The exact shell commands that reproduce this environment outside SXCLAW (E11:
 * "The 'Copy as shell export' button produces the exact commands").
 *
 * This is a pure projection of the plan; it never runs anything.
 */
export const planAsShellExports = (
  plan: EnvPlan,
  options: { readonly shell?: 'posix' | 'powershell'; readonly pathSeparator?: string } = {}
): string[] => {
  const separator = options.pathSeparator ?? (process.platform === 'win32' ? ';' : ':')
  const powershell = options.shell === 'powershell' || (options.shell === undefined && process.platform === 'win32')
  const lines: string[] = []
  for (const entry of plan.variables) {
    if (entry.key === 'PATH' || entry.key === 'Path') continue
    lines.push(
      powershell
        ? `$env:${entry.key} = '${entry.value.replaceAll("'", "''")}'`
        : `export ${entry.key}='${entry.value.replaceAll("'", "'\\''")}'`
    )
  }
  lines.push(
    powershell
      ? `$env:PATH = '${plan.path.map((entry) => entry.directory).join(separator).replaceAll("'", "''")}'`
      : `export PATH='${plan.path.map((entry) => entry.directory).join(separator).replaceAll("'", "'\\''")}'`
  )
  return lines
}

const originForSource = (source: EnvToolchainSource): EnvOrigin => {
  switch (source) {
    case 'store':
      return 'store'
    case 'venv':
      return 'venv'
    case 'version-manager':
      return 'system'
    case 'path':
    case 'standard':
    case 'registry':
      return 'system'
    default:
      return 'system'
  }
}

/**
 * The project's own bin directories, which E11 puts FIRST on the PATH.
 *
 * The analyzer (E7) decides which of them actually exist, so the composer takes the
 * list as given and never probes the filesystem itself.
 */
const projectPathEntries = (requirements: readonly ComposerRequirement[]): EnvPathEntry[] => {
  const entries: EnvPathEntry[] = []
  for (const requirement of requirements) {
    for (const directory of requirement.projectBinDirs ?? []) {
      if (entries.some((entry) => entry.directory === directory)) continue
      entries.push({
        directory,
        origin: 'project',
        reason: `Project directory${requirement.constraintSource === null ? '' : ` (from ${requirement.constraintSource})`}`
      })
    }
  }
  return entries
}

const joinPath = (base: string, child: string): string => {
  if (base.endsWith('/') || base.endsWith('\\')) return `${base}${child}`
  return `${base}/${child}`
}

/**
 * The PATH variable's key, keeping the casing the host already uses.
 *
 * Windows spells it `Path` and the variable block is case-insensitive, so writing
 * BOTH `PATH` and `Path` into a child environment would put two entries for the same
 * variable in the block and leave which one wins to the OS. One key, one value.
 */
const pathKeyFor = (env: NodeJS.ProcessEnv): string => {
  if (env.PATH !== undefined) return 'PATH'
  if (env.Path !== undefined) return 'Path'
  if (env.path !== undefined) return 'path'
  return process.platform === 'win32' ? 'Path' : 'PATH'
}

const readPath = (env: NodeJS.ProcessEnv): string => {
  return env.PATH ?? env.Path ?? env.path ?? ''
}

/**
 * The home directory of a toolchain, derived from its executable path.
 *
 * `C:\jdk-21\bin\java.exe` → `C:\jdk-21`; `C:\Program Files\nodejs\node.exe` → `C:\Program
 * Files\nodejs`. The rule is the tool's own convention: a `bin`/`Scripts` segment
 * marks the install root one level up.
 */
const homeDirectoryFor = (executablePath: string): string | null => {
  const separatorIndex = Math.max(executablePath.lastIndexOf('/'), executablePath.lastIndexOf('\\'))
  if (separatorIndex <= 0) return null
  const directory = executablePath.slice(0, separatorIndex)
  const lastSegment = directory.slice(Math.max(directory.lastIndexOf('/'), directory.lastIndexOf('\\')) + 1).toLowerCase()
  if (lastSegment === 'bin' || lastSegment === 'scripts') {
    return parentDirectory(directory)
  }
  return directory
}
