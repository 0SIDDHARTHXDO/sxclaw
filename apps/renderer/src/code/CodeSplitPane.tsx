/**
 * CodeSplitPane — the secondary editor group of a split (PRDIDE FR-CODE-015).
 *
 * A split is a SECOND view over a subset of the open tabs (the store keeps
 * `split.tabs ⊆ openTabs`), so this pane never owns a file's lifetime: it
 * borrows the SAME Monaco model the primary host created for that path. Editing
 * in either pane updates the one shared model, so both views stay in sync and
 * there is a single dirty state per file. The pane creates and disposes only
 * its own editor instance — never a model — which is why it takes the host's
 * live model registry by ref and re-binds whenever the host bumps `registryNonce`.
 */

import { languageIdForPath as tabLanguage } from './editor-language'
import { bindEditorCurrent, EditorCurrent } from './EditorCurrent'
import { FileText, Lock, PanelLeftClose, Pin, ShieldAlert, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as MonacoNamespace from 'monaco-editor'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import type { MonacoApi } from './monaco-setup'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { useDebugStore } from './debug-store'
import type { InlineEditSelection } from './inline-edit'
import { baseName } from './base-name'

type LocalizedText = Record<keyof typeof en, string>
/** DataTransfer MIME carrying a tab's path when dragging between editor groups. */
export const TAB_MIME = 'application/x-code-tab'

interface CodeSplitPaneProps {
  readonly api: MonacoApi
  readonly editorRef: React.MutableRefObject<MonacoNamespace.editor.IStandaloneCodeEditor | null>
  readonly onFormat: () => Promise<void>
  readonly onLint: () => Promise<void>
  readonly models: React.MutableRefObject<Map<string, MonacoNamespace.editor.ITextModel>>
  /** Bumped by the host after its model registry changes, so we re-bind then. */
  readonly registryNonce: number
  readonly text: LocalizedText
  readonly onInlineEdit: (selection: InlineEditSelection) => void
  readonly autoSave: 'off' | 'afterDelay' | 'onFocusChange'
  readonly onSavePath: (path: string) => Promise<void>
}

export function CodeSplitPane({ api, editorRef, onFormat, onLint, models, registryNonce, text, onInlineEdit, autoSave, onSavePath }: CodeSplitPaneProps): React.JSX.Element {
  const split = useCodeStore((state) => state.split)
  const dirty = useCodeStore((state) => state.dirty)
  const fileCache = useCodeStore((state) => state.fileCache)
  const pinnedTabs = useCodeStore((state) => state.pinnedTabs)
  const focusedGroup = useCodeStore((state) => state.focusedGroup)
  const toggleBreakpointNonce = useCodeStore((state) => state.toggleBreakpointNonce)
  const handledBreakpointNonce = useRef(toggleBreakpointNonce)
  const pinnedSet = useMemo(() => new Set(pinnedTabs), [pinnedTabs])
  const setSplitActiveTab = useCodeStore((state) => state.setSplitActiveTab)
  const closeSplitTab = useCodeStore((state) => state.closeSplitTab)
  const reorderSplitTab = useCodeStore((state) => state.reorderSplitTab)
  const addToSplit = useCodeStore((state) => state.addToSplit)
  const closeSplit = useCodeStore((state) => state.closeSplit)
  const setFocusedGroup = useCodeStore((state) => state.setFocusedGroup)

  const activeTab = split?.activeTab ?? null
  const tabs = split?.tabs ?? []
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewStatesRef = useRef(new Map<string, MonacoNamespace.editor.ICodeEditorViewState>())
  const boundPathRef = useRef<string | null>(null)
  const [boundDocument, setBoundDocument] = useState<string | null>(null)
  const activeTabRef = useRef<string | null>(null)
  activeTabRef.current = activeTab
  const openInlineEditRef = useRef(onInlineEdit)
  openInlineEditRef.current = onInlineEdit
  const [dragOver, setDragOver] = useState<string | null>(null)

  // The pane's own editor instance, created once and disposed when the split
  // collapses (this component unmounts). Theme is global in Monaco, so the
  // host's setTheme already covers this editor — no theme effect needed here.
  useEffect(() => {
    if (containerRef.current === null || editorRef.current !== null) return
    const initial = useCodeSettings.getState().settings.editor
    const editor = api.monaco.editor.create(containerRef.current, {
      automaticLayout: true,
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
      glyphMargin: true,
      padding: { top: 8 },
      theme: api.themeForShell(useShellStore.getState().theme)
    })
    editor.addCommand(api.monaco.KeyMod.CtrlCmd | api.monaco.KeyCode.KeyS, () => {
      useCodeStore.getState().requestSaveActive()
    })
    const { KeyCode, KeyMod } = api.monaco
    editor.addCommand(KeyCode.F5, () => useDebugStore.getState().startOrContinue(activeTabRef.current))
    editor.addCommand(KeyMod.Shift | KeyCode.F5, () => useDebugStore.getState().stopActive())
    editor.addCommand(KeyCode.F10, () => useDebugStore.getState().step('step-over'))
    editor.addCommand(KeyCode.F11, () => useDebugStore.getState().step('step-in'))
    editor.addCommand(KeyMod.Shift | KeyCode.F11, () => useDebugStore.getState().step('step-out'))
    editor.addAction({
      id: 'openassist.debug.toggleBreakpoint.split',
      label: text.codeCmdDebugToggleBreakpoint,
      keybindings: [api.monaco.KeyCode.F9],
      run: () => useCodeStore.getState().requestToggleBreakpoint()
    })
    const publishSelection = (): void => {
      if (useCodeStore.getState().focusedGroup !== 'secondary') return
      const selection = editor.getSelection()
      const model = editor.getModel()
      const path = activeTabRef.current
      const position = editor.getPosition()
      useCodeStore.getState().setCursorPosition(position === null ? null : { lineNumber: position.lineNumber, column: position.column })
      useCodeStore.getState().setActiveLanguage(model?.getLanguageId() ?? null)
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
    editor.onDidFocusEditorWidget(() => {
      useCodeStore.getState().setFocusedGroup('secondary')
      publishSelection()
    })
    editor.onDidChangeCursorSelection(publishSelection)
    editor.onMouseDown(event => {
      if (event.target.type !== api.monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return
      const path = activeTabRef.current
      const line = event.target.position?.lineNumber
      if (path !== null && line !== undefined) useDebugStore.getState().toggleBreakpoint(path, line)
    })
    bindEditorCurrent(editor, containerRef.current)
    editorRef.current = editor
    return () => {
      editor.dispose()
      editorRef.current = null
      boundPathRef.current = null
      setBoundDocument(null)
    }
  }, [api])

  useEffect(() => {
    const editor = editorRef.current
    if (editor === null) return
    const format = editor.addAction({
      id: 'openassist.formatDocument.split', label: text.codeFormatDocument,
      keybindings: [api.monaco.KeyMod.Shift | api.monaco.KeyMod.Alt | api.monaco.KeyCode.KeyF],
      contextMenuGroupId: 'modification', contextMenuOrder: 1,
      run: () => onFormat()
    })
    const lint = editor.addAction({
      id: 'openassist.lintDocument.split', label: text.codeLintFile,
      contextMenuGroupId: 'modification', contextMenuOrder: 2,
      run: () => onLint()
    })
    return () => { format.dispose(); lint.dispose() }
  }, [api, editorRef, onFormat, onLint, text.codeFormatDocument, text.codeLintFile])

  useEffect(() => {
    if (toggleBreakpointNonce === handledBreakpointNonce.current) return
    handledBreakpointNonce.current = toggleBreakpointNonce
    if (useCodeStore.getState().focusedGroup !== 'secondary') return
    const path = activeTabRef.current
    const position = editorRef.current?.getPosition()
    if (path !== null && position != null) useDebugStore.getState().toggleBreakpoint(path, position.lineNumber)
  }, [toggleBreakpointNonce])

  useEffect(() => {
    const editor = editorRef.current
    if (editor === null || autoSave !== 'onFocusChange') return
    const listener = editor.onDidBlurEditorWidget(() => {
      const path = boundPathRef.current
      if (path !== null) void onSavePath(path)
    })
    return () => listener.dispose()
  }, [api, autoSave, onSavePath])
  // Bind the shared model for the split's active tab. The host owns model
  // creation/disposal (its registry), so we only ever read one from the ref and
  // re-bind when the split focus changes or the host signals a registry change.
  // Per-path view state is preserved so scroll/cursor survive a tab switch.
  useEffect(() => {
    const editor = editorRef.current
    if (editor === null) return
    const prev = boundPathRef.current
    if (prev !== null && prev !== activeTab) {
      const saved = editor.saveViewState()
      if (saved !== null) viewStatesRef.current.set(prev, saved)
    }
    const model = activeTab === null ? null : models.current.get(activeTab) ?? null
    const changed = editor.getModel() !== model
    if (changed) editor.setModel(model)
    if (changed && model !== null && activeTab !== null) {
      const restore = viewStatesRef.current.get(activeTab)
      if (restore !== undefined) editor.restoreViewState(restore)
    }
    boundPathRef.current = activeTab
    setBoundDocument(model === null ? null : activeTab)
  }, [activeTab, registryNonce, fileCache, models, api])



  // Inline editing (FR-CODE-047): Ctrl+I / "Edit with AI" in the split pane too.
  useEffect(() => {
    const editor = editorRef.current
    if (editor === null) return
    const action = editor.addAction({
      id: 'openassist.inlineEdit.split',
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
  }, [api, text.codeInlineEditTitle])
  return (
    <div
      className="code-split-pane"
      data-focused={focusedGroup === 'secondary'}
      onMouseDown={() => setFocusedGroup('secondary')}
    >
      <div className="code-split-header">
        <span className="code-split-title">{text.codeSplitTitle}</span>
        <button className="code-icon-button code-lint-button" disabled={boundDocument === null || boundDocument !== activeTab}
          onClick={() => void onLint()} title={text.codeLintFile} aria-label={text.codeLintFile}>
          <ShieldAlert size={12} />
        </button>
        <button className="code-icon-button code-format-button" disabled={boundDocument === null || boundDocument !== activeTab}
          onClick={() => void onFormat()} title={text.codeFormatDocument} aria-label={text.codeFormatDocument}>
          <Wand2 size={12} />
        </button>
        <button
          className="code-icon-button"
          onClick={closeSplit}
          title={text.codeSplitClose}
          aria-label={text.codeSplitClose}
        >
          <PanelLeftClose size={12} />
        </button>
      </div>
      <div
        className="code-tabstrip"
        role="tablist"
        aria-label={text.codeSplitTitle}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(TAB_MIME)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(event) => {
          const from = event.dataTransfer.getData(TAB_MIME)
          if (from.length > 0 && !tabs.includes(from)) addToSplit(from)
          setDragOver(null)
        }}
      >
        {tabs.map((path) => {
          const secret = fileCache[path]?.secretGuarded === true
          const pinned = pinnedSet.has(path)
          return (
            <div
              key={path}
              className="code-tab"
              role="tab"
              aria-selected={path === activeTab}
              data-active={path === activeTab}
              data-dragover={dragOver === path}
              title={path}
              draggable
              onClick={() => setSplitActiveTab(path)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(TAB_MIME, path)
              }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(TAB_MIME)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dragOver !== path) setDragOver(path)
              }}
              onDragLeave={() => setDragOver((current) => (current === path ? null : current))}
              onDrop={(event) => {
                event.preventDefault()
                event.stopPropagation()
                const from = event.dataTransfer.getData(TAB_MIME)
                if (from.length > 0 && from !== path) {
                  if (tabs.includes(from)) reorderSplitTab(from, path)
                  else addToSplit(from)
                }
                setDragOver(null)
              }}
              onDragEnd={() => setDragOver(null)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') setSplitActiveTab(path)
              }}
              tabIndex={0}
            >
              {secret
                ? <Lock size={12} className="code-tab-secret" />
                : pinned
                  ? <Pin size={12} className="code-tab-pin" aria-label={text.codeTabPinnedLabel} />
                  : <FileText size={12} className="code-tab-icon" data-syntax={tabLanguage(path)} />}
              <span className="code-tab-name">{baseName(path)}</span>
              {dirty[path] === true && <span className="code-tab-dirty" aria-label={text.codeUnsaved} />}
              <button
                className="code-tab-close"
                onClick={(event) => {
                  event.stopPropagation()
                  closeSplitTab(path)
                }}
                aria-label={`${text.codeTabClose}: ${path}`}
              >
                <X size={11} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="code-editor-surface">
        <EditorCurrent />
        <div ref={containerRef} className="code-monaco-host" data-visible={activeTab !== null} />
      </div>
    </div>
  )
}
