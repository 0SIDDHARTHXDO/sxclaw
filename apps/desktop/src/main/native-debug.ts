/**
 * C / C++ native debugging foundation (Master PRD CPP-005).
 *
 * Everything here is verifiable WITHOUT a compiler or a native debug adapter:
 * toolchain/adapter probes with versions, CMake project/target discovery,
 * executable + symbol resolution (missing/ambiguous/stale refusal), build-task
 * matching and the exact launch configs LLDB-DAP and GDB read.
 *
 * Both adapters use stdio: LLDB-DAP with no CLI arguments, GDB with
 * `--interpreter=dap -nx -nh --quiet`. Identity and initialize-only probes do
 * not establish native breakpoint/stack/locals acceptance. Nothing is bundled
 * or downloaded; genuine target debugging needs separate runtime evidence.
 */

import { accessSync, constants, existsSync, openSync, closeSync, readSync, readdirSync, statSync } from 'node:fs'
import { binaryArchitecture, type NativeAdapterProbe } from './native-adapter-probe'
import { homedir } from 'node:os'
import { toolchainExecutableKey } from '@openassist/shared-contracts'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { CodeTask } from '@openassist/shared-contracts'
import { findServerSpec, resolveExecutable, type ProbeOptions } from '@openassist/computer-use'

export const NATIVE_LANGUAGE = 'cpp'
export const LLDB_DAP_ID = 'lldb-dap'
export const GDB_ID = 'gdb'
const SYMBOL_SCAN_BYTES = 4 * 1024 * 1024
const MAX_PROJECT_FILE_BYTES = 512 * 1024
const SKIP_DIRS = new Set(['node_modules', '.git', '.vs', '.idea', 'bin', 'obj', 'out', 'dist', 'CMakeFiles', 'Testing', '_deps'])

export interface NativeCommandResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
}
export type NativeCommandRunner = (file: string, args: readonly string[], timeoutMs: number) => Promise<NativeCommandResult>

export interface NativeTool {
  readonly id: string
  readonly path: string
  readonly version: string | null
}

export interface NativeAdapter extends NativeTool {
  /** Only a successful injected identity/initialize probe establishes DAP transport. */
  readonly dapSupported: boolean
  readonly installHint: string
  readonly label: string
  readonly architecture: 'x64' | 'x86' | 'arm64' | 'unknown'
  readonly readiness: 'candidate' | 'incompatible'
  readonly acceptance: 'unverified'
  readonly compilerFamilies: readonly string[]
  readonly debugInfoFormats: readonly string[]
  readonly capabilities: { readonly launch: boolean; readonly attach: boolean; readonly breakpoints: 'unverified'; readonly variables: 'unverified'; readonly stepping: 'unverified' }
  readonly compatibilityNote: string
}

export interface NativeEnvironment {
  readonly compilers: readonly NativeTool[]
  readonly buildSystems: readonly NativeTool[]
  readonly adapters: readonly NativeAdapter[]
  /** The adapter MAIN will ask the service to use, or null when none is usable. */
  readonly recommendedAdapterId: string | null
}

export interface NativeProject {
  /** Workspace-relative directory (`''` is the workspace root). */
  readonly path: string
  readonly name: string | null
  readonly targets: readonly string[]
  readonly configured: boolean
}

export interface NativeArtifact {
  readonly executable: string
  readonly pdb: string | null
  readonly projectDirectory: string
  /** An INDICATOR for symbols, not proof: a sibling PDB or a DWARF section name. */
  readonly symbols: 'pdb' | 'dwarf' | 'unknown'
  readonly stale: boolean
}

export type NativeFailureCode =
  | 'E-NATIVE-INVALID'
  | 'E-NATIVE-PROJECT'
  | 'E-NATIVE-TARGET'
  | 'E-NATIVE-NO-BUILD'
  | 'E-NATIVE-AMBIGUOUS'
  | 'E-NATIVE-UNREADABLE'
  | 'E-NATIVE-NOT-CONFIGURED'

export type NativeArtifactResolution =
  | { readonly ok: true; readonly artifact: NativeArtifact }
  | {
      readonly ok: false
      readonly code: NativeFailureCode
      readonly message: string
      readonly candidates?: readonly string[]
    }

