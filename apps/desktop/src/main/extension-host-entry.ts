/**
 * Tier 1 extension host process (Milestones 39–43, M2; Session F tree views; Session J
 * output/ui/webview/URI APIs).
 *
 * This file is a SEPARATE Electron utility process, forked by `extension-host-manager.ts`.
 * It has no app state and no secrets: it receives an extension's source over the parent
 * port, runs it inside the vm sandbox, and forwards the sandbox API's notifications,
 * output, prompts, workspace reads, webview messages, tree data requests and tree-change
 * events to the parent. Killing this process kills all extension code without touching
 * the app.
 */

import { extensionDocumentEventSchema, type ExtensionPermission } from '@openassist/shared-contracts'
import { createExtensionSandbox, isExtensionPermission, StaleTreeHandleError, type Sandbox } from './extension-sandbox'
import { createPackageModuleReader } from './extension-package-modules'

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
const post = (message: unknown): void => {
  try {
    parentPort?.postMessage(message)
  } catch {
    // Structured-clone failures are reported by the caller when it can; nothing to add.
  }
}

let sandbox: Sandbox | null = null
let extensionId = ''
const pendingRpc = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
const pendingUi = new Map<number, { resolve: (value: unknown) => void; timer: ReturnType<typeof setTimeout> }>()
const sandboxUiIds = new Map<number, number>()
let nextRequestId = 1

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const rpc = <T>(type: string, payload: Record<string, unknown>, timeoutMs = 5_000): Promise<T> =>
  new Promise((resolve, reject) => {
    const requestId = nextRequestId
    nextRequestId += 1
    const timer = setTimeout(() => {
      if (!pendingRpc.delete(requestId)) return
      reject(new Error('The host request timed out.'))
    }, timeoutMs)
    pendingRpc.set(requestId, { resolve: resolve as (value: unknown) => void, reject, timer })
    post({ type, requestId, ...payload })
  })

const uiRequest = (
  kind: 'quickPick' | 'inputBox',
  payload: Record<string, unknown>,
  sandboxRequestId: number,
  timeoutMs = 120_000
): Promise<unknown> =>
  new Promise((resolve) => {
    const requestId = nextRequestId
    nextRequestId += 1
    sandboxUiIds.set(requestId, sandboxRequestId)
    const timer = setTimeout(() => {
      pendingUi.delete(requestId)
      sandboxUiIds.delete(requestId)
      resolve(null)
      post({ type: 'ui-expired', requestId })
    }, timeoutMs)
    pendingUi.set(requestId, { resolve, timer })
    post({ type: 'ui-request', requestId, kind, ...payload })
  })

const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string').slice(0, 500) : []

const configurationDeclarations = (value: unknown): Array<{
  key: string
  type: 'boolean' | 'string' | 'number' | 'integer' | 'enum'
  enum: string[]
  default: string | number | boolean | null
}> => {
  if (!Array.isArray(value)) return []
  const out: Array<{
    key: string
    type: 'boolean' | 'string' | 'number' | 'integer' | 'enum'
    enum: string[]
    default: string | number | boolean | null
  }> = []
  for (const entry of value.slice(0, 100)) {
    if (!isRecord(entry) || typeof entry['key'] !== 'string') continue
    const type = entry['type']
    if (type !== 'boolean' && type !== 'string' && type !== 'number' && type !== 'integer' && type !== 'enum') continue
    const rawDefault = entry['default']
    const defaultValue = typeof rawDefault === 'string' || typeof rawDefault === 'number' || typeof rawDefault === 'boolean'
      ? rawDefault
      : null
    out.push({
      key: entry['key'],
      type,
      enum: stringArray(entry['enum']),
      default: defaultValue
    })
  }
  return out
}

const configurationValues = (value: unknown): Record<string, string | number | boolean | null> => {
  const out: Record<string, string | number | boolean | null> = {}
  if (!isRecord(value)) return out
  for (const [key, entry] of Object.entries(value).slice(0, 200)) {
    if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean' || entry === null) {
      out[key] = entry
    }
  }
  return out
}

