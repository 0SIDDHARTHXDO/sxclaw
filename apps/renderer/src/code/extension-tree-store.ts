/**
 * Contributed tree-view state (Session F).
 *
 * The renderer never invents nodes: every row comes back from the real provider in the
 * extension host through `extensions.getTree`. This store owns activation-on-first-view,
 * lazy expansion, refresh (preserving expansion where handles are still valid), selection,
 * needs-permission/error/inactive states, and workspace reset. Responses from a previous
 * workspace are ignored via an epoch token.
 */

import type { ExtensionTreeItem, InstalledExtension } from '@openassist/shared-contracts'
import { create } from 'zustand'
import { useCodeStore } from './code-store'
import { useExtensionsStore } from './extensions-store'
import { viewKey } from './extension-ui'

export type TreeViewStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'needs-permission' | 'inactive'

export interface TreeViewState {
  readonly status: TreeViewStatus
  readonly nodes: Readonly<Record<number, ExtensionTreeItem>>
  readonly rootHandles: readonly number[]
  /** Parent handle → child handles. Roots use the -1 key. */
  readonly children: Readonly<Record<number, readonly number[]>>
  readonly expanded: readonly number[]
  readonly loadingChildren: readonly number[]
  readonly generation: number
  readonly error: string | null
  /** Non-fatal feedback, e.g. a command failure. */
  readonly notice: string | null
}

interface ExtensionTreeStore {
  views: Readonly<Record<string, TreeViewState>>
  selected: Readonly<Record<string, number | null>>
  epoch: number
  openView: (extension: InstalledExtension, viewId: string) => Promise<void>
  refresh: (extensionId: string, viewId: string) => Promise<void>
  toggle: (extensionId: string, viewId: string, node: ExtensionTreeItem) => Promise<void>
  select: (extensionId: string, viewId: string, handle: number) => void
  runNodeCommand: (extensionId: string, viewId: string, node: ExtensionTreeItem) => Promise<void>
  runContextCommand: (extensionId: string, viewId: string, command: string, node: ExtensionTreeItem) => Promise<void>
  runViewCommand: (extensionId: string, viewId: string, command: string) => Promise<void>
  dismissNotice: (extensionId: string, viewId: string) => void
  onTreeEvent: (event: { id: string; viewId: string; generation: number }) => void
  start: () => () => void
  resetAll: () => void
  resetExtension: (extensionId: string) => void
}

const EMPTY_VIEW: TreeViewState = Object.freeze({
  status: 'idle',
  nodes: {},
  rootHandles: [],
  children: {},
  expanded: [],
  loadingChildren: [],
  generation: 0,
  error: null,
  notice: null
})

let unsubscribeTree: (() => void) | null = null
const pendingRefreshes = new Map<string, Promise<void>>()

const errorCode = (code: string, message: string): string => `${code}: ${message}`

const extensionOf = (id: string): InstalledExtension | undefined =>
  useExtensionsStore.getState().state?.installed.find((extension) => extension.id === id)

const missingPermissions = (extension: InstalledExtension): readonly string[] =>
  extension.permissions.declared.filter((permission) => !extension.permissions.approved.includes(permission))

const read = (views: Readonly<Record<string, TreeViewState>>, key: string): TreeViewState =>
  views[key] ?? EMPTY_VIEW

const patch = (
  set: (updater: (state: ExtensionTreeStore) => Partial<ExtensionTreeStore>) => void,
  key: string,
  next: Partial<TreeViewState>
): void => {
  set((state) => ({
    views: {
      ...state.views,
      [key]: { ...read(state.views, key), ...next }
    }
  }))
}

