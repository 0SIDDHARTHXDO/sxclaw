/**
 * The Environment Service (E2's "Environment Service (backend)").
 *
 * E2 puts twelve components behind one typed IPC boundary; this file is the part of
 * that service the spawn paths need TODAY: it owns the composed environment and hands
 * the SAME plan to every consumer.
 *
 * The design rule that matters (E2's "main rule"): "every process SXCLAW starts goes
 * through the Env Composer, so all of them use the same resolved environment." So this
 * service does NOT offer a per-caller environment. It offers ONE composed environment
 * per workspace, and the terminal, the task runner, Git, LSP, DAP and the agent's exec
 * tools all read it.
 *
 * Honesty rules it inherits and keeps:
 *
 *  - A toolchain only reaches a child when a probe PASSED for it (ER1). An unverified
 *    candidate is reported as unresolved, never put on a child's PATH.
 *  - Nothing here mutates the host: the global PATH is never edited, the store reaches
 *    a process by per-process env injection only (ER4). Exposing the store to other
 *    terminals is a separate, explicitly consented operation (E11's "System exposure").
 *  - A refresh that could not discover or probe something says so in the returned
 *    notes; it never fabricates a healthy runtime.
 */

import {
  chooseVersionFile,
  composeEnvironment,
  discoverToolchains,
  environmentPlanId,
  probePlatform,
  probeToolchain,
  renderVersionFile,
  type ComposedEnvironment,
  type ComposerRequirement,
  type ComposerToolchain
} from '@openassist/environment'
import {
  envHealthSummarySchema,
  envPinPreviewResultSchema,
  envPinToolSchema,
  ENV_DEFAULT_RUNTIMES_SETTING_KEY,
  envDefaultRuntimesSchema,
  type EnvDefaultRuntime,
  type EnvDefaultRuntimeInput,
  type EnvHealthSummary,
  type EnvPinApplyInput,
  type EnvPinFilePlan,
  type EnvPinPreviewInput,
  type EnvPinPreviewResult,
  type EnvPinTool,
  type EnvPlatformProfile,
  type EnvProjectRequirement,
  type EnvToolchain,
  type EnvToolId
} from '@openassist/shared-contracts'
import { ToolchainSelections } from './toolchain-selections'
import type { EnvironmentRepository } from '@openassist/database'
import { sanitiseEnv } from './process-utils'
import { createHash } from 'node:crypto'
import {
  type Dirent,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, delimiter, dirname, join, relative } from 'node:path'

export interface EnvironmentSettingsStore {
  get<T>(key: string, schema: { parse(value: unknown): T }): T | undefined
  set(key: string, value: unknown): void
}

export interface EnvironmentServiceOptions {
  readonly database: { readonly environment: EnvironmentRepository }
  /**
   * E16's per-tool default runtime lives in SXCLAW's existing `settings` table. The
   * narrow interface keeps the service testable and avoids a second store.
   */
  readonly settings?: EnvironmentSettingsStore
  /** Overridable in tests; defaults to process.env. */
  readonly baseEnv?: NodeJS.ProcessEnv
  /** The store root the platform probe measures free space against. */
  readonly storeRoot?: string
  /**
   * The workspace a pin may write to. E15 writes only inside the OPEN project, so the
   * active workspace is read from the same record the shell uses - not from the
   * renderer's input, which would make any path writable.
   */
  readonly getActiveWorkspaceRoot?: () => string | null
  /** The active workspace's trust. Untrusted/unknown means no write, with no exception. */
  readonly getWorkspaceTrust?: () => 'untrusted' | 'trusted'
  /**
   * The stable id used for the `env_plans.workspace_id` record. The desktop passes the
   * same non-path identity the Run Ledger uses; tests get a deterministic default.
   */
  readonly workspaceIdFor?: (workspaceRoot: string) => string
}

/** A typed pin refusal. The renderer maps the code to localized copy. */
export interface EnvironmentPinError {
  readonly code: string
  readonly message: string
}

type PinGuard = { readonly ok: true; readonly root: string } | { readonly ok: false; readonly error: EnvironmentPinError }

export type EnvironmentPinResult =
  | { readonly ok: true; readonly data: EnvPinFilePlan }
  | { readonly ok: false; readonly error: EnvironmentPinError }

/** E16: a typed "Set default" refusal, or the persisted preference list. */
export type EnvironmentDefaultRuntimeResult =
  | { readonly ok: true; readonly defaults: readonly EnvDefaultRuntime[] }
  | { readonly ok: false; readonly error: EnvironmentPinError }

export interface EnvironmentRefreshResult {
  /** The platform facts, or null when the probe could not produce a profile. */
  readonly profile: EnvPlatformProfile | null
  /** Every candidate found, including the ones that failed their probe. */
  readonly toolchains: readonly EnvToolchain[]
  /** The health counts across the eight E17 states. */
  readonly health: EnvHealthSummary
  /** The active workspace's requirements (E7), with the source of each constraint. */
  readonly requirements: readonly EnvProjectRequirement[]
  /** E16: the user's per-tool default runtime preferences. */
  readonly defaults: readonly EnvDefaultRuntime[]
  /** Facts the refresh could not establish, stated plainly. */
  readonly notes: readonly string[]
}

/**
 * The version files a JavaScript project uses to pin its runtime, and the line the
 * constraint came from. E15 shows the reason ("from .nvmrc"), so the composer and the
 * UI both need the SOURCE, not just the constraint.
 */
interface PinnedVersion {
  readonly constraint: string
  readonly source: string
}

/**
 * The shared asdf/mise `.tool-versions` file, parsed into plugin → version.
 *
 * E7 lists it as a fallback for Node and Python. It is NOT the same file as the
 * project's own pin, so every caller must keep the source label precise.
 */
const readToolVersions = (root: string): ReadonlyMap<string, PinnedVersion> => {
  const versions = new Map<string, PinnedVersion>()
  const path = join(root, '.tool-versions')
  if (!existsSync(path)) return versions
  try {
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const line = (lines[index] ?? '').replace(/#.*/, '').trim()
      if (line.length === 0) continue
      const [plugin, ...rest] = line.split(/\s+/)
      if (plugin === undefined || rest.length === 0) continue
      versions.set(plugin.toLowerCase(), {
        constraint: rest.join(' '),
        source: `.tool-versions:${index + 1}`
      })
    }
  } catch {
    // An unreadable .tool-versions is not a constraint.
  }
  return versions
}

const toolVersion = (root: string, plugins: readonly string[]): PinnedVersion | null => {
  const versions = readToolVersions(root)
  for (const plugin of plugins) {
    const found = versions.get(plugin)
    if (found !== undefined) return found
  }
  return null
}

const readPinnedVersion = (root: string): PinnedVersion | null => {
  // `.nvmrc` holds a bare version ("22.11.0"); `package.json` holds
  // `engines.node`; `.node-version` holds a bare version too. `.tool-versions`
  // is the shared asdf/mise fallback and comes before `engines`.
  for (const file of ['.nvmrc', '.node-version'] as const) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    try {
      const text = readFileSync(path, 'utf8').trim()
      if (text.length === 0) continue
      return { constraint: text, source: file }
    } catch {
      // An unreadable file is not a constraint; keep looking.
    }
  }
  const fromToolVersions = toolVersion(root, ['nodejs', 'node'])
  if (fromToolVersions !== null) return fromToolVersions
  const packageJsonPath = join(root, 'package.json')
  if (existsSync(packageJsonPath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null && 'engines' in parsed) {
        const engines = (parsed as { engines?: unknown }).engines
        if (typeof engines === 'object' && engines !== null) {
          const node = (engines as { node?: unknown }).node
          if (typeof node === 'string' && node.trim().length > 0) {
            return { constraint: node.trim(), source: 'package.json:engines.node' }
          }
        }
      }
    } catch {
      // A malformed package.json is not a constraint.
    }
  }
  return null
}

/** The Python version a project pins, with the file and line it came from. */
const readPythonRequirement = (root: string): { constraint: string | null; source: string | null } => {
  // `.python-version` is the file pyenv/uv read, and the one E15's "Pin for this
  // project" writes. It wins over a pyproject range because it is an exact pin.
  const pinned = join(root, '.python-version')
  if (existsSync(pinned)) {
    try {
      const text = readFileSync(pinned, 'utf8').trim()
      if (text.length > 0) return { constraint: text, source: '.python-version' }
    } catch {
      // An unreadable pin is not a constraint.
    }
  }
  const pyproject = join(root, 'pyproject.toml')
  if (existsSync(pyproject)) {
    let text: string
    try {
      text = readFileSync(pyproject, 'utf8')
    } catch {
      text = ''
    }
    const lines = text.split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? ''
      const match = /requires-python\s*=\s*["']([^"']+)["']/.exec(line)
      if (match?.[1] !== undefined) {
        return { constraint: match[1], source: `pyproject.toml:${index + 1}` }
      }
    }
  }
  const fromToolVersions = toolVersion(root, ['python', 'python3'])
  if (fromToolVersions !== null) {
    return { constraint: fromToolVersions.constraint, source: fromToolVersions.source }
  }
  return { constraint: null, source: null }
}

