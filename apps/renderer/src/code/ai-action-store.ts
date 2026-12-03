/**
 * Editor AI action state (Session G).
 *
 * Flow: action click → MAIN builds the exact context bundle from real workspace
 * state → the user reviews that bundle (files, ranges, token budget, redactions)
 * → Run calls the verified provider once. Answer actions show text; edit actions
 * only create a patch proposal, which still requires file-level acceptance in the
 * Changes surface.
 */

import type {
  CodeAIActionResult,
  CodeAIContextBundle,
  CodeAIContextRequest
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError, type OpError } from '../errors/opError'
import { useCodeStore } from './code-store'
import { useAIDockStore } from './ai-store'
import { usePatchStore } from './patch-store'
import { editorAIAction, type EditorAIAction } from './ai-actions'
import { buildSelectionContextBlock, type InlineEditSelection } from './inline-edit'

type AIActionOp = 'context' | 'run' | 'no-model' | 'no-workspace' | 'stale-context'

interface AIActionResult {
  readonly action: EditorAIAction
  readonly result: CodeAIActionResult
}

interface AIActionState {
  readonly action: EditorAIAction | null
  readonly request: CodeAIContextRequest | null
  readonly bundle: CodeAIContextBundle | null
  readonly reviewOpen: boolean
  readonly busy: boolean
  readonly error: OpError<AIActionOp> | null
  readonly result: AIActionResult | null
  readonly selection: InlineEditSelection | null
  readonly prepare: (action: EditorAIAction, selection: InlineEditSelection | null) => Promise<void>
  readonly run: () => Promise<void>
  readonly cancel: () => void
  readonly dismiss: () => void
  readonly resetForWorkspace: () => void
}

let preparing = 0

export const useAIActionStore = create<AIActionState>((set, get) => ({
  action: null,
  request: null,
  bundle: null,
  reviewOpen: false,
  busy: false,
  error: null,
  result: null,
  selection: null,

  prepare: async (actionId, selection) => {
    const definition = editorAIAction(actionId)
    if (!useAIDockStore.getState().hydrated) await useAIDockStore.getState().hydrate()
    const dock = useAIDockStore.getState()
    if (definition.kind === 'seed') {
      useCodeStore.getState().openAIDock()
      dock.setMode('chat')
      if (selection !== null) dock.addContext(buildSelectionContextBlock(selection))
      dock.seedComposer('Ask about the selected code: ')
      set({ action: null, request: null, bundle: null, reviewOpen: false, error: null, result: null })
      return
    }

    const code = useCodeStore.getState()
    if (code.workspace === null) {
      set({ error: opError('no-workspace', { code: 'E-AI-NO-WORKSPACE', message: 'Open a workspace folder first.' }) })
      return
    }
    const modelRef = dock.modelRef
    const request: CodeAIContextRequest = {
      message: definition.prompt,
      modelRef,
      activeFile: selection?.file ?? code.activeTab,
      selection: selection === null ? null : {
        path: selection.file,
        startLine: selection.startLine,
        endLine: selection.endLine
      },
      openTabs: [...code.openTabs],
      mentions: [],
      includeOpenTabs: true,
      includeProject: definition.includeProject,
      includeDiagnostics: definition.includeDiagnostics,
      includeBuild: definition.includeBuild,
      includeTests: definition.includeTests,
      searchQuery: null,
      budgetTokens: null
    }
    const generation = ++preparing
    set({ action: actionId, request, bundle: null, reviewOpen: true, busy: true, error: null, result: null, selection })
    try {
      const built = await window.desktopApi.codeai.context(request)
      if (generation !== preparing) return
      if (!built.ok) set({ busy: false, reviewOpen: false, error: opError('context', built.error) })
      else set({ busy: false, bundle: built.data })
    } catch (caught) {
      if (generation !== preparing) return
      set({ busy: false, reviewOpen: false, error: opError('context', { code: 'E-AI-CONTEXT', message: caught instanceof Error ? caught.message : String(caught) }) })
    }
  },

  run: async () => {
    const { action, bundle, request, busy } = get()
    if (action === null || action === 'ask' || bundle === null || request === null || busy) return
    const modelRef = useAIDockStore.getState().modelRef
    if (modelRef === null) {
      set({ error: opError('no-model', { code: 'E-AI-NO-MODEL', message: 'Choose a configured model in the AI dock or Settings.' }) })
      return
    }
    set({ busy: true, error: null, reviewOpen: false })
    try {
      const response = await window.desktopApi.codeai.runAction({
        action,
        modelRef,
        reasoning: useAIDockStore.getState().reasoning,
        context: request,
        contextFingerprint: bundle.fingerprint
      })
      if (!response.ok) {
        set({ busy: false, error: opError('run', response.error) })
        return
      }
      set({ busy: false, result: { action, result: response.data }, bundle: response.data.context, request })
      if (response.data.kind === 'proposal') {
        // P0: a proposal must never take over the editor. Refresh the compact
        // changes-ready count/top-bar indicator and draw the REAL before/after
        // inline for the active file; the detailed overlay stays explicit.
        await Promise.all([
          usePatchStore.getState().refreshCount(),
          usePatchStore.getState().previewInline(response.data.patchId, true)
        ])
      }
    } catch (caught) {
      set({ busy: false, error: opError('run', { code: 'E-AI-RUN', message: caught instanceof Error ? caught.message : String(caught) }) })
    }
  },

  cancel: () => {
    preparing += 1
    set({ action: null, request: null, bundle: null, reviewOpen: false, busy: false, error: null, selection: null })
  },

  dismiss: () => set({ action: null, request: null, bundle: null, reviewOpen: false, busy: false, result: null, error: null, selection: null }),

  resetForWorkspace: () => {
    preparing += 1
    set({ action: null, request: null, bundle: null, reviewOpen: false, busy: false, result: null, error: null, selection: null })
  }
}))
