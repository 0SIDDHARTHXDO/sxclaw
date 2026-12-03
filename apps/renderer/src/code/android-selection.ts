import { z } from 'zod'
import type { AndroidDevice, AndroidProjectSummary } from '@openassist/shared-contracts'

/** Non-secret view state only. Artifacts, package ids, approvals and results never persist. */
export const androidSelectionSchema = z.object({
  project: z.string().max(500).nullable().default(null),
  module: z.string().max(300).nullable().default(null),
  variant: z.string().max(80).nullable().default(null),
  serial: z.string().max(64).nullable().default(null)
}).strict()
export type AndroidSelection = z.infer<typeof androidSelectionSchema>
export type AndroidSelectionStorage = Pick<Storage, 'getItem' | 'setItem'>
export const ANDROID_SELECTION_EVENT = 'codeandroid:selection-changed'
export interface AndroidSelectionEvent { workspace: string; selection: AndroidSelection }
export const emptyAndroidSelection = (): AndroidSelection => androidSelectionSchema.parse({})
export const androidSelectionStorageKey = (workspace: string): string => `sxclaw.android-selection.v1:${workspace.replace(/\\/gu, '/')}`

export function loadAndroidSelection(storage: AndroidSelectionStorage | null, workspace: string): AndroidSelection {
  try {
    const raw = storage?.getItem(androidSelectionStorageKey(workspace))
    if (raw == null || raw.length > 4_096) return emptyAndroidSelection()
    const result = androidSelectionSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : emptyAndroidSelection()
  } catch { return emptyAndroidSelection() }
}

export function saveAndroidSelection(storage: AndroidSelectionStorage | null, workspace: string, selection: AndroidSelection): boolean {
  try {
    if (storage === null) return false
    storage.setItem(androidSelectionStorageKey(workspace), JSON.stringify(androidSelectionSchema.parse(selection)))
    return true
  } catch { return false }
}

/** Explorer passes summary .path values (project workspace-relative; module project-relative). */
export function chooseAndroidSelection(storage: AndroidSelectionStorage, workspace: string, choice: { project: string; module: string }): AndroidSelection {
  const previous = loadAndroidSelection(storage, workspace)
  const selection = androidSelectionSchema.parse({ ...previous, ...choice,
    variant: previous.project === choice.project && previous.module === choice.module ? previous.variant : null })
  saveAndroidSelection(storage, workspace, selection)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<AndroidSelectionEvent>(ANDROID_SELECTION_EVENT, { detail: { workspace, selection } }))
  return selection
}

/** Defaults apply only to unset choices, never to disappeared modules/devices/variants. */
export function reconcileAndroidSelection(selection: AndroidSelection, projects: readonly AndroidProjectSummary[]): AndroidSelection {
  const projectPath = selection.project ?? projects[0]?.path ?? null
  const project = projects.find((entry) => entry.path === projectPath)
  const modulePath = selection.module ?? project?.modules[0]?.path ?? null
  const module = project?.modules.find((entry) => entry.path === modulePath)
  const variant = selection.variant ?? (module?.variants.includes('debug') ? 'debug' : module?.variants[0] ?? null)
  return { ...selection, project: projectPath, module: modulePath, variant }
}

export function selectedAndroidDevice(devices: readonly AndroidDevice[], serial: string | null): AndroidDevice | null {
  return devices.find((entry) => entry.serial === serial && entry.state === 'device') ?? null
}

/** A mounted epoch plus independent revisions rejects stale success AND error continuations. */
export function createAndroidPanelScope(isWorkspaceCurrent: () => boolean) {
  let active = false
  let epoch = 0
  const revisions = new Map<string, number>()
  const current = (): boolean => active && isWorkspaceCurrent()
  return {
    activate: (): void => { active = true; epoch += 1 },
    deactivate: (): void => { active = false; epoch += 1 },
    invalidate: (lane: string): void => { revisions.set(lane, (revisions.get(lane) ?? 0) + 1) },
    current,
    capture: (...lanes: string[]): (() => boolean) => {
      const origin = epoch
      const values = lanes.map((lane) => revisions.get(lane) ?? 0)
      return () => current() && origin === epoch && lanes.every((lane, index) => (revisions.get(lane) ?? 0) === values[index])
    }
  }
}

/**
 * Metadata is navigation, not artifact authority: a same-workspace response still
 * publishes when sources changed during its probe. Only a fresh response may
 * unlock readiness. Retry that race once per explicit refresh batch, never poll
 * indefinitely while the watcher keeps firing.
 */
export function createAndroidMetadataRefresh<T>(scope: ReturnType<typeof createAndroidPanelScope>, handlers: {
  probe: () => Promise<T>
  start: () => void
  publish: (result: T, sourceUnchanged: boolean) => void
  fail: (cause: unknown) => void
  settled: () => void
}): () => Promise<void> {
  let running: Promise<void> | null = null
  let pending = false
  return () => {
    if (!scope.current()) return Promise.resolve()
    if (running !== null) { pending = true; return running }
    running = (async () => {
      for (let pass = 0; pass < 2 && scope.current(); pass += 1) {
        pending = false
        const mounted = scope.capture()
        const sourceUnchanged = scope.capture('source')
        handlers.start()
        try {
          const result = await handlers.probe()
          if (mounted()) handlers.publish(result, sourceUnchanged())
        } catch (cause) {
          if (mounted()) handlers.fail(cause)
        } finally {
          if (mounted()) handlers.settled()
        }
        if (!pending && (!mounted() || sourceUnchanged())) break
      }
    })().finally(() => { running = null })
    return running
  }
}

/** One in-flight probe and at most one pending refresh, regardless of event burst size. */
export function coalesceAndroidRefresh(probe: () => Promise<void>, current: () => boolean): () => Promise<void> {
  let running: Promise<void> | null = null
  let pending = false
  return () => {
    if (!current()) return Promise.resolve()
    if (running !== null) { pending = true; return running }
    running = (async () => {
      do {
        pending = false
        await probe()
      } while (pending && current())
    })().finally(() => { running = null })
    return running
  }
}
