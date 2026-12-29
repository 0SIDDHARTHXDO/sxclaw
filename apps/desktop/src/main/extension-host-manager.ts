/**
 * Tier 1 host manager (Milestones 39–43, M2; Session F multi-extension hosts).
 *
 * Each running extension gets its OWN disposable utility process, so a crash, a hung
 * tree provider or a `while(true)` command in one package cannot take down another or
 * the app. The manager owns the handshake, work/timeout budgets, workspace confinement,
 * tree request routing and the honest per-extension status the UI shows. The child
 * processes inherit no environment secrets: only the source, the granted permissions,
 * the validated contribution registry and a marker that identifies the host.
 *
 * Concurrency is deliberately bounded (4 live hosts, least-recently-used stopped first).
 */

import { randomUUID } from 'node:crypto'
import type { ExtensionDocumentBatch, ExtensionDocumentEvent } from '@openassist/shared-contracts'
import { extensionDocumentSnapshotSchema, extensionDocumentEditSchema, extensionDocumentSaveSchema, type ExtensionDocumentSave, type ExtensionDocumentEdit, type ExtensionDocumentSnapshot, type ExtensionDocumentRequest, type ExtensionDocumentResponse } from '@openassist/shared-contracts'
import { lstat, open, realpath, readdir, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { utilityProcess, type UtilityProcess } from 'electron'
import {
  extensionTreeItemSchema,
  type ExtensionContributions,
  type ExtensionHostStatus,
  type ExtensionOutputChannel,
  type ExtensionOutputEvent,
  type ExtensionQuickPickItem,
  type ExtensionTreeEvent,
  type ExtensionTreeItem,
  type ExtensionUiRequest,
  type ExtensionUiResponseInput,
  type ExtensionUiValidationInput,
  type ExtensionWebviewEvent
} from '@openassist/shared-contracts'
import { ExtensionWebviewServer } from './extension-webview'
import type { ExtensionService } from './extension-service'
import type { ExtensionRuntimeStateService, ExtensionStateValue } from './extension-runtime-state'
import type { ExtensionAuthService } from './extension-auth-service'
import { extensionWorkspaceReadAllowed, extensionWorkspaceTrustRefusal, WORKSPACE_READ_TRUST_REFUSAL } from './extension-workspace-trust'

const HOST_STARTUP_TIMEOUT_MS = 30_000
const ACTIVATION_TIMEOUT_MS = 6_000
const COMMAND_TIMEOUT_MS = 10_000
const TREE_TIMEOUT_MS = 8_000
const DEACTIVATE_TIMEOUT_MS = 2_000
const MAX_WORKSPACE_FILE_BYTES = 1024 * 1024
const MAX_MESSAGES = 20
const MAX_LIVE_HOSTS = 4
const MAX_RETAINED_STATUSES = 10
const MAX_OUTPUT_LINES = 2_000
const MAX_OUTPUT_CHARS = 256 * 1024
const MAX_WEBVIEW_MESSAGE_BYTES = 64 * 1024
const WEBVIEW_OPEN_TIMEOUT_MS = 8_000
const UI_TIMEOUT_MS = 120_000
const MAX_OUTPUT_CHANNELS = 20
const MAX_RECOVERY_ATTEMPTS = 2
const RECOVERY_WINDOW_MS = 60_000

export class ExtensionHostError extends Error {
  readonly code:
    | 'E-EXT-PERMISSIONS'
    | 'E-EXT-NOT-RUNNING'
    | 'E-EXT-COMMAND'
    | 'E-EXT-TIMEOUT'
    | 'E-EXT-ACTIVATION'
    | 'E-EXT-TREE'
    | 'E-EXT-STALE'
    | 'E-EXT-WORKSPACE'
    | 'E-EXT-WEBVIEW'
    | 'E-EXT-UI'
    | 'E-EXT-UNKNOWN'

  constructor(code: ExtensionHostError['code'], message: string) {
    super(message)
    this.name = 'ExtensionHostError'
    this.code = code
  }
}

export interface WorkspaceContext {
  readonly id: string
  readonly root: string
  readonly name: string
}

export interface ExtensionHostManagerOptions {
  readonly onDocumentRequest?: (request: ExtensionDocumentRequest) => void
  /** Built `extension-host.js` beside the main bundle. */
  readonly entryPath: string
  readonly extensions: ExtensionService
  /** Extension-scoped encrypted secrets and JSON state (Session M). */
  readonly runtimeState?: ExtensionRuntimeStateService
  /** Explicit-consent authentication sessions (Session M). */
  readonly auth?: ExtensionAuthService
  /** The open CODE workspace and its id; reads/config are confined to it. */
  readonly workspaceContext: () => WorkspaceContext | null
  /** The existing workspace-trust verdict; workspace-read needs a trusted folder. */
  readonly workspaceTrusted?: () => boolean
  /** Called whenever one host's status changes, so the renderer can update live. */
  readonly onStatus?: (status: ExtensionHostStatus) => void
  /** Called when an extension's tree provider fired onDidChangeTreeData. */
  readonly onTreeChanged?: (event: ExtensionTreeEvent) => void
  /** Output channel lifecycle for this window's bottom panel. */
  readonly onOutput?: (event: ExtensionOutputEvent) => void
  /** A real Quick Pick / Input Box request owned by this window. */
  readonly onUiRequest?: (request: ExtensionUiRequest) => void
  readonly onUiCancel?: (requestId: string) => void
  /** Webview message/visibility lifecycle for this window's sidebar. */
  readonly onWebviewEvent?: (event: ExtensionWebviewEvent) => void
}

interface PendingCommand {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface PendingTree {
  resolve: (value: { nodes: ExtensionTreeItem[]; generation: number }) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface ActivationWaiter {
  resolve: () => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface PendingHostRpc {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface OutputChannelState {
  readonly id: string
  readonly name: string
  readonly extensionId: string
  lines: string[]
  chars: number
  truncated: boolean
}

interface PendingUi {
  readonly requestId: string
  readonly hostRequestId: number
  readonly kind: 'quickPick' | 'inputBox'
  readonly itemCount: number
  readonly canPickMany: boolean
  readonly timer: ReturnType<typeof setTimeout>
  /** Resolves a validateInput round-trip when the host supports it. */
  readonly validates: boolean
}

interface HostSession {
  permissions: readonly string[]
  readonly id: string
  child: UtilityProcess | null
  state: ExtensionHostStatus['state']
  commands: string[]
  views: string[]
  webviews: string[]
  error: string | null
  messages: string[]
  activationEvent: string | null
  workspaceId: string | null
  workspaceRoot: string | null
  contributions: ExtensionContributions | null
  pendingCommands: Map<number, PendingCommand>
  pendingTrees: Map<number, PendingTree>
  activation: ActivationWaiter | null
  deactivation: (() => void) | null
  expectedExit: boolean
  lastUsed: number
  treeGenerations: Map<string, number>
  webviewServer: ExtensionWebviewServer | null
  outputChannels: Map<string, OutputChannelState>
  pendingRpc: Map<number, PendingHostRpc>
  pendingOpenWebviews: Map<number, { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>
  pendingUi: Map<string, PendingUi>
  pendingUiValidations: Map<number, { resolve: (message: string | null) => void; timer: ReturnType<typeof setTimeout> }>
  /** Last real user-prompt activity; a command waiting on UI gets a bounded grace. */
  lastUiActivity: number
  /** Fixed-window webview message budget for both directions. */
  webviewMessages: { started: number; count: number }
  /** Set while a start() is in flight so concurrent starts share it. */
  starting: Promise<ExtensionHostStatus> | null
  recoveryWindowAt: number
  recoveryAttempts: number
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export class ExtensionHostManager {
  readonly #options: ExtensionHostManagerOptions
  readonly #sessions = new Map<string, HostSession>()
  readonly #documents = new Map<string, { resolve: (value: ExtensionDocumentSnapshot | null) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()

  respondDocument(response: ExtensionDocumentResponse): void {
    const pending = this.#documents.get(response.requestId)
    if (pending === undefined) return
    this.#documents.delete(response.requestId)
    clearTimeout(pending.timer)
    if (response.error !== null) pending.reject(new Error(response.error))
    else pending.resolve(response.document)
  }
  #primaryId: string | null = null
  #documentEventQueue: Promise<void> = Promise.resolve()
  async publishDocument(event: ExtensionDocumentEvent): Promise<void> {
    const next = this.#documentEventQueue.then(() => this.#publishDocument(event))
    this.#documentEventQueue = next.catch(() => undefined)
    return next
  }
  async #publishDocument(event: ExtensionDocumentEvent): Promise<void> {
    const context = this.#options.workspaceContext()
    if (context?.root !== event.root || !(this.#options.workspaceTrusted?.() ?? false)) return
    if (isAbsolute(event.path) || event.path.split(/[\\/]/u).includes('..')) return
    const root = await realpath(event.root).catch(() => null)
    const path = root === null ? null : await realpath(resolve(root, event.path)).catch(() => null)
    if (root === null || path === null || relative(root, path).startsWith('..') || isAbsolute(relative(root, path))) return
    if (this.#options.workspaceContext()?.root !== event.root || !(this.#options.workspaceTrusted?.() ?? false)) return
    for (const session of this.#sessions.values()) {
      if (session.state === 'running' && session.workspaceRoot === event.root && session.permissions.includes('workspace-read')) {
        this.#post(session, { type: 'document-changed', path, kind: event.kind, document: event.document, selections: event.selections })
      }
    }
  }
  #nextRequestId = 1
  #clock = 0
  /** Serializes start/stop so a workspace-change stop cannot kill its replacement. */
  #serial: Promise<void> = Promise.resolve()

  constructor(options: ExtensionHostManagerOptions) {
    this.#options = options
  }

  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#serial.then(task, task)
    this.#serial = run.then(() => undefined, () => undefined)
    return run
  }

  #session(id: string): HostSession {
    const existing = this.#sessions.get(id)
    if (existing !== undefined) return existing
    const session: HostSession = {
      permissions: [],
      id,
      child: null,
      state: 'stopped',
      commands: [],
      views: [],
      webviews: [],
      error: null,
      messages: [],
      activationEvent: null,
      workspaceId: null,
      workspaceRoot: null,
      contributions: null,
      pendingCommands: new Map(),
      pendingTrees: new Map(),
      activation: null,
      deactivation: null,
      expectedExit: false,
      lastUsed: this.#touch(),
      treeGenerations: new Map(),
      webviewServer: null,
      outputChannels: new Map(),
      pendingRpc: new Map(),
      pendingOpenWebviews: new Map(),
      pendingUi: new Map(),
      pendingUiValidations: new Map(),
      lastUiActivity: 0,
      webviewMessages: { started: 0, count: 0 },
      starting: null,
      recoveryWindowAt: 0,
      recoveryAttempts: 0
    }
    this.#sessions.set(id, session)
    this.#pruneSessions()
    return session
  }

  #touch(): number {
    this.#clock += 1
    return this.#clock
  }

  #statusOf(session: HostSession): ExtensionHostStatus {
    return {
      state: session.state,
      extensionId: session.id,
      commands: session.commands.map((id) => ({ id, extensionId: session.id })),
      views: session.views.map((id) => ({ id, extensionId: session.id })),
      webviews: session.webviews.map((id) => ({ id, extensionId: session.id })),
      activationEvent: session.activationEvent,
      error: session.error,
      messages: [...session.messages]
    }
  }

  /** The most recently used host, for the Extensions panel. */
  status(): ExtensionHostStatus {
    const primary = this.#primaryId === null ? undefined : this.#sessions.get(this.#primaryId)
    if (primary !== undefined) return this.#statusOf(primary)
    return {
      state: 'stopped',
      extensionId: null,
      commands: [],
      views: [],
      webviews: [],
      activationEvent: null,
      error: null,
      messages: []
    }
  }

  statusFor(id: string): ExtensionHostStatus {
    const session = this.#sessions.get(id)
    return session === undefined
      ? {
          state: 'stopped',
          extensionId: id,
          commands: [],
          views: [],
          webviews: [],
          activationEvent: null,
          error: null,
          messages: []
        }
      : this.#statusOf(session)
  }

  listStatuses(): ExtensionHostStatus[] {
    return [...this.#sessions.values()].map((session) => this.#statusOf(session))
  }

  #emit(session: HostSession): void {
    const status = this.#statusOf(session)
    try {
      this.#options.onStatus?.(status)
    } catch {
      // A renderer that went away must not break the host.
    }
  }

  #pushMessage(session: HostSession, line: string): void {
    session.messages.push(line.slice(0, 500))
    if (session.messages.length > MAX_MESSAGES) session.messages.splice(0, session.messages.length - MAX_MESSAGES)
  }

  #clearPending(session: HostSession, error: Error): void {
    for (const pending of session.pendingCommands.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    session.pendingCommands.clear()
    for (const pending of session.pendingTrees.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    session.pendingTrees.clear()
    for (const pending of session.pendingRpc.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    session.pendingRpc.clear()
    for (const pending of session.pendingOpenWebviews.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    session.pendingOpenWebviews.clear()
    for (const [requestId, pending] of session.pendingUi) {
      clearTimeout(pending.timer)
      try {
        this.#options.onUiCancel?.(requestId)
      } catch {
        // Renderer teardown must not break the host.
      }
    }
    session.pendingUi.clear()
    for (const pending of session.pendingUiValidations.values()) {
      clearTimeout(pending.timer)
      pending.resolve('The extension host stopped before validation finished.')
    }
    session.pendingUiValidations.clear()
    if (session.activation !== null) {
      clearTimeout(session.activation.timer)
      session.activation.reject(error)
      session.activation = null
    }
    session.deactivation?.()
    session.deactivation = null
  }

  #emitOutput(event: ExtensionOutputEvent): void {
    try {
      this.#options.onOutput?.(event)
    } catch {
      // Renderer teardown must not break the host.
    }
  }

  #emitWebview(event: ExtensionWebviewEvent): void {
    try {
      this.#options.onWebviewEvent?.(event)
    } catch {
      // Renderer teardown must not break the host.
    }
  }

  #allowWebviewMessage(session: HostSession): boolean {
    const now = Date.now()
    if (now - session.webviewMessages.started >= 10_000) {
      session.webviewMessages = { started: now, count: 0 }
    }
    session.webviewMessages.count += 1
    return session.webviewMessages.count <= 200
  }

  #channelSummary(channel: OutputChannelState): ExtensionOutputChannel {
    return {
      id: channel.id,
      extensionId: channel.extensionId,
      name: channel.name,
      lineCount: channel.lines.reduce((count, line) => count + (line.match(/\n/gu)?.length ?? 0), 0)
    }
  }

  #disposeChannels(session: HostSession): void {
    for (const channel of session.outputChannels.values()) {
      this.#emitOutput({ type: 'disposed', channelId: channel.id })
    }
    session.outputChannels.clear()
  }

  #pruneSessions(): void {
    const stopped = [...this.#sessions.values()]
      .filter((session) => session.child === null && session.id !== this.#primaryId)
      .sort((a, b) => a.lastUsed - b.lastUsed)
    const excess = this.#sessions.size - MAX_RETAINED_STATUSES
    for (const session of stopped.slice(0, Math.max(0, excess))) this.#sessions.delete(session.id)
  }

  async start(id: string, reason: string | null = null): Promise<ExtensionHostStatus> {
    return await this.#enqueue(() => this.#startInternal(id, reason))
  }

  /**
   * Recover a host after an unexpected utility-process exit. Recovery is
   * explicit and bounded, so a broken extension cannot create a restart loop.
   */
  async recover(id: string): Promise<ExtensionHostStatus> {
    return await this.#enqueue(async () => {
      const session = this.#sessions.get(id)
      if (session === undefined) return this.statusFor(id)
      if (session.state !== 'failed' || session.child !== null) return this.#statusOf(session)
      const now = Date.now()
      if (now - session.recoveryWindowAt >= RECOVERY_WINDOW_MS) {
        session.recoveryWindowAt = now
        session.recoveryAttempts = 0
      }
      if (session.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
        throw new ExtensionHostError('E-EXT-ACTIVATION', 'Extension recovery is paused after repeated host failures. Restart it manually after checking the extension logs.')
      }
      session.recoveryAttempts += 1
      session.error = null
      const attempt = session.recoveryAttempts
      const status = await this.#startInternal(id, 'recovery')
      this.#pushMessage(session, 'Recovery attempt ' + attempt + '/' + MAX_RECOVERY_ATTEMPTS + '.')
      this.#emit(session)
      return this.#statusOf(session) ?? status
    })
  }

  async #startInternal(id: string, reason: string | null): Promise<ExtensionHostStatus> {
    const existing = this.#session(id)
    if (existing.starting !== null) return await existing.starting
    if (existing.state === 'running' && existing.child !== null) {
      const workspace = this.#options.workspaceContext()
      if ((existing.workspaceId ?? null) === (workspace?.id ?? null)) {
        this.#primaryId = id
        existing.lastUsed = this.#touch()
        return this.#statusOf(existing)
      }
    }
    const starting = this.#startSession(existing, reason).finally(() => {
      existing.starting = null
    })
    existing.starting = starting
    return await starting
  }

  async #startSession(session: HostSession, reason: string | null): Promise<ExtensionHostStatus> {
    // A different workspace invalidates every running host: extension code captured the
    // old root and must not keep acting on it.
    const workspace = this.#options.workspaceContext()
    for (const other of [...this.#sessions.values()]) {
      if (other.child !== null && other.state === 'running' && (other.workspaceId ?? null) !== (workspace?.id ?? null)) {
        await this.#stopSession(other)
      }
    }
    const live = [...this.#sessions.values()].filter(
      (candidate) => candidate.child !== null && candidate.state === 'running' && candidate.id !== session.id
    )
    if (live.length >= MAX_LIVE_HOSTS) {
      const oldest = live.sort((a, b) => a.lastUsed - b.lastUsed)[0]
      if (oldest !== undefined) await this.#stopSession(oldest)
    }
    if (session.child !== null) await this.#stopSession(session)

    const plan = await this.#options.extensions.hostLaunchPlan(session.id, workspace?.id ?? null)
    session.permissions = plan.permissions
    // Workspace capabilities require the active folder's trust verdict.
    const trustRefusal = extensionWorkspaceTrustRefusal(plan.permissions, this.#options.workspaceTrusted?.() ?? false)
    if (trustRefusal !== null) {
      session.state = 'failed'
      session.error = trustRefusal
      this.#emit(session)
      throw new ExtensionHostError('E-EXT-PERMISSIONS', trustRefusal)
    }
    session.messages = []
    session.error = null
    session.commands = []
    session.views = []
    session.webviews = []
    session.activationEvent = reason
    session.contributions = plan.contributions
    session.workspaceId = workspace?.id ?? null
    session.workspaceRoot = workspace?.root ?? null
    session.state = 'stopped'
    session.expectedExit = false
    session.treeGenerations.clear()
    session.lastUiActivity = 0
    session.webviewMessages = { started: Date.now(), count: 0 }
    session.lastUsed = this.#touch()
    this.#primaryId = session.id

    const webviewViews = plan.contributions.views.filter((view) => view.type === 'webview')
    let webviewBase: { resourceBase: string; cspSource: string } | null = null
    if (webviewViews.length > 0) {
      try {
        const server = new ExtensionWebviewServer({ extensionId: session.id, packageRoot: plan.packageDir })
        const started = await server.start()
        session.webviewServer = server
        webviewBase = { resourceBase: started.resourceBase, cspSource: started.cspSource }
      } catch (error) {
        session.state = 'failed'
        session.error = `The extension webview runtime could not start: ${messageOf(error)}`
        this.#emit(session)
        throw new ExtensionHostError('E-EXT-WEBVIEW', session.error)
      }
    }

    let child: UtilityProcess
    try {
      child = utilityProcess.fork(this.#options.entryPath, [], {
        serviceName: `sxclaw-extension-host:${session.id}`,
        // No inherited environment: the extension process has no access to app secrets.
        env: { SXCLAW_EXTENSION_HOST: '1' }
      })
    } catch (error) {
      session.state = 'failed'
      session.error = `The extension host could not start: ${messageOf(error)}`
      this.#emit(session)
      return this.#statusOf(session)
    }
    session.child = child
    let beginActivation: (() => void) | null = null
    child.on('message', (message: unknown) => {
      if (session.child !== child) return
      if (isRecord(message) && message['type'] === 'ready') {
        const begin = beginActivation
        beginActivation = null
        begin?.()
        return
      }
      this.#onMessage(session, message)
    })
    child.on('exit', (code: number) => {
      // A stopped child may exit AFTER its replacement is already running. Its exit
      // must never clear the new host's activation/pending work or flip its state.
      if (session.child !== child) return
      const wasExpected = session.expectedExit
      session.child = null
      session.expectedExit = false
      this.#clearPending(session, new Error('The extension host stopped.'))
      if (!wasExpected && session.state === 'running') {
        session.state = 'failed'
        session.error = `The extension host exited unexpectedly (code ${String(code)}).`
        this.#pushMessage(session, 'The extension host stopped unexpectedly. Recovery is available from the extension status.')
        session.commands = []
        session.views = []
        session.webviews = []
      } else if (session.state !== 'failed') {
        session.state = 'stopped'
        session.commands = []
        session.views = []
        session.webviews = []
      }
      this.#disposeChannels(session)
      const webviewServer = session.webviewServer
      const declaredWebviews = session.contributions?.views.filter((view) => view.type === 'webview') ?? []
      session.webviewServer = null
      if (webviewServer !== null) void webviewServer.stop().catch(() => undefined)
      for (const view of declaredWebviews) this.#emitWebview({ type: 'closed', id: session.id, viewId: view.id })
      this.#emit(session)
    })

    const activationPromise = new Promise<void>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        session.activation = null
        rejectPromise(new ExtensionHostError('E-EXT-TIMEOUT', 'The extension host did not become ready within 30 seconds.'))
      }, HOST_STARTUP_TIMEOUT_MS)
      session.activation = { resolve: resolvePromise, reject: rejectPromise, timer }
    })
    const stateSnapshot = this.#options.runtimeState?.snapshot(session.id, workspace?.id ?? null) ?? {
      global: {},
      workspace: {},
      workspaceId: workspace?.id ?? ''
    }
    beginActivation = () => {
      const waiter = session.activation
      if (waiter === null || session.child !== child) return
      clearTimeout(waiter.timer)
      waiter.timer = setTimeout(() => {
        session.activation = null
        waiter.reject(new ExtensionHostError('E-EXT-TIMEOUT', 'The extension did not finish activating within 6 seconds.'))
      }, ACTIVATION_TIMEOUT_MS)
      try {
        child.postMessage({
          type: 'activate',
          id: session.id,
          reason,
          state: stateSnapshot,
          source: plan.source,
          filename: plan.filename,
          permissions: plan.permissions,
          workspace: workspace === null ? null : { root: workspace.root, name: workspace.name },
          views: plan.contributions.views.filter((view) => view.type !== 'webview').map((view) => view.id),
          webviews: webviewViews.map((view) => view.id),
          commands: plan.contributions.commands.map((command) => command.id),
          configuration: plan.contributions.configuration,
          configurationValues: plan.configuration.values,
          extensionRoot: plan.packageDir,
          webviewResourceBase: webviewBase?.resourceBase ?? null,
          webviewCspSource: webviewBase?.cspSource ?? null
        })
      } catch (error) {
        clearTimeout(waiter.timer)
        session.activation = null
        waiter.reject(error instanceof Error ? error : new Error(String(error)))
      }
    }

    try {
      await activationPromise
      session.state = 'running'
      this.#emit(session)
    } catch (error) {
      session.state = 'failed'
      session.error = messageOf(error)
      session.expectedExit = true
      child.kill()
      this.#disposeChannels(session)
      const server = session.webviewServer
      session.webviewServer = null
      if (server !== null) void server.stop().catch(() => undefined)
      this.#emit(session)
    }
    return this.#statusOf(session)
  }

  /** Stop one host (`id`) or every live host (no id). */
  async stop(id?: string): Promise<ExtensionHostStatus> {
    return await this.#enqueue(() => this.#stopInternal(id))
  }

  async #stopInternal(id?: string): Promise<ExtensionHostStatus> {
    if (id !== undefined && this.#sessions.get(id) === undefined) return this.status()
    const targets = id === undefined
      ? [...this.#sessions.values()].filter((session) => session.child !== null)
      : [...this.#sessions.values()].filter((session) => session.id === id)
    for (const session of targets) await this.#stopSession(session)
    return id === undefined ? this.status() : this.statusFor(id)
  }

  async #stopSession(session: HostSession): Promise<void> {
    const child = session.child
    const shutdownWebviews = async (): Promise<void> => {
      this.#disposeChannels(session)
      const server = session.webviewServer
      const declared = session.contributions?.views.filter((view) => view.type === 'webview') ?? []
      session.webviewServer = null
      session.webviews = []
      if (server !== null) await server.stop().catch(() => undefined)
      for (const view of declared) this.#emitWebview({ type: 'closed', id: session.id, viewId: view.id })
    }
    if (child === null) {
      session.state = session.state === 'failed' ? 'failed' : 'stopped'
      session.commands = []
      session.views = []
      await shutdownWebviews()
      return
    }
    session.commands = []
    session.views = []
    session.webviews = []
    const deactivated = new Promise<void>((resolvePromise) => {
      const timer = setTimeout(() => {
        session.deactivation = null
        resolvePromise()
      }, DEACTIVATE_TIMEOUT_MS)
      session.deactivation = () => {
        clearTimeout(timer)
        resolvePromise()
      }
    })
    try {
      child.postMessage({ type: 'deactivate' })
    } catch {
      // Already gone; the exit handler settles the state.
    }
    await deactivated
    session.expectedExit = true
    this.#clearPending(session, new Error('The extension host was stopped.'))
    child.kill()
    session.child = null
    session.state = session.state === 'failed' ? 'failed' : 'stopped'
    session.treeGenerations.clear()
    await shutdownWebviews()
    this.#emit(session)
  }

  async #runningSession(id: string): Promise<HostSession> {
    const session = this.#sessions.get(id)
    if (session === undefined || session.child === null || session.state !== 'running') {
      throw new ExtensionHostError(
        'E-EXT-NOT-RUNNING',
        session?.state === 'failed'
          ? `The extension host failed: ${session.error ?? 'unknown error'}`
          : 'That extension is not running. Open its view or activate it first.'
      )
    }
    const workspace = this.#options.workspaceContext()
    if ((session.workspaceId ?? null) !== (workspace?.id ?? null)) {
      await this.stop(id)
      throw new ExtensionHostError('E-EXT-WORKSPACE', 'The workspace changed. Reactivate the extension to use it here.')
    }
    session.lastUsed = this.#touch()
    this.#primaryId = id
    return session
  }

  /** Invoke a command on a specific host. */
  async invokeFor(id: string, command: string, args: readonly unknown[]): Promise<unknown> {
    const session = await this.#runningSession(id)
    if (!session.commands.includes(command)) {
      throw new ExtensionHostError('E-EXT-COMMAND', `The extension does not provide "${command}".`)
    }
    return await this.#sendCommand(session, command, args)
  }

  /** Backwards-compatible command route: resolve the host that registers the command. */
  async invoke(command: string, args: readonly unknown[]): Promise<unknown> {
    const candidates = [...this.#sessions.values()].filter(
      (session) => session.child !== null && session.state === 'running' && session.commands.includes(command)
    )
    const session = candidates.find((candidate) => candidate.id === this.#primaryId) ?? candidates[0]
    if (session === undefined) {
      throw new ExtensionHostError('E-EXT-NOT-RUNNING', `No running extension provides "${command}".`)
    }
    return await this.#sendCommand(session, command, args)
  }

  async #sendCommand(session: HostSession, command: string, args: readonly unknown[]): Promise<unknown> {
    // Path and trust checks for previously submitted editor events are asynchronous.
    // Keep the resulting notifications ahead of the command on the host channel.
    await this.#documentEventQueue
    if (session.state !== 'running' || !session.child) {
      throw new ExtensionHostError('E-EXT-COMMAND', 'The extension stopped before the command could run.')
    }
    const requestId = this.#nextRequestId
    this.#nextRequestId += 1
    const result = new Promise<unknown>((resolvePromise, rejectPromise) => {
      const pending: PendingCommand = {
        resolve: resolvePromise,
        reject: rejectPromise,
        timer: setTimeout(() => undefined, 0)
      }
      const check = (): void => {
        if (!session.pendingCommands.has(requestId)) return
        // A command waiting on a real user prompt is not a hang. A synchronous loop
        // never creates UI activity, so it still hits the timeout and is terminated.
        if (session.pendingUi.size > 0 || Date.now() - session.lastUiActivity < 15_000) {
          pending.timer = setTimeout(check, COMMAND_TIMEOUT_MS)
          return
        }
        session.pendingCommands.delete(requestId)
        rejectPromise(new ExtensionHostError('E-EXT-TIMEOUT', 'The command did not finish within 10 seconds.'))
        // A synchronous loop in extension code blocks the host: terminate it.
        session.state = 'failed'
        session.error = 'A command exceeded 10 seconds; the extension host was stopped.'
        session.expectedExit = true
        session.child?.kill()
        this.#emit(session)
      }
      pending.timer = setTimeout(check, COMMAND_TIMEOUT_MS)
      session.pendingCommands.set(requestId, pending)
    })
    try {
      session.child?.postMessage({ type: 'command', requestId, command, args: [...args] })
    } catch (error) {
      const pending = session.pendingCommands.get(requestId)
      if (pending !== undefined) {
        clearTimeout(pending.timer)
        session.pendingCommands.delete(requestId)
        pending.reject(new Error(`The command could not be delivered: ${messageOf(error)}`))
      }
    }
    return await result
  }

  /** Children of one node (null = root) from the real provider behind a contributed view. */
  async getTree(
    id: string,
    viewId: string,
    parentHandle: number | null
  ): Promise<{ nodes: ExtensionTreeItem[]; generation: number }> {
    const session = await this.#runningSession(id)
    const contributed = session.contributions?.views.some((view) => view.id === viewId) ?? false
    if (!contributed) {
      throw new ExtensionHostError('E-EXT-TREE', 'That view is not contributed by this extension.')
    }
    const requestId = this.#nextRequestId
    this.#nextRequestId += 1
    const result = new Promise<{ nodes: ExtensionTreeItem[]; generation: number }>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        session.pendingTrees.delete(requestId)
        // A slow provider is a view error, not a reason to kill the host.
        rejectPromise(new ExtensionHostError('E-EXT-TIMEOUT', 'The tree provider did not answer within 8 seconds.'))
      }, TREE_TIMEOUT_MS)
      session.pendingTrees.set(requestId, { resolve: resolvePromise, reject: rejectPromise, timer })
    })
    try {
      session.child?.postMessage({ type: 'get-tree', requestId, viewId, parentHandle })
    } catch (error) {
      const pending = session.pendingTrees.get(requestId)
      if (pending !== undefined) {
        clearTimeout(pending.timer)
        session.pendingTrees.delete(requestId)
        pending.reject(new ExtensionHostError('E-EXT-TREE', `The tree request could not be delivered: ${messageOf(error)}`))
      }
    }
    const tree = await result
    const validated = extensionTreeItemSchema.array().max(500).safeParse(tree.nodes)
    if (!validated.success) {
      throw new ExtensionHostError('E-EXT-TREE', 'The extension returned a malformed tree node.')
    }
    return { nodes: validated.data, generation: tree.generation }
  }

  /** Push new merged configuration values into a running host. */
  configure(id: string, values: Readonly<Record<string, string | number | boolean | null>>): void {
    const session = this.#sessions.get(id)
    if (session === undefined || session.child === null || session.state !== 'running') return
    try {
      session.child.postMessage({ type: 'configuration-changed', values })
    } catch {
      // The host may have exited; the next request reports the honest state.
    }
  }

  /** Output channels and their bounded buffers, for a fresh renderer. */
  outputState(): { channels: Array<{ id: string; extensionId: string; name: string; lines: string[] }> } {
    return {
      channels: [...this.#sessions.values()].flatMap((session) =>
        [...session.outputChannels.values()].map((channel) => ({
          id: channel.id,
          extensionId: channel.extensionId,
          name: channel.name,
          lines: [...channel.lines]
        }))
      ).slice(0, 40)
    }
  }

  /** Resolve a contributed webview through the real provider, then return its tokenised URL. */
  async openWebview(id: string, viewId: string): Promise<{ id: string; viewId: string; url: string; generation: number }> {
    const session = await this.#runningSession(id)
    const view = session.contributions?.views.find((entry) => entry.id === viewId && entry.type === 'webview')
    if (view === undefined) throw new ExtensionHostError('E-EXT-WEBVIEW', 'That webview is not contributed by this extension.')
    const server = session.webviewServer
    if (server === null) throw new ExtensionHostError('E-EXT-WEBVIEW', 'The webview runtime is not running for this extension.')
    const requestId = this.#nextRequestId
    this.#nextRequestId += 1
    const opened = new Promise<void>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        session.pendingOpenWebviews.delete(requestId)
        rejectPromise(new ExtensionHostError('E-EXT-TIMEOUT', 'The webview provider did not resolve within 8 seconds.'))
      }, WEBVIEW_OPEN_TIMEOUT_MS)
      session.pendingOpenWebviews.set(requestId, { resolve: resolvePromise, reject: rejectPromise, timer })
    })
    try {
      session.child?.postMessage({ type: 'open-webview', requestId, viewId })
    } catch (error) {
      const pending = session.pendingOpenWebviews.get(requestId)
      if (pending !== undefined) {
        clearTimeout(pending.timer)
        session.pendingOpenWebviews.delete(requestId)
        pending.reject(new Error(`The webview request could not be delivered: ${messageOf(error)}`))
      }
    }
    await opened
    // Providers commonly set html inside resolveWebviewView; allow a bounded asynchronous setter.
    for (let attempt = 0; attempt < 40 && !server.hasHtml(viewId); attempt += 1) {
      await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 50))
    }
    const url = server.url(viewId)
    if (url === null) throw new ExtensionHostError('E-EXT-WEBVIEW', 'The webview server did not produce a URL.')
    return { id, viewId, url, generation: server.generation(viewId) }
  }

  /** The renderer unmounted the view: fire visibility/dispose in the extension provider. */
  closeWebview(id: string, viewId: string): void {
    const session = this.#sessions.get(id)
    if (session === undefined || session.child === null || session.state !== 'running') return
    try {
      session.child.postMessage({ type: 'webview-close', viewId })
    } catch {
      // Host may have exited; the next open reports the honest state.
    }
    const declared = session.contributions?.views.some((view) => view.id === viewId && view.type === 'webview') ?? false
    const server = session.webviewServer
    if (server !== null && declared) server.remove(viewId)
    if (declared) this.#emitWebview({ type: 'closed', id, viewId })
  }

  /** A validated renderer webview message delivered to onDidReceiveMessage. */
  receiveWebviewMessage(id: string, viewId: string, payload: unknown): void {
    const session = this.#sessions.get(id)
    if (session === undefined || session.child === null || session.state !== 'running') {
      throw new ExtensionHostError('E-EXT-NOT-RUNNING', 'That extension is not running.')
    }
    const view = session.contributions?.views.find((entry) => entry.id === viewId && entry.type === 'webview')
    if (view === undefined) throw new ExtensionHostError('E-EXT-WEBVIEW', 'That webview is not contributed by this extension.')
    let encoded: string
    try {
      encoded = JSON.stringify(payload)
    } catch {
      throw new ExtensionHostError('E-EXT-WEBVIEW', 'The webview message is not JSON-serialisable.')
    }
    if (encoded.length > MAX_WEBVIEW_MESSAGE_BYTES) {
      throw new ExtensionHostError('E-EXT-WEBVIEW', 'The webview message exceeds 64 KB.')
    }
    if (!this.#allowWebviewMessage(session)) {
      throw new ExtensionHostError('E-EXT-WEBVIEW', 'The webview message rate limit (200 per 10 seconds) was exceeded.')
    }
    session.child.postMessage({ type: 'webview-message', viewId, payload })
  }

  /** Extension-to-webview message; true only when the view is open and has HTML. */
  postWebviewMessage(id: string, viewId: string, payload: unknown): boolean {
    const session = this.#sessions.get(id)
    if (session === undefined || session.child === null || session.state !== 'running') return false
    const declared = session.contributions?.views.some((view) => view.id === viewId && view.type === 'webview') ?? false
    const server = session.webviewServer
    if (!declared || server === null || !server.hasHtml(viewId)) return false
    let encoded: string
    try {
      encoded = JSON.stringify(payload)
    } catch {
      return false
    }
    if (encoded.length > MAX_WEBVIEW_MESSAGE_BYTES) return false
    if (!this.#allowWebviewMessage(session)) return false
    this.#emitWebview({ type: 'message', id, viewId, payload })
    return true
  }

  /** Record the user's real answer to a pending prompt. */
  respondUi(input: ExtensionUiResponseInput): void {
    const pending = this.#sessions.get(this.#sessionForUi(input.requestId)?.id ?? '')?.pendingUi.get(input.requestId)
    if (pending === undefined) {
      throw new ExtensionHostError('E-EXT-UI', 'That prompt is no longer waiting for an answer.')
    }
    if (pending.kind !== input.kind) {
      throw new ExtensionHostError('E-EXT-UI', 'The prompt answer has the wrong kind.')
    }
    const activitySession = this.#sessionForUi(input.requestId)
    if (activitySession !== undefined) activitySession.lastUiActivity = Date.now()
    if (input.kind === 'quickPick') {
      const selected = input.selected
      if (selected !== null && selected.some((index) => index >= pending.itemCount)) {
        throw new ExtensionHostError('E-EXT-UI', 'The selected Quick Pick item is out of range.')
      }
      if (selected !== null && !pending.canPickMany && selected.length > 1) {
        throw new ExtensionHostError('E-EXT-UI', 'This Quick Pick accepts one item.')
      }
      const session = this.#sessionForUi(input.requestId)
      if (session === undefined) throw new ExtensionHostError('E-EXT-UI', 'That prompt is no longer waiting for an answer.')
      session.pendingUi.delete(input.requestId)
      clearTimeout(pending.timer)
      this.#post(session, {
        type: 'ui-response',
        requestId: pending.hostRequestId,
        cancelled: selected === null,
        selected: selected ?? []
      })
      return
    }
    const session = this.#sessionForUi(input.requestId)
    if (session === undefined) throw new ExtensionHostError('E-EXT-UI', 'That prompt is no longer waiting for an answer.')
    session.pendingUi.delete(input.requestId)
    clearTimeout(pending.timer)
    this.#post(session, {
      type: 'ui-response',
      requestId: pending.hostRequestId,
      cancelled: input.value === null,
      value: input.value ?? ''
    })
  }

  /** Run the extension's real validateInput callback for a pending Input Box. */
  async validateUi(input: ExtensionUiValidationInput): Promise<{ message: string | null }> {
    const session = this.#sessionForUi(input.requestId)
    const pending = session?.pendingUi.get(input.requestId)
    if (session === undefined || pending === undefined || pending.kind !== 'inputBox') {
      throw new ExtensionHostError('E-EXT-UI', 'That Input Box is no longer waiting for validation.')
    }
    if (!pending.validates) return { message: null }
    session.lastUiActivity = Date.now()
    const requestId = pending.hostRequestId
    const result = new Promise<string | null>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        session.pendingUiValidations.delete(requestId)
        rejectPromise(new ExtensionHostError('E-EXT-TIMEOUT', 'The Input Box validation timed out.'))
      }, 3_000)
      session.pendingUiValidations.set(requestId, { resolve: resolvePromise, timer })
    })
    session.child?.postMessage({ type: 'ui-validate', requestId, value: input.value.slice(0, 4_000) })
    return { message: await result }
  }

  #sessionForUi(requestId: string): HostSession | undefined {
    for (const session of this.#sessions.values()) {
      if (session.pendingUi.has(requestId)) return session
    }
    return undefined
  }

  #uiRequest(session: HostSession, raw: Record<string, unknown>): void {
    session.lastUiActivity = Date.now()
    const hostRequestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
    if (hostRequestId < 0) return
    const requestId = randomUUID()
    if (raw['kind'] === 'quickPick') {
      const items = Array.isArray(raw['items'])
        ? raw['items'].slice(0, 200).map((entry): ExtensionQuickPickItem => {
            const record = isRecord(entry) ? entry : {}
            return {
              label: String(record['label'] ?? '(unnamed)').slice(0, 300),
              description: typeof record['description'] === 'string' ? record['description'].slice(0, 300) : null,
              detail: typeof record['detail'] === 'string' ? record['detail'].slice(0, 1_000) : null,
              picked: record['picked'] === true
            }
          })
        : []
      if (items.length === 0) {
        this.#post(session, { type: 'ui-response', requestId: hostRequestId, cancelled: true, selected: [] })
        return
      }
      const options = isRecord(raw['options']) ? raw['options'] : {}
      const canPickMany = options['canPickMany'] === true
      const timer = setTimeout(() => {
        session.pendingUi.delete(requestId)
        try { this.#options.onUiCancel?.(requestId) } catch { /* renderer teardown */ }
      }, UI_TIMEOUT_MS)
      session.pendingUi.set(requestId, {
        requestId,
        hostRequestId,
        kind: 'quickPick',
        itemCount: items.length,
        canPickMany,
        timer,
        validates: false
      })
      try {
        this.#options.onUiRequest?.({
          requestId,
          extensionId: session.id,
          kind: 'quickPick',
          items,
          options: {
            title: typeof options['title'] === 'string' ? options['title'].slice(0, 120) : null,
            placeHolder: typeof options['placeHolder'] === 'string' ? options['placeHolder'].slice(0, 300) : null,
            canPickMany,
            ignoreFocusOut: options['ignoreFocusOut'] === true,
            matchOnDescription: options['matchOnDescription'] === true,
            matchOnDetail: options['matchOnDetail'] === true
          }
        })
      } catch {
        session.pendingUi.delete(requestId)
        clearTimeout(timer)
        this.#post(session, { type: 'ui-response', requestId: hostRequestId, cancelled: true, selected: [] })
      }
      return
    }
    if (raw['kind'] === 'inputBox') {
      const options = isRecord(raw['options']) ? raw['options'] : {}
      const validates = options['validates'] === true
      const timer = setTimeout(() => {
        session.pendingUi.delete(requestId)
        try { this.#options.onUiCancel?.(requestId) } catch { /* renderer teardown */ }
      }, UI_TIMEOUT_MS)
      session.pendingUi.set(requestId, {
        requestId,
        hostRequestId,
        kind: 'inputBox',
        itemCount: 0,
        canPickMany: false,
        timer,
        validates
      })
      try {
        this.#options.onUiRequest?.({
          requestId,
          extensionId: session.id,
          kind: 'inputBox',
          options: {
            title: typeof options['title'] === 'string' ? options['title'].slice(0, 120) : null,
            prompt: typeof options['prompt'] === 'string' ? options['prompt'].slice(0, 500) : null,
            placeHolder: typeof options['placeHolder'] === 'string' ? options['placeHolder'].slice(0, 300) : null,
            value: typeof options['value'] === 'string' ? options['value'].slice(0, 4_000) : '',
            password: options['password'] === true,
            ignoreFocusOut: options['ignoreFocusOut'] === true,
            validates
          }
        })
      } catch {
        session.pendingUi.delete(requestId)
        clearTimeout(timer)
        this.#post(session, { type: 'ui-response', requestId: hostRequestId, cancelled: true, value: '' })
      }
    }
  }

  #createOutputChannel(session: HostSession, name: string): string {
    if (session.outputChannels.size >= MAX_OUTPUT_CHANNELS) {
      throw new Error('Too many output channels in this extension host.')
    }
    const id = randomUUID()
    const channel: OutputChannelState = {
      id,
      name: name.slice(0, 120),
      extensionId: session.id,
      lines: [],
      chars: 0,
      truncated: false
    }
    session.outputChannels.set(id, channel)
    this.#emitOutput({ type: 'created', channel: this.#channelSummary(channel) })
    return id
  }

  #appendOutput(session: HostSession, channelId: string, text: string): void {
    const channel = session.outputChannels.get(channelId)
    if (channel === undefined) throw new Error('That output channel is no longer available.')
    const value = text.slice(0, 16_384)
    if (value.length === 0) return
    channel.lines.push(value)
    channel.chars += value.length
    while (channel.lines.length > MAX_OUTPUT_LINES || channel.chars > MAX_OUTPUT_CHARS) {
      const removed = channel.lines.shift()
      if (removed === undefined) break
      channel.chars -= removed.length
      if (!channel.truncated) {
        channel.truncated = true
        channel.lines.unshift('[earlier output truncated]\n')
        channel.chars += '[earlier output truncated]\n'.length
      }
    }
    this.#emitOutput({ type: 'append', channelId, text: value })
  }

  #outputCommand(session: HostSession, channelId: string, action: 'clear' | 'show' | 'hide' | 'dispose'): void {
    const channel = session.outputChannels.get(channelId)
    if (channel === undefined) throw new Error('That output channel is no longer available.')
    if (action === 'clear') {
      channel.lines = []
      channel.chars = 0
      channel.truncated = false
      this.#emitOutput({ type: 'clear', channelId })
      return
    }
    if (action === 'dispose') {
      session.outputChannels.delete(channelId)
      this.#emitOutput({ type: 'disposed', channelId })
      return
    }
    this.#emitOutput({ type: action, channelId })
  }

  #postRpc(session: HostSession, requestId: number, value: unknown, error?: unknown): void {
    if (error === undefined) this.#post(session, { type: 'rpc-result', requestId, ok: true, value })
    else this.#post(session, { type: 'rpc-result', requestId, ok: false, error: messageOf(error) })
  }

  dispose(): void {
    for (const pending of this.#documents.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('The editor window closed.'))
    }
    this.#documents.clear()
    for (const session of this.#sessions.values()) {
      session.expectedExit = true
      this.#clearPending(session, new Error('The extension host was disposed.'))
      this.#disposeChannels(session)
      const server = session.webviewServer
      session.webviewServer = null
      if (server !== null) void server.stop().catch(() => undefined)
      session.child?.kill()
      session.child = null
    }
    this.#sessions.clear()
  }

  #onMessage(session: HostSession, raw: unknown): void {
    if (!isRecord(raw)) return
    switch (raw['type']) {
      case 'activated': {
        session.commands = Array.isArray(raw['commands'])
          ? raw['commands'].filter((command): command is string => typeof command === 'string').slice(0, 200)
          : []
        session.views = Array.isArray(raw['views'])
          ? raw['views'].filter((view): view is string => typeof view === 'string').slice(0, 100)
          : []
        session.webviews = Array.isArray(raw['webviews'])
          ? raw['webviews'].filter((view): view is string => typeof view === 'string').slice(0, 100)
          : []
        const waiter = session.activation
        session.activation = null
        if (waiter !== null) {
          clearTimeout(waiter.timer)
          waiter.resolve()
        }
        return
      }
      case 'activation-error': {
        const waiter = session.activation
        session.activation = null
        if (waiter !== null) {
          clearTimeout(waiter.timer)
          waiter.reject(new ExtensionHostError('E-EXT-ACTIVATION', String(raw['message'] ?? 'The extension could not be activated.')))
        }
        return
      }
      case 'command-result': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const pending = session.pendingCommands.get(requestId)
        if (pending === undefined) return
        clearTimeout(pending.timer)
        session.pendingCommands.delete(requestId)
        if (raw['ok'] === true) pending.resolve(raw['value'])
        else pending.reject(new ExtensionHostError('E-EXT-COMMAND', String(raw['error'] ?? 'The command failed.')))
        return
      }
      case 'tree-result': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const pending = session.pendingTrees.get(requestId)
        if (pending === undefined) return
        clearTimeout(pending.timer)
        session.pendingTrees.delete(requestId)
        if (raw['ok'] === true && Array.isArray(raw['nodes'])) {
          const generation = typeof raw['generation'] === 'number' && Number.isInteger(raw['generation']) && raw['generation'] >= 0
            ? raw['generation']
            : 0
          pending.resolve({ nodes: raw['nodes'] as ExtensionTreeItem[], generation })
        } else {
          const code = raw['code'] === 'stale' ? 'E-EXT-STALE' : 'E-EXT-TREE'
          pending.reject(new ExtensionHostError(code, String(raw['error'] ?? 'The tree request failed.')))
        }
        return
      }
      case 'tree-changed': {
        const viewId = typeof raw['viewId'] === 'string' ? raw['viewId'] : ''
        if (viewId.length === 0) return
        const generation = (session.treeGenerations.get(viewId) ?? 0) + 1
        session.treeGenerations.set(viewId, generation)
        try {
          this.#options.onTreeChanged?.({ id: session.id, viewId, generation })
        } catch {
          // ignore renderer teardown
        }
        return
      }
      case 'deactivated': {
        session.deactivation?.()
        session.deactivation = null
        return
      }
      case 'notification': {
        this.#pushMessage(session, `${String(raw['level'] ?? 'info')}: ${String(raw['message'] ?? '')}`)
        this.#emit(session)
        return
      }
      case 'status': {
        this.#pushMessage(session, `status: ${String(raw['text'] ?? '')}`)
        this.#emit(session)
        return
      }
      case 'log': {
        this.#pushMessage(session, `log: ${String(raw['message'] ?? '')}`)
        this.#emit(session)
        return
      }
      case 'webview-open-result': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const pending = session.pendingOpenWebviews.get(requestId)
        if (pending === undefined) return
        clearTimeout(pending.timer)
        session.pendingOpenWebviews.delete(requestId)
        if (raw['ok'] === true) pending.resolve()
        else pending.reject(new ExtensionHostError('E-EXT-WEBVIEW', String(raw['error'] ?? 'The webview provider failed.')))
        return
      }
      case 'webview-set-html': {
        const viewId = typeof raw['viewId'] === 'string' ? raw['viewId'] : ''
        const html = typeof raw['html'] === 'string' ? raw['html'] : ''
        const server = session.webviewServer
        const declared = session.contributions?.views.some((view) => view.id === viewId && view.type === 'webview') ?? false
        if (server === null || viewId.length === 0 || !declared) return
        try {
          const generation = server.setHtml(viewId, html, raw['enableScripts'] !== false)
          this.#emitWebview({ type: 'updated', id: session.id, viewId, generation })
        } catch (error) {
          this.#pushMessage(session, `webview: ${messageOf(error)}`)
          this.#emit(session)
        }
        return
      }
      case 'webview-post': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const viewId = typeof raw['viewId'] === 'string' ? raw['viewId'] : ''
        const delivered = this.postWebviewMessage(session.id, viewId, raw['payload'])
        this.#postRpc(session, requestId, { delivered })
        return
      }
      case 'webview-disposed': {
        const viewId = typeof raw['viewId'] === 'string' ? raw['viewId'] : ''
        const server = session.webviewServer
        if (server !== null && viewId.length > 0) server.remove(viewId)
        if (viewId.length > 0) this.#emitWebview({ type: 'closed', id: session.id, viewId })
        return
      }
      case 'ui-request': {
        this.#uiRequest(session, raw)
        return
      }
      case 'ui-expired': {
        const hostRequestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        for (const [requestId, pending] of session.pendingUi) {
          if (pending.hostRequestId !== hostRequestId) continue
          session.pendingUi.delete(requestId)
          clearTimeout(pending.timer)
          try { this.#options.onUiCancel?.(requestId) } catch { /* renderer teardown */ }
        }
        return
      }
      case 'ui-validation-result': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const pending = session.pendingUiValidations.get(requestId)
        if (pending === undefined) return
        clearTimeout(pending.timer)
        session.pendingUiValidations.delete(requestId)
        pending.resolve(typeof raw['message'] === 'string' && raw['message'].length > 0 ? raw['message'].slice(0, 500) : null)
        return
      }
      case 'output-create': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        try {
          const id = this.#createOutputChannel(session, String(raw['name'] ?? 'Output'))
          this.#postRpc(session, requestId, { id })
        } catch (error) {
          this.#postRpc(session, requestId, null, error)
        }
        return
      }
      case 'output-append':
      case 'output-clear':
      case 'output-show':
      case 'output-hide':
      case 'output-dispose': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const channelId = typeof raw['channelId'] === 'string' ? raw['channelId'] : ''
        try {
          if (raw['type'] === 'output-append') this.#appendOutput(session, channelId, String(raw['text'] ?? ''))
          else this.#outputCommand(session, channelId, raw['type'].slice('output-'.length) as 'clear' | 'show' | 'hide' | 'dispose')
          this.#postRpc(session, requestId, null)
        } catch (error) {
          this.#postRpc(session, requestId, null, error)
        }
        return
      }
      case 'fs-read-text': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#readWorkspaceFile(session, String(raw['path'] ?? '')).then(
          (content) => this.#postRpc(session, requestId, { content }),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'document-batch': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#applyDocumentBatch(session, raw['entries']).then(
          () => this.#postRpc(session, requestId, true),
          () => this.#postRpc(session, requestId, false)
        )
        return
      }
      case 'document-save': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const parsed = extensionDocumentSaveSchema.safeParse(raw['save'])
        if (!parsed.success || !session.permissions.includes('workspace-save')) {
          this.#postRpc(session, requestId, false)
          return
        }
        void this.#openTextDocument(session, raw['uri'], null, parsed.data).then(
          () => this.#postRpc(session, requestId, true),
          () => this.#postRpc(session, requestId, false)
        )
        return
      }
      case 'document-edit': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const parsed = extensionDocumentEditSchema.safeParse(raw['edit'])
        if (!parsed.success || !session.permissions.includes('workspace-edit')) {
          this.#postRpc(session, requestId, false)
          return
        }
        void this.#openTextDocument(session, raw['uri'], parsed.data).then(
          () => this.#postRpc(session, requestId, true),
          () => this.#postRpc(session, requestId, false)
        )
        return
      }
      case 'document-open': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#openTextDocument(session, raw['uri']).then(
          (document) => this.#postRpc(session, requestId, document),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'fs-read': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#readWorkspaceUri(session, raw['uri']).then(
          (content) => this.#postRpc(session, requestId, { content }),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'fs-stat': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#statWorkspaceUri(session, raw['uri']).then(
          (stat) => this.#postRpc(session, requestId, { stat }),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'fs-read-directory': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        void this.#readWorkspaceDirectory(session, raw['uri']).then(
          (entries) => this.#postRpc(session, requestId, { entries }),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'state-update': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const runtime = this.#options.runtimeState
        if (runtime === undefined) {
          this.#postRpc(session, requestId, null, new Error('Extension state is unavailable.'))
          return
        }
        const scope = raw['scope'] === 'workspace' ? 'workspace' : 'global'
        const key = typeof raw['key'] === 'string' ? raw['key'] : ''
        try {
          runtime.update(
            session.id,
            scope,
            session.workspaceId,
            key,
            raw['delete'] === true ? undefined : raw['value'] as ExtensionStateValue
          )
          this.#postRpc(session, requestId, null)
        } catch (error) {
          this.#postRpc(session, requestId, null, error)
        }
        return
      }
      case 'secret-get': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const runtime = this.#options.runtimeState
        if (runtime === undefined) {
          this.#postRpc(session, requestId, null, new Error('Secret storage is unavailable.'))
          return
        }
        void runtime.getSecret(session.id, String(raw['key'] ?? '')).then(
          (value) => this.#postRpc(session, requestId, { value: value ?? null }),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'secret-store': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const runtime = this.#options.runtimeState
        if (runtime === undefined) {
          this.#postRpc(session, requestId, null, new Error('Secret storage is unavailable.'))
          return
        }
        void runtime.storeSecret(session.id, String(raw['key'] ?? ''), String(raw['value'] ?? '')).then(
          () => this.#postRpc(session, requestId, null),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'auth-get-session': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const auth = this.#options.auth
        if (auth === undefined) {
          this.#postRpc(session, requestId, null, new Error('Authentication is unavailable.'))
          return
        }
        const providerId = String(raw['providerId'] ?? '')
        const scopes = Array.isArray(raw['scopes'])
          ? raw['scopes'].filter((entry): entry is string => typeof entry === 'string').slice(0, 10)
          : []
        const options = isRecord(raw['options']) ? raw['options'] : {}
        void auth.getSession(session.id, providerId, scopes, {
          createIfNone: options['createIfNone'] !== false,
          silent: options['silent'] === true
        }).then(
          (result) => {
            if (result !== null) this.#broadcastAuth()
            this.#postRpc(session, requestId, { session: result })
          },
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'auth-get-accounts': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const auth = this.#options.auth
        if (auth === undefined) {
          this.#postRpc(session, requestId, null, new Error('Authentication is unavailable.'))
          return
        }
        try {
          this.#postRpc(session, requestId, { accounts: auth.getAccounts(session.id, String(raw['providerId'] ?? '')) })
        } catch (error) {
          this.#postRpc(session, requestId, null, error)
        }
        return
      }
      case 'auth-remove-session': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const auth = this.#options.auth
        if (auth === undefined) {
          this.#postRpc(session, requestId, null, new Error('Authentication is unavailable.'))
          return
        }
        void auth.removeSession(session.id, String(raw['sessionId'] ?? '')).then(
          (removed) => {
            if (removed) this.#broadcastAuth()
            this.#postRpc(session, requestId, { removed })
          },
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'secret-delete': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const runtime = this.#options.runtimeState
        if (runtime === undefined) {
          this.#postRpc(session, requestId, null, new Error('Secret storage is unavailable.'))
          return
        }
        void runtime.deleteSecret(session.id, String(raw['key'] ?? '')).then(
          () => this.#postRpc(session, requestId, null),
          (error: unknown) => this.#postRpc(session, requestId, null, error)
        )
        return
      }
      case 'read-file': {
        const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
        const path = typeof raw['path'] === 'string' ? raw['path'] : ''
        void this.#readWorkspaceFile(session, path).then(
          (content) => this.#post(session, { type: 'read-file-result', requestId, ok: true, content }),
          (error: unknown) => this.#post(session, { type: 'read-file-result', requestId, ok: false, error: messageOf(error) })
        )
        return
      }
      default:
        return
    }
  }

  #post(session: HostSession, message: unknown): void {
    try {
      session.child?.postMessage(message)
    } catch {
      // The host may have exited between the read and the reply.
    }
  }

  #broadcastAuth(): void {
    for (const session of this.#sessions.values()) {
      if (session.child !== null && session.state === 'running') {
        this.#post(session, { type: 'auth-changed' })
      }
    }
  }

  #requireWorkspaceRead(session: HostSession): string {
    const root = session.workspaceRoot
    if (root === null) throw new Error('No workspace is open.')
    const context = this.#options.workspaceContext()
    if (context?.root !== root || context.id !== session.workspaceId) throw new Error('The workspace changed.')
    if (!session.permissions.includes('workspace-read')) throw new Error('This extension needs workspace-read permission.')
    if (!extensionWorkspaceReadAllowed(['workspace-read'], this.#options.workspaceTrusted?.() ?? false)) {
      throw new Error(WORKSPACE_READ_TRUST_REFUSAL)
    }
    return root
  }

  #uriPath(raw: unknown): string {
    if (!isRecord(raw)) throw new Error('A Uri is required.')
    if (raw['scheme'] !== 'file') throw new Error('Only file: URIs are supported by workspace.fs here.')
    if (typeof raw['authority'] === 'string' && raw['authority'].length > 0) {
      throw new Error('File URIs with an authority are not supported.')
    }
    const path = typeof raw['path'] === 'string' ? raw['path'] : ''
    if (path.length === 0 || path.length > 3_000 || path.includes('\0')) throw new Error('The URI path is invalid.')
    if (process.platform === 'win32' && /^\/[A-Za-z]:\//u.test(path)) return path.slice(1).replace(/\//gu, '\\')
    return path
  }

  async #resolveWorkspaceUri(session: HostSession, raw: unknown): Promise<{ realRoot: string; real: string }> {
    const root = this.#requireWorkspaceRead(session)
    const candidate = this.#uriPath(raw)
    if (isAbsolute(candidate) !== true) throw new Error('workspace.fs requires an absolute file URI.')
    const realRoot = await realpath(root)
    const real = await realpath(candidate).catch(() => null)
    if (real === null) throw new Error('The workspace file or directory does not exist.')
    const inside = relative(realRoot, real)
    if (inside.startsWith('..') || isAbsolute(inside)) {
      throw new Error('The path is outside the workspace.')
    }
    this.#requireWorkspaceRead(session)
    return { realRoot, real }
  }

  async #readWorkspaceUri(session: HostSession, raw: unknown): Promise<string> {
    const { real } = await this.#resolveWorkspaceUri(session, raw)
    return (await this.#readBoundedFile(session, real)).toString('base64')
  }

  async #readBoundedFile(session: HostSession, path: string): Promise<Buffer> {
    const before = await lstat(path,{bigint:true})
    if (!before.isFile() || before.nlink !== 1n || before.size > MAX_WORKSPACE_FILE_BYTES) {
      throw new Error('Only regular, unlinked workspace files up to 1 MB can be read.')
    }
    const file = await open(path,'r')
    try {
      const info = await file.stat({bigint:true})
      if (before.dev !== info.dev || before.ino !== info.ino || info.nlink !== 1n ||
          before.size !== info.size || await realpath(path) !== path) throw new Error('The workspace file changed. Retry the read.')
      this.#requireWorkspaceRead(session)
      const bytes = Buffer.alloc(Number(info.size))
      let offset = 0
      while (offset < bytes.length) {
        const {bytesRead} = await file.read(bytes,offset,bytes.length-offset,offset)
        if (!bytesRead) throw new Error('The workspace file changed. Retry the read.')
        offset += bytesRead
      }
      const after = await file.stat({bigint:true})
      if (info.size !== after.size || info.ctimeNs !== after.ctimeNs || info.mtimeNs !== after.mtimeNs || after.nlink !== 1n) {
        throw new Error('The workspace file changed. Retry the read.')
      }
      this.#requireWorkspaceRead(session)
      return bytes
    } finally { await file.close() }
  }

  async #applyDocumentBatch(session: HostSession, raw: unknown): Promise<void> {
    if (!session.permissions.includes('workspace-edit') || !Array.isArray(raw) || raw.length < 1 || raw.length > 16) throw new Error('Invalid edit batch or missing permission.')
    const batch: ExtensionDocumentBatch = []
    const paths = new Set<string>()
    let total = 0
    for (const entry of raw) {
      if (!isRecord(entry)) throw new Error('Invalid document edit.')
      const edit = extensionDocumentEditSchema.parse(entry['edit'])
      const { realRoot, real } = await this.#resolveWorkspaceUri(session, entry['uri'])
      const key = process.platform === 'win32' ? real.toLowerCase() : real
      if (paths.has(key)) throw new Error('Duplicate document aliases are not supported.')
      paths.add(key)
      total += edit.expectedText.length + edit.edits.reduce((sum, item) => sum + item.text.length, 0)
      if (total > 4 * MAX_WORKSPACE_FILE_BYTES) throw new Error('The edit batch exceeds 4 MB.')
      batch.push({ path: relative(realRoot, real).replace(/\\/gu, '/'), edit })
    }
    await this.#openTextDocument(session, (raw[0] as Record<string, unknown>)['uri'], null, null, batch)
  }

  async #openTextDocument(session: HostSession, raw: unknown, edit: ExtensionDocumentEdit | null = null, save: ExtensionDocumentSave | null = null, batch: ExtensionDocumentBatch | null = null): Promise<ExtensionDocumentSnapshot> {
    const { realRoot, real } = await this.#resolveWorkspaceUri(session, raw)
    const root = session.workspaceRoot!
    const path = relative(realRoot, real).replace(/\\/gu, '/')
    const document = await this.#editorRequest(root, path, edit, save, batch)
    this.#requireWorkspaceRead(session)
    if (document !== null) return document
    if (edit !== null || save !== null || batch !== null) throw new Error('Edits and saves require an open editor document.')
    const text = Buffer.from(await this.#readWorkspaceUri(session, raw), 'base64').toString('utf8')
    return { text, languageId: 'plaintext', version: 1, isDirty: false }
  }

  async runtimeEditor(root: string, path: string, edit: ExtensionDocumentEdit | null = null): Promise<ExtensionDocumentSnapshot> {
    const document = await this.#editorRequest(root, path, edit, null, null)
    if (!document) throw new Error('Open the file in the editor before running this command.')
    return document
  }

  async #editorRequest(root: string, path: string, edit: ExtensionDocumentEdit | null, save: ExtensionDocumentSave | null, batch: ExtensionDocumentBatch | null): Promise<ExtensionDocumentSnapshot | null> {
    if (this.#options.workspaceContext()?.root !== root) throw new Error('The workspace changed.')
    if (!this.#options.workspaceTrusted?.()) throw new Error(WORKSPACE_READ_TRUST_REFUSAL)
    if (this.#options.onDocumentRequest === undefined) throw new Error('The editor document bridge is unavailable.')
    if (this.#documents.size >= 32) throw new Error('Too many pending document requests.')
    const requestId = randomUUID()
    const document = await new Promise<ExtensionDocumentSnapshot | null>((resolve, reject) => {
      const timer = setTimeout(() => { this.#documents.delete(requestId); reject(new Error('The editor did not answer the document request.')) }, 5_000)
      this.#documents.set(requestId, { resolve, reject, timer })
      try { this.#options.onDocumentRequest!({ requestId, root, path, edit, save, batch, expiresAt: Date.now() + 5_000 }) }
      catch (error) { clearTimeout(timer); this.#documents.delete(requestId); reject(error) }
    })
    if (this.#options.workspaceContext()?.root !== root) throw new Error('The workspace changed.')
    if (!this.#options.workspaceTrusted?.()) throw new Error(WORKSPACE_READ_TRUST_REFUSAL)
    return document === null ? null : extensionDocumentSnapshotSchema.parse(document)
  }

  async #statWorkspaceUri(
    session: HostSession,
    raw: unknown
  ): Promise<{ type: number; ctime: number; mtime: number; size: number }> {
    const { real } = await this.#resolveWorkspaceUri(session, raw)
    const before = await lstat(real)
    const info = before.isSymbolicLink() ? await stat(real) : before
    this.#requireWorkspaceRead(session)
    const base = info.isDirectory() ? 2 : info.isFile() ? 1 : 0
    return {
      type: before.isSymbolicLink() ? base | 64 : base,
      ctime: info.ctimeMs,
      mtime: info.mtimeMs,
      size: info.isFile() ? info.size : 0
    }
  }

  async #readWorkspaceDirectory(session: HostSession, raw: unknown): Promise<Array<[string, number]>> {
    const { real } = await this.#resolveWorkspaceUri(session, raw)
    const info = await stat(real)
    if (!info.isDirectory()) throw new Error('workspace.fs.readDirectory needs a directory URI.')
    const entries = await readdir(real, { withFileTypes: true })
    this.#requireWorkspaceRead(session)
    const out: Array<[string, number]> = []
    for (const entry of entries.slice(0, 500)) {
      if (entry.isSymbolicLink()) continue
      if (entry.isFile()) out.push([entry.name.slice(0, 255), 1])
      else if (entry.isDirectory()) out.push([entry.name.slice(0, 255), 2])
    }
    out.sort((a, b) => a[0].localeCompare(b[0]))
    return out
  }

  /** Confine a read to the workspace the session activated in, refusing escapes. */
  async #readWorkspaceFile(session: HostSession, candidate: string): Promise<string> {
    const root = this.#requireWorkspaceRead(session)
    if (candidate.length === 0 || candidate.length > 400 || isAbsolute(candidate) || /^[A-Za-z]:/u.test(candidate)) {
      throw new Error('Only workspace-relative paths can be read.')
    }
    const realRoot = await realpath(root)
    const realFile = await realpath(resolve(realRoot, candidate))
    const inside = relative(realRoot, realFile)
    if (inside.length === 0 || inside.startsWith('..') || isAbsolute(inside) || realFile === realRoot) {
      throw new Error('The path is outside the workspace.')
    }
    if (!realFile.startsWith(`${realRoot}${sep}`) && !realFile.startsWith(`${realRoot}/`) && !realFile.startsWith(`${realRoot}\\`)) {
      throw new Error('The path is outside the workspace.')
    }
    return (await this.#readBoundedFile(session, realFile)).toString('utf8')
  }
}
