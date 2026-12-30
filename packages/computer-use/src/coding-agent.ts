import { spawn } from 'node:child_process'
import { accessSync, existsSync, readdirSync } from 'node:fs'
import { lstat, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'

import { stripSensitiveEnvKeys } from '@openassist/shared-contracts'
import { ERROR_RULES, matchDiagnostics, type ErrorLanguage } from './error-map'
import { resolveExecutable } from './server-registry'
import { windowsTaskJobPath } from './windows-task-job'

export type ProjectKind = 'node' | 'python' | 'dotnet' | 'cpp' | 'java' | 'android' | 'rust' | 'go' | 'flutter' | 'unknown'

export interface RepoFile {
  readonly path: string
  readonly bytes: number
  readonly mtimeMs?: number
}

export interface RepoIndexStats {
  readonly files: number
  readonly scanned: number
  readonly reused: number
  readonly truncated: boolean
}

export interface PatchHunk {
  readonly path: string
  readonly oldText: string
  readonly newText: string
}

export interface CodingOracle {
  readonly command: string
  readonly args: readonly string[]
  readonly cwd: string
  /**
   * The environment the oracle runs with, as plain data.
   *
   * The oracle runs the project's own check (`npx tsc`, `python -m pytest`), so it has to
   * execute against the project's RESOLVED runtime - E2's main rule again, and the reason
   * this is a field on the oracle rather than something the caller passes separately: the
   * command and the environment it runs in are one decision.
   *
   * It arrives as a plain record because this package does not depend on
   * `@openassist/environment`. When it is absent the child inherits the sanitised parent
   * environment, which is the behaviour that existed before.
   */
  readonly env?: Readonly<Record<string, string>>
}

export interface ErrorPattern {
  readonly id: string
  readonly language: 'js' | 'ts' | 'py' | 'any'
  readonly pattern: RegExp
  readonly hint: string
}

export interface ParsedDiagnostic {
  readonly id: string
  readonly file: string | null
  readonly message: string
  readonly hint: string
}

export interface BaselineCapture {
  readonly at: number
  readonly command: string
  readonly code: number
  readonly stdout: string
  readonly stderr: string
  readonly failingTests: readonly string[]
}

const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.py', '.json', '.md', '.css', '.html', '.mjs', '.cjs',
  '.mts', '.cts', '.rs', '.go', '.mod', '.toml', '.dart', '.yaml', '.yml', '.c', '.cpp', '.cc', '.cxx', '.h', '.hpp',
  '.cs', '.csproj', '.fs', '.fsproj', '.vb', '.vbproj', '.sln', '.slnx', '.xaml', '.java', '.kt', '.kts', '.xml', '.gradle', '.sql'])
const ignored = new Set(['node_modules', '.git', '.gradle', '.dart_tool', '.venv', '__pycache__', 'dist', 'out', 'build', 'obj', 'bin', 'target', '.next', 'vendor'])
const solution = /\.slnx?$/i
const managedProject = /\.(cs|fs|vb)proj$/i
const secretName = /^(?:\.env(?:\.|$)|id_(?:rsa|dsa|ecdsa|ed25519)$)|\.(?:pem|key|p12|pfx|keystore)$/iu

/**
 * A flat view of the curated error table in `error-map.ts`, kept for callers
 * that only want "id + first pattern + hint". The real table lives there; this
 * exists so the older single-pattern shape keeps working.
 */
export const ERROR_MAP: readonly ErrorPattern[] = ERROR_RULES.map((rule) => ({
  id: rule.id,
  language: narrowLanguage(rule.languages),
  pattern: rule.patterns[0] ?? /(?!)/u,
  hint: rule.hint
}))

function narrowLanguage(languages: readonly ErrorLanguage[]): ErrorPattern['language'] {
  if (languages.includes('ts')) return 'ts'
  if (languages.includes('js')) return 'js'
  if (languages.includes('py')) return 'py'
  return 'any'
}

export class RepoIndex {
  readonly root: string
  readonly files: RepoFile[] = []
  kind: ProjectKind = 'unknown'
  stats: RepoIndexStats = { files: 0, scanned: 0, reused: 0, truncated: false }
  #cache = new Map<string, RepoFile>()

  constructor(root: string) {
    this.root = resolve(root)
  }

  truncated = false

