/**
 * Renderer state for the Environment surface (E15/E16/E17).
 *
 * The store is deliberately thin and pessimistic:
 *
 *  - it only ever holds what `env.getState` / `env.ensure` / `env.refresh` returned
 *    (a typed IPC result the receiving side re-parses), never an optimistic value;
 *  - `ensure()` runs the E5.1 startup check once per app window, in the background,
 *    so the first paint is the cached truth and a slow probe cannot block the shell;
 *  - the `env:event` subscription replaces the snapshot with the main process's
 *    post-refresh state, so a Re-check triggered anywhere in the app updates the
 *    status strip and the panel together.
 *
 * Failures keep the last good snapshot on screen and record WHICH operation failed
 * next to the normalized cause (§31) - a failed re-check must not blank the panel.
 */

import type {
  EnvCatalogStatusPayload,
  EnvDefaultRuntime,
  EnvDefaultRuntimeInput,
  EnvExposureAction,
  EnvExposureApplyInput,
  EnvExposurePreview,
  EnvExposureStatus,
  EnvHealthSummary,
  EnvPlan,
  EnvPlanVerification,
  EnvPlatformProfile,
  EnvProjectRequirement,
  EnvRepairApplyInput,
  EnvRepairHistory,
  EnvRepairReport,
  EnvToolchain
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError, type OpError } from '../errors/opError'
import { useShellStore } from '../store'

export type EnvironmentOp = 'load' | 'refresh' | 'compose' | 'verify' | 'exposure' | 'repair' | 'default' | 'install' | 'catalog'
export type EnvironmentLoadState = 'idle' | 'loading' | 'ready'

/** The shape of `envStateSchema` from the shared contract, named for the renderer. */
export interface EnvironmentSnapshot {
  readonly profile: EnvPlatformProfile | null
  readonly toolchains: readonly EnvToolchain[]
  readonly summary: EnvHealthSummary
  readonly plan: EnvPlan | null
  /** The stable identity of the composed plan (E2 consumers all report the same one). */
  readonly planId: string | null
  readonly requirements: readonly EnvProjectRequirement[]
  /** E16: the user's per-tool default runtime preference. */
  readonly defaults: readonly EnvDefaultRuntime[]
  readonly notes: readonly string[]
}

export type SettingsSection = 'general' | 'environment'

