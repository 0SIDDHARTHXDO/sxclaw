/**
 * Renderer state for the Extensions sidebar (A25 §25).
 *
 * The store holds only validated IPC results. Every mutation reloads the durable
 * state, and re-applies Monaco activation so enable/disable/uninstall take effect
 * without a restart. Errors are shown with their real code — never swallowed.
 */

import type {
  ExtensionHostStatus,
  ExtensionInstallReview,
  ExtensionPermission,
  ExtensionUpdateStatus,
  ExtensionsState,
  OpenVsxExtension
} from '@openassist/shared-contracts'
import { create } from 'zustand'

export const FLUSH_EXTENSION_EDITOR = 'sxclaw:flush-extension-editor'

export interface ExtensionsError {
  readonly code: string
  readonly message: string
}

interface ExtensionsStore {
  state: ExtensionsState | null
  loading: boolean
  /** The extension id with an enable/disable/uninstall in flight. */
  busyId: string | null
  /** A VSIX or registry install is in flight. */
  installing: boolean
  installedLocalPackage: string | null
  runtimePackages: Awaited<ReturnType<typeof window.desktopApi.extensions.tool>>
  searchQuery: string
  searching: boolean
  results: readonly OpenVsxExtension[]
  searchPerformed: boolean
  /** §25.2 Update: id → latest-version status from the last check. */
  updates: Readonly<Record<string, ExtensionUpdateStatus>>
  checkingUpdates: boolean
  /** A staged update awaiting explicit confirmation (real manifest review). */
  updateReview: ExtensionInstallReview | null
  reviewingUpdate: boolean
  /** The extension id whose previous version was retained after a successful update. */
  rollbackId: string | null
  /** Tier 1 host status (Milestone 41); null before the first read. */
  host: ExtensionHostStatus | null
  /** Live status per extension id; one host per extension. */
  hosts: Readonly<Record<string, ExtensionHostStatus>>
  hostBusy: boolean
  /** Last command result per command id, shown inline in the card. */
  commandResults: Readonly<Record<string, string>>
  error: ExtensionsError | null
  load: () => Promise<void>
  setQuery: (query: string) => void
  search: () => Promise<void>
  installVsix: () => Promise<void>
  setEnabled: (id: string, enabled: boolean) => Promise<void>
  uninstall: (id: string) => Promise<void>
  checkUpdates: () => Promise<void>
  update: (id: string) => Promise<void>
  reviewUpdate: (id: string) => Promise<void>
  confirmReviewedUpdate: () => Promise<void>
  cancelUpdateReview: () => void
  rollbackUpdate: (id: string) => Promise<void>
  loadHost: () => Promise<void>
  grantPermissions: (id: string, permissions: ExtensionPermission[]) => Promise<void>
  activateHost: (id: string, reason?: string) => Promise<void>
  /** Start the host once, sharing an in-flight activation between views/commands. */
  ensureHost: (id: string, reason?: string, workspaceId?: string | null) => Promise<ExtensionHostStatus | null>
  deactivateHost: (id?: string) => Promise<void>
  runCommand: (command: string, input?: { id?: string; args?: readonly unknown[] }) => Promise<void>
  /** Execute a contributed command, activating the host when needed. */
  runContributed: (id: string, command: string, args?: readonly unknown[], reason?: string) => Promise<string | null>
  /** Subscribe to live host events; returns an unsubscribe function. */
  subscribeHost: () => () => void
  clearError: () => void
}

const refreshActivation = async (): Promise<void> => {
  try {
    const { refreshExtensionActivation } = await import('./extension-activation')
    await refreshExtensionActivation()
  } catch {
    // Activation refresh is best-effort; the durable state is already loaded.
  }
}

const inFlightHostStarts = new Map<string, Promise<ExtensionHostStatus | null>>()
/** Workspace each renderer-known host was started for, so a project switch restarts it. */
const hostWorkspaces = new Map<string, string | null>()