/** The Go version a project pins (`go 1.22` in go.mod). */
const readGoRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const goMod = join(root, 'go.mod')
  if (!existsSync(goMod)) return { constraint: null, source: null }
  try {
    const lines = readFileSync(goMod, 'utf8').split(/\r?\n/)
    // E7: the `toolchain` directive wins over the minimum `go` directive. The
    // toolchain line names an exact toolchain ("go1.23.0"), so it is not widened
    // to a range; the `go` line is a minimum and is rendered as ">=1.22".
    for (let index = 0; index < lines.length; index += 1) {
      const match = /^toolchain\s+(\S+)\s*$/.exec((lines[index] ?? '').trim())
      if (match?.[1] !== undefined) {
        return { constraint: match[1], source: `go.mod:${index + 1}` }
      }
    }
    for (let index = 0; index < lines.length; index += 1) {
      const match = /^go\s+(\d+(?:\.\d+)*)\s*$/.exec((lines[index] ?? '').trim())
      if (match?.[1] !== undefined) {
        return { constraint: `>=${match[1]}`, source: `go.mod:${index + 1}` }
      }
    }
  } catch {
    // An unreadable go.mod is not a constraint.
  }
  return { constraint: null, source: null }
}

const lineOf = (text: string, index: number): number => text.slice(0, Math.max(0, index)).split(/\r?\n/).length

/** The first match among a list of patterns, with the file and line it came from. */
const firstConstraint = (
  file: string,
  text: string,
  patterns: readonly RegExp[]
): { constraint: string | null; source: string | null } => {
  let best: { index: number; value: string; pattern: number } | null = null
  for (let patternIndex = 0; patternIndex < patterns.length; patternIndex += 1) {
    const pattern = patterns[patternIndex]
    if (pattern === undefined) continue
    const match = pattern.exec(text)
    if (match?.[1] === undefined) continue
    // Pattern order is precedence order, not file position: the first pattern
    // that matches wins even if a lower-priority property appears earlier.
    if (best === null || patternIndex < best.pattern) {
      best = { index: match.index, value: match[1].trim(), pattern: patternIndex }
    }
  }
  return best === null
    ? { constraint: null, source: null }
    : { constraint: best.value, source: `${file}:${lineOf(text, best.index)}` }
}

/** The JDK a project pins (POM release/target, Gradle toolchain, then version files). */
const readJavaRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const pom = join(root, 'pom.xml')
  if (existsSync(pom)) {
    try {
      const text = readFileSync(pom, 'utf8')
      // E7: compiler release/target first. `maven.compiler.release` is the modern
      // property; `maven.compiler.target` is the older equivalent.
      const found = firstConstraint('pom.xml', text, [
        /<maven\.compiler\.release>\s*([^<]+)\s*<\/maven\.compiler\.release>/,
        /<java\.version>\s*([^<]+)\s*<\/java\.version>/,
        /<maven\.compiler\.target>\s*([^<]+)\s*<\/maven\.compiler\.target>/,
        /<maven\.compiler\.source>\s*([^<]+)\s*<\/maven\.compiler\.source>/
      ])
      if (found.constraint !== null) return { constraint: `>=${found.constraint}`, source: found.source }
    } catch {
      // An unreadable pom is not a constraint.
    }
  }
  for (const file of ['build.gradle', 'build.gradle.kts'] as const) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    try {
      const text = readFileSync(path, 'utf8')
      const found = firstConstraint(file, text, [
        /languageVersion\s*=\s*JavaLanguageVersion\.of\(\s*(\d+)\s*\)/,
        /JavaLanguageVersion\.of\(\s*(\d+)\s*\)/,
        /sourceCompatibility\s*=\s*['"]?(?:JavaVersion\.VERSION_)?(\d+(?:\.\d+)?)['"]?/,
        /JavaVersion\.VERSION_(\d+)/
      ])
      if (found.constraint !== null) return { constraint: `>=${found.constraint}`, source: found.source }
    } catch {
      // An unreadable Gradle file is not a constraint.
    }
  }
  // E7's fallbacks: `.java-version`, then an SDKMAN environment line.
  for (const file of ['.java-version', '.sdkmanrc'] as const) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    try {
      const text = readFileSync(path, 'utf8')
      const lines = text.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        const value = file === '.sdkmanrc'
          ? /^\s*java\s*=\s*([^\s#]+)/.exec(lines[index] ?? '')?.[1]
          : (lines[index] ?? '').trim()
        if (value !== undefined && value.length > 0) {
          return { constraint: value, source: `${file}:${index + 1}` }
        }
      }
    } catch {
      // An unreadable version file is not a constraint.
    }
  }
  return { constraint: null, source: null }
}

/** The .NET SDK a project pins (`global.json`). */
const readDotnetRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const globalJson = join(root, 'global.json')
  if (existsSync(globalJson)) {
    try {
      const text = readFileSync(globalJson, 'utf8')
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed === 'object' && parsed !== null) {
        const sdk = (parsed as { sdk?: { version?: unknown; rollForward?: unknown } }).sdk
        if (typeof sdk?.version === 'string' && sdk.version.trim().length > 0) {
          const rollForward = typeof sdk.rollForward === 'string' ? sdk.rollForward : null
          return {
            constraint: `>=${sdk.version.trim()}${rollForward === null ? '' : ` (rollForward ${rollForward})`}`,
            source: 'global.json:sdk.version'
          }
        }
      }
    } catch {
      // A malformed global.json is not a constraint.
    }
  }
  // No global.json: TargetFramework in a project file is the SDK hint E7 accepts.
  try {
    let highest = 0
    let requirement = { constraint: null, source: null } as { constraint: string | null; source: string | null }
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(cs|fs|vb)proj$/iu.test(entry.name)) continue
      const path = join(root, entry.name)
      if (statSync(path).size > 512 * 1024) continue
      const text = readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/gu, comment => comment.replace(/[^\n]/gu, ' '))
      for (const match of text.matchAll(/<TargetFrameworks?>\s*([^<]+)<\/TargetFrameworks?>/giu)) {
        for (const tfm of match[1]!.split(';')) {
          const version = /^net(\d+)\.(\d+)(?:-[\w.]+)?$/iu.exec(tfm.trim())
          if (!version || Number(version[1]) < 5) continue
          const rank = Number(version[1]) * 1000 + Number(version[2])
          if (rank <= highest) continue
          highest = rank
          requirement = { constraint: '>=' + version[1] + '.' + version[2], source: entry.name + ':' + lineOf(text, match.index!) }
        }
      }
    }
    return requirement
  } catch {
    // An unreadable project file is not a constraint.
  }
  return { constraint: null, source: null }
}

/** The project's virtual environment, when it has one (E11: `<root>/.venv`). */
const findProjectVenv = (root: string): string | null => {
  for (const name of ['.venv', 'venv'] as const) {
    const candidate = join(root, name)
    if (!existsSync(candidate)) continue
    try {
      if (!statSync(candidate).isDirectory()) continue
    } catch {
      continue
    }
    // A venv is only a venv if it has the interpreter directory.
    const pythonDir = process.platform === 'win32' ? 'Scripts' : 'bin'
    if (existsSync(join(candidate, pythonDir))) return candidate
  }
  return null
}

/** The project's own bin directories, which E11 puts FIRST on the PATH. */
const findProjectBinDirs = (root: string): string[] => {
  const directories: string[] = []
  const nodeModulesBin = join(root, 'node_modules', '.bin')
  if (existsSync(nodeModulesBin)) directories.push(nodeModulesBin)
  return directories
}

/** The rustup toolchain pin (`rust-toolchain.toml` channel, or the legacy bare file). */
const readRustRequirement = (root: string): { constraint: string | null; source: string | null } => {
  for (const file of ['rust-toolchain.toml', 'rust-toolchain'] as const) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    try {
      const text = readFileSync(path, 'utf8')
      const lines = text.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? ''
        const match = /^\s*channel\s*=\s*["']([^"']+)["']/.exec(line) ?? /^\s*([0-9][^\s#]*)\s*$/.exec(line)
        if (match?.[1] !== undefined) {
          return { constraint: match[1].trim(), source: `${file}:${index + 1}` }
        }
      }
    } catch {
      // An unreadable toolchain file is not a constraint.
    }
  }
  return { constraint: null, source: null }
}

/** The PHP version a composer.json requires (`require.php`, e.g. ">=8.1"). */
const readPhpRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const composer = join(root, 'composer.json')
  if (!existsSync(composer)) return { constraint: null, source: null }
  try {
    const text = readFileSync(composer, 'utf8')
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null) {
      const required = (parsed as { require?: unknown }).require
      if (typeof required === 'object' && required !== null) {
        const php = (required as { php?: unknown }).php
        if (typeof php === 'string' && php.trim().length > 0) {
          const line = text.slice(0, Math.max(0, text.indexOf(`"php"`))).split(/\r?\n/).length
          return { constraint: php.trim(), source: `composer.json:${line}` }
        }
      }
    }
  } catch {
    // A malformed composer.json is not a constraint.
  }
  return { constraint: null, source: null }
}

/** The Ruby version a project pins (`.ruby-version`, then `ruby '3.2.2'` in a Gemfile). */
const readRubyRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const pinned = join(root, '.ruby-version')
  if (existsSync(pinned)) {
    try {
      const text = readFileSync(pinned, 'utf8').trim()
      if (text.length > 0) return { constraint: text, source: '.ruby-version' }
    } catch {
      // An unreadable pin is not a constraint.
    }
  }
  const gemfile = join(root, 'Gemfile')
  if (!existsSync(gemfile)) return { constraint: null, source: null }
  try {
    const lines = readFileSync(gemfile, 'utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const match = /^\s*ruby\s+["']([^"']+)["']/.exec(lines[index] ?? '')
      if (match?.[1] !== undefined) {
        return { constraint: match[1], source: `Gemfile:${index + 1}` }
      }
    }
  } catch {
    // An unreadable Gemfile is not a constraint.
  }
  return { constraint: null, source: null }
}

