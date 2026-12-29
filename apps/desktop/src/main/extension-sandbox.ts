/**
 * Tier 1 sandbox (Milestones 39–43, M2; Session F tree views).
 *
 * Extension CODE runs only here, never in the main process. The script is compiled inside
 * a fresh `vm` context with code generation disabled, so `eval`/`new Function` are refused
 * and the extension sees no `process`, ambient filesystem or Electron IPC. `require`
 * exposes the frozen supported `vscode` API and bounded relative CommonJS/JSON modules
 * from the installed package. It never delegates resolution to Node's ambient loader.
 * The older `sxclaw` global exposes the same core capabilities.
 *
 * The VS Code surface is deliberately partial and documented as such: tree data
 * providers, commands, configuration, notifications, status, workspace documents,
 * scoped authentication, prompts, output and constrained webviews. Supported operations
 * retain their permission checks; there is no arbitrary Node or Electron API access.
 *
 * TRUST BOUNDARY, stated plainly: Node does not consider `vm` a security boundary against
 * deliberately malicious code, so the host this runs in (`extension-host-entry.ts`) is a
 * disposable separate process with no secrets, and the UI requires an explicit permission
 * grant before anything executes.
 */

import { createContext, compileFunction, runInContext } from 'node:vm'
import { dirname, join, posix } from 'node:path'
import type { PackageModuleReader } from './extension-package-modules'
import { Position, Range, Selection, TextEdit, EndOfLine } from './extension-text-types'
import { ExtensionTextDocument, updateExtensionTextDocument } from './extension-text-document'
import type { ExtensionDocumentSnapshot, ExtensionDocumentEdit, ExtensionDocumentSave, ExtensionDocumentEvent } from '@openassist/shared-contracts'

export const EXTENSION_PERMISSIONS = [
  'commands',
  'notifications',
  'workspace-read',
  'workspace-edit',
  'workspace-save',
  'status',
  'views',
  'configuration',
  'output',
  'ui',
  'webviews',
  'authentication'
] as const
export type ExtensionPermission = (typeof EXTENSION_PERMISSIONS)[number]

export const isExtensionPermission = (value: unknown): value is ExtensionPermission =>
  typeof value === 'string' && (EXTENSION_PERMISSIONS as readonly string[]).includes(value)

export interface SerializedUri {
  readonly scheme: string
  readonly authority: string
  readonly path: string
  readonly query: string
  readonly fragment: string
}

export interface SandboxFileStat {
  readonly type: number
  readonly ctime: number
  readonly mtime: number
  readonly size: number
}

export interface SandboxQuickPickOptions {
  readonly title: string | null
  readonly placeHolder: string | null
  readonly canPickMany: boolean
  readonly ignoreFocusOut: boolean
  readonly matchOnDescription: boolean
  readonly matchOnDetail: boolean
}

export interface SandboxQuickPickItem {
  readonly label: string
  readonly description: string | null
  readonly detail: string | null
  readonly picked: boolean
}

export interface SandboxInputBoxOptions {
  readonly title: string | null
  readonly prompt: string | null
  readonly placeHolder: string | null
  readonly value: string
  readonly password: boolean
  readonly ignoreFocusOut: boolean
  readonly validates: boolean
}

export interface SandboxHooks {
  /** Read confined packaged CommonJS/JSON modules, never workspace files. */
  readonly loadModule?: PackageModuleReader
  readonly applyDocumentBatch?: (entries: readonly { uri: SerializedUri; edit: ExtensionDocumentEdit }[]) => Promise<boolean>
  readonly saveDocument?: (uri: SerializedUri, input: ExtensionDocumentSave) => Promise<boolean>
  readonly applyDocumentEdit?: (uri: SerializedUri, edit: ExtensionDocumentEdit) => Promise<boolean>
  readonly openTextDocument?: (uri: SerializedUri) => Promise<ExtensionDocumentSnapshot>
  readonly notification: (level: 'info' | 'warning' | 'error', message: string) => void
  readonly readFile: (path: string) => Promise<string>
  readonly status: (text: string, tooltip: string | null) => void
  readonly log: (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void
  /** A tree data provider fired onDidChangeTreeData. */
  readonly treeChanged?: (viewId: string) => void
  /** workspace-read: base64 bytes (the parent confines and bounds the real file). */
  readonly readFileBytes?: (uri: SerializedUri) => Promise<string>
  readonly statUri?: (uri: SerializedUri) => Promise<SandboxFileStat>
  readonly readDirectoryUri?: (uri: SerializedUri) => Promise<Array<[string, number]>>
  /** output permission: create/append/clear/show/hide/dispose a bottom-panel channel. */
  readonly outputCreate?: (name: string) => Promise<string>
  readonly outputAppend?: (channelId: string, text: string) => Promise<void>
  readonly outputClear?: (channelId: string) => Promise<void>
  readonly outputShow?: (channelId: string) => Promise<void>
  readonly outputHide?: (channelId: string) => Promise<void>
  readonly outputDispose?: (channelId: string) => Promise<void>
  /** ui permission: await a real renderer answer, or null on cancellation. */
  readonly quickPick?: (requestId: number, items: readonly SandboxQuickPickItem[], options: SandboxQuickPickOptions) => Promise<{ selected: number[] } | null>
  readonly inputBox?: (requestId: number, options: SandboxInputBoxOptions) => Promise<string | null>
  /** webviews permission: provider-supplied HTML and message plumbing. */
  readonly webviewSetHtml?: (viewId: string, html: string, enableScripts: boolean) => void
  readonly webviewPost?: (viewId: string, payload: unknown) => Promise<boolean>
  readonly webviewDisposed?: (viewId: string) => void
  /** Session M: extension-owned JSON state, scoped by the parent process. */
  readonly stateUpdate?: (scope: 'global' | 'workspace', key: string, value: unknown | undefined) => Promise<void>
  /** Session M: encrypted secrets; values never enter renderer state or logs. */
  readonly secretGet?: (key: string) => Promise<string | null>
  readonly secretStore?: (key: string, value: string) => Promise<void>
  readonly secretDelete?: (key: string) => Promise<void>
  /** Session M: explicit-consent auth sessions; the token crosses only this host boundary. */
  readonly authGetSession?: (
    providerId: string,
    scopes: readonly string[],
    options: { readonly createIfNone: boolean; readonly silent: boolean }
  ) => Promise<SandboxAuthSession | null>
  readonly authGetAccounts?: (providerId: string) => Promise<readonly SandboxAuthAccount[]>
  readonly authRemoveSession?: (sessionId: string) => Promise<boolean>
}

export interface SandboxAuthSession {
  readonly id: string
  readonly accessToken: string
  readonly account: { readonly id: string; readonly label: string }
  readonly scopes: readonly string[]
  readonly expiresAt: number | null
}

export interface SandboxAuthAccount {
  readonly id: string
  readonly label: string
  readonly scopes: readonly string[]
}

export interface SandboxConfigurationDeclaration {
  readonly key: string
  readonly type: 'boolean' | 'string' | 'number' | 'integer' | 'enum'
  readonly enum: readonly string[]
  readonly default: string | number | boolean | null
}

export interface SandboxOptions {
  readonly extensionId: string
  readonly source: string
  readonly filename: string
  readonly permissions: readonly ExtensionPermission[]
  readonly hooks: SandboxHooks
  /** Tree view ids this package contributes; registering anything else is refused. */
  readonly views?: readonly string[]
  /** Webview view ids this package contributes. */
  readonly webviews?: readonly string[]
  /** Absolute package root (extensionUri) and its tokenised resource base. */
  readonly extensionRoot?: string | null
  readonly webviewResourceBase?: string | null
  readonly webviewCspSource?: string | null
  /** Declared command ids, so getCommands() is truthful before activation finishes. */
  readonly contributedCommands?: readonly string[]
  /** Settings the package declared; getConfiguration only reads these. */
  readonly configuration?: readonly SandboxConfigurationDeclaration[]
  /** Resolved defaults + user/workspace overrides for the current workspace. */
  readonly configurationValues?: Readonly<Record<string, string | number | boolean | null>>
  /** The open workspace, exposed as workspaceFolders/name only. */
  readonly workspace?: { readonly root: string; readonly name: string } | null
  /** Session M: durable extension state loaded by the parent at activation. */
  readonly state?: {
    readonly global: Readonly<Record<string, unknown>>
    readonly workspace: Readonly<Record<string, unknown>>
    readonly workspaceId: string
  }
}

export interface SerializedTreeCommand {
  readonly command: string
  readonly title: string | null
  readonly arguments: readonly unknown[]
}

export interface SerializedTreeNode {
  readonly handle: number
  readonly id: string | null
  readonly label: string
  readonly description: string | null
  readonly tooltip: string | null
  readonly collapsibleState: 0 | 1 | 2
  readonly icon: { readonly kind: 'theme' | 'asset'; readonly value: string } | null
  readonly contextValue: string | null
  readonly command: SerializedTreeCommand | null
}

export interface SandboxTreeResult {
  readonly nodes: SerializedTreeNode[]
  readonly generation: number
}

export class StaleTreeHandleError extends Error {
  constructor() {
    super('The tree node is stale; reload the view.')
    this.name = 'StaleTreeHandleError'
  }
}

export interface Sandbox {
  updateDocument(path: string, kind: ExtensionDocumentEvent['kind'], snapshot: ExtensionDocumentSnapshot | null, selections?: ExtensionDocumentEvent['selections']): void
  /** Run the extension's `activate` and report the commands/views it registered. */
  activate(): Promise<{ commands: string[]; views: string[]; webviews: string[] }>
  /** Invoke a registered command; rejects when it is unknown or the handler throws. */
  invoke(command: string, args: readonly unknown[]): Promise<unknown>
  /** Root or child nodes from the real provider. */
  getTree(viewId: string, parentHandle: number | null): Promise<SandboxTreeResult>
  /** New merged configuration values from the parent. */
  updateConfiguration(values: Readonly<Record<string, string | number | boolean | null>>): void
  /** Resolve one contributed WebviewViewProvider and mark the view visible. */
  openWebview(viewId: string): Promise<void>
  /** Deliver a validated webview message to the extension's onDidReceiveMessage. */
  receiveWebviewMessage(viewId: string, payload: unknown): void
  webviewVisibility(viewId: string, visible: boolean): void
  disposeWebview(viewId: string): void
  /** Run the real validateInput callback for a pending Input Box request. */
  validateUi(requestId: number, value: string): Promise<string | null>
  /** Session M: fire onDidChangeSessions after MAIN changed this extension's sessions. */
  notifyAuthChanged(): void
  /** Run `deactivate` (when exported) and clear every timer and disposable. */
  deactivate(): Promise<void>
}

const COMMAND_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u
const VIEW_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u
const THEME_ICON_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u
const MAX_NODES_PER_LEVEL = 500
const MAX_ELEMENTS = 5_000
const MAX_COMMAND_ARGS_BYTES = 4_000

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_LOOKUP = new Map<string, number>(
  BASE64_ALPHABET.split('').map((character, index) => [character, index])
)

/** Pure decoder so extension code never receives Node's Buffer. */
const decodeBase64 = (value: string): Uint8Array => {
  const clean = value.replace(/[^A-Za-z0-9+/=]/gu, '')
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  const bytes = new Uint8Array(Math.max(0, (clean.length * 3) / 4 - padding))
  let buffer = 0
  let bits = 0
  let index = 0
  for (const character of clean) {
    if (character === '=') break
    const digit = BASE64_LOOKUP.get(character)
    if (digit === undefined) continue
    buffer = (buffer << 6) | digit
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes[index] = (buffer >> bits) & 0xff
      index += 1
    }
  }
  return bytes.subarray(0, index)
}

