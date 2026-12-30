/** Real manifest-detected tasks, managed child processes and bounded output. */
import { detectCompilerPlan } from './compiler-plan'
import { findNativeAnalysisTools, analysisTasks } from './native-analysis'
import { startControl, type LiveControl } from './live-controls'
import { prepareCapture } from './control-capture'
import { searchNuGet } from './library-catalog'
import { evaluationTasks } from './project-evaluation'
import { findMSBuild, findNativeCompilerEnvironment } from './msbuild-installation'
import { createHash, randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { notebookDriver } from './notebook-kernel'
import { mkdtemp, readFile, readdir, realpath, rmdir, unlink, writeFile, rename, rm, lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type {
  CodeNotebookInput,
  CodeTask,
  CodeTaskDiagnostic,
  CodeTaskEvent,
  CodeTaskRun,
  CodeTasksState,
  EnvRunConfig,
  EnvRunConfigDraft
} from '@openassist/shared-contracts'
import { deriveInstallCommand } from '@openassist/tools'
import { detectProjects } from '@openassist/environment'
import { envRunConfigRuntimeSchema, toolchainExecutableKey } from '@openassist/shared-contracts'
import { windowsTaskJobPath } from './windows-task-job'
import { sanitiseEnv, terminateProcessTree } from './process-utils'
import { parseTaskDiagnostics } from './code-task-problems'
import { parseVscodeTasks, type TaskProblemMatcher } from './vscode-tasks'
import { discoverAndroidProjects, readAndroidProject } from './android-project'
import { readFlutterProject } from './flutter-project'
import { flutterInvocation } from './flutter-launch'
import { planAndroidGradleExecution, type AndroidGradleAction, type AndroidGradlePlan } from './android-gradle'
import { ledgerWorkspaceId } from './run-ledger'
import { frameworkPreview, resolveDotnetArtifacts } from './dotnet-debug'
import { parseDotnetProjectMetadata } from './dotnet-project'
import { indexSolutions } from './solution-index'

export class CodeTaskError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodeTaskError'
    this.code = code
  }
}

export interface CodeTaskServiceOptions {
  readonly getWorkspaceRoot: () => string | null
  readonly getWorkspaceTrust?: () => 'untrusted' | 'trusted'
  readonly onEvent: (event: CodeTaskEvent) => void
  readonly baseEnv?: NodeJS.ProcessEnv
  readonly runTimeoutMs?: number
  /** E14.1: resolves a pinned toolchain id at save and run time (database.environment.getToolchain). */
  readonly toolchainFor?: PinnedToolchainLookup
  /**
   * P1: the user-configurable resource budget. `maxConcurrentTasks` caps spawned
   * children; `queueLimit` caps waiting runs. Values are clamped to schema bounds.
   */
  readonly getTaskBudget?: () => { readonly maxConcurrentTasks: number; readonly queueLimit: number }
  /**
   * The composed environment for the current workspace, from the Environment Service.
   *
   * A run must execute against the SAME resolved runtime the terminal and the language
   * server use (E2's main rule), so this is the one shared plan rather than anything the
   * runner derives itself. Without it, the service sanitises `baseEnv` — the previous
   * behaviour.
   */
  readonly getChildEnv?: () => Record<string, string> | undefined
  /**
   * E14.1/E23 saved configurations. Optional so the detected-task surface keeps working
   * without a database. Only configurations the user explicitly saved are listed; a
   * detected manifest task is never auto-converted into one.
   */
  readonly runConfigs?: CodeTaskRunConfigStore
}

/** The slice of `EnvironmentRepository` the runner needs, named here to avoid a DB import. */
export interface CodeTaskRunConfigStore {
  list(workspaceId: string): readonly EnvRunConfig[]
  get(id: string): EnvRunConfig | undefined
  save(config: EnvRunConfig): EnvRunConfig
  delete(id: string): boolean
}

/** The toolchain facts a runtime pin needs; the database repository satisfies this. */
export interface PinnedToolchainLookup {
  (toolchainId: string): { readonly id: string; readonly tool: string; readonly path: string; readonly health: string } | undefined
}

const MAX_RUNS_KEPT = 24
const OUTPUT_CHUNK_CAP = 32_000
const OUTPUT_TOTAL_CAP = 200_000
const DEFAULT_RUN_TIMEOUT_MS = 600_000
// Online Gradle builds include downloading the Android plugin, Kotlin and
// transitive artifacts into an empty cache. Keep offline task limits intact.
const ANDROID_SYNC_BUILD_TIMEOUT_MS = 45 * 60_000
/**
 * A freshly linked Windows output file is sometimes held for a moment by an
 * external scanner (antivirus, search indexer), which surfaces as the linker's
 * LNK1168 "cannot open <output> for writing". Instrumented AH diagnostics could
 * not attribute the lock to any user-space process and the same build then
 * succeeded unchanged, so this is a transient OS-level condition — not a broken
 * build script. Builds get ONE bounded, logged retry; Run tasks never retry
 * (re-running a user program must never be decided by output matching).
 */
const LINKER_LOCK_PATTERN = /\bLNK1168\b|cannot open .* for writing/iu

/** The .NET host can compile against a targeting pack without a runnable framework. */
export function dotnetRuntimeHint(taskId: string, exitCode: number | null, output: string): string | undefined {
  if (!taskId.startsWith('dotnet:') || exitCode === null || exitCode === 0) return
  // Windows reports FrameworkMissingFailure as either a signed or unsigned DWORD.
  if ((exitCode >>> 0) !== 0x80008096 && !/You must install or update \.NET to run this application/i.test(output)) return
  const missing = /Framework:\s*'(Microsoft\.(?:WindowsDesktop|NETCore|AspNetCore)\.App)',\s*version\s*'(\d+\.\d+\.\d+)'\s*\((x64|x86|arm64)\)/i.exec(output)
  const required = missing ? missing[1] + ' ' + missing[2] + ' (' + missing[3] + ')' : 'the runtime listed above'
  return '\nSXCLAW could not find ' + required + '. Check dotnet --list-runtimes in the selected environment. Select a matching SDK or install the required runtime, then run again. A newer SDK alone may not include it.\n'
}
const LINKER_LOCK_RETRY_DELAY_MS = 1_500
/** Absolute ceiling for spawned children, whatever budget or lease asks for. */
const GLOBAL_TASK_CONCURRENCY_CAP = 16

/**
 * "Run current file" interpreters. Node 24 executes erasable TypeScript directly
 * (type stripping); JSX/TSX is deliberately absent because it needs a transform and
 * claiming otherwise would fail confusingly. Python runs through the composed
 * environment, so a project venv is honoured. `.java` uses JEP 330 single-file
 * source launch (Java 11+); `.go` compiles-and-runs via `go run`. Each entry is the
 * argv prefix; the file path is appended. `.c`/`.cpp`/`.cs`/`.rs` are deliberately
 * ABSENT — they have no reliable single-file runner, and the refusal message points
 * at the Environment surface instead of pretending.
 */
export const RUN_FILE_INTERPRETERS: Readonly<Record<string, readonly string[]>> = {
  '.js': ['node'],
  '.mjs': ['node'],
  '.cjs': ['node'],
  '.ts': ['node'],
  '.mts': ['node'],
  '.cts': ['node'],
  '.py': ['python'],
  '.java': ['java'],
  '.rb': ['ruby'],
  '.php': ['php'],
  '.go': ['go', 'run'],
  ...(process.platform === 'win32' ? {} : { '.sh': ['bash'] })
}

/** Explicit launch overrides from a validated build profile (never shell text). */
export interface CodeTaskOverrides {
  readonly extraArgs?: readonly string[]
  /** Already-resolved values; the caller keeps the references and never logs values. */
  readonly env?: Readonly<Record<string, string>>
}

type Reason = NonNullable<CodeTaskRun['reason']>
/** The result of one managed run: its terminal row plus its bounded output. */
export interface CodeTaskCompletion {
  readonly run: CodeTaskRun
  readonly output: string
}
type Completion = CodeTaskCompletion

/**
 * A scoped process budget owned by ONE test run (or any other batch that needs more
 * slots than the saved task budget without changing it).
 *
 * The saved budget is never mutated. A lease adds headroom for launches made THROUGH
 * the lease only: ordinary launches (builds, detected tasks, terminals' tasks) stay
 * capped by the configured budget, and the total never exceeds the larger of the two
 * or the absolute ceiling. Releasing the lease is idempotent and synchronous, so the
 * previous budget applies again the moment the run ends — on success, failure,
 * cancellation or an exception.
 */
interface LeaseState {
  readonly maxConcurrentTasks: number
  active: number
  released: boolean
}

export class TaskConcurrencyLease {
  readonly #service: CodeTaskService
  readonly #state: LeaseState

  constructor(service: CodeTaskService, state: LeaseState) {
    this.#service = service
    this.#state = state
  }

  /** The maximum this lease may have running at once (clamped 1..16). */
  get maxConcurrentTasks(): number { return this.#state.maxConcurrentTasks }
  /** Children spawned through this lease that are alive right now. */
  get activeCount(): number { return this.#state.active }
  get released(): boolean { return this.#state.released }

  runToCompletion(
    taskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    onOutput?: (chunk: string) => void
  ): Promise<CodeTaskCompletion> {
    return this.#service.runToCompletionInLease(this.#state, taskId, signal, overrides, onOutput)
  }

  /** Idempotent. Queued launches that still belong to this lease never start. */
  release(): void { this.#service.releaseLease(this.#state) }
}
type Readiness = { runId: string; run: CodeTaskRun; state: CodeTaskRun['state']; output: string; ready: boolean }

/** Per-run user decisions that are never implied by workspace trust. */
export interface CodeTaskRunOptions {
  /** Explicit approval to execute `shell: true` tasks in this graph. */
  readonly allowShell?: boolean
  /** Explicit approval for `network: true` package-resolution tasks. */
  readonly allowNetwork?: boolean
  readonly reviewedTask?: CodeTask
  readonly reviewedGraph?: readonly CodeTask[]
  /** Maximum time a background dependency may take to print its marker. */
  readonly readinessTimeoutMs?: number
  /** Internal: `run()` keeps a directly requested watch alive for the user to stop. */
  readonly keepRootBackground?: boolean
}

interface VscodeTaskMeta {
  readonly matcher: TaskProblemMatcher | null
  readonly readinessMarker: string | null
}

interface GraphNodeResult {
  readonly task: CodeTask
  readonly completion: Completion | null
  readonly readiness: Readiness | null
}
interface RunInternal {
  run: CodeTaskRun
  child: ChildProcess | undefined
  reason: Reason | undefined
  /** Set only when the pre-flight PATH check refused a bare executable. */
  missingTool: string | undefined
  output: string
  completion: Promise<Completion>
  terminate: () => void
  onOutput: ((chunk: string) => void) | undefined
  /** Finalize a run that was cancelled BEFORE its process spawned. */
  cancelQueued: () => void
  /** Consumed by the single bounded linker-lock retry on build tasks. */
  lockRetried?: boolean
}

/** JS package managers installed globally on Windows are `.cmd` shims, exactly like
 * npm: spawning them directly with shell:false fails with ENOENT, so they route
 * through cmd.exe too — under the same strict argv charset, which every DERIVED
 * install command (npm ci / pnpm install --frozen-lockfile / yarn install /
 * bun install) satisfies. Manifest script names keep the same validation. */
const WINDOWS_JS_SHIMS: readonly string[] = ['npm', 'pnpm', 'yarn', 'bun']
const shellWrap = (argv: readonly string[]): { file: string; args: string[] } => {
  if (process.platform === 'win32' && argv[0] !== undefined && WINDOWS_JS_SHIMS.includes(argv[0])) {
    if (!argv.every((arg) => /^[a-zA-Z0-9_.:/-]+$/.test(arg))) {
      throw new CodeTaskError('E-TASK-UNSAFE-ARG', 'This task cannot be safely passed to the Windows package-manager shim. Check the script name and arguments for shell characters.')
    }
    return { file: join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), args: ['/d', '/s', '/c', ...argv] }
  }
  return { file: argv[0] ?? 'sh', args: [...argv.slice(1)] }
}

/**
 * The .NET Framework C# compiler that ships with Windows, or null.
 *
 * Deliberately narrow: these are the only two frameworks directories that contain
 * `csc.exe` on a stock machine. Nothing is downloaded and no PATH is searched — a
 * compiler that is not there simply yields no build task.
 */
function resolveFrameworkCsc(): string | null {
  const windir = process.env.WINDIR ?? process.env.SystemRoot
  if (windir === undefined || windir.length === 0) return null
  for (const framework of ['Framework64', 'Framework']) {
    const candidate = join(windir, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe')
    if (isProgramFile(candidate)) return candidate
  }
  return null
}

// A PATH entry can itself contain a tool directory (e.g. SDKs/dotnet).
// Passing that directory to CreateProcess fails with ERROR_ACCESS_DENIED.
function isProgramFile(path: string): boolean {
  try { return statSync(path, { throwIfNoEntry: false })?.isFile() === true }
  catch { return false }
}

// A Windows LLDB installation can contain an ABI-incompatible copy of
// libwinpthread. When CMake and g++ are supplied together, keep the toolchain
// runtime ahead of that debugger for the profile child only. Never add a
// directory from the project, its CMake cache or an unverified search path.
export function nativeProfileEnvironment(env: Record<string,string>): Record<string,string> {
  if (process.platform !== 'win32') return env
  const compiler = resolveExecutableOnPath('g++', env)
  const cmake = resolveExecutableOnPath('cmake', env)
  if (!compiler || !cmake || !isAbsolute(compiler) || !isAbsolute(cmake)) return env
  const bin = dirname(compiler)
  if (bin.toLowerCase() !== dirname(cmake).toLowerCase() || !isProgramFile(join(bin, 'libwinpthread-1.dll'))) return env
  const folders = (env.PATH ?? env.Path ?? '').split(';')
  const index = folders.findIndex(path => isAbsolute(path) && resolve(path).toLowerCase() === bin.toLowerCase())
  if (index <= 0) return env
  const conflicting = (path: string): boolean => isAbsolute(path) &&
    isProgramFile(join(path, 'lldb-dap.exe')) && isProgramFile(join(path, 'libwinpthread-1.dll'))
  const earlier = folders.slice(0, index)
  const move = earlier.filter(conflicting)
  if (move.length === 0) return env
  const updated = [...earlier.filter(path => !move.includes(path)), folders[index], ...move, ...folders.slice(index+1)].join(';')
  return {...env, ...(env.PATH !== undefined ? {PATH:updated} : {}), ...(env.Path !== undefined ? {Path:updated} : {})}
}

/** Resolve a bare executable against the composed environment's PATH (Windows PATHEXT). */
function resolveExecutableOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  if (/[/\\]/u.test(name)) return isProgramFile(name) ? name : null
  const selected = env[toolchainExecutableKey(name)]
  if (selected !== undefined) return isProgramFile(selected) ? selected : null
  const pathValue = env.PATH ?? env.Path ?? ''
  if (pathValue.length === 0) return null
  const dirs = pathValue.split(process.platform === 'win32' ? ';' : ':').filter((dir) => dir.length > 0)
  const extensions = process.platform === 'win32'
    ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((ext) => ext.length > 0)
    : ['']
  const lowered = name.toLowerCase()
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = join(dir, lowered.endsWith(extension.toLowerCase()) ? name : `${name}${extension}`)
      if (isProgramFile(candidate)) return candidate
    }
    // A bare name may also be an extensionless file (POSIX, or a .exe omitted on Windows).
    if (isProgramFile(join(dir, name))) return join(dir, name)
  }
  return null
}

/** Top-level .cs sources of one project directory, in a stable order. */
function csSourcesIn(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((entry) => entry.toLowerCase().endsWith('.cs'))
      .sort((left, right) => left.localeCompare(right))
      .filter((entry) => {
        try {
          return statSync(join(directory, entry)).isFile()
        } catch {
          return false
        }
      })
  } catch {
    return []
  }
}