interface EnvironmentStore {
  snapshot: EnvironmentSnapshot | null
  loadState: EnvironmentLoadState
  busy: boolean
  error: OpError<EnvironmentOp> | null
  /** The last E2 verification result, or null before the user runs one. */
  verification: EnvPlanVerification | null
  verifying: boolean
  /** E11: the real user-scope exposure status, or null before the first read. */
  exposure: EnvExposureStatus | null
  exposureState: EnvironmentLoadState
  exposurePreview: EnvExposurePreview | null
  exposureBusy: boolean
  /** E18: the last scan and the recorded repair rows. */
  repairReport: EnvRepairReport | null
  repairHistory: EnvRepairHistory | null
  repairBusy: boolean
  /** E16: a "Set default"/"Clear default" write is in flight. */
  defaultBusy: boolean
  /** E9.1: a dependency install (the detected `deps:install` task) is in flight. */
  installBusy: boolean
  /** E4/E8: the catalog release status, or null before the first read. */
  catalog: EnvCatalogStatusPayload | null
  /** A catalog fetch/verify or a toolchain install request is in flight. */
  catalogBusy: boolean
  /** The install job whose cancel/retry request is in flight (per-row spinner). */
  jobBusyId: string | null
  /** The last successful apply, for an honest "what changed" line. */
  repairLast: { readonly applied: number; readonly stoppedAt: string | null; readonly notes: readonly string[] } | null
  /** Which Settings sub-page the right panel is showing (not persisted: navigation). */
  settingsSection: SettingsSection
  /** True once the background startup check has been requested for this window. */
  ensureRequested: boolean
  load: () => Promise<void>
  ensure: () => Promise<void>
  refresh: () => Promise<void>
  compose: (workspaceRoot: string | null) => Promise<void>
  /** E2: ask main to verify every spawn provider and run real PATH lookups. */
  verify: () => Promise<void>
  /** E11: read the user-scope exposure state. */
  loadExposure: () => Promise<void>
  /** E11: request the exact before/after the confirmation will show. */
  previewExposure: (action: EnvExposureAction) => Promise<boolean>
  /** E11: apply the exact preview the user confirmed. */
  applyExposure: (input: EnvExposureApplyInput) => Promise<boolean>
  clearExposurePreview: () => void
  /** E18: diagnose managed state and record the plans. */
  scanRepairs: () => Promise<void>
  /** E18: apply one exact scanned plan. */
  applyRepair: (input: EnvRepairApplyInput) => Promise<boolean>
  /** E18: apply all automatic plans, stopping before the first prompt. */
  applyAllRepairs: () => Promise<boolean>
  /** E18: read the recorded repair rows. */
  loadRepairHistory: () => Promise<void>
  /** E16: set or clear the user's default runtime for one tool. */
  setDefaultRuntime: (input: EnvDefaultRuntimeInput) => Promise<boolean>
  /** E9.1: run a detected dependency-install task and refresh when it settles. */
  installDeps: (taskId: 'deps:install' | 'deps:install-safe' | 'deps:venv' | 'deps:install-python' | 'deps:install-python-wheels') => Promise<boolean>
  /** E4/E8: read the catalog release status (config present? active catalog? jobs). */
  loadCatalogStatus: () => Promise<void>
  /** E4: fetch + verify the signed catalog against the pinned key, then activate it. */
  refreshCatalog: () => Promise<boolean>
  /** E8: queue one catalog toolchain install (consent opens the approval dialog). */
  installToolchain: (toolchainId: string) => Promise<boolean>
  /** Cancel an ACTIVE install (real abort; partial files cleaned). */
  cancelInstall: (jobId: string) => Promise<boolean>
  /** Retry a failed/cancelled install as a NEW job (consent is asked again). */
  retryInstall: (jobId: string) => Promise<boolean>
  subscribe: () => () => void
  /** Adopt a state returned by a mutating call (E15 pin) without waiting for a broadcast. */
  replaceSnapshot: (snapshot: EnvironmentSnapshot) => void
  setSettingsSection: (section: SettingsSection) => void
  openEnvironment: () => void
  /** E6: reopen the first-run machine checklist from Settings → Environment. */
  setupChecklistNonce: number
  openSetupChecklist: () => void
  clearError: () => void
}

type SetEnvironmentState = (
  partial: Partial<EnvironmentStore> | ((state: EnvironmentStore) => Partial<EnvironmentStore>)
) => void

/**
 * Snapshot operations can overlap: the startup `ensure` and `load` are deliberately
 * backgrounded, while a user Re-check may start before they settle. An older result
 * must never replace a newer one (that is how a populated requirement table briefly
 * becomes "no requirements"). Every state-producing request takes a number; only the
 * latest is allowed to write.
 */
let snapshotRequest = 0

const adopt = (
  result: { ok: true; data: EnvironmentSnapshot } | { ok: false; error: unknown },
  set: SetEnvironmentState,
  op: EnvironmentOp,
  keepSnapshot: boolean
): boolean => {
  if (!result.ok) {
    set((state) => ({
      error: opError(op, result.error),
      // A failed refresh/compose keeps the last good snapshot: the panel should show
      // the last proved state plus the failure, not pretend nothing was ever probed.
      snapshot: keepSnapshot ? state.snapshot : null,
      loadState: keepSnapshot ? state.loadState : 'ready'
    }))
    return false
  }
  set({ snapshot: result.data, loadState: 'ready', error: null })
  return true
}

