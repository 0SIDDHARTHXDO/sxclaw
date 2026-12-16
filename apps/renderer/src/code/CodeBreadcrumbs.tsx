/**
 * CodeBreadcrumbs — the path trail above the editor (PRDIDE FR-CODE-016).
 *
 * Each crumb is a real navigator: clicking one opens a dropdown that lists that
 * directory through the codefs.listDir IPC (the same surface the Explorer
 * uses), so it always reflects what is on disk. Clicking a file entry opens it
 * in a tab; clicking a folder entry drills the dropdown into that folder. The
 * file crumb lists its PARENT, so its dropdown is a sibling switcher.
 *
 * No fake data: a slow listing, an empty folder, and an unreadable folder each
 * render their own honest state rather than a placeholder.
 */

import { ChevronRight, FileText, Folder, LoaderCircle, Lock } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodeFsTreeEntry } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { buildBreadcrumbs } from './breadcrumbs'
import { useCodeStore } from './code-store'

type LocalizedText = Record<keyof typeof en, string>

/** Directories first, then case-insensitive by name — matches the Explorer. */
const byKindThenName = (a: CodeFsTreeEntry, b: CodeFsTreeEntry): number => {
  if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
  return a.name.localeCompare(b.name)
}

export function CodeBreadcrumbs({ path, workspaceName, text }: {
  path: string
  workspaceName: string
  text: LocalizedText
}): React.JSX.Element {
  const openFile = useCodeStore((state) => state.openFile)
  const crumbs = useMemo(() => buildBreadcrumbs(path, workspaceName), [path, workspaceName])

  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const [dir, setDir] = useState('')
  const [entries, setEntries] = useState<readonly CodeFsTreeEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rootRef = useRef<HTMLElement | null>(null)
  // Guards against a stale listing overwriting a newer one when crumbs are
  // clicked (or drilled) faster than the IPC resolves.
  const fetchToken = useRef(0)

  const closeDropdown = useCallback((): void => {
    setOpenIndex(null)
    setEntries([])
    setError(null)
    setLoading(false)
  }, [])

  const loadDir = useCallback(async (target: string): Promise<void> => {
    const token = ++fetchToken.current
    setDir(target)
    setLoading(true)
    setError(null)
    const result = await window.desktopApi.codefs.listDir({ treeOnly: true, dir: target, showIgnored: false })
    if (token !== fetchToken.current) return // a newer open/drill superseded this one
    if (result.ok) {
      setEntries([...result.data.entries].sort(byKindThenName))
    } else {
      setEntries([])
      setError(result.error.message)
    }
    setLoading(false)
  }, [])

  // Outside click / Escape closes the open dropdown.
  useEffect(() => {
    if (openIndex === null) return
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) closeDropdown()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeDropdown()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openIndex, closeDropdown])

  // The active file changed while a dropdown was open — it is stale now.
  useEffect(() => {
    closeDropdown()
  }, [path, closeDropdown])

  const toggleCrumb = useCallback((index: number, target: string): void => {
    if (openIndex === index) {
      closeDropdown()
      return
    }
    setOpenIndex(index)
    void loadDir(target)
  }, [openIndex, closeDropdown, loadDir])

  const pickEntry = useCallback((entry: CodeFsTreeEntry): void => {
    if (entry.kind === 'directory') {
      void loadDir(entry.path) // drill in, keep the dropdown open
      return
    }
    closeDropdown()
    void openFile(entry.path)
  }, [loadDir, closeDropdown, openFile])

  return (
    <nav className="code-breadcrumbs" aria-label={text.codeBreadcrumbNav} ref={rootRef}>
      {crumbs.map((crumb, index) => {
        const title = crumb.isFile
          ? (crumb.filePath ?? crumb.name)
          : (crumb.listDir === '' ? workspaceName : crumb.listDir)
        return (
          <div className="code-crumb-wrap" key={`${index}:${crumb.listDir}:${crumb.name}`}>
            {index > 0 && <ChevronRight size={12} className="code-crumb-sep" aria-hidden="true" />}
            <button
              type="button"
              className="code-crumb"
              data-file={crumb.isFile}
              aria-haspopup="menu"
              aria-expanded={openIndex === index}
              title={title}
              onClick={() => toggleCrumb(index, crumb.listDir)}
            >
              {crumb.isFile
                ? <FileText size={12} className="code-crumb-icon" aria-hidden="true" />
                : <Folder size={12} className="code-crumb-icon" aria-hidden="true" />}
              <span className="code-crumb-name">{crumb.name}</span>
            </button>

            {openIndex === index && (
              <div className="code-crumb-menu" role="menu">
                <div className="code-crumb-menu-head" title={dir === '' ? workspaceName : dir}>
                  {dir === '' ? workspaceName : dir}
                </div>
                <div className="code-crumb-list">
                  {loading && (
                    <div className="code-crumb-status">
                      <LoaderCircle size={13} className="spin" /> {text.codeBreadcrumbLoading}
                    </div>
                  )}
                  {!loading && error !== null && (
                    <div className="code-crumb-status" data-error="true">{text.codeBreadcrumbError}</div>
                  )}
                  {!loading && error === null && entries.length === 0 && (
                    <div className="code-crumb-status">{text.codeBreadcrumbEmptyDir}</div>
                  )}
                  {!loading && error === null && entries.map((entry) => (
                    <button
                      type="button"
                      role="menuitem"
                      key={entry.path}
                      className="code-crumb-item"
                      data-current={crumb.filePath !== null && entry.path === crumb.filePath}
                      onClick={() => pickEntry(entry)}
                    >
                      {entry.kind === 'directory'
                        ? <Folder size={13} className="code-crumb-item-icon" aria-hidden="true" />
                        : entry.secretGuarded
                          ? <Lock size={13} className="code-crumb-item-icon code-crumb-item-lock" aria-hidden="true" />
                          : <FileText size={13} className="code-crumb-item-icon" aria-hidden="true" />}
                      <span className="code-crumb-item-name">{entry.name}</span>
                      {entry.kind === 'directory' && (
                        <ChevronRight size={12} className="code-crumb-item-arrow" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </nav>
  )
}