  async build(maxFiles = 4_000, signal?: AbortSignal): Promise<void> {
    if (!Number.isSafeInteger(maxFiles) || maxFiles < 1) throw new RangeError('Invalid file limit')
    signal?.throwIfAborted()
    const files: RepoFile[] = []
    const kind = detectProjectKind(this.root)
    const nextCache = new Map<string, RepoFile>()
    let scanned = 0
    let reused = 0
    const truncated = await walk(this.root, files, maxFiles, signal, this.#cache, nextCache, () => {
      scanned++
    }, () => {
      reused++
    })
    signal?.throwIfAborted()
    this.files.length = 0
    for (const file of files) this.files.push(file)
    this.kind = kind
    this.truncated = truncated
    this.#cache = nextCache
    this.stats = { files: files.length, scanned, reused, truncated }
  }

  find(name: string): readonly RepoFile[] {
    const needle = name.toLowerCase()
    return this.files.filter((file) => file.path.toLowerCase().includes(needle)).slice(0, 40)
  }
}

function listProject(root: string) {
  try {
    return readdirSync(root, { withFileTypes: true })
  } catch { return [] }
}

function sourceKind(names: readonly string[]): ProjectKind {
  if (names.some(name => managedProject.test(name) || solution.test(name) || /\.(?:cs|fs|vb)$/i.test(name))) return 'dotnet'
  if (names.some(name => /\.(?:cpp|cc|cxx|c|h|hpp)$/i.test(name))) return 'cpp'
  if (names.some(name => /\.(?:java|kt)$/i.test(name))) return 'java'
  if (names.some(name => /\.py$/i.test(name))) return 'python'
  return 'unknown'
}

export function detectProjectKind(root: string): ProjectKind {
  const entries = listProject(root)
  const files = entries.filter(e => e.isFile()).map(e => e.name)
  const children = entries.filter(e => e.isDirectory() && !ignored.has(e.name.toLowerCase())).slice(0, 64)
  if (files.includes('pubspec.yaml')) return 'flutter'
  if (files.includes('Cargo.toml')) return 'rust'
  if (files.includes('go.mod')) return 'go'
  if (files.includes('AndroidManifest.xml')) return 'android'
  if (files.some(name => /^(?:gradlew(?:\.bat)?|(?:settings|build)\.gradle(?:\.kts)?)$/i.test(name))) {
    for (const dir of ['', ...children.map(e => e.name)]) {
      if (existsSync(join(root, dir, 'src', 'main', 'AndroidManifest.xml'))) return 'android'
    }
    return 'java'
  }
  if (files.includes('pom.xml')) return 'java'
  if (files.some(name => solution.test(name) || managedProject.test(name))) return 'dotnet'
  if (files.includes('CMakeLists.txt')) return 'cpp'
  if (files.includes('package.json')) return 'node'
  if (files.some(name => ['pyproject.toml','requirements.txt','setup.py'].includes(name))) return 'python'
  if (files.some(name => ['global.json','Directory.Build.props','Directory.Build.targets'].includes(name))) return 'dotnet'
  const direct = sourceKind(files)
  if (direct !== 'unknown') return direct
  const nested = new Set<ProjectKind>()
  for (const dir of children) {
    const kind = sourceKind(listProject(join(root, dir.name)).filter(e => e.isFile()).map(e => e.name))
    if (kind !== 'unknown') nested.add(kind)
    if (nested.size > 1) return 'unknown'
  }
  return [...nested][0] ?? 'unknown'
}

// This helper only selects a check. The IDE's approved task service owns
// multi-project builds, dependency restoration and Windows batch wrappers.
export function selectOracle(kind: ProjectKind, cwd: string): CodingOracle | null {
  const has = (file: string) => existsSync(join(cwd, file))
  if (kind === 'node' && has('tsconfig.json') && has('node_modules/typescript/bin/tsc')) {
    return { command: 'node', args: ['./node_modules/typescript/bin/tsc', '--noEmit', '-p', '.'], cwd }
  }
  if (kind === 'python') return { command: process.platform === 'win32' ? 'py' : 'python', args: ['-m', 'pytest', '-q'], cwd }
  if (kind === 'dotnet') {
    const files = listProject(cwd).filter(e => e.isFile()).map(e => e.name)
    const solutions = files.filter(name => solution.test(name))
    const targets = solutions.length ? solutions : files.filter(name => managedProject.test(name))
    if (targets.length === 1) return { command: 'dotnet', args: ['build', './' + targets[0], '--no-restore', '--nologo'], cwd }
  }
  if (kind === 'cpp' && has('build/CMakeCache.txt')) return { command: 'cmake', args: ['--build', 'build', '--config', 'Debug', '--parallel'], cwd }
  if (kind === 'rust' && has('Cargo.toml')) return { command: 'cargo', args: ['test', '--all-targets'], cwd }
  if (kind === 'go' && has('go.mod')) return { command: 'go', args: ['test', './...'], cwd }
  if (process.platform !== 'win32') {
    if (kind === 'flutter' && has('pubspec.yaml')) return { command: 'flutter', args: ['test'], cwd }
    if (kind === 'java' && has('pom.xml')) return { command: 'mvn', args: ['-q', 'test'], cwd }
    if ((kind === 'android' || kind === 'java') && has('gradlew')) return { command: './gradlew', args: ['test'], cwd }
  }
  return null
}