export const useEnvironmentStore = create<EnvironmentStore>()((set, get) => ({
  snapshot: null,
  loadState: 'idle',
  busy: false,
  error: null,
  verification: null,
  verifying: false,
  exposure: null,
  exposureState: 'idle',
  exposurePreview: null,
  exposureBusy: false,
  repairReport: null,
  repairHistory: null,
  repairBusy: false,
  defaultBusy: false,
  installBusy: false,
  catalog: null,
  catalogBusy: false,
  jobBusyId: null,
  repairLast: null,
  settingsSection: 'general',
  ensureRequested: false,
  setupChecklistNonce: 0,

  load: async () => {
    const request = ++snapshotRequest
    set({ loadState: 'loading' })
    try {
      const result = await window.desktopApi.env.getState()
      if (request !== snapshotRequest) return
      adopt(result, set, 'load', false)
    } catch (caught) {
      if (request !== snapshotRequest) return
      set({ error: opError('load', caught), loadState: 'ready' })
    }
  },

  ensure: async () => {
    if (get().ensureRequested) return
    set({ ensureRequested: true })
    const request = ++snapshotRequest
    try {
      const result = await window.desktopApi.env.ensure()
      if (request !== snapshotRequest) return
      adopt(result, set, 'refresh', true)
    } catch (caught) {
      if (request !== snapshotRequest) return
      set({ error: opError('refresh', caught) })
    }
  },

  refresh: async () => {
    if (get().busy) return
    const request = ++snapshotRequest
    set({ busy: true })
    try {
      const result = await window.desktopApi.env.refresh()
      if (request !== snapshotRequest) return
      adopt(result, set, 'refresh', true)
    } catch (caught) {
      if (request !== snapshotRequest) return
      set({ error: opError('refresh', caught) })
    } finally {
      set({ busy: false })
    }
  },

  compose: async (workspaceRoot) => {
    const request = ++snapshotRequest
    try {
      const result = await window.desktopApi.env.compose({ workspaceRoot })
      if (request !== snapshotRequest) return
      adopt(result, set, 'compose', true)
    } catch (caught) {
      if (request !== snapshotRequest) return
      set({ error: opError('compose', caught) })
    }
  },

  verify: async () => {
    if (get().verifying) return
    set({ verifying: true, error: null })
    try {
      const result = await window.desktopApi.env.verify()
      if (!result.ok) {
        set({ error: opError('verify', result.error) })
        return
      }
      set({ verification: result.data })
    } catch (caught) {
      set({ error: opError('verify', caught) })
    } finally {
      set({ verifying: false })
    }
  },

  loadExposure: async () => {
    set({ exposureState: 'loading' })
    try {
      const exposure = await window.desktopApi.env.exposureStatus()
      set({ exposure, exposureState: 'ready' })
    } catch (caught) {
      set({ error: opError('exposure', caught), exposureState: 'ready' })
    }
  },

  previewExposure: async (action) => {
    if (get().exposureBusy) return false
    set({ exposureBusy: true, exposurePreview: null, error: null })
    try {
      const result = await window.desktopApi.env.previewExposure({ action })
      if (!result.ok) {
        set({ error: opError('exposure', result.error) })
        return false
      }
      set({ exposurePreview: result.data })
      return true
    } catch (caught) {
      set({ error: opError('exposure', caught) })
      return false
    } finally {
      set({ exposureBusy: false })
    }
  },

  applyExposure: async (input) => {
    if (get().exposureBusy) return false
    set({ exposureBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.applyExposure(input)
      if (!result.ok) {
        set({ error: opError('exposure', result.error) })
        return false
      }
      set({ exposure: result.data, exposurePreview: null })
      return true
    } catch (caught) {
      set({ error: opError('exposure', caught) })
      return false
    } finally {
      set({ exposureBusy: false })
    }
  },

  clearExposurePreview: () => set({ exposurePreview: null }),

  loadRepairHistory: async () => {
    try {
      const result = await window.desktopApi.env.repairHistory()
      if (!result.ok) {
        set({ error: opError('repair', result.error) })
        return
      }
      set({ repairHistory: result.data })
    } catch (caught) {
      set({ error: opError('repair', caught) })
    }
  },

  scanRepairs: async () => {
    if (get().repairBusy) return
    set({ repairBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.scanRepairs()
      if (!result.ok) {
        set({ error: opError('repair', result.error) })
        return
      }
      set({ repairReport: result.data })
      const history = await window.desktopApi.env.repairHistory()
      if (history.ok) set({ repairHistory: history.data })
    } catch (caught) {
      set({ error: opError('repair', caught) })
    } finally {
      set({ repairBusy: false })
    }
  },

  applyRepair: async (input) => {
    if (get().repairBusy) return false
    set({ repairBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.applyRepair(input)
      if (!result.ok) {
        set({ error: opError('repair', result.error) })
        return false
      }
      set({ repairLast: { applied: 1, stoppedAt: null, notes: result.data.note === null ? [] : [result.data.note] } })
      const next = await window.desktopApi.env.scanRepairs()
      if (next.ok) set({ repairReport: next.data })
      const history = await window.desktopApi.env.repairHistory()
      if (history.ok) set({ repairHistory: history.data })
      return true
    } catch (caught) {
      set({ error: opError('repair', caught) })
      return false
    } finally {
      set({ repairBusy: false })
    }
  },

  applyAllRepairs: async () => {
    if (get().repairBusy) return false
    set({ repairBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.applyAllRepairs()
      if (!result.ok) {
        set({ error: opError('repair', result.error) })
        return false
      }
      set({
        repairLast: {
          applied: result.data.applied.length,
          stoppedAt: result.data.stoppedAt,
          notes: result.data.notes
        }
      })
      const next = await window.desktopApi.env.scanRepairs()
      if (next.ok) set({ repairReport: next.data })
      const history = await window.desktopApi.env.repairHistory()
      if (history.ok) set({ repairHistory: history.data })
      return true
    } catch (caught) {
      set({ error: opError('repair', caught) })
      return false
    } finally {
      set({ repairBusy: false })
    }
  },

  setDefaultRuntime: async (input) => {
    if (get().defaultBusy) return false
    const request = ++snapshotRequest
    set({ defaultBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.setDefaultRuntime(input)
      if (!result.ok) {
        if (request === snapshotRequest) set({ error: opError('default', result.error) })
        return false
      }
      // The backend returns the state it composed AFTER the write, including the new
      // plan reason, so the row badge and the Effective environment tab cannot disagree.
      if (request === snapshotRequest) set({ snapshot: result.data.state, loadState: 'ready', error: null })
      return true
    } catch (caught) {
      if (request === snapshotRequest) set({ error: opError('default', caught) })
      return false
    } finally {
      set({ defaultBusy: false })
    }
  },

  installDeps: async (taskId) => {
    if (get().installBusy) return false
    set({ installBusy: true, error: null })
    try {
      // Subscribe BEFORE starting: an install can finish in about a second, and a
      // subscription that comes after the terminal event would wait out the full
      // safety timeout for nothing.
      // The run id is only known after `run` resolves, so the listener matches on a
      // mutable ref that the promise reads at resolution time.
      const terminalRunRef: { id: string } = { id: '' }
      const settled: Promise<{ readonly state: string; readonly exitCode: number | null } | null> = new Promise((resolve) => {
        const unsubscribe = window.desktopApi.codetasks.onEvent((event) => {
          if (event.type === 'run' && event.run.id === terminalRunRef.id && event.run.state !== 'running') {
            unsubscribe()
            resolve({ state: event.run.state, exitCode: event.run.exitCode })
          }
        })
        // A safety timeout keeps the button from hanging forever if the event is lost.
        setTimeout(() => {
          unsubscribe()
          resolve(null)
        }, 10 * 60 * 1000)
      })
      const result = await window.desktopApi.codetasks.run({ taskId })
      if (!result.ok) {
        set({ error: opError('install', result.error) })
        return false
      }
      terminalRunRef.id = result.data.id
      const outcome = await settled
      // A FAILED install is a real outcome, not a silent refresh: the panel shows
      // the run's exit code and the user knows the state did not change.
      if (outcome !== null && outcome.state !== 'passed') {
        set({
          error: opError('install', {
            code: 'E-INSTALL-RUN-FAILED',
            message: `The dependency install run ${outcome.state}${outcome.exitCode === null ? '' : ` (exit code ${outcome.exitCode})`}.`
          })
        })
        return false
      }
      const request = ++snapshotRequest
      const refreshed = await window.desktopApi.env.refresh()
      if (refreshed.ok && request === snapshotRequest) set({ snapshot: refreshed.data, loadState: 'ready', error: null })
      return true
    } catch (caught) {
      set({ error: opError('install', caught) })
      return false
    } finally {
      set({ installBusy: false })
    }
  },


  loadCatalogStatus: async () => {
    try {
      const result = await window.desktopApi.env.catalogStatus()
      if (result.ok) set({ catalog: result.data })
    } catch (caught) {
      set({ error: opError('catalog', caught) })
    }
  },

  refreshCatalog: async () => {
    if (get().catalogBusy) return false
    set({ catalogBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.catalogRefresh()
      if (!result.ok) {
        set({ error: opError('catalog', result.error) })
        // The honest reason (not configured / signature refused / network) stays visible
        // in the tab even when the refresh itself failed.
        await get().loadCatalogStatus()
        return false
      }
      set({ catalog: result.data })
      return true
    } catch (caught) {
      set({ error: opError('catalog', caught) })
      return false
    } finally {
      set({ catalogBusy: false })
    }
  },

  installToolchain: async (toolchainId) => {
    if (get().catalogBusy) return false
    set({ catalogBusy: true, error: null })
    try {
      const result = await window.desktopApi.env.install({ toolchainId })
      if (!result.ok) {
        set({ error: opError('install', result.error) })
        return false
      }
      // The job was queued (consent + download continue in main); read the real list.
      await get().loadCatalogStatus()
      return true
    } catch (caught) {
      set({ error: opError('install', caught) })
      return false
    } finally {
      set({ catalogBusy: false })
    }
  },

  cancelInstall: async (jobId) => {
    if (get().jobBusyId !== null) return false
    set({ jobBusyId: jobId, error: null })
    try {
      const result = await window.desktopApi.env.cancelInstall({ jobId })
      if (!result.ok) {
        set({ error: opError('install', result.error) })
        return false
      }
      await get().loadCatalogStatus()
      return true
    } catch (caught) {
      set({ error: opError('install', caught) })
      return false
    } finally {
      set({ jobBusyId: null })
    }
  },

  retryInstall: async (jobId) => {
    if (get().jobBusyId !== null) return false
    set({ jobBusyId: jobId, error: null })
    try {
      const result = await window.desktopApi.env.retryInstall({ jobId })
      if (!result.ok) {
        set({ error: opError('install', result.error) })
        return false
      }
      await get().loadCatalogStatus()
      return true
    } catch (caught) {
      set({ error: opError('install', caught) })
      return false
    } finally {
      set({ jobBusyId: null })
    }
  },

  subscribe: () => {
    return window.desktopApi.env.onEvent((event) => {
      if (event.type !== 'state') return
      const currentRoot = get().snapshot?.plan?.workspaceRoot ?? null
      const nextRoot = event.state.plan?.workspaceRoot ?? null
      // A late startup/global event must not blank or replace a workspace snapshot.
      if (currentRoot !== null && nextRoot !== currentRoot) return
      // An accepted event is a newer authoritative state; cancel older in-flight writes.
      snapshotRequest += 1
      set({ snapshot: event.state, loadState: 'ready', error: null })
    })
  },

  replaceSnapshot: (snapshot) => set({ snapshot, loadState: 'ready', error: null }),

  setSettingsSection: (settingsSection) => set({ settingsSection }),

  openEnvironment: () => {
    const shell = useShellStore.getState()
    shell.openPanel('settings')
    set({ settingsSection: 'environment' })
  },

  openSetupChecklist: () => set((state) => ({ setupChecklistNonce: state.setupChecklistNonce + 1 })),

  clearError: () => set({ error: null })
}))
