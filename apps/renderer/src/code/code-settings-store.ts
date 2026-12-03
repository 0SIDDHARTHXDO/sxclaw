/**
 * Code settings store (PRDIDE §6.12, FR-CODE-066…070).
 *
 * Holds the ONE live copy of the editor/AI/terminal/git preferences for the
 * whole CODE surface. Every consuming component (editor host, terminal panel,
 * git panel, AI dock) reads from here, so an edit applies LIVE the moment
 * `update` returns the merged object — there is no main→renderer broadcast to
 * wait for (single-window app; §6.12 "apply live via the settings store").
 *
 * Patch semantics mirror the contract: the panel edits a local draft and sends
 * back the WHOLE group it changed, so merging is a shallow per-group overwrite
 * with no deep-merge ambiguity on the nested autoVerify object.
 *
 * The panel's open/closed state lives here too, so any surface (the activity
 * bar gear, a keyboard shortcut) can open it without prop-drilling.
 */

import {
  defaultCodeSettings,
  type CodeAiSettings,
  type CodeEditorSettings,
  type CodeGitSettings,
  type CodeSettings,
  type CodeSettingsPatch,
  type CodeTerminalSettings
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError, type OpError } from '../errors/opError'
import type { CodeSettingsOp } from './codeErrorModel'

interface CodeSettingsState {
  readonly hydrated: boolean
  /** The live settings. Starts at complete defaults so consumers never read undefined before hydrate resolves. */
  readonly settings: CodeSettings
  readonly panelOpen: boolean
  /** Non-null while a save is in flight, so the panel can disable its controls. */
  readonly saving: boolean
  /** The failed operation + its normalized §31 cause; the panel localizes the title. */
  readonly error: OpError<CodeSettingsOp> | null

  readonly hydrate: () => Promise<void>
  readonly update: (patch: CodeSettingsPatch) => Promise<boolean>
  readonly updateEditor: (editor: CodeEditorSettings) => Promise<boolean>
  readonly updateAi: (ai: CodeAiSettings) => Promise<boolean>
  readonly updateTerminal: (terminal: CodeTerminalSettings) => Promise<boolean>
  readonly updateGit: (git: CodeGitSettings) => Promise<boolean>
  readonly openPanel: () => void
  readonly closePanel: () => void
  readonly togglePanel: () => void
  readonly dismissError: () => void
}

export const useCodeSettings = create<CodeSettingsState>((set, get) => ({
  hydrated: false,
  settings: defaultCodeSettings,
  panelOpen: false,
  saving: false,
  error: null,

  hydrate: async () => {
    const result = await window.desktopApi.codesettings.get()
    if (result.ok) set({ settings: result.data, hydrated: true, error: null })
    // A read failure leaves the safe defaults in place; the panel surfaces the error.
    else set({ hydrated: true, error: opError('hydrate', result.error) })
  },

  update: async (patch) => {
    set({ saving: true })
    const result = await window.desktopApi.codesettings.update(patch)
    if (result.ok) {
      // Apply live from the returned, fully-merged object — the single source of truth.
      set({ settings: result.data, saving: false, error: null })
      return true
    }
    set({ saving: false, error: opError('save', result.error) })
    return false
  },

  updateEditor: (editor) => get().update({ editor }),
  updateAi: (ai) => get().update({ ai }),
  updateTerminal: (terminal) => get().update({ terminal }),
  updateGit: (git) => get().update({ git }),

  openPanel: () => set({ panelOpen: true }),
  closePanel: () => set({ panelOpen: false }),
  togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen })),
  dismissError: () => set({ error: null })
}))
