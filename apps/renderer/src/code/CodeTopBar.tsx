/**
 * CodeTopBar — workspace identity + shell-level actions.
 *
 * Only real actions live here: open/close folder and the sidebar toggle.
 * Model selection, run controls, and the agent status pill land in their own
 * phases on this exact bar (PRDIDE §5.3) — no placeholders are rendered.
 */

import { OPEN_PROJECT_SETUP_EVENT } from './WorkspaceTrustFlow'
import { launchDesktop } from "./desktop-launch"
import { Bug, Boxes, Braces, Smartphone, Command, Eye, FileDiff, FolderOpen, GitBranch, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Play, Sparkles, Wrench, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useDebugStore } from "./debug-store"
import { usePatchStore } from './patch-store'
import { useCommandPalette } from './command-palette-store'
import { CodeLayoutMenu } from './CodeLayoutMenu'
import { CodeWorkspaceSwitcher } from './CodeWorkspaceSwitcher'
import { CodeNewProjectDialog } from './CodeNewProjectDialog'
import { CodeProjectMenu } from './CodeProjectMenu'
import { KIND_LABEL } from './language-tool'
import { workspaceFamily } from './WorkspaceTools'
import { focusedEditorPath } from './run-editor-file'

type LocalizedText = Record<keyof typeof en, string>