export class CodeTaskService {
  // A solution and its member projects share obj/bin. Keep a single writer
  // per workspace across desktop windows, even with separate task budgets.
  static readonly #building = new Set<string>()
  static readonly #buildWaiters = new Map<string, Set<() => void>>()
  readonly #options: CodeTaskServiceOptions
  #control?:LiveControl
  #controlEpoch=0
  async controlPreview(command:unknown):Promise<string>{
    if(!Array.isArray(command)||command.length>4 || !command.every(v=>typeof v==='string'&&v.length<=1024&&!v.includes('\0')))throw Error('Invalid control input.')
    const [action,key,name,value]=command
    if(action==='stop'){
      if(this.#control?.id===key)this.#control?.close()
      return ''
    }
    this.#requireTrustedWorkspace()
    const root=this.#requireRoot()
    if(action==='start' && /^dotnet:designer:(WinForms|WPF):[0-9a-f]{16}$/u.test(key)&&name){
      const epoch=++this.#controlEpoch
      this.#control?.close()
      const owned=()=>!this.#shuttingDown && epoch===this.#controlEpoch && this.#options.getWorkspaceRoot()===root &&
        this.#options.getWorkspaceTrust?.()!=='untrusted'
      const task=(await this.detect()).tasks.find(t=>t.id===key && t.source==='dotnet')
      const dll=task?.argv.at(-1)
      if(!task || !dll || !owned())throw Error('Build Debug again and capture this project before starting a live preview.')
      const cwd=resolve(root,task.cwd||'.')
      const path=resolve(cwd,dll)
      const local=relative(root,path)
      if(!dll.startsWith('./bin/Debug/')||isAbsolute(local)||local.startsWith('..')||
        (await realpath(path)).toLowerCase()!==path.toLowerCase())throw Error('Select a local Debug output.')
      const env=this.#childEnv()
      const framework=task.argv[0]==='sxclaw-framework-preview'
      const dotnet=framework?null:env[toolchainExecutableKey('dotnet')]??resolveExecutableOnPath('dotnet',env)
      if(!framework && (!dotnet||!isAbsolute(dotnet)))throw Error('Select a local .NET SDK first.')
      const host=await startControl({dotnet,dll,task:key,type:name,cwd,env,owned})
      if(!owned()){host.close();throw Error('Workspace changed.')}
      this.#control=host
      try{return await host.request()}catch(e){host.close();throw e}
    }
    if(!this.#control || this.#control.id!==key)throw Error('Start the preview again.')
    if(action==='target' && command.length===3 && typeof name==='string' && name.length<=100)
      return this.#control.request('target|'+Buffer.from(name).toString('base64'))
    if(action==='group' && command.length===3 && typeof name==='string' &&
      (!name || /^(?:[A-Za-z_]\w{0,62}\.){0,4}[A-Za-z_]\w{0,62}$/u.test(name)))
      return this.#control.request('group|'+Buffer.from(name).toString('base64'))
    if(action==='designer' && command.length===2)return this.#control.request('designer')
    if(action==='verb' && command.length===3 && /^(?:[0-9]|[12][0-9]|3[01])$/u.test(name))
      return this.#control.request('verb|'+name)
    if(action==='refresh')return this.#control.request('refresh')
    if(action==='key' && typeof name==='string' && /^(?:Up|Down|Left|Right|Enter|Escape|Space|Home|End|Tab)$/u.test(name))
      return this.#control.request('key|'+name)
    if(action==='click' && [name,value].every(n=>/^\d{1,4}$/u.test(n)&&Number(n)<4096))
      return this.#control.request('click|'+name+'|'+value)
    if(action==='set' && typeof name==='string' && typeof value==='string')
      return this.#control.request('set|'+Buffer.from(name).toString('base64')+'|'+Buffer.from(value).toString('base64'))
    throw Error('Invalid live preview action.')
  }
  #tasks: readonly CodeTask[] = []
  #tasksRoot: string | null = null
  /** `.vscode/tasks.json` env is main-only; it must never cross into renderer state. */
  #vscodeTaskEnv: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map()
  /** Matcher/readiness metadata for imported tasks (main-only). */
  #vscodeTaskMeta: ReadonlyMap<string, VscodeTaskMeta> = new Map()
  /** Latest supported diagnostics per task, replaced on that task's next run. */
  #taskDiagnostics: readonly CodeTaskDiagnostic[] = []
  #taskNotes: readonly string[] = []
  #detectionGeneration = 0
  #publishedGeneration = 0
  #libraryProjects:string[]=[]
  #packageResults=new Map<string,{root:string;id:string;version:string;expires:number}>()
  #reviewPackage?:{root:string;project:string;id:string;version:string;expires:number;taskId:string}

  async searchLibraries(query:string,page:number){
    const root=this.#requireRoot()
    this.#requireTrustedWorkspace()
    const result=await searchNuGet(query,page)
    await this.detect()
    if(root!==this.#requireRoot())throw Error('Project changed. Search again.')
    this.#packageResults.clear()
    const items=result.items.map(item=>{
      const token=randomUUID()
      this.#packageResults.set(token,{root,id:item.id,version:item.version,expires:Date.now()+600000})
      return {...item,token}
    })
    return {items,more:result.more,projects:[...this.#libraryProjects]}
  }

  async reviewLibrary(token:string,project:string){
    this.#requireTrustedWorkspace()
    const item=this.#packageResults.get(token)
    if(!item || item.root!==this.#requireRoot() || item.expires<Date.now() || !this.#libraryProjects.includes(project))
      throw Error('The search or project changed. Search again.')
    const taskId='nuget:controls:review:'+token
    this.#reviewPackage={...item,project,taskId}
    const state=await this.detect()
    if(!state.tasks.some(t=>t.id===taskId))throw Error('Already referenced or project changed. Check the project file.')
    return {taskId}
  }
  #shuttingDown = false
  readonly #runs = new Map<string, RunInternal>()
  readonly #finishedRuns: CodeTaskRun[] = []
  readonly #developmentRuns = new Map<string, { workspace: string; cwd: string; argv: readonly string[]; run: CodeTaskRun; buildDirectory?: string; configuration?: string }>()
  /** Runs waiting for a slot, FIFO. Cancelled entries are removed, never spawned. */
  readonly #waiting: Array<{ readonly entry: RunInternal; readonly lease: LeaseState | null; readonly buildKey: string | null; readonly start: () => void }> = []
  /** Spawned children currently alive (queued runs do not count). */
  #activeCount = 0
  /** Scoped budgets owned by active test runs; each has its own reservation. */
  readonly #leases = new Set<LeaseState>()

  constructor(options: CodeTaskServiceOptions) { this.#options = options }

  /**
   * The environment a task runs with: the composed plan when the Environment Service is
   * wired in, otherwise `sanitiseEnv(baseEnv)`. Either way the credential rule is applied
   * last, so a run cannot read the user's BYOK material out of its own environment.
   */
  #childEnv(): Record<string, string> {
    const composed = this.#options.getChildEnv?.()
    if (composed !== undefined) return sanitiseEnv(composed)
    return sanitiseEnv(this.#options.baseEnv ?? process.env)
  }

  #requireRoot(): string {
    const root = this.#options.getWorkspaceRoot()
    if (root === null) throw new CodeTaskError('E-TASK-NO-WORKSPACE', 'Open a workspace folder before running tasks.')
    return root
  }

  #requireTrustedWorkspace(): void {
    if (this.#options.getWorkspaceTrust?.() === 'untrusted') {
      throw new CodeTaskError('E-TASK-UNTRUSTED-WORKSPACE', 'Running workspace tasks is blocked until this workspace is trusted.')
    }
  }

  getState(): CodeTasksState {
    if (this.#tasksRoot !== this.#options.getWorkspaceRoot()) {
      this.#tasks = []
      this.#vscodeTaskEnv = new Map()
      this.#vscodeTaskMeta = new Map()
      this.#taskDiagnostics = []
      this.#taskNotes = []
      this.#tasksRoot = null
    }
    return {
      tasks: [...this.#tasks],
      runs: [...this.#runs.values()].map((entry) => entry.run).concat(this.#finishedRuns).slice(0, MAX_RUNS_KEPT),
      diagnostics: [...this.#taskDiagnostics],
      notes: [...this.#taskNotes]
    }
  }

  async detect(): Promise<CodeTasksState> {
    const root = this.#requireRoot()
    const generation = ++this.#detectionGeneration
    const libraryProjects=new Set<string>()
    const tasks: CodeTask[] = []
    const notes: string[] = []
    const vscodeEnv = new Map<string, Readonly<Record<string, string>>>()
    const vscodeMeta = new Map<string, VscodeTaskMeta>()
    const packageJsonPath = join(root, 'package.json')
    if (existsSync(packageJsonPath)) {
      try {
        const parsed: unknown = JSON.parse(await readFile(packageJsonPath, 'utf8'))
        const scripts = typeof parsed === 'object' && parsed !== null && 'scripts' in parsed
          ? (parsed as { scripts: unknown }).scripts : undefined
        if (typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts)) {
          for (const [name, command] of Object.entries(scripts)) {
            if (name.length === 0 || name.length > 60 || name.startsWith('-') || typeof command !== 'string') continue
            tasks.push({ id: `npm:${name}`, label: `npm run ${name}`, argv: ['npm', 'run', name], commandPreview: `npm run ${name}`, source: 'package.json' })
          }
        }
      } catch { /* Invalid manifests do not create executable tasks. */ }
      // E9.1: "Install dependencies, which runs the lockfile-respecting install
      // command for the detected manager." The DERIVED command (packageManager pin
      // first, then the lockfile actually present — the same derivation the agent's
      // deps_install tool uses) becomes a detected task, so the user runs it through
      // the SAME trust + supervision + output surface as every other task, and the
      // run records what actually executed. No manifest, no task (P1: real or absent).
      try {
        const installPlan = await deriveInstallCommand(root)
        const preview = `${installPlan.command} ${installPlan.args.join(' ')}`
        tasks.push({
          id: 'deps:install',
          label: preview,
          argv: [installPlan.command, ...installPlan.args],
          commandPreview: preview,
          source: 'package.json'
        })
        // E10: the script-skip variant, offered only for managers that support the
        // flag. The label says what the PRD says: it REDUCES RISK, it is not "safe".
        if (['npm', 'pnpm', 'yarn'].includes(installPlan.command)) {
          const safeArgs = [...installPlan.args, '--ignore-scripts']
          const safePreview = `${installPlan.command} ${safeArgs.join(' ')}`
          tasks.push({
            id: 'deps:install-safe',
            label: `${safePreview} (skips lifecycle scripts; reduces risk, not safe)`,
            argv: [installPlan.command, ...safeArgs],
            commandPreview: safePreview,
            source: 'package.json'
          })
        }
      } catch { /* No readable manifest: no install task is offered. */ }
    }
    // Session M — `.vscode/tasks.json` process tasks use the SAME managed runner,
    // trust gate, workspace confinement, cancellation and output caps.
    const vscodeTasksPath = join(root, '.vscode', 'tasks.json')
    if (existsSync(vscodeTasksPath)) {
      try {
        const parsed = parseVscodeTasks(await readFile(vscodeTasksPath, 'utf8'), root)
        for (const task of parsed.tasks) {
          tasks.push({
            id: task.id,
            label: task.label,
            argv: [...task.argv],
            commandPreview: (task.shellCommand ?? task.argv.join(' ')).slice(0, 400),
            source: 'vscode',
            ...(task.cwd === undefined ? {} : { cwd: task.cwd }),
            ...(task.dependsOn.length === 0 ? {} : { dependsOn: [...task.dependsOn] }),
            dependsOrder: task.dependsOrder,
            ...(task.isBackground ? { isBackground: true } : {}),
            ...(task.shell
              ? { shell: true, ...(task.shellCommand === null ? {} : { shellCommand: task.shellCommand }) }
              : {})
          })
          if (Object.keys(task.env).length > 0) vscodeEnv.set(task.id, { ...task.env })
          vscodeMeta.set(task.id, { matcher: task.matcher, readinessMarker: task.readinessMarker })
          if (task.isBackground && task.readinessMarker === null) {
            notes.push(`${task.label}: no supported readiness marker, so no dependent task or debugger can wait for it. Add $tsc-watch or a literal problemMatcher.background.endsPattern.`)
          }
        }
        for (const skipped of parsed.skipped) notes.push(`${skipped.label}: ${skipped.reason}`)
      } catch {
        notes.push('tasks.json: The workspace task file could not be read.')
      }
    }
    for (const makefile of ['Makefile', 'makefile', 'GNUmakefile']) {
      const makefilePath = join(root, makefile)
      if (!existsSync(makefilePath)) continue
      try {
        const content = await readFile(makefilePath, 'utf8')
        const targetPattern = /^([a-zA-Z0-9_.-]+)\s*:(?![=])/gm
        let match
        while ((match = targetPattern.exec(content)) !== null) {
          const target = match[1]
          if (target === undefined || target.startsWith('.') || target.startsWith('-') || target.length > 40) continue
          tasks.push({ id: `make:${target}`, label: `make ${target}`, argv: ['make', target], commandPreview: `make ${target}`, source: 'makefile' })
        }
      } catch { /* Unreadable manifests do not create executable tasks. */ }
      break
    }
    const hasPythonManifest = ['pyproject.toml', 'pytest.ini', 'setup.cfg', 'requirements.txt'].some((marker) => existsSync(join(root, marker)))
    if (hasPythonManifest) {
      tasks.push({ id: 'pytest:test', label: 'pytest', argv: ['python', '-m', 'pytest'], commandPreview: 'python -m pytest', source: 'python' })
    }
    // E9.2: project venv lifecycle as detected tasks. The venv is created from the
    // resolved `python` (never a system install into Python itself); requirements are
    // installed THROUGH the venv's own interpreter. Both are state-driven: only the
    // step that is actually missing is offered.
    const venvRoot = ['.venv', 'venv']
      .map((name) => join(root, name))
      .find((candidate) => existsSync(join(candidate, process.platform === 'win32' ? 'Scripts' : 'bin')))
    const venvPython = venvRoot === undefined
      ? null
      : join(venvRoot, process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python')
    if (hasPythonManifest && venvRoot === undefined) {
      tasks.push({
        id: 'deps:venv',
        label: 'python -m venv .venv (create the project virtual environment)',
        argv: ['python', '-m', 'venv', '.venv'],
        commandPreview: 'python -m venv .venv',
        source: 'python'
      })
    }
    if (venvPython !== null && existsSync(venvPython) && existsSync(join(root, 'requirements.txt'))) {
      const previewPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'
      tasks.push(
        {
          id: 'deps:install-python',
          // E10 disclosure: pip may build an sdist, and building runs the package's
          // build backend — third-party code executes even though pip has no
          // lifecycle-script flag equivalent to npm's `--ignore-scripts`.
          label: 'pip install -r requirements.txt (inside .venv; may build source packages)',
          argv: [venvPython, '-m', 'pip', 'install', '-r', 'requirements.txt'],
          commandPreview: `${previewPython} -m pip install -r requirements.txt`,
          source: 'python'
        },
        {
          id: 'deps:install-python-wheels',
          // E10 wheel choice: `--only-binary=:all:` makes pip REFUSE an sdist instead
          // of running its build backend, so the user can install without executing
          // package build code — at the honest cost of failing when only an sdist exists.
          label: 'pip install --only-binary=:all: (wheels only; refuses source builds)',
          argv: [venvPython, '-m', 'pip', 'install', '--only-binary=:all:', '-r', 'requirements.txt'],
          commandPreview: `${previewPython} -m pip install --only-binary=:all: -r requirements.txt`,
          source: 'python'
        }
      )
    }
    if (existsSync(join(root, 'Cargo.toml'))) {
      tasks.push(
        { id: 'cargo:check', label: 'Check Rust targets (offline)', argv: ['cargo','check','--offline','--all-targets'], commandPreview: 'cargo check --offline --all-targets', source: 'cargo' },
        { id: 'cargo:build', label: 'cargo build', argv: ['cargo', 'build'], commandPreview: 'cargo build', source: 'cargo' },
        { id: 'cargo:build-release', label: 'cargo build --release', argv: ['cargo', 'build', '--release'], commandPreview: 'cargo build --release', source: 'cargo' },
        { id: 'cargo:test', label: 'cargo test', argv: ['cargo', 'test'], commandPreview: 'cargo test', source: 'cargo' }
      )
    }
    if (existsSync(join(root, 'go.mod'))) {
      tasks.push(
        { id: 'go:build', label: 'go build', argv: ['go', 'build', './...'], commandPreview: 'go build ./...', source: 'go' },
        { id: 'go:test', label: 'go test', argv: ['go', 'test', './...'], commandPreview: 'go test ./...', source: 'go' },
        { id: 'go:vet', label: 'Go: inspect code (vet)', argv: ['go', 'vet', './...'], commandPreview: 'go vet ./...', source: 'go' },
        { id: 'go:race', label: 'Go: test for data races', argv: ['go', 'test', '-race', '-count=1', './...'], commandPreview: 'go test -race -count=1 ./...', source: 'go' }
      )
    }
    // ── Project-system tasks (adaptive IDE, monorepo-aware) ────────────────
    // Generated from the SAME detection the Languages panel uses, for EVERY project
    // in the tree. Nested projects carry a workspace-relative `cwd`, so their build
    // runs from their own folder; the runner validates confinement before spawning.
    // Toolchain presence is NOT guessed — the real probe and exit code decide.
    try {
      const detection = detectProjects(root)
      const suffixFor = (projectRoot: string): string =>
        projectRoot.length === 0 ? '' : projectRoot.length < 60 ? '@' + projectRoot : '@' + projectRoot.slice(0, 38) + '-' + createHash('sha256').update(projectRoot).digest('hex').slice(0, 20)
      const inProject = (projectRoot: string, file: string): string =>
        projectRoot.length === 0 ? file : `${projectRoot}/${file}`
      const cwdOf = (projectRoot: string): string | undefined =>
        projectRoot.length === 0 ? undefined : projectRoot

      // Android settings roots can have no root build.gradle; the general language
      // detector cannot require an Android plugin in a settings comment to find them.
      const projects = [...detection.projects]
      for (const androidPath of discoverAndroidProjects(root)) {
        if (projects.some((project) => project.root === androidPath && project.buildSystems.includes('gradle'))) continue
        projects.push({ root: androidPath, kind: 'android', name: basename(androidPath || root), manifests: [], buildSystems: ['gradle'], capabilities: { build: true, run: false, test: true, debug: false } })
      }
      let analysisScan: ReturnType<typeof findNativeAnalysisTools> | undefined
      const manifests = [...new Set(projects.flatMap(project => project.manifests
        .filter(name => /\.slnx?$/iu.test(name))
        .map(name => inProject(project.root, name))))]
      let solutionScan: ReturnType<typeof indexSolutions> | undefined
      const solutions = () => solutionScan ??= indexSolutions(root, manifests, 'tasks')
      const libraries = new Set<string>()
      const projectSolutions = new Map<string, string[]>()
      // A solution may reference projects below the two-level directory scan.
      // Only augment MSBuild solutions. Preserve SDK-style dotnet task routing.
      const solutionProjects = projects.filter(project => project.buildSystems.includes('msbuild') &&
        project.manifests.some(name => /\.slnx?$/iu.test(name)))
      if (solutionProjects.length) {
        const seen = new Set(projects.flatMap(p => p.manifests.map(name => inProject(p.root, name))))
        const models = await solutions().catch(() => {
          notes.push('Could not index MSBuild solutions. Open the application folder to see its own tasks.')
          return []
        })
        for (const model of models) {
          for (const entry of model.projects) {
            if (!entry.exists || (entry.kind !== 'cpp' && entry.kind !== 'csharp')) continue
            const template = solutionProjects.find(p => p.kind === entry.kind &&
              p.manifests.some(name => inProject(p.root, name) === model.path))
            if (!template) continue
            const owners = projectSolutions.get(entry.path) ?? []
            if (!owners.includes(model.path)) owners.push(model.path)
            projectSolutions.set(entry.path, owners)
            if (/^(?:StaticLibrary|DynamicLibrary|Utility|Library)$/iu.test(entry.outputType ?? '')) {
              libraries.add(entry.path)
            }
            if (seen.has(entry.path)) continue
            seen.add(entry.path)
            const slash = entry.path.lastIndexOf('/')
            projects.push({
              ...template, name: entry.name,
              root: slash < 0 ? '' : entry.path.slice(0, slash),
              manifests: [entry.path.slice(slash + 1)]
            })
          }
        }
      }
      // Expensive on Windows with long PATHs. Probe lazily once per scan,
      // only after finding an executable with a usable Debug output. A new
      // detect() must see tools installed or removed since the previous scan.
      let profilers: { tracer: string | null; counters: string | null } | undefined
      const findProfilers = () => {
        if (!profilers) {
          const env = this.#childEnv()
          profilers = {
            tracer: resolveExecutableOnPath('dotnet-trace', env),
            counters: resolveExecutableOnPath('dotnet-counters', env)
          }
        }
        return profilers
      }
      const publishTasks = new Map<string, CodeTask>()
      const inspections = new Map<string, CodeTask>()
      const engines = new Map<boolean, string | null>()
      for (const project of projects) {
        const suffix = suffixFor(project.root)
        const cwd = cwdOf(project.root)
        const withCwd = (task: Omit<CodeTask, 'cwd'>): CodeTask => ({
          ...task,
          ...(cwd === undefined ? {} : { cwd })
        })
        if (project.kind === 'php' || project.kind === 'ruby') {
          const php = project.kind === 'php'
          const runtime = php ? 'php' : 'ruby'
          const folder = join(root,project.root)
          for (const entry of php ? ['index.php','main.php','public/index.php','src/index.php'] : ['main.rb','app.rb','config.ru','lib/app.rb']) {
            const file = join(folder,entry)
            const info = await lstat(file).catch(() => null)
            if (!info?.isFile() || info.nlink !== 1 || await realpath(file).catch(() => '') !== file) continue
            const argv = php ? ['php','-n','-l',entry] : ['ruby','--disable-gems','-c',entry]
            tasks.push(withCwd({id:runtime + ':syntax:' + entry.replace('/','-') + suffix,
              label:'Check syntax · ' + entry, argv, commandPreview:argv.join(' '), source:'compiler'}))
          }
        }
        if (project.kind === 'php' && existsSync(join(root, project.root, 'composer.json'))) {
          tasks.push(withCwd({id:'composer:install' + suffix, label:'Restore Composer dependencies', argv:['composer','install'], commandPreview:'composer install', source:'composer', network:true}))
        }
        if (project.kind === 'ruby' && existsSync(join(root, project.root, 'Gemfile'))) {
          tasks.push(withCwd({id:'bundle:install' + suffix, label:'Restore Bundler dependencies', argv:['bundle','install'], commandPreview:'bundle install', source:'bundler', network:true}))
        }
        if (project.kind === 'node' && project.root) {
          try {
            const install = await deriveInstallCommand(join(root, project.root))
            const argv = [install.command, ...install.args]
            tasks.push(withCwd({id:'deps:install' + suffix, label:'Restore project packages', argv, commandPreview:argv.join(' '), source:'package.json', network:true}))
          } catch { /* Only offer a restore for a recognized project manifest. */ }
        }
        if(process.platform==='win32'){
          for(const manifest of project.manifests.filter(name=>/\.csproj$/iu.test(name))){
            const path=inProject(project.root,manifest)
            const local=await frameworkPreview(root,path)
            if(!local)continue
            const id=createHash('sha256').update(path).digest('hex').slice(0,16)
            tasks.push(withCwd({id:'dotnet:designer:WinForms:'+id,
              label:('Render .NET Framework WinForms controls (runs constructors) · '+manifest).slice(0,120),
              argv:['sxclaw-framework-preview',local],source:'dotnet',
              commandPreview:('Load '+local+' in the .NET Framework designer process and run control constructors').slice(0,400)}))
          }
        }
        const buildSystems = new Set(project.buildSystems)
        if (buildSystems.has('msbuild')) {
          const native = project.kind === 'cpp'
          if (!engines.has(native)) engines.set(native, await findMSBuild(native))
          const engine = engines.get(native)
          if (engine) for (const manifest of project.manifests) {
            const path = inProject(project.root, manifest)
            const id = createHash('sha256').update(path).digest('hex').slice(0, 16)
            for (const entry of evaluationTasks(manifest,id,engine)) inspections.set(entry.id,withCwd(entry))
            if (/\.(csproj|vcxproj)$/iu.test(manifest) && !libraries.has(path)) tasks.push(withCwd({
              ...(projectSolutions.has(path) ? { solutionPaths: projectSolutions.get(path)! } : {}),
              id: 'msbuild:run:' + id, label: ('Run ' + manifest).slice(0, 120), source: 'compiler',
              argv: [engine, './' + manifest, '-getProperty:TargetPath', '/p:Configuration=Debug', '/nologo', '/nr:false'],
              commandPreview: ('Run the Debug executable built by ' + manifest).slice(0, 400)
            }))
            if (!tasks.some(task => task.id === 'msbuild:restore:' + id)) tasks.push(withCwd({
              id: 'msbuild:restore:' + id, label: ('Restore packages for ' + manifest).slice(0, 120),
              source: 'compiler', argv: [engine, './' + manifest, '/t:Restore', '/p:RestorePackagesConfig=true', '/nr:false'],
              commandPreview: ('MSBuild "' + manifest + '" /t:Restore /p:RestorePackagesConfig=true /nr:false').slice(0, 400)
            }))
            for (const configuration of ['Debug', 'Release']) {
              const argv = [engine, './' + manifest, '/t:Build', '/p:Configuration=' + configuration, '/nologo', '/nr:false']
              const taskId = 'msbuild:' + id + ':' + configuration
              if (!tasks.some(task => task.id === taskId)) tasks.push(withCwd({
                id: taskId, label: ('Build ' + manifest + ' (' + configuration + ')').slice(0, 120),
                source: 'compiler', argv, commandPreview: ('MSBuild "' + manifest + '" ' + argv.slice(2).join(' ')).slice(0, 400)
              }))
            }
          }
          continue
        }
        if ((project.kind === 'c' || project.kind === 'cpp') && !buildSystems.size) {
          const sources = (await readdir(join(root, project.root), { withFileTypes: true })).filter(entry =>
            entry.isFile() && /\.(?:c|cc|cpp|cxx)$/iu.test(entry.name))
          if (sources.length === 1) {
            const source = sources[0]!.name
            const output = source + (process.platform === 'win32' ? '.exe' : '.out')
            const candidates = project.kind === 'c' ? ['gcc', 'clang'] : ['g++', 'clang++']
            const env = this.#childEnv()
            const compiler = candidates.find(name => resolveExecutableOnPath(name, env))
            const native = compiler ? null : await findNativeCompilerEnvironment(env)
            const linkFlags = process.platform === 'win32' && (compiler === 'gcc' || compiler === 'g++') ? ['-static'] : []
            const argv = native
              ? [native.compiler,'/nologo','/utf-8','/EHsc','/Z7','/Fo./'+source+'.obj','/Fe./'+output,'./'+source]
              : [compiler ?? candidates[0]!, '-g', ...linkFlags, './' + source, '-o', './' + output]
            tasks.push(withCwd({ id: 'compile-file:build' + suffix, label: ('Build ' + source).slice(0, 120), source: 'compiler', argv, commandPreview: argv.join(' ').slice(0, 400) }))
          }
        }

        if (project.kind === 'node' && project.root.length > 0) {
          // Nested package.json scripts (root scripts are enumerated above).
          try {
            const parsed: unknown = JSON.parse(await readFile(join(root, project.root, 'package.json'), 'utf8'))
            const scripts = typeof parsed === 'object' && parsed !== null && 'scripts' in parsed
              ? (parsed as { scripts: unknown }).scripts
              : undefined
            if (typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts)) {
              for (const [name, command] of Object.entries(scripts)) {
                if (name.length === 0 || name.length > 60 || name.startsWith('-') || typeof command !== 'string') continue
                tasks.push(withCwd({
                  id: `npm:${name}${suffix}`.slice(0, 120),
                  label: `npm run ${name}`,
                  argv: ['npm', 'run', name],
                  commandPreview: `npm run ${name}`,
                  source: 'package.json'
                }))
              }
            }
          } catch { /* Invalid nested manifest does not create tasks. */ }
        }

        if (project.kind === 'python' && (await lstat(join(root, project.root, 'main.py')).catch(() => null))?.isFile()) {
          tasks.push(withCwd({ id: 'python:check' + suffix, label: 'Compile Python · main.py',
            argv: ['python', '-I', '-m', 'py_compile', 'main.py'], commandPreview: 'python -I -m py_compile main.py', source: 'python' }))
        }
        if (project.kind === 'python' && project.root.length > 0) {
          tasks.push(withCwd({
            id: `pytest:test${suffix}`.slice(0, 120),
            label: 'pytest',
            argv: ['python', '-m', 'pytest'],
            commandPreview: 'python -m pytest',
            source: 'python'
          }))
        }

        if (project.kind === 'csharp' && project.buildSystems.includes('csc')) {
          // Plain .cs sources: the .NET Framework compiler that ships with Windows.
          // Tasks are offered ONLY when that compiler is really present — otherwise
          // there is nothing to run and a task row would be a dead control.
          const compiler = resolveFrameworkCsc()
          if (compiler !== null) {
            const projectDir = project.root.length === 0 ? root : join(root, ...project.root.split('/'))
            const sources = csSourcesIn(projectDir)
            if (sources.length > 0) {
              const artifact = 'app.exe'
              const buildArgv = [compiler, '/nologo', `/out:${artifact}`, ...sources]
              tasks.push(withCwd({
                id: `csc:build${suffix}`.slice(0, 120),
                label: `csc build (${artifact})`,
                argv: buildArgv,
                commandPreview: `${compiler} /nologo /out:${artifact} ${sources.join(' ')}`,
                source: 'csc'
              }))
              const artifactPath = join(projectDir, artifact)
              if (existsSync(artifactPath)) {
                tasks.push(withCwd({
                  id: `csc:run${suffix}`.slice(0, 120),
                  label: `run ${artifact}`,
                  argv: [artifactPath],
                  commandPreview: artifactPath,
                  source: 'csc'
                }))
              }
            }
          }
        } else if (project.kind === 'csharp') {
          // Test tasks exist only for declared test projects. A solution-level
          // "dotnet test" is offered only when a referenced project declares test
          // metadata; a project name containing "Test" is never enough.
          const directory = project.root.length === 0 ? root : join(root, project.root)
          // A nested solution does not make "dotnet test" in this directory valid.
          // Only request the workspace-wide index for actual solution manifests.
          const solutionsHere = new Set(project.manifests
            .filter(name => /\.slnx?$/iu.test(name))
            .map(name => inProject(project.root, name)))
          // Publish the requested executable only, never the entire solution.
          // Isolate release folders by project, framework and run. Require a
          // separate approved restore. Nested projects may be seen twice.
          const offerPublish = (file: string, frameworks: readonly string[]) => {
            if (file.length > 300 || !/\.csproj$/iu.test(file) ||
              file.split('/').some(part => !part || part === '..' || part === '.' || /[\\:;\x00-\x1f]/u.test(part))) return
            for (const framework of frameworks.slice(0, 16)) {
              if (!/^net(?:coreapp)?\d+(?:\.\d+)*(?:-windows[\d.]*)?$/iu.test(framework) || framework.length > 64) continue
              const id = createHash('sha256').update(inProject(project.root, file) + '\0' + framework).digest('hex').slice(0, 16)
              if (publishTasks.has(id)) continue
              const output = './bin/SXCLAW-Publish/' + framework + '-' + id + '-'
              const argv = ['dotnet', 'publish', './' + file, '-c', 'Release', '-f', framework, '--no-restore', '-o', output + '<run>']
              publishTasks.set(id, withCwd({
                id: 'dotnet:publish:' + id, source: 'dotnet', argv,
                label: ('Publish Release · ' + framework + ' · ' + file).slice(0, 120),
                commandPreview: argv.map(arg => /\s/u.test(arg) ? JSON.stringify(arg) : arg).join(' ').slice(0, 400)
              }))
            }
          }
          // Reuse reads only inside one detection. Run and publish still
          // revalidate the project before launching.
          const manifestText = new Map<string, string>()
          let testProject = false
          try {
            for (const file of readdirSync(directory).filter((entry) => entry.toLowerCase().endsWith('.csproj')).slice(0, 20)) {
              try {
                const absolute = join(directory, file)
                const info = await lstat(absolute)
                if (!info.isFile() || info.size > 512 * 1024) continue
                const xml = await readFile(absolute, 'utf8')
                manifestText.set(file, xml)
                const { metadata } = parseDotnetProjectMetadata(xml)
                if (metadata.isTestProject) testProject = true
                else if (metadata.projectSdk && /^(?:win)?exe$/iu.test(metadata.outputType ?? '')) {
                  offerPublish(file, metadata.targetFrameworks)
                }
              } catch { /* An unreadable project does not create a test task. */ }
            }
            if (!testProject && solutionsHere.size > 0) {
              testProject = (await solutions()).some((solution) =>
                solutionsHere.has(solution.path) &&
                solution.projects.some((entry) => entry.testProject))
            }
          } catch { testProject = false }
          const projectsHere = project.manifests.filter(name => /\.(?:csproj|fsproj|vbproj|slnx?)$/iu.test(name))
          // dotnet run at a solution-only root has no project to launch.
          // Offer explicit entry points, keeping the generic ID only when unique.
          const solutionOnly = solutionsHere.size > 0 &&
            !projectsHere.some(name => /\.(?:cs|fs|vb)proj$/iu.test(name))
          const runTasks: CodeTask[] = []
          const offerWatch = (path: string) => {
            const key = createHash('sha256').update(inProject(project.root, path.slice(2))).digest('hex').slice(0,16)
            const taskId = 'dotnet:watch:' + key
            if (path.length > 300 || tasks.some(t => t.id === taskId) || runTasks.some(t => t.id === taskId)) return
            const argv = ['dotnet','watch','--non-interactive','--project',path,'run']
            runTasks.push(withCwd({id:taskId, label:('Hot Reload · '+path.slice(2)).slice(0,120), source:'dotnet',
              argv, commandPreview:argv.map(arg => arg.includes(' ') ? JSON.stringify(arg) : arg).join(' '), network:true}))
          }
          if (solutionOnly) {
            const prefix = project.root ? project.root + '/' : ''
            const startup = new Set<string>()
            const managedExecutables = new Set<string>()
            try {
              for (const solution of await solutions()) {
                if (!solutionsHere.has(solution.path)) continue
                for (const entry of solution.projects) {
                  if (!entry.exists || entry.testProject || !/^(?:win)?exe$/iu.test(entry.outputType ?? '') ||
                    !entry.path.startsWith(prefix) || !/\.csproj$/iu.test(entry.path)) continue
                  const path = './' + entry.path.slice(prefix.length)
                  if (path.length <= 360 && !path.split('/').includes('..')) {
                    startup.add(path)
                    if (entry.projectSdk) {
                      managedExecutables.add(path)
                      offerPublish(path.slice(2), entry.frameworks)
                    }
                  }
                }
              }
            } catch { /* An unreadable solution cannot provide a safe startup target. */ }
            for (const path of startup) {
              if (managedExecutables.has(path)) offerWatch(path)
              // Keep the whole solution build available. This target asks MSBuild
              // for the transitive project references of just one executable.
              const appId = createHash('sha256').update(inProject(project.root,path.slice(2))).digest('hex').slice(0,16)
              runTasks.push(withCwd({id:'dotnet:focus-restore:'+appId,label:('Restore app + references · '+path.slice(2)).slice(0,120),
                argv:['dotnet','restore',path],network:true,
                commandPreview:('dotnet restore '+JSON.stringify(path)).slice(0,400),source:'dotnet'}))
              runTasks.push(withCwd({id:'dotnet:focus:'+appId,label:('Build app + references · '+path.slice(2)).slice(0,120),
                argv:['dotnet','build',path,'--no-restore'],
                commandPreview:('dotnet build '+JSON.stringify(path)+' --no-restore').slice(0,400),source:'dotnet'}))

              const name = startup.size === 1 ? 'dotnet:run' + suffix :
                'dotnet:run:' + createHash('sha256').update(inProject(project.root, path)).digest('hex').slice(0, 16)
              runTasks.push(withCwd({ id: name, label: ('Run ' + path.slice(2)).slice(0,120),
                argv: ['dotnet', 'run', '--no-restore', '--project', path],
                commandPreview: ('dotnet run --no-restore --project ' + JSON.stringify(path)).slice(0,400), source:'dotnet' }))
            }
          } else {
            runTasks.push(withCwd({ id: ('dotnet:run' + suffix).slice(0,120), label: 'dotnet run', argv: ['dotnet', 'run', '--no-restore'], commandPreview: 'dotnet run --no-restore', source: 'dotnet' }))
          }
          for (const target of projectsHere) {
            const id = createHash('sha256').update(inProject(project.root, target)).digest('hex').slice(0, 16)
            if (/\.csproj$/iu.test(target)) {
              const watchFile = join(directory, target)
              let xml = manifestText.get(target)
              if (xml === undefined) {
                const watchInfo = await lstat(watchFile).catch(() => null)
                if (watchInfo?.isFile() && watchInfo.size <= 512000) xml = await readFile(watchFile, 'utf8').catch(() => '')
              }
              const watchXml = xml && Buffer.byteLength(xml) <= 512000 ? xml.replace(/<!--[\s\S]*?-->/gu, '') : ''
              if (/<Project\s[^>]*Sdk\s*=/iu.test(watchXml) &&
                (/<OutputType>\s*(Win)?Exe\s*<\/OutputType>/iu.test(watchXml) || /Sdk\s*=\s*["']Microsoft\.NET\.Sdk\.Web["']/iu.test(watchXml))) {
                offerWatch('./' + target)
              }
              if(process.platform==='win32' && process.arch==='x64' && /^[\w .-]+\.csproj$/iu.test(target)){
                if(watchXml){
                  const projectXml=watchXml
                  if(/<Project\s[^>]*Sdk\s*=/iu.test(projectXml)){
                    // Only reviewed package IDs and versions may become task arguments.
                    const catalog=[
                      ['WindowsForms','Guna.UI2.WinForms','2.0.5.1'],
                      ['WindowsForms','Krypton.Toolkit','110.26.11.334'],
                      ['WindowsForms','FontAwesome.Sharp','6.6.0'],
                      ['WPF','MahApps.Metro','2.4.10'],
                      ['WPF','MaterialDesignThemes','5.2.1']
                    ] as const
                    const declared=new Set([...projectXml.matchAll(/<PackageReference\s+[^>]*?\b(?:Include|Update)\s*=\s*["']([^"']+)["']/giu)].map(m=>m[1]!.toLowerCase()))
                    const projectName=inProject(project.root,target)
                    if(projectName.length<=1024 && target.length<=240)libraryProjects.add(projectName)
                    const reviewed=this.#reviewPackage
                    if(reviewed && reviewed.root===root && reviewed.project===projectName && reviewed.expires>=Date.now()
                       && !declared.has(reviewed.id.toLowerCase()) && libraryProjects.has(projectName)){
                      const argv=['dotnet','add','./'+target,'package',reviewed.id,'--version',reviewed.version,'--source','https://api.nuget.org/v3/index.json']
                      const commandPreview=argv.map(a=>a.includes(' ')?JSON.stringify(a):a).join(' ')
                      if(commandPreview.length<=400)runTasks.push(withCwd({id:reviewed.taskId,label:('Add '+reviewed.id+' '+reviewed.version).slice(0,120),
                        argv,commandPreview,source:'dotnet',network:true}))
                    }
                    for(const [framework,pkg,version] of catalog){
                      if(!new RegExp('<Use'+framework+'>\\s*true\\s*</Use'+framework+'>','i').test(projectXml) || declared.has(pkg.toLowerCase()))continue
                      const argv=['dotnet','add','./'+target,'package',pkg,'--version',version,'--source','https://api.nuget.org/v3/index.json']
                      runTasks.push(withCwd({id:'nuget:controls:'+id+':'+pkg.toLowerCase(),label:'Add '+pkg+' '+version,
                        argv,commandPreview:argv.map(a=>a.includes(' ')?JSON.stringify(a):a).join(' ').slice(0,400),source:'dotnet',network:true}))
                    }
                  }
                  if(/<OutputType>\s*Exe\s*<\/OutputType>/iu.test(projectXml) && !/<Use(?:WPF|WindowsForms)>\s*true/iu.test(projectXml)){
                    const output='./bin/SXCLAW-AOT/'+target.slice(0,-7)
                    const argv=['dotnet','publish','./'+target,'-c','Debug','-r','win-x64','-p:PublishAot=true','-p:DebugSymbols=true','-o',output]
                    runTasks.push(withCwd({id:'dotnet:aot:'+id,label:('Publish NativeAOT Debug · '+target).slice(0,120),
                      argv,commandPreview:argv.map(a=>a.includes(' ')?JSON.stringify(a):a).join(' ').slice(0,400),source:'dotnet',network:true}))
                  }
                }
              }
              // Control libraries can be previewed by the designer host. Only
              // executable projects can be launched directly or profiled.
              const projectPath = inProject(project.root, target)
              if (existsSync(join(directory, 'bin', 'Debug'))) try {
                const artifact = await resolveDotnetArtifacts({workspaceRoot:root,project:projectPath,configuration:'Debug',requireExecutable:false,requireRuntimeConfig:true})
                if (artifact.ok && !artifact.artifact.stale) {
                  const absolute = resolve(root,artifact.artifact.dll)
                  const relativeDll = relative(directory,absolute).replace(/\\/gu,'/')
                  const local = './' + relativeDll
                  if (!isAbsolute(relativeDll) && relativeDll.startsWith('bin/Debug/') && existsSync(absolute.replace(/\.dll$/iu,'.runtimeconfig.json')) && local.length <= 240) {
                    if (artifact.artifact.executable) runTasks.push(withCwd({id:'dotnet:built:'+id,label:('Run last Debug build · '+target).slice(0,120),
                      argv:['dotnet',local],commandPreview:'dotnet '+JSON.stringify(local),source:'dotnet'}))
                    if(process.platform==='win32' && existsSync(absolute.replace(/\.dll$/iu,'.deps.json'))){
                      const readMetadata=async(path:string)=>{
                        const file=await lstat(path)
                        if(!file.isFile()||file.size>512000 || (await realpath(path)).toLowerCase()!==resolve(path).toLowerCase())return ''
                        return readFile(path,'utf8')
                      }
                      const config=await readMetadata(absolute.replace(/\.dll$/iu,'.runtimeconfig.json'))
                      const csproj=await readMetadata(join(directory,target))
                      if(config.includes('Microsoft.WindowsDesktop.App')){
                        for(const mode of ['WinForms','WPF']){
                          if(!(mode==='WinForms'?/<UseWindowsForms>\s*true\s*<\/UseWindowsForms>/iu:/<UseWPF>\s*true\s*<\/UseWPF>/iu).test(csproj))continue
                          runTasks.push(withCwd({id:'dotnet:designer:'+mode+':'+id,
                            label:('Render '+mode+' controls (runs constructors) · '+target).slice(0,120),
                            argv:['dotnet','exec',local],source:'dotnet',
                            commandPreview:('Run compiled '+mode+' control constructors from '+local+' using the SXCLAW capture host').slice(0,400)}))
                        }
                      }
                    }
                    const { tracer, counters } = artifact.artifact.executable ? findProfilers() : { tracer: null, counters: null }
                    if (counters && counters.length <= 390) {
                      const output = 'runtime-' + randomUUID() + '.counters.json'
                      const argv = [counters,'collect','--format','json','--refresh-interval','1','--counters','System.Runtime',
                        '--output',output,'--','dotnet',local]
                      runTasks.push(withCwd({id:'dotnet:counters:'+id,label:('Profile .NET memory and GC · '+target).slice(0,120),
                        argv,commandPreview:('dotnet-counters '+argv.slice(1).map(arg=>JSON.stringify(arg)).join(' ')).slice(0,400),source:'dotnet'}))
                    }
                    if (tracer && tracer.length <= 390) {
                      const argv = [tracer,'collect','--format','Speedscope','--profile','dotnet-sampled-thread-time,dotnet-common','--','dotnet',local]
                      runTasks.push(withCwd({id:'dotnet:trace:'+id,label:('Profile .NET threads · '+target).slice(0,120),
                        argv,commandPreview:('dotnet-trace '+argv.slice(1).map(arg=>JSON.stringify(arg)).join(' ')).slice(0,400),source:'dotnet'}))
                    }
                  }
                }
              } catch { /* Missing, conflicting or inaccessible outputs must never prevent a normal build. */ }
            }
            for (const entry of evaluationTasks(target,id)) inspections.set(entry.id,withCwd(entry))
            const argv = ['dotnet', 'restore', './' + target]
            tasks.push(withCwd({ id: 'nuget:restore:' + id, label: ('Restore packages for ' + target).slice(0,120),
              argv, commandPreview: argv.map(arg => JSON.stringify(arg)).join(' ').slice(0,400), source: 'dotnet', network: true }))
          }
          if (existsSync(join(directory, 'packages.lock.json'))) {
            for (const target of projectsHere.filter(name => /\.(?:csproj|fsproj|vbproj)$/iu.test(name))) {
              const id = createHash('sha256').update(inProject(project.root, target)).digest('hex').slice(0,16)
              tasks.push(withCwd({ id: 'nuget:locked:' + id, label: ('Restore locked packages for ' + target).slice(0,120),
                argv: ['dotnet','restore','./' + target,'--locked-mode'], commandPreview: ('dotnet restore ' + JSON.stringify('./' + target) + ' --locked-mode').slice(0,400), source: 'dotnet', network: true }))
            }
          }
          // Detected tasks never perform an implicit NuGet restore. The project
          // tools surface offers an explicit, warned Restore action instead.
          tasks.push(
            withCwd({ id: `dotnet:restore${suffix}`.slice(0, 120), label: 'dotnet restore', argv: ['dotnet', 'restore'], commandPreview: 'dotnet restore', source: 'dotnet', network: true }),
            withCwd({ id: `dotnet:build${suffix}`.slice(0, 120), label: 'dotnet build', argv: ['dotnet', 'build', '--no-restore'], commandPreview: 'dotnet build --no-restore', source: 'dotnet' }),
            withCwd({ id: `dotnet:build-release${suffix}`.slice(0, 120), label: 'dotnet build (Release)', argv: ['dotnet', 'build', '--configuration', 'Release', '--no-restore'], commandPreview: 'dotnet build --configuration Release --no-restore', source: 'dotnet' }),
            ...(testProject ? [withCwd({ id: `dotnet:test${suffix}`.slice(0, 120), label: 'dotnet test', argv: ['dotnet', 'test', '--no-restore'], commandPreview: 'dotnet test --no-restore', source: 'dotnet' })] : []),
            ...runTasks
          )
        }

        if (project.kind === 'rust' && project.root.length > 0) {
          tasks.push(
            withCwd({ id: `cargo:fetch${suffix}`.slice(0, 120), label: 'cargo fetch', argv: ['cargo', 'fetch'], commandPreview: 'cargo fetch', source: 'cargo', network: true }),
            withCwd({ id: ('cargo:check' + suffix).slice(0,120), label: 'Check Rust targets (offline)', argv: ['cargo','check','--offline','--all-targets'], commandPreview:'cargo check --offline --all-targets', source:'cargo' }),
            withCwd({ id: `cargo:build${suffix}`.slice(0, 120), label: 'cargo build', argv: ['cargo', 'build'], commandPreview: 'cargo build', source: 'cargo' }),
            withCwd({ id: `cargo:build-release${suffix}`.slice(0, 120), label: 'cargo build --release', argv: ['cargo', 'build', '--release'], commandPreview: 'cargo build --release', source: 'cargo' }),
            withCwd({ id: `cargo:test${suffix}`.slice(0, 120), label: 'cargo test', argv: ['cargo', 'test'], commandPreview: 'cargo test', source: 'cargo' })
          )
        }

        if (project.kind === 'go' && project.root.length > 0) {
          tasks.push(
            withCwd({ id: `go:download${suffix}`.slice(0, 120), label: 'go mod download', argv: ['go', 'mod', 'download'], commandPreview: 'go mod download', source: 'go', network: true }),
            withCwd({ id: `go:build${suffix}`.slice(0, 120), label: 'go build', argv: ['go', 'build', './...'], commandPreview: 'go build ./...', source: 'go' }),
            withCwd({ id: `go:test${suffix}`.slice(0, 120), label: 'go test', argv: ['go', 'test', './...'], commandPreview: 'go test ./...', source: 'go' }),
            withCwd({ id: `go:vet${suffix}`.slice(0, 120), label: 'Go: inspect code (vet)', argv: ['go', 'vet', './...'], commandPreview: 'go vet ./...', source: 'go' }),
            withCwd({ id: `go:race${suffix}`.slice(0, 120), label: 'Go: test for data races', argv: ['go', 'test', '-race', '-count=1', './...'], commandPreview: 'go test -race -count=1 ./...', source: 'go' })
          )
        }

        if (buildSystems.has('cmake')) {
          const folder = join(root, project.root)
          const configure = ['cmake', '-S', '.', '-B', 'build']
          const manifest = existsSync(join(folder, 'vcpkg.json'))
          if (manifest) {
            const env = this.#childEnv()
            const program = resolveExecutableOnPath('vcpkg', env)
            const msbuild = !env.VCPKG_ROOT && !program ? await findMSBuild(true) : null
            const candidates = [env.VCPKG_ROOT, program && dirname(program), msbuild && resolve(dirname(msbuild), '../../../VC/vcpkg')]
            const install = candidates.find(path => path && isAbsolute(path) && existsSync(join(path, 'scripts/buildsystems/vcpkg.cmake')))
            if (install) configure.push('-DCMAKE_TOOLCHAIN_FILE=' + join(install, 'scripts/buildsystems/vcpkg.cmake'))
            const executable = install ? join(install, process.platform === 'win32' ? 'vcpkg.exe' : 'vcpkg') : program
            tasks.push(withCwd({ id: 'vcpkg:restore' + suffix, label: 'Restore vcpkg manifest packages',
              argv: [executable || 'vcpkg', 'install', '--x-install-root=build/vcpkg_installed'],
              commandPreview: 'vcpkg install --x-install-root=build/vcpkg_installed', source: 'cmake', network: true }))
          }
          if (existsSync(join(folder, 'conanfile.txt')) || existsSync(join(folder, 'conanfile.py'))) {
            tasks.push(withCwd({ id: 'conan:restore' + suffix, label: 'Install Conan project dependencies',
              argv: ['conan','install','.','--output-folder=build/conan','--build=missing'],
              commandPreview: 'conan install . --output-folder=build/conan --build=missing', source: 'cmake', network: true }))
          }
          tasks.push(
            withCwd({ id: `cmake:configure${suffix}`.slice(0, 120), label: 'cmake configure', argv: configure, commandPreview: configure.map(arg => arg.includes(' ') ? JSON.stringify(arg) : arg).join(' '), source: 'cmake', ...(manifest ? { network: true } : {}) }),
            withCwd({ id: `cmake:build${suffix}`.slice(0, 120), label: 'cmake build', argv: ['cmake', '--build', 'build'], commandPreview: 'cmake --build build', source: 'cmake', ...(manifest ? { network: true } : {}), dependsOn: ['cmake:configure' + suffix] }),
            withCwd({ id: `cmake:build-release${suffix}`.slice(0, 120), label: 'cmake build (Release)', argv: ['cmake', '--build', 'build', '--config', 'Release'], commandPreview: 'cmake --build build --config Release', source: 'cmake', ...(manifest ? { network: true } : {}), dependsOn: ['cmake:configure' + suffix] }),
            withCwd({ id: `cmake:test${suffix}`.slice(0, 120), label: 'ctest', argv: ['ctest', '--test-dir', 'build', '--output-on-failure'], commandPreview: 'ctest --test-dir build --output-on-failure', source: 'cmake' })
          )
          if (existsSync(join(folder,'src','sxclaw_trace.hpp')) || existsSync(join(folder,'src','sxclaw_windows.hpp'))) {
            const argv = ['cmake','--build','build','--target','sxclaw_profile']
            tasks.push(withCwd({id:('cmake:profile'+suffix).slice(0,120),
              label:'Profile native scopes · build and run', argv,commandPreview:argv.join(' '),source:'cmake',
              ...(manifest ? {network:true}:{}),dependsOn:['cmake:configure'+suffix]}))
          }
          if (existsSync(join(folder,'src','sxclaw_windows.hpp'))) {
            const cmakeFile=join(folder,'CMakeLists.txt')
            const cmakeInfo=await lstat(cmakeFile).catch(()=>undefined)
            if(cmakeInfo?.isFile() && cmakeInfo.size<=512000 &&
               /^\s*add_custom_target\s*\(\s*sxclaw_replay\b/imu.test(await readFile(cmakeFile,'utf8').catch(()=>''))){
              const argv=['cmake','--build','build','--target','sxclaw_replay']
              tasks.push(withCwd({id:('cmake:replay'+suffix).slice(0,120),label:'Replay GPU workload · build and run',
                argv,commandPreview:argv.join(' '),source:'cmake',...(manifest?{network:true}:{}),dependsOn:['cmake:configure'+suffix]}))
            }
          }
          analysisScan ??= findNativeAnalysisTools()
          const analysis = await analysisScan
          if (analysis) for (const task of analysisTasks(analysis, suffix, configure, manifest)) tasks.push(withCwd(task))
        }

        const wrapperName = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
        const androidProject = buildSystems.has('gradle') ? readAndroidProject(root, project.root) : null
        if (buildSystems.has('gradle') && (androidProject !== null || project.kind === 'android' || existsSync(join(root, inProject(project.root, wrapperName))))) {
          if (androidProject !== null || project.kind === 'android') {
            // Android installation is device mutation, never a generic installDebug task.
            // Only module-qualified, statically supported targets are listed; the shared
            // planner revalidates every one before managed execution. Candidates are not variants.
            if (androidProject !== null) {
              tasks.push(withCwd({ id: `android:devices${suffix}`.slice(0, 120), label: 'List connected Android devices', argv: ['adb', 'devices', '-l'], commandPreview: 'adb devices -l', source: 'android' }))
              for (const module of androidProject.modules) {
                if (module.model.variantState !== 'static' || module.type === 'unknown') continue
                const scope = androidProject.modules.length === 1 ? '' : `#${module.gradlePath}`
                for (const variant of module.model.variants.slice(0, 24)) {
                  const capitalized = `${variant.charAt(0).toUpperCase()}${variant.slice(1)}`
                  const prefix = module.gradlePath === ':' ? ':' : `${module.gradlePath}:`
                  const idSuffix = `${suffix}${scope}`
                  for (const action of ['assemble', 'test'] as const) {
                    const target = `${prefix}${action === 'assemble' ? `assemble${capitalized}` : `test${capitalized}UnitTest`}`
                    const id = `gradle:${variant === 'debug' ? action === 'assemble' ? 'build' : 'test' : `${action}-${variant}`}${idSuffix}`
                    if (id.length > 120) continue // Never truncate identities into another module's task.
                    tasks.push(withCwd({ id, label: `Gradle ${target} (offline)`, argv: [wrapperName, target], commandPreview: `Verified local Gradle ${target} --offline (preflight required)`, source: 'gradle' }))
                  }
                }
              }
            }
          } else {
            tasks.push(
              withCwd({ id: `gradle:build${suffix}`.slice(0, 120), label: 'Gradle build', argv: [wrapperName, 'build'], commandPreview: `${wrapperName} build`, source: 'gradle' }),
              withCwd({ id: `gradle:test${suffix}`.slice(0, 120), label: 'Gradle test', argv: [wrapperName, 'test'], commandPreview: `${wrapperName} test`, source: 'gradle' })
            )
          }
        }

        if (buildSystems.has('maven')) {
          tasks.push(
            withCwd({ id: `maven:test${suffix}`.slice(0, 120), label: 'Maven test', argv: ['mvn', 'test'], commandPreview: 'mvn test', source: 'maven' }),
            withCwd({ id: `maven:package${suffix}`.slice(0, 120), label: 'Maven package', argv: ['mvn', 'package'], commandPreview: 'mvn package', source: 'maven' })
          )
        }

        if (buildSystems.has('pub')) {
          const flutterProject = readFlutterProject(root, project.root)
          if (flutterProject !== null && flutterProject.kind.startsWith('flutter')) {
            tasks.push(
              withCwd({ id: `flutter:pub${suffix}`.slice(0, 120), label: 'flutter pub get', argv: ['flutter', 'pub', 'get'], commandPreview: 'flutter pub get', source: 'flutter', network: true }),
              withCwd({ id: `flutter:pub-offline${suffix}`.slice(0, 120), label: 'Restore Flutter packages from cache', argv: ['flutter', 'pub', 'get', '--offline'], commandPreview: 'flutter pub get --offline', source: 'flutter' }),
              withCwd({ id: ('flutter:analyze' + suffix).slice(0,120), label: 'Analyze Flutter project', argv: ['flutter','analyze','--no-pub'], commandPreview:'flutter analyze --no-pub', source:'flutter' }),
              withCwd({ id: `flutter:test${suffix}`.slice(0, 120), label: 'flutter test', argv: ['flutter', 'test', '--no-pub'], commandPreview: 'flutter test --no-pub', source: 'flutter' }),
              withCwd({ id: `flutter:build-apk${suffix}`.slice(0, 120), label: 'flutter build apk (debug)', argv: ['flutter', 'build', 'apk', '--debug'], commandPreview: 'flutter build apk --debug', source: 'flutter', network: true })
            )
            const testFiles = flutterProject.dartFiles
              .filter((file) => file.startsWith('test/') && file.toLowerCase().endsWith('_test.dart'))
              .slice(0, 12)
            for (const file of testFiles) {
              const id = `flutter:test-file${suffix}:${file}`
              if (id.length > 120) continue
              tasks.push(withCwd({ id, label: `flutter test ${file}`, argv: ['flutter', 'test', '--no-pub', file], commandPreview: `flutter test --no-pub ${file}`, source: 'flutter' }))
            }
          } else if (flutterProject !== null) {
            tasks.push(
              withCwd({ id: `dart:pub${suffix}`.slice(0, 120), label: 'dart pub get', argv: ['dart', 'pub', 'get'], commandPreview: 'dart pub get', source: 'flutter', network: true }),
              withCwd({ id: ('dart:analyze' + suffix).slice(0,120), label: 'Analyze Dart project', argv:['dart','analyze'], commandPreview:'dart analyze', source:'flutter' }),
              withCwd({ id: `dart:test${suffix}`.slice(0, 120), label: 'dart test', argv: ['dart', 'test'], commandPreview: 'dart test', source: 'flutter' })
            )
            const testFiles = flutterProject.dartFiles
              .filter((file) => file.startsWith('test/') && file.toLowerCase().endsWith('_test.dart'))
              .slice(0, 12)
            for (const file of testFiles) {
              const id = `dart:test-file${suffix}:${file}`
              if (id.length > 120) continue
              tasks.push(withCwd({ id, label: `dart test ${file}`, argv: ['dart', 'test', file], commandPreview: `dart test ${file}`, source: 'flutter' }))
            }
          }
        }
      }
      // Optional publish and inspection tasks cannot displace ordinary builds.
      for (const item of [...publishTasks.values(), ...inspections.values()]) {
        if (tasks.length >= 513) break
        tasks.push(item)
      }
    } catch { /* Detection failure never invents tasks. */ }
    await detectCompilerPlan(root, tasks, notes)
    // A filesystem watcher can start a second scan between a build and its
    // preview request. Return the latest *completed* snapshot in this workspace.
    // An older scan may never overwrite a newer completed scan.
    if (generation > this.#publishedGeneration && root === this.#options.getWorkspaceRoot()) {
      this.#publishedGeneration = generation
      this.#libraryProjects=[...libraryProjects].sort()
      if (tasks.length > 512) notes.push('Showing the first 512 tasks. Open a specific project folder for additional tasks.')
      this.#tasks = tasks.slice(0, 512)
      this.#vscodeTaskEnv = vscodeEnv
      this.#vscodeTaskMeta = vscodeMeta
      this.#taskNotes = notes.slice(0, 50)
      this.#tasksRoot = root
    }
    return this.getState()
  }

  // --- Dependency graph ----------------------------------------------------

  /**
   * Validate the requested task and its full dependency graph BEFORE any child
   * starts. Both refusals are typed and name the exact missing label or cycle.
   */
  #validateGraph(rootTaskId: string, tasks: readonly CodeTask[]): ReadonlyMap<string, CodeTask> {
    const byId = new Map(tasks.map((task) => [task.id, task]))
    const root = byId.get(rootTaskId)
    if (root === undefined) throw new CodeTaskError('E-TASK-UNKNOWN', 'No detected task with that id exists.')
    const visiting = new Set<string>()
    const visited = new Set<string>()
    const stack: string[] = []
    const visit = (id: string): void => {
      if (visiting.has(id)) {
        const index = stack.indexOf(id)
        const cycle = [...stack.slice(index), id]
        throw new CodeTaskError(
          'E-TASK-CYCLE',
          `Task dependency cycle refused before execution: ${cycle.join(' -> ')}.`
        )
      }
      if (visited.has(id)) return
      const task = byId.get(id)
      if (task === undefined) throw new CodeTaskError('E-TASK-UNKNOWN', 'A dependency task no longer exists.')
      visiting.add(id)
      stack.push(id)
      for (const dependency of task.dependsOn ?? []) {
        if (!byId.has(dependency)) {
          throw new CodeTaskError(
            'E-TASK-DEPENDENCY-MISSING',
            `Task "${task.label}" depends on "${dependency}", which was not loaded. Fix or remove that dependency.`
          )
        }
        visit(dependency)
      }
      stack.pop()
      visiting.delete(id)
      visited.add(id)
    }
    visit(rootTaskId)
    return byId
  }

  #diagnosticsFor(taskId: string): readonly CodeTaskDiagnostic[] {
    return this.#taskDiagnostics.filter((entry) => entry.taskId === taskId)
  }

  /** Replace one task's diagnostics and push the new snapshot to the Problems panel. */
  #publishDiagnostics(taskId: string, runId: string | null, output: string, cwd: string): void {
    const meta = this.#vscodeTaskMeta.get(taskId)
    const root = this.#options.getWorkspaceRoot()
    const matcher = meta?.matcher ?? (/^(?:compile-file|development|cmake|dotnet|nuget|msbuild|make|csc):/u.test(taskId) ? 'gcc' : null)
    const parsed = matcher === null || root === null
      ? []
      : parseTaskDiagnostics(output, matcher, taskId, root, cwd)
    this.#taskDiagnostics = [
      ...this.#taskDiagnostics.filter((entry) => entry.taskId !== taskId),
      ...parsed
    ].slice(-500)
    this.#options.onEvent({ type: 'diagnostics', runId, taskId, diagnostics: parsed })
  }

  /**
   * Execute a task and its dependency graph through the SAME managed runner.
   *
   * - `dependsOrder: "sequence"` runs dependencies in declared order; otherwise
   *   they run concurrently and the existing task budget bounds the children.
   * - A failed/stopped prerequisite prevents the dependent task from starting.
   * - A background prerequisite must report its declared readiness marker.
   * - Background processes started for the graph are stopped when it settles.
   */
  async #runGraph(
    rootTaskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    onOutput?: (chunk: string) => void,
    options: CodeTaskRunOptions = {}
  ): Promise<Completion> {
    // Trust is checked BEFORE any manifest read, matching every other runner
    // entry point; detection itself can execute project-derived readers.
    this.#requireLaunchable()
    const root = this.#requireRoot()
    const state = await this.detect()
    if (root !== this.#options.getWorkspaceRoot()) {
      throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'The workspace changed before launch. Detect tasks again.')
    }
    this.#requireTrustedWorkspace()
    if (options.reviewedTask && JSON.stringify(options.reviewedTask) !== JSON.stringify(state.tasks.find(task => task.id === rootTaskId))) {
      throw new CodeTaskError('E-TASK-CHANGED', 'The reviewed task changed. Review the new command before running it.')
    }
    const graph = this.#validateGraph(rootTaskId, state.tasks)
    if (options.reviewedGraph && options.reviewedGraph.some(item => JSON.stringify(graph.get(item.id)) !== JSON.stringify(item))) {
      throw new CodeTaskError('E-TASK-CHANGED', 'A dependency changed since approval. Review the new task graph.')
    }
    if (graph.get(rootTaskId)?.network && !options.allowNetwork) {
      throw new CodeTaskError('E-TASK-NETWORK-CONSENT', 'Approve network access before starting this task and its prerequisites.')
    }
    const started = new Map<string, Promise<GraphNodeResult>>()
    const backgrounds = new Set<string>()
    /** Read through a call so TypeScript does not treat an earlier check as final. */
    const aborted = (): boolean => signal?.aborted === true

    const runNode = (taskId: string): Promise<GraphNodeResult> => {
      const existing = started.get(taskId)
      if (existing !== undefined) return existing
      const promise = (async (): Promise<GraphNodeResult> => {
        const task = graph.get(taskId)
        if (task === undefined) throw new CodeTaskError('E-TASK-UNKNOWN', 'A dependency task no longer exists.')
        if (aborted()) throw new CodeTaskError('E-TASK-ABORTED', 'The run was cancelled before it started.')

        const dependencyIds = task.dependsOn ?? []
        const dependencyResults: GraphNodeResult[] = []
        if (task.dependsOrder === 'sequence') {
          for (const dependency of dependencyIds) {
            const result = await runNode(dependency)
            dependencyResults.push(result)
            if (!result.readiness?.ready && result.completion?.run.state !== 'passed') break
          }
        } else {
          dependencyResults.push(...await Promise.all(dependencyIds.map(async (dependency) => await runNode(dependency))))
        }
        if (aborted()) throw new CodeTaskError('E-TASK-ABORTED', 'The run was cancelled.')
        for (const result of dependencyResults) {
          if (result.readiness?.ready === true) continue
          if (result.completion !== null && result.completion.run.state === 'passed') continue
          const dependencyRun = result.completion?.run
          throw new CodeTaskError(
            'E-TASK-DEPENDENCY-FAILED',
            `Dependency "${result.task.label}" ${dependencyRun === undefined ? 'did not become ready' : `${dependencyRun.state}${dependencyRun.exitCode === null ? '' : ` (exit ${dependencyRun.exitCode})`}`}; "${task.label}" was not started.`
          )
        }

        if (root !== this.#options.getWorkspaceRoot()) {
          throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'Workspace switched during the build. Detect tasks again.')
        }
        if (task.isBackground === true) {
          const marker = this.#vscodeTaskMeta.get(task.id)?.readinessMarker ?? null
          if (marker === null) {
            throw new CodeTaskError(
              'E-TASK-BACKGROUND-READINESS',
              `"${task.label}" is a background task with no supported readiness marker, so dependent work cannot wait for it.`
            )
          }
          const readiness = await this.runUntilReady(
            task.id,
            (output) => output.includes(marker),
            {
              ...(signal === undefined ? {} : { signal }),
              readyTimeoutMs: options.readinessTimeoutMs ?? 45_000,
              reviewedTask: task,
              ...(options.allowShell === true ? { allowShell: true } : {}),
              ...(options.allowNetwork === true ? { allowNetwork: true } : {})
            }
          )
          if (!readiness.ready) {
            throw new CodeTaskError(
              'E-TASK-BACKGROUND-NOT-READY',
              `"${task.label}" ${readiness.state === 'running' ? 'did not become ready before the readiness timeout' : `ended (${readiness.state}) before it became ready`}.`
            )
          }
          // A watch requested DIRECTLY by the user keeps running until Stop.
          // A watch started as a dependency is owned by the graph and cleaned up.
          if (!(taskId === rootTaskId && options.keepRootBackground === true)) {
            backgrounds.add(readiness.runId)
          }
          return { task, completion: null, readiness }
        }

        const completion = await this.#runToCompletion(
          null,
          task.id,
          signal,
          task.id === rootTaskId ? overrides : undefined,
          task.id === rootTaskId ? onOutput : undefined,
          { ...options, reviewedTask: task }
        )
        return { task, completion, readiness: null }
      })()
      started.set(taskId, promise)
      return promise
    }

    try {
      const result = await runNode(rootTaskId)
      if (result.completion !== null) return result.completion
      const readiness = result.readiness
      if (readiness === null) throw new CodeTaskError('E-TASK-UNKNOWN', 'The task produced no run state.')
      return { run: readiness.run, output: readiness.output }
    } finally {
      for (const runId of backgrounds) {
        try { this.stop(runId) } catch { /* already exited */ }
        await this.#waitForRun(runId)
      }
    }
  }

  /** Wait for a run that is already owned by this service (or report its terminal row). */
  async #waitForRun(runId: string): Promise<Completion | null> {
    const live = this.#runs.get(runId)
    if (live !== undefined) return await live.completion
    const finished = this.#finishedRuns.find((entry) => entry.id === runId)
    return finished === undefined ? null : { run: finished, output: '' }
  }

  /** Shell execution is a reviewed command line, never a concatenation of argv. */
  #shellInvocation(command: string): { file: string; args: string[]; verbatim: boolean } {
    if (command.length === 0 || command.length > 4_000 || command.includes('\0')) {
      throw new CodeTaskError('E-TASK-SHELL-INVALID', 'The shell command is empty or invalid.')
    }
    if (process.platform === 'win32') {
      return {
        file: join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'),
        args: ['/d', '/s', '/c', command],
        verbatim: true
      }
    }
    return { file: '/bin/sh', args: ['-c', command], verbatim: false }
  }

  // --- Saved run configurations (E14.1 / E23 `run_configs`) ----------------

  #requireRunConfigStore(): CodeTaskRunConfigStore {
    const store = this.#options.runConfigs
    if (store === undefined) {
      throw new CodeTaskError('E-TASK-CONFIG-UNAVAILABLE', 'Saved run configurations are unavailable in this build.')
    }
    return store
  }

