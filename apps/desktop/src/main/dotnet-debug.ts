import { MAX_DESKTOP_PROJECTS } from '@openassist/shared-contracts'
/**
 * .NET / C# managed debugging foundation (Master PRD DOT-006).
 *
 * This module owns everything that can be built and proven WITHOUT a managed
 * debug adapter or a .NET SDK on the machine:
 *
 *  - environment diagnosis that distinguishes the `dotnet` launcher, its
 *    runtime(s), an installed SDK and a managed debug adapter;
 *  - `.csproj` parsing (target framework, assembly name, output type);
 *  - a bounded project scan for the Debug panel;
 *  - locating the built assembly + portable PDB, detecting missing/ambiguous/
 *    stale output without guessing;
 *  - matching the detected `dotnet build` managed task to a project;
 *  - the exact Launch configuration NetCoreDbg's VSCode (DAP) interpreter reads;
 *  - refusing C# logpoints, which NetCoreDbg does not advertise.
 *
 * The real DAP session itself is the existing `IdeService` path: NetCoreDbg is
 * started with `--server=<port> --interpreter=vscode` and the existing DAP
 * client connects over loopback TCP. No second debugger framework exists.
 *
 * HONESTY: nothing here claims a working .NET debug session. The real-process
 * acceptance test is environment-gated on an actual SDK + `netcoredbg`; this
 * machine has neither, so the milestone stays blocked rather than simulated.
 */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { readFile, realpath, lstat } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { CodeTask } from '@openassist/shared-contracts'
import { dapServersFor, findServerSpec, resolveExecutable, type ProbeOptions } from '@openassist/computer-use'
import { parseSdkInstallations, type DotnetSdkInstallation } from './dotnet-sdk'

export const NETCOREDBG_ADAPTER_ID = 'netcoredbg'
export const DOTNET_DEBUG_LANGUAGE = 'csharp'

/**
 * Resolve the tool paths against the SAME composed environment the debugger will
 * be spawned with. Availability is a filesystem fact here, not a readiness claim:
 * the adapter must still answer DAP, and the SDK must still build.
 */
export function inspectDotnetTools(input: {
  readonly workspaceRoot: string
  readonly env?: Record<string, string>
}): { readonly dotnetPath: string | null; readonly adapterPath: string | null; readonly adapterInstallHint: string } {
  const options: ProbeOptions = {
    workspaceRoot: input.workspaceRoot,
    ...(input.env === undefined ? {} : { env: input.env })
  }
  const spec = findServerSpec(NETCOREDBG_ADAPTER_ID)
  const adapter = dapServersFor(DOTNET_DEBUG_LANGUAGE, options).find((server) => server.id === NETCOREDBG_ADAPTER_ID)
  return {
    dotnetPath: resolveExecutable('dotnet', options),
    adapterPath: adapter?.available === true ? adapter.resolvedPath : null,
    adapterInstallHint: spec?.installHint ?? 'Install NetCoreDbg (MIT) and put netcoredbg on PATH.'
  }
}

/** One diagnostic command; injected so the probes are testable without dotnet. */
export interface DotnetCommandResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
}
export type DotnetCommandRunner = (file: string, args: readonly string[], timeoutMs: number) => Promise<DotnetCommandResult>

export interface DotnetEnvironment {
  readonly dotnetPath: string | null
  readonly launcherVersion: string | null
  readonly sdkVersions: readonly string[]
  readonly sdkInstallations: readonly DotnetSdkInstallation[]
  readonly runtimes: readonly { readonly name: string; readonly version: string }[]
  readonly adapterAvailable: boolean
  readonly adapterPath: string | null
  readonly adapterInstallHint: string
}

export interface DotnetProjectInfo {
  readonly targetFrameworks: readonly string[]
  readonly assemblyName: string | null
  readonly outputType: string | null
}

export interface DotnetProjectEntry {
  /** Workspace-relative path with forward slashes. */
  readonly path: string
  readonly targetFrameworks: readonly string[]
  readonly assemblyName: string | null
}

export interface DotnetArtifact {
  readonly dll: string
  readonly pdb: string | null
  readonly projectDirectory: string
  readonly assemblyName: string
  readonly framework: string
  /** True when a source/manifest is newer than the assembly. */
  readonly stale: boolean
}

export type DotnetArtifactFailureCode =
  | 'E-DOTNET-PROJECT'
  | 'E-DOTNET-NO-BUILD'
  | 'E-DOTNET-AMBIGUOUS'
  | 'E-DOTNET-UNREADABLE'