/** The C/C++ standard a build file declares (E7: a minimum, not a guessed compiler). */
const readCppRequirement = (root: string): { constraint: string | null; source: string | null } => {
  const files = ['CMakeLists.txt', 'meson.build', 'Makefile', 'makefile', 'GNUmakefile'] as const
  for (const file of files) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    try {
      const text = readFileSync(path, 'utf8')
      const found = firstConstraint(file, text, [
        /CMAKE_CXX_STANDARD\s+(?:CACHE\s+\w+\s+)?"?(\d{2})"?/,
        /set\(\s*CMAKE_CXX_STANDARD\s+"?(\d{2})"?\s*\)/,
        /cpp_std\s*=\s*['"]?c\+\+(\d{2})/,
        /-std=c\+\+(\d{2})/,
        /-std=gnu\+\+(\d{2})/
      ])
      if (found.constraint !== null) {
        return { constraint: `c++${found.constraint}`, source: found.source }
      }
    } catch {
      // An unreadable build file is not a constraint.
    }
  }
  return { constraint: null, source: null }
}

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const modifiedAt = (path: string): number => {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

const firstExisting = (root: string, names: readonly string[]): string | null => {
  for (const name of names) {
    if (hasFile(root, name)) return name
  }
  return null
}

/**
 * E7 `depsState`, computed from files only.
 *
 * The rule is deliberately narrow: an install marker (node_modules/.venv) and a
 * lockfile are compared, and "stale" means the lockfile is newer. Nothing is
 * executed and no package manager is consulted, so a false "installed" cannot come
 * from a command's optimistic exit code. A project with neither marker nor lockfile
 * returns null (unknown) rather than pretending it is installed.
 */
/** The number of dependencies + devDependencies declared in the project's package.json; 0 when unreadable or absent. */
const readDeclaredDependencyCount = (root: string): number => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return 0
    const dependencies = (parsed as { dependencies?: Record<string, unknown> }).dependencies ?? {}
    const devDependencies = (parsed as { devDependencies?: Record<string, unknown> }).devDependencies ?? {}
    return Object.keys(dependencies).length + Object.keys(devDependencies).length
  } catch {
    return 0
  }
}

/** The top-level requirement names from a requirements.txt (fs-only, no execution). */
const parseRequirementNames = (root: string): string[] => {
  try {
    const text = readFileSync(join(root, 'requirements.txt'), 'utf8')
    const names: string[] = []
    for (const rawLine of text.split(/\r?\n/u)) {
      const line = rawLine.replace(/#.*$/u, '').trim()
      if (line.length === 0) continue
      // Skip pip directives and URL/VCS requirements: they are not importable names.
      if (/^(-r|-e|--requirement|--editable|--index-url|--extra-index-url|https?:|git\+|file:)/iu.test(line)) continue
      const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?/u.exec(line)
      if (match?.[1] === undefined) continue
      names.push(match[1].toLowerCase().replace(/[._]+/gu, '-'))
      if (names.length >= 200) break
    }
    return names
  } catch {
    return []
  }
}

/** The venv's site-packages directory, if it exists (fs-only). */
const findSitePackages = (venvRoot: string): string | null => {
  if (process.platform === 'win32') {
    const candidate = join(venvRoot, 'Lib', 'site-packages')
    return existsSync(candidate) ? candidate : null
  }
  const libRoot = join(venvRoot, 'lib')
  try {
    for (const entry of readdirSync(libRoot)) {
      if (!entry.startsWith('python')) continue
      const candidate = join(libRoot, entry, 'site-packages')
      if (existsSync(candidate)) return candidate
    }
  } catch {
    // No lib directory: the venv was never populated.
  }
  return null
}

/** Requirement names with no matching distribution directory in the venv. */
const readMissingPythonRequirements = (root: string, venvRoot: string | null): string[] => {
  if (venvRoot === null) return []
  const sitePackages = findSitePackages(venvRoot)
  // An EMPTY site-packages proves nothing is installed yet — report every name.
  const present = new Set<string>()
  if (sitePackages !== null) {
    try {
      for (const entry of readdirSync(sitePackages)) {
        // dist-info/egg-info directories are the distribution marker.
        const match = /^([A-Za-z0-9][A-Za-z0-9._-]*?)-(?:\d[^-]*)\.(?:dist-info|egg-info)$/u.exec(entry)
        if (match?.[1] !== undefined) present.add(match[1].toLowerCase().replace(/[._]+/gu, '-'))
      }
    } catch {
      // Unreadable site-packages: report nothing rather than inventing claims.
      return []
    }
  }
  const missing: string[] = []
  for (const name of parseRequirementNames(root)) {
    if (!present.has(name) && missing.length < 200) missing.push(name)
  }
  return missing
}

const readDepsState = (
  root: string,
  ecosystem: string
): EnvProjectRequirement['depsState'] => {
  const lockfiles = ecosystem === 'node'
    ? ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', 'bun.lock', 'bun.lockb']
    : ecosystem === 'python'
      ? ['uv.lock', 'poetry.lock', 'Pipfile.lock', 'requirements.txt']
      : []
  if (lockfiles.length === 0) return null
  const lockfile = firstExisting(root, lockfiles)
  const marker = ecosystem === 'node' ? join(root, 'node_modules') : findProjectVenv(root)
  // A project that declares NOTHING to install is installed by definition once its
  // lockfile exists: `npm ci` legitimately creates no node_modules when the package
  // set is empty, and calling that "missing" would point the user at an install
  // action that has nothing to do (E26.2 honesty: the state must match reality).
  const declaredEmpty = lockfile !== null && ecosystem === 'node' && readDeclaredDependencyCount(root) === 0
  const installed = (marker !== null && isDirectory(marker)) || declaredEmpty
  if (lockfile === null && !installed) return null
  // Stale is a comparison between two REAL timestamps: a marker that does not exist
  // (the zero-dependency case above) cannot be "older than the lockfile".
  const stale =
    lockfile !== null && marker !== null && isDirectory(marker) &&
    modifiedAt(join(root, lockfile)) > modifiedAt(marker)
  const missing: string[] = []
  if (ecosystem === 'node') {
    const packageJson = join(root, 'package.json')
    if (existsSync(packageJson)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(packageJson, 'utf8'))
        if (typeof parsed === 'object' && parsed !== null) {
          const declared: Record<string, unknown> = {
            ...((parsed as { dependencies?: Record<string, unknown> }).dependencies ?? {}),
            ...((parsed as { devDependencies?: Record<string, unknown> }).devDependencies ?? {})
          }
          if (installed) {
            for (const name of Object.keys(declared)) {
              if (missing.length >= 200) break
              if (!existsSync(join(root, 'node_modules', name, 'package.json'))) missing.push(name)
            }
          }
        }
      } catch {
        // A malformed manifest cannot produce a missing-package claim.
      }
    }
  } else if (ecosystem === 'python' && installed) {
    // E9.2 honesty: a venv exists, but that does NOT mean the requirements are in it.
    // The top-level requirement names are checked against the venv's real
    // site-packages entries, so depsState says "stale" until they are actually there.
    missing.push(...readMissingPythonRequirements(root, marker))
  }
  return {
    installed,
    missing,
    stale,
    lockfile,
    manifest: ecosystem === 'node' ? 'package.json' : firstExisting(root, ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'])
  }
}

const hasFile = (root: string, name: string): boolean => existsSync(join(root, name))

const hasAnyFile = (root: string, names: readonly string[]): boolean => names.some((name) => hasFile(root, name))

/** True when the root contains a file with one of these extensions (case-insensitive). */
const hasFileWithExtension = (root: string, extensions: readonly string[]): boolean => {
  try {
    return readdirSync(root, { withFileTypes: true }).some(
      (entry) => entry.isFile() && extensions.some((extension) => entry.name.toLowerCase().endsWith(extension))
    )
  } catch {
    return false
  }
}

/**
 * The Node package manager a project declares.
 *
 * E7 precedence: `packageManager` / `devEngines.packageManager` first, otherwise the
 * lockfile. A declared manager whose lockfile is absent is still the project's
 * manager (pnpm can be used before its lockfile exists), so it is not downgraded.
 */
const readNodePackageManager = (root: string): string | null => {
  const packageJson = join(root, 'package.json')
  if (existsSync(packageJson)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(packageJson, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null) {
        const declared = (parsed as { packageManager?: unknown }).packageManager
        if (typeof declared === 'string') {
          const name = declared.split('@')[0]?.trim()
          if (name !== undefined && name.length > 0) return name
        }
        const devEngines = (parsed as { devEngines?: unknown }).devEngines
        if (typeof devEngines === 'object' && devEngines !== null) {
          const manager = (devEngines as { packageManager?: unknown }).packageManager
          const candidates = Array.isArray(manager) ? manager : [manager]
          for (const candidate of candidates) {
            if (typeof candidate === 'object' && candidate !== null) {
              const name = (candidate as { name?: unknown }).name
              if (typeof name === 'string' && name.trim().length > 0) return name.trim()
            }
            if (typeof candidate === 'string' && candidate.trim().length > 0) {
              return candidate.split('@')[0]?.trim() ?? null
            }
          }
        }
      }
    } catch {
      // A malformed package.json does not hide the lockfile evidence below.
    }
  }
  if (hasFile(root, 'pnpm-lock.yaml')) return 'pnpm'
  if (hasFile(root, 'yarn.lock')) return 'yarn'
  if (hasFile(root, 'bun.lockb') || hasFile(root, 'bun.lock')) return 'bun'
  if (hasFile(root, 'package-lock.json')) return 'npm'
  return null
}