const MAX_OUTPUT_LINE = 16_384
const MAX_OUTPUT_PENDING = 64
const MAX_WEBVIEW_MESSAGE_BYTES = 64 * 1024
const MAX_WEBVIEW_HTML = 1024 * 1024

const messageOf = (error: unknown): string => {
  if (error instanceof Error) return error.message.slice(0, 500)
  return String(error).slice(0, 500)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A bounded, JSON-only copy: functions, cycles and huge payloads never cross the port. */
const safeArguments = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) return []
  let encoded: string
  try {
    encoded = JSON.stringify(value)
  } catch {
    return []
  }
  if (encoded.length > MAX_COMMAND_ARGS_BYTES) return []
  try {
    const parsed = JSON.parse(encoded) as unknown
    return Array.isArray(parsed) ? parsed.slice(0, 10) : []
  } catch {
    return []
  }
}

export class Disposable {
  #disposed = false
  readonly #call: () => void

  constructor(call: () => void) {
    this.#call = call
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#call()
  }

  static from(...disposables: Array<{ dispose?: () => void } | undefined>): Disposable {
    return new Disposable(() => {
      for (const disposable of disposables) {
        try {
          disposable?.dispose?.()
        } catch {
          // One broken disposable must not block the rest.
        }
      }
    })
  }
}

export class EventEmitter<T> {
  readonly #listeners = new Set<{ listener: (event: T) => void; thisArg: unknown }>()
  #disposed = false

