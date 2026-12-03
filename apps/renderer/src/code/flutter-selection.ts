import { z } from 'zod'
import type { FlutterProjectSummary } from '@openassist/shared-contracts'

/** Non-secret view state only. Approvals, VM-service URLs and run state never persist. */
export const flutterSelectionSchema = z.object({
  project: z.string().max(500).nullable().default(null),
  target: z.string().max(1_024).nullable().default(null),
  deviceId: z.string().max(120).nullable().default(null)
}).strict()
export type FlutterSelection = z.infer<typeof flutterSelectionSchema>
export type FlutterSelectionStorage = Pick<Storage, 'getItem' | 'setItem'>
export const FLUTTER_SELECTION_EVENT = 'codeflutter:selection-changed'
export interface FlutterSelectionEvent { workspace: string; selection: FlutterSelection }
export const emptyFlutterSelection = (): FlutterSelection => flutterSelectionSchema.parse({})
export const flutterSelectionStorageKey = (workspace: string): string => `sxclaw.flutter-selection.v1:${workspace.replace(/\\/gu, '/')}`

export function loadFlutterSelection(storage: FlutterSelectionStorage | null, workspace: string): FlutterSelection {
  try {
    const raw = storage?.getItem(flutterSelectionStorageKey(workspace))
    if (raw == null || raw.length > 4_096) return emptyFlutterSelection()
    const result = flutterSelectionSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : emptyFlutterSelection()
  } catch { return emptyFlutterSelection() }
}

export function saveFlutterSelection(storage: FlutterSelectionStorage | null, workspace: string, selection: FlutterSelection): boolean {
  try {
    if (storage === null) return false
    storage.setItem(flutterSelectionStorageKey(workspace), JSON.stringify(flutterSelectionSchema.parse(selection)))
    return true
  } catch { return false }
}

/** Explorer passes a project-relative Flutter/Dart project path; target defaults are never invented. */
export function chooseFlutterSelection(storage: FlutterSelectionStorage, workspace: string, choice: { project: string; target?: string | null }): FlutterSelection {
  const previous = loadFlutterSelection(storage, workspace)
  const selection = flutterSelectionSchema.parse({
    ...previous,
    project: choice.project,
    target: choice.target === undefined
      ? (previous.project === choice.project ? previous.target : null)
      : choice.target
  })
  saveFlutterSelection(storage, workspace, selection)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<FlutterSelectionEvent>(FLUTTER_SELECTION_EVENT, { detail: { workspace, selection } }))
  return selection
}

/** Defaults apply only to unset choices, never to disappeared projects/targets/devices. */
export function reconcileFlutterSelection(selection: FlutterSelection, projects: readonly FlutterProjectSummary[]): FlutterSelection {
  const projectPath = selection.project ?? projects.find((project) => project.kind === 'flutter-application')?.path ?? projects[0]?.path ?? null
  const project = projects.find((entry) => entry.path === projectPath)
  const target = selection.target ?? project?.entryCandidates.find((entry) => entry === 'lib/main.dart') ?? project?.entryCandidates[0] ?? null
  const targetValid = target !== null && (project?.entryCandidates.includes(target) ?? false)
  return {
    project: projectPath,
    target: targetValid ? target : project?.entryCandidates.find((entry) => entry === 'lib/main.dart') ?? project?.entryCandidates[0] ?? null,
    deviceId: selection.deviceId
  }
}