/** The package manager a project declares, from its own fields or lockfiles. */
const detectPkgManager = (root: string, ecosystem: string): string | null => {
  if (ecosystem === 'node') return readNodePackageManager(root)
  if (ecosystem === 'python') {
    if (hasFile(root, 'uv.lock')) return 'uv'
    if (hasFile(root, 'poetry.lock')) return 'poetry'
    if (hasFile(root, 'Pipfile.lock')) return 'pipenv'
    if (hasFile(root, 'requirements.txt')) return 'pip'
    return null
  }
  if (ecosystem === 'jdk') {
    // E7: prefer the project wrapper when it exists. The manager name stays
    // "maven"/"gradle" because that is what the user runs; the wrapper is visible
    // through the source file and the qualified label.
    if (hasFile(root, 'pom.xml')) return hasFile(root, 'mvnw') ? 'maven (wrapper)' : 'maven'
    return hasFile(root, 'gradlew') ? 'gradle (wrapper)' : 'gradle'
  }
  if (ecosystem === 'go') return 'go'
  if (ecosystem === 'rust') return 'cargo'
  if (ecosystem === 'dotnet') return 'dotnet'
  if (ecosystem === 'php') return 'composer'
  if (ecosystem === 'ruby') return 'bundler'
  if (ecosystem === 'cpp') {
    if (hasFile(root, 'CMakeLists.txt')) return 'cmake'
    if (hasFile(root, 'meson.build')) return 'meson'
    return 'make'
  }
  return null
}

/** Directories E7 says to skip while walking a monorepo. */
const IGNORED_PROJECT_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'out',
  'target',
  'bin',
  'obj',
  'coverage',
  '.cache',
  '.next',
  '.nuxt',
  '.turbo',
  'vendor',
  'Pods',
  '.gradle'
])

/** The maximum number of directories visited, so an enormous tree cannot stall the UI. */
const PROJECT_WALK_LIMIT = 1_200

const PROJECT_MANIFEST_NAMES = new Set([
    'package.json',
    '.nvmrc',
    '.node-version',
    '.python-version',
    'pyproject.toml',
    'requirements.txt',
    'setup.py',
    'setup.cfg',
    'Pipfile',
    'go.mod',
    'go.work',
    'pom.xml',
    'build.gradle',
    'build.gradle.kts',
    'settings.gradle',
    'settings.gradle.kts',
    'global.json',
    'Cargo.toml',
    'rust-toolchain.toml',
    'rust-toolchain',
    'composer.json',
    'Gemfile',
    '.ruby-version',
    'gems.rb',
    'CMakeLists.txt',
    'Makefile',
    'makefile',
    'GNUmakefile',
    'meson.build',
    'compile_commands.json'
  ].map((name) => process.platform === 'win32' ? name.toLowerCase() : name))

const hasProjectManifest = (entries: readonly Dirent[]): boolean =>
  entries.some((entry) => entry.isFile() && !entry.isSymbolicLink() && (
    PROJECT_MANIFEST_NAMES.has(process.platform === 'win32' ? entry.name.toLowerCase() : entry.name) ||
    /\.(?:csproj|fsproj|vbproj|sln)$/iu.test(entry.name)
  ))

/**
 * The workspace root plus every sub-project within four levels (E7 monorepos).
 *
 * The walk is bounded and skips dependency/build directories. It also skips
 * symlinks: following one could leave the workspace and analyze an unrelated tree.
 */
const collectProjectRoots = (root: string): string[] => {
  const roots = [root]
  let visited = 0
  const walk = (directory: string, depth: number): void => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    // A directory listing already contains names and types. Probing every
    // possible manifest separately multiplied cold workspace I/O for each Git,
    // terminal and task environment request, blocking Electron's main thread.
    if (depth > 0 && hasProjectManifest(entries)) roots.push(directory)
    if (depth >= 4) return
    for (const entry of entries) {
      if (visited >= PROJECT_WALK_LIMIT) return
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (IGNORED_PROJECT_DIRECTORIES.has(entry.name)) continue
      visited += 1
      const child = join(directory, entry.name)
      walk(child, depth + 1)
    }
  }
  walk(root, 0)
  return roots
}

const workspaceRequirementsFingerprint = (root: string): string => {
  const hash = createHash('sha256')
  for (const project of collectProjectRoots(root)) {
    hash.update(project)
    let entries: string[] = []
    try { entries = readdirSync(project).sort() } catch { continue }
    for (const name of entries.slice(0, 2000)) {
      if (!/^(?:package\.json|.*lock.*|\..*version|\.tool-versions|pyproject\.toml|requirements.*\.txt|setup\.(?:py|cfg)|Pipfile|go\.(?:mod|work)|pom\.xml|.*\.gradle(?:\.kts)?|global\.json|Cargo\.toml|rust-toolchain.*|composer\.json|Gemfile|gems\.rb|CMakeLists\.txt|[Mm]akefile|GNUmakefile|meson\.build|.*\.(?:csproj|fsproj|vbproj|slnx?))$/u.test(name)) continue
      try {
        const path = join(project, name)
        const stat = lstatSync(path)
        if (stat.isSymbolicLink() || !stat.isFile()) continue
        hash.update(JSON.stringify([name, stat.size, stat.mtimeMs, stat.ctimeMs]))
        if (stat.size <= 256 * 1024) hash.update(readFileSync(path))
      } catch { hash.update(`${name}:unreadable`) }
    }
  }
  return hash.digest('hex')
}

/**
 * Analyze a workspace into requirements (E7).
 *
 * It reads the manifests that actually declare an ecosystem and a RUNTIME version,
 * reports WHERE each constraint came from (file and, where the format allows, line),
 * walks monorepo sub-projects up to four levels, and computes `depsState` from
 * lockfiles and install markers without running a package manager.
 *
 * A requirement is emitted ONLY for an ecosystem whose manifest is present. The
 * previous version pushed all five ecosystems unconditionally, which made an empty
 * folder look like it needed Node, Python, Go, Java and .NET at once - and would have
 * put five "Missing" chips in the E15 status bar. "Required by the project" is a fact
 * about the project, so it must come from a file that exists.
 */