const activationPayload = (message: Record<string, unknown>) => {
  const workspace = isRecord(message['workspace']) &&
    typeof message['workspace']['root'] === 'string' &&
    typeof message['workspace']['name'] === 'string'
    ? { root: message['workspace']['root'] as string, name: message['workspace']['name'] as string }
    : null
  return {
    permissions: stringArray(message['permissions']).filter(isExtensionPermission),
    views: stringArray(message['views']),
    webviews: stringArray(message['webviews']),
    commands: stringArray(message['commands']),
    configuration: configurationDeclarations(message['configuration']),
    configurationValues: configurationValues(message['configurationValues']),
    workspace,
    extensionRoot: typeof message['extensionRoot'] === 'string' ? message['extensionRoot'] : null,
    webviewResourceBase: typeof message['webviewResourceBase'] === 'string' ? message['webviewResourceBase'] : null,
    webviewCspSource: typeof message['webviewCspSource'] === 'string' ? message['webviewCspSource'] : null,
    state: isRecord(message['state'])
      ? {
          global: isRecord(message['state']['global']) ? message['state']['global'] : {},
          workspace: isRecord(message['state']['workspace']) ? message['state']['workspace'] : {},
          workspaceId: typeof message['state']['workspaceId'] === 'string' ? message['state']['workspaceId'] : ''
        }
      : { global: {}, workspace: {}, workspaceId: '' }
  }
}

const createSandbox = (message: Record<string, unknown>): Sandbox => {
  const payload = activationPayload(message)
  return createExtensionSandbox({
    extensionId,
    source: String(message['source'] ?? ''),
    filename: String(message['filename'] ?? 'extension.js'),
    permissions: payload.permissions,
    views: payload.views,
    webviews: payload.webviews,
    contributedCommands: payload.commands,
    configuration: payload.configuration,
    configurationValues: payload.configurationValues,
    workspace: payload.workspace,
    extensionRoot: payload.extensionRoot,
    webviewResourceBase: payload.webviewResourceBase,
    webviewCspSource: payload.webviewCspSource,
    state: payload.state,
    hooks: {
      ...(payload.extensionRoot ? { loadModule: createPackageModuleReader(payload.extensionRoot) } : {}),
      stateUpdate: async (scope, key, value) => {
        await rpc('state-update', value === undefined
          ? { scope, key, delete: true }
          : { scope, key, value })
      },
      secretGet: async (key) => {
        const result = await rpc<{ value: string | null }>('secret-get', { key })
        return result.value
      },
      secretStore: async (key, value) => {
        await rpc('secret-store', { key, value })
      },
      secretDelete: async (key) => {
        await rpc('secret-delete', { key })
      },
      authGetSession: async (providerId, scopes, options) => {
        const result = await rpc<{ session: {
          id: string
          accessToken: string
          account: { id: string; label: string }
          scopes: string[]
          expiresAt: number | null
        } | null }>('auth-get-session', { providerId, scopes, options }, 130_000)
        return result.session
      },
      authGetAccounts: async (providerId) => {
        const result = await rpc<{ accounts: Array<{ id: string; label: string; scopes: string[] }> }>('auth-get-accounts', { providerId })
        return result.accounts
      },
      authRemoveSession: async (sessionId) => {
        const result = await rpc<{ removed: boolean }>('auth-remove-session', { sessionId })
        return result.removed === true
      },
      notification: (level, text) => post({ type: 'notification', level, message: text }),
      status: (text, tooltip) => post({ type: 'status', text, tooltip }),
      log: (level, text) => post({ type: 'log', level, message: text }),
      readFile: async (path) => {
        const result = await rpc<{ content: string }>('fs-read-text', { path })
        return result.content
      },
      openTextDocument: async (uri) => await rpc<import('@openassist/shared-contracts').ExtensionDocumentSnapshot>('document-open', { uri }, 8_000),
      applyDocumentEdit: async (uri, edit) => await rpc<boolean>('document-edit', { uri, edit }, 8_000),
      applyDocumentBatch: async (entries) => await rpc<boolean>('document-batch', { entries }, 8_000),
      saveDocument: async (uri, save) => await rpc<boolean>('document-save', { uri, save }, 8_000),
      readFileBytes: async (uri) => {
        const result = await rpc<{ content: string }>('fs-read', { uri }, 15_000)
        return result.content
      },
      statUri: async (uri) => {
        const result = await rpc<{ stat: { type: number; ctime: number; mtime: number; size: number } }>('fs-stat', { uri })
        return result.stat
      },
      readDirectoryUri: async (uri) => {
        const result = await rpc<{ entries: Array<[string, number]> }>('fs-read-directory', { uri })
        return result.entries
      },
      treeChanged: (viewId) => post({ type: 'tree-changed', viewId }),
      outputCreate: async (name) => {
        const result = await rpc<{ id: string }>('output-create', { name })
        return result.id
      },
      outputAppend: async (channelId, text) => { await rpc('output-append', { channelId, text }) },
      outputClear: async (channelId) => { await rpc('output-clear', { channelId }) },
      outputShow: async (channelId) => { await rpc('output-show', { channelId }) },
      outputHide: async (channelId) => { await rpc('output-hide', { channelId }) },
      outputDispose: async (channelId) => { await rpc('output-dispose', { channelId }) },
      quickPick: async (requestId, items, options) => {
        const result = await uiRequest('quickPick', { items, options }, requestId)
        if (isRecord(result) && Array.isArray(result['selected'])) {
          return { selected: result['selected'].filter((entry): entry is number => typeof entry === 'number') }
        }
        return null
      },
      inputBox: async (requestId, options) => {
        const result = await uiRequest('inputBox', { options }, requestId)
        if (isRecord(result) && typeof result['value'] === 'string') return result['value']
        return null
      },
      webviewSetHtml: (viewId, html, enableScripts) => post({ type: 'webview-set-html', viewId, html, enableScripts }),
      webviewPost: async (viewId, payload) => {
        const result = await rpc<{ delivered: boolean }>('webview-post', { viewId, payload }, 5_000)
        return result.delivered === true
      },
      webviewDisposed: (viewId) => post({ type: 'webview-disposed', viewId })
    }
  })
}