export function validatePatch(hunk: PatchHunk): { ok: true } | { ok: false; reason: string } {
  if (hunk.oldText.length === 0) return { ok: false, reason: 'Patch must include oldText; whole-file rewrite is banned.' }
  if (hunk.oldText === hunk.newText) return { ok: false, reason: 'Patch is a no-op.' }
  if (hunk.newText.length > 200_000) return { ok: false, reason: 'Patch is too large.' }
  return { ok: true }
}

export async function applyPatch(root: string, hunk: PatchHunk): Promise<{ ok: true } | { ok: false; reason: string }> {
  const gate = validatePatch(hunk)
  if (!gate.ok) return gate
  const base = await realpath(root)
  const parts = hunk.path.split(/[\\/]/)
  if (isAbsolute(hunk.path) || hunk.path.includes(':') || parts.some(p => p === '..' || p.toLowerCase() === '.git') ||
      secretName.test(basename(hunk.path))) return { ok: false, reason: 'A protected or external path cannot be patched.' }
  const full = resolve(base, hunk.path)
  const info = await lstat(full)
  if (!info.isFile() || info.nlink !== 1 || relative(full, await realpath(full)) !== '' || info.size > 2_000_000)
    return { ok: false, reason: 'Choose a regular unlinked workspace text file under 2 MB.' }
  const current = await readFile(full, 'utf8')
  if (current.includes('\u0000') || current.includes('\ufffd')) return { ok: false, reason: 'Expected UTF-8 text.' }
  const at = current.indexOf(hunk.oldText)
  if (at < 0 || at !== current.lastIndexOf(hunk.oldText)) return { ok: false, reason: 'oldText must match exactly once.' }
  const next = current.replace(hunk.oldText, () => hunk.newText)
  await writeFile(full, next, 'utf8')
  return { ok: true }
}

export async function captureBaseline(oracle: CodingOracle, signal: AbortSignal): Promise<BaselineCapture> {
  const result = await runOracle(oracle, signal)
  return {
    at: Date.now(),
    command: `${oracle.command} ${oracle.args.join(' ')}`,
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
    failingTests: parseFailingTests(`${result.stdout}\n${result.stderr}`)
  }
}

/**
 * Parse tool output for recognisable failure signatures.
 *
 * Delegates to the curated table in `error-map.ts`. The older shape is
 * preserved (id/file/message/hint) so existing callers keep working, but the
 * matches now come from the full multi-pattern table rather than a single
 * regex per entry.
 */
export function parseErrorMap(text: string): readonly ParsedDiagnostic[] {
  return matchDiagnostics(text).map((match) => ({
    id: match.ruleId,
    file: match.file,
    message: match.message,
    hint: match.hint
  }))
}

export function parseFailingTests(text: string): readonly string[] {
  const names = new Set<string>()
  for (const match of text.matchAll(/\bFAIL(?:ED)?\s+(\S+)/gu)) {
    const name = match[1]
    if (name !== undefined) names.add(name)
  }
  return [...names]
}

/**
 * Attach a composed environment to an oracle that was selected without one.
 *
 * `selectOracle` builds an oracle from the project kind alone - it has no environment to
 * give it, and this package cannot compose one. The caller (the operator loop, or the
 * desktop) has the composed plan, so this is how it reaches the oracle without either
 * side importing the other's machinery. A `null` oracle stays `null`: "no oracle for
 * this workspace" must never turn into a fabricated one.
 */
export function withOracleEnv(
  oracle: CodingOracle | null,
  env: Readonly<Record<string, string>> | undefined
): CodingOracle | null {
  if (oracle === null) return null
  if (env === undefined) return oracle
  return { ...oracle, env }
}

