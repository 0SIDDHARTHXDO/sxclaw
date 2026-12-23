import { SitePreviewPane } from './SitePreviewPane'
import { RuntimeTools, useRuntimePackage, workspaceFamily } from './WorkspaceTools'
/**
 * CodeWorkspaceView — the CODE section root (PRDIDE PHASE 1).
 *
 * Layout contract: a 44px top bar over a body row of [activity bar |
 * sidebar | editor host]. The sidebar resizes by dragging its right edge;
 * the width persists per workspace through the code store. When no folder
 * is open the whole body is the landing surface — no half-empty IDE frame.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { workspaceErrorToSx } from './codeErrorModel'
import { CodeActivityBar } from './CodeActivityBar'
import { ExtensionDock } from './ExtensionDock'
import { CodeAIDock } from './CodeAIDock'
import { useAgentStore } from './agent-store'
import { WorkspaceTrustFlow } from './WorkspaceTrustFlow'
import { CodeBottomPanel } from './CodeBottomPanel'
import { CodeStatusBar } from './CodeStatusBar'
import { CodeChangesView } from './CodeChangesView'
import { CodeCommandPalette } from './CodeCommandPalette'
import { CodeDesignerPanel } from './CodeDesignerPanel'
import { CodeDesignerView } from './CodeDesignerView'
import { CodeAIFloatingAction } from './CodeAIFloatingAction'
import { CodeMarketplace } from './CodeMarketplace'
import { CodeEditorHost } from './CodeEditorHost'
import { useEditorDraft } from './editor-draft'
import { CodeExtensionViewHost } from './CodeExtensionViewHost'
import { CodeExtensionPromptHost } from './CodeExtensionPromptHost'
import { CodeExplorer } from './CodeExplorer'
import { CodeLanding } from './CodeLanding'
import { CodeNotifications } from './CodeNotifications'
import { CodeSearchPanel } from './CodeSearchPanel'
import { CodeSettingsPanel } from './CodeSettingsPanel'
import { CodeTopBar } from './CodeTopBar'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { useNotificationStore } from './notification-store'
import { usePatchStore } from './patch-store'
import { useCommandPalette } from './command-palette-store'
import { useDebugStore } from './debug-store'
import { useDesignerStore } from './designer-store'
import { supportsVsCodeExtensions, visibleActivityTabs } from './workspace-profile'
import { contributedContainers, findContainerByTab, safeKeybindings, whenContext } from './extension-ui'
import { evaluateWhenClause, matchesKeybindingChord, parseKeybindingChord } from '@openassist/shared-contracts'
import { useExtensionsStore } from './extensions-store'
import { useExtensionTreeStore } from './extension-tree-store'
import { useOutputStore } from './output-store'
import { useExtensionPromptStore } from './extension-prompt-store'
import { useAIDockStore } from './ai-store'
import { useAIActionStore } from './ai-action-store'
import { clearExtensionAssetCache } from './extension-assets'
import { refreshExtensionActivation } from './extension-activation'

import { useMarketplaceStore } from './marketplace-store'
import { useWindowStore } from './window-store'
import { setCodeDirtyCount, setDesignerDirtyCount } from '../window-close-bridge'
import { useMotionMode } from '../motion/useMotionMode'

// Keep Explorer synchronous. Opening a tool loads just that panel, without
// suspending the editor, terminal or agent conversation alongside it.
const CodeAndroidPanel = lazy(() => import('./CodeAndroidPanel').then(m => ({ default: m.CodeAndroidPanel })))
const CodeLanguagesPanel = lazy(() => import('./CodeLanguagesPanel').then(m => ({ default: m.CodeLanguagesPanel })))
const CodeDebugPanel = lazy(() => import('./CodeDebugPanel').then(m => ({ default: m.CodeDebugPanel })))
const CodeExtensionsPanel = lazy(() => import('./CodeExtensionsPanel').then(m => ({ default: m.CodeExtensionsPanel })))
const CodeGitPanel = lazy(() => import('./CodeGitPanel').then(m => ({ default: m.CodeGitPanel })))

type LocalizedText = Record<keyof typeof en, string>

export function CodeWorkspaceView({ text, setupBlocked = false }: { text: LocalizedText; setupBlocked?: boolean }): React.JSX.Element {
  // Subscribes the workbench to the resolved motion mode and reflects it onto
  // <html data-motion> before any Settings change.
  useMotionMode()
  const hydrated = useCodeStore((state) => state.hydrated)
  const workspace = useCodeStore((state) => state.workspace)
  const [webPreview, setWebPreview] = useState<{root: string; url: string} | null>(null)
  const [previewRevision, setPreviewRevision] = useState(0)
  const visiblePreview = webPreview?.root === workspace?.path ? webPreview : null
  useEffect(() => {
    setWebPreview(null)
    return window.desktopApi.preview.onEvent(state => {
      if (state.status !== 'running') setWebPreview(null)
    })
  }, [workspace?.path])

  const sidebarTab = useCodeStore((state) => state.sidebarTab)
  const sidebarSide = useCodeStore((state) => state.sidebarSide)
  const sidebarWidth = useCodeStore((state) => state.sidebarWidth)
  const sidebarCollapsed = useCodeStore((state) => state.sidebarCollapsed)
  const lastError = useCodeStore((state) => state.lastError)
  const hydrate = useCodeStore((state) => state.hydrate)
  const applyState = useCodeStore((state) => state.applyState)
  const noteTreeEvent = useCodeStore((state) => state.noteTreeEvent)
  const setSidebarWidth = useCodeStore((state) => state.setSidebarWidth)
  const aiDockCollapsed = useCodeStore((state) => state.aiDockCollapsed)
  const aiDockWidth = useCodeStore((state) => state.aiDockWidth)
  const setAIDockWidth = useCodeStore((state) => state.setAIDockWidth)
  const dismissError = useCodeStore((state) => state.dismissError)
  const profile = useCodeStore((state) => state.profile)
  const toolOverrides = useCodeStore((state) => state.toolOverrides)
  const refreshProfile = useCodeStore((state) => state.refreshProfile)
  const treeVersion = useCodeStore((state) => state.treeVersion)
  const pinnedViewKeys = useCodeStore((state) => state.pinnedViewKeys)
  const extensionsState = useExtensionsStore((state) => state.state)
  const changesOpen = usePatchStore((state) => state.open)
  const settingsOpen = useCodeSettings((state) => state.panelOpen)
  const extensionsAllowed = supportsVsCodeExtensions(profile)
  useEffect(() => {
    void refreshExtensionActivation()
    if (!extensionsAllowed) {
      useMarketplaceStore.getState().closeMarketplace()
      useExtensionPromptStore.getState().reset()
      void useExtensionsStore.getState().deactivateHost()
    }
  }, [extensionsAllowed])
  // §31: the store keeps a locale-free op id (+ file) and the normalized cause.
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(() => (lastError === null ? null : workspaceErrorToSx(lastError, text)), [lastError, text])

  const bodyRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const previousWorkspace = useRef<string | null>(null)
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    void hydrate()
    // Extensions hydrate once for the section: the activity rail and palette must show
    // installed contributions even when the Extensions panel was never opened.
    if (useExtensionsStore.getState().state === null) void useExtensionsStore.getState().load()
    const stopHosts = useExtensionsStore.getState().subscribeHost()
    const stopTree = useExtensionTreeStore.getState().start()
    const stopOutput = useOutputStore.getState().start()
    const stopPrompts = useExtensionPromptStore.getState().start()
    const stopWindows = useWindowStore.getState().start()
    // Code settings hydrate once for the section; they apply live from the store.
    void useCodeSettings.getState().hydrate()
    // Start the rate-limited notification surface (FR-073). Idempotent: it
    // subscribes to task/agent/chat terminal events once for the section.
    useNotificationStore.getState().start()
    // Start the DAP debug surface (breakpoint map + live sessions). Idempotent:
    // it subscribes to window.desktopApi.dap.onEvent once, so the Monaco glyph
    // gutter and the Debug view share one live store.
    useDebugStore.getState().start()
    return () => {
      stopHosts()
      stopTree()
      stopOutput()
      stopPrompts()
      stopWindows()
    }
  }, [hydrate])

  // The always-mounted shell needs the real unsaved count to guard a native
  // window close; it never imports this chunk just to read it.
  useEffect(() => {
    const publish = (): void => {
      setCodeDirtyCount(Object.keys(useCodeStore.getState().dirty).length)
      setDesignerDirtyCount(useDesignerStore.getState().document?.dirty === true ? 1 : 0)
    }
    publish()
    const unsubscribeCode = useCodeStore.subscribe(publish)
    const unsubscribeDesigner = useDesignerStore.subscribe(publish)
    return () => {
      unsubscribeCode()
      unsubscribeDesigner()
      setCodeDirtyCount(0)
      setDesignerDirtyCount(0)
    }
  }, [])

  useEffect(() => {
    return window.desktopApi.codefs.onEvent((event) => {
      if (event.type === 'state') applyState(event.state)
      else if (event.type === 'tree') {
        noteTreeEvent()
        if (event.origin === 'self') setPreviewRevision(value => value + 1)
      } else if (event.type === 'web-preview') {
        if (event.workspace === useCodeStore.getState().workspace?.path) setWebPreview({root: event.workspace, url: event.url})
      }
      else {
        const code = useCodeStore.getState()
        if (event.workspace !== code.workspace?.path) return
        const previous = useEditorDraft.getState().current
        if (!event.file) {
          if (previous?.id === event.id) useEditorDraft.setState({ current: null })
          return
        }
        useEditorDraft.setState({ current: event, newPath: event.file.kind === 'create' ? event.file.path : null })
        if (previous?.id !== event.id || previous.file?.path !== event.file.path) {
          // Reveal a different file, but keep the developer's existing cursor,
          // selection and scroll when this draft already targets their editor.
          if (event.file.kind !== 'create' && (code.activeTab !== event.file.path || code.focusedGroup !== 'primary')) {
            code.setFocusedGroup('primary')
            void code.requestReveal(event.file.path, event.file.line, 1)
          }
        }
      }
    })
  }, [applyState, noteTreeEvent])

  // Adaptive tools read the REAL project list. Re-read on workspace switch and,
  // debounced, when files change (a new package.json changes the relevant tools).
  const lastProfileRoot = useRef<string | null>(null)
  useEffect(() => {
    const root = workspace?.path ?? null
    if (root !== lastProfileRoot.current) {
      lastProfileRoot.current = root
      if (root) void refreshProfile()
      return
    }
    if (!root) return
    const timer = window.setTimeout(() => { void refreshProfile() }, 400)
    return () => window.clearTimeout(timer)
  }, [treeVersion, workspace?.path, refreshProfile])

  // A workspace switch invalidates host sessions and tree handles. Reset the view cache
  // when the real root changes; the next open re-activates through the production host.
  useEffect(() => {
    useExtensionTreeStore.getState().resetAll()
    useOutputStore.getState().reset()
    useExtensionPromptStore.getState().reset()
    // Conversations, context and proposals are workspace-scoped; never carry a
    // previous project's transcript or patch into the new folder.
    useAIActionStore.getState().resetForWorkspace()
    void useAIDockStore.getState().resetForWorkspace()
    void useAgentStore.getState().resetForWorkspace()
    useDesignerStore.getState().resetForWorkspace()
    usePatchStore.getState().resetForWorkspace()
    useEditorDraft.setState({ current: null, newPath: null })
    void usePatchStore.getState().refreshCount()
    // Startup A12: one bounded switch transition, self-cleaning, skipped for the
    // very first mount (that is the entrance animation, not a switch).
    const root = rootRef.current
    const isFirstMount = previousWorkspace.current === null
    previousWorkspace.current = workspace?.path ?? null
    if (!isFirstMount && root !== null) {
      root.setAttribute('data-switching', 'true')
      const timer = window.setTimeout(() => root.removeAttribute('data-switching'), 380)
      return () => {
        window.clearTimeout(timer)
        root.removeAttribute('data-switching')
      }
    }
    return undefined
  }, [workspace?.path])

  // Disable/uninstall cleanup: a removed extension's cached rows must never linger.
  useEffect(() => {
    const enabled = new Set((extensionsState?.installed ?? []).filter((extension) => extension.enabled).map((extension) => extension.id))
    const views = useExtensionTreeStore.getState().views
    for (const key of Object.keys(views)) {
      const extensionId = key.split('::')[0]
      if (extensionId !== undefined && !enabled.has(extensionId)) {
        useExtensionTreeStore.getState().resetExtension(extensionId)
        clearExtensionAssetCache(extensionId)
      }
    }
  }, [extensionsState])

  // A hidden tool never leaves the sidebar empty: render Explorer (and Terminal
  // below) until the user chooses another visible tool. The saved tab is kept.
  const visibleTabs = useMemo(() => visibleActivityTabs(profile, toolOverrides), [profile, toolOverrides])
  const extensionContainers = useMemo(
    () => supportsVsCodeExtensions(profile) ? contributedContainers(extensionsState, pinnedViewKeys) : [],
    [extensionsState, pinnedViewKeys, profile]
  )
  const visibleExtensionContainers = extensionContainers.filter(
    (container) => (toolOverrides[container.tabId] ?? 'auto') !== 'hide'
  )
  const activeExtensionContainer = findContainerByTab(visibleExtensionContainers, sidebarTab)
  const runtimePackage = useRuntimePackage(sidebarTab)
  const runtimeName = extensionsAllowed ? runtimePackage?.name ?? null : null
  const effectiveSidebarTab = runtimeName !== null || (visibleTabs as readonly string[]).includes(sidebarTab) || activeExtensionContainer !== null
    ? sidebarTab
    : 'explorer'

  // Ctrl+` toggles the bottom dock; Ctrl+Alt+B toggles the AI dock.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        useCodeStore.getState().toggleAIDock()
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '`') {
        event.preventDefault()
        useCodeStore.getState().toggleBottom()
      }
      // Ctrl+Shift+C opens the patch review surface (the Changes overlay).
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        void usePatchStore.getState().openPanel()
      }
      // Ctrl+, opens the code settings overlay (the familiar IDE shortcut).
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        useCodeSettings.getState().togglePanel()
      }
      // Ctrl+Shift+P opens the command palette (the familiar IDE shortcut).
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        useCommandPalette.getState().toggle()
      }
      if (event.defaultPrevented) return
      // Contributed keybindings are honoured ONLY while CODE is mounted and never while
      // typing in a field. Chords that shadow IDE standards are filtered in extension-ui.
      const target = event.target
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null) return
      const extensionsState = useExtensionsStore.getState().state
      if (extensionsState === null) return
      const code = useCodeStore.getState()
      if (!supportsVsCodeExtensions(code.profile)) return
      const containers = contributedContainers(extensionsState, code.pinnedViewKeys)
      const container = findContainerByTab(containers, code.sidebarTab)
      const activeView = container?.views[0]?.view.id
      const context = whenContext({
        workspaceFolderCount: code.workspace === null ? 0 : 1,
        workspaceName: code.workspace?.name ?? null,
        view: activeView ?? null,
        resourceExtname: code.activeTab === null ? null : `.${code.activeTab.split('.').pop() ?? ''}`
      })
      const isMac = navigator.platform.toLowerCase().includes('mac')
      for (const binding of safeKeybindings(extensionsState, isMac)) {
        if (!evaluateWhenClause(binding.when, context)) continue
        const chord = parseKeybindingChord(binding.chord)
        if (chord === null || !matchesKeybindingChord(chord, event)) continue
        event.preventDefault()
        void useExtensionsStore.getState().runContributed(binding.extensionId, binding.command, [], `onCommand:${binding.command}`)
        break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const onResizeStart = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragState.current = { startX: event.clientX, startWidth: useCodeStore.getState().sidebarWidth }
    const onMove = (moveEvent: PointerEvent): void => {
      const drag = dragState.current
      if (drag === null) return
      setSidebarWidth(drag.startWidth + (moveEvent.clientX - drag.startX) * (sidebarSide === 'right' ? -1 : 1))
    }
    const onUp = (): void => {
      dragState.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }, [setSidebarWidth, sidebarSide])

  const sidebarContent = (
    <aside
      className="code-sidebar"
      style={{ width: sidebarWidth }}
      aria-label={runtimeName ?? activeExtensionContainer?.container.title ?? (effectiveSidebarTab === 'explorer' ? text.codeExplorer : effectiveSidebarTab === 'search' ? text.codeSearch : effectiveSidebarTab === 'debug' ? text.codeDebug : effectiveSidebarTab === 'android' ? text.codeAndroid : effectiveSidebarTab === 'extensions' ? text.codeExtensions : effectiveSidebarTab === 'languages' ? text.codeLanguages : effectiveSidebarTab === 'designer' ? text.codeDesigner : text.codeGit)}
    >
      <Suspense fallback={<p role="status" style={{ padding: 12, margin: 0 }}>{text.codeLoading}</p>}>
        {runtimeName && runtimePackage ? <RuntimeTools key={workspace?.path + runtimePackage.id} pkg={runtimePackage}/> : effectiveSidebarTab === 'explorer' ? (
          <CodeExplorer text={text} />
        ) : effectiveSidebarTab === 'search' ? (
          <CodeSearchPanel text={text} />
        ) : effectiveSidebarTab === 'debug' ? (
          <CodeDebugPanel text={text} />
        ) : effectiveSidebarTab === 'android' ? (
          <CodeAndroidPanel text={text} />
        ) : effectiveSidebarTab === 'designer' ? (
          <CodeDesignerPanel text={text} />
        ) : effectiveSidebarTab === 'extensions' ? (
          <CodeExtensionsPanel text={text} />
        ) : effectiveSidebarTab === 'languages' ? (
          <CodeLanguagesPanel text={text} />
        ) : activeExtensionContainer !== null ? (
          <CodeExtensionViewHost container={activeExtensionContainer} text={text} />
        ) : (
          <CodeGitPanel text={text} />
        )}
      </Suspense>
    </aside>
  )
  const sidebarDivider = (
    <div
      className="code-sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={text.codeResizeSidebar}
      tabIndex={0}
      aria-valuemin={180}
      aria-valuemax={520}
      aria-valuenow={sidebarWidth}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const direction = event.key === 'ArrowRight' ? 1 : -1
        setSidebarWidth(sidebarWidth + direction * (sidebarSide === 'right' ? -16 : 16))
      }}
      onPointerDown={onResizeStart}
    />
  )
  const sidebar = !sidebarCollapsed && (sidebarSide === 'left'
    ? <>{sidebarContent}{sidebarDivider}</>
    : <>{sidebarDivider}{sidebarContent}</>)

  return (
    <div className="code-root" role="main" id="stage-main" tabIndex={-1}>
      {/* Dedicated post-open flow: TRUST prompt for a read-only folder, then the
          DEPENDENCIES installer for the toolchains the detected projects need. */}
      {workspace !== null && <WorkspaceTrustFlow text={text} workspacePath={workspace.path} suspended={setupBlocked} />}
      {workspace === null ? (
        hydrated ? <CodeLanding text={text} /> : <div className="code-boot" aria-busy="true" />
      ) : (
        <div className="code-ide" data-family={workspaceFamily(profile?.primaryKind)} data-sidebar-side={sidebarSide} ref={rootRef}>
          <CodeTopBar text={text} onPreview={(root, url) => setWebPreview({root, url})} />
          <div className="code-ide-body" ref={bodyRef}>
            <CodeActivityBar text={text} />
            {sidebarSide === 'left' && sidebar}
            <div className="code-editor-column">
            <div className="code-editor-shell" data-preview-open={!!visiblePreview}>
              <div className="ide-source-frame">
                <CodeEditorHost text={text} />
                <CodeDesignerView text={text} />
              </div>
              {visiblePreview && <SitePreviewPane key={visiblePreview.root + visiblePreview.url} url={visiblePreview.url} revision={previewRevision}
                reload={() => setPreviewRevision(n => n + 1)}
                close={() => { setWebPreview(null); void window.desktopApi.preview.stop() }} />}

            </div>
            <CodeBottomPanel text={text} />
            </div>
            {sidebarSide === 'right' && sidebar}
            {aiDockCollapsed && <CodeAIFloatingAction text={text} />}
            {!aiDockCollapsed && (
              <>
                <div
                  className="code-sidebar-resizer"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={text.codeResizeAIDock}
                  onPointerDown={(event) => {
                    event.preventDefault()
                    const startX = event.clientX
                    const startWidth = useCodeStore.getState().aiDockWidth
                    const onMove = (moveEvent: PointerEvent): void => {
                      setAIDockWidth(startWidth + (startX - moveEvent.clientX))
                    }
                    const onUp = (): void => {
                      window.removeEventListener('pointermove', onMove)
                      window.removeEventListener('pointerup', onUp)
                    }
                    window.addEventListener('pointermove', onMove)
                    window.addEventListener('pointerup', onUp)
                  }}
                />
                <aside className="code-ai-sidebar" style={{ width: aiDockWidth }} aria-label={text.codeAIDock}>
                  {extensionsAllowed && <ExtensionDock key={workspace?.path} />}
                  <CodeAIDock text={text} />
                </aside>
              </>
            )}
          </div>
          <CodeStatusBar text={text} />
          {changesOpen && <CodeChangesView text={text} />}
          {supportsVsCodeExtensions(profile) && <CodeMarketplace text={text} />}
          {settingsOpen && <CodeSettingsPanel text={text} />}
        </div>
      )}
      {errorRecord !== null && (
        // The positioned toast shell stays; the card inside owns role="alert".
        <div className="code-toast code-toast--anatomy">
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            error={errorRecord}
            chrome={errorChrome}
            onDismiss={dismissError}
          />
        </div>
      )}
      <CodeNotifications text={text} />
      {supportsVsCodeExtensions(profile) && <CodeExtensionPromptHost text={text} />}
      <CodeCommandPalette text={text} />
    </div>
  )
}