  readonly event = (listener: (event: T) => void, thisArg?: unknown, disposables?: Array<{ dispose: () => void }>): Disposable => {
    if (this.#disposed) return new Disposable(() => undefined)
    if (typeof listener !== 'function') throw new TypeError('An event listener must be a function.')
    const entry = { listener, thisArg }
    this.#listeners.add(entry)
    const disposable = new Disposable(() => { this.#listeners.delete(entry) })
    disposables?.push(disposable)
    return disposable
  }

  fire(event: T): void {
    if (this.#disposed) return
    for (const entry of [...this.#listeners]) {
      try {
        entry.listener.call(entry.thisArg, event)
      } catch {
        // A listener that throws cannot break the provider or other listeners.
      }
    }
  }

  dispose(): void {
    this.#disposed = true
    this.#listeners.clear()
  }
}

export class TreeItem {
  label: string | { label: string } | undefined
  collapsibleState: number
  id?: string
  iconPath?: unknown
  description?: string | boolean
  tooltip?: unknown
  contextValue?: string
  command?: unknown
  resourceUri?: unknown

  constructor(label?: string | { label: string }, collapsibleState: number = 0) {
    this.label = label
    this.collapsibleState = collapsibleState
  }
}

export const TreeItemCollapsibleState = Object.freeze({
  None: 0,
  Collapsed: 1,
  Expanded: 2
} as const)

export class ThemeIcon {
  readonly id: string
  readonly color?: unknown
  readonly __sxclawThemeIcon = true

  constructor(id: string, color?: unknown) {
    this.id = id
    this.color = color
  }
}

const URI_SCHEMES = new Set(['file', 'http', 'https', 'untitled'])

const encodePath = (path: string): string =>
  path.split('/').map((segment) => encodeURIComponent(segment)).join('/')

/** The supported, bounded subset of `vscode.Uri`. */
export class Uri {
  readonly scheme: string
  readonly authority: string
  readonly path: string
  readonly query: string
  readonly fragment: string

  constructor(scheme: string, authority: string, path: string, query = '', fragment = '') {
    if (!/^[a-z][a-z0-9+.-]*$/u.test(scheme) || !URI_SCHEMES.has(scheme)) {
      throw new Error(`The "${scheme}" URI scheme is not supported.`)
    }
    if (path.length > 3_000 || query.length > 1_000 || fragment.length > 1_000 || authority.length > 200) {
      throw new Error('The URI is too long.')
    }
    this.scheme = scheme
    this.authority = authority
    this.path = path.startsWith('/') ? path : `/${path}`
    this.query = query
    this.fragment = fragment
  }

  static file(filePath: string): Uri {
    if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 3_000 || filePath.includes('\0')) {
      throw new Error('Uri.file needs a non-empty path.')
    }
    let normalized = filePath.replace(/\\/gu, '/')
    if (!normalized.startsWith('/')) normalized = `/${normalized}`
    if (normalized.startsWith('//')) normalized = normalized.slice(1)
    return new Uri('file', '', normalized)
  }

  static parse(value: string): Uri {
    if (typeof value !== 'string' || value.length === 0 || value.length > 4_000) {
      throw new Error('Uri.parse needs a bounded URI string.')
    }
    const match = /^([A-Za-z][A-Za-z0-9+.-]*):(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/u.exec(value)
    if (match === null) throw new Error('The URI could not be parsed.')
    const scheme = (match[1] ?? '').toLowerCase()
    if (!URI_SCHEMES.has(scheme)) throw new Error(`The "${scheme}" URI scheme is not supported.`)
    let path = match[3] ?? ''
    try {
      path = decodeURIComponent(path)
    } catch {
      throw new Error('The URI path is not valid percent-encoding.')
    }
    return new Uri(scheme, match[2] ?? '', path, match[4] ?? '', match[5] ?? '')
  }

  static joinPath(base: Uri, ...pathSegments: string[]): Uri {
    if (!(base instanceof Uri)) throw new TypeError('Uri.joinPath needs a Uri.')
    const parts = base.path.split('/').filter((part) => part.length > 0)
    for (const raw of pathSegments.slice(0, 20)) {
      const segment = String(raw).replace(/\\/gu, '/')
      for (const part of segment.split('/')) {
        if (part === '' || part === '.') continue
        if (part === '..') {
          if (parts.length > 0) parts.pop()
          continue
        }
        parts.push(part)
      }
    }
    return new Uri(base.scheme, base.authority, `/${parts.join('/')}`, base.query, base.fragment)
  }

  get fsPath(): string {
    let filePath = this.path
    if (this.scheme !== 'file') return this.path
    if (process.platform === 'win32' && /^\/[A-Za-z]:\//u.test(filePath)) {
      filePath = filePath.slice(1).replace(/\//gu, '\\')
    }
    return filePath
  }

  with(change: { scheme?: string; authority?: string; path?: string; query?: string; fragment?: string }): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment
    )
  }

  toJSON(): SerializedUri {
    return {
      scheme: this.scheme,
      authority: this.authority,
      path: this.path,
      query: this.query,
      fragment: this.fragment
    }
  }

  toString(): string {
    const authority = this.authority.length > 0
      ? `//${this.authority}`
      : this.scheme === 'file' ? '//' : ''
    const query = this.query.length > 0 ? `?${encodeURIComponent(this.query)}` : ''
    const fragment = this.fragment.length > 0 ? `#${encodeURIComponent(this.fragment)}` : ''
    return `${this.scheme}:${authority}${encodePath(this.path)}${query}${fragment}`
  }
}

/** Text-only edit descriptions. Applying edits requires the separate editor bridge. */
export class WorkspaceEdit {
  readonly #edits = new Map<string, { uri: Uri; edits: TextEdit[] }>()

  #key(uri: Uri): string {
    if (!(uri instanceof Uri)) throw new TypeError('WorkspaceEdit needs a Uri.')
    return uri.toString()
  }

  get size(): number { return this.#edits.size }
  has(uri: Uri): boolean { return this.#edits.has(this.#key(uri)) }
  get(uri: Uri): TextEdit[] { return [...(this.#edits.get(this.#key(uri))?.edits ?? [])] }
  entries(): Array<[Uri, TextEdit[]]> {
    return [...this.#edits.values()].map(entry => [entry.uri, [...entry.edits]])
  }
  set(uri: Uri, edits: readonly TextEdit[] | null | undefined): void {
    const key = this.#key(uri)
    if (edits === null || edits === undefined || edits.length === 0) {
      this.#edits.delete(key)
      return
    }
    if (!Array.isArray(edits) || edits.some(edit => !(edit instanceof TextEdit))) {
      throw new TypeError('WorkspaceEdit supports TextEdit entries only.')
    }
    this.#edits.set(key, { uri, edits: [...edits] })
  }
  replace(uri: Uri, range: Range, newText: string): void {
    this.set(uri, [...this.get(uri), TextEdit.replace(range, newText)])
  }
  insert(uri: Uri, position: Position, newText: string): void {
    this.set(uri, [...this.get(uri), TextEdit.insert(position, newText)])
  }
  delete(uri: Uri, range: Range): void {
    this.set(uri, [...this.get(uri), TextEdit.delete(range)])
  }
}

export const FileType = Object.freeze({
  Unknown: 0,
  File: 1,
  Directory: 2,
  SymbolicLink: 64
} as const)

export const StatusBarAlignment = Object.freeze({ Left: 1, Right: 2 } as const)

interface TreeProviderLike {
  getChildren: (element?: unknown) => unknown
  getTreeItem: (element: unknown) => unknown
  onDidChangeTreeData?: unknown
  getParent?: (element: unknown) => unknown
}

interface TreeRegistration {
  provider: TreeProviderLike
  subscription: { dispose?: () => void } | null
  changeEmitter: EventEmitter<unknown>
}

interface WebviewProviderLike {
  resolveWebviewView?: (view: unknown, context: unknown, token: unknown) => unknown
  resolveWebviewPanel?: unknown
  dispose?: () => void
}

interface WebviewViewRuntime {
  readonly viewId: string
  readonly webview: Record<string, unknown>
  html: string
  enableScripts: boolean
  visible: boolean
  readonly messageEmitter: EventEmitter<unknown>
  readonly visibilityEmitter: EventEmitter<boolean>
  readonly disposeEmitter: EventEmitter<void>
}

interface WebviewRegistration {
  readonly provider: WebviewProviderLike
  view: WebviewViewRuntime | null
}

interface ConfigurationLike {
  get<T>(key: string, defaultValue?: T): T | unknown
  has(key: string): boolean
  inspect(key: string): { key: string; defaultValue: unknown } | undefined
}

export function createExtensionSandbox(options: SandboxOptions): Sandbox {
  const { extensionId, hooks } = options
  const granted = new Set<ExtensionPermission>(options.permissions)
  const commands = new Map<string, (...args: unknown[]) => unknown>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const subscriptions: Array<{ dispose?: () => void }> = []
  const providers = new Map<string, TreeRegistration>()
  const generations = new Map<string, number>()
  const declaredViews = new Set(options.views ?? [])
  const declaredCommands = new Set(options.contributedCommands ?? [])
  const configuration = new Map<string, string | number | boolean | null>(
    (options.configuration ?? []).map((declaration) => [
      declaration.key,
      options.configurationValues?.[declaration.key] ?? declaration.default
    ])
  )
  const declaredConfiguration = new Map((options.configuration ?? []).map((declaration) => [declaration.key, declaration]))
  const configurationEmitter = new EventEmitter<{ affectsConfiguration: (section: string) => boolean }>()
  const configurationChanged = new Set<string>()
  const stateValues: Record<'global' | 'workspace', Record<string, unknown>> = {
    global: Object.assign(Object.create(null), options.state?.global),
    workspace: Object.assign(Object.create(null), options.state?.workspace)
  }
  const secretChanges = new EventEmitter<{ key: string }>()
  const stateKey = (key: unknown): string => {
    if (typeof key !== 'string' || key.length === 0 || key.length > 200 || /[\u0000\u0001]/u.test(key)) {
      throw new Error('State/secret keys must be 1-200 characters.')
    }
    return key
  }
  const createMemento = (scope: 'global' | 'workspace') => {
    const values = stateValues[scope]
    return {
      get(key: string, defaultValue?: unknown): unknown {
        const normalized = stateKey(key)
        return Object.prototype.hasOwnProperty.call(values, normalized) ? values[normalized] : defaultValue
      },
      async update(key: string, value: unknown): Promise<void> {
        const normalized = stateKey(key)
        if (value === undefined) {
          await hooks.stateUpdate?.(scope, normalized, undefined)
          delete values[normalized]
          return
        }
        let encoded: string
        try {
          encoded = JSON.stringify(value)
        } catch {
          throw new Error('State values must be JSON-serializable.')
        }
        if (typeof encoded !== 'string' || Buffer.byteLength(encoded) > 64 * 1024) throw new Error('State values are limited to 64 KB.')
        await hooks.stateUpdate?.(scope, normalized, JSON.parse(encoded) as unknown)
        values[normalized] = JSON.parse(encoded) as unknown
      },
      keys(): readonly string[] {
        return Object.keys(values)
      },
      setKeysForSync(): void {
        // Cloud/state sync is not implemented; the call is a documented no-op.
      }
    }
  }
  const globalState = createMemento('global')
  const workspaceState = createMemento('workspace')
  const secrets = {
    async get(key: string): Promise<string | undefined> {
      const normalized = stateKey(key)
      return (await hooks.secretGet?.(normalized)) ?? undefined
    },
    async store(key: string, value: string): Promise<void> {
      const normalized = stateKey(key)
      if (typeof value !== 'string' || value.length > 64 * 1024) throw new Error('Secret values are limited to 64 KB.')
      await hooks.secretStore?.(normalized, value)
      secretChanges.fire({ key: normalized })
    },
    async delete(key: string): Promise<void> {
      const normalized = stateKey(key)
      await hooks.secretDelete?.(normalized)
      secretChanges.fire({ key: normalized })
    },
    onDidChange: secretChanges.event
  }
  const authEmitter = new EventEmitter<{
    provider: { id: string; label: string }
    added: readonly string[]
    removed: readonly string[]
    changed: readonly string[]
  }>()
  const authentication = Object.freeze({
    async getSession(providerId: unknown, scopes: unknown = [], options: unknown = {}): Promise<SandboxAuthSession | undefined> {
      requirePermission('authentication')
      if (typeof providerId !== 'string' || providerId.length === 0 || providerId.length > 200) {
        throw new Error('getSession needs a provider id.')
      }
      const requested = Array.isArray(scopes) ? scopes.filter((entry): entry is string => typeof entry === 'string').slice(0, 10) : []
      const record = typeof options === 'object' && options !== null ? options as Record<string, unknown> : {}
      const session = await hooks.authGetSession?.(providerId, requested, {
        createIfNone: record['createIfNone'] !== false,
        silent: record['silent'] === true
      })
      return session ?? undefined
    },
    async getAccounts(providerId: unknown): Promise<readonly SandboxAuthAccount[]> {
      requirePermission('authentication')
      if (typeof providerId !== 'string' || providerId.length === 0) throw new Error('getAccounts needs a provider id.')
      return await hooks.authGetAccounts?.(providerId) ?? []
    },
    async removeSession(providerId: unknown, sessionId: unknown): Promise<boolean> {
      requirePermission('authentication')
      if (providerId !== 'sxclaw.local') throw new Error('That authentication provider is not configured in this build.')
      if (typeof sessionId !== 'string' || sessionId.length === 0) return false
      return await hooks.authRemoveSession?.(sessionId) === true
    },
    onDidChangeSessions: authEmitter.event
  })
  let deactivateHook: (() => unknown) | null = null
  let commandDepth = 0
  const declaredWebviews = new Set(options.webviews ?? [])
  const webviewRegistrations = new Map<string, WebviewRegistration>()
  const uiValidators = new Map<number, (value: string) => unknown>()
  let nextUiRequestId = 1

  const elementByHandle = new Map<number, unknown>()
  const handleByElement = new WeakMap<object, number>()
  let nextHandle = 1

  const requirePermission = (permission: ExtensionPermission): void => {
    if (!granted.has(permission)) {
      throw new Error(`Permission "${permission}" was not granted to ${extensionId}.`)
    }
  }

  const handleFor = (element: unknown): number => {
    if (typeof element === 'object' && element !== null) {
      const existing = handleByElement.get(element)
      if (existing !== undefined) return existing
    }
    const handle = nextHandle
    nextHandle += 1
    elementByHandle.set(handle, element)
    if (typeof element === 'object' && element !== null) handleByElement.set(element, handle)
    if (elementByHandle.size > MAX_ELEMENTS) {
      const oldest = elementByHandle.keys().next()
      if (!oldest.done) elementByHandle.delete(oldest.value)
    }
    return handle
  }

  const generationFor = (viewId: string): number => {
    const current = generations.get(viewId) ?? 0
    generations.set(viewId, current)
    return current
  }

  const fireTreeChanged = (viewId: string): void => {
    generations.set(viewId, (generations.get(viewId) ?? 0) + 1)
    try {
      hooks.treeChanged?.(viewId)
    } catch {
      // The parent awaits the event; a failure here must not break the provider.
    }
  }

  const normalizeIcon = (value: unknown): SerializedTreeNode['icon'] => {
    if (value === undefined || value === null) return null
    if (typeof value === 'string') {
      const normalized = value.replace(/\\/gu, '/').replace(/^\.\//u, '')
      return normalized.length > 0 && normalized.length <= 300 ? { kind: 'asset', value: normalized } : null
    }
    if (value instanceof ThemeIcon || (isRecord(value) && value['__sxclawThemeIcon'] === true)) {
      const id = String((value as { id: unknown }).id ?? '')
      return THEME_ICON_ID.test(id) ? { kind: 'theme', value: id } : null
    }
    if (isRecord(value)) {
      const dark = value['dark'] ?? value['light']
      if (typeof dark === 'string') {
        const normalized = dark.replace(/\\/gu, '/').replace(/^\.\//u, '')
        return normalized.length > 0 && normalized.length <= 300 ? { kind: 'asset', value: normalized } : null
      }
      const id = typeof value['id'] === 'string' ? value['id'] : ''
      if (THEME_ICON_ID.test(id)) return { kind: 'theme', value: id }
    }
    return null
  }

  const normalizeLabel = (value: unknown): string => {
    if (typeof value === 'string') return value.slice(0, 300) || '(unnamed)'
    if (isRecord(value) && typeof value['label'] === 'string') return value['label'].slice(0, 300) || '(unnamed)'
    return '(unnamed)'
  }

  const normalizeTooltip = (value: unknown): string | null => {
    if (value === undefined || value === null) return null
    if (typeof value === 'string') return value.slice(0, 1_000)
    if (isRecord(value) && typeof value['value'] === 'string') return value['value'].slice(0, 1_000)
    return null
  }

  const normalizeNode = (element: unknown, item: TreeItem): SerializedTreeNode => {
    const command = isRecord(item.command) && typeof item.command['command'] === 'string' && COMMAND_ID.test(item.command['command'])
      ? {
          command: item.command['command'],
          title: typeof item.command['title'] === 'string' ? item.command['title'].slice(0, 200) : null,
          arguments: safeArguments(item.command['arguments'])
        }
      : null
    return {
      handle: handleFor(element),
      id: typeof item.id === 'string' ? item.id.slice(0, 200) : null,
      label: normalizeLabel(item.label),
      description: typeof item.description === 'string' ? item.description.slice(0, 300) : item.description === true ? 'true' : null,
      tooltip: normalizeTooltip(item.tooltip),
      collapsibleState: item.collapsibleState === 1 ? 1 : item.collapsibleState === 2 ? 2 : 0,
      icon: normalizeIcon(item.iconPath),
      contextValue: typeof item.contextValue === 'string' ? item.contextValue.slice(0, 120) : null,
      command
    }
  }

  const errorNode = (error: unknown): SerializedTreeNode => ({
    handle: handleFor({}),
    id: null,
    label: '(tree item error)',
    description: messageOf(error),
    tooltip: messageOf(error),
    collapsibleState: 0,
    icon: null,
    contextValue: 'sxclaw.error',
    command: null
  })

  const registerProvider = (viewId: unknown, provider: unknown): Disposable => {
    requirePermission('views')
    const id = typeof viewId === 'string' ? viewId : ''
    if (!VIEW_ID.test(id) || !declaredViews.has(id)) {
      throw new Error(`View "${id}" is not contributed by this extension.`)
    }
    if (!isRecord(provider) || typeof provider['getChildren'] !== 'function' || typeof provider['getTreeItem'] !== 'function') {
      throw new TypeError('A tree data provider needs getChildren() and getTreeItem().')
    }
    if (providers.has(id)) {
      throw new Error(`View "${id}" already has a tree data provider in this host.`)
    }
    const treeProvider = provider as unknown as TreeProviderLike
    const registration: TreeRegistration = {
      provider: treeProvider,
      subscription: null,
      changeEmitter: new EventEmitter<unknown>()
    }
    if (typeof treeProvider.onDidChangeTreeData === 'function') {
      try {
        registration.subscription = (treeProvider.onDidChangeTreeData as (listener: (event: unknown) => void) => { dispose?: () => void })((event) => {
          registration.changeEmitter.fire(event)
          fireTreeChanged(id)
        })
      } catch (error) {
        hooks.log('warn', `The tree provider for ${id} could not subscribe to changes: ${messageOf(error)}`)
      }
    }
    providers.set(id, registration)
    fireTreeChanged(id)
    return new Disposable(() => {
      const current = providers.get(id)
      if (current !== registration) return
      providers.delete(id)
      try {
        current.subscription?.dispose?.()
      } catch {
        // ignore
      }
      current.changeEmitter.dispose()
      fireTreeChanged(id)
    })
  }

  const createTreeView = (viewId: unknown, viewOptions: unknown): Record<string, unknown> => {
    if (!isRecord(viewOptions) || viewOptions['treeDataProvider'] === undefined) {
      throw new TypeError('createTreeView needs a treeDataProvider option.')
    }
    const registrationDisposable = registerProvider(viewId, viewOptions['treeDataProvider'])
    const id = String(viewId)
    const registration = providers.get(id)
    return {
      onDidChangeTreeData: registration?.changeEmitter.event ?? new EventEmitter<unknown>().event,
      title: undefined as string | undefined,
      description: undefined as string | undefined,
      message: undefined as string | undefined,
      badge: undefined as unknown,
      reveal: async (): Promise<void> => undefined,
      dispose: (): void => {
        registrationDisposable.dispose()
      }
    }
  }

  const getConfigurationObject = (section?: unknown): ConfigurationLike => {
    requirePermission('configuration')
    const prefix = typeof section === 'string' ? section.trim() : ''
    const keyOf = (key: unknown): string => {
      const raw = typeof key === 'string' ? key.trim() : ''
      if (prefix.length === 0) return raw
      return raw.startsWith(`${prefix}.`) ? raw : `${prefix}.${raw}`
    }
    return Object.freeze({
      get: (key: string, defaultValue?: unknown): unknown => {
        const full = keyOf(key)
        if (!declaredConfiguration.has(full)) return defaultValue
        return configuration.get(full) ?? defaultValue
      },
      has: (key: string): boolean => declaredConfiguration.has(keyOf(key)),
      inspect: (key: string): { key: string; defaultValue: unknown } | undefined => {
        const full = keyOf(key)
        const declaration = declaredConfiguration.get(full)
        return declaration === undefined ? undefined : { key: full, defaultValue: declaration.default }
      }
    })
  }

  const serializeUri = (value: unknown): SerializedUri => {
    if (!(value instanceof Uri)) throw new TypeError('A vscode.Uri is required.')
    if (value.scheme !== 'file') throw new Error('Only file: URIs are supported by workspace.fs here.')
    if (value.authority.length > 0) throw new Error('File URIs with an authority are not supported.')
    return value.toJSON()
  }

  const requireFsHook = <T>(hook: T | undefined, name: string): T => {
    if (hook === undefined) throw new Error(`${name} is not available in this host.`)
    return hook
  }

  const vscodeWorkspaceFs = Object.freeze({
    readFile: async (uri: unknown): Promise<Uint8Array> => {
      requirePermission('workspace-read')
      const bytes = await requireFsHook(hooks.readFileBytes, 'workspace.fs.readFile')(serializeUri(uri))
      return decodeBase64(bytes)
    },
    stat: async (uri: unknown): Promise<SandboxFileStat> => {
      requirePermission('workspace-read')
      return await requireFsHook(hooks.statUri, 'workspace.fs.stat')(serializeUri(uri))
    },
    readDirectory: async (uri: unknown): Promise<Array<[string, number]>> => {
      requirePermission('workspace-read')
      return await requireFsHook(hooks.readDirectoryUri, 'workspace.fs.readDirectory')(serializeUri(uri))
    },
    isWritableFileSystem: async (_scheme: unknown): Promise<boolean> => false,
    writeFile: async (): Promise<never> => {
      throw new Error('workspace.fs.writeFile is not supported; workspace.fs is read-only in this build.')
    },
    rename: async (): Promise<never> => {
      throw new Error('workspace.fs.rename is not supported; workspace.fs is read-only in this build.')
    },
    delete: async (): Promise<never> => {
      throw new Error('workspace.fs.delete is not supported; workspace.fs is read-only in this build.')
    }
  })

  const workspaceDescriptor = options.workspace ?? null
  const workspaceFolder = workspaceDescriptor === null
    ? null
    : Object.freeze({
        uri: Uri.file(workspaceDescriptor.root),
        name: workspaceDescriptor.name,
        index: 0
      })
  const documentVersions = new Map<string, { version: number; text: string }>()
  const documents = new Map<string, ExtensionTextDocument<Uri>>()
  const openedDocuments = new EventEmitter<ExtensionTextDocument<Uri>>()
  const changedDocuments = new EventEmitter<unknown>()
  const savedDocuments = new EventEmitter<ExtensionTextDocument<Uri>>()
  const closedDocuments = new EventEmitter<ExtensionTextDocument<Uri>>()
  type ObservedEditor = { readonly document: ExtensionTextDocument<Uri>; readonly selection: Selection; readonly selections: readonly Selection[] }
  const editors = new WeakMap<ExtensionTextDocument<Uri>, { editor: ObservedEditor; selections: readonly Selection[] }>()
  let activeEditor: ObservedEditor | undefined
  const activeEditorEvents = new EventEmitter<ObservedEditor | undefined>()
  const selectionEvents = new EventEmitter<unknown>()
  const ensureDocument = (uri: Uri, snapshot: ExtensionDocumentSnapshot): ExtensionTextDocument<Uri> => {
    const key = uri.toString()
    const previous = documents.get(key)
    if (previous !== undefined) { updateExtensionTextDocument(previous, snapshot); return previous }
    if (documents.size >= 32) throw new Error('The extension document limit (32) was reached.')
    const document: ExtensionTextDocument<Uri> = new ExtensionTextDocument(uri, snapshot, async (): Promise<boolean> => {
      requirePermission('workspace-save')
      if (document.isClosed) return false
      return await requireFsHook(hooks.saveDocument, 'TextDocument.save')(serializeUri(uri), { expectedVersion: document.version, expectedText: document.getText() })
    })
    documents.set(key, document)
    openedDocuments.fire(document)
    return document
  }
  const vscodeWorkspace = Object.freeze({
    get textDocuments() { requirePermission('workspace-read'); return Object.freeze([...documents.values()]) },
    onDidOpenTextDocument: openedDocuments.event,
    onDidChangeTextDocument: changedDocuments.event,
    onDidSaveTextDocument: savedDocuments.event,
    onDidCloseTextDocument: closedDocuments.event,
    applyEdit: async (edit: unknown): Promise<boolean> => {
      requirePermission('workspace-edit')
      if (!(edit instanceof WorkspaceEdit)) throw new TypeError('applyEdit requires a WorkspaceEdit.')
      if (edit.size === 0) return true
      if (edit.size > 16) return false
      const batch: Array<{ uri: SerializedUri; edit: ExtensionDocumentEdit }> = []
      let total = 0
      for (const [uri, edits] of edit.entries()) {
        const version = documentVersions.get(uri.toString())
        if (version === undefined || edits.some(entry => entry.newEol !== undefined)) return false
        total += version.text.length + edits.reduce((sum, entry) => sum + entry.newText.length, 0)
        if (total > 4 * 1_048_576) return false
        batch.push({ uri: serializeUri(uri), edit: { expectedVersion: version.version, expectedText: version.text,
          edits: edits.map(entry => ({ start: { line: entry.range.start.line, character: entry.range.start.character },
            end: { line: entry.range.end.line, character: entry.range.end.character }, text: entry.newText })) } })
      }
      if (batch.length === 1) return await requireFsHook(hooks.applyDocumentEdit, 'workspace.applyEdit')(batch[0]!.uri, batch[0]!.edit)
      return await requireFsHook(hooks.applyDocumentBatch, 'workspace.applyEdit')(batch)
    },
    openTextDocument: async (value: unknown) => {
      requirePermission('workspace-read')
      const uri = typeof value === 'string' ? Uri.file(value) : value
      if (!(uri instanceof Uri)) throw new TypeError('openTextDocument requires a file URI or absolute file name.')
      const snapshot = await requireFsHook(hooks.openTextDocument, 'workspace.openTextDocument')(serializeUri(uri))
      documentVersions.delete(uri.toString())
      if (documentVersions.size >= 32) documentVersions.delete(documentVersions.keys().next().value!)
      documentVersions.set(uri.toString(), { version: snapshot.version, text: snapshot.text })
      return ensureDocument(uri, snapshot)
    },
    name: workspaceDescriptor?.name,
    workspaceFolders: workspaceFolder === null ? undefined : Object.freeze([workspaceFolder]),
    getConfiguration: getConfigurationObject,
    onDidChangeConfiguration: configurationEmitter.event,
    fs: vscodeWorkspaceFs,
    getWorkspaceFolder: (uri: unknown): typeof workspaceFolder => {
      if (workspaceFolder === null || !(uri instanceof Uri) || uri.scheme !== 'file') return null
      const normalized = uri.fsPath.replace(/\\/gu, '/').toLowerCase()
      const root = workspaceDescriptor === null ? '' : workspaceDescriptor.root.replace(/\\/gu, '/').toLowerCase()
      return root.length > 0 && (normalized === root || normalized.startsWith(`${root}/`)) ? workspaceFolder : null
    }
  })

  const outputChannels = new Map<number, {
    readonly name: string
    id: string | null
    disposed: boolean
    queue: Array<{ op: 'append' | 'clear' | 'show' | 'hide' | 'dispose'; text?: string }>
  }>()
  let nextOutputChannel = 1

  const flushOutput = (localId: number): void => {
    const channel = outputChannels.get(localId)
    if (channel === undefined || channel.id === null) return
    const queue = channel.queue.splice(0, channel.queue.length)
    for (const operation of queue) {
      void (async () => {
        if (operation.op === 'append') await hooks.outputAppend?.(channel.id as string, operation.text ?? '')
        else if (operation.op === 'clear') await hooks.outputClear?.(channel.id as string)
        else if (operation.op === 'show') await hooks.outputShow?.(channel.id as string)
        else if (operation.op === 'hide') await hooks.outputHide?.(channel.id as string)
        else if (operation.op === 'dispose') await hooks.outputDispose?.(channel.id as string)
      })().catch((error: unknown) => hooks.log('warn', `Output channel ${channel.name}: ${messageOf(error)}`))
    }
  }

  const enqueueOutput = (
    localId: number,
    operation: { op: 'append' | 'clear' | 'show' | 'hide' | 'dispose'; text?: string }
  ): void => {
    const channel = outputChannels.get(localId)
    if (channel === undefined) return
    if (channel.disposed) return
    if (channel.id !== null) {
      if (operation.op === 'append') void hooks.outputAppend?.(channel.id, operation.text ?? '').catch(() => undefined)
      else if (operation.op === 'clear') void hooks.outputClear?.(channel.id).catch(() => undefined)
      else if (operation.op === 'show') void hooks.outputShow?.(channel.id).catch(() => undefined)
      else if (operation.op === 'hide') void hooks.outputHide?.(channel.id).catch(() => undefined)
      else {
        channel.disposed = true
        void hooks.outputDispose?.(channel.id).catch(() => undefined)
        outputChannels.delete(localId)
      }
      return
    }
    if (operation.op === 'dispose') channel.disposed = true
    if (channel.queue.length < MAX_OUTPUT_PENDING) channel.queue.push(operation)
  }

  const createOutputChannel = (name: unknown, _options?: unknown): Record<string, unknown> => {
    requirePermission('output')
    if (hooks.outputCreate === undefined) throw new Error('Output channels are not available in this host.')
    const cleanName = String(name ?? '').trim().slice(0, 120)
    if (cleanName.length === 0) throw new Error('An output channel needs a name.')
    const localId = nextOutputChannel
    nextOutputChannel += 1
    const channel = { name: cleanName, id: null as string | null, disposed: false, queue: [] as Array<{ op: 'append' | 'clear' | 'show' | 'hide' | 'dispose'; text?: string }> }
    outputChannels.set(localId, channel)
    void hooks.outputCreate(cleanName).then(
      (id) => {
        channel.id = id
        if (channel.disposed) {
          void hooks.outputDispose?.(id).catch(() => undefined)
          outputChannels.delete(localId)
          return
        }
        flushOutput(localId)
      },
      (error: unknown) => hooks.log('warn', `Output channel ${cleanName} could not be created: ${messageOf(error)}`)
    )
    const append = (text: unknown): void => {
      if (channel.disposed) return
      const value = String(text ?? '').slice(0, MAX_OUTPUT_LINE)
      enqueueOutput(localId, { op: 'append', text: value })
    }
    return Object.freeze({
      name: cleanName,
      append,
      appendLine: (line: unknown): void => append(`${String(line ?? '')}\n`),
      replace: (text: unknown): void => {
        enqueueOutput(localId, { op: 'clear' })
        append(text)
      },
      clear: (): void => enqueueOutput(localId, { op: 'clear' }),
      show: (): void => enqueueOutput(localId, { op: 'show' }),
      hide: (): void => enqueueOutput(localId, { op: 'hide' }),
      dispose: (): void => enqueueOutput(localId, { op: 'dispose' })
    })
  }

  const serializeQuickPickItems = (raw: unknown): { originals: unknown[]; items: SandboxQuickPickItem[] } => {
    if (!Array.isArray(raw)) throw new TypeError('showQuickPick needs an array of items.')
    const originals = raw.slice(0, 200)
    const items: SandboxQuickPickItem[] = []
    for (const entry of originals) {
      if (typeof entry === 'string') {
        const label = entry.trim().slice(0, 300)
        if (label.length === 0) continue
        items.push({ label, description: null, detail: null, picked: false })
        continue
      }
      if (!isRecord(entry) || typeof entry['label'] !== 'string' || entry['label'].trim().length === 0) continue
      items.push({
        label: entry['label'].trim().slice(0, 300),
        description: typeof entry['description'] === 'string' ? entry['description'].slice(0, 300) : null,
        detail: typeof entry['detail'] === 'string' ? entry['detail'].slice(0, 1_000) : null,
        picked: entry['picked'] === true
      })
    }
    return { originals, items }
  }

  const showQuickPick = async (rawItems: unknown, rawOptions?: unknown): Promise<unknown> => {
    requirePermission('ui')
    if (hooks.quickPick === undefined) throw new Error('Quick Pick is not available in this host.')
    const { originals, items } = serializeQuickPickItems(rawItems)
    if (items.length === 0) return undefined
    const options = isRecord(rawOptions) ? rawOptions : {}
    const requestId = nextUiRequestId
    nextUiRequestId += 1
    const result = await hooks.quickPick(requestId, items, {
      title: typeof options['title'] === 'string' ? options['title'].slice(0, 120) : null,
      placeHolder: typeof options['placeHolder'] === 'string' ? options['placeHolder'].slice(0, 300) : null,
      canPickMany: options['canPickMany'] === true,
      ignoreFocusOut: options['ignoreFocusOut'] === true,
      matchOnDescription: options['matchOnDescription'] === true,
      matchOnDetail: options['matchOnDetail'] === true
    })
    if (result === null || result.selected.length === 0) return undefined
    const selected = result.selected
      .filter((index) => Number.isInteger(index) && index >= 0 && index < originals.length)
      .slice(0, 200)
    if (selected.length === 0) return undefined
    const chosen = selected.map((index) => originals[index])
    return options['canPickMany'] === true ? chosen : chosen[0]
  }

  const showInputBox = async (rawOptions?: unknown): Promise<string | undefined> => {
    requirePermission('ui')
    if (hooks.inputBox === undefined) throw new Error('Input Box is not available in this host.')
    const options = isRecord(rawOptions) ? rawOptions : {}
    const validator = typeof options['validateInput'] === 'function'
      ? (options['validateInput'] as (value: string) => unknown)
      : null
    const requestId = nextUiRequestId
    nextUiRequestId += 1
    if (validator !== null) uiValidators.set(requestId, validator)
    try {
      const value = typeof options['value'] === 'string' ? options['value'].slice(0, 4_000) : ''
      const result = await hooks.inputBox(requestId, {
        title: typeof options['title'] === 'string' ? options['title'].slice(0, 120) : null,
        prompt: typeof options['prompt'] === 'string' ? options['prompt'].slice(0, 500) : null,
        placeHolder: typeof options['placeHolder'] === 'string' ? options['placeHolder'].slice(0, 300) : null,
        value,
        password: options['password'] === true,
        ignoreFocusOut: options['ignoreFocusOut'] === true,
        validates: validator !== null
      })
      return result === null ? undefined : result.slice(0, 4_000)
    } finally {
      uiValidators.delete(requestId)
    }
  }

  const requireWebviewBase = (): { resourceBase: string; cspSource: string } => {
    if (options.webviewResourceBase === null || options.webviewResourceBase === undefined ||
      options.webviewCspSource === null || options.webviewCspSource === undefined) {
      throw new Error('The webview runtime is not available in this host.')
    }
    return { resourceBase: options.webviewResourceBase, cspSource: options.webviewCspSource }
  }

  const createWebviewView = (viewId: string): WebviewViewRuntime => {
    const messageEmitter = new EventEmitter<unknown>()
    const visibilityEmitter = new EventEmitter<boolean>()
    const disposeEmitter = new EventEmitter<void>()
    let html = ''
    let enableScripts = true
    let visible = true
    const webview: Record<string, unknown> = {}
    Object.defineProperty(webview, 'html', {
      enumerable: true,
      get: () => html,
      set: (value: unknown) => {
        html = String(value ?? '').slice(0, MAX_WEBVIEW_HTML)
        if (hooks.webviewSetHtml === undefined) throw new Error('The webview runtime is not available in this host.')
        hooks.webviewSetHtml(viewId, html, enableScripts)
      }
    })
    Object.defineProperty(webview, 'options', {
      enumerable: true,
      get: () => ({ enableScripts, localResourceRoots: [] }),
      set: (value: unknown) => {
        if (!isRecord(value)) return
        enableScripts = value['enableScripts'] !== false
        if (html.length > 0 && hooks.webviewSetHtml !== undefined) hooks.webviewSetHtml(viewId, html, enableScripts)
      }
    })
    Object.defineProperty(webview, 'cspSource', {
      enumerable: true,
      get: () => requireWebviewBase().cspSource
    })
    webview['asWebviewUri'] = (uri: unknown): Uri => {
      if (!(uri instanceof Uri) || uri.scheme !== 'file') throw new Error('asWebviewUri needs a file Uri.')
      const root = options.extensionRoot?.replace(/\\/gu, '/').replace(/\/+$/u, '')
      const candidate = uri.fsPath.replace(/\\/gu, '/')
      if (root === undefined || root === null || root.length === 0) throw new Error('The extension root is unknown.')
      const rootLower = root.toLowerCase()
      const candidateLower = candidate.toLowerCase()
      if (!(candidateLower === rootLower || candidateLower.startsWith(`${rootLower}/`))) {
        throw new Error('asWebviewUri only accepts resources inside this extension package.')
      }
      const relative = candidate.slice(root.length).replace(/^\//u, '')
      if (relative.length === 0 || relative.split('/').includes('..')) throw new Error('The webview resource path is invalid.')
      const encoded = relative.split('/').map((part) => encodeURIComponent(part)).join('/')
      return Uri.parse(`${requireWebviewBase().resourceBase}${encodeURIComponent(viewId)}/${encoded}`)
    }
    webview['postMessage'] = async (payload: unknown): Promise<boolean> => {
      try {
        const encoded = JSON.stringify(payload)
        if (encoded === undefined || encoded.length > MAX_WEBVIEW_MESSAGE_BYTES) return false
      } catch {
        return false
      }
      if (hooks.webviewPost === undefined) throw new Error('The webview runtime is not available in this host.')
      return await hooks.webviewPost(viewId, payload)
    }
    webview['onDidReceiveMessage'] = messageEmitter.event
    webview['onDidChangeVisibility'] = visibilityEmitter.event
    const view: Record<string, unknown> = {
      webview,
      title: undefined,
      description: undefined,
      badge: undefined,
      onDidChangeVisibility: visibilityEmitter.event,
      onDidDispose: disposeEmitter.event
    }
    Object.defineProperty(view, 'visible', { enumerable: true, get: () => visible })
    return { viewId, webview: view, html, enableScripts, visible, messageEmitter, visibilityEmitter, disposeEmitter }
  }

  const registerWebviewViewProvider = (
    viewId: unknown,
    provider: unknown,
    _options?: unknown
  ): Disposable => {
    requirePermission('webviews')
    const id = typeof viewId === 'string' ? viewId : ''
    if (!VIEW_ID.test(id) || !declaredWebviews.has(id)) {
      throw new Error(`Webview view "${id}" is not contributed by this extension.`)
    }
    if (!isRecord(provider) || typeof provider['resolveWebviewView'] !== 'function') {
      throw new TypeError('A WebviewViewProvider needs resolveWebviewView().')
    }
    if (webviewRegistrations.has(id)) throw new Error(`Webview view "${id}" already has a provider.`)
    const registration: WebviewRegistration = { provider: provider as unknown as WebviewProviderLike, view: null }
    webviewRegistrations.set(id, registration)
    return new Disposable(() => {
      if (webviewRegistrations.get(id) !== registration) return
      const view = registration.view
      if (view !== null) {
        view.disposeEmitter.fire()
        view.messageEmitter.dispose()
        view.visibilityEmitter.dispose()
        view.disposeEmitter.dispose()
        hooks.webviewDisposed?.(id)
      }
      webviewRegistrations.delete(id)
    })
  }

  const createStatusBarItem = (): Record<string, unknown> => {
    requirePermission('status')
    let visible = false
    let text = ''
    let tooltip: string | null = null
    const render = (): void => {
      if (visible) hooks.status(text.slice(0, 120), tooltip === null ? null : tooltip.slice(0, 200))
    }
    const item: Record<string, unknown> = {
      command: undefined,
      show: (): void => { visible = true; render() },
      hide: (): void => { visible = false },
      dispose: (): void => { visible = false }
    }
    Object.defineProperty(item, 'text', {
      enumerable: true,
      get: () => text,
      set: (value: unknown) => { text = String(value ?? ''); render() }
    })
    Object.defineProperty(item, 'tooltip', {
      enumerable: true,
      get: () => tooltip ?? undefined,
      set: (value: unknown) => { tooltip = value === undefined || value === null ? null : String(value); render() }
    })
    return item
  }

  const runCommand = async (id: string, args: unknown[]): Promise<unknown> => {
    requirePermission('commands')
    const handler = commands.get(id)
    if (handler === undefined) throw new Error(`Command "${id}" is not registered.`)
    if (commandDepth >= 10) throw new Error('Command recursion limit reached.')
    commandDepth += 1
    try {
      return await handler(...args)
    } finally {
      commandDepth -= 1
    }
  }

  const vscodeCommands = Object.freeze({
    registerCommand: (id: unknown, handler: unknown): Disposable => {
      requirePermission('commands')
      const commandId = typeof id === 'string' ? id : ''
      if (!COMMAND_ID.test(commandId)) throw new Error('A command id must be 1-120 letters, digits, dots, dashes or underscores.')
      if (typeof handler !== 'function') throw new TypeError('A command handler must be a function.')
      if (commands.has(commandId)) throw new Error(`Command "${commandId}" is already registered in this host.`)
      const fn = handler as (...args: unknown[]) => unknown
      commands.set(commandId, fn)
      return new Disposable(() => {
        if (commands.get(commandId) === fn) commands.delete(commandId)
      })
    },
    getCommands: (): string[] => [...new Set([...declaredCommands, ...commands.keys()])],
    executeCommand: async (id: unknown, ...args: unknown[]): Promise<unknown> => {
      if (typeof id !== 'string') throw new TypeError('executeCommand needs a command id.')
      // Scoped on purpose: only this extension's own registered commands.
      return await runCommand(id, args)
    }
  })

  const vscodeWindow = Object.freeze({
    get activeTextEditor() { requirePermission('workspace-read'); return activeEditor },
    onDidChangeActiveTextEditor: activeEditorEvents.event,
    onDidChangeTextEditorSelection: selectionEvents.event,
    registerTreeDataProvider: registerProvider,
    createTreeView,
    registerWebviewViewProvider,
    createOutputChannel,
    showQuickPick,
    showInputBox,
    showInformationMessage: (message: unknown): void => {
      requirePermission('notifications')
      hooks.notification('info', String(message ?? '').slice(0, 500))
    },
    showWarningMessage: (message: unknown): void => {
      requirePermission('notifications')
      hooks.notification('warning', String(message ?? '').slice(0, 500))
    },
    showErrorMessage: (message: unknown): void => {
      requirePermission('notifications')
      hooks.notification('error', String(message ?? '').slice(0, 500))
    },
    createStatusBarItem,
    setStatusBarMessage: (message: unknown): Disposable => {
      requirePermission('status')
      hooks.status(String(message ?? '').slice(0, 120), null)
      return new Disposable(() => undefined)
    }
  })

  const vscode = Object.freeze({
    version: '1.0.0-sxclaw',
    commands: vscodeCommands,
    window: vscodeWindow,
    workspace: vscodeWorkspace,
    authentication,
    Uri,
    FileType,
    Position,
    Range,
    Selection,
    TextEdit,
    WorkspaceEdit,
    EndOfLine,
    TreeItem,
    TreeItemCollapsibleState,
    ThemeIcon,
    EventEmitter,
    Disposable,
    StatusBarAlignment
  })

  const api = Object.freeze({
    version: '1.0.0',
    extensionId,
    permissions: Object.freeze([...granted]),
    commands: Object.freeze({
      registerCommand: vscodeCommands.registerCommand,
      getCommands: vscodeCommands.getCommands,
      executeCommand: vscodeCommands.executeCommand
    }),
    window: Object.freeze({
      showInformationMessage: vscodeWindow.showInformationMessage,
      showWarningMessage: vscodeWindow.showWarningMessage,
      showErrorMessage: vscodeWindow.showErrorMessage,
      registerTreeDataProvider: vscodeWindow.registerTreeDataProvider,
      createTreeView: vscodeWindow.createTreeView,
      createStatusBarItem: vscodeWindow.createStatusBarItem
    }),
    authentication: Object.freeze({
      getSession: authentication.getSession,
      getAccounts: authentication.getAccounts,
      removeSession: authentication.removeSession,
      onDidChangeSessions: authentication.onDidChangeSessions
    }),
    workspace: Object.freeze({
      readTextFile: async (path: unknown): Promise<string> => {
        requirePermission('workspace-read')
        if (typeof path !== 'string' || path.length === 0 || path.length > 400) {
          throw new Error('readTextFile needs a workspace-relative path.')
        }
        return hooks.readFile(path)
      },
      getConfiguration: getConfigurationObject,
      onDidChangeConfiguration: configurationEmitter.event,
      name: vscodeWorkspace.name,
      workspaceFolders: vscodeWorkspace.workspaceFolders
    }),
    statusBar: Object.freeze({
      setItem: (item: unknown): void => {
        requirePermission('status')
        const record = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
        hooks.status(String(record['text'] ?? '').slice(0, 120), record['tooltip'] === undefined ? null : String(record['tooltip']).slice(0, 200))
      }
    }),
    TreeItem,
    TreeItemCollapsibleState,
    ThemeIcon,
    EventEmitter,
    Disposable
  })

  const sandboxConsole = Object.freeze({
    log: (...values: unknown[]) => hooks.log('info', values.map((value) => String(value)).join(' ').slice(0, 500)),
    info: (...values: unknown[]) => hooks.log('info', values.map((value) => String(value)).join(' ').slice(0, 500)),
    warn: (...values: unknown[]) => hooks.log('warn', values.map((value) => String(value)).join(' ').slice(0, 500)),
    error: (...values: unknown[]) => hooks.log('error', values.map((value) => String(value)).join(' ').slice(0, 500))
  })

  const sandboxSetTimeout = (handler: unknown, delay?: unknown): unknown => {
    if (typeof handler !== 'function') throw new TypeError('setTimeout needs a function.')
    const wait = typeof delay === 'number' && Number.isFinite(delay) ? Math.min(Math.max(delay, 0), 60_000) : 0
    const timer = setTimeout(() => {
      timers.delete(timer)
      try {
        ;(handler as () => void)()
      } catch (error) {
        hooks.log('error', `timer callback threw: ${messageOf(error)}`)
      }
    }, wait)
    timers.add(timer)
    return timer
  }
  const sandboxClearTimeout = (handle: unknown): void => {
    if (handle === undefined || handle === null) return
    clearTimeout(handle as ReturnType<typeof setTimeout>)
    timers.delete(handle as ReturnType<typeof setTimeout>)
  }

  const context = createContext(
    { TextDecoder, TextEncoder, URL, URLSearchParams, atob, btoa },
    {
      name: `extension:${extensionId}`,
      codeGeneration: { strings: false, wasm: false }
    }
  )

  const modules = new Map<string, { exports: unknown; loaded: boolean }>()
  const load = (filename: string, source: string, format: 'commonjs' | 'json'): unknown => {
    const key = posix.normalize(filename.replace(/\\/gu, '/'))
    const cached = modules.get(key)
    if (cached) return cached.exports
    const moduleObject = { exports: {} as unknown, loaded: false }
    modules.set(key, moduleObject) // Cyclic imports see the partial exports object.
    try {
      if (format === 'json') {
        moduleObject.exports = compileFunction('return JSON.parse(source)', ['source'], { parsingContext: context })(source)
      } else {
        const sandboxRequire = (specifier: unknown): unknown => {
          if (specifier === 'vscode') return vscode
          if (typeof specifier !== 'string' || hooks.loadModule === undefined) throw new Error(`Cannot find module "${String(specifier)}". Only the scoped "vscode" API is available to extensions.`)
          const dependency = hooks.loadModule(specifier, key)
          return load(dependency.filename, dependency.source, dependency.format)
        }
        const absolute = options.extensionRoot ? join(options.extensionRoot, key) : key
        const compiled = compileFunction(source.replace(/^\uFEFF/u, '').replace(/^#![^\n]*(?:\n|$)/u, ''),
          ['module', 'exports', 'require', 'sxclaw', 'console', 'setTimeout', 'clearTimeout', '__filename', '__dirname'],
          { parsingContext: context, filename: key })
        compiled.call(moduleObject.exports, moduleObject, moduleObject.exports, sandboxRequire, api, sandboxConsole, sandboxSetTimeout, sandboxClearTimeout, absolute, dirname(absolute))
      }
      moduleObject.loaded = true
      return moduleObject.exports
    } catch (error) { modules.delete(key); throw error }
  }
  let exported: unknown
  try {
    exported = load(options.filename, options.source, 'commonjs')
  } catch (error) {
    throw new Error(`The extension could not be loaded: ${messageOf(error)}`)
  }

  const activate =
    typeof exported === 'function'
      ? (exported as (context?: unknown) => unknown)
      : exported !== null && exported !== undefined && typeof (exported as Record<string, unknown>)['activate'] === 'function'
        ? ((exported as Record<string, unknown>)['activate'] as () => unknown)
        : null
  const exportedDeactivate = exported == null ? undefined : (exported as Record<string, unknown>)['deactivate']
  if (typeof exportedDeactivate === 'function') deactivateHook = exportedDeactivate as () => unknown

  return {
    async activate() {
      if (activate === null) throw new Error('This extension does not export an activate() function.')
      const contextObject = {
        extensionId,
        extensionPath: options.extensionRoot ?? undefined,
        extensionUri: options.extensionRoot === null || options.extensionRoot === undefined
          ? undefined
          : Uri.file(options.extensionRoot),
        permissions: Object.freeze([...granted]),
        globalState,
        workspaceState,
        secrets,
        subscriptions
      }
      await activate.call(undefined, contextObject)
      return { commands: [...commands.keys()], views: [...providers.keys()], webviews: [...webviewRegistrations.keys()] }
    },
    async invoke(command, args) {
      return await runCommand(command, [...args])
    },
    async getTree(viewId, parentHandle) {
      if (!VIEW_ID.test(viewId)) throw new Error('The view id is invalid.')
      const registration = providers.get(viewId)
      if (registration === undefined) {
        throw new Error(`No tree data provider is registered for "${viewId}".`)
      }
      const parent = parentHandle === null ? undefined : elementByHandle.get(parentHandle)
      if (parentHandle !== null && parent === undefined) throw new StaleTreeHandleError()
      const rawChildren = await registration.provider.getChildren(parent)
      if (rawChildren === undefined || rawChildren === null) {
        return { nodes: [], generation: generationFor(viewId) }
      }
      if (!Array.isArray(rawChildren)) throw new Error('getChildren() must return an array, undefined or null.')
      const children = rawChildren.slice(0, MAX_NODES_PER_LEVEL)
      const nodes: SerializedTreeNode[] = []
      for (const child of children) {
        try {
          const item = await registration.provider.getTreeItem(child)
          if (!(item instanceof TreeItem)) {
            throw new Error('getTreeItem() must return a vscode.TreeItem.')
          }
          nodes.push(normalizeNode(child, item))
        } catch (error) {
          hooks.log('warn', `A tree item in ${viewId} failed: ${messageOf(error)}`)
          nodes.push(errorNode(error))
        }
      }
      return { nodes, generation: generationFor(viewId) }
    },
    updateDocument(path, kind, snapshot, selections = []) {
      if (!granted.has('workspace-read')) return
      const key = Uri.file(path).toString()
      if (kind === 'selected') {
        if (snapshot === null) {
          if (activeEditor !== undefined) { activeEditor = undefined; activeEditorEvents.fire(undefined) }
          return
        }
        if (!documents.has(key) && documents.size >= 32) {
          if (activeEditor !== undefined) { activeEditor = undefined; activeEditorEvents.fire(undefined) }
          return
        }
        const document = documents.get(key) ?? ensureDocument(Uri.file(path), snapshot)
        const next = selections.map(value => new Selection(new Position(value.anchor.line, value.anchor.character), new Position(value.active.line, value.active.character)))
        if (next.length === 0) next.push(new Selection(0, 0, 0, 0))
        const changedEditor = activeEditor?.document !== document
        let state = editors.get(document)
        const changedSelection = state === undefined || state.selections.length !== next.length || next.some((selection, index) => {
          const previous = state!.selections[index]!
          return !selection.anchor.isEqual(previous.anchor) || !selection.active.isEqual(previous.active)
        })
        if (state === undefined) {
          const created = { selections: Object.freeze(next) as readonly Selection[], editor: undefined as unknown as ObservedEditor }
          created.editor = Object.freeze({ document, get selection() { return created.selections[0]! }, get selections() { return created.selections } })
          editors.set(document, created)
          state = created
        } else if (changedSelection) state.selections = Object.freeze(next)
        activeEditor = state.editor
        if (changedEditor) activeEditorEvents.fire(activeEditor)
        if (changedEditor || changedSelection) selectionEvents.fire(Object.freeze({ textEditor: activeEditor, selections: activeEditor.selections, kind: undefined }))
        return
      }
      const document = documents.get(key)
      if (document === undefined) return
      if (kind === 'closed') {
        updateExtensionTextDocument(document, null)
        documents.delete(key)
        documentVersions.delete(key)
        closedDocuments.fire(document)
        if (activeEditor?.document === document) { activeEditor = undefined; activeEditorEvents.fire(undefined) }
        return
      }
      if (snapshot === null || snapshot.version < document.version) return
      const oldText = document.getText()
      const end = document.positionAt(oldText.length)
      const changed = oldText !== snapshot.text
      updateExtensionTextDocument(document, snapshot)
      if (changed) changedDocuments.fire(Object.freeze({ document, contentChanges: Object.freeze([
        Object.freeze({ range: new Range(new Position(0, 0), end), rangeOffset: 0, rangeLength: oldText.length, text: snapshot.text })
      ]), reason: undefined }))
      if (kind === 'saved') savedDocuments.fire(document)
    },
    updateConfiguration(values) {
      configurationChanged.clear()
      for (const [key, value] of Object.entries(values)) {
        if (!declaredConfiguration.has(key)) continue
        configuration.set(key, value)
        configurationChanged.add(key)
      }
      configurationEmitter.fire({
        affectsConfiguration: (section: string): boolean => {
          if (section.length === 0) return configurationChanged.size > 0
          for (const key of configurationChanged) {
            if (key === section || key.startsWith(`${section}.`)) return true
          }
          return false
        }
      })
    },
    async openWebview(viewId) {
      if (!VIEW_ID.test(viewId) || !declaredWebviews.has(viewId)) {
        throw new Error(`Webview view "${viewId}" is not contributed by this extension.`)
      }
      const registration = webviewRegistrations.get(viewId)
      if (registration === undefined) {
        throw new Error(`No webview view provider is registered for "${viewId}".`)
      }
      let view = registration.view
      if (view === null) {
        view = createWebviewView(viewId)
        registration.view = view
        try {
          await registration.provider.resolveWebviewView?.(
            view.webview,
            { state: undefined, subscriptions },
            {
              isCancellationRequested: false,
              onCancellationRequested: () => new Disposable(() => undefined)
            }
          )
        } catch (error) {
          registration.view = null
          view.messageEmitter.dispose()
          view.visibilityEmitter.dispose()
          view.disposeEmitter.dispose()
          throw error
        }
      }
      view.visible = true
      view.visibilityEmitter.fire(true)
    },
    receiveWebviewMessage(viewId, payload) {
      const view = webviewRegistrations.get(viewId)?.view
      if (view === null || view === undefined) return
      try {
        view.messageEmitter.fire(payload)
      } catch {
        // A throwing listener cannot break the host bridge.
      }
    },
    webviewVisibility(viewId, visible) {
      const view = webviewRegistrations.get(viewId)?.view
      if (view === null || view === undefined || view.visible === visible) return
      view.visible = visible
      view.visibilityEmitter.fire(visible)
    },
    disposeWebview(viewId) {
      const registration = webviewRegistrations.get(viewId)
      const view = registration?.view
      if (registration === undefined || view === null || view === undefined) return
      registration.view = null
      view.visible = false
      view.visibilityEmitter.fire(false)
      view.disposeEmitter.fire()
      view.messageEmitter.dispose()
      view.visibilityEmitter.dispose()
      view.disposeEmitter.dispose()
      try {
        hooks.webviewDisposed?.(viewId)
      } catch {
        // The parent may already have stopped.
      }
    },
    async validateUi(requestId, value) {
      const validator = uiValidators.get(requestId)
      if (validator === undefined) return null
      try {
        const result = await validator(String(value).slice(0, 4_000))
        return typeof result === 'string' && result.trim().length > 0 ? result.slice(0, 500) : null
      } catch (error) {
        return `Validation failed: ${messageOf(error)}`
      }
    },
    notifyAuthChanged() {
      try {
        authEmitter.fire({ provider: { id: 'sxclaw.local', label: 'SXCLAW local account' }, added: [], removed: [], changed: [] })
      } catch {
        // A listener that throws cannot take down the host.
      }
    },
    async deactivate() {
      try {
        if (deactivateHook !== null) await deactivateHook()
      } finally {
        for (const timer of timers) clearTimeout(timer)
        timers.clear()
        commands.clear()
        for (const registration of webviewRegistrations.values()) {
          if (registration.view === null) continue
          registration.view.messageEmitter.dispose()
          registration.view.visibilityEmitter.dispose()
          registration.view.disposeEmitter.dispose()
        }
        webviewRegistrations.clear()
        for (const [localId, channel] of outputChannels) {
          if (channel.id !== null) void hooks.outputDispose?.(channel.id).catch(() => undefined)
          outputChannels.delete(localId)
        }
        uiValidators.clear()
        for (const registration of providers.values()) {
          try {
            registration.subscription?.dispose?.()
          } catch {
            // ignore
          }
          registration.changeEmitter.dispose()
        }
        providers.clear()
        configurationEmitter.dispose()
        openedDocuments.dispose()
        changedDocuments.dispose()
        savedDocuments.dispose()
        closedDocuments.dispose()
        activeEditorEvents.dispose()
        selectionEvents.dispose()
        activeEditor = undefined
        documents.clear()
        elementByHandle.clear()
        for (const subscription of subscriptions.splice(0)) {
          try {
            subscription.dispose?.()
          } catch {
            // A broken disposable must not block teardown.
          }
        }
        deactivateHook = null
        runInContext('void 0', context)
      }
    }
  }
}