export type DotnetArtifactResolution =
  | { readonly ok: true; readonly artifact: DotnetArtifact }
  | {
      readonly ok: false
      readonly code: DotnetArtifactFailureCode
      readonly message: string
      /** Workspace-relative candidates when the build was ambiguous. */
      readonly candidates?: readonly string[]
    }

const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj', '.vs', 'packages', '.idea', 'out', 'dist', 'build'])
const SOURCE_EXTENSIONS = ['.cs', '.csproj', '.props', '.targets']
const MAX_PROJECT_FILE_BYTES = 512 * 1024

const toPosix = (value: string): string => value.split(sep).join('/')
const firstLine = (value: string): string | null => {
  const line = value.split(/\r?\n/u).map((entry) => entry.trim()).find((entry) => entry.length > 0)
  return line ?? null
}

const runSafely = async (run: DotnetCommandRunner, file: string, args: readonly string[], timeoutMs: number): Promise<DotnetCommandResult> => {
  try {
    return await run(file, args, timeoutMs)
  } catch (error) {
    return { stdout: '', stderr: error instanceof Error ? error.message : 'probe failed', exitCode: null }
  }
}

/** `9.0.100 [C:\\Program Files\\dotnet\\sdk]` → `9.0.100` */
export function parseSdkVersions(text: string): string[] {
  const versions: string[] = []
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*(\d+\.\d+\.\d+[^\s\[]*)\s*\[/u.exec(line)
    if (match?.[1] !== undefined && !versions.includes(match[1])) versions.push(match[1])
  }
  return versions
}

/** `Microsoft.NETCore.App 9.0.7 [path]` → `{name, version}` (framework, not SDK). */
export function parseRuntimes(text: string): { name: string; version: string }[] {
  const runtimes: { name: string; version: string }[] = []
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*(\S+)\s+(\d+\.\d+\.\d+[^\s\[]*)\s*\[/u.exec(line)
    if (match?.[1] === undefined || match[2] === undefined) continue
    if (runtimes.some((entry) => entry.name === match[1] && entry.version === match[2])) continue
    runtimes.push({ name: match[1], version: match[2] })
  }
  return runtimes
}

const decodeXml = (value: string): string =>
  value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .trim()

const tagValues = (xml: string, tag: string): string[] => {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([^<]*)</${tag}>`, 'giu')
  const values: string[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    const value = decodeXml(match[1] ?? '')
    if (value.length > 0) values.push(value)
  }
  return values
}

/**
 * Parse the handful of MSBuild properties the debugger needs. Conditions are not
 * evaluated: the FIRST TargetFramework/w TargetFrameworks are used, and the
 * artifact resolver refuses an ambiguous multi-target output rather than guessing.
 */
export function parseDotnetProject(xml: string): DotnetProjectInfo {
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/gu, '')
  const plural = tagValues(withoutComments, 'TargetFrameworks')
  const singular = tagValues(withoutComments, 'TargetFramework')
  const frameworks: string[] = []
  for (const value of plural.length > 0 ? plural : singular) {
    for (const part of value.split(';')) {
      const framework = part.trim()
      if (framework.length === 0 || framework.length > 64) continue
      if (!/^[A-Za-z0-9._-]+$/u.test(framework)) continue
      if (!frameworks.includes(framework)) frameworks.push(framework)
    }
  }
  const assembly = tagValues(withoutComments, 'AssemblyName')[0] ?? null
  const webSdk = /<Project\b[^>]*?\sSdk\s*=\s*["']Microsoft\.NET\.Sdk\.Web(?:\/[^"']+)?["']/iu.test(withoutComments)
  const outputType = tagValues(withoutComments, 'OutputType')[0] ?? (webSdk ? 'Exe' : null)
  return { targetFrameworks: frameworks, assemblyName: assembly, outputType }
}

/** Accept only a workspace-relative path; absolute paths and `..` are refused. */
export function normalizeWorkspaceRelative(value: string): string | null {
  const normalized = value.replace(/\\/gu, '/').replace(/^\.\/+/u, '').replace(/\/+$/u, '')
  if (normalized.length === 0 || normalized.length > 1_024) return null
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)) return null
  if (normalized.startsWith('~')) return null
  const segments = normalized.split('/')
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) return null
  return normalized
}

const absoluteFromRelative = (root: string, relativePath: string): string =>
  join(root, ...relativePath.split('/'))

/** Bounded `.csproj` discovery; symlinks are not followed. */
export function discoverDotnetProjects(root: string, max: number = MAX_DESKTOP_PROJECTS): string[] {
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
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(join(directory, entry.name), depth + 1)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.csproj')) {
        found.push(toPosix(relative(root, join(directory, entry.name))))
      }
    }
  }
  walk(root, 0)
  return found.sort((left, right) => left.localeCompare(right))
}

/** Project entries for the status surface; unreadable files are skipped. */
export async function readDotnetProjects(root: string, max: number = MAX_DESKTOP_PROJECTS): Promise<DotnetProjectEntry[]> {
  const entries: DotnetProjectEntry[] = []
  for (const path of discoverDotnetProjects(root, max)) {
    try {
      const absolute = absoluteFromRelative(root, path)
      if (statSync(absolute).size > MAX_PROJECT_FILE_BYTES) continue
      const info = parseDotnetProject(await readFile(absolute, 'utf8'))
      entries.push({
        path,
        targetFrameworks: info.targetFrameworks,
        assemblyName: info.assemblyName ?? basename(path, '.csproj')
      })
    } catch {
      // An unreadable manifest is simply not offered; nothing is invented.
    }
  }
  return entries
}

// Classic WinForms outputs are .NET Framework executables or libraries,
// without the .runtimeconfig.json required by the CoreCLR debugger.
// Resolve only a single declared local Debug output. Never evaluate targets.
export async function frameworkPreview(root:string,project:string):Promise<string|null>{
  const relativePath=normalizeWorkspaceRelative(project)
  if(!relativePath || !relativePath.toLowerCase().endsWith('.csproj'))return null
  const file=absoluteFromRelative(root,relativePath)
  const dir=dirname(file)
  try{
    const stat=await lstat(file)
    if(!stat.isFile() || stat.size>MAX_PROJECT_FILE_BYTES ||
       (await realpath(file)).toLowerCase()!==file.toLowerCase())return null
    const xml=(await readFile(file,'utf8')).replace(/<!--[\s\S]*?-->/gu,'')
    if(!/<(?:UseWindowsForms>\s*true\s*<\/UseWindowsForms>|Reference\s+[^>]*Include\s*=\s*["']System\.Windows\.Forms[,"'])/iu.test(xml))return null
    const info=parseDotnetProject(xml)
    const frameworks=[...info.targetFrameworks,...tagValues(xml,'TargetFrameworkVersion').map(v=>'net'+v.replace(/^v/iu,'').replace(/\./gu,''))]
    if(frameworks.length!==1 || !/^net4(?:[5-8]\d?|0)$/iu.test(frameworks[0]!))return null
    const name=info.assemblyName??basename(file).slice(0,-7)
    if(!/^[\p{L}\p{N}_][\p{L}\p{N}._ -]{0,127}$/u.test(name))return null
    const output=info.outputType?.toLowerCase()??'library'
    if(!['exe','winexe','library'].includes(output))return null
    const artifact=name+(output==='library'?'.dll':'.exe')
    const found:string[]=[]
    for(const candidate of ['./bin/Debug/'+artifact,'./bin/Debug/'+frameworks[0]+'/'+artifact]){
      const path=join(dir,candidate)
      const item=await lstat(path).catch(()=>null)
      if(!item)continue
      if(!item.isFile() || (await realpath(path)).toLowerCase()!==path.toLowerCase() ||
         Math.max(stat.mtimeMs,newestSourceMtime(dir)??0)>item.mtimeMs)return null
      found.push(candidate)
    }
    return found.length===1 ? found[0]! : null
  }catch{return null}
}

function newestSourceMtime(directory: string): number | null {
  let newest: number | null = null
  let visited = 0
  const walk = (current: string, depth: number): void => {
    if (visited > 2_000 || depth > 6) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (visited > 2_000) return
      if (entry.isSymbolicLink()) continue
      const absolute = join(current, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(absolute, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (!SOURCE_EXTENSIONS.some((extension) => entry.name.toLowerCase().endsWith(extension))) continue
      visited += 1
      try {
        const mtime = statSync(absolute).mtimeMs
        if (newest === null || mtime > newest) newest = mtime
      } catch {
        // A file that vanished mid-walk cannot make the artifact fresher.
      }
    }
  }
  walk(directory, 0)
  return newest
}

/**
 * Locate the built assembly + PDB for a project.
 *
 * Prefers the standard `bin/<Configuration>/<tfm>/` layout, then a RID
 * subdirectory, then a bounded search under `bin/<Configuration>` (excluding
 * `ref`/`refint`, which never hold a runnable assembly). Two distinct assemblies
 * are reported as ambiguous: the debugger must never pick one at random.
 */
export async function resolveDotnetArtifacts(input: {
  readonly requireExecutable?: boolean
  readonly workspaceRoot: string
  readonly project: string
  readonly configuration: 'Debug' | 'Release'
  /** Optional selected target framework; omitted means any declared framework. */
  readonly framework?: string
}): Promise<DotnetArtifactResolution> {
  const project = normalizeWorkspaceRelative(input.project)
  if (project === null || !project.toLowerCase().endsWith('.csproj')) {
    return {
      ok: false,
      code: 'E-DOTNET-PROJECT',
      message: 'The debug target must be a workspace-relative .csproj path.'
    }
  }
  const projectAbsolute = absoluteFromRelative(input.workspaceRoot, project)
  if (!existsSync(projectAbsolute)) {
    return { ok: false, code: 'E-DOTNET-PROJECT', message: `The project does not exist: ${project}` }
  }
  let info: DotnetProjectInfo
  try {
    if (statSync(projectAbsolute).size > MAX_PROJECT_FILE_BYTES) {
      return { ok: false, code: 'E-DOTNET-PROJECT', message: `${project} is larger than 512 KB; it is not a normal project file.` }
    }
    info = parseDotnetProject(await readFile(projectAbsolute, 'utf8'))
  } catch {
    return { ok: false, code: 'E-DOTNET-UNREADABLE', message: `${project} could not be read.` }
  }
  if (input.requireExecutable && !/^(?:win)?exe$/iu.test(info.outputType?.trim() ?? '')) {
    return {ok:false, code:'E-DOTNET-PROJECT',message:'Select a runnable project with an Exe or WinExe output.'}
  }
  if (info.targetFrameworks.length === 0) {
    return {
      ok: false,
      code: 'E-DOTNET-PROJECT',
      message: `${project} has no <TargetFramework> (SDK-style property), so the output path cannot be resolved.`
    }
  }
  const projectDirectoryAbs = dirname(projectAbsolute)
  const projectDirectory = toPosix(relative(input.workspaceRoot, projectDirectoryAbs))
  const assemblyName = info.assemblyName ?? basename(project, '.csproj')
  const dllName = `${assemblyName}.dll`

  const binRoot = join(projectDirectoryAbs, 'bin', input.configuration)
  const candidates: string[] = []
  const addCandidate = (absolute: string): void => {
    const normalized = toPosix(relative(input.workspaceRoot, absolute))
    if (!candidates.includes(normalized)) candidates.push(normalized)
  }
  const frameworks = input.framework === undefined || input.framework === ''
    ? info.targetFrameworks
    : info.targetFrameworks.filter((framework) => framework === input.framework)
  if (frameworks.length === 0) {
    return { ok: false, code: 'E-DOTNET-PROJECT', message: `${project} does not declare target framework ${input.framework ?? ''}.` }
  }

  // 1. Standard framework directory, then one RID level below it.
  for (const framework of frameworks) {
    const frameworkDir = join(binRoot, framework)
    const direct = join(frameworkDir, dllName)
    if (existsSync(direct)) addCandidate(direct)
    if (!existsSync(direct) && existsSync(frameworkDir)) {
      try {
        for (const entry of readdirSync(frameworkDir, { withFileTypes: true })) {
          if (!entry.isDirectory() || entry.isSymbolicLink()) continue
          const nested = join(frameworkDir, entry.name, dllName)
          if (existsSync(nested)) addCandidate(nested)
        }
      } catch {
        // Unreadable framework dir: fall through to the wider search.
      }
    }
  }

  // 2. Bounded search under bin/<Configuration> when the standard layout missed.
  if (candidates.length === 0 && existsSync(binRoot)) {
    const walk = (directory: string, depth: number): void => {
      if (candidates.length > 1 || depth > 3) return
      let entries: import('node:fs').Dirent[]
      try {
        entries = readdirSync(directory, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (candidates.length > 1) return
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          if (entry.name === 'ref' || entry.name === 'refint') continue
          walk(join(directory, entry.name), depth + 1)
        } else if (entry.isFile() && entry.name === dllName) {
          addCandidate(join(directory, entry.name))
        }
      }
    }
    walk(binRoot, 0)
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      code: 'E-DOTNET-NO-BUILD',
      message: `No built ${dllName} was found under bin/${input.configuration}. Build the project in ${input.configuration} configuration first.`
    }
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      code: 'E-DOTNET-AMBIGUOUS',
      message: `More than one ${dllName} exists under bin/${input.configuration}; SXCLAW will not guess which target to debug. Remove the stale output or build one target framework at a time.`,
      candidates
    }
  }
  const dll = candidates[0] as string
  const dllAbsolute = absoluteFromRelative(input.workspaceRoot, dll)
  const pdbAbsolute = dllAbsolute.replace(/\.dll$/iu, '.pdb')
  const pdb = existsSync(pdbAbsolute) ? toPosix(relative(input.workspaceRoot, pdbAbsolute)) : null
  const sourceMtime = newestSourceMtime(projectDirectoryAbs)
  let stale = false
  try {
    const dllMtime = statSync(dllAbsolute).mtimeMs
    stale = sourceMtime !== null && sourceMtime > dllMtime
  } catch {
    return { ok: false, code: 'E-DOTNET-UNREADABLE', message: `${dll} exists but could not be inspected.` }
  }
  return {
    ok: true,
    artifact: {
      dll,
      pdb,
      projectDirectory,
      assemblyName,
      framework: toPosix(relative(binRoot, dllAbsolute)).split('/')[0] ?? '',
      stale
    }
  }
}

/**
 * The detected managed task that builds THIS project in the requested
 * configuration. Tasks are generated from detection; their cwd is the project
 * directory (undefined at the workspace root).
 */
export function findDotnetBuildTask(
  tasks: readonly CodeTask[],
  project: string,
  configuration: 'Debug' | 'Release'
): CodeTask | null {
  const normalized = normalizeWorkspaceRelative(project)
  if (normalized === null) return null
  const directory = normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : ''
  const wantsRelease = configuration === 'Release'
  return tasks.find((task) => {
    if (task.source !== 'dotnet') return false
    if (task.argv[0] !== 'dotnet' || task.argv[1] !== 'build') return false
    const cwd = (task.cwd ?? '').replace(/\\/gu, '/').replace(/\/+$/u, '')
    if (cwd !== directory) return false
    const configurationIndex = task.argv.indexOf('--configuration')
    const release = configurationIndex >= 0 && task.argv[configurationIndex + 1] === 'Release'
    return release === wantsRelease
  }) ?? null
}

/** C# logpoints are refused: NetCoreDbg does not advertise supportsLogPoints. */
export function logpointBreakpoints(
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
 * The Launch arguments NetCoreDbg's VSCode interpreter reads. Its source requires
 * `program` (a `.dll` is run through `dotnet`), reads `cwd`, `args`, `stopAtEntry`,
 * `env`, `justMyCode` and `enableStepFiltering`.
 */
export function netcoredbgLaunchConfig(input: {
  readonly program: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly stopOnEntry: boolean
}): Record<string, unknown> {
  return {
    program: input.program,
    args: [...input.args],
    cwd: input.cwd,
    stopOnEntry: input.stopOnEntry,
    justMyCode: true,
    enableStepFiltering: true
  }
}

/** Build log lines as bounded session output entries (the Debug Console tail). */
export function buildOutputLines(output: string, cap = 60): { category: 'stdout'; text: string }[] {
  const lines = output.split(/\r?\n/u).filter((line) => line.length > 0)
  return lines.slice(-cap).map((line) => ({ category: 'stdout' as const, text: line.slice(0, 8_000) }))
}

/** Probe the launcher, SDKs, runtimes and the managed adapter without installing anything. */
export async function probeDotnetEnvironment(input: {
  readonly dotnetPath: string | null
  readonly adapterPath: string | null
  readonly adapterInstallHint: string
  readonly run: DotnetCommandRunner
}): Promise<DotnetEnvironment> {
  const base = {
    dotnetPath: input.dotnetPath,
    adapterAvailable: input.adapterPath !== null,
    adapterPath: input.adapterPath,
    adapterInstallHint: input.adapterInstallHint
  }
  if (input.dotnetPath === null) {
    return { ...base, launcherVersion: null, sdkVersions: [], sdkInstallations: [], runtimes: [] }
  }
  const [version, sdks, runtimes] = await Promise.all([
    runSafely(input.run, input.dotnetPath, ['--version'], 15_000),
    runSafely(input.run, input.dotnetPath, ['--list-sdks'], 15_000),
    runSafely(input.run, input.dotnetPath, ['--list-runtimes'], 15_000)
  ])
  const sdkInstallations = parseSdkInstallations(sdks.stdout)
  return {
    ...base,
    launcherVersion: version.exitCode === 0 ? firstLine(version.stdout) : null,
    sdkVersions: sdkInstallations.length > 0 ? sdkInstallations.map((entry) => entry.version) : parseSdkVersions(sdks.stdout),
    sdkInstallations,
    runtimes: parseRuntimes(runtimes.stdout)
  }
}