export function runOracle(oracle: CodingOracle, signal: AbortSignal): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    signal.throwIfAborted()
    const owner = windowsTaskJobPath()
    if (process.platform === 'win32' && !owner) throw new Error('The Windows task helper is missing. Repair SXCLAW and retry.')
    const env = stripSensitiveEnvKeys({ ...process.env, ...(oracle.env ?? {}) })
    // CreateProcess needs an absolute executable. Honor the selected toolchain
    // without resolving a same-named file in the project or using a shell.
    const tool = owner ? resolveExecutable(oracle.command, {env}) : oracle.command
    if (!tool || (owner && !/\.exe$/iu.test(tool))) throw new Error('Project tool unavailable. Check Project setup and retry.')
    const child = spawn(owner ?? tool, owner ? ['--argv', tool, ...oracle.args] : [...oracle.args], {
      cwd: oracle.cwd,
      shell: false,
      windowsHide: true,
      stdio: [owner ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      // Sanitised even without a composed plan: this oracle runs a project's test
      // command, and a test command has no business reading the user's provider keys.
      env
    })
    // Await close even on cancellation so no child still holds the workspace
    // when the operator reports completion or starts the next check.
    const stop = () => {
      if (owner) child.stdin?.end()
      else child.kill()
    }
    child.stdin?.on('error', () => { if (signal.aborted) child.kill() })
    signal.addEventListener('abort', stop, { once: true })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-64_000)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-64_000)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop)
      if (signal.aborted) return reject(signal.reason)
      resolvePromise({ code: code ?? 1, stdout, stderr })
    })
  })
}

export function commandExists(command: string): boolean {
  try {
    accessSync(command)
    return true
  } catch {
    return false
  }
}

// ── Coding-agent permission gating (PRDIDE §7.4, PHASE 11) ───────────────────

/** Per-workspace permission levels, ordered by increasing capability (§7.4). */
export type CodePermissionLevel = 'read-only' | 'propose' | 'edit' | 'execute'

const LEVEL_RANK: Record<CodePermissionLevel, number> = {
  'read-only': 0,
  propose: 1,
  edit: 2,
  execute: 3
}

/**
 * The capability a coding-agent tool needs, independent of the concrete tool
 * name. Mapping tools to a capability (rather than hardcoding names) keeps the
 * gate honest when new tools are added: an unmapped tool defaults to the
 * highest requirement, so a forgotten mapping fails CLOSED (never silently
 * runs at read-only). Mirrors the entitlement fail-closed lesson.
 */
export type AgentToolCapability =
  | 'inspect'    // read/search/analyse — LEVEL 0
  | 'propose'    // generate a patch (applying it still needs consent) — LEVEL 1
  | 'edit'       // apply file ops inside the workspace — LEVEL 2
  | 'execute'    // run terminal/tasks — LEVEL 3

const CAPABILITY_MIN_LEVEL: Record<AgentToolCapability, CodePermissionLevel> = {
  inspect: 'read-only',
  propose: 'propose',
  edit: 'edit',
  execute: 'execute'
}

/**
 * A gate verdict. `allow` runs immediately; `confirm` runs only after explicit
 * user consent (the level permits it but the action is consent-gated, e.g.
 * applying a patch at PROPOSE, or a network-affecting command one level up);
 * `deny` is refused outright because the workspace level is too low.
 */
export interface AgentGateVerdict {
  readonly outcome: 'allow' | 'confirm' | 'deny'
  readonly reason: string
}

export interface AgentGateInput {
  readonly capability: AgentToolCapability
  readonly level: CodePermissionLevel
  /**
   * Network-affecting commands (install, push, publish, curl|sh) sit ONE level
   * up from their surface level: an EXECUTE workspace still asks before them
   * (§7.4). The caller flags these from the terminal-risk classifier.
   */
  readonly networkAffecting?: boolean
  /** A patch APPLY is always consent-gated even at EDIT+ (§7.4 LEVEL 1 rule). */
  readonly isApply?: boolean
}

/**
 * Decide whether a coding-agent tool may run at the workspace's permission
 * level. Pure and total: every capability × level pair has a defined verdict,
 * and the default requirement is the strictest, so an unmapped capability is
 * denied rather than run.
 */
