import { CallHierarchy } from './CallHierarchy'
import { AndroidPackageView } from './AndroidPackageView'
import { registerRefactors } from './editor-refactor'
import { ProjectRepair } from './ProjectRepair'
import { WorkspaceStart } from './WorkspaceTools'
/**
 * CodeEditorHost — the real editor surface (PRDIDE PHASE 3).
 *
 * One Monaco instance, one model per open tab. Editing in place is real:
 * Ctrl+S writes through the codefs surface with the last-saved hash as the
 * conflict guard, so an external change between read and write can never be
 * silently overwritten — the user explicitly chooses "reload from disk" or
 * "overwrite mine" (PRDIDE §7.3/§7.9).
 *
 * The editor chunk is code-split: Monaco loads on the first tab open, never
 * for the rest of the app (§15-D1).
 */

import { languageIdForPath as tabLanguage } from './editor-language'
import { bindEditorCurrent, EditorCurrent } from './EditorCurrent'
import { FileText, LoaderCircle, Lock, Pin, PinOff, RefreshCw, Save, ShieldAlert, SplitSquareHorizontal, SplitSquareVertical, Wand2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type * as MonacoNamespace from 'monaco-editor'
import type { IdeRenamePreview, ProjectRefactorInput } from '@openassist/shared-contracts'
import { applyExtensionDocumentEdit, applyExtensionDocumentBatch } from './extension-document-edits'
import { FLUSH_EXTENSION_EDITOR, useExtensionsStore } from './extensions-store'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import { useDialogFocus } from '../useDialogFocus'
import { createPortal } from 'react-dom'
import { ProjectRefactorMenu } from './ProjectRefactorMenu'
import { RenameReview } from './RenameReview'
import { loadMonaco, type MonacoApi } from './monaco-setup'
import { registerLspProviders } from './lsp-monaco'
import { registerInlineCompletionProvider } from './inline-completion'
import { relatedExports } from './related-exports'
import { normalizePath, samePath } from './code-breakpoints'
import { isSecretPath } from './editor-language'
import { detectLanguageFromContent } from './detect-content-language'
import { configDirectories, resolveIndentation } from './editorconfig'
import { parseVscodeSettings, type VscodeEditorOverrides } from './vscode-settings'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { registerCodeSaveAll } from '../window-close-bridge'
import { useDebugStore } from './debug-store'
import { useAIDockStore } from './ai-store'
import { useLintStore } from './lint-store'
import { lintEditorModel } from './lint-editor-model'
import { CodeBreadcrumbs } from './CodeBreadcrumbs'
import { CodeContextMenu, type CodeMenuItem } from './CodeContextMenu'
import { CodeInlineAIPreview } from './CodeInlineAIPreview'
import { useEditorDraft } from './editor-draft'
import { WpfLayout } from './WpfLayout'
import { NotebookPreview } from './NotebookPreview'
import { AndroidLayout, isAndroidLayout } from './AndroidLayout'
import { AllocationView } from './AllocationView'
import { CompiledControls } from './CompiledControls'
import { CounterView } from './CounterView'
import { ProfileView } from './ProfileView'
import { ResourceLayout } from './ResourceLayout'
import { WinFormsLayout } from './WinFormsLayout'
import { NewFileBuffer } from './NewFileBuffer'
import { usePatchStore } from './patch-store'
import { CodeInlineEditMenu } from './CodeInlineEditMenu'
import { CodeSplitPane, TAB_MIME } from './CodeSplitPane'
import { mruSelect } from './tab-operations'
import type { InlineEditSelection } from './inline-edit'
import { baseName } from './base-name'
import { formatBytes } from '../components/format-bytes'
import { createEditorSaver } from './editor-save'
import { focusedEditorPath, runEditorFile, sameWorkspace } from './run-editor-file'
import { registerEditorBufferReader } from './editor-buffers'
import { formatEditorModel } from './format-editor-model'
import { createDocumentSync } from './document-sync'

type LocalizedText = Record<keyof typeof en, string>

export function CodeEditorHost({ text }: { text: LocalizedText }): React.JSX.Element {
  const newPath = useEditorDraft(state => state.newPath)
  const newDraft = useEditorDraft(state => state.current?.file)
  const newFile = usePatchStore(state => state.inlineFiles.find(file => file.change === 'create' && file.path === newPath))
  const pendingPatch = usePatchStore(state => state.inlinePatchId)
  const reviewFiles = usePatchStore(state => state.inlineFiles)
  const showNew = !!newPath && (newDraft?.path === newPath || !!newFile)
  const workspace = useCodeStore((state) => state.workspace)
  const openTabs = useCodeStore((state) => state.openTabs)
  const activeTab = useCodeStore((state) => state.activeTab)
  const fileCache = useCodeStore((state) => state.fileCache)
  const fileErrors = useCodeStore((state) => state.fileErrors)
  const retryFile = useCodeStore((state) => state.retryFile)
  const dirty = useCodeStore((state) => state.dirty)
  const conflictPath = useCodeStore((state) => state.conflictPath)
  const setActiveTab = useCodeStore((state) => state.setActiveTab)
  const closeTab = useCodeStore((state) => state.closeTab)
  const reloadFile = useCodeStore((state) => state.reloadFile)
  const markDirty = useCodeStore((state) => state.markDirty)
  const clearDirty = useCodeStore((state) => state.clearDirty)
  const saveFile = useCodeStore((state) => state.saveFile)
  const resolveConflict = useCodeStore((state) => state.resolveConflict)
  const dismissConflict = useCodeStore((state) => state.dismissConflict)
  const pendingReveal = useCodeStore((state) => state.pendingReveal)
  const clearReveal = useCodeStore((state) => state.clearReveal)
  const saveNonce = useCodeStore((state) => state.saveNonce)
  const runFileNonce = useCodeStore((state) => state.runFileNonce)
  const handledRunNonce = useRef(runFileNonce)
  const runFileBusy = useRef(false)
  const runFileError = useCodeStore((state) => state.runFileError)
  const setRunFileError = useCodeStore((state) => state.setRunFileError)
  const activeLanguageId = useCodeStore((state) => state.activeLanguage)
  const closeActiveNonce = useCodeStore((state) => state.closeActiveNonce)
  const toggleBreakpointNonce = useCodeStore((state) => state.toggleBreakpointNonce)
  // Tab operations (FR-CODE-014): pinned prefix, MRU order, and the bulk/close/pin
  // actions. The store keeps openTabs already ordered pinned-first and never lets
  // a bulk close discard a pinned or dirty tab (§7.9).
  const pinnedTabs = useCodeStore((state) => state.pinnedTabs)
  const mruOrder = useCodeStore((state) => state.mruOrder)
  const togglePinTab = useCodeStore((state) => state.togglePinTab)
  const reorderTab = useCodeStore((state) => state.reorderTab)
  const closeOtherTabs = useCodeStore((state) => state.closeOtherTabs)
  const closeTabsToRight = useCodeStore((state) => state.closeTabsToRight)
  const closeAllTabs = useCodeStore((state) => state.closeAllTabs)
  // Editor splits (FR-CODE-015): the secondary group is a second view over a
  // subset of the open tabs (split ⊆ openTabs), so it borrows this host's
  // Monaco models rather than owning any. focusedGroup routes a global save.
  const split = useCodeStore((state) => state.split)
  const focusedGroup = useCodeStore((state) => state.focusedGroup)
  const splitActiveTab = useCodeStore((state) => state.splitActiveTab)
  const setFocusedGroup = useCodeStore((state) => state.setFocusedGroup)
  const shellTheme = useShellStore((state) => state.theme)
  // Editor preferences drive Monaco LIVE (FR-CODE-066). The whole group is one
  // subscription; the apply-effect below diffs nothing — Monaco ignores no-ops.
  const editorSettings = useCodeSettings((state) => state.settings.editor)
  const editorSettingsRef = useRef(editorSettings)
  editorSettingsRef.current = editorSettings
  const editorConfigRef = useRef(new Map<string,string>())
  // Bounded `.vscode/settings.json` editor subset. Unknown keys are ignored and
  // never rewritten; these values override user editor settings for this folder.
  const [vscodeSettings, setVscodeSettings] = useState<VscodeEditorOverrides>({})
  const vscodeSettingsRef = useRef<VscodeEditorOverrides>({})
  vscodeSettingsRef.current = vscodeSettings
  const treeVersion = useCodeStore((state) => state.treeVersion)
  // Debug gutter (PRDIDE run/debug): the breakpoint map and live sessions are
  // shared with the Debug view via useDebugStore. Breakpoints render as glyph
  // decorations per-model; the top frame of a stopped session highlights its line.
  const breakpoints = useDebugStore((state) => state.breakpoints)
  const debugSessions = useDebugStore((state) => state.sessions)

  const [formPreview, setFormPreview] = useState<string | null>(null)
  const [api, setApi] = useState<MonacoApi | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  /**
   * LANG-006 rename flow: the server computes a plan from DISK, the user reviews it, and
   * apply re-verifies every base hash. A dirty buffer is refused before applying, so
   * unsaved edits can never be silently overwritten.
   */
  const projectActions = {
    move: text.projectRefactorMove,
    extractFunction: text.projectRefactorFunction,
    extractConstant: text.projectRefactorConstant,
    fixImports: text.projectRefactorImports
  }
  const [rename, setRename] = useState<null | {
    path: string
    line: number
    character: number
    sessionId: string | null
    name: string
    from: string
    project?: Omit<ProjectRefactorInput, "path" | "value">
    plan: IdeRenamePreview | null
    busy: boolean
    error: string | null
  }>(null)
  const [undo, setUndo] = useState<null | {
    id: string
    files: string[]
    created: string[]
    project: boolean
    root: string
    busy: boolean
    error?: string
  }>(null)
  const operation = rename?.project ? projectActions[rename.project.action] : undefined
  const importOnly = rename?.project?.action === 'fixImports'
  const moving = rename?.project?.action === 'move'
  const undoId = undo?.id
  useEffect(() => {
    if (!undoId) return
    const timer = window.setTimeout(() => setUndo(null), 600_000)
    return () => window.clearTimeout(timer)
  }, [undoId])
  const workspaceRevision = useCodeStore(state => state.workspaceRevision)
  useEffect(() => { setUndo(null); setRename(null) }, [workspaceRevision, workspace?.path])
  const renameDialogRef = useRef<HTMLDivElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  useDialogFocus(rename !== null, () => { if (!rename?.busy) setRename(null) }, renameDialogRef)
  const editingName = rename?.plan === null && !rename.busy
  useEffect(() => {
    if (editingName) renameInput.current?.focus()
  }, [editingName])
  const [lineCounts, setLineCounts] = useState<Readonly<Record<string, number>>>({})
  const [pendingClose, setPendingClose] = useState<string | null>(null)
  // The close-dirty and save-conflict confirms are modal — give them real focus
  // behaviour (focus in, Tab trap, Escape cancels, focus restored on close).
  const closeDirtyDialogRef = useRef<HTMLDivElement>(null)
  const conflictDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(pendingClose !== null, () => setPendingClose(null), closeDirtyDialogRef)
  useDialogFocus(conflictPath !== null, dismissConflict, conflictDialogRef)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [replaying,setReplaying]=useState(false)
  const [replayNotice,setReplayNotice]=useState<{path:string;message:string}|null>(null)
  async function replayFrame(){
    if(!activeTab)return
    setReplaying(true)
    setReplayNotice(null)
    try{
      const result=await window.desktopApi.codefs.openCapture!({path:activeTab},true)
      setReplayNotice({path:activeTab,message:result.ok?'GPU replay completed · 1 pass':result.error.message})
    }catch{setReplayNotice({path:activeTab,message:'Could not run RenderDoc.'})}
    finally{setReplaying(false)}
  }
  const [editorReady, setEditorReady] = useState(false)
  const [boundDocument, setBoundDocument] = useState<string | null>(null)
  // Bumped whenever the shared model registry changes, so the split pane
  // re-binds its editor to a model this host may have just created.
  const [registryNonce, setRegistryNonce] = useState(0)
  const [inlineEdit, setInlineEdit] = useState<InlineEditSelection | null>(null)
  // FR-CODE-014 UI state: the tab right-click menu, the current drag-over target,
  // and the Ctrl+Tab recent-editor switcher (a frozen snapshot + a signed step).
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; path: string } | null>(null)
  const [dragOverTab, setDragOverTab] = useState<string | null>(null)
  const [switcher, setSwitcher] = useState<{ snapshot: readonly string[]; steps: number } | null>(null)
  const pinnedSet = useMemo(() => new Set(pinnedTabs), [pinnedTabs])

  const containerRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<MonacoNamespace.editor.IStandaloneCodeEditor | null>(null)
  const secondaryEditorRef = useRef<MonacoNamespace.editor.IStandaloneCodeEditor | null>(null)
  const inlineCompletionDisposable = useRef<{ dispose(): void } | null>(null)
  // The saved baseline is immutable. A tab switch should not materialize
  // the full text of every other Monaco document.
  const syncedModels = useRef(new WeakMap<MonacoNamespace.editor.ITextModel, string>())
  const modelsRef = useRef(new Map<string, MonacoNamespace.editor.ITextModel>())
  const scheduleLspChangeRef = useRef((_path: string): void => undefined)
  useEffect(() => registerEditorBufferReader((root, path) => {
    if (root !== useCodeStore.getState().workspace?.path || isSecretPath(path)) return undefined
    const model = modelsRef.current.get(path)
    return model === undefined || model.isDisposed() ? undefined : model.getValue()
  }), [])
  const extensionHosts = useExtensionsStore(state => state.hosts)
  // Breakpoint/stop decoration ids per model path, so each delta replaces only
  // the decorations this host owns (never the diagnostics' own decorations).
  const decorationsRef = useRef(new Map<string, string[]>())
  const suppressChangeRef = useRef(false)
  const activeTabRef = useRef<string | null>(null)
  activeTabRef.current = activeTab
  // Typing changes `dirty`; reading it through a ref keeps the model-sync
  // effect from re-running (and scanning every open model) on each keystroke.
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const documentTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const publishModel = useCallback((path: string, kind: 'changed' | 'saved' | 'closed', model: MonacoNamespace.editor.ITextModel): void => {
    const root = useCodeStore.getState().workspace?.path
    if (root === undefined || isSecretPath(path)) return
    const text = kind === 'closed' ? '' : model.getValue()
    if (text.length > 1_048_576) return
    void window.desktopApi.extensions.publishDocument({ root, path, kind,
      selections: [],
      document: kind === 'closed' ? null : { text, languageId: model.getLanguageId(), version: model.getVersionId(), isDirty: useCodeStore.getState().dirty[path] === true }
    }).catch(() => undefined)
  }, [])
  const publishSelection = useCallback((): void => {
    const editor = editorRef.current
    const model = editor?.getModel()
    const state = useCodeStore.getState()
    const path = [...modelsRef.current].find(([, candidate]) => candidate === model)?.[0]
    if (editor === null || model === null || model === undefined || path === undefined || state.workspace === null) return
    const unavailable = isSecretPath(path) || model.getValueLength() > 1_048_576
    const text = unavailable ? '' : model.getValue()
    void window.desktopApi.extensions.publishDocument({ root: state.workspace.path, path, kind: 'selected',
      document: unavailable ? null : { text, languageId: model.getLanguageId(), version: model.getVersionId(), isDirty: state.dirty[path] === true },
      selections: unavailable ? [] : (editor.getSelections() ?? []).slice(0, 100).map(selection => ({
        anchor: { line: selection.selectionStartLineNumber - 1, character: selection.selectionStartColumn - 1 },
        active: { line: selection.positionLineNumber - 1, character: selection.positionColumn - 1 }
      }))
    }).catch(() => undefined)
  }, [])
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A command immediately after typing must observe the new document and
  // selection even if the normal 60 ms typing debounce has not fired yet.
  useEffect(() => {
    const flush = (): void => {
      for (const [path, timer] of documentTimers.current) {
        clearTimeout(timer)
        documentTimers.current.delete(path)
        const model = modelsRef.current.get(path)
        if (model && !model.isDisposed()) publishModel(path, 'changed', model)
      }
      if (selectionTimer.current !== null) {
        clearTimeout(selectionTimer.current)
        selectionTimer.current = null
        publishSelection()
      }
    }
    window.addEventListener(FLUSH_EXTENSION_EDITOR, flush)
    return () => window.removeEventListener(FLUSH_EXTENSION_EDITOR, flush)
  }, [publishModel, publishSelection])
  useEffect(() => {
    const timer = setTimeout(publishSelection, 0)
    return () => clearTimeout(timer)
  }, [extensionHosts, activeTab, publishSelection])
  useEffect(() => {
    const onSaved = (event: Event): void => {
      const detail = (event as CustomEvent<{ root: string; path: string }>).detail
      if (detail?.root !== useCodeStore.getState().workspace?.path) return
      const model = modelsRef.current.get(detail.path)
      if (model !== undefined && !model.isDisposed()) publishModel(detail.path, 'saved', model)
    }
    window.addEventListener('openassist:document-saved', onSaved)
    return () => window.removeEventListener('openassist:document-saved', onSaved)
  }, [publishModel])
  useEffect(() => {
    return window.desktopApi.extensions.onDocumentRequest(async (request) => {
      let document = null
      let error: string | null = null
      try {
      if (request.edit !== null || request.save !== null || request.batch !== null) {
        const trust = await window.desktopApi.workspace.trustGet()
        if (!trust.ok || trust.data.trust !== 'trusted') throw new Error('The workspace is not trusted for edits.')
      }
      if (request.root !== useCodeStore.getState().workspace?.path) error = 'The workspace changed.'
      else if (isSecretPath(request.path)) error = 'Sensitive files are not exposed through the editor document bridge.'
      else {
        const model = modelsRef.current.get(request.path)
        if (request.batch !== null) {
          if (Date.now() >= request.expiresAt) throw new Error('The edit request expired.')
          const entries = request.batch.map(entry => {
            if (isSecretPath(entry.path)) throw new Error('Sensitive files cannot be edited by extensions.')
            const target = modelsRef.current.get(entry.path)
            if (target === undefined || target.isDisposed()) throw new Error('All edited documents must be open.')
            return { model: target, edit: entry.edit }
          })
          applyExtensionDocumentBatch(entries)
          for (const entry of request.batch) markDirty(entry.path)
          dirtyRef.current = useCodeStore.getState().dirty
        }
        if (request.save !== null) {
          if (Date.now() >= request.expiresAt) throw new Error('The save request expired.')
          if (model === undefined || model.isDisposed()) throw new Error('Saving requires an open editor document.')
          if (model.getVersionId() !== request.save.expectedVersion || model.getValue() !== request.save.expectedText) throw new Error('The document changed; read it again before saving.')
          if (useCodeStore.getState().dirty[request.path] === true) {
            const outcome = await useCodeStore.getState().saveFile(request.path, request.save.expectedText)
            if (outcome !== 'saved') throw new Error(outcome === 'conflict' ? 'The file changed on disk; resolve the conflict before saving.' : 'The document could not be saved.')
          }
          if (request.root !== useCodeStore.getState().workspace?.path || model.isDisposed()) throw new Error('The document closed while saving.')
          if (model.getVersionId() !== request.save.expectedVersion) throw new Error('The document changed while saving; newer changes remain unsaved.')
          dirtyRef.current = useCodeStore.getState().dirty
        }
        if (request.edit !== null) {
          if (Date.now() >= request.expiresAt) throw new Error('The edit request expired.')
          if (model === undefined || model.isDisposed()) throw new Error('Edits require an open editor document.')
          applyExtensionDocumentEdit(model, request.edit)
          markDirty(request.path)
          dirtyRef.current = { ...dirtyRef.current, [request.path]: true }
        }
        if (model !== undefined && !model.isDisposed()) {
          const text = model.getValue()
          if (text.length > 1_048_576) error = 'The editor document exceeds 1 MB.'
          else {
            const editors = [editorRef.current, secondaryEditorRef.current].filter(editor => editor?.getModel() === model)
            const editor = editors.find(candidate => candidate?.hasTextFocus()) ?? editors[0]
            const selections = editor?.getSelections()?.slice(0,100).map(selection => ({
              anchor: { line: selection.selectionStartLineNumber - 1, character: selection.selectionStartColumn - 1 },
              active: { line: selection.positionLineNumber - 1, character: selection.positionColumn - 1 }
            }))
            document = { text, languageId: model.getLanguageId(), version: model.getVersionId(), isDirty: dirtyRef.current[request.path] === true, selections }
          }
        }
      }
      } catch (failure) { error = failure instanceof Error ? failure.message : 'The document request failed.' }
      void window.desktopApi.extensions.respondDocument({ requestId: request.requestId, document, error }).catch(() => undefined)
    })
  }, [])
  // Kept current so the window-level Ctrl+Tab handler (a stable listener) always
  // reads the live tab order without re-registering on every tab change.
  const dragTabRef = useRef<string | null>(null)
  const openTabsRef = useRef(openTabs)
  openTabsRef.current = openTabs
  const mruOrderRef = useRef(mruOrder)
  mruOrderRef.current = mruOrder
  // Kept current so the Monaco inline-edit action (a stable closure) always opens
  // the menu with the latest React setter.
  const openInlineEditRef = useRef<(selection: InlineEditSelection) => void>(() => undefined)
  openInlineEditRef.current = setInlineEdit

  // Monaco loads lazily, on the first tab open.
  useEffect(() => {
    if (api !== null || loadFailed || (openTabs.length === 0 && !showNew)) return
    let cancelled = false
    void loadMonaco()
      .then((loaded) => {
        if (!cancelled) setApi(loaded)
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [api, loadFailed, openTabs.length, showNew])

  const [queueSave] = useState(createEditorSaver)
  const saveModel = useCallback((path: string, model: MonacoNamespace.editor.ITextModel) => {
    const initial = useCodeStore.getState()
    return queueSave(model, () => modelsRef.current.get(path) === model &&
      sameWorkspace(initial, useCodeStore.getState()), value => saveFile(path, value))
  }, [queueSave, saveFile])
  const saveMessage = useRef(0)
  const savePath = useCallback(async (path: string): Promise<void> => {
    const state = useCodeStore.getState()
    if (state.dirty[path] !== true) return
    const model = modelsRef.current.get(path)
    if (model === undefined) return
    const request = ++saveMessage.current
    setSaveState('saving')
    const outcome = await saveModel(path, model)
    if (request !== saveMessage.current) return
    const clean = outcome === 'saved' && !useCodeStore.getState().dirty[path] &&
      modelsRef.current.get(path) === model && sameWorkspace(state, useCodeStore.getState())
    setSaveState(clean ? 'saved' : 'idle')
    if (clean) window.setTimeout(() => {
      if (request === saveMessage.current) setSaveState('idle')
    }, 1_600)
  }, [saveModel])

  const saveActive = useCallback(async (): Promise<void> => {
    const state = useCodeStore.getState()
    const path = state.focusedGroup === 'secondary' ? state.split?.activeTab ?? null : state.activeTab
    if (path !== null) await savePath(path)
  }, [savePath])

  // Native window close / quit: save every dirty buffer that still has a live
  // model. A failure is reported with its path so the window stays open instead
  // of losing bytes.
  useEffect(() => {
    const saveAll = async (): Promise<{ saved: string[]; failed: Array<{ path: string; message: string }> }> => {
      const saved: string[] = []
      const failed: Array<{ path: string; message: string }> = []
      for (const [path, model] of [...modelsRef.current.entries()]) {
        if (useCodeStore.getState().dirty[path] !== true) continue
        const outcome = await saveModel(path, model)
        if (outcome === 'saved' && !useCodeStore.getState().dirty[path]) {
          saved.push(path)
        } else {
          failed.push({
            path,
            message: outcome === 'conflict'
              ? 'The file changed on disk; resolve the conflict before closing.'
              : 'The file could not be saved.'
          })
        }
      }
      for (const path of Object.keys(useCodeStore.getState().dirty)) {
        if (!failed.some(item => item.path === path)) {
          failed.push({ path, message: modelsRef.current.has(path) ? 'The file changed while saving. Save again before closing.' : 'The editor buffer is no longer available.' })
        }
      }
      return { saved, failed }
    }
    registerCodeSaveAll(saveAll)
    return () => registerCodeSaveAll(null)
  }, [saveModel])

  /**
   * Priority B: format the ACTIVE buffer with a real formatter. The current (possibly
   * unsaved) text is sent; the result is applied as one undoable edit, so formatting
   * never silently writes to disk. Errors surface in the editor banner with the
   * formatter's own reason (or its install hint when it is missing).
   */
  const formatActive = useCallback(async (group = useCodeStore.getState().focusedGroup): Promise<void> => {
    if (api === null) return
    const selectedRef = group === 'secondary' ? secondaryEditorRef : editorRef
    const editor = selectedRef.current
    const model = editor?.getModel() ?? null
    const state = useCodeStore.getState()
    const path = group === 'secondary' ? state.split?.activeTab ?? null : state.activeTab
    if (editor === null || model === null || path === null) return
    if (modelsRef.current.get(path) !== model) return
    if (isSecretPath(path) || state.fileCache[path]?.secretGuarded) {
      state.setRunFileError('Sensitive files cannot be sent to an external formatter.')
      return
    }
    const isCurrent = () => sameWorkspace(state, useCodeStore.getState()) &&
      selectedRef.current === editor && editor.getModel() === model && modelsRef.current.get(path) === model
    const error = await formatEditorModel({
      model, isCurrent,
      format: content => window.desktopApi.formatting.document({ path, content }),
      apply: content => {
        editor.pushUndoStop()
        editor.executeEdits('format', [{ range: model.getFullModelRange(), text: content }])
        editor.pushUndoStop()
      }
    })
    if (isCurrent()) useCodeStore.getState().setRunFileError(error)
  }, [api])

  /**
   * Session 14: lint the ACTIVE buffer with the project's real ESLint. A superseded run
   * is cancelled and sequence-guarded, so stale results can never overwrite newer ones.
   * Findings land in the Problems panel; failures surface in the editor banner.
   */
  const lintActive = useCallback(async (group = useCodeStore.getState().focusedGroup): Promise<void> => {
    if (api === null) return
    const editor = (group === 'secondary' ? secondaryEditorRef : editorRef).current
    const model = editor?.getModel() ?? null
    const state = useCodeStore.getState()
    const path = group === 'secondary' ? state.split?.activeTab ?? null : state.activeTab
    if (editor === null || model === null || path === null) return
    if (modelsRef.current.get(path) !== model) return
    if (isSecretPath(path) || state.fileCache[path]?.secretGuarded) {
      state.setRunFileError('Sensitive files cannot be sent to an external linter.')
      return
    }
    const result = await lintEditorModel({
      path, model,
      isCurrent: () => sameWorkspace(state, useCodeStore.getState()) && modelsRef.current.get(path) === model,
      cancel: () => window.desktopApi.linting.cancel({ path }),
      lint: content => window.desktopApi.linting.file({ path, content })
    })
    if (result.applied) useCodeStore.getState().setRunFileError(result.error)
  }, [api])

  useEffect(() => {
    useLintStore.getState().reset()
    return () => useLintStore.getState().reset()
  }, [workspace])

  // When the LAST tab closes, the editor surface (and its container DOM) is
  // conditionally unmounted. Dispose the instance and clear the ref so the next
  // tab creates a fresh editor in the new container; otherwise the create guard
  // short-circuits against a detached editor (reproduced by the 100-cycle soak).
  useEffect(() => {
    if (activeTab !== null) return
    for (const [path, model] of [...modelsRef.current]) {
      if (openTabs.includes(path)) continue
      clearTimeout(documentTimers.current.get(path))
      documentTimers.current.delete(path)
      publishModel(path, 'closed', model)
      useLintStore.getState().clear(path)
      modelsRef.current.delete(path)
      model.dispose()
    }
    const editor = editorRef.current
    if (editor === null) return
    editor.dispose()
    editorRef.current = null
    setEditorReady(false)
    setBoundDocument(null)
  }, [activeTab, openTabs, publishModel])

  // Editor created once, for the lifetime of the component while the surface
  // is mounted. Models detach/attach around tab churn without rebuilding it.
  useEffect(() => {
    if (api === null || containerRef.current === null || editorRef.current !== null) return
    // Seed from the current settings; the live-apply effect keeps them in sync.
    const initial = useCodeSettings.getState().settings.editor
    const editor = api.monaco.editor.create(containerRef.current, {
      automaticLayout: true,
      glyphMargin: true,
      fontSize: initial.fontSize,
      fontFamily: initial.fontFamily,
      fontLigatures: true,
      minimap: { enabled: initial.minimap, scale: 1, renderCharacters: false },
      lineNumbers: initial.lineNumbers ? 'on' : 'off',
      wordWrap: initial.wordWrap ? 'on' : 'off',
      cursorStyle: initial.cursorStyle,
      tabSize: initial.tabSize,
      insertSpaces: initial.insertSpaces,
      renderWhitespace: 'selection',
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      bracketPairColorization: { enabled: true },
      padding: { top: 8 },
      theme: api.themeForShell(shellTheme)
    })
    editor.addCommand(api.monaco.KeyMod.CtrlCmd | api.monaco.KeyCode.KeyS, () => {
      void saveActive()
    })
    // Contributed language activation can retag a model after it was attached;
    // the status strip must show the real Monaco language id, not the stale one.
    editor.onDidChangeModelLanguage(() => {
      const model = editor.getModel()
      if (model !== null && activeTabRef.current !== null) {
        useCodeStore.getState().setActiveLanguage(model.getLanguageId())
      }
    })
    // Publish the live selection so the AI dock's @selection chip is real.
    const updateEditorSelection = (): void => {
      if (useCodeStore.getState().focusedGroup !== 'primary') return
      if (selectionTimer.current !== null) clearTimeout(selectionTimer.current)
      selectionTimer.current = setTimeout(() => {
        selectionTimer.current = null
        publishSelection()
      }, 60)
      const selection = editor.getSelection()
      const model = editor.getModel()
      const path = activeTabRef.current
      useCodeStore.getState().setActiveLanguage(model?.getLanguageId() ?? null)
      // The cursor position is ALWAYS published (even with an empty selection) —
      // the status bar's Ln/Col is live truth, not a selection byproduct.
      const position = selection !== null ? selection.getPosition() : null
      useCodeStore.getState().setCursorPosition(
        position === null ? null : { lineNumber: position.lineNumber, column: position.column }
      )
      if (selection === null || model === null || path === null || selection.isEmpty()) {
        useCodeStore.getState().setEditorSelection(null)
        return
      }
      const selected = model.getValueInRange(selection)
      useCodeStore.getState().setEditorSelection({
        path,
        text: selected,
        lineCount: selected.split('\n').length,
        startLine: selection.startLineNumber,
        endLine: selection.endLineNumber
      })
    }
    editor.onDidChangeCursorSelection(updateEditorSelection)
    editor.onDidFocusEditorWidget(() => {
      useCodeStore.getState().setFocusedGroup('primary')
      updateEditorSelection()
    })
    bindEditorCurrent(editor, containerRef.current)
    editorRef.current = editor
    // AI10: ghost-text suggestions remain explicitly opt-in.
    inlineCompletionDisposable.current = registerInlineCompletionProvider(api.monaco, {
      enabled: () => useCodeSettings.getState().settings.ai.inlineSuggestions,
      eligible: model => {
        const state = useCodeStore.getState()
        const path = state.openTabs.find(path => modelsRef.current.get(path) === model)
        return !!path && !isSecretPath(path) && state.fileCache[path]?.secretGuarded === false
      },
      symbols: (model, prefix) => {
        if (!useCodeSettings.getState().settings.ai.relatedSuggestions) return []
        const state = useCodeStore.getState()
        const path = state.openTabs.find(path => modelsRef.current.get(path) === model)
        if (!path) return []
        const files = new Map<string, () => string>()
        for (const other of state.openTabs) {
          const tab = modelsRef.current.get(other)
          if (!tab || tab === model || tab.isDisposed() || tab.getValueLength() > 256_000 || isSecretPath(other) ||
            state.fileCache[other]?.secretGuarded !== false || !/\.[cm]?[jt]sx?$/i.test(other) || /(^|[\\/])\.|secret|credential|password/i.test(other)) continue
          files.set(other.replaceAll('\\', '/'), () => tab.getValue())
        }
        return relatedExports(path, prefix, files)
      },
      modelRef: () => {
        const configured = useCodeSettings.getState().settings.ai.defaultModelRef
        return configured ?? useAIDockStore.getState().modelRef
      },
      reasoning: () => {
        const configured = useCodeSettings.getState().settings.ai.defaultModelRef
        const dock = useAIDockStore.getState()
        return configured === null || configured === dock.modelRef ? dock.reasoning : { mode: 'providerDefault' }
      }
    })
    setEditorReady(true)
  }, [api, saveActive, shellTheme, activeTab])

  // The ghost-text provider lives as long as the host does.
  useEffect(() => {
    return () => {
      inlineCompletionDisposable.current?.dispose()
      inlineCompletionDisposable.current = null
    }
  }, [])

  // Shell theme → editor theme.
  useEffect(() => {
    if (api === null) return
    api.monaco.editor.setTheme(api.themeForShell(shellTheme))
  }, [api, shellTheme])

  // Inline editing (FR-CODE-047): Ctrl+I — and a right-click "Edit with AI" entry
  // — hand the current selection to the agent menu. Registered as a real Monaco
  // action so both the keybinding and the context menu share one gate
  // (editorHasSelection), and disposed/re-registered if the label's locale changes.
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    if (editor === null) return
    const action = editor.addAction({
      id: 'openassist.inlineEdit',
      label: text.codeInlineEditTitle,
      keybindings: [api.monaco.KeyMod.CtrlCmd | api.monaco.KeyCode.KeyI],
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.5,
      precondition: 'editorHasSelection',
      run: (ed) => {
        const selection = ed.getSelection()
        const model = ed.getModel()
        const path = activeTabRef.current
        if (selection === null || model === null || path === null || selection.isEmpty()) return
        openInlineEditRef.current({
          file: path,
          startLine: selection.startLineNumber,
          endLine: selection.endLineNumber,
          text: model.getValueInRange(selection)
        })
      }
    })
    return () => action.dispose()
  }, [api, editorReady, text.codeInlineEditTitle])

  // Priority B: Format Document (Shift+Alt+F) as a real Monaco action, sharing the
  // same implementation as the toolbar button and the context menu.
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    if (editor === null) return
    const action = editor.addAction({
      id: 'openassist.formatDocument',
      label: text.codeFormatDocument,
      keybindings: [api.monaco.KeyMod.Shift | api.monaco.KeyMod.Alt | api.monaco.KeyCode.KeyF],
      contextMenuGroupId: 'modification',
      contextMenuOrder: 1,
      run: () => {
        void formatActive('primary')
      }
    })
    return () => action.dispose()
  }, [api, editorReady, text, formatActive])

  const prepareRename = async (): Promise<void> => {
    const current = rename
    if (current === null || current.busy) return
    if (!current.project && current.sessionId === null) return
    if (current.project && useCodeStore.getState().dirty[current.path]) {
      setRename({...current, error: text.projectRefactorSave})
      return
    }
    setRename({ ...current, busy: true, error: null })
    try {
      const result = current.project
        ? await window.desktopApi.ide.projectRefactor({ ...current.project, path: current.path, value: current.name.trim() })
        : await window.desktopApi.ide.prepareRename({
        sessionId: current.sessionId!,
        line: current.line,
        character: current.character,
        newName: current.name.trim()
      })
      if (workspaceRevision !== useCodeStore.getState().workspaceRevision) return
      if (!result.ok) {
        setRename({ ...current, plan: null, busy: false, error: `${result.error.code}: ${result.error.message}` })
        return
      }
      setRename({ ...current, busy: false, plan: result.data })
    } catch (caught) {
      if (workspaceRevision !== useCodeStore.getState().workspaceRevision) return
      setRename({ ...current, plan: null, busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  }

  const reloadAffectedTabs = async (paths: string[], root: string): Promise<void> => {
    const affected = new Set(paths)
    for (const path of useCodeStore.getState().openTabs) {
      const current = useCodeStore.getState()
      if (current.workspace?.path !== root) return
      if (affected.has(path)) await current.reloadFile(path)
    }
  }

  const undoRename = async (): Promise<void> => {
    if (!undo || undo.busy || undo.root !== workspace?.path) return
    const { dirty } = useCodeStore.getState()
    const blocked = undo.files.filter(path => dirty[path])
    if (blocked.length) {
      setUndo({ ...undo, error: text.codeRenameDirty.replace('{files}', blocked.join(', ')) })
      return
    }
    setUndo({ ...undo, busy: true })
    try {
      const result = await window.desktopApi.ide.applyRename({ planId: undo.id })
      if (!result.ok) {
        useCodeStore.getState().setRunFileError(result.error.message)
        return
      }
      if (workspaceRevision !== useCodeStore.getState().workspaceRevision) return
      for (const path of undo.created) {
        const state = useCodeStore.getState()
        if (state.openTabs.includes(path) && !state.dirty[path]) state.closeTab(path)
      }
      await reloadAffectedTabs(result.data.filesChanged.filter(path => !undo.created.includes(path)), undo.root)
    } catch (caught) {
      useCodeStore.getState().setRunFileError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setUndo(previous => previous?.id === undo.id ? null : previous)
    }
  }

  const applyRename = async (): Promise<void> => {
    const current = rename
    if (current === null || current.busy || current.plan === null || current.plan.expiresAt <= Date.now()) return
    const dirty = useCodeStore.getState().dirty
    const affected = current.plan.files.filter((file) => dirty[file.path] === true)
    if (affected.length > 0) {
      setRename({ ...current, error: text.codeRenameDirty.replace('{files}', affected.map((file) => file.path).join(', ')) })
      return
    }
    setRename({ ...current, busy: true, error: null })
    try {
      const result = await window.desktopApi.ide.applyRename({ planId: current.plan.planId })
      if (workspaceRevision !== useCodeStore.getState().workspaceRevision) return
      if (!result.ok) {
        setRename({ ...current, busy: false, error: `${result.error.code}: ${result.error.message}` })
        return
      }
      // Files changed on disk underneath the models: reload each one (all clean — a dirty
      // tab was refused above), so the editor shows the renamed code.
      setRename(null)
      if (!workspace || workspace.path !== useCodeStore.getState().workspace?.path) return
      const { filesChanged, undoPlanId } = result.data
      const created = current.plan.files.filter(file => file.created).map(file => file.path)
      if (undoPlanId) setUndo({ id: undoPlanId, files: filesChanged, created, project: !!current.project, root: workspace.path, busy: false })
      await reloadAffectedTabs(filesChanged, workspace.path)
      if (current.project?.action === 'move' && workspaceRevision === useCodeStore.getState().workspaceRevision) {
        await useCodeStore.getState().openFile(current.name.trim())
      }
    } catch (caught) {
      if (workspaceRevision !== useCodeStore.getState().workspaceRevision) return
      setRename({ ...current, busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  }

  // Debugger keys, registered as Monaco editor actions so they're scoped to the
  // editor: F5 can't collide with a browser reload, F9 reads the real cursor
  // line, and they route through the same debug-store helpers the palette and
  // Debug panel use (one start/step/stop path, RULE E). Re-registered only if a
  // label's locale changes; disposed on cleanup.
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    if (editor === null) return
    const { KeyCode, KeyMod } = api.monaco
    const debug = (): ReturnType<typeof useDebugStore.getState> => useDebugStore.getState()
    const cat = text.codeCmdCategoryDebug
    const actions = [
      ...(Object.keys(projectActions) as ProjectRefactorInput['action'][]).map((action, index) => editor.addAction({
        id: 'sxclaw.project.' + action,
        label: projectActions[action],
        precondition: '(editorLangId == typescript || editorLangId == javascript) && !editorReadonly',
        contextMenuGroupId: '2_project_refactor',
        contextMenuOrder: index,
        ...(action === 'move' ? {keybindings: [KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyM]} : {}),
        run: ed => {
          const path = activeTabRef.current
          const model = ed.getModel()
          const selection = ed.getSelection()
          if (!path || !model || !selection) return
          const state = useCodeStore.getState()
          if (action !== 'fixImports' && (selection.isEmpty() || !model.getValueInRange(selection).trim())) {
            state.setRunFileError(text.projectRefactorSelect)
            return
          }
          const entry = state.fileCache[path]
          if (!entry || entry.secretGuarded || state.dirty[path] ||
            entry.content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') !== model.getValue(api.monaco.editor.EndOfLinePreference.LF)) {
            state.setRunFileError(text.projectRefactorSave)
            return
          }
          // Compiler offsets refer to saved bytes decoded as UTF-16, including
          // BOM and original mixed line endings which Monaco can normalize.
          const lines = [entry.content.startsWith('\uFEFF') ? 1 : 0]
          for (let i = 0; i < entry.content.length; i++) if (entry.content[i] === '\n') lines.push(i + 1)
          const start = lines[selection.startLineNumber - 1]! + selection.startColumn - 1
          const end = lines[selection.endLineNumber - 1]! + selection.endColumn - 1
          setRename({
            path, line: selection.startLineNumber - 1, character: selection.startColumn - 1,
            project: {action, start, end, baseHash: entry.hash}, sessionId: null, name: '',
            from: action === 'move' ? path : '', plan: null, busy: false, error: null
          })
        }
      })),
      registerRefactors(editor, () => activeTabRef.current, message => useCodeStore.getState().setRunFileError(message),
        KeyMod.Shift | KeyMod.Alt | KeyCode.KeyO),
      editor.addAction({
        id: 'openassist.debug.toggleBreakpoint',
        label: `${cat}: ${text.codeCmdDebugToggleBreakpoint}`,
        keybindings: [KeyCode.F9],
        contextMenuGroupId: 'debug',
        contextMenuOrder: 1,
        run: (ed) => {
          const position = ed.getPosition()
          const path = activeTabRef.current
          if (position === null || path === null) return
          debug().toggleBreakpoint(path, position.lineNumber)
        }
      }),
      editor.addAction({
        id: 'openassist.debug.start',
        label: `${cat}: ${text.codeCmdDebugStart}`,
        keybindings: [KeyCode.F5],
        run: () => { void debug().startOrContinue(activeTabRef.current) }
      }),
      editor.addAction({
        id: 'openassist.debug.stop',
        label: `${cat}: ${text.codeCmdDebugStop}`,
        keybindings: [KeyMod.Shift | KeyCode.F5],
        run: () => { void debug().stopActive() }
      }),
      editor.addAction({
        id: 'openassist.debug.stepOver',
        label: `${cat}: ${text.codeCmdDebugStepOver}`,
        keybindings: [KeyCode.F10],
        run: () => { void debug().step('step-over') }
      }),
      editor.addAction({
        id: 'openassist.debug.stepInto',
        label: `${cat}: ${text.codeCmdDebugStepInto}`,
        keybindings: [KeyCode.F11],
        run: () => { void debug().step('step-in') }
      }),
      editor.addAction({
        id: 'openassist.rename.symbol',
        label: text.codeCmdRenameSymbol,
        keybindings: [KeyCode.F2],
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 1,
        run: (ed) => {
          const position = ed.getPosition()
          const path = activeTabRef.current
          if (position === null || path === null) return
          const sessionId = lspSessionsRef.current.get(path) ?? null
          setRename({
            path,
            line: position.lineNumber - 1,
            character: position.column - 1,
            sessionId,
            name: '',
            from: ed.getModel()?.getWordAtPosition(position)?.word ?? '',
            plan: null,
            busy: false,
            error: sessionId === null ? text.codeRenameNeedsSession : null
          })
        }
      }),
      editor.addAction({
        id: 'openassist.debug.stepOut',
        label: `${cat}: ${text.codeCmdDebugStepOut}`,
        keybindings: [KeyMod.Shift | KeyCode.F11],
        run: () => { void debug().step('step-out') }
      })
    ]
    return () => { for (const action of actions) action.dispose() }
  }, [
    api, editorReady,
    text.projectRefactorMove, text.projectRefactorFunction, text.projectRefactorConstant, text.projectRefactorImports, text.projectRefactorSave, text.projectRefactorSelect,
    text.codeCmdCategoryDebug, text.codeCmdRenameSymbol, text.codeRenameNeedsSession,
    text.codeCmdDebugToggleBreakpoint, text.codeCmdDebugStart,
    text.codeCmdDebugStop, text.codeCmdDebugStepOver, text.codeCmdDebugStepInto, text.codeCmdDebugStepOut
  ])

  // Live-apply editor preferences (FR-CODE-066). Editor-level options go through
  // updateOptions; tabSize/insertSpaces are model-level, so they are pushed to
  // every open model too, and to any model created later via the seed above.
  useEffect(() => {
    const vscode = vscodeSettingsRef.current
    const options = {
      fontSize: vscode.fontSize ?? editorSettings.fontSize,
      fontFamily: vscode.fontFamily ?? editorSettings.fontFamily,
      minimap: { enabled: vscode.minimap ?? editorSettings.minimap, scale: 1, renderCharacters: false },
      lineNumbers: (vscode.lineNumbers ?? editorSettings.lineNumbers) ? 'on' : 'off',
      wordWrap: (vscode.wordWrap ?? editorSettings.wordWrap) ? 'on' : 'off',
      cursorStyle: editorSettings.cursorStyle
    } satisfies MonacoNamespace.editor.IEditorOptions
    editorRef.current?.updateOptions(options)
    secondaryEditorRef.current?.updateOptions(options)
    for (const [path, model] of modelsRef.current) {
      const resolved = resolveIndentation(path, editorConfigRef.current, editorSettingsRef.current)
      model.updateOptions({
        tabSize: vscode.tabSize ?? resolved?.tabSize ?? editorSettings.tabSize,
        insertSpaces: vscode.insertSpaces ?? resolved?.insertSpaces ?? editorSettings.insertSpaces
      })
    }
  }, [editorSettings, vscodeSettings, editorReady, split !== null])

  // Read each directory once per refresh, even if several open models share it.
  useEffect(() => {
    let cancelled = false
    editorConfigRef.current = new Map()
    if (!workspace || !openTabs.length) return
    const directories = new Set(openTabs.flatMap(configDirectories))
    const configs = new Map<string,string>()
    void Promise.all(Array.from(directories, async directory => {
      const path = directory ? directory + '/.editorconfig' : '.editorconfig'
      const result = await window.desktopApi.codefs.readFile({path}).catch(() => null)
      if (result?.ok) configs.set(directory, result.data.content)
    })).then(() => {
      if (cancelled) return
      editorConfigRef.current = configs
      for (const [path, model] of modelsRef.current) {
        const settings = editorSettingsRef.current
        const resolved = resolveIndentation(path, configs, settings)
        const vscode = vscodeSettingsRef.current
        model.updateOptions({
          tabSize: vscode.tabSize ?? resolved?.tabSize ?? settings.tabSize,
          insertSpaces: vscode.insertSpaces ?? resolved?.insertSpaces ?? settings.insertSpaces
        })
      }
    })
    return () => { cancelled = true }
  }, [workspace?.path, openTabs, treeVersion])

  // Bounded `.vscode/settings.json` editor settings. The file is untrusted data:
  // only the documented value types are applied, no script or config is executed,
  // and unsupported keys are left untouched. Re-read when the tree changes so an
  // external edit takes effect without reopening the project.
  useEffect(() => {
    let cancelled = false
    if (workspace === null) {
      setVscodeSettings({})
      return
    }
    void window.desktopApi.codefs.readFile({ path: '.vscode/settings.json' }).then((result) => {
      if (cancelled) return
      const parsed = parseVscodeSettings(result.ok ? result.data.content : null)
      setVscodeSettings(parsed.overrides)
    })
    return () => { cancelled = true }
  }, [workspace?.path, treeVersion])

  // Auto-save (FR-CODE-066). 'afterDelay' debounces a save after edits settle;
  // 'onFocusChange' saves when the editor loses focus. 'off' leaves manual Ctrl+S
  // as the only path. Each mode registers only its own listeners.
  const effectiveAutoSave = vscodeSettings.autoSave ?? editorSettings.autoSave
  const autoSaveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const scheduleAutoSaveRef = useRef((_path: string): void => undefined)
  scheduleAutoSaveRef.current = path => {
    if (effectiveAutoSave !== 'afterDelay') return
    clearTimeout(autoSaveTimers.current.get(path))
    const model = modelsRef.current.get(path)
    autoSaveTimers.current.set(path, setTimeout(() => {
      autoSaveTimers.current.delete(path)
      if (model !== undefined && modelsRef.current.get(path) === model && !model.isDisposed()) void savePath(path)
    }, 800))
  }
  useEffect(() => {
    const timers = autoSaveTimers.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [effectiveAutoSave, workspace])
  useEffect(() => {
    const editor = editorRef.current
    if (editor === null || effectiveAutoSave !== 'onFocusChange') return
    const listener = editor.onDidBlurEditorWidget(() => {
      const model = editor.getModel()
      const entry = [...modelsRef.current].find(([, candidate]) => candidate === model)
      if (entry !== undefined) void savePath(entry[0])
    })
    return () => listener.dispose()
  }, [api, editorReady, effectiveAutoSave, savePath])

  // Global Ctrl+S fallback for when focus sits outside the editor surface.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveActive()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saveActive])

  // Command-palette "Save" signal: the palette can't reach `saveActive`, so it
  // bumps `saveNonce` and this effect performs the save. Skip the initial 0.
  useEffect(() => {
    if (saveNonce === 0) return
    void saveActive()
  }, [saveNonce, saveActive])

  // E14.1 "Run current file": save first (so the program sees what the editor shows),
  // open the Tasks panel where the real run/output appears, then launch through the
  // shared runner. A refusal (unsupported language, missing file, untrusted workspace)
  // is a real error toast, never a silent no-op.
  useEffect(() => {
    if (runFileNonce === handledRunNonce.current) return
    handledRunNonce.current = runFileNonce
    if (runFileBusy.current) return
    runFileBusy.current = true
    void (async () => {
      useCodeStore.getState().setRunFileError(null)
      const original = useCodeStore.getState()
      const originalPath = focusedEditorPath(original)
      const result = await runEditorFile({
        getState: useCodeStore.getState,
        readBuffer: path => modelsRef.current.get(path)?.getValue(),
        save: saveFile,
        run: async path => {
          useCodeStore.getState().setBottomTab('tasks')
          return await window.desktopApi.codetasks.runFile({ path })
        }
      })
      if (result.status === 'error') {
        useCodeStore.getState().setRunFileError(result.message ?? 'The file could not be run.', () => {
          const current = useCodeStore.getState()
          if (!sameWorkspace(original, current) || focusedEditorPath(current) !== originalPath) throw Error('The active file changed. Run the selected file again.')
          current.requestRunFile()
        })
      } else if (result.status === 'started') {
        // The panel may have mounted after the run's first event; re-read the real list.
        useCodeStore.getState().requestTasksRefresh()
      }
    })().finally(() => { runFileBusy.current = false })
  }, [runFileNonce, saveFile])

  // Command-palette "Toggle Breakpoint" signal: the palette has no cursor, so it
  // bumps `toggleBreakpointNonce` and this effect toggles at the editor's cursor
  // line on the active tab. Skip the initial 0.
  useEffect(() => {
    if (toggleBreakpointNonce === 0 || useCodeStore.getState().focusedGroup !== 'primary') return
    const editor = editorRef.current
    const position = editor?.getPosition() ?? null
    const path = activeTabRef.current
    if (position === null || path === null) return
    useDebugStore.getState().toggleBreakpoint(path, position.lineNumber)
  }, [toggleBreakpointNonce])



  // Model registry sync: one model per open tab, disposed on tab close.
  useEffect(() => {
    if (api === null || editorRef.current === null) return
    const editor = editorRef.current

    for (const path of openTabs) {
      const entry = fileCache[path]
      if (entry === undefined) continue
      let model = modelsRef.current.get(path)
      if (model === undefined) {
        const uri = api.uriForPath(path)
        const created = api.monaco.editor.getModel(uri) ?? api.monaco.editor.createModel(
          entry.content,
          api.languageForPath(path),
          uri
        )
        // Content-based language auto-detection ("extension -> shebang -> content
        // heuristics"): when the EXTENSION is unknown the editor sniffs the content
        // and switches the model's language. Key material is never sniffed, and an
        // unconfident sniff leaves plaintext — honest absence over a guess.
        if (created.getLanguageId() === 'plaintext' && !isSecretPath(path)) {
          const detected = detectLanguageFromContent(entry.content)
          if (detected !== null) {
            api.monaco.editor.setModelLanguage(created, detected)
          }
        }
        const indent = resolveIndentation(path, editorConfigRef.current, editorSettingsRef.current)
        const vscode = vscodeSettingsRef.current
        created.updateOptions({
          tabSize: vscode.tabSize ?? indent?.tabSize ?? editorSettingsRef.current.tabSize,
          insertSpaces: vscode.insertSpaces ?? indent?.insertSpaces ?? editorSettingsRef.current.insertSpaces
        })
        created.onDidChangeContent(() => {
          syncedModels.current.delete(created)
          if (useLintStore.getState().byPath[path] !== undefined) useLintStore.getState().clear(path)
          if (suppressChangeRef.current) {
            publishModel(path, 'changed', created)
            scheduleLspChangeRef.current(path)
            return
          }
          markDirty(path)
          scheduleAutoSaveRef.current(path)
          scheduleLspChangeRef.current(path)
          clearTimeout(documentTimers.current.get(path))
          documentTimers.current.set(path, setTimeout(() => {
            documentTimers.current.delete(path)
            if (!created.isDisposed() && modelsRef.current.get(path) === created) publishModel(path, 'changed', created)
          }, 60))
          const count = created.getLineCount()
          setLineCounts((previous) => previous[path] === count ? previous : { ...previous, [path]: count })
        })
        modelsRef.current.set(path, created)
        setLineCounts((previous) => ({ ...previous, [path]: created.getLineCount() }))
        model = created
      }
      // External change (reload) while the tab is clean: sync the model.
      if (dirtyRef.current[path] !== true && syncedModels.current.get(model) !== entry.hash) {
        if (model.getValue() !== entry.content) {
          suppressChangeRef.current = true
          try { model.setValue(entry.content) } finally { suppressChangeRef.current = false }
          const refreshedCount = model.getLineCount()
          setLineCounts(previous => previous[path] === refreshedCount ? previous : { ...previous, [path]: refreshedCount })
        }
        syncedModels.current.set(model, entry.hash)
      }
    }

    const openSet = new Set(openTabs)
    for (const [path, model] of [...modelsRef.current.entries()]) {
      if (!openSet.has(path)) {
        clearTimeout(autoSaveTimers.current.get(path))
        autoSaveTimers.current.delete(path)
        clearTimeout(documentTimers.current.get(path))
        documentTimers.current.delete(path)
        publishModel(path, 'closed', model)
        useLintStore.getState().clear(path)
        modelsRef.current.delete(path)
        model.dispose()
      }
    }

    const activeModel = activeTab === null ? null : modelsRef.current.get(activeTab) ?? null
    setBoundDocument(activeModel === null ? null : activeTab)
    if (editor.getModel() !== activeModel) {
      suppressChangeRef.current = true
      editor.setModel(activeModel)
      suppressChangeRef.current = false
      // A freshly attached model does not fire the selection event yet; publish the
      // resting position so the status bar's Ln/Col is true from the first frame.
      if (activeModel !== null && activeTab !== null && useCodeStore.getState().pendingReveal?.path !== activeTab) {
        const saved = useCodeStore.getState().viewStates[activeTab]
        if (saved !== undefined) {
          const line = Math.min(Math.max(1, saved.cursorLine), activeModel.getLineCount())
          const column = Math.min(Math.max(1, saved.cursorColumn), activeModel.getLineMaxColumn(line))
          editor.setPosition({ lineNumber: line, column })
          if (saved.selection !== null) {
            const startLine = Math.min(Math.max(1, saved.selection.startLine), activeModel.getLineCount())
            const endLine = Math.min(Math.max(startLine, saved.selection.endLine), activeModel.getLineCount())
            editor.setSelection({
              selectionStartLineNumber: startLine,
              selectionStartColumn: Math.min(Math.max(1, saved.selection.startColumn), activeModel.getLineMaxColumn(startLine)),
              positionLineNumber: endLine,
              positionColumn: Math.min(Math.max(1, saved.selection.endColumn), activeModel.getLineMaxColumn(endLine))
            })
          }
          editor.setScrollTop(saved.scrollTop)
          // Monaco may not have measured its viewport at model-attach time; apply
          // the restored offset once more after the first layout frame.
          requestAnimationFrame(() => {
            if (editor.getModel() === activeModel) editor.setScrollTop(saved.scrollTop)
          })
        }
      }
      const position = activeModel === null ? null : editor.getPosition()
      if (useCodeStore.getState().focusedGroup === 'primary') {
        useCodeStore.getState().setCursorPosition(
          position === null ? null : { lineNumber: position.lineNumber, column: position.column }
        )
      }
    }
    // The status bar shows the REAL language id (extension packs AND content
    // detection included), read from the live model rather than the path.
    if (useCodeStore.getState().focusedGroup === 'primary') {
      useCodeStore.getState().setActiveLanguage(
        activeTab === null ? null : modelsRef.current.get(activeTab)?.getLanguageId() ?? api.languageForPath(activeTab)
      )
    }
    // Signal the split pane that the shared registry may have changed, so it can
    // (re)bind its editor to a model created on this pass.
    setRegistryNonce((nonce) => nonce + 1)
  }, [api, openTabs, activeTab, fileCache, markDirty])

  // Persist the active file's viewport (cursor, selection, scroll) without writing
  // on every keystroke. It is restored on model attach above; a pending reveal wins
  // so Problems/Debug navigation is never overridden by an older saved position.
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    if (editor === null) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const capture = (): void => {
      const path = activeTabRef.current
      const model = editor.getModel()
      if (path === null || model === null) return
      const position = editor.getPosition()
      const selection = editor.getSelection()
      if (position === null) return
      useCodeStore.getState().setViewState(path, {
        cursorLine: position.lineNumber,
        cursorColumn: position.column,
        scrollTop: Math.max(0, editor.getScrollTop()),
        selection: selection === null || selection.isEmpty()
          ? null
          : {
              startLine: selection.startLineNumber,
              startColumn: selection.startColumn,
              endLine: selection.endLineNumber,
              endColumn: selection.endColumn
            }
      })
    }
    const schedule = (): void => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(capture, 250)
    }
    const selection = editor.onDidChangeCursorSelection(schedule)
    const scroll = editor.onDidScrollChange(schedule)
    return () => {
      selection.dispose()
      scroll.dispose()
      if (timer !== null) clearTimeout(timer)
      capture()
    }
  }, [api, editorReady])

  // Glyph-margin click toggles a breakpoint on the active file (shared with the
  // Debug view). Registered once — it reads the live tab through activeTabRef.
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    if (editor === null) return
    const disposable = editor.onMouseDown((event) => {
      if (event.target.type !== api.monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return
      const line = event.target.position?.lineNumber
      const path = activeTabRef.current
      if (line === undefined || path === null) return
      useDebugStore.getState().toggleBreakpoint(path, line)
    })
    return () => disposable.dispose()
  }, [api, editorReady])

  // Breakpoint + stop-line decorations, applied per-MODEL so they survive tab
  // and model swaps. The stopped session's top frame highlights its own line
  // (matched across separator styles, since the adapter reports host paths).
  useEffect(() => {
    if (api === null || !editorReady) return
    const monaco = api.monaco
    const stopped = debugSessions.find((session) => session.state === 'stopped')
    const stopFrame = stopped?.stackFrames[0]
    const stopPath = stopFrame?.sourcePath != null ? normalizePath(stopFrame.sourcePath) : null

    for (const [path, model] of modelsRef.current.entries()) {
      const decorations: MonacoNamespace.editor.IModelDeltaDecoration[] = (breakpoints[path] ?? []).map((entry) => ({
        range: new monaco.Range(entry.line, 1, entry.line, 1),
        options: {
          glyphMarginClassName: entry.logMessage !== null
            ? 'code-logpoint-glyph'
            : entry.condition !== null
              ? 'code-conditional-breakpoint-glyph'
              : 'code-breakpoint-glyph',
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
        }
      }))
      if (stopFrame !== undefined && stopPath !== null && samePath(path, stopPath)) {
        decorations.push({
          range: new monaco.Range(stopFrame.line, 1, stopFrame.line, 1),
          options: { isWholeLine: true, className: 'code-debug-stop-line', glyphMarginClassName: 'code-debug-stop-glyph' }
        })
      }
      const previous = decorationsRef.current.get(path) ?? []
      decorationsRef.current.set(path, model.deltaDecorations(previous, decorations))
    }
    for (const path of [...decorationsRef.current.keys()]) {
      if (!modelsRef.current.has(path)) decorationsRef.current.delete(path)
    }
  }, [api, editorReady, breakpoints, debugSessions, registryNonce])

  // Problems → editor jump: reveal the diagnostic's position once the tab's
  // model is attached, then clear the request so it never re-fires.
  useEffect(() => {
    if (api === null || pendingReveal === null) return
    const editor = editorRef.current
    if (editor === null) return
    if (pendingReveal.path !== activeTab) return
    const model = modelsRef.current.get(pendingReveal.path)
    if (model === undefined) return
    if (editor.getModel() !== model) editor.setModel(model)
    const line = Math.min(Math.max(1, pendingReveal.line), model.getLineCount())
    editor.setPosition({ lineNumber: line, column: Math.max(1, pendingReveal.column) })
    editor.revealLineInCenter(line)
    editor.focus()
    clearReveal()
  }, [api, pendingReveal, activeTab, clearReveal])

  // "The AI just wrote here": paint the applied patch's new-line ranges green
  // for one fade cycle. The flash is raised by the patch store after a REAL
  // apply; it may arrive before the file's tab is active (requestReveal opens
  // it), so the effect re-runs on active-tab changes and only paints once the
  // model is actually attached. Reduced motion: the CSS animation is the only
  // motion — the decoration still marks the lines statically while visible.
  const aiFlash = useCodeStore((state) => state.aiFlash)
  useEffect(() => {
    if (api === null || aiFlash === null) return
    const editor = editorRef.current
    if (editor === null || activeTab !== aiFlash.path) return
    const model = modelsRef.current.get(aiFlash.path)
    if (model === undefined || editor.getModel() !== model) return
    const decorations = editor.createDecorationsCollection()
    const lineCount = model.getLineCount()
    const ranges = (aiFlash.ranges.length > 0 ? aiFlash.ranges : [{ start: 1, end: lineCount }]).map((range) => ({
      range: new api.monaco.Range(
        Math.min(Math.max(1, range.start), lineCount), 1,
        Math.min(Math.max(1, range.end === 0 ? lineCount : range.end), lineCount), 1
      ),
      options: {
        isWholeLine: true,
        className: 'sxclaw-ai-flash-line',
        marginClassName: 'sxclaw-ai-flash-margin'
      }
    }))
    decorations.set(ranges)
    const timer = window.setTimeout(() => {
      decorations.clear()
      useCodeStore.getState().clearAiFlash()
    }, 2_600)
    return () => {
      window.clearTimeout(timer)
      decorations.clear()
    }
  }, [api, aiFlash, activeTab])

  // Open an LSP session for each opened file whose language has a server —
  // fire-and-forget: a missing server means "no diagnostics for this file",
  // which the Problems panel renders honestly as absent, not as "clean". The
  // returned session id is cached per path so the in-editor providers below can
  // query the SAME session (one session per file, shared with Problems).
  const lspRequestedRef = useRef(new Set<string>())
  const lspSessionsRef = useRef(new Map<string, string>())
  const lspGenerationRef = useRef(0)
  const cppGenerationRef = useRef(0)
  const [lspRevision, setLspRevision] = useState(0)
  const workspaceRootRef = useRef<string | null>(workspace?.path ?? null)
  const openAnywhereRef = useRef(new Set<string>())
  useEffect(() => {
    const root = workspace?.path ?? null
    if (root === workspaceRootRef.current) return
    workspaceRootRef.current = root
    lspGenerationRef.current += 1
    lspRequestedRef.current.clear()
    lspSessionsRef.current.clear()
    openAnywhereRef.current = new Set<string>()
  }, [workspace?.path])
  useEffect(() => window.desktopApi.ide.onEvent((event) => {
    if (event.type !== 'lsp-invalidated' || event.workspaceRoot !== workspaceRootRef.current) return
    if (event.serverId === 'clangd') cppGenerationRef.current += 1
    else lspGenerationRef.current += 1
    const invalid = new Set(event.sessionIds)
    for (const [path, id] of lspSessionsRef.current) {
      if (!invalid.has(id)) continue
      lspSessionsRef.current.delete(path)
      lspRequestedRef.current.delete(path)
    }
    if (event.serverId === 'clangd') for (const path of [...lspRequestedRef.current]) {
      if (/\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|m|mm|cu)$/iu.test(path)) lspRequestedRef.current.delete(path)
    }
    setLspRevision((value) => value + 1)
  }), [])
  useEffect(() => {
    if (workspace === null || activeTab === null || lspRequestedRef.current.has(activeTab)) return
    const path = activeTab
    const root = workspace.path
    const generation = lspGenerationRef.current
    const cppGeneration = cppGenerationRef.current
    const isCpp = /\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|m|mm|cu)$/iu.test(path)
    lspRequestedRef.current.add(path)
    void window.desktopApi.ide.openSession({ serverId: null, filePath: path }).then((result) => {
      if (generation !== lspGenerationRef.current || root !== workspaceRootRef.current || isCpp && cppGeneration !== cppGenerationRef.current) return
      if (!result.ok || result.data.state !== 'ready') { lspRequestedRef.current.delete(path); return }
      lspSessionsRef.current.set(path, result.data.id)
      const model = modelsRef.current.get(path)
      if (model !== undefined) void window.desktopApi.ide.documentChange({ sessionId: result.data.id, text: model.getValue() }).catch(() => undefined)
    }).catch(() => { if (generation === lspGenerationRef.current) lspRequestedRef.current.delete(path) })
  }, [activeTab, workspace?.path, lspRevision])

  // Shared model events include both editor groups and background AI edits.
  useEffect(() => {
    const sync = createDocumentSync({
      session: path => lspSessionsRef.current.get(path),
      model: path => modelsRef.current.get(path),
      send: (sessionId, text) => window.desktopApi.ide.documentChange({ sessionId, text })
    })
    scheduleLspChangeRef.current = sync.schedule
    return () => {
      scheduleLspChangeRef.current = () => undefined
      sync.clear()
    }
  }, [workspace])

  // Closing a tab that no longer exists in either editor group tells the server the
  // document is closed (didClose) so it stops analysing a file the user has put away.
  // The session itself is kept: reopening the tab re-opens the document on the SAME
  // server rather than paying a second server start.
  useEffect(() => {
    const openNow = new Set<string>([...openTabs, ...(split?.tabs ?? [])])
    const previous = openAnywhereRef.current
    openAnywhereRef.current = openNow
    for (const path of previous) {
      if (openNow.has(path)) continue
      const sessionId = lspSessionsRef.current.get(path)
      if (sessionId === undefined) continue
      // Allow `openSession` to run again when the tab is reopened: the service
      // returns the SAME session and re-opens the document with fresh text.
      lspRequestedRef.current.delete(path)
      void window.desktopApi.ide.documentClose({ sessionId }).catch(() => undefined)
    }
  }, [openTabs, split])

  /**
   * SXCLAW owns F12 (Go to Definition).
   *
   * Monaco's bundled TypeScript worker registers its OWN definition provider, and
   * Monaco opens the first provider's answer — which for an imported symbol is the
   * local import specifier, not the declaration in the other file (measured: the
   * whole journey landed back on src/app.ts with the real server never consulted).
   * A capture-phase listener on the editor node runs before the editor's keybinding
   * service, so F12 resolves through the REAL language server and stays correct
   * whatever a built-in worker answers.
   */
  useEffect(() => {
    if (api === null || !editorReady) return
    const editor = editorRef.current
    const node = editor?.getDomNode()
    if (editor === null || node === null || node === undefined) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
      // The built-in TypeScript rename widget can otherwise consume F2 before
      // the reviewed cross-file action sees it.
      if (event.key === 'F2' && editor.hasTextFocus()) {
        event.preventDefault()
        event.stopImmediatePropagation()
        editor.trigger('keyboard', 'openassist.rename.symbol', null)
        return
      }
      if (event.key !== 'F12') return
      const path = activeTabRef.current
      if (path === null) return
      const sessionId = lspSessionsRef.current.get(path)
      if (sessionId === undefined) return
      const position = editor.getPosition()
      if (position === null) return
      event.preventDefault()
      event.stopPropagation()
      void window.desktopApi.ide
        .definition({ sessionId, line: position.lineNumber - 1, character: position.column - 1 })
        .then((result) => {
          if (!result.ok) return
          const target = result.data.locations.find((location) => location.file !== null)
          if (target === undefined || target.file === null) return
          void useCodeStore.getState().requestReveal(target.file, target.line + 1, target.character + 1)
        })
        .catch(() => undefined)
    }
    node.addEventListener('keydown', onKey, true)
    return () => node.removeEventListener('keydown', onKey, true)
  }, [api, editorReady])

  // Language intelligence in the editor: hover, go-to-definition (F12),
  // find-references (Shift+F12) and the symbol outline, all backed by the real
  // ide-service — registered once Monaco is up and torn down on teardown.
  // Providers resolve nothing for a file with no session, so a language without
  // an installed server simply behaves as Monaco does alone.
  useEffect(() => {
    if (api === null || !editorReady) return
    const providers = registerLspProviders(api, {
      getSessionId: (path) => lspSessionsRef.current.get(path) ?? null,
      openInEditor: (path, line, column) => { void useCodeStore.getState().requestReveal(path, line, column) }
    })
    return () => providers.dispose()
  }, [api, editorReady])

  const closeTabGuarded = useCallback((path: string): void => {
    if (useCodeStore.getState().dirty[path] === true) {
      setPendingClose(path)
      return
    }
    closeTab(path)
  }, [closeTab])

  const confirmCloseDirty = useCallback((): void => {
    if (pendingClose === null) return
    clearDirty(pendingClose)
    closeTab(pendingClose)
    setPendingClose(null)
  }, [pendingClose, clearDirty, closeTab])

  // Command-palette "Close Active Tab" signal: route through the dirty-guard so
  // an unsaved tab prompts instead of discarding. Skip the initial 0.
  const handledCloseNonce = useRef(closeActiveNonce)
  useEffect(() => {
    if (closeActiveNonce === handledCloseNonce.current) return
    handledCloseNonce.current = closeActiveNonce
    const state = useCodeStore.getState()
    if (state.focusedGroup === 'secondary' && state.split?.activeTab != null) {
      // Closing a secondary view leaves its shared buffer open in the primary group.
      state.closeSplitTab(state.split.activeTab)
      return
    }
    const path = state.activeTab
    if (path !== null) closeTabGuarded(path)
  }, [closeActiveNonce, closeTabGuarded])

  // FR-CODE-014 tab context menu. Pin/Unpin toggles the pinned prefix; the three
  // bulk closes route through the store, which protects pinned + dirty tabs, so a
  // single "Close" is the only entry that can touch an unsaved tab — and it goes
  // through the dirty guard. Disabled items reflect what would be a no-op.
  const buildTabMenuItems = useCallback((path: string): CodeMenuItem[] => {
    const index = openTabs.indexOf(path)
    const hasRight = index >= 0 && index < openTabs.length - 1
    const hasOthers = openTabs.some((tab) => tab !== path)
    return [
      { id: 'pin', label: pinnedSet.has(path) ? text.codeTabUnpin : text.codeTabPin },
      { id: 'close', label: text.codeTabClose },
      { id: 'closeOthers', label: text.codeTabCloseOthers, disabled: !hasOthers },
      { id: 'closeRight', label: text.codeTabCloseRight, disabled: !hasRight },
      { id: 'closeAll', label: text.codeTabCloseAll, danger: true, disabled: openTabs.length === 0 }
    ]
  }, [openTabs, pinnedSet, text])

  const handleTabMenuAction = useCallback((id: string, path: string): void => {
    switch (id) {
      case 'pin': togglePinTab(path); break
      case 'close': closeTabGuarded(path); break
      case 'closeOthers': closeOtherTabs(path); break
      case 'closeRight': closeTabsToRight(path); break
      case 'closeAll': closeAllTabs(); break
      default: break
    }
  }, [togglePinTab, closeTabGuarded, closeOtherTabs, closeTabsToRight, closeAllTabs])

  // Ctrl+Tab / Ctrl+Shift+Tab recent-editor switcher (FR-CODE-014). The first
  // press freezes a snapshot of the MRU order (active tab at head); each further
  // Tab steps forward (or back, with Shift); releasing Ctrl commits the highlight,
  // Escape cancels. Registered once — it reads the live order through refs.
  useEffect(() => {
    const buildSnapshot = (): readonly string[] => {
      const open = openTabsRef.current
      const openSet = new Set(open)
      const recent = mruOrderRef.current.filter((tab) => openSet.has(tab))
      const missing = open.filter((tab) => !recent.includes(tab))
      return [...recent, ...missing]
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Tab' && event.ctrlKey && !event.altKey && !event.metaKey) {
        if (openTabsRef.current.length < 2) return
        event.preventDefault()
        const direction = event.shiftKey ? -1 : 1
        setSwitcher((current) =>
          current === null
            ? { snapshot: buildSnapshot(), steps: direction }
            : { snapshot: current.snapshot, steps: current.steps + direction }
        )
        return
      }
      if (event.key === 'Escape') setSwitcher((current) => (current === null ? current : null))
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== 'Control') return
      setSwitcher((current) => {
        if (current === null) return null
        const target = mruSelect(current.snapshot, current.steps)
        if (target !== null) useCodeStore.getState().setActiveTab(target)
        return null
      })
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  const file = activeTab === null ? null : fileCache[activeTab] ?? null
  const fileError = activeTab === null ? null : fileErrors[activeTab] ?? null
  const lineCount = activeTab === null ? 0 : lineCounts[activeTab] ?? file?.content.split('\n').length ?? 0
  const isDirty = activeTab !== null && dirty[activeTab] === true
  const editorVisible = api !== null && activeTab !== null

  // Keep the Monaco instance/container mounted across a transient `workspace=null`
  // during project switches. Returning an empty div here unmounted the editor DOM
  // while editorRef still held the instance, so the next file could open into a
  // detached canvas (reproduced by the 100-cycle soak).
  return (
    <section className="code-editor-host" aria-label={text.codeTabsLabel}>
      {undo && undo.root === workspace?.path && (
        <div className="code-rename-receipt" role="status">
          <span>{undo.error ?? (undo.project ? text.projectRefactorDone : text.codeRenameDone).replace('{files}', String(undo.files.length))}</span>
          <button className="code-secondary-button" disabled={undo.busy} onClick={() => void undoRename()}>
            {undo.busy ? text.codeRenameWorking : undo.project ? text.projectRefactorUndo : text.codeRenameUndo}
          </button>
          <button className="code-secondary-button" disabled={undo.busy} aria-label={text.codeRenameDismiss} onClick={() => setUndo(null)}>×</button>
        </div>
      )}
      {runFileError !== null && (
        <div className="code-run-error" role="alert">
          <span>{runFileError}</span>
          {useCodeStore.getState().retryRun && <ProjectRepair key={runFileError} output={runFileError} retry={useCodeStore.getState().retryRun!}/>}
          {/* A trust refusal is the same kind of dead end: the sentence names the
              gate but the editor offered no way through it. This button performs the
              real trust write and re-reads it everywhere (the trust bar listens for
              the same event), so the user never has to hunt for the toggle. */}
          {/trust/iu.test(runFileError) && (
            <button
              type="button"
              className="code-run-error-action"
              onClick={() => {
                void window.desktopApi.workspace.trustSet({ trust: 'trusted' }).then((result) => {
                  if (!result.ok) return
                  window.dispatchEvent(new Event('openassist:workspace-trust-changed'))
                  useCodeStore.getState().setRunFileError(null)
                })
              }}
            >
              {text.codeRunTrustWorkspace}
            </button>
          )}
          {/* A missing toolchain used to be a dead end: the sentence named the
              Environment surface, but nothing in the editor could take you there.
              The hint is matched to the refusal the task service actually emits,
              so the button only appears when a toolchain is the real fix. */}
          {/no single-file runner|toolchain/iu.test(runFileError) && (
            <button
              type="button"
              className="code-run-error-action"
              onClick={() => {
                useCodeStore.getState().setRunFileError(null)
                useCodeStore.getState().setSidebarTab('languages')
              }}
            >
              {text.codeRunToolchains}
            </button>
          )}
          <button type="button" aria-label={text.codeExtensionsDismiss} onClick={() => setRunFileError(null)}>
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
      {editorReady && editorRef.current && activeTab && (
        <CallHierarchy key={workspaceRevision+'-'+activeTab} editor={editorRef.current} sessions={lspSessionsRef} path={activeTab} text={text} />
      )}
      <div className="code-tabstrip" role="tablist" aria-label={text.codeTabsLabel}>
        {openTabs.map((path) => {
          const cached = fileCache[path]
          const secret = cached?.secretGuarded === true
          const tabDirty = dirty[path] === true
          const pinned = pinnedSet.has(path)
          return (
            <div
              key={path}
              className="code-tab"
              role="tab"
              aria-selected={!showNew && path === activeTab}
              data-active={!showNew && path === activeTab}
              data-pinned={pinned}
              data-error={typeof fileErrors[path] === 'string'}
              data-ai-flash={aiFlash?.path === path || undefined}
              data-dragover={dragOverTab === path}
              title={path}
              draggable
              onClick={() => { useEditorDraft.setState({ newPath: null }); setActiveTab(path) }}
              onContextMenu={(event) => {
                event.preventDefault()
                setActiveTab(path)
                setTabMenu({ x: event.clientX, y: event.clientY, path })
              }}
              onDragStart={(event) => {
                dragTabRef.current = path
                event.dataTransfer.effectAllowed = 'move'
                // Also expose the path so it can be dropped into the split group.
                event.dataTransfer.setData(TAB_MIME, path)
              }}
              onDragOver={(event) => {
                if (dragTabRef.current === null || dragTabRef.current === path) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dragOverTab !== path) setDragOverTab(path)
              }}
              onDragLeave={() => setDragOverTab((current) => (current === path ? null : current))}
              onDrop={(event) => {
                event.preventDefault()
                const from = dragTabRef.current
                if (from !== null && from !== path) reorderTab(from, path)
                dragTabRef.current = null
                setDragOverTab(null)
              }}
              onDragEnd={() => {
                dragTabRef.current = null
                setDragOverTab(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') setActiveTab(path)
              }}
              tabIndex={0}
            >
              {secret
                ? <Lock size={12} className="code-tab-secret" />
                : pinned
                  ? <Pin size={12} className="code-tab-pin" aria-label={text.codeTabPinnedLabel} />
                  : <FileText size={12} className="code-tab-icon" data-syntax={tabLanguage(path)} />}
              <span className="code-tab-name">{baseName(path)}</span>
              {tabDirty && <span className="code-tab-dirty" aria-label={text.codeUnsaved} />}
              <button
                className="code-tab-close"
                onClick={(event) => {
                  event.stopPropagation()
                  closeTabGuarded(path)
                }}
                aria-label={`${text.codeTabClose}: ${path}`}
              >
                <X size={11} />
              </button>
            </div>
          )
        })}
        {showNew && <div className="code-tab" role="tab" aria-selected="true" data-active="true">{newPath}</div>}
      </div>

      {showNew && <section className="sx-new-file" aria-label={newPath ?? undefined}>
        <header><span>{newPath}</span>
          {newFile && pendingPatch ? <>
            {reviewFiles.length > 1 && <button onClick={() => {
              const index = reviewFiles.findIndex(file => file.path === newPath)
              const next = reviewFiles[(index + 1) % reviewFiles.length]
              if (!next) return
              useEditorDraft.setState({ newPath: next.change === 'create' ? next.path : null })
              if (next.change !== 'create') void useCodeStore.getState().requestReveal(next.path, 1, 1)
            }}>Next file</button>}
            <button onClick={() => void usePatchStore.getState().rejectFile(pendingPatch, newFile.path)}>{text.codeChangesRejectFile}</button>
            <button onClick={() => void usePatchStore.getState().acceptFile(pendingPatch, newFile.path)}>{text.codeChangesAcceptFile}</button>
          </> : <span>Writing…</span>}
        </header>
        <NewFileBuffer api={api} path={newPath!} content={newDraft?.path === newPath ? newDraft.text : newFile?.after ?? ''} streaming={newDraft?.path === newPath} />
      </section>}
      {activeTab === null && split === null ? (
        <div className="code-editor-empty" style={showNew ? {display:'none'} : undefined}><WorkspaceStart /></div>
      ) : (
        <div
          className="code-editor-groups"
          style={showNew ? {display:'none'} : undefined}
          data-orientation={split?.orientation ?? 'horizontal'}
          data-split={split !== null}
        >
          <div
            className="code-editor-body"
            data-group="primary"
            data-focused={split !== null && focusedGroup === 'primary'}
            onMouseDown={() => { if (split !== null) setFocusedGroup('primary') }}
          >
          {activeTab === null ? (
            <div className="code-editor-empty" data-inline="true">
              <FileText size={24} strokeWidth={1.2} />
              <p className="code-editor-empty-body">{text.codeEditorEmptyBody}</p>
            </div>
          ) : (
            <>
          <CodeBreadcrumbs path={activeTab} workspaceName={workspace?.name ?? ''} text={text} />
          <div className="code-file-meta">
            <span>{formatBytes(file?.sizeBytes ?? (typeof fileError === 'object' && fileError ? fileError.size : 0))}</span>
            <span className="code-file-meta-sep">·</span>
            <span>{text.codeLineCount.replace('{count}', String(lineCount))}</span>
            {api !== null && activeTab !== null && (
              <>
                <span className="code-file-meta-sep">·</span>
                {/* The real Monaco language id for this path, including extensions
                    contributed by Tier 2 language packs (A25). */}
                <span className="code-file-lang">{activeLanguageId ?? api.languageForPath(activeTab)}</span>
              </>
            )}
            {file !== null && (
              <>
                <span className="code-file-meta-sep">·</span>
                <span className="code-file-meta-hash" title={file.hash}>{file.hash.slice(0, 8)}</span>
              </>
            )}
            {file?.secretGuarded === true && (
              <span className="code-file-secret-badge" title={text.codeSecretNote}>
                <Lock size={11} /> {text.codeSecretFile}
              </span>
            )}
            {isDirty && <span className="code-file-dirty-badge">{text.codeUnsaved}</span>}
            {saveState !== 'idle' && (
              <span className="code-file-saved-badge" data-state={saveState}>
                {saveState === 'saving' ? <LoaderCircle size={11} className="spin" /> : null}
                {saveState === 'saving' ? text.codeSaving : text.codeSaved}
              </span>
            )}
            <div className="code-file-meta-actions">
              {/\.[cm]?[jt]sx?$/i.test(activeTab) && !/\.d\.[cm]?ts$/i.test(activeTab) &&
                <ProjectRefactorMenu key={activeTab} title={text.projectRefactorTitle} labels={projectActions}
                  disabled={!editorReady || !file || file.secretGuarded}
                  invoke={action => {
                    const editor = editorRef.current
                    editor?.focus()
                    editor?.trigger('toolbar', 'sxclaw.project.' + action, null)
                  }} />}
              {/\.allocations\.json$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Allocations</button>}
              {/\.controls\.json$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Compiled preview</button>}
              {/\.counters\.json$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Runtime counters</button>}
              {/\.(?:speedscope\.json|cpuprofile)$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Thread profile</button>}
              {isAndroidLayout(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Layout</button>}
              {/\.ipynb$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>Notebook cells</button>}
              {/(?:\.designer\.cs|\.xaml|\.rc)$/iu.test(activeTab) && <button type="button" className="code-text-button" disabled={!file || !editorReady}
                aria-pressed={formPreview === activeTab} onClick={() => setFormPreview(formPreview === activeTab ? null : activeTab)}>{/\.xaml$/iu.test(activeTab) ? 'XAML layout' : /\.rc$/iu.test(activeTab) ? 'Dialog layout' : 'Form layout'}</button>}
              {/\.zip\.xml$/iu.test(activeTab) && <>
                <button type="button" className="code-text-button" disabled={isDirty || replaying}
                  title={isDirty?'Save the export first':'Use the matching ZIP to replay this frame in RenderDoc'}
                  onClick={replayFrame}>{replaying?'Replaying…':'Replay export…'}</button>
                {replayNotice?.path===activeTab && <span role="status">{replayNotice.message}</span>}
              </>}
              <button
                className="code-text-button code-save-button"
                disabled={!isDirty || saveState === 'saving'}
                onClick={() => void saveActive()}
                title={`${text.codeSave} (Ctrl+S)`}
              >
                <Save size={12} />
                <span>{text.codeSave}</span>
              </button>
              <button
                className="code-icon-button code-lint-button"
                disabled={!editorReady || boundDocument === null || boundDocument !== activeTab}
                onClick={() => void lintActive('primary')}
                title={text.codeLintFile}
                aria-label={text.codeLintFile}
              >
                <ShieldAlert size={12} />
              </button>
              <button
                className="code-icon-button code-format-button"
                disabled={!editorReady || boundDocument === null || boundDocument !== activeTab}
                onClick={() => void formatActive('primary')}
                title={text.codeFormatDocument}
                aria-label={text.codeFormatDocument}
              >
                <Wand2 size={12} />
              </button>
              <button
                className="code-icon-button"
                disabled={isDirty}
                onClick={() => void reloadFile(activeTab)}
                title={isDirty ? text.codeSaveFirst : text.codeReloadFile}
                aria-label={text.codeReloadFile}
              >
                <RefreshCw size={12} />
              </button>
              <button
                className="code-icon-button"
                onClick={() => splitActiveTab('horizontal')}
                title={text.codeSplitRight}
                aria-label={text.codeSplitRight}
              >
                <SplitSquareHorizontal size={12} />
              </button>
              <button
                className="code-icon-button"
                onClick={() => splitActiveTab('vertical')}
                title={text.codeSplitDown}
                aria-label={text.codeSplitDown}
              >
                <SplitSquareVertical size={12} />
              </button>
            </div>
          </div>
          <div className="code-editor-surface">
              <EditorCurrent />
            {file === null && fileError && typeof fileError === 'object' && (
              <section className="sx-file-inspection" aria-label="File preview">
                <h3>{activeTab && baseName(activeTab)}</h3>
                <p>{fileError.format === 'binary' ? 'Compiled or binary file' : 'Large text file'} · {fileError.size.toLocaleString()} bytes · Read-only preview</p>
                <p>Modified {new Date(fileError.modifiedAt).toLocaleString()}</p>
                {fileError.archive && <AndroidPackageView key={activeTab} current={fileError} path={activeTab ?? ''} previews={fileErrors} />}
                {fileError.gpuCapture && <section aria-label="RenderDoc capture">
                  <h3>{fileError.gpuCapture.api} frame capture</h3>
                  <p>RenderDoc {fileError.gpuCapture.build} · Format 0x{fileError.gpuCapture.version.toString(16)}</p>
                  <p>Frame data · {BigInt(fileError.gpuCapture.packed).toLocaleString()} bytes stored · {BigInt(fileError.gpuCapture.original).toLocaleString()} bytes unpacked</p>
                  {!!fileError.gpuCapture.width && <p>Thumbnail · {fileError.gpuCapture.width} × {fileError.gpuCapture.height}</p>}
                  <p>Replay a single frame on the local GPU or open the event browser.</p>
                  {activeTab && <button type="button" className="code-text-button" disabled={replaying} onClick={replayFrame}>{replaying?'Replaying…':'Replay once…'}</button>}
                  {activeTab && <button type="button" className="code-text-button" onClick={async()=>{
                    try{
                      const result=await window.desktopApi.codefs.openCapture!({path:activeTab})
                      setReplayNotice({path:activeTab,message:result.ok?'RenderDoc started.':result.error.message})
                    }catch{setReplayNotice({path:activeTab,message:'Could not launch RenderDoc.'})}
                  }}>Open in RenderDoc…</button>}
                  {replayNotice && replayNotice.path===activeTab && <p role="status">{replayNotice.message}</p>}
                </section>}
                <details open={!fileError.archive && !fileError.gpuCapture}><summary>Raw preview</summary>
                <h4>{fileError.format === 'binary' ? 'First 256 bytes · hexadecimal' : 'Beginning of file · up to 8 KiB'}</h4>
                <pre>{fileError.sample}</pre></details>
              </section>
            )}
            {activeTab !== null && file === null && typeof fileError === 'string' && (
              <div className="code-editor-file-state" data-state="error" role="alert">
                <p className="code-editor-empty-body">{fileError}</p>
                <button
                  type="button"
                  className="code-secondary-button"
                  onClick={() => { void retryFile(activeTab) }}
                >Retry file</button>
              </div>
            )}
            {activeTab !== null && file === null && fileError === null && (
              <div className="code-editor-file-state" data-state="loading" role="status">
                <LoaderCircle size={18} className="spin" />
                <p className="code-editor-empty-body">{text.codeEditorLoading}</p>
              </div>
            )}
            {api === null && !loadFailed && (
              <div className="code-editor-empty" data-loading="true">
                <LoaderCircle size={20} className="spin" />
                <p className="code-editor-empty-body">{text.codeEditorLoading}</p>
              </div>
            )}
            {loadFailed && (
              <div className="code-editor-empty">
                <p className="code-editor-empty-body">{text.codeEditorLoadFailed}</p>
              </div>
            )}
            <div
              ref={containerRef}
              className="code-monaco-host"
              data-visible={editorVisible && api !== null}
            />
            <CodeInlineAIPreview
              api={api}
              editor={editorReady ? editorRef.current : null}
              path={activeTab}
              text={text}
            />
          </div>
            {formPreview === activeTab && modelsRef.current.has(activeTab) &&
              (isAndroidLayout(activeTab) ? <AndroidLayout key={activeTab} path={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.allocations\.json$/iu.test(activeTab) ? <AllocationView key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.controls\.json$/iu.test(activeTab) ? <CompiledControls key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.counters\.json$/iu.test(activeTab) ? <CounterView key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.(?:speedscope\.json|cpuprofile)$/iu.test(activeTab) ? <ProfileView key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.ipynb$/iu.test(activeTab) ? <NotebookPreview key={activeTab} path={activeTab} hash={fileCache[activeTab]?.hash} dirty={!!dirty[activeTab]} model={modelsRef.current.get(activeTab)!} />
                : /\.xaml$/iu.test(activeTab) ? <WpfLayout key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : /\.rc$/iu.test(activeTab) ? <ResourceLayout key={activeTab} model={modelsRef.current.get(activeTab)!} />
                : <WinFormsLayout key={activeTab} model={modelsRef.current.get(activeTab)!} />)}
            </>
          )}
          </div>
          {split !== null && api !== null && (
            <CodeSplitPane
              api={api}
              editorRef={secondaryEditorRef}
              onFormat={() => formatActive('secondary')}
              onLint={() => lintActive('secondary')}
              models={modelsRef}
              registryNonce={registryNonce}
              text={text}
              onInlineEdit={setInlineEdit}
              autoSave={effectiveAutoSave}
              onSavePath={savePath}
            />
          )}
        </div>
      )}


      {pendingClose !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeCloseDirtyTitle} ref={closeDirtyDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeCloseDirtyTitle}</h2>
            <p className="code-dialog-body">{text.codeCloseDirtyBody.replace('{name}', baseName(pendingClose))}</p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setPendingClose(null)}>{text.codeCancel}</button>
              <button className="code-danger-button" onClick={confirmCloseDirty}>{text.codeCloseAnyway}</button>
            </div>
          </div>
        </div>
      )}

      {inlineEdit !== null && (
        <CodeInlineEditMenu text={text} selection={inlineEdit} onClose={() => setInlineEdit(null)} />
      )}

      {tabMenu !== null && (
        <CodeContextMenu
          x={tabMenu.x}
          y={tabMenu.y}
          items={buildTabMenuItems(tabMenu.path)}
          onAction={(id) => handleTabMenuAction(id, tabMenu.path)}
          onClose={() => setTabMenu(null)}
        />
      )}

      {switcher !== null && switcher.snapshot.length > 0 && (() => {
        const selected = mruSelect(switcher.snapshot, switcher.steps)
        return (
          <div className="code-mru-overlay" role="presentation">
            <div className="code-mru-panel" role="listbox" aria-label={text.codeTabSwitcherLabel}>
              <p className="code-mru-title">{text.codeTabSwitcherLabel}</p>
              {switcher.snapshot.map((path) => (
                <div
                  key={path}
                  role="option"
                  aria-selected={path === selected}
                  data-selected={path === selected}
                  className="code-mru-item"
                >
                  {pinnedSet.has(path)
                    ? <Pin size={12} className="code-tab-pin" />
                    : <FileText size={12} className="code-tab-icon" data-syntax={tabLanguage(path)} />}
                  <span className="code-mru-name">{baseName(path)}</span>
                  <span className="code-mru-path">{path}</span>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {rename !== null && createPortal(
        <div className="code-dialog-overlay" role="presentation">
          <div ref={renameDialogRef} data-review={rename.plan !== null} className="code-dialog code-rename-dialog" role="dialog" aria-modal="true" aria-label={operation ?? text.codeRenameTitle}>
            {rename.plan === null ? (
              <>
                <h2 className="code-dialog-title">{operation ?? text.codeRenameTitle}</h2>
                <p className="code-dialog-body">
                  {rename.path} · {rename.line + 1}:{rename.character + 1}
                </p>
                {rename.error !== null && <p className="code-dialog-body" role="alert">{rename.error}</p>}
                {moving && <p className="code-dialog-body">{text.projectRefactorTargetHint}</p>}
                {importOnly ? <p className="code-dialog-body">{text.projectRefactorImportsHint}</p> : <>
                <label className="code-rename-label" htmlFor="code-rename-name">{moving ? text.projectRefactorTarget : text.codeRenameNewName}</label>
                <input
                  ref={renameInput}
                  id="code-rename-name"
                  className="code-inline-input"
                  data-autofocus
                  disabled={rename.busy}
                  maxLength={moving ? 1024 : 200}
                  placeholder={moving ? 'src/shared/pricing.ts' : ''}
                  value={rename.name}
                  onChange={(event) => setRename({ ...rename, name: event.target.value })}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && rename.name.trim() && rename.name.trim() !== rename.from) void prepareRename()
                  }}
                />
                </>}
                <div className="code-dialog-actions">
                  <button className="code-secondary-button" disabled={rename.busy} onClick={() => setRename(null)}>{text.codeRenameCancel}</button>
                  <button
                    className="code-primary-button"
                    data-autofocus={importOnly ? true : undefined}
                    disabled={rename.busy || (!rename.project && rename.sessionId === null) || (!importOnly && (!rename.name.trim() || rename.name.trim() === rename.from))}
                    onClick={() => void prepareRename()}
                  >
                    {rename.busy ? text.codeRenameWorking : operation ? text.projectRefactorPreview : text.codeRenamePreview}
                  </button>
                </div>
              </>
            ) : (
              api && <RenameReview key={rename.plan.planId} api={api} text={text} plan={rename.plan}
                operation={operation} from={rename.from} to={importOnly ? text.projectRefactorSummary : rename.name.trim()} activePath={rename.path}
                busy={rename.busy} error={rename.error} dirty={dirty}
                onBack={() => setRename({ ...rename, plan: null, error: null })}
                onCancel={() => setRename(null)}
                onRefresh={() => void prepareRename()}
                onApply={() => void applyRename()} />
            )}
          </div>
        </div>, document.body
      )}

      {conflictPath !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeSaveConflictTitle} ref={conflictDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeSaveConflictTitle}</h2>
            <p className="code-dialog-body">
              {text.codeSaveConflictBody.replace('{name}', baseName(conflictPath))}
            </p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={dismissConflict}>{text.codeCancel}</button>
              <button className="code-secondary-button" onClick={() => void resolveConflict('reload', '')}>
                {text.codeConflictReload}
              </button>
              <button
                className="code-danger-button"
                onClick={() => {
                  const model = modelsRef.current.get(conflictPath)
                  void resolveConflict('overwrite', model?.getValue() ?? '')
                }}
              >
                {text.codeConflictOverwrite}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