export const useExtensionTreeStore = create<ExtensionTreeStore>((set, get) => {
  const load = async (extension: InstalledExtension, viewId: string, preserveExpansion: boolean): Promise<void> => {
    const key = viewKey(extension.id, viewId)
    const epoch = get().epoch
    const missing = missingPermissions(extension)
    if (missing.length > 0) {
      patch(set, key, {
        status: 'needs-permission',
        error: `Approve ${missing.join(', ')} in Extensions to load this view.`
      })
      return
    }
    const existing = read(get().views, key)
    patch(set, key, { status: 'loading', error: null, notice: null })
    const status = await useExtensionsStore.getState().ensureHost(extension.id, `onView:${viewId}`, useCodeStore.getState().activeRecentId)
    if (get().epoch !== epoch) return
    if (status === null || status.state !== 'running') {
      patch(set, key, {
        status: 'error',
        error: status?.error ?? useExtensionsStore.getState().error?.message ?? 'The extension host could not start.'
      })
      return
    }
    const result = await window.desktopApi.extensions.getTree({ id: extension.id, viewId, parentHandle: null })
    if (get().epoch !== epoch) return
    if (!result.ok) {
      patch(set, key, { status: 'error', error: errorCode(result.error.code, result.error.message) })
      return
    }
    const expandedIds = new Set<string>()
    if (preserveExpansion) {
      for (const handle of existing.expanded) {
        const id = existing.nodes[handle]?.id
        if (id !== null && id !== undefined) expandedIds.add(id)
      }
    }
    const nodes: Record<number, ExtensionTreeItem> = {}
    for (const node of result.data.nodes) nodes[node.handle] = node
    const rootHandles = result.data.nodes.map((node) => node.handle)
    const children: Record<number, readonly number[]> = { [-1]: rootHandles }
    // Stable TreeItem.id values let a refresh keep the user's expansion open even
    // though the provider returns fresh model objects/handles.
    const expanded: number[] = rootHandles.filter((handle) => {
      const id = nodes[handle]?.id
      const node = nodes[handle]
      return id !== null && id !== undefined && expandedIds.has(id) && node !== undefined && node.collapsibleState !== 0
    })
    const queue = [...expanded]
    while (queue.length > 0) {
      const handle = queue.shift()
      if (handle === undefined) break
      const childResult = await window.desktopApi.extensions.getTree({ id: extension.id, viewId, parentHandle: handle })
      if (get().epoch !== epoch) return
      if (!childResult.ok) continue
      children[handle] = childResult.data.nodes.map((child) => child.handle)
      for (const child of childResult.data.nodes) {
        nodes[child.handle] = child
        if (child.id !== null && expandedIds.has(child.id) && child.collapsibleState !== 0 && !expanded.includes(child.handle)) {
          expanded.push(child.handle)
          queue.push(child.handle)
        }
      }
    }
    patch(set, key, {
      status: rootHandles.length === 0 ? 'empty' : 'ready',
      nodes,
      rootHandles,
      children,
      expanded,
      generation: result.data.generation,
      error: null
    })
  }

  return {
    views: {},
    selected: {},
    epoch: 0,

    openView: async (extension, viewId) => {
      const key = viewKey(extension.id, viewId)
      const current = read(get().views, key)
      if (current.status === 'ready' || current.status === 'empty' || current.status === 'loading') return
      await load(extension, viewId, false)
    },

    refresh: async (extensionId, viewId) => {
      const key = viewKey(extensionId, viewId)
      const extension = extensionOf(extensionId)
      if (extension === undefined || !extension.enabled) {
        patch(set, key, { status: 'inactive', error: 'The extension is not enabled.' })
        return
      }
      // Configuration can change twice before the first provider round-trip
      // finishes (e.g. uncheck a setting, then save another). Dropping the newer
      // request would leave a tree fetched from the older values as the final
      // state, so every refresh waits for the one before it instead of
      // coalescing a newer change away.
      const pending = pendingRefreshes.get(key)
      const run = (pending === undefined ? Promise.resolve() : pending.catch(() => undefined))
        .then(() => load(extension, viewId, true))
      pendingRefreshes.set(key, run)
      try {
        await run
      } finally {
        if (pendingRefreshes.get(key) === run) pendingRefreshes.delete(key)
      }
    },

    toggle: async (extensionId, viewId, node) => {
      const key = viewKey(extensionId, viewId)
      const current = read(get().views, key)
      if (node.collapsibleState === 0) return
      if (current.expanded.includes(node.handle)) {
        patch(set, key, { expanded: current.expanded.filter((handle) => handle !== node.handle) })
        return
      }
      patch(set, key, { expanded: [...current.expanded, node.handle] })
      if ((current.children[node.handle]?.length ?? 0) > 0) return
      const extension = extensionOf(extensionId)
      if (extension === undefined) return
      patch(set, key, { loadingChildren: [...current.loadingChildren, node.handle] })
      const epoch = get().epoch
      const status = await useExtensionsStore.getState().ensureHost(extensionId, `onView:${viewId}`, useCodeStore.getState().activeRecentId)
      if (get().epoch !== epoch) return
      if (status === null || status.state !== 'running') {
        patch(set, key, {
          loadingChildren: read(get().views, key).loadingChildren.filter((handle) => handle !== node.handle),
          notice: status?.error ?? 'The extension host is not running.'
        })
        return
      }
      const result = await window.desktopApi.extensions.getTree({ id: extensionId, viewId, parentHandle: node.handle })
      if (get().epoch !== epoch) return
      const latest = read(get().views, key)
      if (!result.ok) {
        patch(set, key, {
          loadingChildren: latest.loadingChildren.filter((handle) => handle !== node.handle),
          ...(result.error.code === 'E-EXT-STALE'
            ? { expanded: latest.expanded.filter((entry) => entry !== node.handle) }
            : { notice: errorCode(result.error.code, result.error.message) })
        })
        return
      }
      const nodes = { ...latest.nodes }
      for (const child of result.data.nodes) nodes[child.handle] = child
      patch(set, key, {
        nodes,
        children: { ...latest.children, [node.handle]: result.data.nodes.map((child) => child.handle) },
        loadingChildren: latest.loadingChildren.filter((handle) => handle !== node.handle),
        generation: result.data.generation
      })
    },

    select: (extensionId, viewId, handle) => {
      const key = viewKey(extensionId, viewId)
      set((state) => ({ selected: { ...state.selected, [key]: handle } }))
    },

    runNodeCommand: async (extensionId, viewId, node) => {
      if (node.command === null) return
      const key = viewKey(extensionId, viewId)
      const error = await useExtensionsStore.getState().runContributed(
        extensionId,
        node.command.command,
        [...node.command.arguments],
        `onCommand:${node.command.command}`
      )
      if (error !== null) patch(set, key, { notice: error })
      else patch(set, key, { notice: null })
    },

    runContextCommand: async (extensionId, viewId, command, node) => {
      const key = viewKey(extensionId, viewId)
      const error = await useExtensionsStore.getState().runContributed(
        extensionId,
        command,
        [{ id: node.id, label: node.label, contextValue: node.contextValue }],
        `onCommand:${command}`
      )
      if (error !== null) patch(set, key, { notice: error })
      else patch(set, key, { notice: null })
    },

    runViewCommand: async (extensionId, viewId, command) => {
      const key = viewKey(extensionId, viewId)
      const error = await useExtensionsStore.getState().runContributed(extensionId, command, [], `onCommand:${command}`)
      if (error !== null) patch(set, key, { notice: error })
      else patch(set, key, { notice: null })
    },

    dismissNotice: (extensionId, viewId) => {
      patch(set, viewKey(extensionId, viewId), { notice: null })
    },

    onTreeEvent: (event) => {
      const key = viewKey(event.id, event.viewId)
      const current = read(get().views, key)
      if (current.status === 'idle' || current.status === 'inactive' || current.status === 'needs-permission') return
      patch(set, key, { generation: event.generation })
      void get().refresh(event.id, event.viewId)
    },

    start: () => {
      if (unsubscribeTree !== null) return unsubscribeTree
      unsubscribeTree = window.desktopApi.extensions.onTreeEvent((event) => get().onTreeEvent(event))
      return () => {
        unsubscribeTree?.()
        unsubscribeTree = null
      }
    },

    resetAll: () => {
      set((state) => ({ views: {}, selected: {}, epoch: state.epoch + 1 }))
    },

    resetExtension: (extensionId) => {
      set((state) => {
        const views: Record<string, TreeViewState> = {}
        for (const [key, value] of Object.entries(state.views)) {
          if (!key.startsWith(`${extensionId}::`)) views[key] = value
        }
        const selected: Record<string, number | null> = {}
        for (const [key, value] of Object.entries(state.selected)) {
          if (!key.startsWith(`${extensionId}::`)) selected[key] = value
        }
        return { views, selected, epoch: state.epoch + 1 }
      })
    }
  }
})