export function gateAgentTool(input: AgentGateInput): AgentGateVerdict {
  const required = CAPABILITY_MIN_LEVEL[input.capability]
  const have = LEVEL_RANK[input.level]
  const need = LEVEL_RANK[required]

  if (typeof have !== 'number' || typeof need !== 'number' || have < need) {
    return {
      outcome: 'deny',
      reason: `This action needs the "${required}" permission level; the workspace is "${input.level}".`
    }
  }

  // Inspect is always allowed once the level is sufficient (it is the floor).
  if (input.capability === 'inspect') return { outcome: 'allow', reason: 'Read-only inspection.' }

  // Proposing a patch never writes, so it is allowed at PROPOSE+; APPLYING one
  // always asks, regardless of level (§7.4).
  if (input.capability === 'propose') {
    return input.isApply === true
      ? { outcome: 'confirm', reason: 'Applying a patch always needs your approval.' }
      : { outcome: 'allow', reason: 'Generating a patch does not touch disk.' }
  }

  // EDIT file ops: allowed at EDIT+, but a network-affecting action bumps up a
  // level, so EDIT asks and only EXECUTE could run it without asking — and even
  // EXECUTE asks for network-affecting commands.
  if (input.networkAffecting === true) {
    return { outcome: 'confirm', reason: 'Network-affecting actions always ask first.' }
  }

  // A patch apply at EDIT+ still asks (it is a write the user should see).
  if (input.isApply === true) {
    return { outcome: 'confirm', reason: 'Applying changes needs your approval.' }
  }

  return { outcome: 'allow', reason: `Permitted at the "${input.level}" level.` }
}

// ── Bounded repair loop (PRDIDE §7.5, PHASE 11) ──────────────────────────────

export interface RepairBudget {
  readonly maxAttempts: number
  readonly attemptsUsed: number
}

export interface RepairDecision {
  readonly proceed: boolean
  readonly attempt: number
  readonly reason: string
}

/** The hard default cap on autonomous repair attempts (§7.5). */
export const DEFAULT_MAX_REPAIR_ATTEMPTS = 3

/**
 * Decide whether another repair attempt is allowed. On exhaustion the agent
 * STOPS and reports — there is no infinite autonomous repair, ever (§7.5). Pure
 * so the cap is unit-tested rather than trusted.
 */
export function nextRepairDecision(budget: RepairBudget): RepairDecision {
  const cap = Number.isInteger(budget.maxAttempts) && budget.maxAttempts >= 0
    ? budget.maxAttempts
    : DEFAULT_MAX_REPAIR_ATTEMPTS
  if (budget.attemptsUsed >= cap) {
    return {
      proceed: false,
      attempt: budget.attemptsUsed,
      reason: `Repair cap reached (${cap} ${cap === 1 ? 'attempt' : 'attempts'}). Stopping and reporting the last failure.`
    }
  }
  return {
    proceed: true,
    attempt: budget.attemptsUsed + 1,
    reason: `Repair attempt ${budget.attemptsUsed + 1} of ${cap}.`
  }
}

async function walk(
  root: string,
  files: RepoFile[],
  maxFiles: number,
  signal?: AbortSignal,
  previous = new Map<string, RepoFile>(),
  next = new Map<string, RepoFile>(),
  onScanned = () => undefined,
  onReused = () => undefined
): Promise<boolean> {
  const queue = [root]
  let truncated = false
  for (const current of queue) {
    signal?.throwIfAborted()
    let entries
    try { entries = await readdir(current, { withFileTypes: true }) }
    catch (error) {
      if (current === root) throw error
      truncated = true
      continue
    }
    for (const entry of entries) {
      signal?.throwIfAborted()
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        if (ignored.has(entry.name.toLowerCase())) continue
        if (queue.length >= 10_000) truncated = true
        else queue.push(full)
        continue
      }
      if (!entry.isFile() || secretName.test(entry.name)) continue
      if (entry.name !== 'CMakeLists.txt' && !TEXT_EXTS.has(extname(entry.name).toLowerCase())) continue
      if (files.length >= maxFiles) return true
      const info = await lstat(full).catch(() => null)
      if (!info?.isFile()) { truncated = true; continue }
      const path = relative(root, full).replaceAll('\\', '/')
      const old = previous.get(path)
      const file = old?.bytes === info.size && old.mtimeMs === info.mtimeMs
        ? old
        : { path, bytes: info.size, mtimeMs: info.mtimeMs }
      if (old?.bytes === info.size && old.mtimeMs === info.mtimeMs) onReused()
      else onScanned()
      next.set(path, file)
      files.push(file)
    }
  }
  return truncated
}