export const analyzeWorkspaceRequirements = (root: string): EnvProjectRequirement[] => {
  const requirements: EnvProjectRequirement[] = []
  const now = Date.now()
  const projectRoots = collectProjectRoots(root)

  const push = (
    projectRoot: string,
    ecosystem: string,
    constraint: string | null,
    source: string | null,
    pkgManager: string | null
  ): void => {
    const relativeRoot = relative(root, projectRoot)
    const id = relativeRoot === ''
      ? `${ecosystem}-${requirements.length + 1}`
      : `${ecosystem}-${createHash('sha256').update(relativeRoot).digest('hex').slice(0, 8)}`
    // Prefix a sub-project source with its directory so "package.json:3" in a
    // monorepo is still a unique, actionable file reference.
    const displaySource = source === null || relativeRoot === ''
      ? source
      : `${relativeRoot.replaceAll('\\', '/')}/${source}`
    requirements.push({
      id,
      workspaceId: root,
      root: projectRoot,
      ecosystem,
      runtimeConstraint: constraint,
      constraintSource: displaySource,
      pkgManager,
      depsState: readDepsState(projectRoot, ecosystem),
      analyzedAt: now
    })
  }

  for (const projectRoot of projectRoots) {
    const toolVersions = readToolVersions(projectRoot)

    if (
      hasAnyFile(projectRoot, [
        '.nvmrc',
        '.node-version',
        'package.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'bun.lock',
        'bun.lockb',
        'package-lock.json'
      ]) || toolVersions.has('nodejs') || toolVersions.has('node')
    ) {
      const node = readPinnedVersion(projectRoot)
      push(projectRoot, 'node', node?.constraint ?? null, node?.source ?? null, detectPkgManager(projectRoot, 'node'))
    }

    if (
      hasAnyFile(projectRoot, [
        '.python-version',
        'pyproject.toml',
        'requirements.txt',
        'setup.py',
        'setup.cfg',
        'Pipfile',
        'Pipfile.lock',
        'poetry.lock',
        'uv.lock'
      ]) || toolVersions.has('python') || toolVersions.has('python3')
    ) {
      const python = readPythonRequirement(projectRoot)
      push(projectRoot, 'python', python.constraint, python.source, detectPkgManager(projectRoot, 'python'))
    }

    if (hasAnyFile(projectRoot, ['go.mod', 'go.work'])) {
      const go = readGoRequirement(projectRoot)
      push(projectRoot, 'go', go.constraint, go.source, detectPkgManager(projectRoot, 'go'))
    }

    if (
      hasAnyFile(projectRoot, ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'])
    ) {
      const java = readJavaRequirement(projectRoot)
      push(projectRoot, 'jdk', java.constraint, java.source, detectPkgManager(projectRoot, 'jdk'))
    }

    if (
      hasFile(projectRoot, 'global.json') ||
      hasFileWithExtension(projectRoot, ['.csproj', '.fsproj', '.vbproj', '.sln'])
    ) {
      const dotnet = readDotnetRequirement(projectRoot)
      push(projectRoot, 'dotnet', dotnet.constraint, dotnet.source, detectPkgManager(projectRoot, 'dotnet'))
    }

    if (hasAnyFile(projectRoot, ['Cargo.toml', 'rust-toolchain.toml', 'rust-toolchain'])) {
      const rust = readRustRequirement(projectRoot)
      push(projectRoot, 'rust', rust.constraint, rust.source, detectPkgManager(projectRoot, 'rust'))
    }

    if (hasFile(projectRoot, 'composer.json')) {
      const php = readPhpRequirement(projectRoot)
      push(projectRoot, 'php', php.constraint, php.source, detectPkgManager(projectRoot, 'php'))
    }

    if (hasAnyFile(projectRoot, ['Gemfile', '.ruby-version', 'gems.rb'])) {
      const ruby = readRubyRequirement(projectRoot)
      push(projectRoot, 'ruby', ruby.constraint, ruby.source, detectPkgManager(projectRoot, 'ruby'))
    }

    if (
      hasAnyFile(projectRoot, [
        'CMakeLists.txt',
        'Makefile',
        'makefile',
        'GNUmakefile',
        'meson.build',
        'compile_commands.json'
      ])
    ) {
      const cpp = readCppRequirement(projectRoot)
      push(projectRoot, 'cpp', cpp.constraint, cpp.source, detectPkgManager(projectRoot, 'cpp'))
    }
  }

  return requirements
}

/**
 * USER-scope toolchain selections are machine-wide defaults; they only reach a
 * workspace whose requirements or manifests actually call for the role. Roles
 * absent from both maps are IDE helpers (debug adapters, clangd, ninja, cmake)
 * that stay available everywhere. Workspace-scope selections always apply.
 */
const USER_ROLE_ECOSYSTEM: Readonly<Record<string, string>> = {
  msvc: 'cpp',
  clang: 'cpp',
  gcc: 'cpp',
  dotnet: 'dotnet',
  jdk: 'jdk'
}
const USER_ROLE_MANIFESTS: Readonly<Record<string, readonly string[]>> = {
  'android-sdk': ['settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts', 'gradlew', 'gradlew.bat'],
  flutter: ['pubspec.yaml']
}

export class EnvironmentService {
  readonly selections: ToolchainSelections | null
  readonly #options: EnvironmentServiceOptions
  readonly #repository: EnvironmentRepository
  #projectTools: ((workspaceRoot: string) => { toolchains: readonly EnvToolchain[]; env: Readonly<Record<string, string>> }) | null = null
  /** Main supplies only exact owner/workspace-approved, probe-passed setup results. */
  setProjectTools(provider: (workspaceRoot: string) => { toolchains: readonly EnvToolchain[]; env: Readonly<Record<string, string>> }): void {
    this.#projectTools = provider
    this.#composed = null
  }
  #profile: EnvPlatformProfile | null = null
  #toolchains: readonly EnvToolchain[] = []
  #requirements: readonly EnvProjectRequirement[] = []
  #notes: readonly string[] = []
  /** The workspace the current plan was composed for. */
  #composedFor: string | null = null
  #selectionKey = ''
  #composed: ComposedEnvironment | null = null
  /** True once the persisted profile/toolchains have been loaded into memory. */
  #hydrated = false
  /** The workspace the in-memory requirements were analyzed for. */
  #requirementsFor: string | null = null
  /**
   * Requirements memoized per workspace root. compose()/childEnv() may run for ANY
   * open workspace while the panel's cached `#requirements` still belongs to the
   * last REFRESHED one — using that blindly gave one project's version pins and
   * ecosystem set to another project's terminals and agents.
   */
  #requirementsCache = new Map<string, readonly EnvProjectRequirement[]>()
  #requirementsFingerprints = new Map<string, string>()
  /** The identity of the plan last written to `env_plans` (E2 acceptance evidence). */
  #persistedPlanId: string | null = null
  /** When that row was written, or null when persistence has not succeeded. */
  #persistedPlanAt: number | null = null
  /** E16: the per-tool defaults, loaded lazily from `settings`. */
  #defaults: readonly EnvDefaultRuntime[] = []
  #defaultsLoaded = false

  constructor(options: EnvironmentServiceOptions) {
    this.#options = options
    this.#repository = options.database.environment
    this.selections = options.settings === undefined ? null : new ToolchainSelections(options.settings, options.baseEnv ?? process.env)
  }

  /** The last composed plan, or null before anything was composed. */
  get plan(): ComposedEnvironment | null {
    return this.#composed
  }

  /** The stable identity of the last composed plan, or null before composition. */
  get planId(): string | null {
    return this.#composed === null ? null : environmentPlanId(this.#composed.plan)
  }

  /** When the last composed plan was recorded in `env_plans`, or null if it was not. */
  get planPersistedAt(): number | null {
    return this.#persistedPlanAt
  }

  /** The measured platform facts, or null when the probe has not run. */
  get profile(): EnvPlatformProfile | null {
    return this.#profile
  }

  /** Every discovered candidate, including the ones that failed their probe. */
  get toolchains(): readonly EnvToolchain[] {
    return this.#toolchains
  }

  /** The workspace's declared requirements, with the source of each constraint. */
  get requirements(): readonly EnvProjectRequirement[] {
    return this.#requirements
  }

  /** Facts the last refresh could not establish. */
  get notes(): readonly string[] {
    return this.#notes
  }

  /** E16: the current per-tool default runtime preferences. */
  get defaults(): readonly EnvDefaultRuntime[] {
    this.#loadDefaults()
    return this.#defaults
  }

  /**
   * Read the stored preference once. A malformed value is reported as a note and
   * treated as "no preference": a corrupt setting must not become a silent default
   * runtime, and it must not break composition either.
   */
  #loadDefaults(): void {
    if (this.#defaultsLoaded) return
    this.#defaultsLoaded = true
    if (this.#options.settings === undefined) return
    try {
      const stored = this.#options.settings.get(ENV_DEFAULT_RUNTIMES_SETTING_KEY, envDefaultRuntimesSchema)
      if (stored !== undefined) this.#defaults = stored.defaults
    } catch (error) {
      const note = `The saved default runtime preference could not be read: ${error instanceof Error ? error.message : String(error)}`
      if (!this.#notes.includes(note)) this.#notes = [...this.#notes, note]
    }
  }

  /**
   * E16 "Set default" / "Clear default".
   *
   * Only a toolchain whose probe PASSED may become a default: selecting an
   * `unverified` or `broken` row would turn an unproven candidate into the runtime
   * the composer prefers, which is exactly what ER1 forbids. The write is refused
   * (typed, nothing changes) when the row is unknown, belongs to another tool, has no
   * passing probe, or when there is no settings store to persist to.
   */
  setDefaultRuntime(input: EnvDefaultRuntimeInput): EnvironmentDefaultRuntimeResult {
    this.#hydrateFromStore()
    this.#loadDefaults()
    if (input.toolchainId === null) {
      const next = this.#defaults.filter((entry) => entry.tool !== input.tool)
      return this.#saveDefaults(input.tool, next)
    }
    const toolchain = this.#toolchains.find((candidate) => candidate.id === input.toolchainId)
    if (toolchain === undefined) {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-NOT-FOUND',
          message: 'That runtime is no longer in the discovered list, so no default was saved. Re-check and try again.'
        }
      }
    }
    if (toolchain.tool !== input.tool) {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-WRONG-TOOL',
          message: `That row is a ${toolchain.tool} runtime, not a ${input.tool} runtime. Nothing was saved.`
        }
      }
    }
    if (toolchain.lastProbeId === null || toolchain.health === 'unverified') {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-UNVERIFIED',
          message: 'This runtime has not passed a probe, so it cannot be the default. Run Re-check first.'
        }
      }
    }
    if (toolchain.health !== 'healthy' && toolchain.health !== 'outdated') {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-UNHEALTHY',
          message: `This runtime is ${toolchain.health}, so it cannot be the default. Repair or re-check it first.`
        }
      }
    }
    const next = [
      ...this.#defaults.filter((entry) => entry.tool !== input.tool),
      { tool: input.tool, toolchainId: toolchain.id }
    ].sort((a, b) => a.tool.localeCompare(b.tool))
    return this.#saveDefaults(input.tool, next)
  }

  #saveDefaults(tool: EnvToolId, defaults: readonly EnvDefaultRuntime[]): EnvironmentDefaultRuntimeResult {
    if (this.#options.settings === undefined) {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-NO-STORE',
          message: 'The settings store is unavailable, so the default runtime was not saved.'
        }
      }
    }
    try {
      this.#options.settings.set(ENV_DEFAULT_RUNTIMES_SETTING_KEY, { version: 1, defaults })
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'E-DEFAULT-WRITE',
          message: `The default runtime for ${tool} could not be saved: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
    this.#defaults = defaults
    this.#defaultsLoaded = true
    // The preference changes which toolchain the plan resolves, so the cached plan
    // is invalid: the next child must see the new choice, and every E2 consumer must
    // agree on it.
    this.#composed = null
    this.#composedFor = null
    return { ok: true, defaults: this.#defaults }
  }

  /**
   * Load the persisted profile and toolchains into memory exactly once.
   *
   * After a restart the service starts with empty in-memory fields. Without this,
   * `getState` would report "no toolchains" while the E23 tables still hold the
   * probes that passed before the app closed - a UI that says "nothing found" about
   * records that exist is the same lie ER1 forbids, just in the other direction.
   */
  #hydrateFromStore(): void {
    // E8.5 step 3/4: a toolchain registered by an INSTALL (or a probe recorded by a
    // refresh) must appear without an app restart. This used to hydrate once and only
    // when the in-memory list was empty, so a fresh install stayed invisible until
    // the next launch. The DB is the source of truth for persisted rows; merging by
    // id keeps anything a caller hydrated before the repository had it.
    this.#hydrated = true
    if (this.#profile === null) {
      const stored = this.#repository.currentPlatformProfile()
      if (stored !== undefined) this.#profile = stored
    }
    const stored = this.#repository.listToolchains()
    if (stored.length > 0) {
      const byId = new Map(this.#toolchains.map((toolchain) => [toolchain.id, toolchain]))
      for (const row of stored) byId.set(row.id, row)
      this.#toolchains = [...byId.values()]
    }
  }

  /**
   * Analyze the workspace's manifests and persist the result when it changed.
   *
   * The analysis is re-run (not trusted from the database) because a manifest can
   * change while the app is open; it is cheap - a handful of small file reads - and
   * it is the only way the E15 chips can claim to reflect the project on disk.
   */
  #cacheRequirements(root: string, entries: readonly EnvProjectRequirement[], fingerprint: string): void {
    // Keep the manifest list and its invalidation key in the same bounded lifetime.
    this.#requirementsCache.delete(root)
    this.#requirementsCache.set(root, entries)
    this.#requirementsFingerprints.set(root, fingerprint)
    if (this.#requirementsCache.size > 24) {
      const oldest = this.#requirementsCache.keys().next().value
      if (oldest !== undefined) {
        this.#requirementsCache.delete(oldest)
        this.#requirementsFingerprints.delete(oldest)
      }
    }
  }

  #loadRequirements(workspaceRoot: string): void {
    const analyzed = analyzeWorkspaceRequirements(workspaceRoot)
    const previous = this.#requirements
    const changed = JSON.stringify(previous) !== JSON.stringify(analyzed)
    this.#requirements = analyzed
    this.#requirementsFor = workspaceRoot
    this.#cacheRequirements(workspaceRoot, analyzed, workspaceRequirementsFingerprint(workspaceRoot))
    if (changed) {
      this.#composed = null
      for (const requirement of analyzed) this.#repository.saveProjectRequirement(requirement)
    }
  }

  /**
   * The synchronous state the UI reads.
   *
   * It never probes: probing spawns real processes and belongs to `refresh` or
   * `ensureFresh`. This composes from the persisted, already-probed records so
   * opening the Environment panel is instant and never promotes an unverified tool.
   */
  stateFor(workspaceRoot: string | null): EnvironmentRefreshResult {
    this.#hydrateFromStore()
    if (workspaceRoot === null) {
      if (this.#requirements.length > 0) {
        this.#requirements = []
        this.#requirementsFor = null
        this.#composed = null
      }
    } else if (this.#requirementsFor !== workspaceRoot ||
               this.#requirements !== this.#requirementsCache.get(workspaceRoot) ||
               this.#requirementsFingerprints.get(workspaceRoot) !== workspaceRequirementsFingerprint(workspaceRoot)) {
      this.#loadRequirements(workspaceRoot)
    }
    // `compose` is deterministic and cached; stateFor only needs to ask for it.
    this.compose(workspaceRoot)
    return {
      profile: this.#profile,
      toolchains: [...this.#toolchains, ...(workspaceRoot === null ? [] : this.#projectTools?.(workspaceRoot).toolchains ?? [])],
      health: this.healthSummary(),
      requirements: this.#requirements,
      defaults: this.defaults,
      notes: this.#notes
    }
  }

  /**
   * Startup refresh that respects E5.1 and E17.
   *
   * E5.1: probe the platform "first run, then on app start if the fingerprint
   * changed". E17: health checks run "at startup (cached, background)". So this
   * measures the platform (cheap, no child processes), compares its fingerprint to
   * the stored profile, and only re-runs discovery + the per-tool probes when the
   * fingerprint actually changed or nothing is stored. A cached startup is not a
   * "Ready" claim: every health state shown still comes from the last recorded probe.
   */
  async ensureFresh(workspaceRoot: string | null = null): Promise<EnvironmentRefreshResult> {
    this.#hydrateFromStore()
    const baseEnv = this.#options.baseEnv ?? process.env
    const cached = this.#repository.currentPlatformProfile()
    let fresh: EnvPlatformProfile | null = null
    try {
      fresh = await probePlatform({
        env: baseEnv,
        storeRoot: this.#options.storeRoot ?? null,
        workspaceRoot
      })
    } catch (error) {
      this.#notes = [
        `The platform probe did not complete: ${error instanceof Error ? error.message : String(error)}`
      ]
      return this.stateFor(workspaceRoot)
    }

    const storedToolchains = this.#repository.listToolchains()
    const unchanged =
      cached !== undefined &&
      cached.fingerprint === fresh.fingerprint &&
      storedToolchains.length > 0
    if (unchanged) {
      this.#repository.savePlatformProfile(fresh)
      this.#profile = fresh
      this.#toolchains = storedToolchains
      this.#notes = [
        'Startup used the cached toolchain probes because the platform fingerprint is unchanged. Use Re-check to probe again.'
      ]
      if (workspaceRoot !== null) {
        this.#loadRequirements(workspaceRoot)
        this.#composed = null
        this.#composedFor = null
      } else {
        this.#requirements = []
        this.#requirementsFor = null
        this.#composed = null
        this.#composedFor = null
      }
      return {
        profile: this.#profile,
        toolchains: this.#toolchains,
        health: this.healthSummary(),
        requirements: this.#requirements,
        defaults: this.defaults,
        notes: this.#notes
      }
    }
    return this.refresh(workspaceRoot)
  }

  /**
   * Probe the platform, discover the candidates and probe them.
   *
   * Each step is real: the platform probe measures, discovery scans, and every
   * candidate is probed with real commands. A candidate that fails its probe is
   * persisted with that health — it is NOT dropped, because "broken" is information
   * the user needs.
   */
  async refresh(workspaceRoot: string | null = null): Promise<EnvironmentRefreshResult> {
    const notes: string[] = []
    const baseEnv = this.#options.baseEnv ?? process.env

    // --- 1. The platform profile (E5.1) -------------------------------------
    let profile: EnvPlatformProfile | null = null
    try {
      profile = await probePlatform({
        env: baseEnv,
        storeRoot: this.#options.storeRoot ?? null,
        workspaceRoot
      })
      this.#repository.savePlatformProfile(profile)
      this.#profile = profile
    } catch (error) {
      notes.push(
        `The platform profile could not be recorded: ${error instanceof Error ? error.message : String(error)}`
      )
    }

    // --- 2. Discovery (E5.2) -------------------------------------------------
    const discovered = await discoverToolchains({
      env: baseEnv,
      storeRoot: this.#options.storeRoot ?? null,
      // X-SAFE: the open workspace's shim directories (node_modules/.bin) sit FIRST
      // on a composed PATH; probing whatever they shadow would execute untrusted
      // project code as a "machine toolchain". Exclude that tree here — project
      // tools still run through the workspace's guarded runtime paths.
      excludeDirectories: (() => {
        const root = this.#options.getActiveWorkspaceRoot?.() ?? null
        return root === null ? [] : [root]
      })()
    })

    // --- 3. Probe every candidate (E5.3) -------------------------------------
    const toolchains: EnvToolchain[] = []
    // Limit startup pressure while allowing a slow SDK to overlap one other
    // probe. Commit in discovery order so tool preference stays deterministic.
    for (let index = 0; index < discovered.length; index += 2) {
      const batch = discovered.slice(index, index + 2)
      for (const candidate of batch) this.#repository.saveDiscoveredToolchain(candidate)
      const results = await Promise.allSettled(batch.map(candidate => probeToolchain(candidate, { env: baseEnv })))
      for (const [offset, candidate] of batch.entries()) {
        const result = results[offset]!
        try {
          if (result.status === 'rejected') throw result.reason
          const { record, health, version } = result.value
          this.#repository.recordProbe({ record, health, version })
        } catch (error) {
          notes.push(
            `The probe for ${candidate.tool} at ${candidate.path} could not be completed: ${error instanceof Error ? error.message : String(error)}`
          )
        }
        const stored = this.#repository.getToolchain(candidate.id)
        if (stored !== undefined) toolchains.push(stored)
      }
    }

    this.#toolchains = toolchains

    // --- 4. The workspace's requirements (E7) --------------------------------
    if (workspaceRoot !== null) {
      this.#requirements = analyzeWorkspaceRequirements(workspaceRoot)
      for (const requirement of this.#requirements) {
        this.#repository.saveProjectRequirement(requirement)
      }
      this.#requirementsFor = workspaceRoot
      this.#cacheRequirements(workspaceRoot, this.#requirements, workspaceRequirementsFingerprint(workspaceRoot))
    } else {
      this.#requirements = []
      this.#requirementsFor = null
    }

    this.#hydrated = true
    this.#notes = notes
    this.#composed = null
    this.#composedFor = null

    return {
      profile: this.#profile,
      toolchains: [...this.#toolchains, ...(workspaceRoot === null ? [] : this.#projectTools?.(workspaceRoot).toolchains ?? [])],
      health: this.healthSummary(),
      requirements: this.#requirements,
      defaults: this.defaults,
      notes
    }
  }

  /** The health counts across the eight E17 states. */
  healthSummary(): EnvHealthSummary {
    return envHealthSummarySchema.parse(this.#repository.healthSummary(Date.now()))
  }

  /**
   * The composed environment for a workspace.
   *
   * The result is CACHED per workspace, because the composer is deterministic and
   * every consumer must see the SAME plan — a plan that changed between the terminal
   * and the runner would reintroduce the exact bug E2's main rule exists to remove.
   */
  compose(workspaceRoot: string | null): ComposedEnvironment {
    const selectionState = this.selections?.state(workspaceRoot)
    const projectTools = workspaceRoot === null ? undefined : this.#projectTools?.(workspaceRoot)
    const selectionKey = JSON.stringify([selectionState?.entries ?? [], projectTools ?? null])
    // USER-scope selections are a machine-wide default; they must not turn a Python
    // project into an MSVC/JDK project. A user selection applies here only when
    // THIS workspace's requirements (or manifests) actually call for the role.
    // Workspace-scope selections (explicit per project) and IDE-helper roles
    // (debug adapters, clangd, ninja, cmake) always apply.
    const composerRequirements = this.toComposerRequirements(workspaceRoot)
    const neededEcosystems = new Set(composerRequirements.map((requirement) => requirement.ecosystem))
    const applicable = (selectionState?.entries ?? []).filter((entry) => {
      if (entry.selection === null) return false
      if (entry.source === 'workspace') return true
      const ecosystem = USER_ROLE_ECOSYSTEM[entry.role]
      if (ecosystem !== undefined) return neededEcosystems.has(ecosystem)
      const manifests = USER_ROLE_MANIFESTS[entry.role]
      if (manifests !== undefined) return workspaceRoot !== null && hasAnyFile(workspaceRoot, manifests)
      return true
    })
    const hasSelections = applicable.length > 0
    if (!hasSelections && this.#selectionKey === selectionKey && this.#composed !== null && this.#composedFor === workspaceRoot) {
      return this.#composed
    }
    // A process can be spawned before the Environment panel is ever opened. Loading the
    // persisted probes here means the FIRST child already sees the same records (and
    // the same E16 default) the panel would have shown.
    this.#hydrateFromStore()
    let composed = composeEnvironment({
      platformProfile: this.#profile,
      requirements: composerRequirements,
      toolchains: [
        ...(projectTools?.toolchains ?? []).map((toolchain) => ({ tool: toolchain.tool, id: toolchain.id, version: toolchain.version, path: toolchain.path, source: toolchain.source, probed: toolchain.health === 'healthy' })),
        ...this.toComposerToolchains()
      ],
      workspaceRoot,
      baseEnv: this.#options.baseEnv ?? process.env,
      preferredToolchainIds: this.#preferredToolchainIds()
    })
    if (hasSelections && this.selections !== null) {
      const env = this.selections.compose(workspaceRoot, composed.env, new Set(applicable.map((entry) => entry.role)))
      const path = env.PATH ?? ''
      const selectedVariables = Object.entries(env).filter(([key, value]) => key.toLowerCase() !== 'path' && composed.env[key] !== value)
      const selectedTools: ComposedEnvironment['resolved'][number][] = []
      for (const entry of applicable) {
        const selection = entry.selection
        if (selection === null) continue
        const tool: EnvToolId | null = entry.role === 'msvc' || entry.role === 'clang' || entry.role === 'gcc' ? 'c-compiler' : entry.role === 'dotnet' ? 'dotnet' : entry.role === 'jdk' ? 'jdk' : null
        const command = entry.role === 'msvc' ? 'cl' : entry.role === 'jdk' ? 'java' : entry.role
        const path = selection.executables[command]
        if (tool !== null && path !== undefined) selectedTools.push({ tool, toolchainId: `selected-${selection.fingerprint.slice(0, 32)}`, version: selection.version, path, source: 'standard', reason: `Explicit ${entry.source} ${entry.role} installation; executable validated, feature acceptance is separate.` })
      }
      const resolved = [...composed.resolved.filter((entry) => !selectedTools.some((selected) => selected.tool === entry.tool)), ...selectedTools]
      const plan = { ...composed.plan, resolved,
        path: path.split(delimiter).filter(Boolean).slice(0, 200).map((directory) => ({ directory, origin: 'composer' as const, reason: 'Effective PATH with explicit installation selections' })),
        variables: [...composed.plan.variables.filter((entry) => !selectedVariables.some(([key]) => key === entry.key)), ...selectedVariables.map(([key, value]) => ({ key, value, origin: 'composer' as const, reason: 'Explicit installation selection' }))]
      }
      composed = { ...composed, env, path, plan, resolved, unresolved: composed.unresolved.filter((entry) => !selectedTools.some((selected) => selected.tool === entry.tool)) }
    }
    if (projectTools !== undefined) {
      const approved = sanitiseEnv(projectTools.env)
      const selected = (tool: EnvToolId): boolean => projectTools.toolchains.some(candidate => candidate.tool === tool && composed.resolved.some(resolved => resolved.tool === tool && resolved.path === candidate.path))
      for (const [tool, keys] of [['jdk', ['JAVA_HOME']], ['node', []], ['python', ['PYTHONHOME']], ['dotnet', ['DOTNET_ROOT', 'DOTNET_ROOT_X64', 'DOTNET_ROOT_ARM64', 'DOTNET_MULTILEVEL_LOOKUP']], ['go', ['GOROOT', 'GOTOOLCHAIN']]] as const) {
        if (!selected(tool)) for (const key of keys) delete approved[key]
      }
      const rejectedDirectories = new Set(projectTools.toolchains.filter(candidate => !selected(candidate.tool)).map(candidate => dirname(candidate.path)))
      const existingPathKey = Object.keys(composed.env).find((key) => key.toLowerCase() === 'path')
      const inheritedPath = existingPathKey === undefined ? '' : composed.env[existingPathKey] ?? ''
      const overlayPathKey = Object.keys(approved).find((key) => key.toLowerCase() === 'path')
      const overlayPath = (overlayPathKey === undefined ? '' : approved[overlayPathKey] ?? '').split(delimiter).filter(path => !rejectedDirectories.has(path)).join(delimiter)
      const env = { ...composed.env, ...approved }
      for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
      env.PATH = [...new Set([overlayPath, inheritedPath].flatMap((path) => path.split(delimiter)).filter(Boolean))].join(delimiter)
      const variables = Object.entries(approved).filter(([key]) => key.toLowerCase() !== 'path')
      composed = { ...composed, env, path: env.PATH, plan: {
        ...composed.plan,
        path: env.PATH.split(delimiter).filter(Boolean).slice(0, 200).map((directory) => ({ directory, origin: 'composer' as const, reason: 'Project-approved toolchain environment' })),
        variables: [...composed.plan.variables.filter((entry) => !variables.some(([key]) => key === entry.key)), ...variables.map(([key, value]) => ({ key, value, origin: 'composer' as const, reason: 'Project-approved toolchain environment' }))]
      } }
    }
    this.#selectionKey = selectionKey
    this.#composed = composed
    this.#composedFor = workspaceRoot
    this.#rememberPlan(composed, workspaceRoot)
    return composed
  }

  /**
   * The saved preferences as the composer's immutable map. Reading through the getter
   * loads the value on the first spawn path, so a terminal started before the panel
   * was ever opened still honours the user's choice.
   */
  #preferredToolchainIds(): Readonly<Partial<Record<EnvToolId, string>>> {
    const preferred: Partial<Record<EnvToolId, string>> = {}
    for (const entry of this.defaults) preferred[entry.tool] = entry.toolchainId
    return preferred
  }

  /**
   * Persist the plan row once per identity (E2/E23 `env_plans`).
   *
   * The row is the evidence E2's acceptance asks for: a later run can be explained from
   * the resolved toolchain paths and the environment diff that were true at the time,
   * not re-derived from whatever the machine looks like later. A write failure is
   * reported as a note and never breaks composition (the plan is still real).
   */
  #rememberPlan(composed: ComposedEnvironment, workspaceRoot: string | null): void {
    if (workspaceRoot === null) {
      this.#persistedPlanId = null
      this.#persistedPlanAt = null
      return
    }
    const planId = environmentPlanId(composed.plan)
    if (this.#persistedPlanId === planId && this.#persistedPlanAt !== null) return
    const workspaceId = this.#options.workspaceIdFor?.(workspaceRoot)
      ?? `workspace-${createHash('sha256').update(workspaceRoot).digest('hex').slice(0, 24)}`
    const resolved: Record<string, { toolchainId: string; reason: string }> = {}
    for (const entry of composed.resolved) {
      resolved[entry.tool] = { toolchainId: entry.toolchainId, reason: entry.reason }
    }
    const envDiff: Record<string, string> = {}
    for (const entry of composed.plan.variables) {
      if (entry.origin === 'inherited') continue
      envDiff[entry.key] = entry.value
    }
    try {
      this.#repository.saveEnvPlan({
        workspaceId,
        root: workspaceRoot,
        resolved,
        envDiff,
        computedAt: composed.plan.computedAt
      })
      this.#persistedPlanId = planId
      this.#persistedPlanAt = Date.now()
    } catch (error) {
      const note = `The environment plan (${planId}) was composed but could not be recorded: ${error instanceof Error ? error.message : String(error)}`
      if (!this.#notes.includes(note)) this.#notes = [...this.#notes, note]
    }
  }

  /**
   * The environment for a child process.
   *
   * This is what the spawn sites call. The order matters and it is
   * `sanitiseEnv(composed.env)` — NOT `sanitiseEnv(parent)` with the composed plan
   * merged on top:
   *
   *   - Sanitising the PARENT first and merging afterwards would let the parent's
   *     PATH win over the composed PATH, which is the opposite of what the composer
   *     is for.
   *   - Sanitising the COMPOSED result is the correct order: the composed env is
   *     the finished environment, and the credential rule is applied to it as the
   *     last step before it leaves the process.
   *
   * The composed plan is already credential-free (the composer applies the same
   * rule from `@openassist/shared-contracts`), so this is defence in depth: two
   * layers of the same rule, and the outer one is the one every spawn site gets
   * for free.
   */
  childEnv(workspaceRoot: string | null): Record<string, string> {
    const composed = this.compose(workspaceRoot)
    return sanitiseEnv(composed.env)
  }

  /**
   * The E15 guard shared by preview and apply.
   *
   * Pin permission is not "the app can write files"; it is "the OPEN workspace is
   * trusted". A missing trust provider is treated as untrusted, so a future caller
   * cannot accidentally gain write access by forgetting to pass it.
   */
  #pinGuard(): PinGuard {
    const root = this.#options.getActiveWorkspaceRoot?.() ?? null
    if (root === null) {
      return {
        ok: false,
        error: { code: 'E-PIN-NO-WORKSPACE', message: 'Open a workspace before pinning a runtime version.' }
      }
    }
    if ((this.#options.getWorkspaceTrust?.() ?? 'untrusted') !== 'trusted') {
      return {
        ok: false,
        error: {
          code: 'E-PIN-UNTRUSTED',
          message: 'This workspace is not trusted, so SXCLAW will not write its version file. Trust the workspace first.'
        }
      }
    }
    try {
      if (!statSync(root).isDirectory()) throw new Error('not a directory')
    } catch {
      return {
        ok: false,
        error: { code: 'E-PIN-NO-WORKSPACE', message: 'The workspace folder is no longer available, so nothing was written.' }
      }
    }
    return { ok: true, root }
  }

  /**
   * Only a runtime whose own probe PASSED may be pinned.
   *
   * Writing "22.11.0" from an `unverified` or `broken` candidate would turn a failed
   * check into a project pin. The pinned version must be the exact version the probe
   * recorded, and `outdated` is allowed because it still passed (E17).
   */
  #pinCandidate(tool: EnvPinTool, version: string): EnvToolchain | null {
    return (
      this.#toolchains.find(
        (candidate) =>
          candidate.tool === tool &&
          candidate.version === version &&
          (candidate.health === 'healthy' || candidate.health === 'outdated')
      ) ?? null
    )
  }

  /**
   * Compute the complete write for the confirmation (E15).
   *
   * It reads the current file on every call, so the plan the user sees is the plan
   * that exists now. Nothing is written here.
   */
  previewPin(input: EnvPinPreviewInput): EnvPinPreviewResult {
    try {
      // The panel may call this before the first state read, so make the persisted
      // probes available first. Hydration reads records; it never probes or promotes.
      this.#hydrateFromStore()
      const guard = this.#pinGuard()
      if (!guard.ok) return envPinPreviewResultSchema.parse({ ok: false, error: guard.error })

      const parsedTool = envPinToolSchema.safeParse(input.tool)
      if (!parsedTool.success) {
        return envPinPreviewResultSchema.parse({
          ok: false,
          error: { code: 'E-PIN-UNSUPPORTED', message: 'This runtime does not have a project version file SXCLAW can write.' }
        })
      }
      const tool = parsedTool.data
      const candidate = this.#pinCandidate(tool, input.version)
      if (candidate === null) {
        return envPinPreviewResultSchema.parse({
          ok: false,
          error: {
            code: 'E-PIN-NOT-VERIFIED',
            message: `SXCLAW has no passing probe for ${tool} ${input.version}. Re-check the runtime before pinning it.`
          }
        })
      }

      const file = chooseVersionFile(tool, (name) => existsSync(join(guard.root, name)))
      const absolutePath = join(guard.root, file)
      let currentContent: string | null = null
      if (existsSync(absolutePath)) {
        try {
          if (lstatSync(absolutePath).isSymbolicLink()) {
            return envPinPreviewResultSchema.parse({
              ok: false,
              error: {
                code: 'E-PIN-SYMLINK',
                message: `${file} is a symbolic link. SXCLAW will not write through it; edit the file manually.`
              }
            })
          }
          currentContent = readFileSync(absolutePath, 'utf8')
        } catch (error) {
          return envPinPreviewResultSchema.parse({
            ok: false,
            error: {
              code: 'E-PIN-READ',
              message: `${file} could not be read, so nothing was written: ${error instanceof Error ? error.message : String(error)}`
            }
          })
        }
      }

      const rendered = renderVersionFile({ tool, file, version: input.version, currentContent })
      if (!rendered.ok) {
        return envPinPreviewResultSchema.parse({
          ok: false,
          error: { code: rendered.code, message: rendered.message }
        })
      }

      return envPinPreviewResultSchema.parse({
        ok: true,
        data: {
          tool,
          version: input.version,
          file,
          absolutePath,
          currentContent,
          nextContent: rendered.content,
          changed: currentContent !== rendered.content,
          reason: `${file} is the project's ${tool} version file. SXCLAW writes it only after this confirmation and never changes the system PATH.`
        }
      })
    } catch (error) {
      return envPinPreviewResultSchema.parse({
        ok: false,
        error: {
          code: 'E-PIN-FAILED',
          message: `The version file could not be prepared: ${error instanceof Error ? error.message : String(error)}`
        }
      })
    }
  }

  /**
   * Write the pin AFTER the user confirmed the exact plan.
   *
   * Three checks make "never silently" real:
   *  1. recompute the plan and require the same file and next content the user saw;
   *  2. require the current content to still match, so an external edit is not
   *     clobbered (the preview simply becomes stale and can be redone);
   *  3. write through a temp file in the same directory and rename, so a partial file
   *     is never left behind.
   *
   * After success the requirements are re-analyzed from disk and the composed plan is
   * invalidated, so the next process SXCLAW starts sees the new pin through the one
   * composer (E2) - no second resolution path.
   */
  applyPin(input: EnvPinApplyInput): EnvironmentPinResult {
    const preview = this.previewPin({ tool: input.tool, version: input.version })
    if (!preview.ok) return { ok: false, error: preview.error }
    const plan = preview.data
    if (plan.file !== input.file) {
      return {
        ok: false,
        error: {
          code: 'E-PIN-STALE',
          message: `The project's version file is now ${plan.file}, not ${input.file}. Review the change again before writing.`
        }
      }
    }
    if (plan.nextContent !== input.expectedNextContent) {
      return {
        ok: false,
        error: {
          code: 'E-PIN-STALE',
          message: 'The version file content changed after it was shown. Review the new content before writing.'
        }
      }
    }
    if (plan.currentContent !== input.expectedCurrentContent) {
      return {
        ok: false,
        error: {
          code: 'E-PIN-STALE',
          message: `${plan.file} changed on disk after it was shown. Re-open the confirmation to see the current content.`
        }
      }
    }

    if (plan.changed) {
      const temporary = join(
        dirname(plan.absolutePath),
        `.${basename(plan.absolutePath)}.sxclaw-${process.pid}-${Date.now()}.tmp`
      )
      try {
        writeFileSync(temporary, plan.nextContent, { encoding: 'utf8', mode: 0o644 })
        renameSync(temporary, plan.absolutePath)
      } catch (error) {
        try {
          unlinkSync(temporary)
        } catch {
          // The temp file may not exist; the original file is what matters.
        }
        return {
          ok: false,
          error: {
            code: 'E-PIN-WRITE',
            message: `${plan.file} could not be written: ${error instanceof Error ? error.message : String(error)}`
          }
        }
      }
    }

    // Re-analyze from the real file and drop the cached composition. The next state
    // request (and every child after it) resolves through the pin that now exists.
    const root = this.#options.getActiveWorkspaceRoot?.() ?? null
    if (root !== null) this.#loadRequirements(root)
    this.#composed = null
    this.#composedFor = null
    return { ok: true, data: plan }
  }

  /** The requirements in the shape the composer consumes. */
  private toComposerRequirements(workspaceRoot: string | null): ComposerRequirement[] {
    if (workspaceRoot === null) return []
    // compose()/childEnv() run for whichever workspace a window serves, while the
    // panel's `#requirements` belongs to the last REFRESHED workspace. Analyze per
    // root here (memoized) so a second project never inherits the first one's
    // version pins, ecosystem set or constraint sources.
    const fingerprint = workspaceRequirementsFingerprint(workspaceRoot)
    let analyzed = this.#requirementsCache.get(workspaceRoot)
    if (analyzed === undefined || this.#requirementsFingerprints.get(workspaceRoot) !== fingerprint) {
      analyzed = analyzeWorkspaceRequirements(workspaceRoot)
      this.#composed = null
      this.#cacheRequirements(workspaceRoot, analyzed, fingerprint)
    }
    const requirements: ComposerRequirement[] = []
    for (const requirement of analyzed) {
      requirements.push({
        ecosystem: requirement.ecosystem,
        runtimeConstraint: requirement.runtimeConstraint,
        constraintSource: requirement.constraintSource,
        venvPath: findProjectVenv(requirement.root),
        projectBinDirs: findProjectBinDirs(requirement.root)
      })
    }
    return requirements
  }

  /**
   * The toolchains in the shape the composer consumes.
   *
   * `probed` is true only for a toolchain whose recorded probe PASSED. The
   * repository is the source of truth for that: `recordProbe` refuses to write a
   * passing health state for a failed probe, so a `healthy` row here always has a
   * passing probe behind it.
   */
  private toComposerToolchains(): ComposerToolchain[] {
    const toolchains: ComposerToolchain[] = []
    for (const toolchain of this.#toolchains) {
      toolchains.push({
        tool: toolchain.tool,
        id: toolchain.id,
        version: toolchain.version,
        path: toolchain.path,
        source: toolchain.source,
        probed: toolchain.health === 'healthy' || toolchain.health === 'outdated'
      })
    }
    return toolchains
  }
}

/**
 * The directories a workspace's project uses, read from the real filesystem.
 *
 * Exported for the analyzer's tests and for the renderer panel that shows "the
 * project's own directories", which must be the REAL ones rather than a convention.
 */
export const readProjectDirectories = (root: string): readonly string[] => {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
}