export const useExtensionsStore = create<ExtensionsStore>((set, get) => ({
  state: null,
  loading: false,
  busyId: null,
  installing: false,
  installedLocalPackage: null,
  runtimePackages: [],
  searchQuery: '',
  searching: false,
  results: [],
  searchPerformed: false,
  updates: {},
  checkingUpdates: false,
  updateReview: null,
  reviewingUpdate: false,
  rollbackId: null,
  host: null,
  hosts: {},
  hostBusy: false,
  commandResults: {},
  error: null,

  load: async () => {
    set({ loading: true })
    try {
      const result = await window.desktopApi.extensions.state()
      if (result.ok) set({ state: result.data, loading: false })
      else set({ error: result.error, loading: false })
      const host = await window.desktopApi.extensions.hostStatus()
      if (host.ok) {
        set((current) => ({
          host: host.data,
          ...(host.data.extensionId === null
            ? {}
            : { hosts: { ...current.hosts, [host.data.extensionId]: host.data } })
        }))
      }
    } catch (caught) {
      set({ loading: false, error: { code: 'E-EXT-STATE', message: caught instanceof Error ? caught.message : String(caught) } })
    }
  },

  setQuery: (searchQuery) => set({ searchQuery }),

  search: async () => {
    const query = get().searchQuery.trim()
    if (query.length === 0 || get().searching) return
    set({ searching: true, error: null })
    try {
      const result = await window.desktopApi.extensions.search({ query, offset: 0, limit: 24, category: null, sortBy: 'relevance' })
      if (result.ok) set({ results: result.data.results, searchPerformed: true, searching: false })
      else set({ searching: false, error: result.error })
    } catch (caught) {
      set({ searching: false, error: { code: 'E-EXT-NETWORK', message: caught instanceof Error ? caught.message : String(caught) } })
    }
  },

  installVsix: async () => {
    if (get().installing) return
    set({ installing: true, error: null, installedLocalPackage: null })
    try {
      const result = await window.desktopApi.extensions.installFromVsix()
      if (!result.ok) {
        // Closing the native picker is not an error worth a banner.
        if (result.error.code !== 'E-EXT-CANCELLED') set({ error: result.error })
        return
      }
      if ('runtimeInstalled' in result.data) {
        set({ installedLocalPackage: result.data.packageFile ?? null })
        window.dispatchEvent(new Event('sxclaw:runtime-packages-changed'))
      } else {
        const { id, version } = result.data.extension
        set({ installedLocalPackage: `${id} ${version}` })
      }
      await get().load()
      await refreshActivation()
    } catch (caught) {
      set({ error: { code: 'E-EXT-INSTALL', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ installing: false })
    }
  },

  setEnabled: async (id, enabled) => {
    if (get().busyId !== null) return
    set({ busyId: id, error: null })
    try {
      const result = await window.desktopApi.extensions.setEnabled({ id, enabled })
      if (!result.ok) set({ error: result.error })
      else {
        await get().load()
        await refreshActivation()
      }
    } catch (caught) {
      set({ error: { code: 'E-EXT-UNKNOWN', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ busyId: null })
    }
  },

  uninstall: async (id) => {
    if (get().busyId !== null) return
    set({ busyId: id, error: null })
    try {
      const result = await window.desktopApi.extensions.uninstall({ id })
      if (!result.ok) set({ error: result.error })
      else {
        set({ installedLocalPackage: null })
        await get().load()
        await refreshActivation()
      }
    } catch (caught) {
      set({ error: { code: 'E-EXT-UNKNOWN', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ busyId: null })
    }
  },

  checkUpdates: async () => {
    if (get().checkingUpdates) return
    set({ checkingUpdates: true, error: null })
    try {
      const result = await window.desktopApi.extensions.checkForUpdates()
      if (result.ok) {
        const updates: Record<string, ExtensionUpdateStatus> = {}
        for (const status of result.data.updates) updates[status.id] = status
        set({ updates, checkingUpdates: false })
      } else {
        set({ checkingUpdates: false, error: result.error })
      }
    } catch (caught) {
      set({ checkingUpdates: false, error: { code: 'E-EXT-NETWORK', message: caught instanceof Error ? caught.message : String(caught) } })
    }
  },

  update: async (id) => {
    if (get().busyId !== null) return
    set({ busyId: id, error: null })
    try {
      const result = await window.desktopApi.extensions.update({ id })
      if (!result.ok) {
        set({ error: result.error })
        return
      }
      await get().load()
      await refreshActivation()
    } catch (caught) {
      set({ error: { code: 'E-EXT-INSTALL', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ busyId: null })
    }
  },

  reviewUpdate: async (id) => {
    if (get().reviewingUpdate) return
    set({ reviewingUpdate: true, error: null, updateReview: null })
    try {
      const result = await window.desktopApi.extensions.reviewUpdate({ id })
      if (!result.ok) {
        set({ error: result.error })
        return
      }
      set({ updateReview: result.data })
    } catch (caught) {
      set({ error: { code: 'E-EXT-REVIEW', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ reviewingUpdate: false })
    }
  },

  confirmReviewedUpdate: async () => {
    const review = get().updateReview
    if (review === null || get().installing) return
    set({ installing: true, error: null })
    try {
      const result = await window.desktopApi.extensions.installReviewed({ token: review.token })
      if (!result.ok) {
        set({ error: result.error })
        return
      }
      const id = `${review.namespace}.${review.name}`.toLowerCase()
      set({ updateReview: null, rollbackId: id, updates: {} })
      await get().load()
      await refreshActivation()
    } catch (caught) {
      set({ error: { code: 'E-EXT-INSTALL', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ installing: false })
    }
  },

  cancelUpdateReview: () => set({ updateReview: null }),

  rollbackUpdate: async (id) => {
    set({ busyId: id, error: null })
    try {
      const result = await window.desktopApi.extensions.rollbackUpdate({ id })
      if (!result.ok) {
        set({ error: result.error })
        return
      }
      set({ rollbackId: null, updates: {} })
      await get().load()
      await refreshActivation()
    } catch (caught) {
      set({ error: { code: 'E-EXT-ROLLBACK', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ busyId: null })
    }
  },

  loadHost: async () => {
    try {
      const result = await window.desktopApi.extensions.hostStatus()
      if (result.ok) set({ host: result.data })
      else set({ error: result.error })
    } catch (caught) {
      set({ error: { code: 'E-EXT-STATE', message: caught instanceof Error ? caught.message : String(caught) } })
    }
  },

  grantPermissions: async (id, permissions) => {
    if (get().hostBusy) return
    set({ hostBusy: true, error: null })
    try {
      const result = await window.desktopApi.extensions.setPermissions({ id, permissions })
      if (result.ok) set({ host: result.data })
      else set({ error: result.error })
      await get().load()
    } catch (caught) {
      set({ error: { code: 'E-EXT-UNKNOWN', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ hostBusy: false })
    }
  },

  activateHost: async (id, reason) => {
    if (get().hostBusy) return
    set({ hostBusy: true, error: null })
    try {
      const result = await window.desktopApi.extensions.activateHost(reason === undefined ? { id } : { id, reason })
      // A failed activation still returns a status whose `error` explains why; the card
      // shows it, so this is not treated as a transport error.
      if (result.ok) {
        set((current) => ({
          host: result.data,
          hosts: { ...current.hosts, [id]: result.data }
        }))
      } else set({ error: result.error })
    } catch (caught) {
      set({ error: { code: 'E-EXT-ACTIVATION', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ hostBusy: false })
    }
  },

  ensureHost: async (id, reason, workspaceId) => {
    const running = get().hosts[id]
    if (workspaceId !== undefined && running !== undefined && running.state === 'running' && hostWorkspaces.get(id) === workspaceId) return running
    const pending = inFlightHostStarts.get(id)
    if (pending !== undefined) return await pending
    const start = (async (): Promise<ExtensionHostStatus | null> => {
      try {
        const result = await window.desktopApi.extensions.activateHost(reason === undefined ? { id } : { id, reason })
        if (!result.ok) {
          set({ error: result.error })
          return null
        }
        hostWorkspaces.set(id, workspaceId ?? null)
        set((current) => ({
          host: result.data,
          hosts: { ...current.hosts, [id]: result.data }
        }))
        return result.data
      } catch (caught) {
        set({ error: { code: 'E-EXT-ACTIVATION', message: caught instanceof Error ? caught.message : String(caught) } })
        return null
      } finally {
        inFlightHostStarts.delete(id)
      }
    })()
    inFlightHostStarts.set(id, start)
    return await start
  },

  deactivateHost: async (id) => {
    if (get().hostBusy) return
    set({ hostBusy: true, error: null })
    try {
      const result = await window.desktopApi.extensions.deactivateHost(id === undefined ? undefined : { id })
      if (result.ok) {
        set((current) => {
          if (id === undefined) { hostWorkspaces.clear(); return { host: result.data, hosts: {} } }
          hostWorkspaces.delete(id)
          // Keep the returned stopped/failed status so the card can say "Host stopped".
          return { host: result.data, hosts: { ...current.hosts, [id]: result.data } }
        })
      } else set({ error: result.error })
    } catch (caught) {
      set({ error: { code: 'E-EXT-UNKNOWN', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ hostBusy: false })
    }
  },

  runCommand: async (command, input) => {
    if (get().hostBusy) return
    set({ hostBusy: true, error: null })
    try {
      window.dispatchEvent(new Event(FLUSH_EXTENSION_EDITOR))
      const result = await window.desktopApi.extensions.runCommand({
        command,
        ...(input?.id === undefined ? {} : { id: input.id }),
        ...(input?.args === undefined ? {} : { args: [...input.args] })
      })
      const text = result.ok
        ? (typeof result.data.value === 'string' ? result.data.value : JSON.stringify(result.data.value) ?? 'undefined')
        : `${result.error.code}: ${result.error.message}`
      set((current) => ({ commandResults: { ...current.commandResults, [command]: text.slice(0, 500) } }))
      if (!result.ok) set({ error: result.error })
    } catch (caught) {
      set({ error: { code: 'E-EXT-COMMAND', message: caught instanceof Error ? caught.message : String(caught) } })
    } finally {
      set({ hostBusy: false })
    }
  },

  runContributed: async (id, command, args, reason) => {
    const extension = get().state?.installed.find((candidate) => candidate.id === id)
    if (extension === undefined || !extension.enabled) return 'That extension is not enabled.'
    const missing = extension.permissions.declared.filter((permission) => !extension.permissions.approved.includes(permission))
    if (missing.length > 0) return `Approve ${missing.join(', ')} in Extensions before running this command.`
    const current = get().hosts[id]
    if (current === undefined || current.state !== 'running') {
      const status = await get().ensureHost(id, reason ?? `onCommand:${command}`)
      if (status === null || status.state !== 'running') {
        return status?.error ?? get().error?.message ?? 'The extension host could not start.'
      }
    }
    window.dispatchEvent(new Event(FLUSH_EXTENSION_EDITOR))
    const result = await window.desktopApi.extensions.runCommand({
      id,
      command,
      ...(args === undefined ? {} : { args: [...args] })
    })
    return result.ok ? null : `${result.error.code}: ${result.error.message}`
  },

  subscribeHost: () => window.desktopApi.extensions.onHostEvent((host) => {
    set((current) => ({
      host,
      ...(host.extensionId === null
        ? {}
        : { hosts: { ...current.hosts, [host.extensionId]: host } })
    }))
  }),

  clearError: () => set({ error: null })
}))