const toPosix = (value: string): string => value.split(sep).join('/')
const firstLine = (value: string): string | null => {
  const line = value.split(/\r?\n/u).map((entry) => entry.trim()).find((entry) => entry.length > 0)
  return line ?? null
}

/** First semver-ish number in a version banner (`GNU gdb (GDB) 14.2`). */
export function parseVersion(text: string): { major: number; minor: number; raw: string } | null {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/u.exec(firstLine(text) ?? text)
  if (match?.[1] === undefined || match[2] === undefined) return null
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    raw: match[3] === undefined ? `${match[1]}.${match[2]}` : `${match[1]}.${match[2]}.${match[3]}`
  }
}

/** Version prerequisite only; this does NOT probe GDB's Python/DAP interpreter. */
export function gdbDapSupported(versionText: string): boolean {
  const version = parseVersion(versionText)
  return version !== null && version.major >= 14
}

/** Accepts `''`/`'.'` for the workspace root, otherwise a confined relative path. */
export function normalizeProjectDirectory(value: string): string | null {
  const normalized = value.replace(/\\/gu, '/').replace(/^\.\/+/u, '').replace(/\/+$/u, '')
  if (normalized.length === 0 || normalized === '.') return ''
  if (normalized.length > 1_024) return null
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || normalized.startsWith('~')) return null
  const segments = normalized.split('/')
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) return null
  return normalized
}

