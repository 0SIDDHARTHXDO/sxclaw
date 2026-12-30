import { watchScalar } from './managed-watch'
import { SecretRedactor } from '@openassist/sentinel'
import { prepareJit, type PortableJit } from './portable-jit'
import { prepareMixedAdapter } from './mixed-debug'
/**
 * IDE service (Phase 8): language-server and debug-adapter sessions.
 *
 * Three rules shape this file.
 *
 *  1. **A failed session is a reported failure, never an empty one.** If the
 *     server binary is missing, `openSession` throws `IDE_SERVER_MISSING` with
 *     the install command. It does not return a session that reports "0
 *     diagnostics", because that reads as a clean file rather than as an
 *     absent tool.
 *
 *  2. **Paths are confined to the workspace.** Every file path from the
 *     renderer is resolved and checked against the workspace root before a
 *     server is told to read it. A language server reads whatever it is
 *     pointed at, so an unconfined path here would be an arbitrary-file-read
 *     primitive reachable from the least-privileged process in the app.
 *
 *  3. **Processes are owned and reaped.** Every spawned child is tracked and
 *     killed on shutdown, so quitting the app cannot leave orphaned language
 *     servers holding ports and file handles.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { analyzeProject } from './refactor-client'
import { localFixes, signatureHelp } from './editor-help'
import { createHash, randomUUID } from 'node:crypto'
/** Normalized completion items (pure, bounded). */
import { normalizeCompletion } from './lsp-completion'
/** WorkspaceEdit normalization/application (pure; no disk access). */
import {
  applyTextEdits,
  firstChangedLinePreview,
  normalizeWorkspaceEdit,
  WorkspaceEditError
} from './lsp-workspace-edit'
import { sanitiseEnv } from './process-utils'
import { netcoredbgLaunchConfig } from './dotnet-debug'
import { nativeLaunchConfig } from './native-debug'
import { normalizeDapBreakpointGroups, normalizeDapSourceBreakpoints } from './debug-breakpoints'
import { configureNativeDap } from './native-dap-handshake'
import { windowsTaskJobPath } from './windows-task-job'
import { startJvmDebugAdapter, jvmSourceLaunch } from './jvm-debug-adapter'
import { readJdkRelease } from './android-toolchain'
import { spawnTool } from './android-process'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { probeNativeAdapter } from './native-adapter-probe'
import { validateNativeDebugTarget } from './native-debug-validation'
import type { LspLaunchConfiguration } from './cpp-intelligence'
import { watch, type FSWatcher } from 'node:fs'
import { commandSpec, AndroidToolError } from './android-process'
import { FLUTTER_ADAPTER_ID, FLUTTER_ADAPTER_DAP_ID, flutterCustomRequest, flutterLaunchConfig, type FlutterCustomCommand } from './flutter-debug'
import { stdioDapTransport } from './stdio-dap'
import { isWindowsShim, nodeShimSpawn, resolveNodeShim } from './windows-shim'
import { MAX_IDE_LOCATIONS, MAX_IDE_RENAME_FILES } from '@openassist/shared-contracts'
import { commitRename, RenameFailure, sourceHash } from './rename-transaction'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { type Dirent, readFile as readSource, statSync } from 'node:fs'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DapClient,
  LspClient,
  LspQueryError,
  NodeInspectorAdapter,
  dapServersFor,
  fileUriToPath,
  findServerSpec,
  languageIdForPath,
  lspServersFor,
  pathToFileUri,
  probeIdeServers,
  resolveExecutable,
  type DapTransport,
  type IdeServerSpec,
  type LspTransport
} from '@openassist/computer-use'
import type {
  DapAttachInput,
  DapCapabilities as DapSessionCapabilities,
  DapControl,
  DapEvaluateData,
  DapEvaluateInput,
  DapFrameInput,
  DapLaunchInput,
  DapOutput,
  DapSession,
  DapSessionState,
  DapSetBreakpointsInput,
  DapSourceBreakpoint,
  EnvLanguageService,
  EnvLanguageServiceState,
  IdeCancelQueryInput,
  IdeCompletionData,
  IdeCompletionInput,
  IdeDiagnostic,
  IdeDocumentChangeInput,
  IdeEvent,
  IdeOpenSessionInput,
  IdePosition,
  IdeQueryData,
  ProjectRefactorInput,
  IdeRenameInput,
  IdeRenamePreview,
  IdeServer,
  IdeServers,
  IdeSession,
  IdeSessionId,
  IdeSessionState
} from '@openassist/shared-contracts'

/** A structured failure the IPC layer turns into an `ok: false` result. */
export class IdeServiceError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'IdeServiceError'
    this.code = code
  }
}

export interface IdeServiceOptions {
  readonly noteSelfWrites?: (paths: string[]) => void
  readonly getWorkspaceRoot: () => string | null
  readonly onEvent: (event: IdeEvent) => void
  /**
   * E23 destination for the `lsp_instances` / `dap_adapters` rows. Optional so the
   * service stays usable without a database; when supplied, every real lifecycle
   * transition is recorded and stale rows are reconciled on construction.
   */
  readonly languageServices?: IdeLanguageServiceRecorder
  /** Maps a resolved server executable to a tracked toolchain id, or null. */
  readonly toolchainIdForPath?: (executablePath: string) => string | null
  /** A recording failure must never break an IDE session; the caller can log it. */
  readonly onRecordError?: (error: unknown) => void
  /**
   * The composed environment for the current workspace, from the Environment Service.
   *
   * E2's main rule names the language server explicitly, and there are TWO places it
   * matters here:
   *
   *   1. RESOLUTION - a server must be found on the same PATH the process will run with.
   *      Resolving against `process.env` while spawning with the composed env would let
   *      the UI report "installed" and the launch then fail to find the executable.
   *   2. SPAWN - the server itself must run against the workspace's resolved runtime, so
   *      a pyright started for a 3.12 project sees 3.12.
   *
   * Without it, both fall back to the inherited environment (the previous behaviour).
   */
  readonly getChildEnv?: () => Record<string, string> | undefined
  readonly configureLsp?: (input: { workspaceRoot: string; sourcePath: string; serverId: string; executable: string; environment: Readonly<Record<string, string>> }) => Promise<LspLaunchConfiguration | null>
  /**
   * The workspace's trust verdict, the same one the task runner, linter and
   * formatter obey.
   *
   * A language server is WORSE than a build task in this respect: the resolver
   * prefers `<workspace>/node_modules/.bin`, so an untrusted folder can supply
   * the executable that this service would spawn. Refusing in an untrusted
   * workspace is the only defensible rule, and it is reported as a typed error
   * rather than a silently absent session.
   */
  readonly getWorkspaceTrust?: () => 'trusted' | 'untrusted'
}

/** The E23 tables this service records into. */
export type IdeLanguageServiceKind = 'lsp' | 'dap'

export interface IdeLanguageServiceRecorder {
  get(kind: IdeLanguageServiceKind, language: string): EnvLanguageService | undefined
  list(kind: IdeLanguageServiceKind): readonly EnvLanguageService[]
  save(kind: IdeLanguageServiceKind, service: EnvLanguageService): void
}

/**
 * The advertised capabilities as plain JSON data.
 *
 * Only what the server actually sent after `initialize` is stored. A malformed or
 * unserialisable value becomes `{}`, which means "no advertised features", never a
 * guessed feature set.
 */
export const advertisedCapabilities = (value: unknown): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  try {
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>
  } catch {
    return {}
  }
}

export interface ValidatedInspectorEndpoint {
  readonly port: number | null
  readonly url: string | null
  /** `host:port`, used to refuse a second attach to the same target. */
  readonly label: string
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0:0:0:0:0:0:0:1'])

/**
 * Validate an attach endpoint WITHOUT touching the network.
 *
 * Only loopback is accepted; credentials, non-ws schemes and a missing port are
 * refused with a message the user can act on. The adapter repeats the check and
 * additionally verifies the target identifies itself as Node.
 */
export function validateInspectorEndpoint(input: { readonly port: number | null; readonly url: string | null }): ValidatedInspectorEndpoint {
  if ((input.port === null) === (input.url === null)) {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'Attach needs exactly one of a port or a WebSocket URL.')
  }
  if (input.port !== null) {
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65_535) {
      throw new IdeServiceError('DAP_ATTACH_INVALID', 'The inspector port must be an integer between 1 and 65535.')
    }
    return { port: input.port, url: null, label: `127.0.0.1:${input.port}` }
  }
  let parsed: URL
  try {
    parsed = new URL(input.url as string)
  } catch {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'The inspector WebSocket URL is not valid.')
  }
  if (parsed.protocol !== 'ws:') {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'Only a ws:// inspector endpoint can be attached.')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'Credentials in an inspector URL are not accepted.')
  }
  const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'Only a loopback inspector endpoint (127.0.0.1, localhost or ::1) can be attached.')
  }
  const port = Number(parsed.port)
  if (parsed.port === '' || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'The inspector URL needs an explicit port.')
  }
  if (parsed.pathname.length <= 1) {
    throw new IdeServiceError('DAP_ATTACH_INVALID', 'Use the full WebSocket URL from the inspector (it includes a target id), or enter the port instead.')
  }
  return { port: null, url: parsed.toString(), label: `${host}:${port}` }
}

/** `host:port` of a stored endpoint URL, for duplicate-attach detection. */
export function sessionEndpointLabel(endpoint: string): string {
  try {
    const parsed = new URL(endpoint)
    return `${parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()}:${parsed.port}`
  } catch {
    return endpoint
  }
}

/** LSP session state projected onto E23's six-state vocabulary. */
export const lspRecorderState = (state: IdeSessionState): EnvLanguageServiceState => {
  if (state === 'ready') return 'ready'
  if (state === 'starting') return 'starting'
  if (state === 'failed') return 'error'
  return 'stopped'
}

/**
 * DAP session state projected onto E23's vocabulary.
 *
 * `launching` is still a start, `running` and a breakpoint `stopped` mean the adapter
 * is live, and `exited`/`disconnected` are terminal. The adapter's own `failed` is the
 * only error.
 */
export const dapRecorderState = (state: DapSessionState): EnvLanguageServiceState => {
  if (state === 'starting' || state === 'launching') return 'starting'
  if (state === 'running' || state === 'stopped') return 'ready'
  if (state === 'failed') return 'error'
  return 'stopped'
}

/** A prepared rename: everything needed to preview it and apply it exactly once. */
interface RenamePlanFile {
  readonly created?: boolean
  readonly removeCreated?: boolean
  readonly path: string
  readonly absolute: string
  readonly baseHash: string
  readonly edits: readonly { readonly startLine: number; readonly startCharacter: number; readonly endLine: number; readonly endCharacter: number; readonly newText: string }[]
  readonly next: string
  readonly preview: string
}

interface RenamePlan {
  readonly isUndo?: boolean
  readonly id: string
  readonly generation: number
  readonly root: string
  readonly files: readonly RenamePlanFile[]
  readonly totalEdits: number
  readonly expiresAt: number
}

interface LspSession {
  readonly id: string
  readonly serverId: string
  readonly languageId: string
  readonly uri: string
  /** Absolute path on disk. */
  readonly sourcePath: string
  /** Workspace-relative path for display. */
  readonly displayPath: string
  readonly workspaceRoot: string
  readonly configurationFingerprint: string | null
  readonly disposeConfiguration: (() => void) | null
  readonly currentConfiguration: (() => boolean) | null
  readonly project: string | null
  readonly watchers: FSWatcher[]
  configurationTimer: ReturnType<typeof setTimeout> | null
  disposal: Promise<void> | null
  state: IdeSessionState
  error: string | null
  readonly startedAt: number
  diagnostics: IdeDiagnostic[]
  diagnosticsReceived: boolean
  openedDocuments: number
  requestsSent: number
  /** The last document version sent; didChange must increase monotonically. */
  documentVersion: number
  fixDiagnostics: ReturnType<LspClient['diagnosticsFor']>
  documentHash: string
  /** Only small JS/TS documents are retained for member-call navigation. */
  navigationText?: string | undefined
  /** True while the server still has this document open (didOpen without didClose). */
  documentOpen: boolean
  readonly client: LspClient
  readonly host: {
    key: string | null
    sessions: Set<LspSession>
    editing: boolean
    revision: number
  }
  detachDiagnostics?: () => void
  readonly child: ChildProcess
  readonly stderr: string[]
  /** The advertised capabilities, empty until `initialize` answers. */
  capabilities: Record<string, unknown>
  /** E23 crash total, inherited from the stored row and incremented on real crashes. */
  crashCount: number
  /** The tracked toolchain that owns this binary, or null when it is not tracked. */
  readonly toolchainId: string | null
  /** True while an intentional close owns the child's exit. */
  closing: boolean
}

/**
 * Internal debug-session state.
 *
 * Named distinctly from the contract's `DapSession` because it carries live
 * handles — the client and the child process — that must never cross IPC.
 */
interface DapSessionInternal {
  readonly jit?:PortableJit
  readonly id: string
  readonly adapterId: string
  /** '' for an attached process: SXCLAW never learned its entry file. */
  readonly program: string
  state: DapSessionState
  error: string | null
  readonly startedAt: number
  readonly attached: boolean
  /** The approved loopback endpoint an attach targeted; null for a launch. */
  readonly endpoint: string | null
  /** The launch request that owns this session, so Restart can genuinely relaunch. */
  launchInput: DapLaunchInput | null
  breakpointWrite?: Promise<void>
  exitCode?: number
  /** MAIN-owned launch context (language, cwd, Flutter device) — never renderer data. */
  readonly launchContext: DapLaunchContext
  breakpoints: {
    id: number | null
    verified: boolean
    line: number
    path: string
    condition: string | null
    logMessage: string | null
    message: string | null
  }[]
  threads: { id: number; name: string }[]
  stackFrames: { id: number; name: string; line: number; column: number; sourcePath: string | null }[]
  variables: { name: string; value: string; variablesReference: number }[]
  /** Selectable scopes for the selected frame. */
  scopes: { name: string; variablesReference: number }[]
  /** Bounded Debug Console tail (stdout/stderr/logpoint messages). */
  output: DapOutput[]
  /** Coalesces chatty output into at most one renderer event per interval. */
  outputTimer: ReturnType<typeof setTimeout> | null
  threadInspection?: DapSession['threadInspection']
  lastStop: { reason: string; threadId: number | null } | null
  readonly client: DapClient
  readonly child: ChildProcess | null
  readonly stderr: string[]
  readonly languageId: string
  readonly toolchainId: string | null
  capabilities: Record<string, unknown>
  crashCount: number
  /** Set by the adapter's own terminated/exited/closed event. */
  sawTermination: boolean
  /** True while an intentional disconnect/restart owns the child's exit. */
  closing: boolean
}

/** A session that has already reached a terminal state (never overwrite it). */
const dapTerminal = (session: DapSessionInternal): boolean =>
  session.state === 'exited' || session.state === 'disconnected' || session.state === 'failed'

const LSP_READY_TIMEOUT_MS = 15_000
/**
 * Extra launch facts that are established in MAIN, not by the renderer: the
 * language for a target whose extension has no editor mapping (a .NET DLL), a
 * confined working directory, and pre-launch output (a real build log) that
 * belongs in the session's Debug Console.
 */
export interface DapLaunchContext {
  readonly mixed?: boolean
  readonly portableJit?:boolean
  readonly languageId?: string
  readonly cwd?: string
  readonly initialOutput?: readonly DapOutput[]
  /** Main-validated launch snapshot; retains selected binaries across asynchronous preflight. */
  readonly environmentSnapshot?: Readonly<Record<string, string>>
  readonly strictAdapterId?: boolean
  /** Flutter only: the exact device serial the official adapter must target. */
  readonly flutterDeviceId?: string
  readonly jvmAttachPort?: number
  readonly jvmSourcePaths?: readonly string[]
  readonly jvmMainClass?: string
  readonly jvmClassPaths?: readonly string[]
  readonly onDebugDispose?: () => Promise<void>
  /** Debuggee environment from a reviewed launch config; never adapter credentials. */
  readonly env?: Readonly<Record<string, string>>
  /** Python only: the interpreter debugpy should start, validated as a file in MAIN. */
  readonly pythonPath?: string
  /** Python only: debugpy's justMyCode launch property. */
  readonly justMyCode?: boolean
}

const DAP_CONNECT_TIMEOUT_MS = 12_000
const DAP_LAUNCH_TIMEOUT_MS = 20_000
const DAP_STOP_TIMEOUT_MS = 1_200
/** An attach may land on a running process that never stops; don't wait long. */
const DAP_ATTACH_STOP_TIMEOUT_MS = 1_200
const STDERR_TAIL_LINES = 12

// Keep the disk queue bounded without making each group wait on its slowest
// file. Preserve server order, and drain outstanding reads before invalidating
// a plan or closing the temporary language-server documents.
async function readRenameFiles<T, U>(items: readonly T[], read: (item: T) => Promise<U>): Promise<U[]> {
  const result = new Array<U>(items.length)
  let cursor = 0
  let stopped = false
  const worker = async (): Promise<void> => {
    while (!stopped && cursor < items.length) {
      const index = cursor++
      try { result[index] = await read(items[index]!) }
      catch (error) { stopped = true; throw error }
    }
  }
  const workers = await Promise.allSettled(Array.from({ length: Math.min(8, items.length) }, worker))
  for (const task of workers) if (task.status === 'rejected') throw task.reason
  return result
}
// Use one completion per file instead of a promise per open/read/close.
const readRenameSource = promisify(readSource)

const navigationText = (server:string, text:string):string|undefined =>
  server === 'typescript-language-server' && text.length <= 1024*1024 ? text : undefined