  /**
   * Resolve a human-facing task reference without guessing.
   *
   * Exact ids win. Otherwise a label matches either the display label or a
   * `.vscode` label without its `[tasks.json] ` prefix. Two distinct matches is
   * an ambiguity — the caller must refuse rather than run one of them.
   */
  resolveTaskReference(reference: string): CodeTask | null {
    const trimmed = reference.trim()
    if (trimmed.length === 0) return null
    const byId = this.#tasks.filter((task) => task.id === trimmed)
    if (byId.length === 1) return byId[0] ?? null
    const matches = this.#tasks.filter((task) =>
      task.label === trimmed || task.label === `[tasks.json] ${trimmed}`
    )
    if (matches.length > 1) {
      throw new CodeTaskError(
        'E-TASK-AMBIGUOUS',
        `Task reference "${trimmed}" matches ${matches.length} tasks (${matches.map((task) => task.id).join(', ')}). Use an exact task id.`
      )
    }
    return matches[0] ?? null
  }

  /** Only explicitly saved configurations for the ACTIVE workspace. */
  listRunConfigs(): readonly EnvRunConfig[] {
    const store = this.#options.runConfigs
    const root = this.#options.getWorkspaceRoot()
    if (store === undefined || root === null) return []
    return store.list(ledgerWorkspaceId(root))
  }

  /**
   * Save an explicit configuration.
   *
   * A detected task is only a prefill for the renderer; nothing calls this method from
   * detection, so a manifest never becomes a saved config without the user's Save.
   * Debug configurations are refused because this runner cannot speak DAP; saving one
   * and then "running" it would be a debugger that does not debug.
   */
  saveRunConfig(draft: EnvRunConfigDraft): EnvRunConfig {
    const root = this.#requireRoot()
    this.#requireTrustedWorkspace()
    const store = this.#requireRunConfigStore()
    if (draft.kind === 'debug') {
      throw new CodeTaskError(
        'E-TASK-CONFIG-DEBUG',
        'Debug configurations belong to the debugger. Save this as run, build or test instead.'
      )
    }
    if (draft.envFile !== null) {
      throw new CodeTaskError(
        'E-TASK-CONFIG-ENVFILE',
        'Loading an env file into a run configuration is not implemented yet, so this configuration was not saved.'
      )
    }
    if (this.listRunConfigs().length >= 100) {
      throw new CodeTaskError('E-TASK-CONFIG-LIMIT', 'Delete a saved configuration before saving another (limit 100).')
    }
    const args = [...draft.args]
    if (draft.command.includes('\0') || args.some((arg) => arg.includes('\0'))) {
      throw new CodeTaskError('E-TASK-CONFIG-INVALID', 'A command or argument contains an invalid character.')
    }
    // Surface the Windows npm-shim restriction at save time, not after a failed run.
    shellWrap([draft.command, ...args])
    // A cwd that is outside the workspace or missing is refused now, not after a
    // configuration the user believes is valid has been stored.
    this.#configCwd(root, draft.cwd)
    for (const [key, value] of Object.entries(draft.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        throw new CodeTaskError('E-TASK-CONFIG-INVALID', `"${key}" is not a valid environment variable name.`)
      }
      if (key.toUpperCase() === 'PATH' || key.toUpperCase().startsWith('SXCLAW_TOOL_EXECUTABLE_')) {
        throw new CodeTaskError(
          'E-TASK-CONFIG-PATH',
          'PATH comes from the resolved environment plan; a saved configuration cannot override it.'
        )
      }
      if (sanitiseEnv({ [key]: value })[key] !== value) {
        throw new CodeTaskError('E-TASK-CONFIG-SECRET', `"${key}" looks like provider credentials, so it is not stored in a run configuration.`)
      }
    }
    // E14.1 runtime-role pinning: each pin is validated against a REAL toolchain with a
    // passing probe before it is stored. A pin the runner could not honour is refused
    // here, with the reason, instead of failing a later run.
    const pins = [...(draft.runtimePins ?? [])]
    const seenTools = new Set<string>()
    for (const pin of pins) {
      if (seenTools.has(pin.tool)) {
        throw new CodeTaskError('E-TASK-CONFIG-PIN-INVALID', `Only one runtime can be pinned for ${pin.tool}.`)
      }
      seenTools.add(pin.tool)
      const toolchain = this.#options.toolchainFor?.(pin.toolchainId)
      if (toolchain === undefined) {
        throw new CodeTaskError('E-TASK-CONFIG-PIN-MISSING', `The pinned ${pin.tool} runtime no longer exists, so the configuration was not saved.`)
      }
      if (toolchain.tool !== pin.tool) {
        throw new CodeTaskError('E-TASK-CONFIG-PIN-WRONG-TOOL', `The pinned toolchain is a ${toolchain.tool}, not ${pin.tool}.`)
      }
      if (toolchain.health !== 'healthy' && toolchain.health !== 'outdated') {
        throw new CodeTaskError(
          'E-TASK-CONFIG-PIN-UNVERIFIED',
          `The pinned ${pin.tool} runtime has not passed its probe (${toolchain.health}), so it cannot be pinned. Re-check the environment first.`
        )
      }
    }
    const config: EnvRunConfig = {
      id: randomUUID(),
      workspaceId: ledgerWorkspaceId(root),
      name: draft.name,
      kind: draft.kind,
      command: draft.command,
      args,
      cwd: draft.cwd,
      env: { ...draft.env },
      envFile: null,
      runtime: pins.length === 0 ? {} : { pins },
      preLaunch: null,
      createdAt: Date.now()
    }
    return store.save(config)
  }

  /** Delete one of the ACTIVE workspace's configurations. */
  deleteRunConfig(id: string): void {
    const root = this.#requireRoot()
    const store = this.#requireRunConfigStore()
    const config = store.get(id)
    if (config === undefined) throw new CodeTaskError('E-TASK-CONFIG-UNKNOWN', 'No saved configuration with that id exists.')
    if (config.workspaceId !== ledgerWorkspaceId(root)) {
      throw new CodeTaskError('E-TASK-CONFIG-WORKSPACE', 'That saved configuration belongs to a different workspace.')
    }
    store.delete(id)
  }

  /** Wall-clock cwd for a saved config, confined to the active workspace. */
  #configCwd(root: string, cwd: string | null): string {
    const expanded = (cwd ?? '').replaceAll('${workspaceRoot}', root)
    if (expanded.length === 0) return root
    const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(root, expanded)
    const base = resolve(root)
    if (absolute !== base && !absolute.startsWith(`${base}\\`) && !absolute.startsWith(`${base}/`)) {
      throw new CodeTaskError('E-TASK-CONFIG-OUTSIDE', 'That working directory is outside the workspace.')
    }
    if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
      throw new CodeTaskError('E-TASK-CONFIG-CWD', 'That working directory does not exist.')
    }
    return absolute
  }

  async #startRunConfig(id: string): Promise<RunInternal> {
    const root = this.#requireRoot()
    this.#requireTrustedWorkspace()
    this.#requireLaunchable()
    const store = this.#requireRunConfigStore()
    const config = store.get(id)
    if (config === undefined) throw new CodeTaskError('E-TASK-CONFIG-UNKNOWN', 'No saved configuration with that id exists.')
    if (config.workspaceId !== ledgerWorkspaceId(root)) {
      throw new CodeTaskError('E-TASK-CONFIG-WORKSPACE', 'That saved configuration belongs to a different workspace.')
    }
    if (config.kind === 'debug') {
      throw new CodeTaskError('E-TASK-CONFIG-DEBUG', 'This configuration is a debug configuration; open it in the debugger.')
    }
    if (config.envFile !== null) {
      throw new CodeTaskError('E-TASK-CONFIG-ENVFILE', 'This configuration refers to an env file that cannot be loaded yet.')
    }
    const cwd = this.#configCwd(root, config.cwd)
    // The composer's environment first, the user's explicit variables second, then the
    // credential rule last so a saved config cannot smuggle a provider key to a child.
    const env = sanitiseEnv({ ...this.#childEnv(), ...config.env })
    // E14.1: a pin is a promise about what WILL run. A pin whose toolchain vanished or
    // stopped passing its probe refuses the run instead of silently using another
    // runtime; a healthy pin prepends its executable's directory to the child's PATH
    // (per-process only — never a system change, ER4).
    const parsedRuntime = envRunConfigRuntimeSchema.safeParse(config.runtime)
    if (parsedRuntime.success) {
      const binDirectories: string[] = []
      for (const pin of parsedRuntime.data.pins) {
        const toolchain = this.#options.toolchainFor?.(pin.toolchainId)
        if (toolchain === undefined) {
          throw new CodeTaskError(
            'E-TASK-CONFIG-PIN-STALE',
            `The pinned ${pin.tool} runtime (${pin.toolchainId}) no longer exists. Re-check the environment and update the configuration.`
          )
        }
        if (toolchain.health !== 'healthy' && toolchain.health !== 'outdated') {
          throw new CodeTaskError(
            'E-TASK-CONFIG-PIN-STALE',
            `The pinned ${pin.tool} runtime no longer passes its probe (${toolchain.health}). Re-check the environment before running.`
          )
        }
        const directory = dirname(toolchain.path)
        if (!binDirectories.includes(directory)) binDirectories.push(directory)
      }
      if (binDirectories.length > 0) {
        const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH'
        const existing = env[pathKey] ?? ''
        const delimiter = process.platform === 'win32' ? ';' : ':'
        env[pathKey] = [...binDirectories, ...(existing.length > 0 ? [existing] : [])].join(delimiter)
      }
    }
    return await this.#launch({
      taskId: `runconfig:${config.id}`.slice(0, 120),
      label: config.name.slice(0, 120),
      argv: [config.command, ...config.args],
      cwd,
      env
    })
  }

  #rememberDevelopmentRun(root: string, cwd: string, argv: readonly string[], entry: RunInternal, buildDirectory?: string, configuration?: string): void {
    const row: { workspace: string; cwd: string; argv: readonly string[]; run: CodeTaskRun; buildDirectory?: string; configuration?: string } = { workspace: root, cwd, argv: [...argv], run: entry.run }
    if (buildDirectory !== undefined) row.buildDirectory = buildDirectory
    if (configuration !== undefined) row.configuration = configuration
    this.#developmentRuns.set(entry.run.id, row)
    while (this.#developmentRuns.size > 64) this.#developmentRuns.delete(this.#developmentRuns.keys().next().value!)
    void entry.completion.then((completed) => { row.run = completed.run }, () => undefined)
  }

  latestDevelopmentBuild(cwd: string, buildDirectory: string, configuration: string): CodeTaskRun | null {
    const root = this.#options.getWorkspaceRoot()
    const normalize = (value: string): string => { const absolute = resolve(cwd, value); return process.platform === 'win32' ? absolute.toLowerCase() : absolute }
    const target = normalize(buildDirectory)
    const same = (value: string | undefined): boolean => value !== undefined && normalize(value) === target
    return [...this.#developmentRuns.values()].filter((entry) => {
      if (entry.workspace !== root || normalize(entry.cwd) !== normalize(cwd)) return false
      if (entry.buildDirectory !== undefined) return same(entry.buildDirectory) && entry.configuration === configuration
      // Legacy explicit builds store the directory/config in argv. A preset build has
      // no directory argument and is only matched through the recorded values above.
      const buildIndex = entry.argv.indexOf('--build')
      if (buildIndex < 0 || entry.argv[buildIndex + 1] === '--preset') return false
      const configIndex = entry.argv.indexOf('--config')
      return same(entry.argv[buildIndex + 1]) && (configIndex < 0 || entry.argv[configIndex + 1] === configuration)
    }).sort((a, b) => b.run.startedAt - a.run.startedAt)[0]?.run ?? null
  }

  async runDevelopmentCommand(input: { label: string; argv: readonly string[]; cwd: string; env?: Record<string, string>; buildDirectory?: string; configuration?: string }): Promise<CodeTaskRun> {
    const root = this.#requireRoot()
    this.#requireLaunchable()
    const cwd = this.#configCwd(root, input.cwd)
    const entry = await this.#launch({ taskId: `development:${randomUUID()}`, label: input.label.slice(0, 120), argv: input.argv, cwd, ...(input.env === undefined ? {} : { env: sanitiseEnv(input.env) }) })
    this.#rememberDevelopmentRun(root, cwd, input.argv, entry, input.buildDirectory, input.configuration)
    return entry.run
  }

  async runDevelopmentToCompletion(input: {
    label: string
    argv: readonly string[]
    cwd: string
    env?: Record<string, string>
    buildDirectory?: string
    configuration?: string
    /** Called once with the real run row the moment it has been launched/queued. */
    onStart?: (run: CodeTaskRun) => void
    /** Bounded live output; the same output is also retained on the completion row. */
    onOutput?: (chunk: string) => void
  }): Promise<Completion> {
    this.#requireLaunchable()
    const root = this.#requireRoot()
    const cwd = this.#configCwd(root, input.cwd)
    const entry = await this.#launch({ taskId: `development:${randomUUID()}`, label: input.label.slice(0, 120), argv: input.argv, cwd, ...(input.env === undefined ? {} : { env: sanitiseEnv(input.env) }) })
    this.#rememberDevelopmentRun(root, cwd, input.argv, entry, input.buildDirectory, input.configuration)
    if (input.onOutput !== undefined) {
      entry.onOutput = input.onOutput
      // Output that arrived before the callback was attached is delivered once; the
      // runner does not replay it later, so the consumer sees an exact prefix.
      if (entry.output.length > 0) input.onOutput(entry.output)
    }
    input.onStart?.(entry.run)
    return await entry.completion
  }

  async runRunConfig(id: string): Promise<CodeTaskRun> {
    return (await this.#startRunConfig(id)).run
  }

  #kernel: { dir: string; path: string; entry: RunInternal; python:string } | undefined
  #executing = false
  readonly #kernelCleanup = new Set<Promise<void>>()
  #kernelEpoch = 0
  #notebookInterpreter: {root:string;path:string;python:string} | undefined

  // Environment discovery can reorder PATH during a session. Keep the last
  // working interpreter for this notebook across reset and Run current file.
  // Explicit toolchain selections take precedence. Never cache the task env.
  #notebookLaunch(root:string,path:string) {
    const env=this.#childEnv()
    const previous=this.#notebookInterpreter
    const pinned=env[toolchainExecutableKey('python')]
    const prior=previous?.root===root && previous.path===path && existsSync(previous.python) ? previous.python : undefined
    const python=(pinned?undefined:prior) ?? resolveExecutableOnPath('python',env)
    if(!python || !isAbsolute(python))throw new CodeTaskError('E-NOTEBOOK-PYTHON','Select a Python interpreter with jupyter_client, ipykernel and nbconvert installed.')
    const key=Object.keys(env).find(k=>k.toUpperCase()==='PATH') ?? 'PATH'
    env[key]=dirname(python)+(process.platform==='win32'?';':':')+(env[key] ?? '')
    return {python,env}
  }
  #runningNotebook: { path: string; interrupt: boolean } | undefined

  stopNotebook(): void {
    this.#kernelEpoch++
    const current = this.#kernel
    this.#kernel = undefined
    if (current) this.#requestStop(current.entry,'stopped')
  }

  async notebook(input: CodeNotebookInput, read: (path:string)=>Promise<{hash:string; content:string}>) {
    if (input.action === 'stop') {
      if (!this.#kernel || this.#kernel.path === input.path) this.stopNotebook()
      return {status:'stopped',text:''}
    }
    this.#requireLaunchable()
    if (input.action === 'interrupt') {
      const active = this.#runningNotebook
      if (!active || active.path !== input.path) throw new CodeTaskError('E-NOTEBOOK-IDLE','No active cell to interrupt.')
      active.interrupt = true
      return {status:'interrupting',text:''}
    }
    if (this.#executing) throw new CodeTaskError('E-NOTEBOOK-BUSY','A cell is already running in this window.')
    if (!input.path.toLowerCase().endsWith('.ipynb')) throw new CodeTaskError('E-NOTEBOOK-FILE','Select a Python notebook.')
    if (this.#kernel && this.#kernel.path !== input.path) {
      throw new CodeTaskError('E-NOTEBOOK-ACTIVE','Stop the active notebook kernel in Tasks before switching notebooks.')
    }
    const root = this.#requireRoot()
    const epoch = this.#kernelEpoch
    const verify = () => {
      this.#requireLaunchable()
      if (this.#kernelEpoch !== epoch || this.#requireRoot() !== root) throw new CodeTaskError('E-NOTEBOOK-STOP','The notebook session ended.')
    }
    this.#executing = true
    const running = { path: input.path, interrupt: false }
    this.#runningNotebook = running
    try {
      const file = await read(input.path)
      if (file.hash !== input.hash) throw new CodeTaskError('E-NOTEBOOK-CONFLICT','Reopen the notebook. The saved file changed.')
      const book = JSON.parse(file.content)
      const cell = book?.cells?.[input.index]
      if (book?.nbformat !== 4 || !Array.isArray(book.cells) || cell?.cell_type !== 'code' ||
          (book.metadata?.kernelspec?.language ?? 'python').toLowerCase() !== 'python')
        throw new CodeTaskError('E-NOTEBOOK-CELL','Choose a Python code cell in a version 4 notebook.')
      const source = Array.isArray(cell.source) ? cell.source.join('') : cell.source
      if (typeof source !== 'string' || source.length > 512000) throw new CodeTaskError('E-NOTEBOOK-LIMIT','Choose a code cell under 512,000 characters.')
      verify()
      if (!this.#kernel) {
        const dir = await mkdtemp(join(tmpdir(),'sxclaw-kernel-'))
        try {
          const {python,env}=this.#notebookLaunch(root,input.path)
          const script = join(dir,'driver.py')
          await writeFile(script,notebookDriver,{flag:'wx',mode:0o600})
          verify()
          const entry = await this.#launch({
            taskId:'notebook:'+randomUUID(),label:('Python kernel · '+basename(input.path)).slice(0,120),
            cwd:dirname(resolve(root,input.path)),env,argv:[python,'-u','-I',script],beforeSpawn:async()=>verify()
          })
          const session = {dir,entry,path:input.path,python}
          const cleanup = entry.completion.then(() => {
            if (this.#kernel === session) this.#kernel = undefined
            return rm(dir,{recursive:true,force:true,maxRetries:5})
          }).catch(()=>undefined)
          this.#kernelCleanup.add(cleanup)
          void cleanup.then(() => this.#kernelCleanup.delete(cleanup))
          if (epoch !== this.#kernelEpoch) { this.#requestStop(entry,'stopped'); verify() }
          this.#kernel = session
        } catch (error) {
          await rm(dir,{recursive:true,force:true,maxRetries:5}).catch(()=>undefined)
          throw error
        }
      }
      const session = this.#kernel
      const { dir, entry } = session
      try {
        await unlink(join(dir,'interrupt')).catch(()=>undefined)
        await writeFile(join(dir,'request.tmp'),JSON.stringify(source),{flag:'wx',mode:0o600})
        verify()
        await rename(join(dir,'request.tmp'),join(dir,'request.json'))
        const result = join(dir,'answer.json')
        const limit = Date.now()+300_000
        while (Date.now()<limit) {
          verify()
          if (this.#kernel !== session || !this.#runs.has(entry.run.id)) {
            throw new CodeTaskError('E-NOTEBOOK-EXIT','Python kernel stopped. Check Tasks and install jupyter_client and ipykernel in the selected Python environment.')
          }
          if (running.interrupt && !existsSync(result)) {
            running.interrupt = false
            await writeFile(join(dir,'interrupt'),'',{flag:'wx'}).catch(error => {
              if (error.code !== 'EEXIST') throw error
            })
          }
          if (existsSync(result)) {
            const stats = await lstat(result)
            if (!stats.isFile() || stats.nlink !== 1 || stats.size > 2000000) throw new CodeTaskError('E-NOTEBOOK-OUTPUT','Cell output exceeds the preview limit.')
            const data:unknown = JSON.parse(await readFile(result,'utf8'))
            await unlink(result)
            verify()
            this.#notebookInterpreter={root,path:input.path,python:session.python}
            return data
          }
          await new Promise(resolve=>setTimeout(resolve,100))
        }
        throw new CodeTaskError('E-NOTEBOOK-TIMEOUT','Cell stopped after five minutes. Start a new kernel to retry.')
      } catch (error) {
        if (this.#kernel === session) this.stopNotebook()
        throw error
      }
    } finally { this.#runningNotebook = undefined; this.#executing = false }
  }


  /**
   * "Run current file" (E14.1): the exact file the user is editing, launched through
   * the SAME managed child lifecycle, trust gate, composed environment and bounded
   * output as a detected task. Paths are workspace-relative and re-validated here;
   * an unsupported language is named rather than guessed. Node 24 runs erasable
   * TypeScript directly; JSX/TSX needs a build step and is refused with that reason.
   */
  async runFile(path: string): Promise<CodeTaskRun> {
    const root = this.#requireRoot()
    this.#requireTrustedWorkspace()
    const normalized = path.replace(/\\/gu, '/').replace(/^\.\/+/u, '')
    const absolute = resolve(root, normalized)
    const inside = relative(resolve(root), absolute)
    if (inside.length === 0 || inside.startsWith('..') || isAbsolute(inside)) {
      throw new CodeTaskError('E-TASK-FILE-PATH', 'Only files inside the open workspace can be run.')
    }
    let isFile = false
    try {
      isFile = statSync(absolute).isFile()
    } catch {
      isFile = false
    }
    if (!isFile) throw new CodeTaskError('E-TASK-FILE-MISSING', 'That file no longer exists on disk.')
    const physicalPath = relative(await realpath(root), await realpath(absolute))
    if (physicalPath.startsWith('..') || isAbsolute(physicalPath)) throw new CodeTaskError('E-TASK-FILE-PATH', 'The file resolves outside the open workspace.')
    const verifyWorkspace = () => {
      this.#requireLaunchable()
      if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-TASK-WORKSPACE', 'Workspace changed before launch.')
    }
    verifyWorkspace()
    const extension = extname(absolute).toLowerCase()
    if (extension === '.ipynb') {
      const {python,env}=this.#notebookLaunch(root,normalized)
      const resultFile = `executed-${randomUUID()}.ipynb`
      const entry = await this.#launch({
        taskId: `file:${normalized}`.slice(0, 120),
        label: `Run notebook ${basename(absolute)}`.slice(0, 120),
        env,argv: [python, '-I', '-m', 'nbconvert', '--execute', '--to', 'notebook', '--output', resultFile, '--output-dir', dirname(absolute), absolute],
        cwd: dirname(absolute),
        beforeSpawn: async () => verifyWorkspace()
      })
      return entry.run
    }
    if (['.c', '.cpp', '.cc', '.cxx'].includes(extension)) {
      const env = this.#childEnv()
      const candidates = extension === '.c' ? ['gcc', 'clang'] : ['g++', 'clang++']
      const portable = candidates.map(name => resolveExecutableOnPath(name, env)).find(Boolean)
      const native = portable ? null : await findNativeCompilerEnvironment(env)
      const compiler = portable ?? native?.compiler
      if (!compiler) throw new CodeTaskError('E-TASK-COMPILER-MISSING', 'Install '+candidates.join(' or ')+
        (process.platform==='win32' ? ' or the MSVC x64 C++ workload with a Windows SDK' : '')+' to compile '+basename(absolute)+'.')
      const dir = await mkdtemp(join(tmpdir(), 'sxclaw-native-'))
      const binary = join(dir, process.platform === 'win32' ? 'program.exe' : 'program')
      const cleanup = async () => {
        if (native) await unlink(join(dir,'program.obj')).catch(() => undefined)
        await unlink(binary).catch(() => undefined)
        await rmdir(dir).catch(() => undefined)
      }
      try {
        verifyWorkspace()
        const spec = { cwd: dirname(absolute), env, beforeSpawn: async () => verifyWorkspace() }
        const compile = await this.#launch({ ...spec, ...(native ? {env:native.env,cwd:dir} : {}), taskId: `compile-file:${inside}`.slice(0, 120), label: `Compile ${basename(absolute)}`.slice(0, 120), argv: native
          ? [compiler,'/nologo','/utf-8','/EHsc','/Z7','/FC','/Fo'+join(dir,'program.obj'),'/Fe'+binary,absolute]
          : [compiler, '-g', absolute, '-o', binary] })
        const built = await compile.completion
        if (built.run.state !== 'passed') {
          await cleanup()
          return built.run
        }
        verifyWorkspace()
        const run = await this.#launch({ ...spec, taskId: `file:${inside}`.slice(0, 120), label: `Run ${basename(absolute)}`.slice(0, 120), argv: [binary] })
        void run.completion.then(cleanup)
        return run.run
      } catch (error) {
        await cleanup()
        throw error
      }
    }
    const interpreter = RUN_FILE_INTERPRETERS[extension]
    const argvPrefix = interpreter
    if (argvPrefix === undefined) {
      const label = extension.length === 0 ? 'extensionless files' : `${extension} files`
      throw new CodeTaskError(
        'E-TASK-FILE-UNSUPPORTED',
        `Running ${label} has no single-file runner in SXCLAW (it needs a toolchain such as gcc, dotnet or cargo). Open the Environment surface from the status strip to install or locate one, or use a detected task or the terminal.`
      )
    }
    this.#requireLaunchable()
    const entry = await this.#launch({
      taskId: `file:${inside.replace(/\\/gu, '/')}`.slice(0, 120),
      label: `Run ${basename(absolute)}`.slice(0, 120),
      argv: [...argvPrefix, absolute],
      cwd: dirname(absolute)
    })
    return entry.run
  }

  /** Every entry point passes the same launch gate, including saved configs. */
  #requireLaunchable(): void {
    this.#requireRoot()
    this.#requireTrustedWorkspace()
    if (this.#shuttingDown) throw new CodeTaskError('E-TASK-SHUTDOWN', 'The task service is shutting down.')
  }

  /** Clamped live budget (a corrupt or absent setting can never disable safety). */
  #budget(): { maxConcurrentTasks: number; queueLimit: number } {
    const raw = this.#options.getTaskBudget?.()
    const max = Math.min(Math.max(1, Math.trunc(raw?.maxConcurrentTasks ?? 2)), GLOBAL_TASK_CONCURRENCY_CAP)
    const queue = Math.min(Math.max(0, Math.trunc(raw?.queueLimit ?? 16)), 64)
    return { maxConcurrentTasks: max, queueLimit: queue }
  }

  /**
   * Ordinary (non-leased) children alive. Leased children are subtracted so an
   * active test run cannot make builds look busy, and — the point — cannot let
   * builds borrow the lease's headroom.
   */
  #ordinaryActive(): number {
    let leased = 0
    for (const state of this.#leases) leased += state.active
    return Math.max(0, this.#activeCount - leased)
  }

  /** Total children allowed right now: the saved budget, widened only by live leases. */
  #totalCap(): number {
    let cap = this.#budget().maxConcurrentTasks
    for (const state of this.#leases) cap = Math.max(cap, state.maxConcurrentTasks)
    return Math.min(GLOBAL_TASK_CONCURRENCY_CAP, cap)
  }

  /**
   * Admission decision, evaluated synchronously at launch/promotion time. The caller
   * increments the counters in the same turn, so two launches can never both claim the
   * final slot.
   */
  #admissible(lease: LeaseState | null): boolean {
    if (lease === null) {
      if (this.#ordinaryActive() >= this.#budget().maxConcurrentTasks) return false
    } else {
      if (lease.released) return false
      if (lease.active >= lease.maxConcurrentTasks) return false
    }
    return this.#activeCount < this.#totalCap()
  }

  /** Snapshot for diagnostics/tests: the saved budget and the current total cap. */
  effectiveBudget(): { configured: number; total: number; queueLimit: number; leases: number; active: number } {
    const budget = this.#budget()
    return {
      configured: budget.maxConcurrentTasks,
      total: this.#totalCap(),
      queueLimit: budget.queueLimit,
      leases: this.#leases.size,
      active: this.#activeCount
    }
  }

  /**
   * Reserve a scoped budget for one batch (the test runner uses one per run). The
   * saved settings are untouched; releasing restores the previous effective budget.
   */
  createConcurrencyLease(requested: number): TaskConcurrencyLease {
    const fallback = this.#budget().maxConcurrentTasks
    const numeric = typeof requested === 'number' && Number.isFinite(requested) ? Math.trunc(requested) : fallback
    const max = Math.min(GLOBAL_TASK_CONCURRENCY_CAP, Math.max(1, numeric))
    const state: LeaseState = { maxConcurrentTasks: max, active: 0, released: false }
    this.#leases.add(state)
    return new TaskConcurrencyLease(this, state)
  }

  /** Idempotent; called from the run's `finally` on every path. */
  releaseLease(state: LeaseState): void {
    if (state.released) return
    state.released = true
    this.#leases.delete(state)
    // A queued launch whose owner is gone must never start late. cancelQueued is
    // synchronous and removes the entry, so iterate over a copy.
    for (const next of this.#waiting.filter((candidate) => candidate.lease === state)) {
      next.entry.cancelQueued()
    }
    this.#promoteNext()
  }

  /** Fill freed slots in FIFO order; cancelled and non-admissible entries are skipped. */
  #promoteNext(): void {
    if (this.#shuttingDown) return
    let index = 0
    while (index < this.#waiting.length) {
      const next = this.#waiting[index]
      if (next === undefined) return
      if (!this.#runs.has(next.entry.run.id)) {
        this.#waiting.splice(index, 1)
        continue
      }
      // A lease at its own cap must not hold up unrelated work; scan past it.
      if (!this.#admissible(next.lease) || (next.buildKey !== null && CodeTaskService.#building.has(next.buildKey))) {
        index += 1
        continue
      }
      this.#waiting.splice(index, 1)
      next.start()
    }
  }

  /** Typed Android actions share the SAME lifecycle/queue/output owner as other tasks. */
  async runAndroidToCompletion(
    input: { readonly project: string; readonly module: string; readonly variant: string; readonly action: AndroidGradleAction; readonly allowNetwork?: boolean },
    signal?: AbortSignal,
    onOutput?: (chunk: string) => void
  ): Promise<CodeTaskCompletion> {
    const root = this.#requireRoot()
    this.#requireTrustedWorkspace()
    this.#requireLaunchable()
    if (signal?.aborted) throw new CodeTaskError('E-TASK-ABORTED', 'Android action was cancelled before preflight.')
    const snapshot = this.#childEnv()
    const makePlan = () => planAndroidGradleExecution({ ...input, root, env: snapshot, trusted: this.#options.getWorkspaceTrust?.() === 'trusted' })
    const plan = await makePlan()
    if (!plan.ok) throw new CodeTaskError(plan.blockers[0]?.code ?? 'E-ANDROID-GRADLE', plan.blockers.map((blocker) => blocker.message).join('\n'))
    const beforeSpawn = this.#androidSpawnGuard(root, snapshot, plan, makePlan, signal)
    const entry = await this.#launch({
      taskId: `android:${input.action}:${plan.identity?.gradlePath ?? ''}:${input.variant}`,
      label: `Android ${plan.taskPreview}`, argv: plan.argv, cwd: plan.cwd, env: plan.env, beforeSpawn,
      ...(input.allowNetwork === true ? { defaultTimeoutMs: ANDROID_SYNC_BUILD_TIMEOUT_MS } : {}),
      ...(signal === undefined ? {} : { signal })
    })
    entry.onOutput = onOutput
    return await entry.completion
  }

  #androidSpawnGuard(root: string, environment: Record<string, string>, original: AndroidGradlePlan, replan: () => Promise<AndroidGradlePlan>, signal?: AbortSignal): () => Promise<void> {
    const check = (): void => {
      if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'Workspace changed while Android action waited to launch.')
      this.#requireTrustedWorkspace()
      if (signal?.aborted) throw new CodeTaskError('E-TASK-ABORTED', 'Android action was cancelled before launch.')
      const current = this.#childEnv()
      if (Object.keys({ ...current, ...environment }).some((key) => current[key] !== environment[key])) throw new CodeTaskError('E-ANDROID-ENV-CHANGED', 'Toolchain environment changed while Android action waited to launch; request the action again.')
    }
    return async () => {
      check()
      const current = await replan()
      check()
      if (!current.ok) throw new CodeTaskError(current.blockers[0]?.code ?? 'E-ANDROID-GRADLE', current.blockers.map((blocker) => blocker.message).join('\n'))
      if (JSON.stringify(current.identity) !== JSON.stringify(original.identity) || JSON.stringify(current.argv) !== JSON.stringify(original.argv) || JSON.stringify(current.env) !== JSON.stringify(original.env) || current.cwd !== original.cwd || current.metadataFingerprint !== original.metadataFingerprint) throw new CodeTaskError('E-ANDROID-PLAN-CHANGED', 'Android target/toolchain changed while queued; request the action again.')
    }
  }

  /** All entry points share one lifetime owner, including error/close races. */
  async #start(
    taskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    lease?: LeaseState | null,
    options: CodeTaskRunOptions = {},
    justDetected?: CodeTask
  ): Promise<RunInternal> {
    const root = this.#requireRoot()
    this.#requireTrustedWorkspace()
    if (signal?.aborted === true) throw new CodeTaskError('E-TASK-ABORTED', 'The run was cancelled before it started.')
    // Re-read manifests at execution time, not only after a UI refresh. Never
    // execute a task cached from another workspace or a removed manifest.
    // A foreground command has just been detected in run(), with no async
    // boundary between selecting it and entering #start. Never reuse this
    // result across launches, dependency waits, reviews or background tasks.
    const state = justDetected ? {tasks:[justDetected]} : await this.detect()
    if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'The workspace changed before launch. Detect tasks again.')
    this.#requireTrustedWorkspace()
    if (signal?.aborted) throw new CodeTaskError('E-TASK-ABORTED', 'The run was cancelled before it started.')
    this.#requireLaunchable()
    const task = state.tasks.find((candidate) => candidate.id === taskId)
    if (task === undefined) throw new CodeTaskError('E-TASK-UNKNOWN', 'No detected task with that id exists.')
    if (options.reviewedTask && JSON.stringify(task) !== JSON.stringify(options.reviewedTask)) {
      throw new CodeTaskError('E-TASK-CHANGED', 'The reviewed task changed before launch.')
    }
    if (task.shell === true && options.allowShell !== true) {
      throw new CodeTaskError(
        'E-TASK-SHELL-APPROVAL',
        `"${task.label}" runs a shell command. Review the exact command and approve it before running.`
      )
    }
    if (task.network === true && options.allowNetwork !== true) {
      throw new CodeTaskError(
        'E-TASK-NETWORK-CONSENT',
        `"${task.label}" may contact package registries. Approve network package resolution explicitly before running; no download was started.`
      )
    }
    // A detected task may live in a nested project (monorepo): its cwd is
    // workspace-relative and is confined here, at the single execution boundary.
    let cwd = root
    if (task.cwd !== undefined && task.cwd.length > 0) {
      const absolute = resolve(root, task.cwd)
      const inside = relative(resolve(root), absolute)
      if (inside.startsWith('..') || isAbsolute(inside)) {
        throw new CodeTaskError('E-TASK-CWD', 'That task runs outside the workspace and was refused.')
      }
      cwd = absolute
    }
    // A build profile may add EXPLICIT argv tokens and env values. Tokens stay separate
    // argv elements (never a shell string), and env is merged over the composed
    // environment only for this launch.
    const extraArgs = overrides?.extraArgs ?? []
    const vscodeEnv = this.#vscodeTaskEnv.get(taskId)
    const selectedEnvironment = this.#childEnv()
    const envOverrides = { ...(vscodeEnv ?? {}), ...(overrides?.env ?? {}) }
    for (const key of Object.keys(envOverrides)) {
      if (key.toUpperCase().startsWith('SXCLAW_TOOL_EXECUTABLE_') && envOverrides[key] !== selectedEnvironment[key]) throw new CodeTaskError('E-TASK-TOOLCHAIN-OVERRIDE', 'A build profile cannot change the selected toolchain executable.')
    }
    let env = sanitiseEnv({ ...selectedEnvironment, ...envOverrides })
    if (task.source === 'cmake' && /^cmake:(profile|replay)(?:@|$)/u.test(task.id)) {
      env = nativeProfileEnvironment(env)
    }
    if (task.source === 'go' && /^go:race(?:@|$)/u.test(task.id)) {
      if (extraArgs.length) throw new CodeTaskError('E-GO-RACE-ARGS', 'Run the detected race test without extra arguments.')
      if (process.platform === 'win32' && !env.CC && !resolveExecutableOnPath('gcc', env)) {
        throw new CodeTaskError('E-GO-RACE-CGO','Go race tests on Windows need a compatible C compiler. Select a recent MinGW-w64 GCC toolchain in Project setup and refresh Tasks.')
      }
      env.CGO_ENABLED = '1'
    }
    if (task.id.startsWith('dotnet:watch:')) {
      if (extraArgs.length) throw new CodeTaskError('E-WATCH-ARGS', 'Hot Reload uses the detected project arguments.')
      env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER = '1'
      env.DOTNET_WATCH_SUPPRESS_EMOJIS = '1'
    }
    let argv = [...task.argv, ...extraArgs]
    if (task.source === 'dotnet' && task.id.startsWith('dotnet:publish:')) {
      // NuGet assets can have older or identical timestamps after an upgrade
      // or rollback. Never let the SDK reuse a previous publish directory.
      if (extraArgs.length || !argv.at(-1)?.endsWith('-<run>')) {
        throw new CodeTaskError('E-DOTNET-PUBLISH', 'Use the reviewed Release publish task without extra arguments.')
      }
      argv[argv.length - 1] = argv.at(-1)!.replace('<run>', randomUUID().slice(0, 12))
    }
    if (task.source==='compiler' && task.id.startsWith('compile-file:build') && /[\\/]cl\.exe$/iu.test(task.argv[0]!)) {
      const native=await findNativeCompilerEnvironment(selectedEnvironment)
      if(!native || native.compiler!==task.argv[0]) throw new CodeTaskError('E-TASK-COMPILER-MISSING','MSVC changed. Refresh Tasks or select the C++ workload again.')
      env=sanitiseEnv(native.env)
    }
    let beforeSpawn: (() => Promise<void>) | undefined
    if (/^dotnet:(?:built|trace|counters|designer):/u.test(task.id) && task.source === 'dotnet') {
      if (extraArgs.length) throw new CodeTaskError('E-DOTNET-ARTIFACT','Run the reviewed output without extra arguments.')
      beforeSpawn = async () => {
        this.#requireTrustedWorkspace()
        if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-DOTNET-ARTIFACT','The workspace changed.')
        const projectPath = readdirSync(cwd).filter(file=>/\.csproj$/iu.test(file)).map(file=>relative(root,join(cwd,file)).replace(/\\/gu,'/'))
          .find(path=>task.id.endsWith(':'+createHash('sha256').update(path).digest('hex').slice(0,16)))
        if (!projectPath) throw new CodeTaskError('E-DOTNET-ARTIFACT','Refresh Tasks and rebuild this project.')
        if(task.id.startsWith('dotnet:designer:WinForms:') && task.argv[0]==='sxclaw-framework-preview'){
          if(await frameworkPreview(root,projectPath)!==task.argv.at(-1))
            throw new CodeTaskError('E-DOTNET-ARTIFACT','The .NET Framework form changed. Rebuild Debug before previewing it.')
          return
        }
        const current = await resolveDotnetArtifacts({workspaceRoot:root,project:projectPath,configuration:'Debug',requireExecutable:!task.id.startsWith('dotnet:designer:')})
        if (!current.ok || current.artifact.stale || resolve(root,current.artifact.dll)!==resolve(cwd,task.argv.at(-1)!) ||
          !existsSync(resolve(root,current.artifact.dll).replace(/\.dll$/iu,'.runtimeconfig.json')) ||
          relative(await realpath(cwd),await realpath(resolve(root,current.artifact.dll))).replace(/\\/gu,'/')!==task.argv.at(-1)!.slice(2))
          throw new CodeTaskError('E-DOTNET-ARTIFACT','The Debug output changed or is stale. Build the project and refresh Tasks first.')
      }
    }
    if (task.id.startsWith('dotnet:designer:') && beforeSpawn) {
      await beforeSpawn()
      const host=await prepareCapture(task.id.startsWith('dotnet:designer:WinForms:'))
      try {
        const dll=task.argv.at(-1)!
        const child=await this.#launch({
          taskId,label:task.label,cwd,env,beforeSpawn,
          argv:task.argv[0]==='sxclaw-framework-preview' ? [host.path,dll,task.id] :
            ['dotnet','exec','--runtimeconfig',dll.replace(/\.dll$/iu,'.runtimeconfig.json'),
            '--depsfile',dll.replace(/\.dll$/iu,'.deps.json'),host.path,dll,task.id],
          ...(signal===undefined?{}:{signal}),...(lease==null?{}:{lease})
        })
        void child.completion.then(host.cleanup,host.cleanup)
        return child
      }catch(error){await host.cleanup();throw error}
    }
    if (task.id.startsWith('msbuild:run:') && task.source === 'compiler') {
      if (extraArgs.length) throw new CodeTaskError('E-TASK-MSBUILD', 'This launch uses the output path declared by the project.')
      const query = await this.#launch({ taskId: task.id + ':target', label: 'Locate built executable', argv: task.argv,
        cwd, env, ...(signal ? { signal } : {}), ...(lease ? { lease } : {}) })
      const completed = await query.completion
      this.#requireTrustedWorkspace()
      if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'The workspace changed while locating the executable.')
      const target = completed.output.trim()
      if (completed.run.state !== 'passed' || !isAbsolute(target) || !/\.exe$/iu.test(target) || /[\r\n]/u.test(target)) {
        throw new CodeTaskError('E-TASK-MSBUILD', 'This project has no runnable Debug executable. Choose an application project as the startup target.')
      }
      const resolvedTarget = await realpath(target).catch(() => '')
      const relativeTarget = relative(await realpath(root), resolvedTarget)
      if (!resolvedTarget || relativeTarget.startsWith('..') || isAbsolute(relativeTarget) || !statSync(resolvedTarget).isFile()) {
        throw new CodeTaskError('E-TASK-MSBUILD', 'Build the Debug executable inside this workspace before running it.')
      }
      argv = [resolvedTarget]
    }
    const gradleCommand = /^(?:gradle|gradlew)(?:\.bat|\.cmd)?$/iu.test(basename(task.argv[0] ?? ''))
    if (gradleCommand) {
      if (argv.slice(1).some((arg) => /(?:^|:)(?:install|uninstall|connected)[A-Z]/u.test(arg))) throw new CodeTaskError('E-ANDROID-DEPLOY-GATE', 'Device installation and instrumented tests require the Android device/artifact approval flow; generic Gradle tasks cannot bypass it.')
      const project = readAndroidProject(root, task.cwd ?? '')
      if (project !== null) {
        if (extraArgs.length > 0 || task.shell === true || task.argv.length !== 2) throw new CodeTaskError('E-ANDROID-TASK', 'Android Gradle tasks use the shared typed offline planner; extra arguments and shell overrides are refused.')
        const target = task.argv[1] ?? ''
        const module = project.modules.find((candidate) => target.startsWith(candidate.gradlePath === ':' ? ':' : `${candidate.gradlePath}:`) && !target.slice(candidate.gradlePath === ':' ? 1 : candidate.gradlePath.length + 1).includes(':'))
        const name = module === undefined ? '' : target.slice(module.gradlePath === ':' ? 1 : module.gradlePath.length + 1)
        const match = /^(assemble|test)([A-Z][A-Za-z0-9]*?)(UnitTest)?$/u.exec(name)
        if (module === undefined || match === null || (match[1] === 'test' && match[3] !== 'UnitTest') || (match[1] === 'assemble' && match[3] !== undefined)) throw new CodeTaskError('E-ANDROID-TASK', 'Only module-qualified Android assemble and local JVM test tasks may use this managed action.')
        const variant = module.model.variants.find((candidate) => candidate.charAt(0).toUpperCase() + candidate.slice(1) === match[2])
        if (variant === undefined) throw new CodeTaskError('E-ANDROID-VARIANT', 'The selected Android variant is not a supported static target.')
        const planEnv = env
        const makePlan = () => planAndroidGradleExecution({ root, project: project.path, module: module.path, variant, action: match[1] as AndroidGradleAction, env: planEnv, trusted: this.#options.getWorkspaceTrust?.() === 'trusted' })
        const plan = await makePlan()
        beforeSpawn = this.#androidSpawnGuard(root, selectedEnvironment, plan, makePlan, signal)
        if (!plan.ok) throw new CodeTaskError(plan.blockers[0]?.code ?? 'E-ANDROID-GRADLE', plan.blockers.map((blocker) => blocker.message).join('\n'))
        if (root !== this.#options.getWorkspaceRoot()) throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'The workspace changed during Android preflight.')
        this.#requireTrustedWorkspace()
        if (signal?.aborted) throw new CodeTaskError('E-TASK-ABORTED', 'The run was cancelled during Android preflight.')
        argv = plan.argv; cwd = plan.cwd; env = plan.env
      }
    }
    return await this.#launch({
      taskId,
      label: task.label,
      argv,
      cwd,
      ...(beforeSpawn === undefined ? {} : { beforeSpawn }),
      ...(task.shell === true && task.shellCommand !== undefined ? { shellCommand: task.shellCommand } : {}),
      ...(env === undefined ? {} : { env }),
      ...(signal === undefined ? {} : { signal }),
      ...(lease === undefined || lease === null ? {} : { lease })
    })
  }

  /**
   * The single process owner.
   *
   * Detected tasks and saved configurations differ only in how their argv, cwd and env
   * were established; they must not differ in lifecycle, output bounding, stopping or
   * timeout behaviour. `env` is the already-merged environment for a saved config.
   */
  async #launch(spec: {
    readonly taskId: string
    readonly defaultTimeoutMs?: number
    readonly label: string
    readonly argv: readonly string[]
    readonly cwd: string
    readonly env?: Record<string, string>
    readonly signal?: AbortSignal
    readonly lease?: LeaseState
    readonly shellCommand?: string
    /** Android-only passive revalidation at actual queue promotion, before any spawn. */
    readonly beforeSpawn?: () => Promise<void>
  }): Promise<RunInternal> {
    const launchEnv = { ...(spec.env ?? this.#childEnv()) }
    const requested = spec.argv[0] ?? ''
    const selected = /[/\\]/u.test(requested) ? undefined : launchEnv[toolchainExecutableKey(requested)]
    const launchArgv = selected === undefined ? spec.argv : [selected, ...spec.argv.slice(1)]
    if (/^(?:gradle|gradlew)(?:\.bat|\.cmd)?$/iu.test(basename(launchArgv[0] ?? ''))) {
      if (launchArgv.slice(1).some((arg) => /(?:^|:)(?:install|uninstall|connected)[A-Z]/u.test(arg))) throw new CodeTaskError('E-ANDROID-DEPLOY-GATE', 'Generic Gradle deployment/device tasks are refused; use the verified Android device and artifact flow.')
      const workspace = this.#options.getWorkspaceRoot()
      if (workspace !== null) {
        let directory = resolve(spec.cwd)
        const workspaceDirectory = resolve(workspace)
        while (directory === workspaceDirectory || (!relative(workspaceDirectory, directory).startsWith('..') && !isAbsolute(relative(workspaceDirectory, directory)))) {
          if (readAndroidProject(workspace, relative(workspaceDirectory, directory).split(/[/\\]/u).join('/')) !== null) throw new CodeTaskError('E-ANDROID-TASK', 'Direct Android Gradle commands cannot bypass the shared offline planner; use a typed Android build/test action.')
          if (directory === workspaceDirectory) break
          directory = dirname(directory)
        }
      }
    }
    const flutter = requested === 'flutter'
      ? flutterInvocation(selected ?? requested, launchArgv.slice(1), launchEnv) : null
    const wrapped = spec.shellCommand === undefined
      ? shellWrap(flutter ? [flutter.file, ...flutter.args] : launchArgv)
      : this.#shellInvocation(spec.shellCommand)
    const taskJob = windowsTaskJobPath()
    if (process.platform === 'win32' && taskJob === null) {
      throw new CodeTaskError('E-TASK-JOB-MISSING', 'The Windows task owner is missing. Rebuild the application before running tasks; no process was started.')
    }
    const lease = spec.lease ?? null
    if (lease !== null && lease.released) {
      throw new CodeTaskError('E-TASK-LEASE-RELEASED', 'The test run that owns this suite has already finished, so nothing was started.')
    }
    const budget = this.#budget()
    // Admission is decided synchronously here and the counters move in the same turn
    // (`startProcess`), so a budget change or lease release can never interleave
    // between "there is a free slot" and "the child was spawned".
    const owner = this.#requireRoot()
    const managedBuild = spec.shellCommand === undefined &&
      /^(?:dotnet|msbuild)(?:\.exe)?$/iu.test(basename(requested)) &&
      (/^msbuild/iu.test(basename(requested)) || /^(?:build|restore|publish|clean|msbuild)$/iu.test(spec.argv[1] ?? ''))
    const canonical = managedBuild ? realpathSync.native(owner) : null
    const buildKey = process.platform === 'win32' && canonical ? canonical.toLowerCase() : canonical
    const willQueue = !this.#admissible(lease) || (buildKey !== null && CodeTaskService.#building.has(buildKey))
    const promote = () => this.#promoteNext()
    const unsubscribe = () => {
      if (buildKey === null) return
      const listeners = CodeTaskService.#buildWaiters.get(buildKey)
      listeners?.delete(promote)
      if (!listeners?.size) CodeTaskService.#buildWaiters.delete(buildKey)
    }
    // A full queue is refused BEFORE a row is created: no phantom run, no spawn.
    if (willQueue && this.#waiting.length >= budget.queueLimit) {
      throw new CodeTaskError(
        'E-TASK-QUEUE-FULL',
        `The task queue is full (${budget.queueLimit} waiting, ${budget.maxConcurrentTasks} running). Wait for a running task to finish or raise the limits in Settings → Code → Tasks.`
      )
    }
    // A queued run keeps the existing `queued` state until a slot frees; `lenient`
    // internal fields below stay scoped to one launch.
    const run: CodeTaskRun = { id: randomUUID(), taskId: spec.taskId, label: spec.label, state: willQueue ? 'queued' : 'running', exitCode: null, startedAt: Date.now(), durationMs: null }
    let elapsedStart = performance.now()
    let resolveCompletion!: (result: Completion) => void
    const completion = new Promise<Completion>((resolve) => { resolveCompletion = resolve })
    const entry: RunInternal = { run, child: undefined, reason: undefined, missingTool: undefined, output: '', completion, terminate: () => undefined, onOutput: undefined, cancelQueued: () => undefined }
    let closed = false
    let exitCode: number | null = null
    let settled = false
    let terminating: Promise<void> | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    /** True only once this run actually occupied a concurrency slot. */
    let counted = false
    let preflighting = false
    const onAbort = (): void => this.#requestStop(entry, 'cancelled')
    /** Shared terminal bookkeeping for spawned AND queued-cancelled runs. */
    const finishTerminal = (reason: Reason): void => {
      if (settled) return
      settled = true
      unsubscribe()
      clearTimeout(timeout)
      spec.signal?.removeEventListener('abort', onAbort)
      entry.onOutput = undefined
      const stopped = reason === 'stopped' || reason === 'cancelled' || reason === 'shutdown'
      const finished: CodeTaskRun = {
        ...entry.run, state: stopped ? 'stopped' : reason === 'exit' && exitCode === 0 ? 'passed' : 'failed',
        reason,
        exitCode: reason === 'spawn-error' ? null : exitCode,
        durationMs: Math.floor(performance.now() - elapsedStart),
        ...(entry.missingTool === undefined ? {} : { missingTool: entry.missingTool })
      }
      entry.run = finished
      this.#runs.delete(entry.run.id)
      this.#finishedRuns.unshift(finished)
      this.#finishedRuns.length = Math.min(this.#finishedRuns.length, MAX_RUNS_KEPT)
      this.#options.onEvent({ type: 'run', run: finished })
      this.#publishDiagnostics(finished.taskId, finished.id, entry.output, spec.cwd)
      resolveCompletion({ run: finished, output: entry.output })
      if (counted) {
        counted = false
        this.#activeCount = Math.max(0, this.#activeCount - 1)
        if (lease !== null) lease.active = Math.max(0, lease.active - 1)
        if (buildKey !== null) {
          CodeTaskService.#building.delete(buildKey)
          for (const wake of CodeTaskService.#buildWaiters.get(buildKey) ?? []) queueMicrotask(wake)
        }
        this.#promoteNext()
      }
    }
    entry.cancelQueued = (): void => {
      const index = this.#waiting.findIndex((candidate) => candidate.entry === entry)
      if (index === -1) return
      this.#waiting.splice(index, 1)
      finishTerminal('cancelled')
    }
    const finish = (): void => {
      if (!closed || terminating !== undefined) return
      const hint = entry.reason === undefined ? dotnetRuntimeHint(spec.taskId, exitCode, entry.output) : undefined
      if (hint) {
        this.#pushOutput(entry.run.id, 'stderr', Buffer.from(hint))
        entry.output = (entry.output + hint).slice(-OUTPUT_TOTAL_CAP)
        entry.onOutput?.(hint)
      }
      // One bounded retry when a build's linker output was momentarily locked
      // (LNK1168). Same command, same run row, explicit notice in the output;
      // never for Run tasks, never twice, never after Stop/timeout/shutdown.
      if (
        entry.reason === undefined &&
        exitCode !== null && exitCode !== 0 &&
        spec.taskId.startsWith('development:') &&
        /^(?:build|rebuild)\b/i.test(spec.label) &&
        entry.lockRetried !== true &&
        !spec.signal?.aborted &&
        !this.#shuttingDown &&
        LINKER_LOCK_PATTERN.test(entry.output)
      ) {
        entry.lockRetried = true
        closed = false
        exitCode = null
        const notice = 'The linker could not write its output file (LNK1168 — it was briefly locked, often by antivirus scanning the fresh binary). Retrying the same build once.\n'
        this.#pushOutput(entry.run.id, 'stderr', Buffer.from(notice))
        entry.output = (entry.output + notice).slice(-OUTPUT_TOTAL_CAP)
        entry.onOutput?.(notice)
        const startedAt = entry.run.startedAt
        clearTimeout(timeout)
        setTimeout(() => {
          if (settled || this.#shuttingDown || spec.signal?.aborted) { finish(); return }
          startProcess()
          entry.run = { ...entry.run, startedAt }
        }, LINKER_LOCK_RETRY_DELAY_MS).unref?.()
        return
      }
      finishTerminal(entry.reason ?? 'exit')
    }
    entry.terminate = (): void => {
      if (preflighting && !settled) { finishTerminal(entry.reason ?? 'cancelled'); return }
      if (settled || terminating !== undefined || entry.child?.pid === undefined) return
      if (taskJob !== null) {
        // EOF requests TerminateJobObject on the launcher-owned job. Descendants
        // inherit job membership even when they spawn during cancellation.
        entry.child.stdin?.end()
        return
      }
      // Await both tree-kill and close; issuing taskkill is not an exit event.
      terminating = terminateProcessTree(entry.child.pid).catch(() => {
        // Keep tracking a living process. A subsequent Stop can retry. Never
        // manufacture a terminal event merely because termination was tried.
        this.#pushOutput(run.id, 'stderr', Buffer.from('Process termination could not be confirmed. Retry Stop if the task remains running.\n'))
      }).finally(() => { terminating = undefined; finish() })
    }
    this.#runs.set(entry.run.id, entry)
    const startProcess = (): void => {
      if (settled || this.#shuttingDown) return
      if (!counted) {
        unsubscribe()
        if (buildKey !== null) {
          try {
            this.#requireLaunchable()
            if (this.#options.getWorkspaceRoot() !== owner || realpathSync.native(owner) !== canonical) {
              finishTerminal('cancelled')
              return
            }
          } catch { finishTerminal('cancelled'); return }
          CodeTaskService.#building.add(buildKey)
        }
        counted = true
        this.#activeCount += 1
        if (lease !== null) lease.active += 1
        if (spec.beforeSpawn !== undefined) {
          preflighting = true
          void spec.beforeSpawn().then(() => {
            preflighting = false
            if (settled) return
            if (this.#shuttingDown || spec.signal?.aborted) { finishTerminal('cancelled'); return }
            startProcess()
          }).catch((error: unknown) => {
            preflighting = false
            if (settled) return
            entry.reason = 'spawn-error'
            const text = error instanceof CodeTaskError ? `${error.code}: ${error.message}` : 'Android pre-spawn verification failed.'
            entry.output = text.slice(-OUTPUT_TOTAL_CAP)
            this.#pushOutput(run.id, 'stderr', Buffer.from(`${text}\n`))
            finishTerminal('spawn-error')
          })
          return
        }
      }
      if (!entry.lockRetried) elapsedStart = performance.now()
      entry.run = { ...entry.run, state: 'running', startedAt: Date.now() }
      // A new run invalidates that task's previous diagnostics immediately; a
      // stale error must never sit in Problems while the replacement is running.
      this.#publishDiagnostics(spec.taskId, entry.run.id, '', spec.cwd)
      const env = launchEnv
      // Pre-flight: a bare executable that is not on PATH fails with a NAMED refusal
      // instead of a generic spawn error, so a missing compiled toolchain is honest.
      if (spec.shellCommand === undefined && !/[/\\]/u.test(wrapped.file) && resolveExecutableOnPath(wrapped.file, env) === null) {
        entry.reason = 'spawn-error'
        entry.missingTool = wrapped.file
        entry.output = (entry.output + `${wrapped.file} was not found on PATH.`).slice(-OUTPUT_TOTAL_CAP)
        this.#pushOutput(run.id, 'stderr', Buffer.from(`${wrapped.file} was not found on PATH.\n`))
        closed = true
        this.#options.onEvent({ type: 'run', run: entry.run })
        finish()
        return
      }
      let child: ChildProcess
      try {
        const verbatim = 'verbatim' in wrapped && wrapped.verbatim === true
        const executable = taskJob === null ? wrapped.file : resolveExecutableOnPath(wrapped.file, env)
        if (executable === null) throw new Error('Task executable is unavailable')
        child = spawn(taskJob ?? wrapped.file, taskJob === null ? wrapped.args : [verbatim ? '--verbatim' : '--argv', executable, ...wrapped.args], {
          cwd: spec.cwd, env,
          windowsHide: true,
          detached: process.platform !== 'win32',
          windowsVerbatimArguments: taskJob === null && verbatim,
          stdio: [taskJob === null ? 'ignore' : 'pipe', 'pipe', 'pipe']
        })
      } catch {
        // Synchronous spawn failures are projected through the same lifecycle.
        entry.reason = 'spawn-error'
        closed = true
        this.#options.onEvent({ type: 'run', run: entry.run })
        finish()
        return
      }
      entry.child = child
      child.stdin?.on('error', () => undefined)
      child.once('error', () => {
        entry.reason = 'spawn-error'
        // OS messages can contain commands/paths. The reason is safe metadata.
      })
      child.once('close', (code) => { closed = true; exitCode = code; finish() })
      // On POSIX the group may outlive its leader and hold inherited pipes.
      child.once('exit', () => { if (process.platform !== 'win32') entry.terminate() })
      const output = (stream: 'stdout' | 'stderr', chunk: Buffer): void => {
        const text = chunk.toString('utf8')
        entry.output = (entry.output + text).slice(-OUTPUT_TOTAL_CAP)
        this.#pushOutput(entry.run.id, stream, chunk)
        entry.onOutput?.(text)
      }
      child.stdout?.on('data', (chunk: Buffer) => output('stdout', chunk))
      child.stderr?.on('data', (chunk: Buffer) => output('stderr', chunk))
      const timeoutMs = this.#options.runTimeoutMs ?? spec.defaultTimeoutMs ??
        (spec.taskId.startsWith('dotnet:watch:') ? 4 * 60 * 60 * 1000 : DEFAULT_RUN_TIMEOUT_MS)
      timeout = setTimeout(() => this.#requestStop(entry, 'timeout'), timeoutMs)
      timeout.unref?.()
      this.#options.onEvent({ type: 'run', run: entry.run })
      if (spec.signal?.aborted) onAbort()
    }

    if (willQueue) {
      if (buildKey !== null) {
        const listeners = CodeTaskService.#buildWaiters.get(buildKey) ?? new Set<() => void>()
        listeners.add(promote)
        CodeTaskService.#buildWaiters.set(buildKey, listeners)
      }
      this.#waiting.push({ entry, lease, buildKey, start: startProcess })
      this.#options.onEvent({ type: 'run', run: entry.run })
    } else {
      startProcess()
    }
    spec.signal?.addEventListener('abort', onAbort, { once: true })
    if (spec.signal?.aborted) onAbort()
    return entry
  }

  #requestStop(entry: RunInternal, reason: Reason): void {
    if (!this.#runs.has(entry.run.id)) return
    if (entry.child === undefined && this.#waiting.some((candidate) => candidate.entry === entry)) {
      // Queued: never spawn. The row ends `stopped` with the user's reason.
      entry.cancelQueued()
      return
    }
    entry.reason ??= reason
    entry.terminate()
  }

  async run(taskId: string, options: CodeTaskRunOptions = {}): Promise<CodeTaskRun> {
    // Preserve the launch API's semantics: a simple foreground task returns its
    // RUNNING row immediately. A graph (dependencies or a background root) must
    // resolve prerequisites first, then returns once the root has started/ready.
    this.#requireLaunchable()
    const root = this.#requireRoot()
    const state = await this.detect()
    if (root !== this.#options.getWorkspaceRoot()) {
      throw new CodeTaskError('E-TASK-WORKSPACE-CHANGED', 'The workspace changed before launch. Detect tasks again.')
    }
    this.#requireTrustedWorkspace()
    const task = state.tasks.find((candidate) => candidate.id === taskId)
    if (task === undefined) throw new CodeTaskError('E-TASK-UNKNOWN', 'No detected task with that id exists.')
    if ((task.dependsOn?.length ?? 0) === 0 && task.isBackground !== true) {
      // Neither path has waited for another task or an approval. Reuse only
      // the fresh detection made above. The next run always reads disk again.
      const direct = (task.source === 'dotnet' && task.argv[0] === 'dotnet' && task.argv[1] === 'build') ||
        (task.source === 'package.json' && task.argv[0] === 'npm' && task.argv[1] === 'run')
      return (await this.#start(taskId, undefined, undefined, null, options,
        direct && !task.shell && !task.network ? task : undefined)).run
    }
    return (await this.#runGraph(taskId, undefined, undefined, undefined, {
      ...options,
      keepRootBackground: task.isBackground === true
    })).run
  }

  async runToCompletion(
    taskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    onOutput?: (chunk: string) => void,
    options: CodeTaskRunOptions = {}
  ): Promise<Completion> {
    return await this.#runGraph(taskId, signal, overrides, onOutput, options)
  }

  /** One suite of a test run: admitted against ITS lease, not the saved budget. */
  async runToCompletionInLease(
    lease: LeaseState,
    taskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    onOutput?: (chunk: string) => void
  ): Promise<Completion> {
    if (lease.released) {
      throw new CodeTaskError('E-TASK-LEASE-RELEASED', 'The test run that owns this suite has already finished, so nothing was started.')
    }
    return await this.#runToCompletion(lease, taskId, signal, overrides, onOutput)
  }

  async #runToCompletion(
    lease: LeaseState | null,
    taskId: string,
    signal?: AbortSignal,
    overrides?: CodeTaskOverrides,
    onOutput?: (chunk: string) => void,
    options: CodeTaskRunOptions = {}
  ): Promise<Completion> {
    const entry = await this.#start(taskId, signal, overrides, lease, options)
    if (onOutput !== undefined) {
      entry.onOutput = onOutput
      // The entry's dispose below happens by clearing the callback after completion.
    }
    try {
      return await entry.completion
    } finally {
      entry.onOutput = undefined
    }
  }

  /** Readiness resolves without relinquishing ownership. Abort and the hard
   * run timeout remain attached until exit, even after readiness was returned.
   * A readiness timeout terminates the tree and reports its actual final state. */
  async runUntilReady(taskId: string, ready: (output: string) => boolean,
    options: { signal?: AbortSignal; reviewedTask?: CodeTask; readyTimeoutMs?: number; allowShell?: boolean; allowNetwork?: boolean } = {}): Promise<Readiness> {
    const entry = await this.#start(taskId, options.signal, undefined, undefined, {
      ...(options.reviewedTask ? {reviewedTask: options.reviewedTask} : {}),
      ...(options.allowShell === undefined ? {} : { allowShell: options.allowShell }),
      ...(options.allowNetwork === undefined ? {} : { allowNetwork: options.allowNetwork })
    })
    return await new Promise<Readiness>((resolve) => {
      let settled = false
      const finish = (run: CodeTaskRun, isReady: boolean): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        entry.onOutput = undefined
        resolve({ runId: run.id, run, state: run.state, output: entry.output, ready: isReady })
      }
      const timer = setTimeout(() => this.#requestStop(entry, 'readiness-timeout'), options.readyTimeoutMs ?? 45_000)
      timer.unref?.()
      entry.onOutput = (_chunk: string): void => {
        if (entry.reason !== undefined || entry.run.state !== 'running') return
        try { if (ready(entry.output)) finish(entry.run, true) } catch {
          this.#requestStop(entry, 'readiness-error')
        }
      }
      void entry.completion.then(({ run }) => finish(run, false))
      if (entry.output.length > 0) entry.onOutput(entry.output)
    })
  }

  /** A stop request is synchronous; the single terminal event follows OS close. */
  stop(runId: string): void {
    const entry = this.#runs.get(runId)
    if (entry === undefined) throw new CodeTaskError('E-TASK-NOT-RUNNING', 'That run already finished (or never existed).')
    this.#requestStop(entry, 'stopped')
  }

  #pushOutput(runId: string, stream: 'stdout' | 'stderr', chunk: Buffer): void {
    const text = chunk.toString('utf8')
    for (let offset = 0; offset < text.length; offset += OUTPUT_CHUNK_CAP) {
      this.#options.onEvent({ type: 'output', runId, stream, chunk: text.slice(offset, offset + OUTPUT_CHUNK_CAP) })
    }
  }

  /** Backward compatible for fire-and-forget owners; awaitable for orderly quit. */
  async shutdown(): Promise<void> {
    this.#shuttingDown = true
    this.#controlEpoch++
    this.#control?.close()
    this.#kernelEpoch++
    const entries = [...this.#runs.values()]
    for (const entry of entries) this.#requestStop(entry, 'shutdown')
    await Promise.all(entries.map((entry) => entry.completion))
    await Promise.all(this.#kernelCleanup)
  }
}