/** CMakeLists.txt → project name and local executable targets. */
export function parseCmakeLists(text: string): { name: string | null; targets: readonly string[] } {
  const withoutComments = text.replace(/#[^\n]*/gu, '')
  const unquote = (value: string): string => value.replace(/^["']|["']$/gu, '').trim()
  const projectMatch = /\bproject\s*\(\s*([A-Za-z0-9_.-]+)/iu.exec(withoutComments)
  const name = projectMatch?.[1] === undefined ? null : unquote(projectMatch[1])
  const targets: string[] = []
  const pattern = /\badd_executable\s*\(\s*["']?([A-Za-z0-9_.-]+)["']?/giu
  let match: RegExpExecArray | null
  while ((match = pattern.exec(withoutComments)) !== null) {
    const target = unquote(match[1] ?? '')
    if (target.length === 0 || target.length > 120 || targets.includes(target)) continue
    targets.push(target)
  }
  return { name, targets }
}

const absoluteFromRelative = (root: string, relativePath: string): string =>
  relativePath.length === 0 ? root : join(root, ...relativePath.split('/'))

function isExecutableFile(absolute: string): boolean {
  try {
    const info = statSync(absolute)
    if (!info.isFile() || info.size === 0) return false
    if (process.platform === 'win32') return /\.exe$/iu.test(absolute)
    accessSync(absolute, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Bounded CMake project discovery; build output and dependencies are skipped. */
export function discoverNativeProjects(root: string, max = 20): string[] {
  const found: string[] = []
  const walk = (directory: string, depth: number): void => {
    if (found.length >= max || depth > 4) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= max) return
      if (entry.isSymbolicLink()) continue
      if (entry.isFile()) {
        if (entry.name === 'CMakeLists.txt') found.push(toPosix(relative(root, directory)))
        continue
      }
      if (!entry.isDirectory()) continue
      if (SKIP_DIRS.has(entry.name) || entry.name === 'build' || entry.name.startsWith('cmake-build-')) continue
      walk(join(directory, entry.name), depth + 1)
    }
  }
  walk(root, 0)
  return found.sort((left, right) => left.localeCompare(right))
}

export async function readNativeProjects(root: string, max = 20): Promise<NativeProject[]> {
  const projects: NativeProject[] = []
  for (const path of discoverNativeProjects(root, max)) {
    const directory = absoluteFromRelative(root, path)
    try {
      if (statSync(join(directory, 'CMakeLists.txt')).size > MAX_PROJECT_FILE_BYTES) continue
      const parsed = parseCmakeLists(await readFile(join(directory, 'CMakeLists.txt'), 'utf8'))
      projects.push({
        path,
        name: parsed.name,
        targets: parsed.targets,
        configured: existsSync(join(directory, 'build', 'CMakeCache.txt')) || existsSync(join(directory, 'CMakeCache.txt'))
      })
    } catch {
      // An unreadable manifest is not offered; nothing is invented.
    }
  }
  return projects
}

/** Bounded search for a target executable under the project and its build dir. */
function findExecutables(projectDirectoryAbs: string): string[] {
  const names = new Set<string>()
  const visited: string[] = []
  const record = (directory: string): void => {
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (!/\.exe$/iu.test(entry.name) && process.platform === 'win32') continue
      const absolute = join(directory, entry.name)
      if (isExecutableFile(absolute) && !visited.includes(absolute)) {
        visited.push(absolute)
        names.add(absolute)
      }
    }
  }
  const walk = (directory: string, depth: number): void => {
    if (depth > 3) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue
      if (entry.name === 'CMakeFiles' || entry.name === 'Testing' || entry.name === '_deps' || entry.name === 'node_modules') continue
      walk(join(directory, entry.name), depth + 1)
    }
    record(directory)
  }
  // Prefer the standard out-of-source build directory.
  const build = join(projectDirectoryAbs, 'build')
  if (existsSync(build)) walk(build, 0)
  walk(projectDirectoryAbs, 0)
  return [...names]
}

function hasDwarfIndication(absolute: string): boolean {
  let descriptor: number | null = null
  try {
    descriptor = openSync(absolute, 'r')
    const buffer = Buffer.alloc(SYMBOL_SCAN_BYTES)
    const read = readSync(descriptor, buffer, 0, SYMBOL_SCAN_BYTES, 0)
    const slice = buffer.subarray(0, read)
    return slice.includes('.debug_info') || slice.includes('.debug_line')
  } catch {
    return false
  } finally {
    if (descriptor !== null) {
      try { closeSync(descriptor) } catch { /* already closed */ }
    }
  }
}

function findPdb(absolute: string): string | null {
  const candidate = absolute.replace(/\.exe$/iu, '.pdb')
  return candidate !== absolute && existsSync(candidate) ? candidate : null
}

function newestSourceMtime(directory: string, maxEntries = 2_000): number | null {
  let newest: number | null = null
  let visited = 0
  const walk = (current: string, depth: number): void => {
    if (visited > maxEntries || depth > 6) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (visited > maxEntries) return
      if (entry.isSymbolicLink()) continue
      const absolute = join(current, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name === 'build' || entry.name.startsWith('cmake-build-')) continue
        walk(absolute, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (!/\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl)$/iu.test(entry.name) && entry.name !== 'CMakeLists.txt') continue
      visited += 1
      try {
        const mtime = statSync(absolute).mtimeMs
        if (newest === null || mtime > newest) newest = mtime
      } catch {
        // Vanished mid-walk; cannot make the artifact fresher.
      }
    }
  }
  walk(directory, 0)
  return newest
}

/**
 * Resolve the executable to debug from a CMake project or an explicit path.
 * Missing, ambiguous and (for a no-build launch) stale artifacts are refused.
 */
export async function resolveNativeArtifact(input: {
  readonly workspaceRoot: string
  readonly project?: string | null
  readonly executable?: string | null
  readonly target?: string | null
}): Promise<NativeArtifactResolution> {
  const hasProject = typeof input.project === 'string'
  const hasExecutable = typeof input.executable === 'string'
  if (hasProject === hasExecutable) {
    return { ok: false, code: 'E-NATIVE-INVALID', message: 'Choose exactly one native target: a CMake project or an executable.' }
  }

  if (hasExecutable) {
    const normalized = normalizeProjectDirectory(input.executable as string)
    if (normalized === null || normalized.length === 0) {
      return { ok: false, code: 'E-NATIVE-INVALID', message: 'The executable must be a workspace-relative file path.' }
    }
    const absolute = absoluteFromRelative(input.workspaceRoot, normalized)
    if (!existsSync(absolute) || !statSync(absolute).isFile()) {
      return { ok: false, code: 'E-NATIVE-NO-BUILD', message: `The executable does not exist: ${normalized}` }
    }
    if (process.platform === 'win32' && !/\.exe$/iu.test(absolute)) {
      return { ok: false, code: 'E-NATIVE-INVALID', message: `${normalized} is not a Windows .exe; a native debug target must be an executable image.` }
    }
    if (!isExecutableFile(absolute)) {
      return { ok: false, code: 'E-NATIVE-INVALID', message: `${normalized} is not an executable file (empty or not executable).` }
    }
    const pdbAbsolute = findPdb(absolute)
    return {
      ok: true,
      artifact: {
        executable: normalized,
        pdb: pdbAbsolute === null ? null : toPosix(relative(input.workspaceRoot, pdbAbsolute)),
        projectDirectory: toPosix(relative(input.workspaceRoot, dirname(absolute))) === '.' ? '' : toPosix(relative(input.workspaceRoot, dirname(absolute))),
        symbols: pdbAbsolute !== null ? 'pdb' : hasDwarfIndication(absolute) ? 'dwarf' : 'unknown',
        stale: false
      }
    }
  }

  const project = normalizeProjectDirectory(input.project as string)
  if (project === null) {
    return { ok: false, code: 'E-NATIVE-PROJECT', message: 'The CMake project must be a workspace-relative directory.' }
  }
  const projectDirectoryAbs = absoluteFromRelative(input.workspaceRoot, project)
  const manifest = join(projectDirectoryAbs, 'CMakeLists.txt')
  if (!existsSync(manifest)) {
    return { ok: false, code: 'E-NATIVE-PROJECT', message: `No CMakeLists.txt exists in ${project.length === 0 ? 'the workspace root' : project}.` }
  }
  let parsed: { name: string | null; targets: readonly string[] }
  try {
    if (statSync(manifest).size > MAX_PROJECT_FILE_BYTES) {
      return { ok: false, code: 'E-NATIVE-PROJECT', message: 'CMakeLists.txt is larger than 512 KB; it is not a normal project file.' }
    }
    parsed = parseCmakeLists(await readFile(manifest, 'utf8'))
  } catch {
    return { ok: false, code: 'E-NATIVE-UNREADABLE', message: 'CMakeLists.txt could not be read.' }
  }
  if (parsed.targets.length === 0) {
    return { ok: false, code: 'E-NATIVE-PROJECT', message: 'CMakeLists.txt declares no add_executable() target to debug.' }
  }
  const requestedTarget = typeof input.target === 'string' && input.target.length > 0 ? input.target : null
  if (requestedTarget !== null && !parsed.targets.includes(requestedTarget)) {
    return { ok: false, code: 'E-NATIVE-TARGET', message: `${requestedTarget} is not an add_executable() target in this CMakeLists.txt. Known targets: ${parsed.targets.join(', ')}.` }
  }
  const targets = requestedTarget === null ? parsed.targets : [requestedTarget]
  const located = findExecutables(projectDirectoryAbs)
    .filter((absolute) => targets.some((target) => basename(absolute).toLowerCase() === `${target.toLowerCase()}${process.platform === 'win32' ? '.exe' : ''}`))
  const candidates = [...new Set(located)].map((absolute) => toPosix(relative(input.workspaceRoot, absolute)))
  if (candidates.length === 0) {
    const searched = [toPosix(join(project, 'build')), project.length === 0 ? 'the workspace root' : project]
    return {
      ok: false,
      code: 'E-NATIVE-NO-BUILD',
      message: `No built executable was found for ${targets.join(', ')} under ${searched.join(' and ')}. Configure/build the project first (Debug or RelWithDebInfo produces debug symbols).`
    }
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      code: 'E-NATIVE-AMBIGUOUS',
      message: `More than one executable matches ${targets.join(', ')}; SXCLAW will not guess which binary to debug. Remove the stale build or select the target explicitly.`,
      candidates
    }
  }
  const executable = candidates[0] as string
  const absolute = absoluteFromRelative(input.workspaceRoot, executable)
  const pdbAbsolute = findPdb(absolute)
  const sourceMtime = newestSourceMtime(projectDirectoryAbs)
  let stale = false
  try {
    stale = sourceMtime !== null && sourceMtime > statSync(absolute).mtimeMs
  } catch {
    return { ok: false, code: 'E-NATIVE-UNREADABLE', message: `${executable} exists but could not be inspected.` }
  }
  return {
    ok: true,
    artifact: {
      executable,
      pdb: pdbAbsolute === null ? null : toPosix(relative(input.workspaceRoot, pdbAbsolute)),
      projectDirectory: project,
      symbols: pdbAbsolute !== null ? 'pdb' : hasDwarfIndication(absolute) ? 'dwarf' : 'unknown',
      stale
    }
  }
}

/** The detected `cmake --build build` task for this project directory. */
export function findNativeBuildTask(tasks: readonly CodeTask[], project: string): CodeTask | null {
  const directory = normalizeProjectDirectory(project)
  if (directory === null) return null
  return tasks.find((task) => {
    if (task.source !== 'cmake') return false
    if (task.argv[0] !== 'cmake' || !task.argv.includes('--build')) return false
    const cwd = (task.cwd ?? '').replace(/\\/gu, '/').replace(/\/+$/u, '')
    return cwd === directory
  }) ?? null
}

/** C/C++ logpoints are refused: neither adapter advertises DAP logpoints. */
export function nativeLogpointLines(
  groups: readonly { readonly path: string; readonly items: readonly { readonly line: number; readonly logMessage: string | null }[] }[]
): string[] {
  const found: string[] = []
  for (const group of groups) {
    for (const item of group.items) {
      if (item.logMessage !== null) found.push(`${group.path}:${item.line}`)
    }
  }
  return found
}

/**
 * Versioned launch contracts: LLVM llvmorg-18.1.8 lldb/tools/lldb-dap and
 * GDB 14.2 gdb/python/lib/gdb/dap/launch.py. No unproven console/init commands.
 * GDB env replaces the inferior environment; callers must supply the complete
 * sanitized, merged map when explicit overrides exist. Do not re-merge here.
 */
export function nativeLaunchConfig(
  adapterId: string,
  input: { readonly program: string; readonly args: readonly string[]; readonly cwd: string; readonly stopOnEntry: boolean; readonly env?: Readonly<Record<string, string>> }
): Record<string, unknown> | null {
  if (adapterId === LLDB_DAP_ID) {
    return {
      program: input.program, args: [...input.args], cwd: input.cwd, stopOnEntry: input.stopOnEntry,
      ...(input.env === undefined ? {} : { env: Object.entries(input.env).map(([key, value]) => `${key}=${value}`) })
    }
  }
  if (adapterId === GDB_ID) {
    return {
      program: input.program,
      args: [...input.args],
      cwd: input.cwd,
      stopAtBeginningOfMainSubprogram: input.stopOnEntry,
      ...(input.env === undefined ? {} : { env: { ...input.env } })
    }
  }
  return null
}

const ADAPTER_IDS = [LLDB_DAP_ID, GDB_ID] as const
const COMPILER_IDS = ['cl', 'gcc', 'g++', 'clang', 'clang++'] as const
const BUILD_SYSTEM_IDS = ['cmake', 'make', 'ninja'] as const

/**
 * Discover tools; adapters become transport candidates only after the injected
 * identity + initialize-only validator succeeds. No callback means discovery
 * only, never readiness inferred from a version banner.
 */
export async function probeNativeEnvironment(input: {
  readonly resolve: (command: string) => string | null
  readonly run: NativeCommandRunner
  readonly validateAdapter?: (adapterId: 'lldb-dap' | 'gdb', path: string) => Promise<NativeAdapterProbe>
}): Promise<NativeEnvironment> {
  const versionOf = async (id: string, path: string, args: readonly string[]): Promise<string | null> => {
    try {
      const result = await input.run(path, id === 'cl' ? [] : args, 15_000)
      const output = `${result.stdout}\n${result.stderr}`
      return result.exitCode === 0 ? parseVersion(output)?.raw ?? firstLine(output) : null
    } catch {
      return null
    }
  }

  const compilers: NativeTool[] = []
  for (const id of COMPILER_IDS) {
    const path = input.resolve(id)
    if (path === null) continue
    compilers.push({ id, path, version: await versionOf(id, path, ['--version']) })
  }
  const buildSystems: NativeTool[] = []
  for (const id of BUILD_SYSTEM_IDS) {
    const path = input.resolve(id)
    if (path === null) continue
    buildSystems.push({ id, path, version: await versionOf(id, path, ['--version']) })
  }
  const adapters: NativeAdapter[] = []
  for (const id of ADAPTER_IDS) {
    const path = input.resolve(id)
    if (path === null) continue
    let validation: NativeAdapterProbe | null = null
    if (input.validateAdapter !== undefined) {
      try { validation = await input.validateAdapter(id, path) } catch { /* failure is incompatible, never a version fallback */ }
    }
    const version = input.validateAdapter === undefined ? await versionOf(id, path, ['--version']) : validation?.version ?? null
    const spec = findServerSpec(id)
    const arch = validation?.architecture ?? binaryArchitecture(path)
    const usable = validation?.adapterId === id && validation.identityValid && validation.transportVerified && validation.code === null
    adapters.push({
      id,
      path: validation?.path ?? path,
      version,
      dapSupported: usable,
      installHint: spec?.installHint ?? `Select an existing approved ${id} binary in Toolchains. Nothing is downloaded.`,
      label: spec?.label ?? id,
      architecture: arch,
      readiness: usable || input.validateAdapter === undefined ? 'candidate' : 'incompatible',
      acceptance: 'unverified',
      compilerFamilies: id === GDB_ID ? ['gcc', 'clang-dwarf'] : ['clang', 'msvc (requires PDB acceptance)'],
      debugInfoFormats: id === GDB_ID ? ['DWARF (requires target acceptance)'] : ['DWARF/PDB (requires target acceptance)'],
      capabilities: { launch: usable, attach: false, breakpoints: 'unverified', variables: 'unverified', stepping: 'unverified' },
      compatibilityNote: input.validateAdapter === undefined
        ? 'Discovery only: adapter identity and DAP transport have not been validated. A version banner is not readiness; target debugging acceptance remains unverified.'
        : usable
          ? 'Identity and DAP initialize over stdio verified only. Launch is a candidate; native breakpoint/stack/locals and target debug-info compatibility remain unverified.'
          : 'The adapter did not pass identity and DAP initialize validation. No native debugging capability is accepted; a GDB version alone does not prove Python/DAP support.'
    })
  }
  const recommended = adapters.find((adapter) => adapter.id === LLDB_DAP_ID && adapter.dapSupported)
    ?? adapters.find((adapter) => adapter.id === GDB_ID && adapter.dapSupported)
    ?? null
  return { compilers, buildSystems, adapters, recommendedAdapterId: recommended?.id ?? null }
}

/** Resolve the native adapter executables against the composed environment. */
export function inspectNativeTools(input: {
  readonly workspaceRoot: string
  readonly env?: Record<string, string>
}): (command: string) => string | null {
  const options: ProbeOptions = {
    workspaceRoot: input.workspaceRoot,
    ...(input.env === undefined ? {} : { env: input.env })
  }
  return (command) => {
    const resolved = resolveExecutable(command, options)
    if (resolved !== null || input.env?.[toolchainExecutableKey(command)] !== undefined) return resolved
    if (!['lldb-dap', 'gdb', 'clangd'].includes(command)) return null
    const roots = process.platform === 'win32' ? [
      join(input.env?.ProgramFiles ?? 'C:\\Program Files', 'LLVM', 'bin'),
      join(input.env?.['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'LLVM', 'bin'),
      join(homedir(), 'scoop', 'apps', command === 'gdb' ? 'mingw' : 'llvm', 'current', 'bin'),
      ...(command === 'gdb' ? ['C:/msys64/ucrt64/bin', 'C:/msys64/mingw64/bin', 'C:/mingw64/bin'] : [])
    ] : ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin']
    for (const directory of roots) {
      const file = join(directory, process.platform === 'win32' ? `${command}.exe` : command)
      if (existsSync(file) && statSync(file).isFile()) return file
    }
    return null
  }
}