function memberCallAt(text:string|undefined, {line, character}:IdePosition):string|undefined {
  if (!text || character>8192) return
  const row = sourceLine(text,line)
  if (!row || row.length>8192) return
  for (const match of row.matchAll(/\.\s*([$_\p{ID_Start}][$_\p{ID_Continue}]*)\s*(?:\?\.)?\(/gu)) {
    const start = match.index + match[0].indexOf(match[1]!)
    if (character >= start && character < start + match[1]!.length) return match[1]
  }
  return
}

function sourceLine(text:string, line:number):string|undefined {
  let start=0
  for (let n=0;n<line;n++) {
    start=text.indexOf('\n',start)+1
    if (!start) return
  }
  const end=text.indexOf('\n',start)
  return text.slice(start,end<0 ? undefined : end)
}

export class IdeService {
  readonly #noteSelfWrites: IdeServiceOptions['noteSelfWrites']
  readonly #getWorkspaceRoot: () => string | null
  readonly #onEvent: (event: IdeEvent) => void
  readonly #lsp = new Map<string, LspSession>()
  readonly #dap = new Map<string, DapSessionInternal>()
  readonly #dapFrameRefresh = new WeakMap<DapSessionInternal, { stop: DapSessionInternal['lastStop']; pending: Promise<void> }>()
  readonly #getChildEnv: (() => Record<string, string> | undefined) | undefined
  readonly #configureLsp: IdeServiceOptions['configureLsp']
  readonly #lspEpochs = new Map<string, number>()
  readonly #openingLsp = new Map<string, Promise<IdeSession>>()
  #startingScriptHost: { scope: string; opening: Promise<IdeSession> } | null = null
  #workspaceGeneration = 0
  #shuttingDown = false
  readonly #getWorkspaceTrust: (() => 'trusted' | 'untrusted') | undefined
  readonly #recorder: IdeLanguageServiceRecorder | undefined
  readonly #toolchainIdForPath: ((executablePath: string) => string | null) | undefined
  readonly #onRecordError: ((error: unknown) => void) | undefined
  readonly #lspCrashCounts = new Map<string, number>()
  /** In-flight editor queries, keyed by `sessionId:requestId`, for cancellation. */
  readonly #queries = new Map<string, AbortController>()
  #renameApplying = false
  readonly #preparingRename = new Set<string>()
  readonly #renamePlans = new Map<string, RenamePlan>()
  /** Monotonic version for documents opened only to compute a rename. */
  #extraDocumentVersion = 1
  readonly #dapCrashCounts = new Map<string, number>()

  constructor(options: IdeServiceOptions) {
    this.#noteSelfWrites = options.noteSelfWrites
    this.#getWorkspaceRoot = options.getWorkspaceRoot
    this.#onEvent = options.onEvent
    this.#getChildEnv = options.getChildEnv
    this.#configureLsp = options.configureLsp
    this.#getWorkspaceTrust = options.getWorkspaceTrust
    this.#recorder = options.languageServices
    this.#toolchainIdForPath = options.toolchainIdForPath
    this.#onRecordError = options.onRecordError
    this.#reconcileStaleLanguageServices()
  }

  // --- Discovery -----------------------------------------------------------

  /**
   * Report which servers are installed. This is a filesystem check and says
   * nothing about whether a server works; only opening a session proves that.
   */
  probeServers(): IdeServers {
    const workspaceRoot = this.#getWorkspaceRoot()
    const servers: IdeServer[] = probeIdeServers(this.#probeOptions(workspaceRoot)).map((server) => ({
      id: server.id,
      kind: server.kind,
      label: server.label,
      languages: [...server.languages],
      available: server.available,
      resolvedPath: server.resolvedPath,
      installHint: server.installHint,
      notes: [...server.notes]
    }))
    return { servers, workspaceRoot, scannedAt: Date.now() }
  }

  // --- Language servers ----------------------------------------------------

  #scriptScope(): string {
    return JSON.stringify([this.#getWorkspaceRoot(), this.#workspaceGeneration, this.#lspEpochs.get('typescript-language-server')])
  }

  async openLspSession(input: IdeOpenSessionInput): Promise<IdeSession> {
    const key = JSON.stringify([this.#getWorkspaceRoot(), this.#workspaceGeneration, [...this.#lspEpochs], input.filePath, input.serverId])
    const pending = this.#openingLsp.get(key)
    if (pending !== undefined) return await pending
    // Several restored JS/TS tabs can all arrive before the first initialize
    // response. Only wait for the first handshake. The normal host key check
    // still isolates different executables, environments and configurations.
    const scope = this.#scriptScope()
    const script = /\.(?:[cm]?[jt]s|[jt]sx)$/iu.test(input.filePath) &&
      (input.serverId === null || input.serverId === 'typescript-language-server')
    const first = script && this.#startingScriptHost?.scope === scope ? this.#startingScriptHost : null
    const opening = (async () => {
      if (first) {
        await first.opening.catch(() => undefined)
        if (this.#shuttingDown || scope !== this.#scriptScope()) {
          throw new IdeServiceError('IDE_CONFIGURATION_CHANGED', 'The workspace changed while waiting for the TypeScript server.')
        }
      }
      return this.#openLspSession(input)
    })()
    if (script && !first) this.#startingScriptHost = { scope, opening }
    this.#openingLsp.set(key, opening)
    try { return await opening } finally {
      if (this.#openingLsp.get(key) === opening) this.#openingLsp.delete(key)
      if (this.#startingScriptHost?.opening === opening) this.#startingScriptHost = null
    }
  }

  async #openLspSession(input: IdeOpenSessionInput): Promise<IdeSession> {
    const workspaceRoot = this.#requireWorkspace()
    this.#requireTrusted(workspaceRoot)
    const generation = this.#workspaceGeneration
    const sourcePath = await realpath(this.#confine(input.filePath, workspaceRoot))
    this.#confine(sourcePath, await realpath(workspaceRoot))
    const languageId = languageIdForPath(sourcePath)
    if (languageId === null) {
      throw new IdeServiceError(
        'IDE_UNSUPPORTED_LANGUAGE',
        `No language server mapping for "${sourcePath}". Open Languages & Toolchains to inspect the registered language servers.`
      )
    }

    const environment = this.#childEnv()
    const probeOptions = { workspaceRoot, env: environment }
    const available = lspServersFor(languageId, probeOptions)

    // An explicitly requested server is honoured, so choosing pyright does not
    // silently yield pylsp. Only when the renderer expresses no preference is
    // the first available server taken.
    let chosen = available.find((server) => server.available)
    if (input.serverId !== null) {
      const requested = available.find((server) => server.id === input.serverId)
      if (requested === undefined) {
        throw new IdeServiceError(
          'IDE_SERVER_UNSUPPORTED',
          `Server "${input.serverId}" does not handle ${languageId}. Available for this language: ${
            available.map((server) => server.id).join(', ') || 'none'
          }.`
        )
      }
      if (!requested.available) {
        throw new IdeServiceError(
          'IDE_SERVER_MISSING',
          `Server "${requested.id}" is not installed on this computer. Install it with: ${requested.installHint}`
        )
      }
      chosen = requested
    }

    if (chosen === undefined) {
      // Re-push the probe so the UI can render the install hint immediately.
      this.#onEvent({ type: 'servers', servers: this.probeServers() })
      const first = available[0]
      const hint = first === undefined
        ? 'No language server is registered for this language.'
        : `Install it with: ${first.installHint}`
      throw new IdeServiceError(
        'IDE_SERVER_MISSING',
        `No language server for ${languageId} is installed on this computer. ${hint}`
      )
    }

    const spec = findServerSpec(chosen.id)
    if (spec === null) {
      throw new IdeServiceError('IDE_SERVER_MISSING', `Server "${chosen.id}" is registered but has no launch spec.`)
    }
    const executable = resolveExecutable(spec.command, probeOptions)
    if (executable === null) {
      throw new IdeServiceError('IDE_SERVER_MISSING', `Could not resolve the executable for "${spec.command}".`)
    }
    const epoch = this.#lspEpochs.get(spec.id) ?? 0
    const configuration = await this.#configureLsp?.({ workspaceRoot, sourcePath, serverId: spec.id, executable, environment }) ?? null
    if (spec.id === 'clangd' && configuration === null) throw new IdeServiceError('E-CPP-CONFIGURATION', 'A validated project-specific compilation database is required before clangd can start.')
    const assertOwned = (): void => {
      if (this.#shuttingDown || this.#getWorkspaceRoot() !== workspaceRoot || this.#workspaceGeneration !== generation || (this.#lspEpochs.get(spec.id) ?? 0) !== epoch) throw new IdeServiceError('IDE_CONFIGURATION_CHANGED', 'The workspace or language-service configuration changed during startup. No stale session was retained.')
    }
    let text: string
    try {
      assertOwned()
      text = await this.#readConfined(sourcePath, workspaceRoot)
      assertOwned()
      if (configuration?.current?.() === false) throw new IdeServiceError('E-CPP-STALE', 'The approved compilation database changed before the server started.')
    } catch (error) { configuration?.dispose?.(); throw error }
    for (const candidate of [...this.#lsp.values()]) {
      if (candidate.sourcePath !== sourcePath || candidate.serverId !== spec.id || candidate.configurationFingerprint === (configuration?.fingerprint ?? null)) continue
      this.#lsp.delete(candidate.id)
      await this.#disposeLsp(candidate)
    }
    try { assertOwned() } catch (error) { configuration?.dispose?.(); throw error }

    // One live server per (file, server). Re-opening a tab whose session still
    // runs must NOT spawn a second process: the language server would then
    // analyse the same file twice and both copies would publish diagnostics.
    // If the document was closed on the server (tab hidden), it is re-opened with
    // the text as it is now, so the server never works from stale content.
    const existing = [...this.#lsp.values()].find(
      (candidate) => candidate.state === 'ready' && candidate.sourcePath === sourcePath && candidate.serverId === spec.id
    )
    if (existing !== undefined) {
      configuration?.dispose?.()
      if (!existing.documentOpen) {
        if (existing.host.editing) throw new IdeServiceError('E-RENAME-BUSY', 'Retry after the rename preview is ready.')
        existing.host.revision++
        existing.documentHash = sourceHash(text)
        existing.navigationText = navigationText(spec.id,text)
        existing.documentVersion += 1
        existing.client.openDocument(existing.uri, languageId, text, existing.documentVersion)
        existing.documentOpen = true
        existing.diagnostics = []
        existing.fixDiagnostics = []
        existing.diagnosticsReceived = false
      }
      this.#onEvent({ type: 'lsp', session: this.#lspContract(existing) })
      return this.#lspContract(existing)
    }

    const id = randomUUID()

    // A `.cmd` shim (what npm writes for a project-local server) cannot be spawned
    // with shell:false on Windows; resolve the Node script it names and launch that
    // with Electron-as-Node, exactly like the linter and formatter do.
    const launchSpec = shimSpawn(executable, configuration?.args ?? spec.args)
    // One semantic TS project can serve many buffers. Keep different launch
    // environments, workspaces and per-project server configurations isolated.
    // Composed environments can be rebuilt in a different insertion order.
    // Compare the effective values passed to spawn, including shim overrides.
    const childEnvironment = { ...environment, ...launchSpec.env }
    const hostKey = spec.id === 'typescript-language-server' && !configuration
      ? sourceHash(JSON.stringify([workspaceRoot, generation, epoch, executable, launchSpec,
          Object.keys(childEnvironment).sort().map(key => [key, childEnvironment[key]])]))
      : null
    const peer = hostKey && [...this.#lsp.values()].find(s =>
      s.host.key === hostKey && !s.host.editing && s.state === 'ready' && !s.closing &&
      !s.client.closed && s.child.exitCode === null && s.child.signalCode === null
    ) || undefined
    const host: LspSession['host'] = peer?.host ?? {key:hostKey,sessions:new Set(),editing:false,revision:0}
    const child = peer?.child ?? spawn(launchSpec.file, launchSpec.args, {
      cwd: configuration?.rootPath ?? workspaceRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: launchSpec.verbatim === true,
      // The same composed environment the server was RESOLVED against. A language
      // server that is found on one PATH and started on another is the exact
      // disagreement E2's main rule exists to prevent.
      env: childEnvironment
    })
    const stderr: string[] = peer?.stderr ?? []
    if (!peer) child.stderr?.on('data', (chunk: Buffer) => {
      pushTail(stderr, chunk.toString('utf8'))
    })

    const session: LspSession = {
      id,
      serverId: spec.id,
      languageId,
      uri: pathToFileUri(sourcePath),
      sourcePath,
      displayPath: toDisplayPath(sourcePath, workspaceRoot),
      workspaceRoot,
      configurationFingerprint: configuration?.fingerprint ?? null,
      disposeConfiguration: configuration?.dispose ?? null,
      currentConfiguration: configuration?.current ?? null,
      project: configuration?.project ?? null,
      watchers: [],
      configurationTimer: null,
      disposal: null,
      state: 'starting',
      error: null,
      startedAt: Date.now(),
      diagnostics: [],
      diagnosticsReceived: false,
      openedDocuments: 0,
      requestsSent: 0,
      documentVersion: 1,
      fixDiagnostics: [],
      documentHash: createHash('sha256').update(text).digest('hex'),
      navigationText: navigationText(spec.id,text),
      documentOpen: false,
      stderr,
      child,
      host,
      client: peer?.client ?? new LspClient(this.#lspTransport(child), spec.id),
      capabilities: {},
      crashCount: this.#storedCrashCount('lsp', languageId, this.#lspCrashCounts),
      toolchainId: this.#toolchainIdForPath?.(executable) ?? null,
      closing: false
    }

    // An unexpected exit is a real failure, not a quiet close. Without this the UI
    // would keep saying "ready" after the server process is gone.
    host.sessions.add(session)
    host.revision++
    if (!peer) child.once('exit', () => {
      const crashes = new Map<string,number>()
      for (const doc of host.sessions) {
        if (doc.closing || doc.state === 'failed' || doc.state === 'stopped') continue
        doc.state = 'failed'
        doc.error = describeFailure(new Error('The language server exited unexpectedly.'), doc.stderr)
        doc.crashCount = crashes.get(doc.languageId) ?? this.#bumpCrash('lsp', doc.languageId, this.#lspCrashCounts)
        crashes.set(doc.languageId,doc.crashCount)
        this.#recordLsp(doc.languageId)
        this.#onEvent({ type: 'lsp', session: this.#lspContract(doc) })
      }
    })

    session.detachDiagnostics = session.client.onDiagnostics((uri, diagnostics) => {
      if (session.closing || this.#lsp.get(id) !== session || this.#getWorkspaceRoot() !== workspaceRoot || !sameDocumentUri(uri, session.uri)) return
      session.fixDiagnostics = diagnostics
      session.diagnostics = diagnostics.map((diagnostic) => ({
        // Store OUR canonical uri: the server may spell the same document
        // differently (`file:///c%3A/...` from tsserver on Windows), and keeping
        // two spellings of one file would split its diagnostics downstream.
        uri: session.uri,
        file: toDisplayPathOrNull(session.uri, workspaceRoot),
        line: diagnostic.line,
        character: diagnostic.character,
        severity: diagnostic.severity,
        message: diagnostic.message,
        source: diagnostic.source
      }))
      session.diagnosticsReceived = true
      this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    })

    this.#lsp.set(id, session)
    this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    this.#recordLsp(languageId)

    try {
      if (configuration !== null) {
        const changed = (): void => {
          if (session.closing || session.configurationTimer !== null) return
          session.configurationTimer = setTimeout(() => {
            session.configurationTimer = null
            if (this.#lsp.get(id) === session) void this.invalidateLspConfiguration(spec.id, 'The compilation database or CMake configuration changed.')
          }, 150)
          session.configurationTimer.unref?.()
        }
        for (const file of configuration.watchFiles) {
          const watcher = watch(file, { persistent: false }, changed)
          watcher.once('error', changed)
          session.watchers.push(watcher)
        }
      }
      if (peer) {
        session.capabilities = peer.capabilities
      } else {
        const initialized = await withTimeout(
          session.client.request('initialize', {
            processId: process.pid,
            // Syntax-only responses can incorrectly resolve a cross-file query
            // to just the local alias while the project is being indexed.
            ...(spec.id === 'typescript-language-server'
              ? { initializationOptions: { tsserver: { useSyntaxServer: 'never' } } }
              : {}),
            rootUri: pathToFileUri(configuration?.rootPath ?? workspaceRoot),
            workspaceFolders: [{ uri: pathToFileUri(configuration?.rootPath ?? workspaceRoot), name: configuration?.project || 'workspace' }],
            capabilities: {
              // Full sync (TextDocumentSyncKind.Full = 1): the server keeps the
              // document from the text we send, so an edit can never leave it
              // analysing stale content. openClose is declared because this client
              // really does send didOpen/didClose.
              textDocument: {
                // Markdown first: the editor renders it as an untrusted markdown
                // string, so a fenced signature block displays as code instead of
                // literal backticks. Plaintext remains an accepted fallback.
                signatureHelp: { signatureInformation: { parameterInformation: { labelOffsetSupport: true } } },
                codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix'] } }, isPreferredSupport: true },
                hover: { contentFormat: ['markdown', 'plaintext'] },
                completion: {
                  dynamicRegistration: false,
                  completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'] }
                },
                definition: { linkSupport: true },
                typeDefinition: { linkSupport: true },
                declaration: { linkSupport: true },
                implementation: { linkSupport: true },
                callHierarchy: { dynamicRegistration: false },
                references: {},
                documentSymbol: { hierarchicalDocumentSymbolSupport: false },
                publishDiagnostics: { relatedInformation: false }
              },
              textDocumentSync: { openClose: true, change: 1 }
            }
          }),
          LSP_READY_TIMEOUT_MS
        )
        if (!initialized.ok) {
          throw new IdeServiceError(
            'IDE_HANDSHAKE_TIMEOUT',
            `Language server "${spec.id}" did not answer initialize within ${Math.round(LSP_READY_TIMEOUT_MS / 1_000)}s.`
          )
        }
        assertOwned()
        if (session.closing || this.#lsp.get(id) !== session) throw new IdeServiceError('IDE_CONFIGURATION_CHANGED', 'The language-server session was invalidated during initialization.')
        const result = initialized.value as { readonly capabilities?: unknown }
        session.capabilities = advertisedCapabilities(result.capabilities)
        // Hand the negotiated set to the CLIENT too: it gates every query, so a
        // server that never advertised hover must not be asked to hover.
        session.client.setCapabilities(session.capabilities)
        session.requestsSent += 1
        session.client.notify('initialized', {})
      }
      session.client.openDocument(session.uri, languageId, text, session.documentVersion)
      session.openedDocuments = 1
      session.documentOpen = true
      session.state = 'ready'
    } catch (error) {
      session.state = 'failed'
      session.error = describeFailure(error, session.stderr)
      await this.#disposeLsp(session)
    }

    this.#recordLsp(languageId)
    if (this.#lsp.get(id) === session && this.#getWorkspaceRoot() === workspaceRoot) this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    return this.#lspContract(session)
  }

  cppSessions(project: string): { id: string; file: string; state: string; fingerprint: string | null }[] {
    return [...this.#lsp.values()].filter((session) => session.serverId === 'clangd' && session.project === project && !session.closing).slice(0, 64).map((session) => ({ id: session.id, file: session.displayPath, state: session.state, fingerprint: session.configurationFingerprint }))
  }

  async invalidateLspConfiguration(serverId: string, reason: string): Promise<void> {
    this.#lspEpochs.set(serverId, (this.#lspEpochs.get(serverId) ?? 0) + 1)
    const workspaceRoot = this.#getWorkspaceRoot()
    const sessions = [...this.#lsp.values()].filter((session) => session.serverId === serverId)
    for (const session of sessions) this.#lsp.delete(session.id)
    const disposals = sessions.map((session) => this.#disposeLsp(session))
    if (workspaceRoot !== null && !this.#shuttingDown) this.#onEvent({ type: 'lsp-invalidated', workspaceRoot, serverId, sessionIds: sessions.map((session) => session.id).slice(0, 256), reason: reason.slice(0, 500) })
    await Promise.allSettled(disposals)
    for (const language of new Set(sessions.map((session) => session.languageId))) this.#recordLsp(language)
  }

  listLspSessions(): readonly IdeSession[] {
    return [...this.#lsp.values()].map((session) => this.#lspContract(session))
  }

  async closeLspSession(sessionId: string): Promise<void> {
    const session = this.#lsp.get(sessionId)
    if (session === undefined) return
    this.#lsp.delete(sessionId)
    await this.#disposeLsp(session)
    this.#recordLsp(session.languageId)
    this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
  }

  /**
   * Push the editor's current text to the server (textDocument/didChange).
   *
   * Without this a session analyses the file exactly as it was at open time, so
   * a user who fixes an error keeps seeing the old diagnostic. The version must
   * increase per document; the caller's counter is authoritative and a stale or
   * repeated version is refused rather than replayed (a replayed change makes
   * some servers drop the document).
   */
  sendDocumentChange(input: IdeDocumentChangeInput): IdeSession {
    const session = this.#requireLsp(input.sessionId)
    if (!session.documentOpen) {
      throw new IdeServiceError(
        'IDE_DOCUMENT_NOT_OPEN',
        'That document is not open on the language server, so there is nothing to update.'
      )
    }
    // The version is owned HERE, not by the renderer: the service is the only
    // writer of didOpen/didChange, so its counter cannot drift from what the
    // server has seen (a hidden tab that is reopened bumps it too).
    // Monaco sends the initial buffer after didOpen. Identical text must
    // not invalidate diagnostics or an in-flight navigation/rename.
    const hash = sourceHash(input.text)
    if (hash === session.documentHash) return this.#lspContract(session)
    session.fixDiagnostics = []
    session.documentHash = hash
    session.navigationText = navigationText(session.serverId,input.text)
    session.documentVersion += 1
    session.host.revision++
    session.client.changeDocument(session.uri, input.text, session.documentVersion)
    session.requestsSent += 1
    this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    return this.#lspContract(session)
  }

  /**
   * Tell the server the document is no longer open (textDocument/didClose).
   *
   * The session survives: closing a tab and reopening it should not pay a second
   * server start, and the server drops its per-document state itself.
   */
  closeDocument(input: IdeSessionId): IdeSession {
    const session = this.#requireLsp(input.sessionId)
    if (!session.documentOpen) return this.#lspContract(session)
    session.host.revision++
    session.client.closeDocument(session.uri)
    session.documentOpen = false
    session.navigationText = undefined
    // A closed document is no longer analysed: do not keep showing diagnostics
    // that describe text nobody has open.
    session.diagnostics = []
    session.diagnosticsReceived = false
    this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    return this.#lspContract(session)
  }

  /**
   * Dispose every session tied to the previous workspace.
   *
   * Called when the workspace pointer changes. A session holds a child process
   * and diagnostics for files under its old root; leaving it alive would leak a
   * process and let stale diagnostics appear against a different project.
   */
  async disposeForWorkspaceChange(): Promise<void> {
    this.#workspaceGeneration += 1
    this.#renamePlans.clear()
    const lsp = [...this.#lsp.values()]
    const dap = [...this.#dap.values()]
    this.#lsp.clear()
    this.#dap.clear()
    // Capture both ownership sets before awaiting old language servers. A new
    // workspace can start a debugger while their shutdown is still pending.
    await Promise.allSettled(lsp.map(async (session) => {
      await this.#disposeLsp(session)
      if (this.#getWorkspaceRoot() === session.workspaceRoot) this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
    }))
    await Promise.allSettled(dap.map(async (session) => {
      session.closing = true
      if (session.outputTimer !== null) { clearTimeout(session.outputTimer); session.outputTimer = null }
      try {
        await this.#disconnectDap(session, !session.attached)
      } catch {
        // Adapter may already be gone.
      }
      if (!session.attached && session.child !== null && session.child.exitCode === null) session.child.kill()
      session.state = 'disconnected'
      this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    }))
    for (const language of new Set(lsp.map((session) => session.languageId))) this.#recordLsp(language)
    for (const language of new Set(dap.map((session) => session.languageId))) this.#recordDap(language)
  }

  /** A cold TypeScript server may still be loading the project after initialize.
   * Give its first queries one shared startup window. The normal query timeout
   * resumes as soon as diagnostics arrive or the window elapses. No retries. */
  #semanticQueryOptions(session: LspSession, signal: AbortSignal) {
    if (session.serverId === 'typescript-language-server' && !session.diagnosticsReceived) {
      const remaining = 30_000 - Math.max(0, Date.now() - session.startedAt)
      if (remaining > 8_000) return { signal, timeoutMs: remaining }
    }
    return { signal }
  }

  async hover(input: IdePosition): Promise<IdeQueryData> {
    const session = this.#requireLsp(input.sessionId)
    const revision = session.host.revision
    const result = await this.#query(session, input.requestId, (signal) =>
      session.client.hover(session.uri, { line: input.line, character: input.character }, this.#semanticQueryOptions(session, signal)))
    return { hover: session.documentOpen && session.host.revision === revision ? result : null, locations: [], symbols: [] }
  }

  async definition(input: IdePosition): Promise<IdeQueryData> {
    const session = this.#requireLsp(input.sessionId)
    // The semantic server resolves imports. An earlier same-file line is a
    // legitimate definition, including for non-TypeScript servers. Re-querying
    // that location can change the target and used to stall navigation for 4 s.
    const revision = session.host.revision
    const position = { line:input.line, character:input.character }
    const locations = await this.#query(session, input.requestId, signal => input.navigation
      ? session.client.navigate(input.navigation, session.uri, position, this.#semanticQueryOptions(session, signal))
      : session.client.definition(session.uri, position, this.#semanticQueryOptions(session, signal)))
    if (!session.documentOpen || session.host.revision !== revision) return {hover:null, symbols:[], locations:[]}
    const targets = this.#locationContracts(locations)
    const first = targets[0]
    if (!input.navigation && targets.length===1 && first?.file && first.character>=4) {
      const name=memberCallAt(session.navigationText,input)
      if (name) {
        const column=await this.#memberColumn(session,first.file,first.line,first.character,name)
        if (!session.documentOpen || session.closing || revision!==session.host.revision) return {hover:null,symbols:[],locations:[]}
        if (column!==undefined) return {hover:null,symbols:[],locations:[{...first,character:column}]}
      }
    }
    return {hover:null,symbols:[],locations:targets}
  }

  // TypeScript sometimes returns the start of an arrow initializer instead
  // of its field. Keep the exact file and line. Only adjust an unambiguous
  // member with the same spelling as the call, preferring the unsaved tab.
  async #memberColumn(session:LspSession,file:string,line:number,column:number,name:string):Promise<number|undefined> {
    if (column>8192 || !/\.(?:[cm]?[jt]s|[jt]sx)$/iu.test(file) || file.split('/').includes('node_modules')) return
    try {
      const open=[...session.host.sessions].find(s=>s.documentOpen && s.displayPath===file)
      let text=open?.navigationText
      if (!open) {
        const root=session.workspaceRoot
        const path=this.#confine(file,root)
        const absolute=await this.#confinedAbsolute(root,file)
        if (absolute!==path) return
        const info=await stat(absolute)
        if (!info.isFile() || info.size>1024*1024) return
        text=await readFile(absolute,'utf8')
      }
      if (!text) return
      const row=sourceLine(text,line)
      if (!row || row[column]!=='(') return
      const match=/^\s*(?:(?:public|private|protected|static|override|readonly)\s+)*([$_\p{ID_Start}][$_\p{ID_Continue}]*)\s*=\s*(?:async\s+)?$/u.exec(row.slice(0,column))
      if (match?.[1]!==name) return
      return match[0].slice(0,match[0].indexOf('=')).trimEnd().length-name.length
    } catch {
      // An unreadable, missing or aliased target keeps the server's location.
      return
    }
  }

  async editorHelp(input: IdePosition, kind: 'codeAction' | 'signatureHelp'): Promise<IdeQueryData> {
    const session = this.#requireLsp(input.sessionId)
    const result: IdeQueryData = { hover: null, locations: [], symbols: [] }
    if (!session.documentOpen || !session.capabilities[kind + 'Provider']) return result
    const version = session.documentVersion
    const revision = session.host.revision
    const position = { line: input.line, character: input.character }
    const diagnostics = session.fixDiagnostics.filter(d => d.line === input.line && d.character <= input.character && (!d.end || d.end.line > input.line || d.end.character >= input.character)).slice(0, 30).map(d => {
      const point = { line: d.line, character: d.character }
      return { range: { start: point, end: d.end ?? point }, code: d.code, message: d.message, source: d.source ?? undefined,
        severity: {error: 1, warning: 2, info: 3, hint: 4}[d.severity] }
    })
    const raw = await this.#query(session, input.requestId, signal => session.client.request('textDocument/' + kind, {
      textDocument: { uri: session.uri },
      ...(kind === 'signatureHelp' ? { position } : { range: diagnostics[0]?.range ?? { start: position, end: position }, context: { diagnostics, only: ['quickfix'] } })
    }, this.#semanticQueryOptions(session, signal)))
    if (!session.documentOpen || session.documentVersion !== version || session.host.revision !== revision) return result
    if (kind === 'signatureHelp') return { ...result, signatures: signatureHelp(raw) }
    return { ...result, fixes: { hash: session.documentHash, actions: localFixes(raw, uri => sameDocumentUri(uri, session.uri), version) } }
  }

  async references(input: IdePosition): Promise<IdeQueryData> {
    const session = this.#requireLsp(input.sessionId)
    const revision = session.host.revision
    const locations = await this.#query(session, input.requestId, (signal) =>
      session.client.references(session.uri, { line: input.line, character: input.character }, true, this.#semanticQueryOptions(session, signal)))
    if (!session.documentOpen || session.host.revision !== revision) return {hover:null, symbols:[], locations:[]}
    if (locations.length > MAX_IDE_LOCATIONS) {
      throw new IdeServiceError('IDE_TOO_MANY_REFERENCES', 'More than 8,192 matches. Open a smaller workspace to review all references.')
    }
    return { hover: null, symbols: [], locations: this.#locationContracts(locations) }
  }

  async symbols(sessionId: string): Promise<IdeQueryData> {
    const session = this.#requireLsp(sessionId)
    const revision = session.host.revision
    const symbols = await this.#query(session, undefined, (signal) => session.client.documentSymbols(session.uri, this.#semanticQueryOptions(session, signal)))
    if (!session.documentOpen || session.host.revision !== revision) return {hover:null, symbols:[], locations:[]}
    return { hover: null, locations: [], symbols: symbols.map((symbol) => ({ ...symbol })) }
  }

  /**
   * LANG-002 — `textDocument/completion`.
   *
   * The server's answer is normalized and bounded; `additionalTextEdits` are dropped so
   * no unseen edit can be applied. A server that never advertised completion is refused
   * with a typed error rather than asked anyway.
   */
  async completion(input: IdeCompletionInput): Promise<IdeCompletionData> {
    const session = this.#requireLsp(input.sessionId)
    if (!session.client.supports('completion')) {
      throw new IdeServiceError(
        'IDE_CAPABILITY_UNSUPPORTED',
        `${session.serverId} did not advertise completion, so SXCLAW will not invent suggestions.`
      )
    }
    const revision = session.host.revision
    const raw = await this.#query(session, input.requestId, (signal) =>
      session.client.request('textDocument/completion', {
        textDocument: { uri: session.uri },
        position: { line: input.line, character: input.character },
        ...(input.triggerCharacter === undefined
          ? {}
          : { context: { triggerKind: input.triggerKind ?? 2, triggerCharacter: input.triggerCharacter } })
      }, this.#semanticQueryOptions(session, signal)))
    if (!session.documentOpen || revision !== session.host.revision) return {items:[],isIncomplete:true}
    const normalized = normalizeCompletion(raw)
    return { items: [...normalized.items], isIncomplete: normalized.isIncomplete }
  }

  async projectRefactor(input: ProjectRefactorInput): Promise<IdeRenamePreview> {
    const root = this.#getWorkspaceRoot()
    if (!root) throw new IdeServiceError('IDE_NO_WORKSPACE', 'Open a project first.')
    this.#requireTrusted(root)
    const generation = this.#workspaceGeneration
    const key = 'project-refactor'
    if (this.#renameApplying || this.#preparingRename.has(key)) {
      throw new IdeServiceError('E-RENAME-BUSY', 'Another refactoring is running.')
    }
    this.#preparingRename.add(key)
    try {
      const changes = await analyzeProject(root, input)
      const files = changes.map(change => ({...change, absolute: resolve(root, ...change.path.split('/'))}))
      const plan: RenamePlan = {
        id: randomUUID(), root, generation, files, expiresAt: Date.now() + 120_000,
        totalEdits: files.reduce((sum, file) => sum + file.edits.length, 0)
      }
      this.#checkRenameWorkspace(plan)
      this.#pruneRenamePlans()
      this.#rememberRenamePlan(plan)
      return {
        planId: plan.id, totalEdits: plan.totalEdits, expiresAt: plan.expiresAt,
        files: files.map(({ path, created, baseHash, edits, preview }) => ({ path, created, baseHash, edits, preview }))
      }
    } catch (error) {
      if (error instanceof IdeServiceError) throw error
      throw new IdeServiceError('E-RENAME-INVALID', error instanceof Error ? error.message : 'Analysis failed.')
    } finally {
      this.#preparingRename.delete(key)
    }
  }

  /**
   * LANG-006 — ask the server how to rename the symbol at a position.
   *
   * NOTHING is written here. Every affected file is read, hashed and edited in memory;
   * the plan (with those base hashes) is held for two minutes so the user can review it.
   * A stale editor buffer or a file changed on disk therefore cannot be overwritten: the
   * apply step refuses a hash mismatch.
   */
  async prepareRename(input: IdeRenameInput): Promise<IdeRenamePreview> {
    const {host} = this.#requireLsp(input.sessionId)
    if (host.editing || this.#renameApplying || this.#preparingRename.has(input.sessionId)) {
      throw new IdeServiceError('E-RENAME-BUSY', 'Wait for the current rename to finish.')
    }
    host.editing = true
    this.#preparingRename.add(input.sessionId)
    try {
      return await this.#prepareRename(input)
    } finally {
      host.editing = false
      this.#preparingRename.delete(input.sessionId)
    }
  }

  /** Ask only the TypeScript server for the files it already indexes.
   * Unknown hosts, inferred projects and incomplete answers keep the bounded
   * didOpen path. No path supplied by the server is used to access disk. */
  async #indexedSources(session: LspSession): Promise<Set<string>> {
    const empty = new Set<string>()
    const provider = session.capabilities.executeCommandProvider as {commands?: unknown} | undefined
    const command = 'typescript.tsserverRequest'
    if (session.serverId !== 'typescript-language-server' ||
        !Array.isArray(provider?.commands) || !provider.commands.includes(command)) return empty
    try {
      const result = await session.client.request('workspace/executeCommand', {
        command, arguments: ['projectInfo', {file: session.uri, needFileNameList: true}]
      // This is an optimization hint. A busy language server must fall back to
      // the bounded walk instead of adding seconds to the user's rename.
      }, {timeoutMs: 200}) as {body?: {fileNames?: unknown, configFileName?: unknown, languageServiceDisabled?: unknown}}
      const {fileNames, configFileName, languageServiceDisabled} = result.body ?? {}
      if (languageServiceDisabled || typeof configFileName !== 'string' || !/\.json$/iu.test(configFileName) ||
          !Array.isArray(fileNames) || fileNames.length > 100_000) return empty
      const indexed = new Set<string>()
      for (const path of fileNames) {
        if (typeof path === 'string' && isAbsolute(path)) indexed.add(indexedSourceKey(path))
      }
      return indexed.has(indexedSourceKey(session.sourcePath)) ? indexed : empty
    } catch {
      return empty
    }
  }

  async #prepareRename(input: IdeRenameInput): Promise<IdeRenamePreview> {
    const session = this.#requireLsp(input.sessionId)
    if (!session.client.supports('rename')) {
      throw new IdeServiceError(
        'IDE_CAPABILITY_UNSUPPORTED',
        `${session.serverId} did not advertise rename, so SXCLAW will not guess at edits.`
      )
    }
    const root = this.#getWorkspaceRoot()
    if (root === null) throw new IdeServiceError('IDE_NO_WORKSPACE', 'Open a workspace before renaming.')
    this.#requireTrusted(root)
    const generation = this.#workspaceGeneration
    // Snapshot every sibling, but avoid replaying didOpen/didClose on
    // unchanged members of a configured project that the server already sees.
    const snapshots = new Map([[session.sourcePath, session.documentHash]])
    const version = session.documentVersion
    const revision = session.host.revision
    const buffers = new Map([...session.host.sessions].filter(s=>s.documentOpen)
      .map(s=>[indexedSourceKey(s.sourcePath),s.documentHash]))
    let dirtySibling = false
    const openedUris: string[] = []
    const scriptLanguages: Readonly<Record<string, string>> = {
      '.ts': 'typescript', '.tsx': 'typescriptreact', '.mts': 'typescript', '.cts': 'typescript',
      '.js': 'javascript', '.jsx': 'javascriptreact', '.mjs': 'javascript', '.cjs': 'javascript'
    }
    const siblings: Readonly<Record<string, string>> = session.languageId === 'python'
      ? { '.py': 'python' }
      : Object.values(scriptLanguages).includes(session.languageId) ? scriptLanguages : {}
    const extensions = Object.keys(siblings)
    const skipDirs = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', 'bin', 'obj', '.venv', 'venv', 'vendor', '.next', 'coverage', '__pycache__'])
    let remainingBytes = 32 * 1024 * 1024
    let incomplete = false
    let indexed = new Set<string>()
    // Files already owned by tsserver do not need a didOpen round-trip. Keep a
    // cheap disk stamp for them so the final preview still detects an external
    // change before applying a rename.
    const indexedStamps = new Map<string, string>()
    const pendingFiles: string[] = []
    const fileStamp = (info: { size: number; mtimeMs: number; ctimeMs: number }): string =>
      [info.size, info.mtimeMs, info.ctimeMs].join(':')
    const insideWorkspace = (absolute: string): boolean => {
      const path = relative(root, resolve(absolute))
      return path.length > 0 && !path.startsWith('..' + sep) && !isAbsolute(path)
    }
    const openFile = async (absolute: string): Promise<void> => {
      if (absolute === session.sourcePath) return
      if (openedUris.length >= MAX_IDE_RENAME_FILES - 1) { incomplete = true; return }
      try {
        const {size, mtimeMs, ctimeMs} = await stat(absolute)
        if (size > Math.min(remainingBytes, 2 * 1024 * 1024)) { incomplete = true; return }
        const key = indexedSourceKey(absolute)
        // An old disk timestamp says nothing about an unsaved editor buffer.
        // Compare open siblings before considering the fast path for closed files.
        if (!buffers.has(key) && indexed.has(key) && Math.max(mtimeMs, ctimeMs) < session.startedAt) {
          indexedStamps.set(key, fileStamp({size,mtimeMs,ctimeMs}))
          return
        }
        remainingBytes -= size
        const text = await readRenameSource(absolute, 'utf8')
        if (Buffer.byteLength(text) !== size || generation !== this.#workspaceGeneration) { incomplete = true; return }
        const relativePath = relative(root, absolute).split(sep).join('/')
        if (relativePath.length === 0 || relativePath.startsWith('../')) { incomplete = true; return }
        const hash = sourceHash(text)
        snapshots.set(absolute, hash)
        const buffer = buffers.get(key)
        if (buffer !== undefined) {
          if (buffer !== hash) dirtySibling = true
          return
        }
        const uri = pathToFileUri(absolute)
        this.#extraDocumentVersion += 1
        const extension = absolute.slice(absolute.lastIndexOf('.')).toLowerCase()
        session.client.openDocument(uri, siblings[extension] ?? session.languageId, text, this.#extraDocumentVersion)
        openedUris.push(uri)
      } catch {
        incomplete = true
      }
    }
    if (extensions.length > 0) {
      const walk = async (directory: string, depth: number): Promise<void> => {
        if (depth > 32) { incomplete = true; return }
        let entries: Dirent[]
        try {
          entries = await readdir(directory, { withFileTypes: true })
        } catch {
          incomplete = true
          return
        }
        for (const entry of entries) {
          if (incomplete) return
          if (entry.isSymbolicLink() || skipDirs.has(entry.name)) continue
          const absolutePath = resolve(directory, entry.name)
          if (entry.isDirectory()) await walk(absolutePath, depth + 1)
          else if (entry.isFile() && extensions.some(extension => entry.name.toLowerCase().endsWith(extension)) && absolutePath !== session.sourcePath) {
            if (pendingFiles.length >= MAX_IDE_RENAME_FILES - 1) { incomplete = true; return }
            pendingFiles.push(absolutePath)
          }
        }
      }
      try {
        // A configured TypeScript project already supplies the authoritative
        // file set. Use it first to avoid crawling every package and build
        // artifact. Other languages and inferred projects retain the bounded
        // directory walk below.
        indexed = await this.#indexedSources(session)
        if (indexed.size > 0) {
          for (const path of indexed) {
            if (!insideWorkspace(path) || path === session.sourcePath ||
                !extensions.some(extension => path.toLowerCase().endsWith(extension))) continue
            if (pendingFiles.length >= MAX_IDE_RENAME_FILES - 1) { incomplete = true; break }
            pendingFiles.push(path)
          }
        } else {
          await walk(root, 0)
        }
        await readRenameFiles(pendingFiles, async path => {
          if (!incomplete) await openFile(path)
        })
      } catch { incomplete = true }
    }
    if (dirtySibling || session.host.revision !== revision) {
      for (const uri of openedUris) session.client.closeDocument(uri)
      throw new IdeServiceError('E-RENAME-CONFLICT', 'An open file changed. Save edited tabs and retry the rename.')
    }
    if (incomplete || generation !== this.#workspaceGeneration) {
      for (const uri of openedUris) session.client.closeDocument(uri)
      throw new IdeServiceError('E-RENAME-INCOMPLETE',
        `Rename stopped before editing. Check unreadable sources, open a smaller project or retry after switching workspaces. Scan limits are ${MAX_IDE_RENAME_FILES} files, 2 MiB per sibling, 32 MiB total and 32 folder levels.`)
    }
    // Allow indexing the didOpen backlog before the first cross-project query.
    // Keep hover, completion and unrelated interactive requests on their normal budget.
    const timeoutMs = Math.min(60_000, 8_000 + 52 * pendingFiles.length)
    const referencePaths = new Set<string>()
    // The same URI often appears many times across references and the edit.
    // Limit the map to this plan so later queries cannot reuse stale paths.
    const paths = new Map<string, string | null>()
    const workspacePath = (uri: string): string | null => {
      const known = paths.get(uri)
      if (known !== undefined) return known
      const path = this.#workspacePathFromUri(uri, root)
      paths.set(uri, path)
      return path
    }
    let raw: unknown
    try {
      // Both requests read the same document revision. Use a single cancellation
      // owner and drain both before closing any temporary sibling documents.
      const [references, edit] = await this.#query(session, input.requestId, signal =>
        Promise.allSettled([
          session.client.references(session.uri, { line: input.line, character: input.character }, true, { signal, timeoutMs }),
          session.client.request('textDocument/rename', {
            textDocument: { uri: session.uri },
            position: { line: input.line, character: input.character },
            newName: input.newName
          }, { signal, timeoutMs })
        ]).then(([refs, change]) => {
          if (signal.aborted) throw new IdeServiceError('IDE_QUERY_CANCELLED', 'Rename cancelled.')
          if (refs.status === 'rejected') throw new IdeServiceError('E-RENAME-INCOMPLETE',
            'Could not verify all references. Restart the language server and try again. Nothing was changed.')
          if (change.status === 'rejected') throw change.reason
          return [refs.value, change.value] as const
        }), 2)
      raw = edit
      for (const reference of references) {
        const path = workspacePath(reference.uri)
        if (path !== null) referencePaths.add(path)
      }
    } finally {
      for (const uri of openedUris) session.client.closeDocument(uri)
    }
    let normalized
    try {
      normalized = normalizeWorkspaceEdit(raw, workspacePath)
    } catch (error) {
      if (error instanceof WorkspaceEditError) {
        throw new IdeServiceError(
          error.code === 'outside-workspace' ? 'E-RENAME-OUTSIDE-WORKSPACE' : 'E-RENAME-INVALID',
          error.message
        )
      }
      throw error
    }
    // SAFETY: a rename answer that omits a file which references the symbol would
    // compile-break the project. Refuse the whole plan rather than apply half of it.
    const planned = new Set(normalized.map((file) => file.path))
    const missed = [...referencePaths].filter((path) => !planned.has(path))
    if (missed.length > 0) {
      throw new IdeServiceError(
        'E-RENAME-INCOMPLETE',
        `The language server's rename did not include ${missed.join(', ')}, which references this symbol. Nothing was changed.`
      )
    }
    // Resolve the root once for this read-only preview. Each target still
    // gets its own realpath check, and apply checks the root and targets anew.
    const previewRoot = await realpath(root).catch(() => null)
    if (!previewRoot) throw new IdeServiceError('E-RENAME-OUTSIDE-WORKSPACE', 'The workspace root is not readable.')
    const planFile = async (file: (typeof normalized)[number]): Promise<RenamePlanFile> => {
      const absolute = await this.#confinedAbsolute(root, file.path, previewRoot)
      let before: string
      try {
        before = await readRenameSource(absolute, 'utf8')
      } catch {
        throw new IdeServiceError('E-RENAME-INVALID', `${file.path} could not be read, so the rename was not planned.`)
      }
      const baseHash = sourceHash(before)
      const snapshot = snapshots.get(absolute)
      if (snapshot !== undefined && snapshot !== baseHash) {
        throw new IdeServiceError('E-RENAME-CONFLICT', file.path + ' changed during analysis. Save your edits and retry.')
      }
      const indexedStamp = indexedStamps.get(indexedSourceKey(absolute))
      if (indexedStamp !== undefined) {
        const info = await stat(absolute).catch(() => null)
        if (info === null || fileStamp(info) !== indexedStamp) {
          throw new IdeServiceError('E-RENAME-CONFLICT', file.path + ' changed during analysis. Save your edits and retry.')
        }
      }
      let next: string
      try {
        next = applyTextEdits(before, file.edits)
      } catch (error) {
        throw new IdeServiceError('E-RENAME-INVALID', error instanceof Error ? error.message : `${file.path} edits are not applicable.`)
      }
      return {
        path: file.path,
        absolute,
        baseHash,
        edits: file.edits,
        next,
        preview: firstChangedLinePreview(before, next)
      }
    }
    const files = await readRenameFiles(normalized, file => {
      if (generation !== this.#workspaceGeneration) {
        throw new IdeServiceError('E-RENAME-PLAN-EXPIRED', 'The workspace changed during analysis.')
      }
      return planFile(file)
    })
    if (session.documentVersion !== version || session.host.revision !== revision) {
      throw new IdeServiceError('E-RENAME-CONFLICT', 'The editor changed during analysis. Save your edits and retry.')
    }
    const totalEdits = files.reduce((sum, file) => sum + file.edits.length, 0)
    const plan: RenamePlan = { id: randomUUID(), root, generation, files, totalEdits, expiresAt: Date.now() + 120_000 }
    this.#checkRenameWorkspace(plan)
    this.#pruneRenamePlans()
    this.#rememberRenamePlan(plan)
    return {
      planId: plan.id,
      files: files.map((file) => ({ path: file.path, baseHash: file.baseHash, edits: [...file.edits], preview: file.preview })),
      totalEdits,
      expiresAt: plan.expiresAt
    }
  }

  /** Only return one exact, approved workspace path from a still-live preview. */
  async renameDiff(planId: string, path: string): Promise<{ before: string; after: string }> {
    this.#pruneRenamePlans()
    const plan = this.#renamePlans.get(planId)
    if (!plan || plan.isUndo) {
      throw new IdeServiceError('E-RENAME-PLAN-EXPIRED', 'Refresh the rename preview to inspect this file.')
    }
    this.#checkRenameWorkspace(plan)
    const file = plan.files.find(entry => entry.path === path)
    if (!file) throw new IdeServiceError('E-RENAME-INVALID', 'This file is not part of the rename.')
    await this.#validateChangePath(plan.root, file)
    const absolute = file.absolute
    if ((!file.created && (await stat(absolute)).size > 2 * 1024 * 1024) || file.next.length > 8 * 1024 * 1024) {
      throw new IdeServiceError('E-RENAME-INVALID', 'This file exceeds the interactive diff size limit.')
    }
    const before = file.created ? '' : await readFile(absolute, 'utf8')
    this.#checkRenameWorkspace(plan)
    if (plan.expiresAt <= Date.now() || this.#renamePlans.get(planId) !== plan) {
      throw new IdeServiceError('E-RENAME-PLAN-EXPIRED', 'Refresh this preview before continuing.')
    }
    if (sourceHash(before) !== file.baseHash) {
      throw new IdeServiceError('E-RENAME-CONFLICT', file.path + ' changed on disk. Review the rename again.')
    }
    return { before, after: file.next }
  }

  /**
   * LANG-006 — apply a reviewed rename plan.
   *
   * All files are verified BEFORE the first write. Each file is written through a temp
   * file and a rename. If a write fails anyway, already-written files are restored from
   * the verified originals and the error lists exactly what was and was not changed.
   */
  async applyRename(planId: string): Promise<{ filesChanged: string[]; totalEdits: number; undoPlanId?: string }> {
    this.#pruneRenamePlans()
    const plan = this.#renamePlans.get(planId)
    if (plan === undefined) {
      throw new IdeServiceError('E-RENAME-PLAN-EXPIRED', 'That rename preview expired. Run the rename again; nothing was changed.')
    }
    if (this.#renameApplying) throw new IdeServiceError('E-RENAME-BUSY', 'Another rename is being applied.')
    this.#renameApplying = true
    this.#renamePlans.delete(plan.id)
    try {
      const originals = await commitRename(plan.files, async file => {
        await this.#validateChangePath(plan.root, file)
      }, () => this.#checkRenameWorkspace(plan), (...paths) => {
        if (plan.generation === this.#workspaceGeneration) {
          this.#noteSelfWrites?.(paths.map(path => toDisplayPath(path, plan.root)))
        }
      })
      const result = { filesChanged: plan.files.map(file => file.path), totalEdits: plan.totalEdits }
      if (plan.isUndo || plan.generation !== this.#workspaceGeneration) return result
      // One inverse operation per workspace. The same preflight also protects undo.
      for (const [id, entry] of this.#renamePlans) if (entry.isUndo) this.#renamePlans.delete(id)
      const undoPlanId = randomUUID()
      this.#rememberRenamePlan({
        ...plan, id: undoPlanId, isUndo: true, expiresAt: Date.now() + 600_000,
        files: plan.files.map(file => ({
          path: file.path, absolute: file.absolute, baseHash: sourceHash(file.next),
          removeCreated: !!file.created, next: originals.get(file.absolute)!, preview: '', edits: []
        }))
      })
      return { ...result, undoPlanId }
    } catch (error) {
      if (error instanceof RenameFailure) throw new IdeServiceError(error.code, error.message)
      throw error
    } finally {
      this.#renameApplying = false
    }
  }

  async #validateChangePath(root: string, file: {path: string; created?: boolean}): Promise<void> {
    if (!file.created) {
      await this.#confinedAbsolute(root, file.path)
      return
    }
    // The new leaf must not exist. The existing parent is still subject to the
    // same canonical-path and symlink checks as any other workspace file.
    const parts = file.path.split('/')
    if (parts.some(part => !part || part === '.' || part === '..' || /[:\\]/u.test(part))) {
      throw new IdeServiceError('E-RENAME-INVALID', 'Invalid destination path.')
    }
    await this.#confinedAbsolute(root, parts.slice(0, -1).join('/') || '.')
  }

  #checkRenameWorkspace(plan: RenamePlan): void {
    if (plan.generation !== this.#workspaceGeneration || plan.root !== this.#getWorkspaceRoot()) {
      throw new IdeServiceError('E-RENAME-PLAN-EXPIRED', 'The workspace changed. Review the rename again in the current project.')
    }
    this.#requireTrusted(plan.root)
  }

  #rememberRenamePlan(plan: RenamePlan): void {
    // Release unclaimed source snapshots even if the user never renames again.
    const { id, expiresAt } = plan
    const previews = [...this.#renamePlans.values()].filter(entry => !entry.isUndo)
    if (!plan.isUndo && previews.length >= 3) this.#renamePlans.delete(previews[0]!.id)
    this.#renamePlans.set(id, plan)
    setTimeout(() => this.#renamePlans.delete(id), Math.max(0, expiresAt - Date.now())).unref()
  }

  #pruneRenamePlans(): void {
    const now = Date.now()
    for (const [id, plan] of this.#renamePlans) {
      if (plan.expiresAt <= now) this.#renamePlans.delete(id)
    }
  }

  /** file: URI → workspace-relative POSIX path, or null when it is outside the root. */
  #workspacePathFromUri(uri: string, root: string): string | null {
    let absolute: string
    try {
      const parsed = new URL(uri)
      if (parsed.protocol !== 'file:') return null
      absolute = fileURLToPath(parsed)
    } catch {
      return null
    }
    const relativePath = relative(resolve(root), resolve(absolute))
    if (relativePath.length === 0 || relativePath.startsWith('..') || isAbsolute(relativePath)) return null
    return relativePath.split(sep).join('/')
  }

  /** Resolve a workspace-relative path and refuse a symlink that escapes the workspace. */
  async #confinedAbsolute(root: string, relativePath: string, previewRoot?: string): Promise<string> {
    const absolute = resolve(root, ...relativePath.split('/'))
    const real = await realpath(absolute).catch(() => null)
    if (real === null) throw new IdeServiceError('E-RENAME-INVALID', `${relativePath} does not exist on disk.`)
    const realRoot = previewRoot ?? await realpath(root).catch(() => null)
    if (realRoot === null) throw new IdeServiceError('E-RENAME-OUTSIDE-WORKSPACE', 'The workspace root is not readable.')
    if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`)) {
      throw new IdeServiceError('E-RENAME-OUTSIDE-WORKSPACE', `${relativePath} resolves outside the workspace.`)
    }
    if (real !== resolve(realRoot, ...relativePath.split('/'))) {
      throw new IdeServiceError('E-RENAME-INVALID', relativePath + ' resolves through an alias. Rename the original source instead.')
    }
    return absolute
  }

  /**
   * Cancel an in-flight editor query.
   *
   * The renderer cancels when Monaco disposes the provider token (the pointer
   * moved off a symbol, the model changed). Resolution is a no-op, which is why
   * this returns void rather than an error: a query that already answered has
   * nothing left to cancel.
   */
  cancelQuery(input: IdeCancelQueryInput): void {
    this.#queries.get(`${input.sessionId}:${input.requestId}`)?.abort()
  }

  // --- Debug adapters ------------------------------------------------------

  #debugGroups(groups: DapLaunchInput['breakpoints'], root: string) {
    const normalized = normalizeDapBreakpointGroups(groups, path => this.#confine(path, root), process.platform === 'win32')
    if (normalized.length > 64 || normalized.some(group => group.items.length > 200) ||
        normalized.reduce((count, group) => count + group.items.length, 0) > 500) {
      throw new IdeServiceError('DAP_BREAKPOINT_LIMIT', 'Use at most 500 breakpoints across 64 files, with up to 200 in one file.')
    }
    return normalized
  }

  async launchDap(input: DapLaunchInput, context: DapLaunchContext = {}): Promise<DapSession> {
    const workspaceRoot = this.#requireWorkspace()
    this.#requireTrusted(workspaceRoot)
    input = { ...input, breakpoints: this.#debugGroups(input.breakpoints, workspaceRoot) }
    const generation = this.#workspaceGeneration
    const program = this.#confine(input.program, workspaceRoot)
    // A built .NET DLL has no editor extension mapping; main supplies 'csharp'.
    const languageId = context.languageId ?? languageIdForPath(program)
    if (languageId === null) {
      throw new IdeServiceError('IDE_UNSUPPORTED_LANGUAGE', `No debug adapter mapping for "${program}".`)
    }
    // The caller may choose a confined working directory (a nested project needs
    // ITS directory as the debuggee cwd), but it can never escape the workspace.
    let launchCwd = workspaceRoot
    if (context.cwd !== undefined) {
      const absolute = resolve(context.cwd)
      const inside = relative(resolve(workspaceRoot), absolute)
      if (inside.startsWith('..') || isAbsolute(inside)) {
        throw new IdeServiceError('DAP_CWD_OUTSIDE', 'The debug working directory is outside the workspace.')
      }
      let isDirectory = false
      try {
        isDirectory = statSync(absolute).isDirectory()
      } catch {
        isDirectory = false
      }
      if (!isDirectory) throw new IdeServiceError('DAP_CWD_MISSING', 'The debug working directory does not exist.')
      launchCwd = await realpath(absolute)
      this.#confine(launchCwd, await realpath(workspaceRoot))
    }

    const launchEnvironment = sanitiseEnv({ ...(context.environmentSnapshot ?? this.#childEnv()) })
    const probeOptions = { workspaceRoot, env: launchEnvironment }
    const candidates = dapServersFor(languageId, probeOptions)
    // Honour an adapter MAIN validated when it is available (the native flow
    // probes versions before choosing LLDB vs GDB); otherwise take the first.
    // Mixed mode uses the same managed launch contract but owns its adapter.
    const chosen = context.mixed ? candidates.find(candidate=>candidate.id==='netcoredbg') :
      candidates.find((candidate) => candidate.id === input.adapterId && candidate.available)
      ?? (context.strictAdapterId === true || input.adapterId === 'lldb-dap' || input.adapterId === 'gdb' ? undefined : candidates.find((candidate) => candidate.available))
    if (chosen === undefined) {
      const first = candidates[0]
      const hint = first === undefined ? '' : ` Install it with: ${first.installHint}`
      throw new IdeServiceError(
        'DAP_ADAPTER_MISSING',
        `No debug adapter for ${languageId} is installed on this computer.${hint}`
      )
    }

    const spec = findServerSpec(chosen.id)
    if (spec === null || (spec.transport === 'tcp' && spec.tcpArgs === undefined)) {
      throw new IdeServiceError('DAP_ADAPTER_MISSING', `Adapter "${chosen.id}" has no launch configuration.`)
    }
    if (chosen.id === 'netcoredbg') {
      let targetExists = false
      try { targetExists = statSync(program).isFile() } catch { targetExists = false }
      if (!targetExists) throw new IdeServiceError('DAP_TARGET_MISSING', 'The managed debug target does not exist. Build the project before launching the debugger.')
    }

    const nativeAdapter = chosen.id === 'lldb-dap' || chosen.id === 'gdb'
    const assertOwned = (): void => {
      this.#requireTrusted(workspaceRoot)
      if (this.#shuttingDown || this.#getWorkspaceRoot() !== workspaceRoot || this.#workspaceGeneration !== generation) throw new IdeServiceError('E-NATIVE-WORKSPACE-CHANGED', 'The owning workspace changed while the debugger was starting.')
    }
    if (nativeAdapter) {
      const executable = resolveExecutable(spec.command, probeOptions)
      if (executable === null) throw new IdeServiceError('E-NATIVE-ADAPTER-MISSING', 'The selected native adapter no longer exists.')
      const probe = await probeNativeAdapter(chosen.id as 'lldb-dap' | 'gdb', executable, launchEnvironment)
      if (!probe.identityValid || !probe.transportVerified) throw new IdeServiceError(probe.code ?? 'E-NATIVE-TRANSPORT-UNSUPPORTED', probe.note)
      validateNativeDebugTarget(workspaceRoot, program, { adapterId: chosen.id as 'lldb-dap' | 'gdb', adapterPath: executable })
    }
    assertOwned()
    const id = randomUUID()
    this.#ensureDapCapacity()
    const stderr: string[] = []

    // The two adapter kinds differ ONLY in how the DAP stream is produced: a
    // third-party process reached over TCP, or the in-process bridge in this
    // codebase. Everything below (session state, breakpoint ordering, events,
    // recording) is shared, so the UI cannot tell them apart.
    let client: DapClient
    let child: ChildProcess | null
    let toolchainId: string | null
    /** Set once the session exists; the bridge can emit output only after launch. */
    let sessionOutputSink: ((text: string, category: 'stdout' | 'stderr') => void) | null = null
    let jvmLaunch: Record<string, unknown> | null = null
    let jvmClasses: string | null = null
    let jit:PortableJit|undefined
    if(context.mixed && context.portableJit){
      const job=windowsTaskJobPath()
      const executable=resolveExecutable('lldb-dap',probeOptions)
      if(!job)throw Error('SXCLAW is missing task-job.exe. Repair or reinstall SXCLAW to restore the Windows task runner.')
      if(!executable)throw Error('Install the Windows x64 LLVM debugger and put lldb-dap.exe on PATH.')
      const probe=await probeNativeAdapter('lldb-dap',executable,launchEnvironment)
      if(!probe.identityValid || !probe.transportVerified)throw Error(probe.note)
      const groups=input.breakpoints.map(g=>({path:this.#confine(g.path,workspaceRoot),items:g.items}))
      jit=await prepareJit(program,groups,assertOwned,workspaceRoot)
      const cleanup=jit.cleanup
      try{
        assertOwned()
        const adapter=spawn(job,['--stdio-argv',executable],{cwd:launchCwd,stdio:'pipe',windowsHide:true,env:launchEnvironment})
        adapter.once('close',()=>{void cleanup()})
        adapter.stderr.on('data',(data:Buffer)=>pushTail(stderr,data.toString('utf8')))
        client=new DapClient(stdioDapTransport(adapter,4000),{requestTimeoutMs:60000})
        child=adapter
        toolchainId=null
      }catch(error){await cleanup();throw error}
    }else if(context.mixed){
      const adapter=await prepareMixedAdapter(workspaceRoot,program,launchEnvironment,assertOwned)
      adapter.stderr.on('data',(data:Buffer)=>pushTail(stderr,data.toString('utf8')))
      client=new DapClient(stdioDapTransport(adapter,12000),{requestTimeoutMs:60000})
      child=adapter
      toolchainId=null
    } else if (chosen.id === 'jvm-jdi') {
      for (const key of Object.keys(launchEnvironment)) if (/^(?:JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|CLASSPATH|JAVA_OPTS|GRADLE_OPTS)$/iu.test(key)) delete launchEnvironment[key]
      const home = launchEnvironment.JAVA_HOME
      const jdk = home ? readJdkRelease(home) : null
      if (!jdk || jdk.major < 17) throw new IdeServiceError('DAP_JDK_MISSING', 'JVM debugging requires an approved JDK17+ with JDI.')
      if (context.jvmAttachPort !== undefined) {
        if (!Number.isInteger(context.jvmAttachPort) || context.jvmAttachPort < 1 || context.jvmAttachPort > 65535) throw new IdeServiceError('DAP_ATTACH_INVALID', 'JVM attach requires an explicit loopback port.')
        jvmLaunch = { port: context.jvmAttachPort, sourcePaths: [...(context.jvmSourcePaths ?? [workspaceRoot])] }
      } else if (context.jvmMainClass !== undefined && context.jvmClassPaths !== undefined) {
        jvmLaunch = { mainClass: context.jvmMainClass, classPaths: [...context.jvmClassPaths], sourcePaths: [...(context.jvmSourcePaths ?? [workspaceRoot])], args: input.args }
      } else {
        if (!program.endsWith('.java')) throw new IdeServiceError('DAP_JVM_BUILD_REQUIRED', 'Build the Kotlin/JVM project and supply its main class and compiled classpath before debugging.')
        const source = await jvmSourceLaunch(program, workspaceRoot)
        const output = await mkdtemp(join(tmpdir(), 'sxclaw-java-debug-'))
        jvmClasses = output
        const compile = await spawnTool(jdk.javacPath, ['-g', '-proc:none', '-d', output, '-sourcepath', source.sourceRoot, program], 60_000, launchEnvironment, undefined, launchCwd)
        assertOwned()
        if (compile.exitCode !== 0) {
          await (await import('node:fs/promises')).rm(output, { recursive: true, force: true })
          throw new IdeServiceError('DAP_JVM_COMPILE', `Java debug compilation failed. ${compile.stderr.slice(-2000)}`)
        }
        jvmLaunch = { mainClass: source.mainClass, classPaths: [output], sourcePaths: [source.sourceRoot], args: input.args }
      }
      assertOwned()
      const adapter = await startJvmDebugAdapter(launchEnvironment, launchCwd)
      child = adapter.child
      const classes = jvmClasses
      if (classes !== null) adapter.child.once('close', () => { void import('node:fs/promises').then(fs => fs.rm(classes, { recursive: true, force: true })).catch(() => undefined) })
      adapter.child.stderr?.on('data', (chunk: Buffer) => pushTail(stderr, chunk.toString('utf8')))
      const transport = stdioDapTransport(adapter.child)
      let cleaned = false
      const cleanup = async (): Promise<void> => { if (cleaned) return; cleaned = true; await context.onDebugDispose?.() }
      adapter.child.once('close', () => { void cleanup().catch(() => undefined) })
      client = new DapClient({ ...transport, dispose: async () => { try { await transport.dispose() } finally { await cleanup() } } })
      toolchainId = this.#toolchainIdForPath?.(jdk.javaPath) ?? null
    } else if (spec.transport === 'in-process') {
      const bridge = new NodeInspectorAdapter({
        nodeExecutable: process.execPath,
        env: { ...launchEnvironment, ...(context.env ?? {}) },
        // An in-process adapter has no child process whose output the app could
        // otherwise see, so the debuggee's output becomes the session's tail.
        onOutput: (output, category) => {
          pushTail(stderr, output)
          sessionOutputSink?.(output, category)
        }
      })
      client = new DapClient({
        send: (payload) => { bridge.receive(payload) },
        onData: (handler) => { bridge.onMessage(handler) },
        onClose: (handler) => { bridge.onClose(handler) },
        dispose: async () => { await bridge.dispose() }
      })
      child = null
      toolchainId = null
    } else if (spec.transport === 'stdio') {
      // The adapter speaks DAP on its own stdin/stdout. Only its stderr is a
      // diagnostic tail; stdout belongs to the DAP transport.
      const executable = resolveExecutable(spec.command, probeOptions)
      if (executable === null) {
        throw new IdeServiceError('DAP_ADAPTER_MISSING', `Could not resolve "${spec.command}" for adapter "${chosen.id}".`)
      }
      const launchSpec = shimSpawn(executable, [...spec.args])
      // Flutter spawns a shell, daemon, compiler, DDS and the desktop app.
      // A Windows job owns the entire tree even if an intermediate shell exits.
      const job = spec.id === FLUTTER_ADAPTER_ID && process.platform === 'win32' ? windowsTaskJobPath() : null
      if (spec.id === FLUTTER_ADAPTER_ID && process.platform === 'win32' && job === null) {
        throw new IdeServiceError('DAP_PROCESS_OWNER_MISSING', 'The Windows debug process owner is missing. Repair the SXCLAW installation before launching Flutter.')
      }
      const adapterChild = spawn(job ?? launchSpec.file, job === null ? launchSpec.args : [launchSpec.verbatim ? '--stdio-verbatim' : '--stdio-argv', launchSpec.file, ...launchSpec.args], {
        cwd: workspaceRoot,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: job === null && launchSpec.verbatim === true,
        env: { ...launchEnvironment, ...launchSpec.env }
      })
      adapterChild.stderr?.on('data', (chunk: Buffer) => {
        pushTail(stderr, chunk.toString('utf8'))
      })
      child = adapterChild
      toolchainId = this.#toolchainIdForPath?.(executable) ?? null
      // Flutter cold-starts the Dart VM and may compile the target before
      // answering requests. Keep its lifecycle bounded without the generic
      // 20-second deadline interrupting a normal SDK startup or hot restart.
      client = new DapClient(stdioDapTransport(adapterChild), spec.id === FLUTTER_ADAPTER_ID ? { requestTimeoutMs: 120_000 } : {})
    } else {
      const port = await findFreePort()
      const tcpArgs = spec.tcpArgs?.(port, probeOptions) ?? null
      if (tcpArgs === null) {
        throw new IdeServiceError(
          'DAP_ADAPTER_MISSING',
          `Adapter "${chosen.id}" could not locate its entry point. Reinstall it with: ${spec.installHint}`
        )
      }
      const executable = resolveExecutable(spec.command, probeOptions)
      if (executable === null) {
        throw new IdeServiceError('DAP_ADAPTER_MISSING', `Could not resolve "${spec.command}" for adapter "${chosen.id}".`)
      }
      const launchSpec = shimSpawn(executable, tcpArgs)
      const adapterChild = spawn(launchSpec.file, launchSpec.args, {
        cwd: workspaceRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: launchSpec.verbatim === true,
        env: { ...launchEnvironment, ...launchSpec.env }
      })
      adapterChild.stderr?.on('data', (chunk: Buffer) => {
        pushTail(stderr, chunk.toString('utf8'))
      })
      adapterChild.stdout?.on('data', () => undefined)
      child = adapterChild
      toolchainId = this.#toolchainIdForPath?.(executable) ?? null
      try {
        client = await connectWithRetry(port, DAP_CONNECT_TIMEOUT_MS, () => {
          const tail = stderr.join('').trim()
          return tail.length > 0 ? `\nAdapter output:\n${tail}` : ''
        })
      } catch (error) {
        if (adapterChild.exitCode === null && adapterChild.signalCode === null) adapterChild.kill()
        throw error
      }
    }

    const session: DapSessionInternal = {
      id,
      ...(jit ? {jit} : {}),
      adapterId: jit ? 'lldb-dap' : context.mixed ? 'windows-mixed' : spec.dapAdapterId ?? spec.id,
      program,
      state: 'starting',
      error: null,
      startedAt: Date.now(),
      attached: context.jvmAttachPort !== undefined,
      endpoint: context.jvmAttachPort === undefined ? null : `tcp://127.0.0.1:${context.jvmAttachPort}`,
      launchInput: input,
      launchContext: context,
      breakpoints: [],
      threads: [],
      stackFrames: [],
      variables: [],
      scopes: [],
      // A pre-launch build log becomes the session's first Debug Console lines.
      output: (context.initialOutput ?? []).slice(-300).map((entry) => ({ ...entry })),
      outputTimer: null,
      lastStop: null,
      stderr,
      child,
      client,
      languageId,
      toolchainId,
      capabilities: {},
      crashCount: this.#storedCrashCount('dap', languageId, this.#dapCrashCounts),
      sawTermination: false,
      closing: false
    }

    sessionOutputSink = (text, category) => { this.#appendDapOutput(session, category, text) }

    this.#wireDapEvents(session)

    this.#dap.set(id, session)
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    this.#recordDap(languageId)

    try {
      assertOwned()
      const capabilities = await session.client.initialize(session.adapterId, jit || (nativeAdapter && chosen.id === 'lldb-dap') ? { sourceInitFile: false } : {})
      assertOwned()
      session.capabilities = advertisedCapabilities(capabilities)
      session.state = 'launching'
      this.#recordDap(languageId)

      if (!nativeAdapter && !capabilities.supportsConfigurationDoneRequest) {
        await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
      }

      // A Python interpreter named by launch.json must be a real file. It is
      // deliberately allowed outside the workspace (system Python, a venv), but
      // it is never a command line and never inferred.
      let pythonPath: string | undefined
      if (context.pythonPath !== undefined) {
        const candidate = resolve(context.pythonPath)
        let executable = false
        try { executable = statSync(candidate).isFile() } catch { executable = false }
        if (!executable) {
          throw new IdeServiceError('DAP_PYTHON_MISSING', `The Python interpreter "${context.pythonPath}" does not exist.`)
        }
        pythonPath = candidate
      }

      // Adapter-specific launch shape: NetCoreDbg reads `program` (a DLL is run
      // through dotnet), `cwd`, `args`, `stopAtEntry`, `justMyCode`. debugpy reads
      // `python`, `program`, `cwd`, `args`, `env`, `stopOnEntry` and `justMyCode`.
      // The Node adapter keeps the existing internal-console configuration.
      const nativeConfig = nativeLaunchConfig(chosen.id, {
        program,
        args: input.args,
        cwd: launchCwd,
        stopOnEntry: input.stopOnEntry,
        ...(context.env === undefined ? {} : { env: sanitiseEnv({ ...launchEnvironment, ...context.env }) })
      })
      const launchConfig = jit ? nativeLaunchConfig('lldb-dap',{program:jit.exe,args:input.args,cwd:launchCwd,stopOnEntry:false})! : (context.flutterDeviceId !== undefined && (chosen.id === FLUTTER_ADAPTER_ID || chosen.id === FLUTTER_ADAPTER_DAP_ID))
        ? flutterLaunchConfig({
            program,
            cwd: launchCwd,
            deviceId: context.flutterDeviceId,
            args: input.args,
            stopOnEntry: input.stopOnEntry
          })
        : chosen.id === 'netcoredbg'
          ? netcoredbgLaunchConfig({ program, args: input.args, cwd: launchCwd, stopOnEntry: input.stopOnEntry })
          : chosen.id === 'debugpy'
            ? {
                program,
                args: [...input.args],
                cwd: launchCwd,
                stopOnEntry: input.stopOnEntry,
                console: 'internalConsole',
                justMyCode: context.justMyCode !== false,
                ...(pythonPath === undefined ? {} : { python: pythonPath }),
                ...(context.env === undefined ? {} : { env: { ...context.env } })
              }
            : nativeConfig ?? {
                program,
                args: [...input.args],
                cwd: launchCwd,
                stopOnEntry: input.stopOnEntry,
                console: 'internalConsole',
                // Without this the adapter tries to open an interactive terminal.
                noDebug: false
              }
      if (chosen.id === 'jvm-jdi' && jvmLaunch !== null) {
        if (context.jvmAttachPort !== undefined) {
          await session.client.attach(jvmLaunch)
          await session.client.waitForInitialized(20_000)
          assertOwned()
          await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
          await session.client.configurationDoneOrThrow()
        } else {
          await configureNativeDap({ client: session.client, launch: jvmLaunch, supportsConfigurationDone: true, applyBreakpoints: async () => { await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot) }, assertOwned })
        }
      } else if (nativeAdapter || chosen.id === 'debugpy' || chosen.id === 'netcoredbg' || session.adapterId === FLUTTER_ADAPTER_DAP_ID) {
        await configureNativeDap({ client: session.client, initializedTimeout:context.mixed? (jit?60000:120000):20000,
          ...(context.mixed && !jit ? {launchTimeout:120000} : {}), launch: launchConfig, supportsConfigurationDone: capabilities.supportsConfigurationDoneRequest, applyBreakpoints: async () => { await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot) }, assertOwned })
      } else {
        const launched = await withTimeout(session.client.launch(launchConfig), DAP_LAUNCH_TIMEOUT_MS)
        if (!launched.ok) throw new IdeServiceError('DAP_LAUNCH_TIMEOUT', 'The debug adapter did not complete launch within 20 seconds.')
        if (capabilities.supportsConfigurationDoneRequest) {
          await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
          await session.client.configurationDoneOrThrow()
        }
      }

      // A short program may already have finished (or the target disconnected)
      // while the launch handshake was still running. Asking it for threads then
      // throws "not connected" and used to overwrite the truthful terminal state
      // with a false failure, so the UI reported a crash for a clean exit.
      if (!session.sawTermination && !session.client.closed && !dapTerminal(session)) {
        session.threads = (await session.client.threads()).map((thread) => ({ ...thread }))
        // A launch with no entry stop and no breakpoint has no stop to wait for.
        // Blocking the launch reply on that timeout made the SECOND debugger
        // launch in a session appear to take 12 s.
        if (input.stopOnEntry || input.breakpoints.length > 0) {
          await this.#settleInitialStop(session, DAP_STOP_TIMEOUT_MS)
        } else if (session.state === 'launching') {
          session.state = 'running'
        }
      }
    } catch (error) {
      if (session.state !== 'exited' && session.state !== 'disconnected' || !session.sawTermination) {
        session.state = 'failed'
        session.error = describeFailure(error, session.stderr)
      }
      session.closing = true
      try { await this.#disconnectDap(session, true) } catch { await session.client.dispose().catch(() => undefined) }
      if (session.child !== null && session.child.exitCode === null && session.child.signalCode === null) session.child.kill()
    }

    this.#recordDap(languageId)
    if (this.#dap.get(id) === session && this.#getWorkspaceRoot() === workspaceRoot) this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  /**
   * Bound live debug sessions. The contract carries at most 16; repeated launches
   * used to accumulate ended rows until `listDapSessions` failed validation.
   * Ended sessions are dropped oldest-first; if every slot is live, refuse.
   */
  #ensureDapCapacity(): void {
    if (this.#dap.size < 16) return
    for (const [id, session] of [...this.#dap.entries()]) {
      if (!dapTerminal(session)) continue
      if (session.outputTimer !== null) { clearTimeout(session.outputTimer); session.outputTimer = null }
      this.#dap.delete(id)
      if (this.#dap.size < 16) return
    }
    throw new IdeServiceError('DAP_SESSION_LIMIT', 'Sixteen debug sessions are already open. Disconnect one before starting another.')
  }

  /**
   * Attach to a Node process SXCLAW did NOT launch.
   *
   * Only the built-in inspector adapter can attach, only to a loopback endpoint,
   * and the endpoint must identify itself as Node. The session records that it is
   * attached so disconnect never signals `terminateDebuggee` and never kills.
   */
  /**
   * Attach to an external Python process through the real debugpy adapter.
   *
   * SXCLAW owns the `debugpy.adapter` child it spawns for the DAP conversation,
   * but NOT the debuggee. Disconnect therefore sends `terminateDebuggee: false`,
   * and the only process this method may kill is its own adapter child.
   */
  async #attachDebugpy(
    workspaceRoot: string,
    input: DapAttachInput,
    spec: IdeServerSpec
  ): Promise<DapSession> {
    if (input.port === null || input.url !== null) {
      throw new IdeServiceError('DAP_ATTACH_INVALID', 'Python attach needs an explicit loopback debugpy port.')
    }
    const port = input.port
    const endpoint = validateInspectorEndpoint({ port, url: null })
    for (const existing of this.#dap.values()) {
      if (existing.endpoint === null) continue
      if (!['starting', 'launching', 'running', 'stopped'].includes(existing.state)) continue
      if (sessionEndpointLabel(existing.endpoint) === endpoint.label) {
        throw new IdeServiceError('DAP_ALREADY_ATTACHED', `SXCLAW is already attached to ${endpoint.label}. Detach that session before attaching again.`)
      }
    }
    // `python -m debugpy --listen <port>` starts the target's own debug adapter
    // and listens on that port. SXCLAW connects its DAP client to it directly;
    // spawning another debugpy.adapter here would wait for a server forever.
    const id = randomUUID()
    this.#ensureDapCapacity()
    const stderr: string[] = []
    let client: DapClient
    try {
      client = await connectWithRetry(port, DAP_CONNECT_TIMEOUT_MS, () => '')
    } catch {
      throw new IdeServiceError(
        'DAP_ATTACH_UNREACHABLE',
        `No debugpy listener answered at 127.0.0.1:${port}. Start the target with: python -m debugpy --listen 127.0.0.1:${port} --wait-for-client <program>.`
      )
    }
    const session: DapSessionInternal = {
      id,
      adapterId: spec.dapAdapterId ?? spec.id,
      program: '',
      state: 'starting',
      error: null,
      startedAt: Date.now(),
      attached: true,
      endpoint: `tcp://127.0.0.1:${port}`,
      launchInput: null,
      launchContext: {},
      breakpoints: [],
      threads: [],
      stackFrames: [],
      variables: [],
      scopes: [],
      output: [],
      outputTimer: null,
      lastStop: null,
      stderr,
      // The target owns its debug adapter; SXCLAW owns only the DAP connection.
      child: null,
      client,
      languageId: 'python',
      toolchainId: null,
      capabilities: {},
      crashCount: this.#storedCrashCount('dap', 'python', this.#dapCrashCounts),
      sawTermination: false,
      closing: false
    }
    this.#wireDapEvents(session)
    this.#dap.set(id, session)
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    this.#recordDap('python')
    try {
      const capabilities = await session.client.initialize(session.adapterId)
      session.capabilities = advertisedCapabilities(capabilities)
      session.state = 'launching'
      if (!capabilities.supportsConfigurationDoneRequest) {
        await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
      }
      // debugpy's attach response is deferred until configurationDone releases
      // the waiting target. Start the request, configure breakpoints, release the
      // target, THEN await the attach response — awaiting first deadlocks.
      const attachPromise = session.client.attach({
        connect: { host: '127.0.0.1', port },
        justMyCode: true
      })
      if (capabilities.supportsConfigurationDoneRequest) {
        await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
        await session.client.configurationDone()
      }
      const attached = await withTimeout(attachPromise, DAP_LAUNCH_TIMEOUT_MS)
      if (!attached.ok) {
        throw new IdeServiceError(
          'DAP_ATTACH_TIMEOUT',
          `The debugpy target at 127.0.0.1:${port} did not answer the attach request within ${Math.round(DAP_LAUNCH_TIMEOUT_MS / 1_000)}s. Confirm it was started with python -m debugpy --listen 127.0.0.1:${port} --wait-for-client.`
        )
      }
      if (!capabilities.supportsConfigurationDoneRequest) {
        await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
      }
      if (!session.sawTermination && !session.client.closed && !dapTerminal(session)) {
        session.threads = (await session.client.threads()).map((thread) => ({ ...thread }))
        if (input.breakpoints.length > 0) await this.#settleInitialStop(session, DAP_ATTACH_STOP_TIMEOUT_MS)
        else if (session.state === 'launching') session.state = 'running'

      }
    } catch (error) {
      if (!session.sawTermination && !session.client.closed && !dapTerminal(session)) {
        session.state = 'failed'
        session.error = describeFailure(error, session.stderr)
      }
    }
    this.#recordDap('python')
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  async attachDap(input: DapAttachInput): Promise<DapSession> {
    const workspaceRoot = this.#requireWorkspace()
    this.#requireTrusted(workspaceRoot)
    input = { ...input, breakpoints: this.#debugGroups(input.breakpoints, workspaceRoot) }
    const spec = findServerSpec(input.adapterId)
    if (spec !== null && spec.id === 'debugpy' && spec.transport === 'tcp') {
      return await this.#attachDebugpy(workspaceRoot, input, spec)
    }
    if (spec === null || spec.transport !== 'in-process') {
      throw new IdeServiceError(
        'DAP_ATTACH_UNSUPPORTED',
        `Adapter "${input.adapterId}" cannot attach to a running process in this build. Node and Python attach are supported; use Launch for ${input.adapterId}.`
      )
    }
    const endpoint = validateInspectorEndpoint({ port: input.port, url: input.url })
    for (const existing of this.#dap.values()) {
      if (existing.endpoint === null) continue
      if (!['starting', 'launching', 'running', 'stopped'].includes(existing.state)) continue
      if (sessionEndpointLabel(existing.endpoint) === endpoint.label) {
        throw new IdeServiceError('DAP_ALREADY_ATTACHED', `SXCLAW is already attached to ${endpoint.label}. Detach that session before attaching again.`)
      }
    }

    const id = randomUUID()
    this.#ensureDapCapacity()
    const stderr: string[] = []
    const bridge = new NodeInspectorAdapter({
      nodeExecutable: process.execPath,
      env: this.#childEnv(),
      onOutput: (output) => { pushTail(stderr, output) }
    })
    const client = new DapClient({
      send: (payload) => { bridge.receive(payload) },
      onData: (handler) => { bridge.onMessage(handler) },
      onClose: (handler) => { bridge.onClose(handler) },
      dispose: async () => { await bridge.dispose() }
    })
    const session: DapSessionInternal = {
      id,
      adapterId: spec.dapAdapterId ?? spec.id,
      program: '',
      state: 'starting',
      error: null,
      startedAt: Date.now(),
      attached: true,
      endpoint: endpoint.url ?? `ws://127.0.0.1:${endpoint.port as number}/`,
      launchInput: null,
      launchContext: {},
      breakpoints: [],
      threads: [],
      stackFrames: [],
      variables: [],
      scopes: [],
      output: [],
      outputTimer: null,
      lastStop: null,
      stderr,
      child: null,
      client,
      languageId: 'javascript',
      toolchainId: null,
      capabilities: {},
      crashCount: this.#storedCrashCount('dap', 'javascript', this.#dapCrashCounts),
      sawTermination: false,
      closing: false
    }
    this.#wireDapEvents(session)
    this.#dap.set(id, session)
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    this.#recordDap('javascript')

    try {
      const capabilities = await session.client.initialize(session.adapterId)
      session.capabilities = advertisedCapabilities(capabilities)
      session.state = 'launching'
      this.#recordDap('javascript')
      await session.client.attach({
        ...(input.port === null ? {} : { port: input.port }),
        ...(input.url === null ? {} : { url: input.url })
      })
      await this.#applyBreakpoints(session, input.breakpoints, workspaceRoot)
      if (capabilities.supportsConfigurationDoneRequest) await session.client.configurationDone()
      // An attached process can finish (or be displaced) during the handshake;
      // keep the truthful terminal state instead of inventing a failure.
      if (!session.sawTermination && !session.client.closed && !dapTerminal(session)) {
        session.threads = (await session.client.threads()).map((thread) => ({ ...thread }))
        // A process that was already running has no stop to report; one paused by
        // --inspect-brk starts executing once configurationDone releases it.
        if (input.breakpoints.length > 0) await this.#settleInitialStop(session, DAP_ATTACH_STOP_TIMEOUT_MS)
        else if (session.state === 'launching') session.state = 'running'

      }
    } catch (error) {
      if (!session.sawTermination && !session.client.closed && !dapTerminal(session)) {
        session.state = 'failed'
        session.error = describeFailure(error, session.stderr)
      }
    }

    this.#recordDap('javascript')
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  listDapSessions(): readonly DapSession[] {
    return [...this.#dap.values()].map((session) => this.#dapContract(session))
  }

  /** Replace the breakpoints for ONE file while the session is live. */
  async setDapBreakpoints(input: DapSetBreakpointsInput): Promise<DapSession> {
    // A DAP write replaces a complete source. Keep even rapid edits in order.
    const session = this.#requireDap(input.sessionId)
    const pending = (session.breakpointWrite ?? Promise.resolve()).then(() => this.#replaceBreakpoints(input))
    session.breakpointWrite = pending.then(() => undefined, () => undefined)
    return pending
  }

  async #replaceBreakpoints(input: DapSetBreakpointsInput): Promise<DapSession> {
    const workspaceRoot = this.#requireWorkspace()
    this.#requireTrusted(workspaceRoot)
    const session = this.#requireDap(input.sessionId)
    if (session.closing || !['running', 'stopped'].includes(session.state)) {
      throw new IdeServiceError('DAP_NOT_LIVE', 'Breakpoints can only be changed while the debug session is live.')
    }
    const source = this.#confine(input.path, workspaceRoot)
    const same = (path: string) => relative(source, path) === ''
    const path = session.breakpoints.find(bp => same(bp.path))?.path ?? source
    if(session.jit && /\.cs$/i.test(path))throw Error('Restart the LLDB JIT session to change C# breakpoints.')
    const requestedItems = normalizeDapSourceBreakpoints(input.breakpoints)
    const others = session.breakpoints.filter(bp => !same(bp.path))
    const next = session.launchInput?.breakpoints.filter(group => !same(group.path)) ?? []
    if (requestedItems.length) next.push({ path, items: requestedItems })
    this.#debugGroups(next, workspaceRoot)
    if (others.length + requestedItems.length > 500) throw new IdeServiceError('DAP_BREAKPOINT_LIMIT', 'Use at most 500 breakpoints.')
    const breakpoints = await session.client.setBreakpoints(path, requestedItems)
    if (this.#dap.get(session.id) !== session || this.#getWorkspaceRoot() !== workspaceRoot || session.closing || dapTerminal(session)) {
      throw new IdeServiceError('DAP_NOT_LIVE', 'The session ended while setting breakpoints.')
    }
    if (session.launchInput) session.launchInput = { ...session.launchInput, breakpoints: next }
    session.breakpoints = [
      ...others,
      ...breakpoints.slice(0, requestedItems.length).map((breakpoint, index) => {
        // DAP response order matches the request even when a line relocates.
        const requested = requestedItems[index]
        return {
          id: breakpoint.id,
          verified: breakpoint.verified,
          line: breakpoint.line,
          path,
          condition: requested?.condition ?? null,
          logMessage: requested?.logMessage ?? null,
          message: breakpoint.message ?? null
        }
      })
    ]
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  /** Evaluate an expression in the selected frame, or in the global context. */
  async evaluateDap(input: DapEvaluateInput): Promise<DapEvaluateData> {
    const session = this.#requireDap(input.sessionId)
    if (!['stopped', 'running'].includes(session.state)) {
      throw new IdeServiceError('DAP_NOT_LIVE', 'The debug session is not running, so there is nothing to evaluate.')
    }
    if(session.jit && session.stackFrames[0]?.sourcePath?.toLowerCase().endsWith('.cs')){
      if(session.state!=='stopped'||(input.frameId!=null && input.frameId!==session.stackFrames[0]?.id))
        throw new IdeServiceError('DAP_JIT_VALUE','Select the stopped managed frame to evaluate its locals.')
      try {
        return {result:watchScalar(input.expression,session.variables),type:'scalar',variablesReference:0}
      } catch(error) {
        throw new IdeServiceError('DAP_JIT_VALUE',error instanceof Error?error.message:'Unsupported watch.')
      }
    }
    return await session.client.evaluate(input.expression, input.frameId)
  }

  /** Sample the top of independent DAP stacks only on an explicit request.
   * No stepping, evaluation or polling of running programs. Some adapters
   * suspend a single thread, so an empty stack stays explicitly unavailable. */
  async #inspectThreads(session: DapSessionInternal, target?: {threadId: number; snapshotId: string}): Promise<DapSession> {
    const stop = session.lastStop
    const previous = session.threadInspection
    const root = this.#getWorkspaceRoot()
    const check = (): void => {
      if (!stop || !root || this.#getWorkspaceRoot() !== root || this.#dap.get(session.id) !== session ||
          session.state !== 'stopped' || session.lastStop !== stop || session.closing ||
          session.threadInspection !== previous) {
        throw new IdeServiceError('DAP_STALE_THREADS', 'Pause the program and refresh the thread list.')
      }
    }
    check()
    await this.#dapFrameRefresh.get(session)?.pending
    check()
    if (target) {
      if (!previous?.canSelect || previous.id !== target.snapshotId ||
          !session.threads.some(t => t.id === target.threadId)) {
        throw new IdeServiceError('DAP_THREAD_UNAVAILABLE', 'Refresh the paused threads before selecting one.')
      }
      const raw = await session.client.stackTrace(target.threadId)
      check()
      if (!raw.length) throw new IdeServiceError('DAP_THREAD_RUNNING', 'The adapter returned no paused frames for this thread.')
      const frames = raw.slice(0, 200).map(frame => ({
        ...frame, sourcePath: frame.sourcePath === null ? null : toDisplayPathOrNull(frame.sourcePath, root!)
      }))
      const scopes = (await session.client.scopes(frames[0]!.id)).slice(0, 20)
      check()
      const ref = scopes[0]?.variablesReference
      const variables = ref ? (await session.client.variables(ref)).slice(0, 500) : []
      check()
      session.stackFrames = frames
      session.scopes = scopes.map(s => ({name:s.name,variablesReference:s.variablesReference}))
      session.variables = variables.map(v => ({...v}))
      session.threadInspection = {...previous, selected:target.threadId}
    } else {
      const reported = await session.client.threads()
      check()
      const selected = previous?.selected ?? stop!.threadId
      const threads = [...new Map(reported.filter(t => Number.isSafeInteger(t.id))
        .map(t => [t.id,{id:t.id,name:(t.name || 'Thread ' + t.id).slice(0,200)}])).values()]
      threads.sort((a,b) => Number(b.id === selected) - Number(a.id === selected))
      const stacks: {id:number; frames:string[]}[] = []
      const budget = Date.now()+6000
      for (let i=0; i<Math.min(threads.length,32) && Date.now()<budget; i+=4) {
        const batch = await Promise.all(threads.slice(i,i+4).map(async thread => {
          try {
            const result = await withTimeout(session.client.stackTrace(thread.id,12), 1600)
            const frames = result.ok ? result.value.slice(0,12).map(frame => {
              const path = frame.sourcePath && toDisplayPathOrNull(frame.sourcePath, root!)
              return ((frame.name || 'Unknown') + (path ? ' · '+path+':'+frame.line : '')).slice(0,512)
            }) : []
            return {id:thread.id,frames}
          } catch { return {id:thread.id,frames:[]} }
        }))
        check()
        stacks.push(...batch)
      }
      session.threads = threads.slice(0,100)
      session.threadInspection = {
        id:randomUUID(), selected, total:threads.length, stacks,
        canSelect:!session.jit && session.adapterId !== 'windows-mixed'
      }
    }
    const result = this.#dapContract(session)
    this.#onEvent({type:'dap',session:result})
    return result
  }

  async selectFrame(input: DapFrameInput): Promise<DapSession> {
    const session = this.#requireDap(input.sessionId)
    if(session.jit && input.frameId<0 && session.stackFrames.some(frame=>frame.id===input.frameId)){
      session.variables=[]
      session.scopes=[]
      return this.#dapContract(session)
    }
    if(session.jit && session.stackFrames[0]?.sourcePath?.toLowerCase().endsWith('.cs')){
      const thread=session.lastStop?.threadId
      if(thread)session.variables=(await session.jit.stopped(thread))?.variables??[]
      return this.#dapContract(session)
    }
    const stop = session.lastStop
    const inspection = session.threadInspection
    const scopes = await session.client.scopes(input.frameId)
    const reference = input.variablesReference ?? scopes[0]?.variablesReference ?? null
    const values = reference === null ? [] : await session.client.variables(reference)
    if (session.lastStop !== stop || session.threadInspection !== inspection || session.state !== 'stopped' || session.closing) {
      throw new IdeServiceError('DAP_STALE_FRAME','The selected frame changed during inspection.')
    }
    session.scopes = scopes.map(scope => ({name:scope.name, variablesReference:scope.variablesReference}))
    session.variables = values.map(variable => ({ ...variable }))
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  async controlDap(input: DapControl): Promise<DapSession> {
    const session = this.#requireDap(input.sessionId)
    if (input.action === 'inspect-threads') return this.#inspectThreads(session)
    if (input.action === 'select-thread') return this.#inspectThreads(session,input)
    const managed=session.jit && session.stackFrames[0]?.sourcePath?.toLowerCase().endsWith('.cs')

    // Restart is a service-level operation: it ends this execution and launches a
    // fresh one from the SAME validated config. It needs no thread, and it never
    // applies to an attached (externally owned) process.
    if (input.action === 'restart') {
      await session.breakpointWrite
      this.#requireDap(input.sessionId)
      if (session.attached || session.launchInput === null) {
        throw new IdeServiceError(
          'DAP_RESTART_UNSUPPORTED',
          'Only a process SXCLAW launched can be restarted. Detach and attach again for an externally started process.'
        )
      }
      // Remove first: a concurrent restart then gets DAP_NOT_FOUND instead of
      // racing two live clients against one session.
      this.#dap.delete(session.id)
      session.closing = true
      session.sawTermination = true
      if (session.outputTimer !== null) { clearTimeout(session.outputTimer); session.outputTimer = null }
      try {
        await this.#disconnectDap(session, true)
      } catch {
        // Adapter may already be gone.
      }
      if (session.child !== null && session.child.exitCode === null) session.child.kill()
      session.state = 'disconnected'
      // The old row is discarded by main; the renderer drops it on this event.
      this.#onEvent({ type: 'dap-removed', sessionId: session.id })
      this.#recordDap(session.languageId)
      return await this.launchDap(session.launchInput, session.launchContext)
    }

    const threadId = session.threadInspection?.selected ?? session.lastStop?.threadId ?? session.threads[0]?.id ?? null

    // Every action but disconnect needs a thread; saying so beats issuing a
    // request the adapter is certain to reject.
    if (input.action !== 'disconnect' && threadId === null) {
      throw new IdeServiceError(
        'DAP_NO_THREAD',
        'The adapter has not reported a thread yet, so there is nothing to resume, pause, or step.'
      )
    }

    const managedStep=managed && (input.action==='step-over'||input.action==='step-in'||input.action==='step-out')?input.action:false
    switch (managedStep?'continue':input.action) {
      case 'continue': {
        const previousStop = session.lastStop
        if(managed)await session.jit!.resume(threadId as number,managedStep)
        try{
          await session.client.continue_(threadId as number)
        }catch(error){
          if(managedStep)await session.jit!.resume(threadId as number,false)
          throw error
        }
        // A fast target can stop again (or exit) before replying to continue.
        if (session.lastStop === previousStop && !dapTerminal(session)) {
          delete session.threadInspection
          session.state = 'running'
          session.stackFrames = []
          session.variables = []
          session.scopes = []
        }
        break
      }
      case 'pause':
        await session.client.pause(threadId as number)
        session.state = 'stopped'
        break
      case 'step-over':
      case 'step-in':
      case 'step-out': {
        const tid = threadId as number
        const previousStop = session.lastStop
        if (input.action === 'step-over') await session.client.stepOver(tid)
        else if (input.action === 'step-in') await session.client.stepIn(tid)
        else await session.client.stepOut(tid)
        // Adapters can stop before replying to next/stepIn/stepOut. In that case
        // use the stop already delivered to the event handler, without waiting
        // for (or issuing) a second step.
        if (session.lastStop === previousStop && !dapTerminal(session)) {
          delete session.threadInspection
          session.state = 'running'
          session.stackFrames = []
          session.variables = []
          session.scopes = []
          await this.#waitForDapStop(session, DAP_STOP_TIMEOUT_MS)
        }
        if (session.state === 'stopped' && session.lastStop !== previousStop && !session.stackFrames.length) {
          await this.#refreshFrame(session)
        }
        break
      }
      case 'disconnect':
        // The intentional close owns the child's exit; the exit handler must not
        // turn it into a crash. An ATTACHED process is not ours: detach only.
        session.closing = true
        session.sawTermination = true
        if (session.outputTimer !== null) { clearTimeout(session.outputTimer); session.outputTimer = null }
        try {
          await this.#disconnectDap(session, !session.attached)
        } finally {
          // An attached session still owns ITS adapter child. Kill only that
          // adapter; terminateDebuggee:false above leaves the debuggee alive.
          if (session.child !== null && session.child.exitCode === null) session.child.kill()
        }
        session.state = 'disconnected'
        break
    }

    this.#recordDap(session.languageId)
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  /**
   * Flutter's official adapter exposes hot reload/restart as custom DAP
   * requests. Only the two documented commands are allowed; the adapter keeps
   * its own appId. A timeout or adapter error is a reported failure, never a
   * silent success.
   */
  async flutterCommand(sessionId: string, command: FlutterCustomCommand): Promise<DapSession> {
    const session = this.#requireDap(sessionId)
    if (session.adapterId !== FLUTTER_ADAPTER_DAP_ID) {
      throw new IdeServiceError('DAP_FLUTTER_UNAVAILABLE', 'This debug session is not a Flutter session.')
    }
    if (dapTerminal(session)) {
      throw new IdeServiceError('DAP_SESSION_TERMINAL', `The Flutter session is already ${session.state}.`)
    }
    const request = flutterCustomRequest(command)
    const result = await withTimeout(session.client.customRequest(request.command, request.args), 120_000)
    if (!result.ok) {
      throw new IdeServiceError('DAP_FLUTTER_TIMEOUT', `Flutter ${command} did not answer within 120 s.`)
    }
    this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    return this.#dapContract(session)
  }

  // --- Lifecycle -----------------------------------------------------------

  async #disconnectDap(session: DapSessionInternal, terminateDebuggee: boolean): Promise<void> {
    // Dart's disconnect is forceful; terminate first gives flutter run a chance
    // to stop the app on the device. The owned Windows job bounds crash/hang
    // cleanup independently of the adapter's response or shell lifetime.
    if (terminateDebuggee && session.adapterId === FLUTTER_ADAPTER_DAP_ID && !session.client.closed) {
      try { await session.client.customRequest('terminate', {}, 5_000) } catch { /* Disconnect and job disposal still own cleanup. */ }
    }
    try {
      await session.client.disconnect({ terminateDebuggee })
    } finally {
      if(session.jit){
        if(session.child?.exitCode===null && session.child.signalCode===null)session.child.kill()
        await session.jit.cleanup()
      }
    }
  }

  /** Kill every server and adapter. Called on app quit. */
  async shutdown(): Promise<void> {
    this.#shuttingDown = true
    this.#workspaceGeneration += 1
    const lsp = [...this.#lsp.values()]
    const dap = [...this.#dap.values()]
    this.#lsp.clear()
    this.#dap.clear()
    await Promise.allSettled(lsp.map((session) => this.#disposeLsp(session)))
    await Promise.allSettled(dap.map(async (session) => {
      session.closing = true
      if (session.outputTimer !== null) { clearTimeout(session.outputTimer); session.outputTimer = null }
      try {
        await this.#disconnectDap(session, !session.attached)
      } catch {
        // Adapter may already be gone.
      }
      if (!session.attached && session.child !== null && session.child.exitCode === null) session.child.kill()
      session.state = 'disconnected'
    }))
    for (const language of new Set(dap.map((session) => session.languageId))) {
      this.#recordDap(language)
    }
  }

  // --- Internals -----------------------------------------------------------

  /**
   * A row left in an active state by a previous process is stale: no language
   * server or adapter survived the restart. Reconcile it to `stopped` before a new
   * session can overwrite the row, so a restart never shows a server that is not
   * running.
   */
  #reconcileStaleLanguageServices(): void {
    const recorder = this.#recorder
    if (recorder === undefined) return
    for (const kind of ['lsp', 'dap'] as const) {
      let rows: readonly EnvLanguageService[]
      try {
        rows = recorder.list(kind)
      } catch (error) {
        this.#onRecordError?.(error)
        continue
      }
      for (const row of rows) {
        if (row.state === 'stopped' || row.state === 'error' || row.state === 'disabled') continue
        try {
          recorder.save(kind, { ...row, state: 'stopped', capabilities: {}, updatedAt: Date.now() })
        } catch (error) {
          this.#onRecordError?.(error)
        }
      }
    }
  }

  #storedCrashCount(
    kind: IdeLanguageServiceKind,
    language: string,
    counts: Map<string, number>
  ): number {
    const known = counts.get(language)
    if (known !== undefined) return known
    let stored = 0
    try {
      stored = this.#recorder?.get(kind, language)?.crashCount ?? 0
    } catch (error) {
      this.#onRecordError?.(error)
    }
    counts.set(language, stored)
    return stored
  }

  #bumpCrash(
    kind: IdeLanguageServiceKind,
    language: string,
    counts: Map<string, number>
  ): number {
    const next = this.#storedCrashCount(kind, language, counts) + 1
    counts.set(language, next)
    return next
  }

  #saveLanguageService(
    kind: IdeLanguageServiceKind,
    language: string,
    state: EnvLanguageServiceState,
    capabilities: Record<string, unknown>,
    toolchainId: string | null,
    crashCount: number
  ): void {
    const recorder = this.#recorder
    if (recorder === undefined) return
    try {
      recorder.save(kind, {
        id: `${kind}:${language}`.slice(0, 64),
        language: language.slice(0, 60),
        toolchainId: toolchainId === null ? null : toolchainId.slice(0, 64),
        capabilities,
        state,
        crashCount,
        logRef: null,
        updatedAt: Date.now()
      })
    } catch (error) {
      this.#onRecordError?.(error)
    }
  }

  /** Aggregate every live LSP session for one language into its single E23 row. */
  #recordLsp(language: string): void {
    if (this.#recorder === undefined) return
    const sessions = [...this.#lsp.values()].filter((session) => session.languageId === language)
    const chosen =
      sessions.find((session) => session.state === 'ready') ??
      sessions.find((session) => session.state === 'starting') ??
      sessions.find((session) => session.state === 'failed')
    const state: EnvLanguageServiceState = chosen === undefined ? 'stopped' : lspRecorderState(chosen.state)
    this.#saveLanguageService(
      'lsp',
      language,
      state,
      state === 'error' || state === 'stopped' ? {} : chosen?.capabilities ?? {},
      chosen?.toolchainId ?? sessions[0]?.toolchainId ?? null,
      this.#storedCrashCount('lsp', language, this.#lspCrashCounts)
    )
  }

  /** Aggregate every live DAP session for one language into its single E23 row. */
  #recordDap(language: string): void {
    if (this.#recorder === undefined) return
    const sessions = [...this.#dap.values()].filter((session) => session.languageId === language)
    const chosen =
      sessions.find((session) => session.state === 'running' || session.state === 'stopped') ??
      sessions.find((session) => session.state === 'launching' || session.state === 'starting') ??
      sessions.find((session) => session.state === 'failed') ??
      sessions.find((session) => session.state === 'exited' || session.state === 'disconnected')
    const state: EnvLanguageServiceState = chosen === undefined ? 'stopped' : dapRecorderState(chosen.state)
    this.#saveLanguageService(
      'dap',
      language,
      state,
      state === 'error' || state === 'stopped' ? {} : chosen?.capabilities ?? {},
      chosen?.toolchainId ?? sessions[0]?.toolchainId ?? null,
      this.#storedCrashCount('dap', language, this.#dapCrashCounts)
    )
  }

  /**
   * Attach the session's adapter events to the contract. Shared by launch and
   * attach so both kinds report state, breakpoints and console output the same
   * way — the UI never has to know which kind it is looking at.
   */
  #wireDapEvents(session: DapSessionInternal): void {
    // An adapter process that dies before reporting a terminal event crashed. The
    // adapter's own `terminated`/`exited`/`closed` events are normal endings and are
    // handled below; only an exit nobody claimed is counted as a crash.
    session.child?.once('exit', () => {
      if (session.closing || session.sawTermination) return
      if (session.state === 'failed' || session.state === 'exited' || session.state === 'disconnected') return
      session.state = 'failed'
      session.error = describeFailure(new Error('The debug adapter exited unexpectedly.'), session.stderr)
      session.crashCount = this.#bumpCrash('dap', session.languageId, this.#dapCrashCounts)
      this.#recordDap(session.languageId)
      this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    })

    session.client.onEvent((name, body) => {
      // Restart removes the old session from #dap BEFORE disconnecting it. A late
      // `closed`/`exited` from that old adapter must not resurrect the row in the
      // renderer (which would leave two Disconnect buttons and a stale session).
      if (!this.#dap.has(session.id) && session.closing) return
      if(name==='process' && session.jit)session.jit.process((body as {systemProcessId?:unknown})?.systemProcessId)
      if (name === 'stopped') {
        if (session.closing || dapTerminal(session)) return
        const event = body as { readonly reason?: string; readonly threadId?: number } | undefined
        delete session.threadInspection
        session.jit?.resetStop()
        session.lastStop = { reason: event?.reason ?? 'unknown', threadId: event?.threadId ?? null }
        session.state = 'stopped'
        session.stackFrames = []
        session.scopes = []
        session.variables = []
        this.#recordDap(session.languageId)
        this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
        // Breakpoints can arrive long after launch returns (builds, hot restart,
        // or continuing to another breakpoint). Populate every new stop.
        const stop = session.lastStop
        void this.#refreshFrame(session).then(() => {
          if (this.#dap.get(session.id) === session && session.state === 'stopped' && session.lastStop === stop && !session.closing) {
            this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
          }
        }).catch((error: unknown) => {
          if (this.#dap.get(session.id) === session && session.state === 'stopped' && session.lastStop === stop && !session.closing) {
            this.#appendDapOutput(session, 'stderr', `Could not load the paused frame: ${error instanceof Error ? error.message : String(error)}`)
          }
        })
        return
      }
      if (name === 'breakpoint') {
        // A breakpoint the debugger accepted AFTER the setBreakpoints response
        // (normal with --inspect-brk: the script is only parsed once the entry
        // pause is released). Updating the row here is what makes "verified" true.
        const event = body as {
          readonly reason?: string
          readonly breakpoint?: {
            readonly id?: number
            readonly source?: { readonly path?: string }
            readonly verified?: boolean
            readonly line?: number
            readonly condition?: string | null
            readonly logMessage?: string | null
            readonly message?: string | null
          }
        } | undefined
        const line = event?.breakpoint?.line
        if (line !== undefined || event?.breakpoint?.id !== undefined) {
          const changed = event!.breakpoint!
          session.breakpoints = session.breakpoints.map((breakpoint) => (changed.id !== undefined
            ? breakpoint.id === changed.id
            : breakpoint.line === line && (changed.source?.path === undefined || resolve(breakpoint.path) === resolve(changed.source.path)))
            ? {
                ...breakpoint,
                verified: event?.breakpoint?.verified === true,
                line: line ?? breakpoint.line,
                condition: event?.breakpoint?.condition ?? breakpoint.condition,
                logMessage: event?.breakpoint?.logMessage ?? breakpoint.logMessage,
                message: event?.breakpoint?.message ?? null
              }
            : breakpoint)
          this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
        }
        return
      }
      if (name === 'output') {
        const event = body as { readonly category?: string; readonly output?: string } | undefined
        if (typeof event?.output === 'string' && event.output.length > 0) {
          const category = event.category === 'stderr' ? 'stderr' : event.category === 'console' ? 'console' : 'stdout'
          this.#appendDapOutput(session, category, event.output)
        }
        return
      }
      if (name === 'continued') {
        if (session.closing || dapTerminal(session)) return
        delete session.threadInspection
        session.state = 'running'
        session.stackFrames = []
        session.variables = []
        session.scopes = []
        this.#recordDap(session.languageId)
        this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
        return
      }
      if (name === 'terminated' || name === 'exited') {
        // The adapter can outlive the target. Release the debug copy now.
        if(session.jit)void session.jit.cleanup()
        session.sawTermination = true
        const code = (body as { exitCode?: unknown } | undefined)?.exitCode
        if (name === 'exited' && typeof code === 'number' && Number.isSafeInteger(code)) session.exitCode = code
        if (session.state === 'failed' || session.state === 'disconnected') return
        session.state = 'exited'
        this.#recordDap(session.languageId)
        this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
        return
      }
      if (name === 'closed') {
        if (!session.closing && !session.sawTermination && !dapTerminal(session)) {
          session.state = 'failed'
          session.error = describeFailure(new Error('The debug adapter transport closed without a termination event.'), session.stderr)
        } else if (session.state !== 'exited' && session.state !== 'failed') session.state = 'disconnected'
        this.#recordDap(session.languageId)
        this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
      }
    })
  }

  /** One bounded console line per physical line; the tail is capped at 300. */
  #appendDapOutput(session: DapSessionInternal, category: DapOutput['category'], text: string): void {
    for (const raw of text.split(/\r?\n/u)) {
      if (raw.length === 0) continue
      session.output.push({ category, text: raw.slice(0, 8_000) })
    }
    if (session.output.length > 300) session.output.splice(0, session.output.length - 300)
    this.#scheduleDapOutput(session)
  }

  /** Coalesce a chatty program into at most one renderer event per 120 ms. */
  #scheduleDapOutput(session: DapSessionInternal): void {
    if (session.outputTimer !== null) return
    session.outputTimer = setTimeout(() => {
      session.outputTimer = null
      if (!this.#dap.has(session.id)) return
      this.#onEvent({ type: 'dap', session: this.#dapContract(session) })
    }, 120)
    session.outputTimer.unref?.()
  }

  async #applyBreakpoints(
    session: DapSessionInternal,
    groups: readonly { readonly path: string; readonly items: readonly DapSourceBreakpoint[] }[],
    workspaceRoot: string
  ): Promise<void> {
    const collected: DapSessionInternal['breakpoints'] = []
    for (const group of groups) {
      const path = this.#confine(group.path, workspaceRoot)
      const breakpoints = session.jit && /\.cs$/i.test(path) ? session.jit.bind(path,group.items) : await session.client.setBreakpoints(
        path,
        group.items.map((item): DapSourceBreakpoint => ({
          line: item.line,
          condition: item.condition,
          logMessage: item.logMessage
        }))
      )
      collected.push(...breakpoints.slice(0, group.items.length).map((breakpoint, index) => {
        const requested = group.items[index]
        return {
          id: breakpoint.id,
          verified: breakpoint.verified,
          line: breakpoint.line,
          path,
          condition: requested?.condition ?? null,
          logMessage: requested?.logMessage ?? null,
          message: breakpoint.message ?? null
        }
      }))
    }
    session.breakpoints = collected
  }

  async #waitForDapStop(session: DapSessionInternal, timeoutMs: number) {
    const controller = new AbortController()
    try {
      return await withTimeout(session.client.waitForStop(controller.signal), timeoutMs)
    } finally {
      // A timed-out listener must not consume a later breakpoint.
      controller.abort()
    }
  }

  /**
   * Settle the launch/attach handshake against a stop that may arrive BEFORE the
   * stop waiter is registered (a fast breakpoint, common on attach). Without this
   * the session could report `stopped` with an EMPTY stack until the user stepped;
   * the real-process attach journey caught exactly that under full-suite load.
   */
  async #settleInitialStop(session: DapSessionInternal, timeoutMs: number): Promise<void> {
    const applyStop = async (event: { reason: string; threadId: number | null }): Promise<void> => {
      session.state = 'stopped'
      session.lastStop = event
      await this.#refreshFrame(session)
    }
    if (session.state === 'stopped' && session.lastStop !== null) {
      if (session.stackFrames.length === 0) await applyStop(session.lastStop)
      return
    }
    const stopped = await this.#waitForDapStop(session, timeoutMs)
    // The transport close handler resolves waiters with reason `exited`; that is the
    // program ending, not a stop the editor should display.
    if (stopped.ok && stopped.value.reason !== 'exited' && !dapTerminal(session)) {
      await applyStop(session.state === 'stopped' ? session.lastStop ?? stopped.value : stopped.value)
      return
    }
    // The stop may have raced the waiter registration and been recorded by the
    // event handler; fill its frame instead of leaving a stopped session empty.
    if (session.state === 'stopped' && session.lastStop !== null) {
      if (session.stackFrames.length === 0) await applyStop(session.lastStop)
      return
    }
    if (session.state === 'launching') session.state = 'running'
  }

  async #refreshFrame(session: DapSessionInternal): Promise<void> {
    const stop = session.lastStop
    const existing = this.#dapFrameRefresh.get(session)
    if (existing?.stop === stop) return await existing.pending
    const pending = this.#readPausedFrame(session, stop)
    this.#dapFrameRefresh.set(session, { stop, pending })
    try { await pending } finally {
      if (this.#dapFrameRefresh.get(session)?.pending === pending) this.#dapFrameRefresh.delete(session)
    }
  }

  async #readPausedFrame(session: DapSessionInternal, stop: DapSessionInternal['lastStop']): Promise<void> {
    const threadId = session.lastStop?.threadId ?? session.threads[0]?.id
    if (threadId === undefined) return
    const stillPaused = (): boolean => this.#dap.get(session.id) === session && session.state === 'stopped' && session.lastStop === stop && !session.closing
    let raw=await session.client.stackTrace(threadId)
    // DTE can signal a stop while the current thread is still loading symbols.
    // Retry only a missing stack for the very same stop. Never repeat a step.
    for(let attempt=0;session.adapterId==='windows-mixed' && !raw.length && attempt<10;attempt++){
      if(!stillPaused())return
      await new Promise(resolveDelay=>setTimeout(resolveDelay,100+50*attempt))
      if(!stillPaused())return
      raw=await session.client.stackTrace(threadId)
    }
    const callers:typeof session.stackFrames=[]
    if(session.jit && raw.length && stillPaused()){
      const env=sanitiseEnv({...this.#childEnv()})
      const root=this.#getWorkspaceRoot()
      const dotnet=resolveExecutable('dotnet',{env})
      if(dotnet && root){
        const managed=await session.jit.stack(threadId,dotnet,env)
        if(!stillPaused())return
        for(const frame of managed){
          try{
            const path=this.#confine(frame.sourcePath,root)
            callers.push({...frame,sourcePath:toDisplayPath(path,root)})
          }catch{ /* Never open a symbol path outside the active project. */ }
        }
      }
    }
    // A clean Windows image may expose DebugBreak as an address only.
    // Only a validated, single-use marker for this thread identifies a managed stop.
    if(session.jit && raw[0] && stillPaused()){
      const managed=await session.jit.stopped(threadId)
      if(managed && stillPaused()){
        const root=this.#getWorkspaceRoot()
        const parents=callers.slice(callers[0]?.name===managed.name?1:0)
        if(root){
          const logical=managed.asyncCallers.length ? managed.asyncCallers : (!parents.length && managed.caller ? [managed.caller] : [])
          // The first physical frames can overlap the async chain before the first await.
          let overlap=0
          for(const frame of logical){
            if(parents[overlap]?.name!==frame.name)break
            overlap++
          }
          parents.splice(0,overlap,...logical.flatMap(frame=>{
            try{
              const path=this.#confine(frame.sourcePath,root)
              return [{...frame,sourcePath:toDisplayPath(path,root)}]
            }catch{return []}
          }))
        }
        session.stackFrames=[{id:raw[0].id,name:managed.name,line:managed.line,column:1,sourcePath:toDisplayPath(managed.sourcePath,root??session.program)},...parents]
        session.scopes=[]
        session.variables=managed.variables
        return
      }
    }
    const stackFrames = raw.map((frame) => ({
      ...frame,
      sourcePath: frame.sourcePath === null ? null : toDisplayPath(frame.sourcePath, this.#getWorkspaceRoot() ?? session.program)
    }))
    if (!stillPaused()) return
    const first = stackFrames[0]
    // Publish the frame and its locals together. A DTE stop can take
    // multiple round trips while external session views poll this object.
    const scopes = first === undefined ? [] : await session.client.scopes(first.id)
    if (!stillPaused()) return
    const reference = scopes[0]?.variablesReference ?? null
    const variables = reference === null
      ? []
      : (await session.client.variables(reference)).map((variable) => ({ ...variable }))
    if (!stillPaused()) return
    // Preserve native application frames, then show the managed callers at
    // the CLR transition. Keep runtime frames available below the boundary.
    const transition=stackFrames.findIndex((f,i)=>i>0 && (!f.sourcePath || /coreclr\.dll/iu.test(f.sourcePath)))
    if(callers.length)stackFrames.splice(transition<0?stackFrames.length:transition,0,...callers)
    session.stackFrames = stackFrames
    session.scopes = scopes.map((scope) => ({ name: scope.name, variablesReference: scope.variablesReference }))
    session.variables = variables
  }

  async #disposeLsp(session: LspSession): Promise<void> {
    if (session.disposal !== null) return await session.disposal
    session.closing = true
    for (const watcher of session.watchers) watcher.close()
    session.watchers.length = 0
    if (session.configurationTimer !== null) { clearTimeout(session.configurationTimer); session.configurationTimer = null }
    for (const [key, controller] of [...this.#queries.entries()]) {
      if (!key.startsWith(`${session.id}:`)) continue
      controller.abort()
      this.#queries.delete(key)
    }
    session.disposal = (async () => {
      session.detachDiagnostics?.()
      session.host.sessions.delete(session)
      session.host.revision++
      try {
        if (session.host.sessions.size === 0) await session.client.shutdown()
        else if (session.documentOpen && !session.client.closed) session.client.closeDocument(session.uri)
      } catch { /* The owned server may already be gone. */ }
      try { session.disposeConfiguration?.() } catch (error) { this.#onRecordError?.(error) }
      if (session.state !== 'failed') session.state = 'stopped'
    })()
    return await session.disposal
  }

  #lspTransport(child: ChildProcess): LspTransport {
    return {
      send: (payload) => {
        if (child.stdin !== null && !child.stdin.destroyed) child.stdin.write(payload)
      },
      onData: (handler) => {
        child.stdout?.on('data', (chunk: Buffer) => handler(chunk))
      },
      onClose: (handler) => {
        child.on('exit', () => handler())
        child.on('error', () => handler())
      },
      dispose: async () => {
        if (child.exitCode !== null || child.signalCode !== null) return
        // shutdown has sent the LSP exit notification. Await process closure so
        // workspace changes cannot leave a server holding the old directory.
        await new Promise<void>((resolve, reject) => {
          const done = (): void => {
            clearTimeout(grace)
            clearTimeout(deadline)
            child.off('close', done)
            resolve()
          }
          const grace = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) child.kill()
          }, 500)
          const deadline = setTimeout(() => {
            clearTimeout(grace)
            child.off('close', done)
            reject(new Error('Language server did not close after shutdown.'))
          }, 5_000)
          child.once('close', done)
          if (child.exitCode !== null || child.signalCode !== null) done()
        })
      }
    }
  }

  #lspContract(session: LspSession): IdeSession {
    return {
      id: session.id,
      serverId: session.serverId,
      kind: 'lsp',
      languageId: session.languageId,
      filePath: session.displayPath,
      state: session.state,
      error: session.error,
      startedAt: session.startedAt,
      diagnostics: session.diagnostics.map((diagnostic) => ({ ...diagnostic })),
      diagnosticsReceived: session.diagnosticsReceived,
      openedDocuments: session.openedDocuments,
      requestsSent: session.requestsSent,
      features: session.client.features()
    }
  }

  #dapContract(session: DapSessionInternal): DapSession {
    const raw = session.capabilities
    const builtIn = session.adapterId === 'node-inspector'
    const capabilities: DapSessionCapabilities = {
      // The built-in adapter's support is a code fact, not a guess; a third-party
      // adapter's is whatever its initialize response actually advertised.
      conditionalBreakpoints: builtIn || raw['supportsConditionalBreakpoints'] === true,
      logpoints: builtIn || raw['supportsLogPoints'] === true,
      // DAP `evaluate` is a standard request; an adapter that cannot answer it
      // reports an error that the console shows. Withholding the console would
      // hide a working feature from adapters that do not advertise hover support.
      evaluate: session.adapterId !== 'jvm-jdi',
      restart: !session.attached && session.launchInput !== null,
      attach: builtIn,
      sourceMaps: false
    }
    return {
      id: session.id,
      adapterId: session.adapterId,
      state: session.state,
      ...(session.exitCode !== undefined ? { exitCode: session.exitCode } : {}),
      error: session.error,
      startedAt: session.startedAt,
      program: session.program.length === 0 ? null : toDisplayPathOrNull(session.program, this.#getWorkspaceRoot() ?? '') ?? session.program,
      endpoint: session.endpoint,
      attached: session.attached,
      capabilities,
      breakpoints: session.breakpoints.map((breakpoint) => ({ ...breakpoint, path: breakpoint.path })),
      threads: session.threads.slice(0,100).map(thread => ({id:thread.id,name:(thread.name || 'Thread '+thread.id).slice(0,200)})),
      ...(session.state === 'stopped' && session.threadInspection ? {threadInspection:session.threadInspection} : {}),
      stackFrames: session.stackFrames.slice(0,200).map(frame => ({ ...frame, name: (frame.name || 'Unknown').slice(0,300) })),
      variables: session.variables.slice(0,500).map(variable => ({ ...variable, name: (variable.name || '?').slice(0,300), value: variable.value.slice(0,4000) })),
      scopes: session.scopes.slice(0,20).map(scope => ({ ...scope, name: (scope.name || 'Scope').slice(0,120) })),
      output: session.output.map((entry) => ({ ...entry })),
      lastStop: session.lastStop === null ? null : { ...session.lastStop }
    }
  }

  #locationContracts(locations: ReadonlyArray<{ uri: string; line: number; character: number; symbol?: string }>): IdeQueryData['locations'] {
    // A file may contain many references. Never share display paths across
    // requests, since the workspace may have changed between them.
    const root = this.#getWorkspaceRoot() ?? ''
    const paths = new Map<string, string | null>()
    return locations.map(({ uri, line, character, symbol }) => {
      let file = paths.get(uri)
      if (file === undefined) {
        file = toDisplayPathOrNull(uri, root)
        paths.set(uri, file)
      }
      return { uri, file, line, character, ...(symbol ? {symbol} : {}) }
    })
  }

  /**
   * The environment a server is resolved against.
   *
   * This is the composed plan when the Environment Service is wired in, so resolution and
   * launch cannot disagree about which PATH - and therefore which server - is in play.
   * It is deliberately the SAME record the spawn sites use, not a re-derivation.
   */
  #probeOptions(workspaceRoot: string | null): {
    workspaceRoot: string | null
    env?: Record<string, string>
  } {
    const composed = this.#getChildEnv?.()
    if (composed === undefined) return { workspaceRoot }
    return { workspaceRoot, env: composed }
  }

  /**
   * The environment a language server or debug adapter runs with.
   *
   * The composed plan when the Environment Service is wired in, otherwise the sanitised
   * inherited environment. A language server is a child process like any other: it must
   * not be able to read the user's provider credentials out of its own environment.
   */
  #childEnv(): Record<string, string> {
    const composed = this.#getChildEnv?.()
    if (composed !== undefined) return sanitiseEnv(composed)
    return sanitiseEnv(process.env)
  }

  #requireWorkspace(): string {
    const root = this.#getWorkspaceRoot()
    if (root === null) {
      throw new IdeServiceError(
        'IDE_NO_WORKSPACE',
        'Choose a workspace folder first — language servers and debug adapters run against a project.'
      )
    }
    return root
  }

  /**
   * Refuse to launch a server/adapter from an untrusted workspace.
   *
   * The executable is resolved from `<workspace>/node_modules/.bin` first, so in
   * an untrusted folder the project itself would choose the code this process
   * runs. The refusal names the folder and the way out, exactly like the task
   * runner's trust gate.
   */
  #requireTrusted(workspaceRoot: string): void {
    if (this.#getWorkspaceTrust?.() !== 'untrusted') return
    throw new IdeServiceError(
      'IDE_WORKSPACE_UNTRUSTED',
      `This folder is not trusted, so SXCLAW will not start a language server or debug adapter for it. Trust the workspace to enable language features. (${workspaceRoot})`
    )
  }

  /**
   * Run one editor query with cancellation and honest error mapping.
   *
   * Three failures are deliberately distinct: a cancelled query (the user moved
   * on), an unsupported one (this server never advertised it), and a real
   * protocol failure. Collapsing them into "no result" would tell the editor the
   * same thing for all three, and the user could not tell a slow server from a
   * missing feature.
   */
  async #query<T>(
    session: LspSession,
    requestId: string | undefined,
    run: (signal: AbortSignal) => Promise<T>,
    requestCount = 1
  ): Promise<T> {
    const controller = new AbortController()
    const key = requestId === undefined ? null : `${session.id}:${requestId}`
    if (key !== null) {
      // Reusing an editor request ID supersedes the previous invocation.
      // Its finally block must leave the replacement's cancellation handle intact.
      this.#queries.get(key)?.abort()
      this.#queries.set(key, controller)
    }
    try {
      const result = await run(controller.signal)
      if (controller.signal.aborted) throw new IdeServiceError('IDE_QUERY_CANCELLED', 'Request superseded or cancelled.')
      session.requestsSent += requestCount
      this.#onEvent({ type: 'lsp', session: this.#lspContract(session) })
      return result
    } catch (error) {
      if (error instanceof LspQueryError) {
        if (error.code === 'cancelled') throw new IdeServiceError('IDE_QUERY_CANCELLED', error.message)
        if (error.code === 'unsupported') throw new IdeServiceError('IDE_CAPABILITY_UNSUPPORTED', error.message)
        throw new IdeServiceError('IDE_QUERY_TIMEOUT', error.message)
      }
      throw error
    } finally {
      if (key !== null && this.#queries.get(key) === controller) this.#queries.delete(key)
    }
  }

  #requireLsp(sessionId: string): LspSession {
    const session = this.#lsp.get(sessionId)
    if (session === undefined) {
      throw new IdeServiceError('IDE_SESSION_UNKNOWN', 'That language-server session is no longer open.')
    }
    if (session.currentConfiguration?.() === false) {
      void this.invalidateLspConfiguration(session.serverId, 'The approved compilation database changed.')
      throw new IdeServiceError('E-CPP-STALE', 'The compilation database changed. Wait for the language server to restart with revalidated metadata.')
    }
    if (session.state !== 'ready') {
      throw new IdeServiceError(
        'IDE_SESSION_NOT_READY',
        session.error ?? `Session is ${session.state}, so it cannot answer queries yet.`
      )
    }
    return session
  }

  #requireDap(sessionId: string): DapSessionInternal {
    const session = this.#dap.get(sessionId)
    if (session === undefined) {
      throw new IdeServiceError('DAP_SESSION_UNKNOWN', 'That debug session is no longer open.')
    }
    if (session.state === 'failed' || session.state === 'disconnected') {
      throw new IdeServiceError('DAP_SESSION_ENDED', session.error ?? 'That debug session has ended.')
    }
    return session
  }

  /** Resolve a renderer-supplied path and prove it stays inside the workspace. */
  #confine(path: string, workspaceRoot: string): string {
    const root = resolve(workspaceRoot)
    const absolute = isAbsolute(path) ? resolve(path) : resolve(root, path)
    if (absolute !== root && !absolute.startsWith(root + sep)) {
      throw new IdeServiceError(
        'IDE_PATH_OUTSIDE_WORKSPACE',
        `"${path}" is outside the workspace, so it will not be opened.`
      )
    }
    return absolute
  }

  async #readConfined(sourcePath: string, workspaceRoot: string): Promise<string> {
    this.#confine(sourcePath, workspaceRoot)
    return await readFile(sourcePath, 'utf8')
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * A workspace-relative path with POSIX separators.
 *
 * Every path the renderer keys on (tabs, explorer rows, Problems reveals) is a
 * POSIX-style relative string. `path.relative` on Windows returns backslashes, so
 * without this normalisation an LSP diagnostic or a DAP stack frame names
 * `src\app.ts` while the tab is `src/app.ts` — the reveal silently opens
 * nothing. Found by the real-language-server integration test.
 */
function toDisplayPath(sourcePath: string, workspaceRoot: string): string {
  if (workspaceRoot.length === 0) return sourcePath.replace(/\\/gu, '/')
  const relativePath = relative(resolve(workspaceRoot), resolve(sourcePath))
  if (relativePath.length === 0 || relativePath.startsWith('..')) return sourcePath.replace(/\\/gu, '/')
  return relativePath.replace(/\\/gu, '/')
}

/**
 * True when two `file://` URIs name the same document.
 *
 * Language servers do not have to echo the client's spelling. tsserver on Windows
 * publishes `file:///c%3A/Users/...` (lowercase drive, `%3A` for the colon) while
 * this client sends `file:///C:/Users/...`; a string comparison therefore drops
 * EVERY real diagnostic. The comparison is by resolved filesystem path, with the
 * case folding Windows itself applies.
 */
// tsserver spells Windows drive letters in lowercase even for a canonical
// path returned by realpath. Keep case-sensitive directory components intact.
function indexedSourceKey(path: string): string {
  const absolute = resolve(path)
  return process.platform === 'win32' ? absolute.replace(/^[a-z]:/u, drive => drive.toUpperCase()) : absolute
}

function sameDocumentUri(left: string, right: string): boolean {
  if (left === right) return true
  const leftPath = fileUriToPath(left)
  const rightPath = fileUriToPath(right)
  if (leftPath === null || rightPath === null) return false
  const normalize = (value: string): string => resolve(value).replace(/\\/gu, '/')
  const a = normalize(leftPath)
  const b = normalize(rightPath)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function toDisplayPathOrNull(uriOrPath: string, workspaceRoot: string): string | null {
  if (uriOrPath.startsWith('file://')) {
    const path = fileUriToPath(uriOrPath)
    return path === null ? null : toDisplayPath(path, workspaceRoot)
  }
  // Any other URI scheme (untitled:, git:, vscode-vfs:, ...) names no workspace
  // file. Treating it as a path produced a bogus "file" the editor then tried to
  // open. A Windows drive letter (`C:\...`) also matches `scheme:` and is kept.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(uriOrPath) && !/^[A-Za-z]:[\\/]/u.test(uriOrPath)) return null
  return toDisplayPath(uriOrPath, workspaceRoot)
}

/**
 * The spawn description for a resolved executable.
 *
 * A Windows `.cmd` shim is not spawnable with shell:false, and spawning it through
 * a shell would put the arguments back into a command string. When the shim resolves
 * to a Node script this returns Electron-as-Node + the script + the original argv;
 * otherwise it returns the executable unchanged so the launch fails honestly.
 */
function shimSpawn(executable: string, args: readonly string[]): { file: string; args: string[]; env: Record<string, string>; verbatim?: boolean } {
  if (!isWindowsShim(executable)) return { file: executable, args: [...args], env: {} }
  const shim = resolveNodeShim(executable)
  if (shim !== null) return nodeShimSpawn(shim.script, args)
  // A real batch tool (for example Flutter's official `flutter.bat`) is not a
  // Node shim. It must be launched through cmd.exe with the validated command
  // line, exactly like sdkmanager/avdmanager; a direct spawn fails with EINVAL.
  try {
    const spec = commandSpec(executable, args)
    return { file: spec.command, args: [...spec.args], env: {}, verbatim: spec.verbatim }
  } catch (error) {
    if (error instanceof AndroidToolError) {
      throw new IdeServiceError('IDE_ADAPTER_UNSAFE', error.message)
    }
    throw error
  }
}

function pushTail(lines: string[], chunk: string): void {
  for (const line of chunk.split(/\r?\n/u)) {
    if (line.trim().length === 0) continue
    lines.push(line)
  }
  while (lines.length > STDERR_TAIL_LINES) lines.shift()
}

/**
 * Turn a failure into a message that names the real cause.
 *
 * A server that dies on startup explains itself on stderr; without appending
 * that, the user sees only "closed unexpectedly" and has nothing to act on.
 */
const failureRedactor = new SecretRedactor()
export function describeFailure(error: unknown, stderr: readonly string[]): string {
  const base = error instanceof Error ? error.message : String(error)
  const tail = stderr.join('\n').trim()
  const message = failureRedactor.redactText(tail.length === 0 ? base : `${base}\nLast output from the process:\n${tail}`)
  return message.length <= 2000 ? message : message.slice(0, 800) + '\n…\n' + message.slice(-1197)
}

type Timed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false }

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<Timed<T>> {
  let timer: NodeJS.Timeout | undefined
  try {
    const value = await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('__timeout__')), ms)
        timer.unref?.()
      })
    ])
    return { ok: true, value }
  } catch (error) {
    if (error instanceof Error && error.message === '__timeout__') return { ok: false }
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms).unref?.()
  })
}

/** Ask the OS for an unused port by binding to 0 and reading back the number. */
async function findFreePort(): Promise<number> {
  return await new Promise<number>((resolvePromise, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => {
        if (port === 0) reject(new Error('Could not allocate a port for the debug adapter.'))
        else resolvePromise(port)
      })
    })
  })
}

/**
 * Connect to an adapter that may not be listening yet.
 *
 * The adapter is spawned a moment before this runs, and debugpy in
 * `--wait-for-client` mode takes a second or two to bind, so an immediate
 * connect is expected to fail at least once.
 */
async function connectWithRetry(port: number, timeoutMs: number, describe: () => string): Promise<DapClient> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      return await DapClient.connectTcp(port)
    } catch (error) {
      lastError = error
      await delay(150)
    }
  }
  const reason = lastError instanceof Error ? lastError.message : 'unknown error'
  throw new IdeServiceError(
    'DAP_CONNECT_TIMEOUT',
    `The debug adapter did not accept a connection on port ${port} within ${Math.round(timeoutMs / 1_000)}s (${reason}).${describe()}`
  )
}

export type { DapTransport }