export function CodeTopBar({ text, onPreview }: { text: LocalizedText; onPreview: (root: string, url: string) => void }): React.JSX.Element {
  const [creating, setCreating] = useState(false)
  const workspace = useCodeStore((state) => state.workspace)
  const sidebarSide = useCodeStore((state) => state.sidebarSide)
  const sidebarCollapsed = useCodeStore((state) => state.sidebarCollapsed)
  const toggleSidebar = useCodeStore((state) => state.toggleSidebar)
  const openFolder = useCodeStore((state) => state.openFolder)
  const closeFolder = useCodeStore((state) => state.closeFolder)
  const aiDockCollapsed = useCodeStore((state) => state.aiDockCollapsed)
  const toggleAIDock = useCodeStore((state) => state.toggleAIDock)
  const activeTab = useCodeStore(focusedEditorPath)
  const requestRunFile = useCodeStore((state) => state.requestRunFile)
  const profile = useCodeStore((state) => state.profile)
  const family = workspaceFamily(profile?.primaryKind)
  const ContextIcon = family === 'mobile' ? Smartphone : family === 'desktop' ? Boxes : Braces
  const contextLabel = family === 'mobile' ? 'Devices and preview' : family === 'desktop' ? 'Build output' : 'Project languages'
  const openProjectTools = () => {
    const store = useCodeStore.getState()
    if (family === 'desktop') store.setBottomTab('build')
    else store.setSidebarTab(family === 'mobile' ? 'android' : 'languages')
  }
  const togglePalette = useCommandPalette((state) => state.toggle)
  const pendingCount = usePatchStore((state) => state.pendingCount)
  const openChanges = usePatchStore((state) => state.openPanel)
  const refreshChangesCount = usePatchStore((state) => state.refreshCount)
  const [branch, setBranch] = useState<string | null>(null)
  const [ahead, setAhead] = useState(0)
  const [behind, setBehind] = useState(0)
  // Static preview (Milestone 29). The server, the confinement and the window all
  // live in main; this is only the door to them.
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const startPreview = async (): Promise<void> => {
    if (previewBusy) return
    setPreviewBusy(true)
    setPreviewError(null)
    try {
      const result = await window.desktopApi.preview.start()
      if (!result.ok) setPreviewError(result.error.message)
      else if (result.data.status === 'running' && result.data.url && workspace && useCodeStore.getState().workspace?.path === workspace.path) onPreview(workspace.path, result.data.url)
      else if (result.data.status === 'failed') setPreviewError(result.data.error ?? text.codePreviewFailed)
    } catch (caught) {
      setPreviewError(caught instanceof Error ? caught.message : text.codePreviewFailed)
    } finally {
      setPreviewBusy(false)
    }
  }

  useEffect(() => {
    if (workspace === null) {
      setBranch(null)
      return
    }
    let cancelled = false
    const load = (): void => {
      void window.desktopApi.codegit.getStatus().then((result) => {
        if (cancelled || !result.ok) return
        setBranch(result.data.isRepo ? result.data.branch : null)
        setAhead(result.data.ahead)
        setBehind(result.data.behind)
      })
    }
    load()
    const unsubscribe = window.desktopApi.codegit.onEvent((event) => {
      if (event.type === 'status' && !cancelled) load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [workspace])

  // Keep the pending-patch badge current: on workspace change and whenever the
  // tree changes (an apply fires a tree event), re-count proposed patches.
  useEffect(() => {
    if (workspace === null) return
    void refreshChangesCount()
    const unsubscribe = window.desktopApi.codefs.onEvent((event) => {
      if (event.type === 'tree') void refreshChangesCount()
    })
    return unsubscribe
  }, [workspace, refreshChangesCount])

  return (
    <header className="code-topbar">
      <div className="code-topbar-left">
        <button
          className="code-icon-button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? text.codeExpandSidebar : text.codeCollapseSidebar}
          aria-label={sidebarCollapsed ? text.codeExpandSidebar : text.codeCollapseSidebar}
        >
          {sidebarSide === 'right'
            ? (sidebarCollapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />)
            : (sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />)}
        </button>
        <div className="code-workspace-identity">
          <CodeWorkspaceSwitcher text={text} />
          <span className="code-workspace-path" title={workspace?.path}>{workspace?.path}</span>
          {branch !== null && (
            <span className="code-topbar-branch" title={text.codeGitBranchesTitle + " · " + branch}>
              <GitBranch size={12} />
              <span>{branch}</span>
              {(ahead > 0 || behind > 0) && (
                <span className="code-git-sync-counts">
                  {ahead > 0 ? `↑${ahead}` : ''}{behind > 0 ? `↓${behind}` : ''}
                </span>
              )}
            </span>
          )}
          {profile !== null && profile.primaryKind !== null && (
            <button className="code-topbar-profile sx-project-context" type="button" onClick={openProjectTools} title={contextLabel} aria-label={contextLabel}>
              <ContextIcon size={14} aria-hidden="true" />
              <span className="code-topbar-kind">{KIND_LABEL[profile.primaryKind]}</span>
              {profile.projectCount > 1 && <span className="code-topbar-count">{profile.projectCount} {text.codeProjectsLabel}</span>}
            </button>
          )}
        </div>
      </div>
      <div className="code-topbar-actions">
        <button type="button" className="code-text-button" disabled={workspace === null} onClick={() => window.dispatchEvent(new Event(OPEN_PROJECT_SETUP_EVENT))} title="Review project tools, downloads and licences">
          <Wrench size={14} /><span>Project setup</span>
        </button>
        <button
          className="code-icon-button"
          onClick={togglePalette}
          title={text.codeCommandPalette}
          aria-label={text.codeCommandPalette}
        >
          <Command size={15} />
        </button>
        <CodeLayoutMenu text={text} />
        <button className="code-text-button" onClick={() => setCreating(true)}>{text.codeNewProject}</button>
        <CodeProjectMenu text={text} />
        <button
          className="code-text-button code-run-file"
          onClick={() => family === 'desktop' ? void launchDesktop('run', activeTab) : family === 'mobile' ? useCodeStore.getState().setSidebarTab('android') : requestRunFile()}
          disabled={family === 'general' && activeTab === null}
          title={family === 'desktop' ? 'Build and run project' : family === 'mobile' ? 'Open device run controls' : text.codeRunFile}
        >
          <Play size={13} />
          <span>{family === 'desktop' ? 'Run project' : family === 'mobile' ? 'Run on device…' : text.codeRunFile}</span>
        </button>
        {family === 'desktop' && <button className="code-text-button" onClick={() => void useDebugStore.getState().startOrContinue(activeTab)}><Bug size={13} />Debug project</button>}
        {pendingCount > 0 && (
          <button
            className="code-text-button"
            onClick={() => void openChanges()}
            title={text.codeChangesTitle}
          >
            <FileDiff size={14} />
            <span>{text.codeChangesTitle}</span>
            <span className="code-changes-badge">{pendingCount}</span>
          </button>
        )}
        <button
          className="code-icon-button"
          onClick={toggleAIDock}
          title={text.codeAIToggle}
          aria-label={text.codeAIToggle}
          aria-pressed={!aiDockCollapsed}
          data-active={!aiDockCollapsed}
        >
          <Sparkles size={15} />
        </button>
        <button className="code-text-button" onClick={() => void openFolder()}>
          <FolderOpen size={14} />
          <span>{text.codeOpenFolder}</span>
        </button>
        {(profile === null || profile.projectCount === 0 || profile.hasWeb || profile.hasNode) && <button
          className="code-text-button code-preview-action"
          onClick={() => void startPreview()}
          disabled={workspace === null || previewBusy}
          title={text.codePreviewHint}
        >
          <Eye size={14} />
          <span>{text.codePreview}</span>
        </button>}
        {previewError !== null && <span className="code-preview-error" role="status">{previewError}</span>}
        <button
          className="code-icon-button"
          onClick={() => void closeFolder()}
          title={text.codeCloseFolder}
          aria-label={text.codeCloseFolder}
        >
          <X size={15} />
        </button>
      </div>
      {creating && <CodeNewProjectDialog text={text} onClose={() => setCreating(false)} />}
    </header>
  )
}
