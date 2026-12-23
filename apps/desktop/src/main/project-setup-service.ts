import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { EnvToolchain, EnvProjectRequirement, LanguageId } from '@openassist/shared-contracts'
import { findMSBuild, installBuildTools, planBuildTools, type BuildToolsSetup } from './msbuild-installation'
import { compareVersionToConstraint, detectProjects } from '@openassist/environment'
import type { SettingsRepository } from '@openassist/database'
import { ProjectDependencyState } from './project-dependency-state'
import { projectToolFingerprint } from './project-tool-fingerprint'
import { projectSetupDeferSchema, type ProjectPendingState, type ProjectSetupDeferInput, type ProjectPendingRemoveInput } from '../../../../packages/shared-contracts/src/project-setup'
import { projectSetupApproveInputSchema, type ProjectSetupApproveInput, type ProjectSetupEntry, type ProjectSetupPlan } from '../../../../packages/shared-contracts/src/project-setup'
import { detectWorkspaceToolchains, LANGUAGE_CATALOG } from './language-toolchains'
import { findJdk, readJdkRelease } from './android-toolchain'
import { discoverAndroidProjects } from './android-project'
import { PORTABLE_TOOL_MANIFEST, portableChecksum } from './project-setup-manifest'
import { probeCompiler, probeNativeProjectTool, projectToolDestination, type ProjectToolInstallation, type ProjectToolInstallInput } from './provisioning-service'
import { spawnTool } from './android-process'
import { applyAndroidWrapperRepair, planAndroidWrapperRepair, type AndroidWrapperRepair } from './android-gradle'
import { generateAndroidWrapperFiles } from './android-wrapper-generation'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'

// CMake declares a language dialect (for example c++20), independently of the
// compiler's release number. Verify the requested dialect with the approved compiler.
function cppDialect(tool: string, constraint: string | null): string | null {
  return tool === 'cpp' && constraint && /^c\+\+(98|03|11|14|17|20|23|26)$/u.test(constraint) ? constraint : null
}

function matchesRequirement(tool: string, version: string, constraint: string | null): boolean {
  return constraint === null || cppDialect(tool, constraint) !== null || compareVersionToConstraint(version, constraint) === 'satisfied'
}

async function cleanupProbe(scratch: string): Promise<void> {
  // On Windows the compiler or a scanner may still hold its working directory
  // briefly. Never replace a successful probe or its actual error with EBUSY.
  try {
    await rm(scratch, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  } catch (error) {
    if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    const retry = setTimeout(() => {
      void rm(scratch, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }, 15_000)
    retry.unref()
  }
}

async function verifyCppDialect(executable: string, dialect: string, signal: AbortSignal): Promise<void> {
  const scratch = await mkdtemp(join(tmpdir(), 'sxclaw-cpp-standard-'))
  try {
    const source = join(scratch, 'standard.cpp')
    await writeFile(source, '#include <vector>\nint main() { std::vector<int> values; return values.size(); }\n')
    const result = await spawnTool(executable, ['-std=' + dialect, '-fsyntax-only', source], 30_000,
      { SystemRoot: process.env.SystemRoot, PATH: dirname(executable), TEMP: scratch, TMP: scratch }, signal, scratch)
    if (result.exitCode !== 0) throw new Error('The compiler cannot compile the project standard ' + dialect +
      '. Select a compiler that supports it and retry Project setup. ' + result.stderr.slice(0, 600))
  } finally { await cleanupProbe(scratch) }
}

function cmakeSourceHint(root: string): string[] {
  const file = join(root, 'CMakeLists.txt')
  try {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size > 256_000) return []
    const source = readFileSync(file, 'utf8').replace(/#[^\r\n]*/gu, '')
    const missing = new Set<string>()
    for (const call of source.matchAll(/\b(?:add_library|add_executable)\s*\(\s*[\w.-]+([^()]*)\)/giu)) {
      for (const token of (call[1] ?? '').matchAll(/(?:^|\s)(?:"([\w ./-]+\.(?:cpp|cxx|cc|c))"|([\w./-]+\.(?:cpp|cxx|cc|c)))(?=\s|$)/giu)) {
        const path = token[1] ?? token[2]
        if (path && !isAbsolute(path) && !path.split('/').includes('..') && !existsSync(join(root, path))) missing.add(path)
      }
    }
    return missing.size ? ['Source files referenced by CMake: ' + [...missing].slice(0, 6).join(', ').slice(0, 380) +
      '. These paths are absent from the source folder. If they are generated, run the generator. Otherwise restore the files or correct CMakeLists.txt, then configure again.'] : []
  } catch { return [] }
}

/** Derived only from IPC sender + authenticated session + workspace trust repository. */
export interface ProjectSetupScope { readonly workspacePath: string; readonly ownerId: string; readonly userId: string; readonly trusted: boolean }
export interface ProjectSetupServiceOptions {
  readonly storeRoot: string
  readonly settings?: Pick<SettingsRepository, 'get' | 'set'>
  readonly provisioning: { installProjectTool(input: ProjectToolInstallInput): Promise<ProjectToolInstallation> }
  /** Live lookup, not the scope captured when the request began. */
  readonly currentScope: (ownerId: string) => ProjectSetupScope | null
  /** Durable permission ledger; a missing/failed decision prevents every execution. */
  readonly recordDecision: (input: { scope: ProjectSetupScope; planId: string; approved: boolean; entryIds: readonly string[]; licenseIds: readonly string[] }) => Promise<string> | string
  readonly detect?: (workspace: string) => readonly LanguageId[]
  readonly requirements?: (workspace: string) => readonly EnvProjectRequirement[]
  /** Metadata-only discovery. Do NOT execute a workspace executable to plan setup. */
  readonly discoverExisting?: (language: LanguageId, workspace: string) => string | null
  readonly probeExisting?: (language: LanguageId, path: string, signal: AbortSignal) => Promise<ProjectToolInstallation>
  readonly now?: () => number
  readonly platform?: string
}
interface StoredPlan {
  plan: ProjectSetupPlan; scope: ProjectSetupScope; scopeKey: string; controller: AbortController
  paths: Map<string, string>; buildTools: BuildToolsSetup | null; repair: AndroidWrapperRepair | null; grant: string | null; running: Promise<void> | null; deciding: boolean
}
const normalPath = (path: string): string => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
export class ProjectSetupError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'ProjectSetupError' }
}
const failure = (message: string): never => { throw new ProjectSetupError('E-SETUP-SCOPE', message) }
const TTL = 15 * 60_000
const scopedKey = (scope: ProjectSetupScope): string => JSON.stringify([scope.userId, scope.ownerId, scope.workspacePath])
const storageKey = (scope: ProjectSetupScope): string => JSON.stringify([scope.userId, scope.workspacePath])
const canonicalWorkspace = async (path: string): Promise<string> => {
  if (!isAbsolute(path)) return failure('An absolute workspace is required.')
  const canonical = await realpath(path)
  if (!(await lstat(canonical)).isDirectory()) return failure('Workspace is not a directory.')
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical
}

