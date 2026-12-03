/**
 * CodeWorkspaceSwitcher — persistent project library in the IDE title bar.
 *
 * Lists the real recents (pinned first), marks the active and missing projects,
 * and switches through the same `openFolder` service. While any tab has unsaved
 * edits, switching THIS window is disabled with the reason; opening another
 * project in a new window remains safe because it cannot touch this one.
 *
 * Session H adds the currently open native windows, focus and explicit
 * open-in-new-window actions.
 */

import { ChevronsUpDown, ExternalLink, FolderOpen, FolderX, MapPin, Monitor, Pin } from 'lucide-react'
import { useRef, useState } from 'react'
import { FloatingPanel } from '../primitives/FloatingPanel'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useWindowStore } from './window-store'
import { useDesignerStore } from './designer-store'
import { sortRecents } from './project-library'

type LocalizedText = Record<keyof typeof en, string>

const KIND_BADGE: Readonly<Record<string, string>> = {
  node: 'JS', python: 'PY', csharp: 'C#', java: 'JV', android: 'AN', flutter: 'FL', dart: 'DA',
  cpp: 'C++', c: 'C', go: 'GO', rust: 'RS', php: 'PHP', ruby: 'RB', web: 'WEB'
}

export function CodeWorkspaceSwitcher({ text }: { text: LocalizedText }): React.JSX.Element {
  const workspace = useCodeStore((state) => state.workspace)
  const recents = useCodeStore((state) => state.recents)
  const pinnedRecentIds = useCodeStore((state) => state.pinnedRecentIds)
  const dirty = useCodeStore((state) => state.dirty)
  const openFolder = useCodeStore((state) => state.openFolder)
  const windows = useWindowStore((state) => state.windows)
  const currentWindowId = useWindowStore((state) => state.currentWindowId)
  const openNew = useWindowStore((state) => state.openNew)
  const focusWindow = useWindowStore((state) => state.focus)
  const reveal = useWindowStore((state) => state.reveal)
  const [windowError, setWindowError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const designerDirty = useDesignerStore((state) => state.document?.dirty === true)
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const dirtyCount = Object.keys(dirty).length + (designerDirty ? 1 : 0)
  const ordered = sortRecents(recents, pinnedRecentIds)
  const filtered = query.trim().length === 0
    ? ordered
    : ordered.filter((recent) => `${recent.name} ${recent.rootPath}`.toLowerCase().includes(query.trim().toLowerCase()))
  const otherWindows = windows.filter((entry) => entry.id !== currentWindowId)

  const openInNewWindow = async (path: string): Promise<void> => {
    setWindowError(null)
    const outcome = await openNew(path)
    if (outcome.error !== null) setWindowError(`${text.codeWindowOpenFailed}: ${outcome.error}`)
    else setOpen(false)
  }

  const refreshLibrary = async (): Promise<void> => {
    const result = await window.desktopApi.codefs.getState()
    if (result.ok) useCodeStore.getState().applyState(result.data)
  }

  return (
    <div className="code-project-switcher">
      <button type="button" ref={ref} className="code-project-switcher-summary" title={text.codeSwitchProject} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { if (!open) void refreshLibrary(); setOpen(!open) }}>
        <span className="code-workspace-name">{workspace?.name}</span>
        <ChevronsUpDown size={12} aria-hidden="true" />
        {windows.length > 1 && (
          <span className="code-window-count" title={text.codeOpenWindows} aria-label={`${windows.length} ${text.codeOpenWindows}`}>
            {windows.length}
          </span>
        )}
      </button>
      <FloatingPanel open={open} anchor={ref} onClose={() => setOpen(false)} label={text.codeSwitchProject} className="code-project-popover" width={440}>
        {otherWindows.length > 0 && (
          <section className="code-open-windows" aria-label={text.codeOpenWindows}>
            <span className="code-section-label">{text.codeOpenWindows}</span>
            <ul className="code-project-list code-window-list">
              {otherWindows.map((entry) => (
                <li key={entry.id} className="code-window-row" data-window-id={entry.id}>
                  <button
                    type="button"
                    className="code-project-row"
                    data-window-project={entry.workspace?.path ?? ''}
                    title={entry.workspace?.path ?? text.codeOpenWindows}
                    onClick={() => {
                      void focusWindow(entry.id)
                      setOpen(false)
                    }}
                  >
                    <Monitor size={14} />
                    <span className="code-project-row-name">{entry.workspace?.name ?? 'SXCLAW'}</span>
                    <span className="code-project-row-path">{entry.workspace?.path ?? ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <span className="code-section-label">{text.codeProjectsLabel}</span>
        <input
          type="search"
          className="code-project-search"
          value={query}
          placeholder={text.codeFilterProjects}
          aria-label={text.codeFilterProjects}
          onChange={(event) => setQuery(event.target.value)}
        />
        {filtered.length === 0 ? (
          <p className="code-project-note">{text.codeRecentsEmpty}</p>
        ) : (
          <ul className="code-project-list">
            {filtered.map((recent) => {
              const current = recent.rootPath === workspace?.path
              const disabled = recent.missing || dirtyCount > 0
              return (
                <li key={recent.id} className="code-project-row-wrap">
                  <button
                    type="button"
                    className="code-project-row"
                    data-current={current}
                    data-missing={recent.missing}
                    disabled={disabled}
                    title={recent.missing ? text.codeMissing : recent.rootPath}
                    onClick={() => {
                      setOpen(false)
                      void openFolder(recent.rootPath)
                    }}
                  >
                    {recent.missing ? <FolderX size={14} /> : <FolderOpen size={14} />}
                    <span className="code-project-row-name">
                      {recent.kind !== null && recent.kind !== undefined && (
                        <span className="code-project-kind" data-kind={recent.kind}>{KIND_BADGE[recent.kind] ?? recent.kind.slice(0, 3).toUpperCase()}</span>
                      )}
                      {recent.name}
                    </span>
                    <span className="code-project-row-path">{recent.rootPath}</span>
                    {pinnedRecentIds.includes(recent.id) && <Pin size={11} aria-label={text.codePinnedProject} />}
                    {current && <span className="code-project-current">{text.codeCurrentProject}</span>}
                    {recent.missing && <span className="code-project-missing">{text.codeMissing}</span>}
                  </button>
                  <button
                    type="button"
                    className="code-icon-button code-project-reveal"
                    disabled={recent.missing}
                    title={text.codeRevealProject}
                    aria-label={`${text.codeRevealProject}: ${recent.name}`}
                    data-project-reveal={recent.rootPath}
                    onClick={() => void reveal(recent.rootPath)}
                  >
                    <MapPin size={13} />
                  </button>
                  <button
                    type="button"
                    className="code-icon-button code-project-new-window"
                    disabled={recent.missing}
                    title={text.codeOpenInNewWindow}
                    aria-label={`${text.codeOpenInNewWindow}: ${recent.name}`}
                    data-project-new-window={recent.rootPath}
                    onClick={() => void openInNewWindow(recent.rootPath)}
                  >
                    <ExternalLink size={13} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {dirtyCount > 0 && <p className="code-project-note" role="status">{text.codeSwitchBlockedDirty}</p>}
        {windowError !== null && <p className="code-project-note code-project-error" role="alert">{windowError}</p>}
        <button
          type="button"
          className="code-text-button code-project-open"
          onClick={() => {
            setOpen(false)
            void openFolder()
          }}
        >
          <FolderOpen size={13} />
          {text.codeOpenFolder}…
        </button>
      </FloatingPanel>
    </div>
  )
}