const rejectAll = (reason: string): void => {
  for (const pending of pendingRpc.values()) {
    clearTimeout(pending.timer)
    pending.reject(new Error(reason))
  }
  pendingRpc.clear()
  for (const pending of pendingUi.values()) clearTimeout(pending.timer)
  pendingUi.clear()
}

const handle = async (raw: unknown): Promise<void> => {
  if (!isRecord(raw)) return
  switch (raw['type']) {
    case 'auth-changed': {
      sandbox?.notifyAuthChanged()
      return
    }
    case 'activate': {
      extensionId = String(raw['id'] ?? '')
      try {
        sandbox = createSandbox(raw)
        const activated = await sandbox.activate()
        post({ type: 'activated', commands: activated.commands, views: activated.views, webviews: activated.webviews })
      } catch (error) {
        post({ type: 'activation-error', message: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    case 'command': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : 0
      const command = String(raw['command'] ?? '')
      const args = Array.isArray(raw['args']) ? (raw['args'] as unknown[]) : []
      if (sandbox === null) {
        post({ type: 'command-result', requestId, ok: false, error: 'No extension is active in this host.' })
        return
      }
      try {
        const value = await sandbox.invoke(command, args)
        post({ type: 'command-result', requestId, ok: true, value })
      } catch (error) {
        post({ type: 'command-result', requestId, ok: false, error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    case 'get-tree': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : 0
      const viewId = String(raw['viewId'] ?? '')
      const parentHandle = typeof raw['parentHandle'] === 'number' && Number.isInteger(raw['parentHandle']) && raw['parentHandle'] >= 0
        ? raw['parentHandle']
        : null
      if (sandbox === null) {
        post({ type: 'tree-result', requestId, ok: false, code: 'not-running', error: 'No extension is active in this host.' })
        return
      }
      try {
        const result = await sandbox.getTree(viewId, parentHandle)
        post({ type: 'tree-result', requestId, ok: true, nodes: result.nodes, generation: result.generation })
      } catch (error) {
        post({
          type: 'tree-result',
          requestId,
          ok: false,
          code: error instanceof StaleTreeHandleError ? 'stale' : 'error',
          error: error instanceof Error ? error.message : String(error)
        })
      }
      return
    }
    case 'open-webview': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : 0
      const viewId = String(raw['viewId'] ?? '')
      if (sandbox === null) {
        post({ type: 'webview-open-result', requestId, ok: false, error: 'No extension is active in this host.' })
        return
      }
      try {
        await sandbox.openWebview(viewId)
        post({ type: 'webview-open-result', requestId, ok: true })
      } catch (error) {
        post({ type: 'webview-open-result', requestId, ok: false, error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    case 'webview-message': {
      if (sandbox === null) return
      sandbox.receiveWebviewMessage(String(raw['viewId'] ?? ''), raw['payload'])
      return
    }
    case 'webview-visibility': {
      if (sandbox === null) return
      sandbox.webviewVisibility(String(raw['viewId'] ?? ''), raw['visible'] === true)
      return
    }
    case 'webview-close': {
      if (sandbox === null) return
      sandbox.disposeWebview(String(raw['viewId'] ?? ''))
      return
    }
    case 'ui-response': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
      const pending = pendingUi.get(requestId)
      if (pending === undefined) return
      pendingUi.delete(requestId)
      sandboxUiIds.delete(requestId)
      clearTimeout(pending.timer)
      pending.resolve(raw['cancelled'] === true ? null : raw)
      return
    }
    case 'ui-validate': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : 0
      const value = typeof raw['value'] === 'string' ? raw['value'] : ''
      if (sandbox === null) {
        post({ type: 'ui-validation-result', requestId, message: 'No extension is active in this host.' })
        return
      }
      try {
        const message = await sandbox.validateUi(sandboxUiIds.get(requestId) ?? requestId, value)
        post({ type: 'ui-validation-result', requestId, message })
      } catch (error) {
        post({ type: 'ui-validation-result', requestId, message: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    case 'rpc-result': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
      const pending = pendingRpc.get(requestId)
      if (pending === undefined) return
      pendingRpc.delete(requestId)
      clearTimeout(pending.timer)
      if (raw['ok'] === true) pending.resolve(raw['value'])
      else pending.reject(new Error(typeof raw['error'] === 'string' ? raw['error'] : 'The host request failed.'))
      return
    }
    case 'ui-expired': {
      const requestId = typeof raw['requestId'] === 'number' ? raw['requestId'] : -1
      pendingUi.get(requestId)?.resolve(null)
      pendingUi.delete(requestId)
      sandboxUiIds.delete(requestId)
      return
    }
    case 'document-changed': {
      if (sandbox === null || typeof raw['path'] !== 'string') return
      const kind = raw['kind']
      const parsed = extensionDocumentEventSchema.safeParse({ root: '/', path: raw['path'], kind, document: raw['document'], selections: raw['selections'] ?? [] })
      if (parsed.success) sandbox.updateDocument(raw['path'], parsed.data.kind, parsed.data.document, parsed.data.selections)
      return
    }
    case 'configuration-changed': {
      if (sandbox === null) return
      try {
        sandbox.updateConfiguration(configurationValues(raw['values']))
      } catch (error) {
        post({ type: 'log', level: 'warn', message: `Configuration update failed: ${error instanceof Error ? error.message : String(error)}` })
      }
      return
    }
    case 'deactivate': {
      try {
        await sandbox?.deactivate()
        sandbox = null
        rejectAll('The extension host was stopped.')
        post({ type: 'deactivated' })
      } catch (error) {
        post({ type: 'deactivated', error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    default:
      return
  }
}

if (parentPort === undefined) {
  // Running outside Electron (a mistake): exit loudly rather than pretend to host anything.
  console.error('The extension host must be started by the desktop app.')
  process.exit(2)
} else {
  parentPort.on('message', (event) => {
    void handle(event.data)
  })
  post({ type: 'ready' })
}