/** Read-only plan -> exact, one-shot durable grant -> queued portable jobs. */
export class ProjectSetupService {
  readonly #options: ProjectSetupServiceOptions
  readonly #plans = new Map<string, StoredPlan>()
  readonly #installations = new Map<string, Map<string, ProjectToolInstallation>>()
  readonly #fingerprints = new Map<string, string | null>()
  readonly #now: () => number
  readonly #dependencyState: ProjectDependencyState
  constructor(options: ProjectSetupServiceOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#dependencyState = new ProjectDependencyState(options.settings)
  }

  async #scope(scope: ProjectSetupScope): Promise<ProjectSetupScope> {
    const current = this.#options.currentScope(scope.ownerId)
    if (!scope.trusted || !current?.trusted || current.userId !== scope.userId || current.ownerId !== scope.ownerId) return failure('Workspace trust and the original signed-in user/window are required.')
    const workspacePath = await canonicalWorkspace(scope.workspacePath)
    if (workspacePath !== await canonicalWorkspace(current.workspacePath)) return failure('Workspace changed. Review setup for the current workspace.')
    return { ...current, workspacePath }
  }
  async #owned(scope: ProjectSetupScope, planId: string): Promise<StoredPlan> {
    const canonical = await this.#scope(scope)
    const stored = this.#plans.get(planId)
    if (!stored || stored.scopeKey !== scopedKey(canonical)) return failure('This setup plan belongs to another workspace, window or user.')
    return stored
  }
  readonly #verifiedDialects = new WeakMap<ProjectToolInstallation, Set<string>>()
  async plan(scope: ProjectSetupScope, input: { workspacePath: string }): Promise<ProjectSetupPlan> {
    const canonical = await this.#scope(scope)
    if (canonical.workspacePath !== await canonicalWorkspace(input.workspacePath)) return failure('Requested workspace does not match the sender.')
    const scopeKey = scopedKey(canonical)
    const storeKey = storageKey(canonical)
    const active = [...this.#plans.values()].find((item) => item.scopeKey === scopeKey && item.plan.state === 'running')
    if (active) return structuredClone(active.plan)
    const needed = [...new Set((this.#options.detect ?? detectWorkspaceToolchains)(canonical.workspacePath))]
    const constraints = this.#options.requirements?.(canonical.workspacePath) ?? []
    const compatible = (tool: string, version: string): boolean => constraints.filter(requirement => requirement.ecosystem === tool && requirement.runtimeConstraint !== null).every(requirement => matchesRequirement(tool, version, requirement.runtimeConstraint))
    // An SDK can cross-build a lower target even when the corresponding
    // shared runtime is missing. Prefer an approved local host with both.
    const target = dotnetRuntimeTarget(constraints)
    const canRun = (path: string) => !target || hasDotnetRuntime(path, target)
    const dialects = constraints.filter(row => row.ecosystem === 'cpp').map(row => cppDialect('cpp', row.runtimeConstraint)).filter((value): value is string => value !== null)
    const previous = this.#dependencyState.read(canonical.workspacePath)
    const entries: ProjectSetupEntry[] = []
    const installed = this.#installations.get(scopeKey)
    const paths = new Map<string, string>()
    const platform = this.#options.platform ?? `${process.platform}-${process.arch}`
    const managedExisting = (language: LanguageId): string | null => {
      if (language === 'python') {
        for (const entry of PORTABLE_TOOL_MANIFEST) {
          if (entry.format !== 'python-windows-installer' || entry.platform !== platform || !compatible('python', entry.version)) continue
          const home = projectToolDestination(this.#options.storeRoot, storeKey, entry.id)
          const executable = join(home, 'python.exe')
          const dll = join(home, 'python' + entry.version.split('.').slice(0, 2).join('') + '.dll')
          try {
            if (relative(home, realpathSync(home)) !== '') continue
            const rel = relative(canonical.workspacePath, home)
            if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) continue
            if ([executable, dll].every(file => {
              const stat = lstatSync(file)
              return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1
            })) return executable
          } catch { /* Missing or incomplete. Keep the installer registration checks. */ }
        }
        return null
      }
      if (language !== 'java') return null
      const candidates = PORTABLE_TOOL_MANIFEST.filter(entry => entry.tool === 'jdk' && entry.platform === platform)
      for (const entry of candidates) {
        const destination = projectToolDestination(this.#options.storeRoot, storeKey, entry.id)
        try {
          for (const child of readdirSync(destination, { withFileTypes: true })) {
            if (!child.isDirectory() || child.isSymbolicLink()) continue
            const folder = join(destination, child.name)
            const home = existsSync(join(folder, 'Contents/Home')) ? join(folder, 'Contents/Home') : folder
            const release = readJdkRelease(home)
            if (release && compatible('jdk', release.version)) return home
          }
        } catch { /* No previously managed JDK at this project destination. */ }
      }
      return null
    }
    let buildTools: BuildToolsSetup | null = null
    const projects = this.#options.detect ? [] : detectProjects(canonical.workspacePath).projects
    const windowsProjects = projects.filter(project => project.buildSystems.includes('msbuild'))
    if (windowsProjects.length > 0) {
      const native = windowsProjects.some(project => project.kind === 'cpp')
      const engine = await findMSBuild(native)
      if (!engine) buildTools = await planBuildTools(native)
      if (!engine) entries.push({ id: native ? 'msbuild-native' : 'msbuild-managed', tool: 'msbuild', language: null,
        label: native ? 'Visual Studio Build Tools · Desktop development with C++' : 'Visual Studio Build Tools · .NET desktop build tools',
        version: null, action: buildTools ? 'workload' : 'manual', source: 'https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio',
        checksum: null, sizeBytes: null, destination: buildTools?.destination ?? null,
        licenses: buildTools ? [{ id: 'vs-build-tools', label: 'Microsoft Build Tools and package source terms', url: 'https://visualstudio.microsoft.com/license-terms/', requiresAcceptance: true }] : [],
        dependencies: [], state: buildTools ? 'planned' : 'unsupported', bytes: 0,
        message: buildTools ? 'Installs the selected Microsoft workload for this PC. Allow several GB and approve the Windows administrator prompt if requested.' : 'Use Microsoft’s installer to select the workload above and the Windows SDK or .NET Framework targeting pack required by the project. Then reopen Project setup.' })
    }
    if (platform === 'win32-x64') {
      const netfxVersions = new Set<string>()
      for (const project of projects.filter(p => p.kind === 'csharp')) {
        const folder = join(canonical.workspacePath, project.root)
        for (const item of readdirSync(folder, { withFileTypes: true })) {
          if (!item.isFile() || !/\.csproj$/iu.test(item.name)) continue
          const file = join(folder, item.name)
          if (lstatSync(file).size > 512 * 1024) continue
          const xml = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/gu, '')
          for (const match of xml.matchAll(/<TargetFrameworkVersion>\s*v(4\.\d(?:\.\d)?)\s*<\/TargetFrameworkVersion>/giu)) netfxVersions.add(match[1]!)
          for (const target of xml.matchAll(/<TargetFrameworks?>\s*([^<]+)\s*<\/TargetFrameworks?>/giu)) {
            for (const tfm of target[1]!.split(';')) {
              const legacy = /^net(4)(\d)(\d)?$/iu.exec(tfm.trim())
              if (legacy) netfxVersions.add(legacy.slice(1).filter(Boolean).join('.'))
            }
          }
        }
      }
      for (const version of netfxVersions) {
        const system = process.env['ProgramFiles(x86)']
        if (system && existsSync(join(system, 'Reference Assemblies/Microsoft/Framework/.NETFramework', 'v' + version, 'mscorlib.dll'))) continue
        const artifact = PORTABLE_TOOL_MANIFEST.find(row => row.tool === 'netfx' + version.replaceAll('.', ''))
        if (!artifact) {
          entries.push({ id: 'manual-netfx-' + version, tool: 'netfx', language: null, label: '.NET Framework ' + version + ' developer pack', version,
            action: 'manual', source: 'https://dotnet.microsoft.com/download/dotnet-framework', checksum: null, sizeBytes: null, destination: null,
            licenses: [], dependencies: [], state: 'unsupported', bytes: 0, message: 'Install the targeting pack for this exact framework version.' })
          continue
        }
        const entry = this.#downloadEntry(artifact.id, storeKey, null)
        const cached = installed?.get(artifact.tool)
        if (cached && this.#healthy(scopeKey, cached)) entry.state = 'ready'
        entry.message = 'Provides the reference libraries MSBuild uses to compile this project.'
        entries.push(entry)
      }
    }
    for (const language of needed) {
      if (windowsProjects.length && (language === 'cpp' || language === 'dotnet') &&
        !projects.some(p => !p.buildSystems.includes('msbuild') && (language === 'cpp' ? p.kind === 'cpp' || p.kind === 'c' : p.kind === 'csharp'))) continue
      const catalog = LANGUAGE_CATALOG.find((row) => row.id === language)!
      const cached = installed?.get(language === 'java' ? 'jdk' : language)
      if (cached && this.#healthy(scopeKey, cached) && compatible(cached.tool, cached.version) && (language !== 'dotnet' || canRun(cached.executable)) && (cached.tool !== 'cpp' || dialects.every(value => this.#verifiedDialects.get(cached)?.has(value)))) {
        entries.push({ id: `existing-${language}`, tool: cached.tool, language, label: catalog.label, version: cached.version, action: 'probe', source: null, checksum: null, sizeBytes: 0, destination: cached.executable, licenses: [], dependencies: [], state: 'ready', bytes: 0, message: 'Already approved and probed in this workspace/window/user session; no reinstall or repeated probe is needed.' })
        continue
      }
      const saved = previous.dependencies.find(row => row.installation?.tool === (language === 'java' ? 'jdk' : language))?.installation
      const managedManifest = PORTABLE_TOOL_MANIFEST.find(row => row.id === saved?.manifestId && row.platform === platform)
      if (saved?.archive && managedManifest && existsSync(saved.executable) && compatible(managedManifest.tool, managedManifest.version) && (language !== 'dotnet' || canRun(saved.executable))) {
        const entry = this.#downloadEntry(managedManifest.id, storeKey, language)
        entry.message = 'Previously installed managed tool. Approval rechecks the retained checksum and native probe before reuse; no repeat download when the cache is valid.'
        entries.push(entry)
        continue
      }
      const savedPath = saved && existsSync(saved.executable) && (language !== 'dotnet' || hasDotnetSdk(saved.executable)) && !saved.archive ? language === 'java' ? saved.home : saved.executable : null
      const existing = savedPath ?? managedExisting(language) ?? (this.#options.discoverExisting === undefined ? discoverExisting(language, canonical.workspacePath) : this.#options.discoverExisting(language, canonical.workspacePath))
      const failedProbe = previous.history.some(plan => plan.entries.some(row =>
        row.action === 'probe' && row.tool === (language === 'java' ? 'jdk' : language) && row.state === 'failed' && row.destination === existing))
      const canReplace = failedProbe && PORTABLE_TOOL_MANIFEST.some(row =>
        row.tool === (language === 'java' ? 'jdk' : language) && row.platform === platform && compatible(row.tool, row.version))
      const missingRuntime = language === 'dotnet' && target && existing && !canRun(existing)
      if (existing !== null && !canReplace && !missingRuntime) {
        const id = `existing-${language}`
        paths.set(id, existing)
        entries.push({ id, tool: language === 'java' ? 'jdk' : language, language, label: catalog.label, version: null, action: 'probe', source: null, checksum: null, sizeBytes: 0, destination: existing, licenses: [], dependencies: [], state: 'planned', bytes: 0, message: 'Found locally; execution of the version probe requires approval. Not yet ready.' })
        continue
      }
      const manifestTool = language === 'java' ? 'jdk' : language
      const candidates = PORTABLE_TOOL_MANIFEST.filter(row => row.tool === manifestTool && row.platform === platform && compatible(row.tool, row.version))
      // New x64 Cargo projects should link even when the Microsoft C++ workload
      // isn't installed. Never silently retarget projects with toolchain overrides.
      if (language === 'rust' && platform === 'win32-x64' &&
        !['.cargo/config.toml', '.cargo/config', 'rust-toolchain', 'rust-toolchain.toml'].some(name => existsSync(join(canonical.workspacePath, name))) &&
        !await findMSBuild(true)) {
        candidates.sort((a, b) => Number(b.id.endsWith('-gnu')) - Number(a.id.endsWith('-gnu')))
      }
      const entry = language === 'dotnet' && target
        ? candidates.find(row => row.version.startsWith(target + '.'))
        : candidates.find(row => row.tool !== 'jdk' || row.version.startsWith('21.')) ?? candidates[0]
      if (entry) {
        const plan = this.#downloadEntry(entry.id, storeKey, language)
        if (missingRuntime) plan.message = 'The detected SDK lacks the .NET ' + target + ' runtime. This project SDK includes the matching runtime for Run and Debug.'
        entries.push(plan)
      }
      else entries.push({ id: `manual-${language}`, tool: language, language, label: catalog.label, version: null, action: 'manual', source: catalog.downloadUrl, checksum: null, sizeBytes: null, destination: null, licenses: [], dependencies: [], state: 'unsupported', bytes: 0, message: 'No compatible automatic installer for ' + catalog.label + ' on ' + platform +
          (constraints.some(row => row.ecosystem === manifestTool && row.runtimeConstraint) ? ' matching ' + constraints.filter(row => row.ecosystem === manifestTool && row.runtimeConstraint).map(row => row.runtimeConstraint).join(', ') : '') +
          '. Open the official download, install a compatible version, then reopen Project setup.' })
    }
    // A retained installation can also need extraction if its native probe fails.
    const ruby = entries.find(row => row.tool === 'ruby' && row.action === 'download')
    if (ruby) {
      const extractor = this.#downloadEntry('7zr-26.06-win', storeKey, null)
      entries.splice(entries.indexOf(ruby), 0, extractor)
      ruby.dependencies = [extractor.id]
      ruby.message = 'Select both Ruby and its extractor. Native gems may also need MSYS2 Devkit.'
    }
    const rust = entries.find(row => row.tool === 'rust' && row.action === 'download')
    if (rust) rust.message = rust.id.endsWith('-gnu')
      ? 'Includes the GNU linker. MSVC-only dependencies need Microsoft C++ Build Tools and the Windows SDK. If the Rust server stalls, setup can retry from the repo.huaweicloud.com Rust mirror. Both sources must match the same publisher SHA-256.'
      : 'This SDK includes rustc, Cargo and the standard library. Windows EXE linking also requires MSVC Build Tools with the Desktop development with C++ workload and Windows SDK.'
    const javaEntry = entries.find(row => row.language === 'java')
    if (platform === 'win32-x64' && javaEntry && projects.some(project => project.buildSystems.includes('maven'))) {
      const maven = this.#downloadEntry('maven-3.9.11', storeKey, null)
      maven.dependencies = [javaEntry.id]
      const cached = installed?.get('maven')
      if (cached && this.#healthy(scopeKey, cached) && javaEntry.state === 'ready') {
        maven.state = 'ready'
      } else {
        maven.message = 'The JDK compiles Java. Maven builds pom.xml projects. Project plugins and dependencies are restored separately when you approve a build.'
      }
      entries.push(maven)
    }
    // Android physical-device builds need no emulator or virtualization changes.
    const androidRoots = discoverAndroidProjects(canonical.workspacePath)
    const android = androidRoots.length > 0 || ['app/src/main/AndroidManifest.xml', 'android/app/src/main/AndroidManifest.xml', 'AndroidManifest.xml'].some((path) => existsSync(join(canonical.workspacePath, path)))
    let repair: AndroidWrapperRepair | null = null
    if (android && platform === 'win32-x64') {
      const java = entries.find((entry) => entry.language === 'java')
      const formatter = this.#downloadEntry('ktfmt-0.65.1-win-x64', storeKey, null)
      const cachedFormatter = installed?.get('ktfmt')
      if (cachedFormatter && this.#healthy(scopeKey, cachedFormatter)) formatter.state = 'ready'
      entries.push(formatter)
      if (java) for (const id of ['gradle-8.9', 'android-cmdline-15859902-win']) {
        const entry = this.#downloadEntry(id, storeKey, null)
        const cached = installed?.get(entry.tool)
        if (cached && this.#healthy(scopeKey, cached) && compatible(cached.tool, cached.version) && (cached.tool !== 'dotnet' || canRun(cached.executable)) && (cached.tool !== 'cpp' || dialects.every(value => this.#verifiedDialects.get(cached)?.has(value)))) { entry.state = 'ready'; entry.version = cached.version; entry.message = 'Already approved and probed in this session; no repeated extraction is needed.' }
        entry.dependencies = [java.id]
        entries.push(entry)
      }
      if (androidRoots.length <= 1) {
      const projectRoot = androidRoots.length ? join(canonical.workspacePath, androidRoots[0]!) : existsSync(join(canonical.workspacePath, 'android/app/src/main/AndroidManifest.xml')) ? join(canonical.workspacePath, 'android') : canonical.workspacePath
      repair = planAndroidWrapperRepair(projectRoot)
      entries.push({ id: 'android-wrapper-properties', tool: 'gradle-wrapper', language: null, label: 'Repair pinned Gradle wrapper properties', version: '8.9', action: 'repair', source: 'https://downloads.gradle.org/distributions/gradle-8.9-bin.zip.sha256', checksum: portableChecksum(PORTABLE_TOOL_MANIFEST.find((entry) => entry.id === 'gradle-8.9')!), sizeBytes: 0, destination: join(projectRoot, 'gradle/wrapper/gradle-wrapper.properties'), licenses: [], dependencies: ['gradle-8.9'], state: 'planned', bytes: 0, message: 'Writes only reviewed Gradle 8.9 URL/checksum properties; preserves other files. Does not run project code or generate a wrapper JAR. This IDE uses the verified distribution directly.' })
      if (['gradlew', 'gradlew.bat', 'gradle/wrapper/gradle-wrapper.jar'].some(path => !existsSync(join(projectRoot, path)))) {
        entries.push({ id: 'android-wrapper-files', tool: 'gradle-wrapper-files', language: null, label: 'Generate missing Gradle wrapper scripts and JAR', version: '8.9', action: 'repair', source: null, checksum: null, sizeBytes: 0, destination: projectRoot, licenses: [], dependencies: ['gradle-8.9', 'android-wrapper-properties'], state: 'planned', bytes: 0, message: 'Runs the verified Gradle wrapper task in an empty SXCLAW-owned scratch project. Copies only missing wrapper files; existing files and user build scripts are not executed or overwritten.' })
      }
      }
    }
    for (const entry of entries) {
      if (entry.tool === 'ktfmt') {
        entry.tier = 'optional'
        entry.reason = 'Formats Kotlin source and Gradle Kotlin scripts in the editor.'
        entry.affectedCapabilities = ['Format Document']
        continue
      }
      entry.tier = entry.id === 'android-wrapper-files' ? 'recommended' : 'essential'
      entry.reason = entry.tool.startsWith('netfx') ? 'Required by the project’s TargetFrameworkVersion.' : entry.tool === 'msbuild' ? 'Required by the Visual Studio project format.' : entry.language === null ? 'Required by this Android project’s build tools.' : `Required by the detected ${entry.language} project.`
      entry.affectedCapabilities = entry.tool === 'android-cmdline' ? ['Android SDK setup', 'Android build', 'Device deployment'] : ['Build', 'Run', 'Debug']
    }
    const now = this.#now()
    const plan: ProjectSetupPlan = { id: randomUUID(), workspacePath: canonical.workspacePath, createdAt: now, expiresAt: now + TTL, state: 'review', entries, approvedEntryIds: [], notes: [
      ...(needed.includes('cpp') || needed.includes('cmake') ? cmakeSourceHint(canonical.workspacePath) : []),
      'No automatic downloads or global PATH changes. Installation and probe commands run only for checked entries; project build scripts need separate approval.',
      'Newly discovered tools are not ready until their exact local executable passes an approved probe. Already approved tools remain ready in this session; failed retries require a fresh review.',
      ...(android ? ['After setup, open Android and choose Review SDK repair to install missing platforms and build tools. Review package licences there. A physical device does not need an emulator.', 'Gradle bootstrap does not authorize executing project builds or downloading Maven dependencies. Wrapper repair is a separate reviewed operation.'] : []),
      ...(androidRoots.length > 1 ? ['Open an individual Android project to review its Gradle wrapper repair.'] : []),
      ...(needed.includes('cmake') ? ['CMake and the C/C++ compiler appear as separate setup entries.'] : []),
      ...(needed.includes('dotnet') ? ['Setup checks for a compiler SDK. A runtime alone cannot build a project. After SDK setup, use the project’s Restore task to fetch NuGet dependencies. Legacy .NET Framework projects may also require Microsoft targeting packs.'] : []),
      ...(needed.includes('python') ? ['Full Python installation is per-user and may register PythonCore. No existing Python is overwritten. Licence approval and successful pip/venv probes are required; project requirements are installed separately.'] : []),
      ...(needed.includes('node') ? ['Node readiness includes an npm version probe, not installation of project packages or execution of package scripts.'] : []),
      ...(needed.includes('flutter') ? ['Allow 8 GB of free space for the Flutter SDK, its download and cache. After setup, run flutter pub get from Tasks to restore packages. Android builds also need the Android SDK.'] : [])
    ] }
    this.#dependencyState.reconcile(plan, now)
    this.#plans.set(plan.id, { plan, scope: canonical, scopeKey, controller: new AbortController(), paths, buildTools, repair, grant: null, running: null, deciding: false })
    for (const [id, candidate] of this.#plans) if (candidate.plan.expiresAt < now && candidate.plan.state !== 'running') this.#plans.delete(id)
    return structuredClone(plan)
  }
  #downloadEntry(id: string, scopeKey: string, language: LanguageId | null): ProjectSetupEntry {
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === id)!
    return { id: entry.id, tool: entry.tool, language, label: entry.label, version: entry.version, action: 'download', source: entry.url, checksum: portableChecksum(entry), sizeBytes: entry.sizeBytes, destination: projectToolDestination(this.#options.storeRoot, scopeKey, entry.id), licenses: structuredClone(entry.licenses), dependencies: [], state: 'planned', bytes: 0, message: entry.format === 'python-windows-installer' ? 'Official full Python per-user installer. Registers Python for this OS user but does not change PATH, file associations, launcher or shortcuts. Existing registered Python of this version band is never replaced. Verification checks Python, pip and real venv creation.' : null }
  }
  async approve(scope: ProjectSetupScope, raw: ProjectSetupApproveInput): Promise<ProjectSetupPlan> {
    const input = projectSetupApproveInputSchema.parse(raw)
    const stored = await this.#owned(scope, input.planId)
    const plan = stored.plan
    if (plan.state !== 'review' || plan.expiresAt < this.#now()) throw new ProjectSetupError('E-SETUP-PLAN', 'Plan expired or already decided. Review a new plan.')
    const ids = new Set(input.entryIds)
    if (ids.size !== input.entryIds.length || [...ids].some((id) => !plan.entries.some((row) => row.id === id && row.action !== 'manual'))) throw new ProjectSetupError('E-SETUP-TOOLS', 'Approval contains duplicate, unsupported or out-of-plan tools.')
    if (input.approved && ids.size === 0) throw new ProjectSetupError('E-SETUP-EMPTY', 'Choose at least one project tool to approve.')
    for (const entry of plan.entries.filter((row) => ids.has(row.id))) {
      if (entry.dependencies.some((id) => !ids.has(id) && plan.entries.find((row) => row.id === id)?.state !== 'ready')) throw new ProjectSetupError('E-SETUP-DEPENDENCY', 'Approve the required tool together with its dependent tools.')
      if (input.approved && entry.licenses.some((license) => license.requiresAcceptance && !input.acceptedLicenseIds.includes(license.id))) throw new ProjectSetupError('E-SETUP-LICENSE', 'Review and explicitly accept each required licence before downloading.')
    }
    const licenseIds = new Set(plan.entries.filter((row) => ids.has(row.id)).flatMap((row) => row.licenses.map((license) => license.id)))
    if (input.acceptedLicenseIds.some((id) => !licenseIds.has(id))) throw new ProjectSetupError('E-SETUP-LICENSE', 'Licence approval is outside the selected tool set.')
    if (stored.deciding) throw new ProjectSetupError('E-SETUP-BUSY', 'This plan already has a pending approval decision.')
    stored.deciding = true
    let decision: string
    try {
      decision = await this.#options.recordDecision({ scope: stored.scope, planId: plan.id, approved: input.approved, entryIds: [...ids], licenseIds: input.acceptedLicenseIds })
      if (!decision) throw new ProjectSetupError('E-SETUP-LEDGER', 'Approval could not be recorded; no tools were executed or downloaded.')
      await this.#scope(stored.scope)
      stored.controller.signal.throwIfAborted()
      if (plan.state !== 'review') throw new ProjectSetupError('E-SETUP-PLAN', 'The plan was cancelled while approval was being recorded.')
    } finally { stored.deciding = false }
    stored.grant = decision
    if (!input.approved) {
      plan.state = 'denied'
      this.#dependencyState.reconcile(plan, this.#now())
      const pending = this.#dependencyState.read(plan.workspacePath)
      for (const row of pending.dependencies) if (row.status !== 'installed') { row.status = 'deferred'; row.reason = 'Installation declined; install later from Pending Dependencies.' }
      this.#dependencyState.save(pending)
      return structuredClone(plan)
    }
    plan.approvedEntryIds = [...ids]
    plan.state = 'running'
    for (const entry of plan.entries) if (ids.has(entry.id) && entry.state !== 'ready') entry.state = 'queued'
    this.#dependencyState.reconcile(plan, this.#now())
    stored.running = this.#run(stored).catch(() => {
      stored.grant = null
      plan.state = 'failed'
      for (const entry of plan.entries) if (entry.state !== 'ready') { entry.state = 'failed'; entry.message = 'Setup state could not be persisted. Review dependencies before retrying.' }
    })
    return structuredClone(plan)
  }
  async #run(stored: StoredPlan): Promise<void> {
    const plan = stored.plan
    for (const entry of plan.entries.filter((row) => plan.approvedEntryIds.includes(row.id))) {
      const assertApproved = async (): Promise<void> => {
        stored.controller.signal.throwIfAborted()
        await this.#scope(stored.scope)
        if (!stored.grant || plan.state !== 'running' || !plan.approvedEntryIds.includes(entry.id)) throw new ProjectSetupError('E-SETUP-CONSENT', 'No active grant for this exact project tool.')
      }
      try {
        await assertApproved()
        if (entry.state === 'ready') continue
        const missing = entry.dependencies.find(id => plan.entries.find(row => row.id === id)?.state !== 'ready')
        if (missing) throw new Error(`Required tool ${missing} failed or was cancelled. Retry it before installing ${entry.label}.`)
        if (entry.action === 'workload') {
          const native = entry.id === 'msbuild-native'
          const current = await planBuildTools(native)
          if (!stored.buildTools || !current || JSON.stringify(current) !== JSON.stringify(stored.buildTools)) throw new Error('The Microsoft installation changed. Review Project setup again.')
          await assertApproved()
          entry.state = 'downloading'
          await installBuildTools(current, native, stored.controller.signal)
          await assertApproved()
          entry.state = 'ready'
          entry.message = 'Microsoft Build Tools are available for this project.'
          continue
        }
        if (entry.action === 'repair') {
          if (stored.repair === null) throw new Error('No reviewed wrapper repair exists.')
          entry.state = 'probing'
          if (entry.id === 'android-wrapper-files') {
            const installed = this.#installations.get(stored.scopeKey)
            const gradle = installed?.get('gradle')
            const java = installed?.get('jdk')
            if (!gradle?.archive || !java) throw new Error('Approved Gradle distribution and JDK are required for wrapper generation.')
            await generateAndroidWrapperFiles({ projectRoot: stored.repair.projectRoot, gradleHome: gradle.home, archive: gradle.archive, javaHome: java.home, scratchRoot: tmpdir(), assertApproved, signal: stored.controller.signal })
            entry.state = 'ready'; entry.message = 'Missing wrapper scripts and JAR were generated from the verified distribution; existing files were preserved.'
          } else {
            await applyAndroidWrapperRepair(stored.repair, assertApproved, stored.controller.signal)
            entry.state = 'ready'; entry.message = 'Pinned wrapper properties verified; existing valid properties were preserved.'
          }
          continue
        }
        const installed = this.#installations.get(stored.scopeKey) ?? new Map<string, ProjectToolInstallation>()
        const java = installed.get('jdk')
        const environment: NodeJS.ProcessEnv = java ? { JAVA_HOME: java.home, PATH: join(java.home, 'bin') } : {}
        let result: ProjectToolInstallation
        if (entry.action === 'probe') {
          entry.state = 'probing'
          result = await (this.#options.probeExisting ?? probeExistingTool)(entry.language!, stored.paths.get(entry.id)!, stored.controller.signal)
        } else result = await this.#options.provisioning.installProjectTool({ manifestId: entry.id, scopeKey: storageKey(stored.scope), environment, signal: stored.controller.signal, assertApproved,
          progress: (patch) => {
            if (stored.controller.signal.aborted || plan.state !== 'running') return
            Object.assign(entry, patch)
            // Extraction and the portable probe can finish before the project dialect probe.
            if (entry.state === 'ready') entry.state = 'probing'
          } })
        await assertApproved()
        if (result.tool !== entry.tool || (entry.action === 'download' && result.version !== entry.version)) throw new Error('The tool result did not match the exact approved identity/version.')
        const requirements = this.#options.requirements?.(stored.scope.workspacePath) ?? []
        if (requirements.some(requirement => requirement.ecosystem === result.tool && requirement.runtimeConstraint !== null && !matchesRequirement(result.tool, result.version, requirement.runtimeConstraint))) throw new Error('The verified tool does not satisfy the project’s current version constraints. No environment override was published.')
        if (result.tool === 'cpp') {
          const dialects = new Set(requirements.filter(row => row.ecosystem === 'cpp').map(row => cppDialect('cpp', row.runtimeConstraint)).filter((value): value is string => value !== null))
          for (const dialect of dialects) await verifyCppDialect(result.executable, dialect, stored.controller.signal)
          await assertApproved()
          this.#verifiedDialects.set(result, dialects)
        }
        installed.set(result.tool, result)
        this.#installations.set(stored.scopeKey, installed)
        this.#fingerprints.set(`${stored.scopeKey}/${result.tool}`, projectToolFingerprint(result))
        entry.state = 'ready'; entry.version = result.version; entry.message = null
        this.#dependencyState.reconcile(plan, this.#now())
        const pending = this.#dependencyState.read(plan.workspacePath)
        const row = pending.dependencies.find(candidate => candidate.entry.id === entry.id)
        if (row) row.installation = { ...result, ...(entry.action === 'download' ? { manifestId: entry.id } : {}) }
        this.#dependencyState.save(pending)
      } catch (error) {
        entry.state = stored.controller.signal.aborted ? 'cancelled' : 'failed'
        entry.message = error instanceof Error ? error.message : String(error)
      }
    }
    if (stored.controller.signal.aborted) plan.state = 'cancelled'
    else plan.state = plan.entries.filter((row) => plan.approvedEntryIds.includes(row.id)).every((row) => row.state === 'ready') ? 'completed' : 'failed'
    stored.grant = null
    this.#dependencyState.reconcile(plan, this.#now())
  }
  async pending(scope: ProjectSetupScope, input: { workspacePath: string }): Promise<ProjectPendingState> {
    const canonical = await this.#scope(scope)
    if (canonical.workspacePath !== await canonicalWorkspace(input.workspacePath)) return failure('Requested workspace does not match the sender.')
    const state = this.#dependencyState.read(canonical.workspacePath)
    const active = [...this.#plans.values()].some(item => item.plan.workspacePath === canonical.workspacePath && item.plan.state === 'running')
    if (!active) {
      for (const plan of state.history) if (plan.state === 'running') { plan.state = 'cancelled'; plan.approvedEntryIds = [] }
      for (const row of state.dependencies) if (['queued', 'downloading', 'verifying', 'extracting', 'probing'].includes(row.entry.state)) {
        row.status = 'interrupted'; row.entry.state = 'cancelled'; row.reason = 'Previous setup was interrupted. A fresh review and approval are required.'
      }
    }
    return state
  }
  async defer(scope: ProjectSetupScope, raw: ProjectSetupDeferInput): Promise<ProjectPendingState> {
    const input = projectSetupDeferSchema.parse(raw)
    const stored = await this.#owned(scope, input.planId)
    if (stored.plan.state === 'running' || input.entryIds.some(id => !stored.plan.entries.some(entry => entry.id === id))) throw new ProjectSetupError('E-SETUP-PLAN', 'Only dependencies in the current non-running review can be deferred.')
    const state = this.#dependencyState.read(stored.plan.workspacePath)
    for (const row of state.dependencies) if (input.entryIds.includes(row.entry.id) && row.status !== 'installed') {
      row.status = 'deferred'; row.reason = input.reason; row.updatedAt = this.#now()
    }
    this.#dependencyState.save(state)
    return state
  }
  async removePending(scope: ProjectSetupScope, input: ProjectPendingRemoveInput): Promise<ProjectPendingState> {
    const review = await this.plan(scope, input)
    const entry = review.entries.find(row => row.id === input.entryId)
    if (entry !== undefined && entry.state !== 'ready' && entry.tier !== 'optional') throw new ProjectSetupError('E-SETUP-REQUIRED', 'This dependency is still required by the project. Defer it instead of removing it.')
    const state = this.#dependencyState.read(review.workspacePath)
    state.dependencies = state.dependencies.filter(row => row.entry.id !== input.entryId)
    this.#dependencyState.save(state)
    return state
  }
  async status(scope: ProjectSetupScope, input: { planId: string }): Promise<ProjectSetupPlan> { return structuredClone((await this.#owned(scope, input.planId)).plan) }
  async cancel(scope: ProjectSetupScope, input: { planId: string }): Promise<ProjectSetupPlan> {
    const stored = await this.#owned(scope, input.planId)
    if (stored.plan.state === 'running' || stored.plan.state === 'review') {
      stored.grant = null; stored.controller.abort(); stored.plan.state = 'cancelled'
      for (const entry of stored.plan.entries) if (entry.state === 'queued' || entry.state === 'planned') entry.state = 'cancelled'
    }
    this.#dependencyState.reconcile(stored.plan, this.#now())
    return structuredClone(stored.plan)
  }
  cancelOwner(ownerId: string): void {
    for (const stored of this.#plans.values()) if (stored.scope.ownerId === ownerId) { stored.grant = null; stored.controller.abort(); if (stored.plan.state === 'running') stored.plan.state = 'cancelled' }
    for (const key of this.#installations.keys()) { const values: unknown = JSON.parse(key); if (Array.isArray(values) && values[1] === ownerId) this.#installations.delete(key) }
  }
  #healthy(scopeKey: string, tool: ProjectToolInstallation): boolean {
    const recorded = this.#fingerprints.get(`${scopeKey}/${tool.tool}`)
    return recorded != null && recorded === projectToolFingerprint(tool)
  }
  #snapshotTools(scope: ProjectSetupScope): Map<string, ProjectToolInstallation> | undefined {
    const current = this.#options.currentScope(scope.ownerId)
    if (!scope.trusted || !current?.trusted || scope.userId !== current.userId || scope.ownerId !== current.ownerId || normalPath(scope.workspacePath) !== normalPath(current.workspacePath)) return undefined
    // Only a scope already canonicalized by an async approved operation may expose tools.
    const key = scopedKey({ ...scope, workspacePath: normalPath(scope.workspacePath) })
    const tools = this.#installations.get(key)
    return tools === undefined ? undefined : new Map([...tools].filter(([, tool]) => this.#healthy(key, tool)))
  }
  installedLanguages(scope: ProjectSetupScope) {
    return [...(this.#snapshotTools(scope)?.values() ?? [])].filter(row => row.tool !== '7zr').map(({ tool, executable, version }) => ({
      id: tool === 'jdk' ? 'java' : tool, path: executable, version
    }))
  }
  environmentSnapshot(scope: ProjectSetupScope): Record<string, string> {
    return this.#environmentFor(this.#snapshotTools(scope))
  }
  toolchainsSnapshot(scope: ProjectSetupScope): EnvToolchain[] {
    return this.#toolchainsFor(this.#snapshotTools(scope))
  }
  async environment(scope: ProjectSetupScope): Promise<Record<string, string>> {
    return this.#environmentFor(this.#snapshotTools(await this.#scope(scope)))
  }
  #environmentFor(tools: Map<string, ProjectToolInstallation> | undefined): Record<string, string> {
    const env: Record<string, string> = {}
    const paths: string[] = []
    for (const installation of tools?.values() ?? []) {
      if (installation.tool === 'jdk') { env.JAVA_HOME = installation.home; paths.push(join(installation.home, 'bin')) }
      // WinLibs also ships cmake.exe. Prefer the CMake version actually reviewed.
      if (installation.tool === 'cmake') paths.unshift(dirname(installation.executable))
      if (['node', 'cpp', 'rust', 'php', 'ruby', 'flutter', 'ktfmt'].includes(installation.tool)) paths.push(dirname(installation.executable))
      if (installation.tool === 'flutter' && installation.archive && process.platform === 'win32' && existsSync(join(installation.home, '.sxclaw-pub', 'hosted', 'pub.dev'))) {
        env.FLUTTER_ROOT = installation.home
        env.PUB_CACHE = join(installation.home, '.sxclaw-pub')
        paths.unshift(dirname(installation.executable))
        paths.push(join(installation.home, 'bin', 'mingit', 'cmd'))
      }
      if (installation.tool === 'cpp') {
        env.CXX = installation.executable
        env.CC = join(dirname(installation.executable), process.platform === 'win32' ? 'gcc.exe' : 'gcc')
        // CMake otherwise selects Visual Studio/NMake even on a clean Windows
        // system with only the approved MinGW distribution. Explicit -G and
        // an existing build directory's generator continue to take precedence.
        if (process.platform === 'win32' && installation.archive && !process.env.CMAKE_GENERATOR &&
            existsSync(join(dirname(installation.executable), 'ninja.exe'))) env.CMAKE_GENERATOR = 'Ninja'
      }
      if (installation.tool === 'dotnet') { env.DOTNET_ROOT = installation.home; env[process.arch === 'arm64' ? 'DOTNET_ROOT_ARM64' : 'DOTNET_ROOT_X64'] = installation.home; env.DOTNET_MULTILEVEL_LOOKUP = '0'; paths.push(dirname(installation.executable)) }
      if (installation.tool === 'python') { paths.push(installation.home, join(installation.home, process.platform === 'win32' ? 'Scripts' : 'bin')) }
      if (installation.tool === 'go') { env.GOROOT = installation.home; env.GOTOOLCHAIN = 'local'; paths.push(dirname(installation.executable)) }
      if (installation.tool === 'gradle') { env.GRADLE_HOME = installation.home; paths.push(join(installation.home, 'bin')) }
      if (installation.tool === 'maven') { env.MAVEN_HOME = installation.home; paths.push(dirname(installation.executable)) }
      if (installation.tool === 'android-cmdline') { env.SXCLAW_SDKMANAGER = installation.executable; env.ANDROID_HOME = installation.home; env.ANDROID_SDK_ROOT = installation.home }
    }
    const references = [...(tools?.values() ?? [])].filter(tool => tool.tool.startsWith('netfx')).map(tool => tool.home)
    if (references.length) env.TargetFrameworkFallbackSearchPaths = references.join(';')
    if (paths.length) env.PATH = paths.join(delimiter)
    return env
  }
  async toolchains(scope: ProjectSetupScope): Promise<EnvToolchain[]> {
    return this.#toolchainsFor(this.#snapshotTools(await this.#scope(scope)))
  }
  #toolchainsFor(tools: Map<string, ProjectToolInstallation> | undefined): EnvToolchain[] {
    return [...(tools?.values() ?? [])].filter((tool): tool is ProjectToolInstallation & { tool: 'jdk' | 'node' | 'dotnet' | 'go' | 'python' } => tool.tool === 'jdk' || tool.tool === 'node' || tool.tool === 'dotnet' || tool.tool === 'go' || tool.tool === 'python').map((tool) => ({ id: `project-${tool.tool}`, tool: tool.tool, version: tool.version, source: 'store', path: tool.executable, arch: null, fingerprint: null, health: 'healthy', lastProbeId: 'project-setup-approved-probe', installedByJobId: null, note: 'Approved and probed for this workspace/window/user only.' }))
  }
}

export function dotnetRuntimeTarget(requirements: readonly Pick<EnvProjectRequirement,'ecosystem'|'constraintSource'|'runtimeConstraint'>[]): string | null {
  const targets = new Set<string>()
  for (const row of requirements) {
    if (row.ecosystem !== 'dotnet') continue
    if (!/\.(?:cs|fs|vb)proj:\d+$/iu.test(row.constraintSource ?? '')) return null
    const version = /^>=(\d+\.\d+)$/u.exec(row.runtimeConstraint ?? '')
    if (!version) return null
    targets.add(version[1]!)
  }
  return targets.size === 1 ? [...targets][0]! : null
}

export function hasDotnetRuntime(executable: string, target: string): boolean {
  const root = join(dirname(executable), 'shared', 'Microsoft.NETCore.App')
  try {
    return readdirSync(root, {withFileTypes:true}).some(entry =>
      entry.isDirectory() && entry.name.startsWith(target + '.') && /^\d+\.\d+\.\d+$/u.test(entry.name) &&
      existsSync(join(root,entry.name,'System.Private.CoreLib.dll')))
  } catch { return false }
}

export function hasDotnetSdk(executable: string): boolean {
  const root = join(dirname(executable), 'sdk')
  try {
    return readdirSync(root, { withFileTypes: true }).some(sdk =>
      sdk.isDirectory() && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(sdk.name) &&
      existsSync(join(root, sdk.name, 'dotnet.dll')))
  } catch { return false }
}

function discoverExisting(language: LanguageId, workspace: string): string | null {
  if (process.platform === 'win32' && (language === 'go' || language === 'cpp')) {
    // Discovery must never run binaries. Ignore project-owned PATH directories,
    // including aliases through junctions, even when the workspace is trusted.
    const directories = (process.env.PATH ?? '').split(delimiter)
    if (language === 'go' && process.env.GOROOT) directories.push(join(process.env.GOROOT, 'bin'))
    for (const candidate of directories) {
      const dir = candidate.trim().replace(/^"([^"]+)"$/u, '$1')
      if (!isAbsolute(dir) || dir.startsWith('\\\\') || basename(dir).toLowerCase() !== 'bin') continue
      try {
        const bin = realpathSync(dir)
        const rel = relative(workspace, bin)
        if (!(isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))) continue
        const file = join(bin, language === 'go' ? 'go.exe' : 'g++.exe')
        const companion = language === 'go' ? join(dirname(bin), 'src', 'runtime', 'runtime.go') : join(bin, 'gcc.exe')
        if (lstatSync(file).isFile() && lstatSync(companion).isFile()) return file
      } catch { /* A stale or inaccessible PATH entry is not an installation. */ }
    }
    return null
  }
  if (language === 'java') {
    const found = findJdk({ env: process.env, userHome: process.env.USERPROFILE ?? '', resolve: () => null })
    return found.home !== null && readJdkRelease(found.home) ? found.home : null
  }
  if (['node','dotnet','cmake','php','ruby','python'].includes(language)) {
    for (const directory of (process.env.PATH ?? '').split(delimiter)) {
      if (!isAbsolute(directory)) continue
      const file = join(directory, `${language}${process.platform === 'win32' ? '.exe' : ''}`)
      if (existsSync(file) && lstatSync(file).isFile() && (language !== 'dotnet' || hasDotnetSdk(file))) return file
    }
  }
  return null
}
async function probeExistingTool(language: LanguageId, path: string, signal: AbortSignal): Promise<ProjectToolInstallation> {
  const scratch = await mkdtemp(join(tmpdir(), 'sxclaw-existing-probe-'))
  const env: NodeJS.ProcessEnv = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: scratch, TMP: scratch, HOME: scratch, USERPROFILE: scratch, PATH: '' }
  try {
    if (language === 'java') {
      const release = readJdkRelease(path)
      if (!release || ![17, 21].includes(release.major)) throw new Error('Select a native JDK17/21 with release metadata and both java and javac.')
      for (const [file, pattern] of [[release.javaPath, /version "([^"]+)"/u], [release.javacPath, /javac\s+(\S+)/u]] as const) {
        const result = await spawnTool(file, ['-version'], 20_000, env, signal, scratch)
        if (result.exitCode !== 0 || pattern.exec(`${result.stdout}\n${result.stderr}`)?.[1] !== release.version) throw new Error('Existing JDK failed the native java/javac probe.')
      }
      return { tool: 'jdk', home: path, executable: release.javaPath, version: release.version }
    }
    const canonical = await realpath(path)
    if ((await lstat(path)).isSymbolicLink() || !isAbsolute(canonical)) throw new Error('Select an exact native executable, not a link or shim.')
    if (language === 'cpp' || language === 'go') {
      const home = dirname(dirname(canonical))
      const expected = join(home, 'bin', language === 'go' ? 'go.exe' : 'g++.exe')
      if (process.platform !== 'win32' || relative(canonical, expected) !== '') throw Error('Select a Windows Go or MinGW compiler in its bin directory.')
      return await probeCompiler(language, home, scratch, signal, env)
    }
    if (language === 'python' || language === 'php' || language === 'ruby') {
      const argv = language === 'python' ? ['-I','-c','import sys, venv, pip; print(sys.version.split()[0])'] :
        language === 'php' ? ['-n','-r','echo PHP_VERSION;'] : ['--disable-gems','-e','print RUBY_VERSION']
      const probe = await spawnTool(canonical, argv, 20_000, env, signal, scratch)
      const version = probe.stdout.trim()
      if (probe.exitCode !== 0 || !/^\d+\.\d+\.\d+[\w.-]*$/u.test(version)) throw Error('Local ' + language + ' failed its isolated runtime check.')
      if (language === 'python') {
        const target = join(scratch, 'venv-probe')
        const venv = await spawnTool(canonical, ['-I', '-m', 'venv', '--without-pip', target], 60_000, env, signal, scratch)
        if (venv.exitCode !== 0 || !existsSync(join(target, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'))) {
          throw Error('Python could not create a virtual environment. Install the venv component for this interpreter and review setup again.')
        }
      }
      return {tool:language, executable:canonical, home:dirname(canonical), version}
    }
    if (language !== 'node' && language !== 'dotnet' && language !== 'cmake') throw Error('No approved local probe for this tool.')
    const home = language === 'cmake' || (language === 'node' && process.platform !== 'win32') ? dirname(dirname(canonical)) : dirname(canonical)
    return await probeNativeProjectTool(language, home, scratch, signal, undefined, canonical)
  } finally { await cleanupProbe(scratch) }
}
