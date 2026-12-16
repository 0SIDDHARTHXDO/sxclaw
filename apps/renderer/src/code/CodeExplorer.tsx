import { copyText } from '../copy-text'
/**
 * CodeExplorer — lazy-loaded workspace tree (PRDIDE FR-CODE-007…012).
 *
 * Design points:
 *  - Children are fetched one directory at a time and cached per dir; the
 *    watcher (treeVersion in the store) refetches exactly the dirs already
 *    shown, so an external change refreshes the tree without collapsing it.
 *  - Every mutation (create/rename/delete) goes through the codefs IPC
 *    surface, then reloads only the affected parent directory.
 *  - Secret-guarded files carry a lock badge (FR-CODE-012). Ignored
 *    directories (node_modules, …) are hidden until toggled on.
 */

import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  Image,
  LoaderCircle,
  Lock,
  RefreshCw,
  Sparkles
} from 'lucide-react'
import { languageIdForPath } from './editor-language'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodeFsTreeEntry } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codeExplorerErrorToSx, type CodeExplorerOp } from './codeErrorModel'
import { useDialogFocus } from '../useDialogFocus'
import { CodeContextMenu, type CodeMenuItem } from './CodeContextMenu'
import { CodeProjectHierarchy } from './CodeProjectHierarchy'
import { useCodeStore } from './code-store'
import { usePatchStore } from './patch-store'

type LocalizedText = Record<keyof typeof en, string>

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp'])
const CODE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rs', 'go', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'html', 'css', 'scss', 'vue', 'svelte'])

function fileIcon(entry: CodeFsTreeEntry): typeof FileText {
  if (entry.kind === 'directory') return Folder
  if (entry.secretGuarded) return Lock
  const extension = entry.name.split('.').pop()?.toLowerCase() ?? ''
  if (extension === 'json' || entry.name.endsWith('.jsonc')) return FileJson2
  if (IMAGE_EXTENSIONS.has(extension)) return Image
  if (CODE_EXTENSIONS.has(extension) || languageIdForPath(entry.path) !== 'plaintext') return FileCode2
  return FileText
}

const parentDirOf = (path: string): string => path.split('/').slice(0, -1).join('/')
const joinRel = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`)

/** Custom drag payload for explorer moves — the source entry's workspace path. */
const DRAG_MIME = 'application/x-sxclaw-path'

/**
 * Is `toDir` a legal drop target for `source`? Rejects a no-op (dropping into
 * the folder the entry already lives in) and, for a directory, dropping it
 * into itself or any of its own descendants — the same shapes the service
 * refuses, checked here so the UI never invites an impossible drop.
 */
const canDrop = (source: CodeFsTreeEntry, toDir: string): boolean => {
  if (parentDirOf(source.path) === toDir) return false
  if (source.kind === 'directory') {
    if (toDir === source.path) return false
    if (toDir.startsWith(`${source.path}/`)) return false
  }
  return true
}

type InlineEdit =
  | { mode: 'new-file' | 'new-folder'; dir: string; value: string }
  | { mode: 'rename'; dir: string; path: string; value: string }

export function CodeExplorer({ text }: { text: LocalizedText }): React.JSX.Element {
  const treeVersion = useCodeStore((state) => state.treeVersion)
  const openFile = useCodeStore((state) => state.openFile)
  const closeTab = useCodeStore((state) => state.closeTab)
  const moveEntry = useCodeStore((state) => state.moveEntry)
  const activeTab = useCodeStore((state) => state.activeTab)
  const inlineFiles = usePatchStore((state) => state.inlineFiles)
  const inlinePaths = useMemo(() => new Set(inlineFiles.map((file) => file.path)), [inlineFiles])

  const [children, setChildren] = useState<Readonly<Record<string, readonly CodeFsTreeEntry[]>>>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(['']))
  const [loadingDirs, setLoadingDirs] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<OpError<CodeExplorerOp> | null>(null)
  const [showIgnored, setShowIgnored] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; entry: CodeFsTreeEntry | null } | null>(null)
  const [inline, setInline] = useState<InlineEdit | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CodeFsTreeEntry | null>(null)
  const [busy, setBusy] = useState(false)
  // The delete confirm is a destructive modal — give it real modal focus
  // behaviour (focus in, Tab trapped, Escape cancels, focus restored on close).
  const deleteDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(pendingDelete !== null, () => setPendingDelete(null), deleteDialogRef)
  // Drag-move (FR-CODE-010). `dropTarget` is the destination directory being
  // hovered ('' = root, null = none); `dragSourceRef` holds the entry being
  // dragged so `onDragOver` can validate a target before the drop fires
  // (dataTransfer payloads are unreadable during dragover in Chromium).
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const dragSourceRef = useRef<CodeFsTreeEntry | null>(null)
  const childrenRef = useRef(children)
  childrenRef.current = children
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeExplorerErrorToSx(error, text)),
    [error, text]
  )

  const [totals, setTotals] = useState<Record<string, number>>({})
  const requests = useRef(new Map<string, symbol>())
  const loadDir = useCallback(async (dir: string, includeIgnored: boolean, nextPage = false): Promise<void> => {
    const request = Symbol()
    requests.current.set(dir, request)
    setLoadingDirs((previous) => new Set(previous).add(dir))
    const existing = childrenRef.current[dir] ?? []
    let entries = nextPage ? [...existing] : []
    // Preserve all pages already opened when a filesystem notification arrives.
    do {
      const result = await window.desktopApi.codefs.listDir({ treeOnly: true, dir, showIgnored: includeIgnored, offset: entries.length })
      if (requests.current.get(dir) !== request) return
      if (!result.ok) { setError(opError('list', result.error)); break }
      entries = entries.concat(result.data.entries)
      if (nextPage || !result.data.truncated || !result.data.entries.length || entries.length >= existing.length) {
        const total = result.data.total ?? entries.length
        setChildren(previous => ({...previous, [dir]: entries}))
        setTotals(previous => ({...previous, [dir]: total}))
        setError(null)
        break
      }
    } while (true)
    requests.current.delete(dir)
    setLoadingDirs((previous) => {
      const next = new Set(previous)
      next.delete(dir)
      return next
    })
  }, [])

  const refreshShown = useCallback(async (includeIgnored: boolean): Promise<void> => {
    const loadedDirs = Object.keys(childrenRef.current)
    if (!loadedDirs.includes('')) await loadDir('', includeIgnored)
    for (const dir of loadedDirs) await loadDir(dir, includeIgnored)
  }, [loadDir])

  // First paint + watcher-driven refresh.
  useEffect(() => {
    if (Object.keys(childrenRef.current).length) void refreshShown(showIgnored)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeVersion])

  // Ignore-toggle resets the cache entirely: the visible set changed meaning.
  useEffect(() => {
    requests.current.clear()
    childrenRef.current = {}
    setTotals({})
    setChildren({})
    setExpanded(new Set(['']))
    setInline(null)
    void loadDir('', showIgnored)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showIgnored])

  const toggleDir = useCallback((dir: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
    if (childrenRef.current[dir] === undefined) void loadDir(dir, showIgnored)
  }, [loadDir, showIgnored])
const commitInline = useCallback(async (): Promise<void> => {
    if (inline === null) return
    const name = inline.value.trim()
    if (name.length === 0) {
      setInline(null)
      return
    }
    setBusy(true)
    try {
      if (inline.mode === 'rename') {
        const result = await window.desktopApi.codefs.renameEntry({ path: inline.path, newName: name })
        if (!result.ok) {
          setError(opError('rename', result.error))
          return
        }
        // A renamed open file's tab points at a path that no longer exists;
        // closing it is the honest answer (the new path can be reopened).
        closeTab(inline.path)
      } else {
        const result = await window.desktopApi.codefs.createEntry({
          path: joinRel(inline.dir, name),
          kind: inline.mode === 'new-file' ? 'file' : 'directory'
        })
        if (!result.ok) {
          setError(opError('create', result.error))
          return
        }
        setExpanded((previous) => new Set(previous).add(inline.dir))
      }
      setInline(null)
      await loadDir(inline.dir, showIgnored)
    } finally {
      setBusy(false)
    }
  }, [inline, closeTab, loadDir, showIgnored])

  const confirmDelete = useCallback(async (): Promise<void> => {
    if (pendingDelete === null) return
    setBusy(true)
    try {
      const result = await window.desktopApi.codefs.deleteEntry({ path: pendingDelete.path })
      if (!result.ok) {
        setError(opError('delete', result.error))
        return
      }
      closeTab(pendingDelete.path)
      setPendingDelete(null)
      await loadDir(parentDirOf(pendingDelete.path), showIgnored)
    } finally {
      setBusy(false)
    }
  }, [pendingDelete, closeTab, loadDir, showIgnored])

  /**
   * Perform a validated drag-move: refuse when the store reports an affected
   * tab is dirty (surface the reason), else reload both the source's old
   * parent and the destination so the tree reflects the move immediately.
   */
  const performMove = useCallback(async (sourcePath: string, toDir: string): Promise<void> => {
    setBusy(true)
    try {
      const outcome = await moveEntry(sourcePath, toDir)
      if (!outcome.ok) {
        setError(outcome.reason === 'dirty' ? opError('move', text.codeMoveDirtyRefused) : opError('move', outcome.error))
        return
      }
      setError(null)
      setExpanded((previous) => new Set(previous).add(toDir))
      await loadDir(parentDirOf(sourcePath), showIgnored)
      await loadDir(toDir, showIgnored)
    } finally {
      setBusy(false)
    }
  }, [moveEntry, loadDir, showIgnored, text])

  const runMenuAction = useCallback((id: string, entry: CodeFsTreeEntry | null): void => {
    const dir = entry === null
      ? ''
      : entry.kind === 'directory'
        ? entry.path
        : parentDirOf(entry.path)
    switch (id) {
      case 'open':
        if (entry !== null && entry.kind === 'file') void openFile(entry.path)
        break
      case 'new-file':
        setInline({ mode: 'new-file', dir, value: '' })
        break
      case 'new-folder':
        setInline({ mode: 'new-folder', dir, value: '' })
        break
      case 'rename':
        if (entry !== null) setInline({ mode: 'rename', dir: parentDirOf(entry.path), path: entry.path, value: entry.name })
        break
      case 'delete':
        if (entry !== null) setPendingDelete(entry)
        break
      case 'copy-path':
        if (entry !== null) void copyText(entry.path).catch(() => undefined)
        break
      case 'refresh':
        void refreshShown(showIgnored)
        break
      default:
        break
    }
  }, [openFile, refreshShown, showIgnored])

  const menuItemsFor = useCallback((entry: CodeFsTreeEntry | null): readonly CodeMenuItem[] => {
    const items: CodeMenuItem[] = []
    if (entry !== null && entry.kind === 'file') {
      items.push({ id: 'open', label: text.codeOpenFile })
    }
    items.push({ id: 'new-file', label: text.codeNewFile })
    items.push({ id: 'new-folder', label: text.codeNewFolder })
    if (entry !== null) {
      items.push({ id: 'rename', label: text.codeRename })
      items.push({ id: 'delete', label: text.codeDelete, danger: true })
      items.push({ id: 'copy-path', label: text.codeCopyPath })
    }
    items.push({ id: 'refresh', label: text.codeRefresh })
    return items
  }, [text])

  const renderMore = (dir: string) => {
    const loaded = children[dir]?.length ?? 0
    const total = totals[dir] ?? 0
    if (total <= loaded) return null
    return <button className="code-text-button" type="button" disabled={loadingDirs.has(dir)}
      onClick={() => void loadDir(dir, showIgnored, true)}>{text.codeLoadMoreEntries} · {loaded} / {total}</button>
  }

  const renderEntries = (dir: string, depth: number): React.JSX.Element[] =>
    (children[dir] ?? []).map((entry) => {
      const Icon = fileIcon(entry)
      const rowRenaming = inline?.mode === 'rename' && inline.path === entry.path
      if (rowRenaming && inline !== null && 'path' in inline) {
        return renderInlineRow(inline.dir, depth, entry.path)
      }
      return (
        <div key={entry.path} className="code-tree-row-wrapper">
          <div
            className="code-tree-row"
            data-active={entry.path === activeTab}
            data-drop-into={entry.kind === 'directory' && dropTarget === entry.path}
            style={{ paddingLeft: 6 + depth * 14 }}
            role="treeitem"
            aria-expanded={entry.kind === 'directory' ? expanded.has(entry.path) : undefined}
            aria-selected={entry.path === activeTab}
            tabIndex={0}
            draggable
            onClick={() => {
              if (entry.kind === 'directory') toggleDir(entry.path)
              else void openFile(entry.path)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                if (entry.kind === 'directory') toggleDir(entry.path)
                else void openFile(entry.path)
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setMenu({ x: event.clientX, y: event.clientY, entry })
            }}
            onDragStart={(event) => {
              event.dataTransfer.setData(DRAG_MIME, entry.path)
              event.dataTransfer.effectAllowed = 'move'
              dragSourceRef.current = entry
            }}
            onDragEnd={() => {
              dragSourceRef.current = null
              setDropTarget(null)
            }}
            onDragOver={(event) => {
              const source = dragSourceRef.current
              if (source === null) return
              // Stop here even for an illegal target so the drop never falls
              // through to the root container behind this row.
              event.stopPropagation()
              const target = entry.kind === 'directory' ? entry.path : parentDirOf(entry.path)
              if (!canDrop(source, target)) {
                if (dropTarget !== null) setDropTarget(null)
                return
              }
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              if (dropTarget !== target) setDropTarget(target)
            }}
            onDrop={(event) => {
              event.preventDefault()
              event.stopPropagation()
              const source = dragSourceRef.current
              const sourcePath = event.dataTransfer.getData(DRAG_MIME) || source?.path || ''
              const target = entry.kind === 'directory' ? entry.path : parentDirOf(entry.path)
              dragSourceRef.current = null
              setDropTarget(null)
              if (sourcePath === '') return
              if (source !== null && !canDrop(source, target)) return
              void performMove(sourcePath, target)
            }}
          >
            {entry.kind === 'directory'
              ? <ChevronDown size={13} className="code-tree-chevron" data-open={expanded.has(entry.path)} />
              : <span className="code-tree-chevron-spacer" aria-hidden="true" />}
            <Icon size={14} className="code-tree-icon" data-syntax={entry.kind === 'file' && !entry.secretGuarded ? languageIdForPath(entry.path) : undefined} data-directory={entry.kind === 'directory'} data-secret={entry.secretGuarded} />
            <span className="code-tree-name" title={entry.path}>{entry.name}</span>
            {inlinePaths.has(entry.path) && (
              <span className="code-tree-ai-badge" title={text.codeInlinePreviewTitle} aria-label={text.codeInlinePreviewTitle}>
                <Sparkles size={10} aria-hidden="true" />
              </span>
            )}
            {entry.ignored && <span className="code-tree-badge">{text.codeIgnored}</span>}
          </div>
          {entry.kind === 'directory' && expanded.has(entry.path) && (
            <div className="code-tree-children" role="group">
              {loadingDirs.has(entry.path)
                ? <div className="code-tree-loading" role="status" style={{ paddingLeft: 6 + (depth + 2) * 14 }}><LoaderCircle size={12} className="spin" /> {text.codeLoading}</div>
                : (children[entry.path]?.length ?? 0) === 0
                  ? <div className="code-tree-empty-dir" style={{ paddingLeft: 6 + (depth + 2) * 14 }}>{text.codeEmptyDirectory}</div>
                  : renderEntries(entry.path, depth + 1)}
              {renderMore(entry.path)}
            </div>
          )}
        </div>
      )
    })

  const renderInlineRow = (dir: string, depth: number, keyPrefix: string): React.JSX.Element => (
    <div key={`${keyPrefix}-inline`} className="code-tree-row code-tree-row-inline" style={{ paddingLeft: 6 + (depth + 1) * 14 }}>
      <input
        className="code-inline-input"
        autoFocus
        value={inline?.value ?? ''}
        placeholder={text.codeNamePlaceholder}
        aria-label={inline?.mode === 'rename' ? text.codeRename : text.codeNamePlaceholder}
        disabled={busy}
        onChange={(event) => setInline((current) => current === null ? current : { ...current, value: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void commitInline()
          if (event.key === 'Escape') setInline(null)
        }}
        onBlur={() => void commitInline()}
      />
    </div>
  )

  // §35 Files empty state. Only when the workspace root has genuinely been
  // fetched and is empty — not while it is still loading (children[''] is
  // undefined until the first listDir resolves), not while an error banner or
  // the inline create-input is showing, and not mid-load. CodeExplorer only
  // mounts when a folder IS open (CodeWorkspaceView gates on workspace !== null,
  // with CodeLanding owning the no-folder "Choose folder" case), so the honest
  // action here is New file — which is genuinely wired (the same inline create
  // the context menu opens → codefs.createEntry), not "Choose folder" (RULE A).
  const treeEmpty =
    children[''] !== undefined &&
    (children[''] ?? []).length === 0 &&
    !loadingDirs.has('') &&
    error === null &&
    inline === null

  return (
    <div
      className="code-explorer"
      onContextMenu={(event) => {
        // Background right-click targets the root folder.
        if ((event.target as HTMLElement).closest('.code-tree-row') === null) {
          event.preventDefault()
          setMenu({ x: event.clientX, y: event.clientY, entry: null })
        }
      }}
    >
      <div className="code-sidebar-header">
        <span className="code-sidebar-title">{text.codeExplorer}</span>
        <div className="code-sidebar-header-actions">
          <button
            className="code-mini-toggle"
            data-on={showIgnored}
            onClick={() => setShowIgnored((current) => !current)}
            title={showIgnored ? text.codeHideIgnored : text.codeShowIgnored}
            aria-pressed={showIgnored}
          >
            {text.codeIgnoredShort}
          </button>
          <button
            className="code-icon-button"
            onClick={() => void refreshShown(showIgnored)}
            title={text.codeRefresh}
            aria-label={text.codeRefresh}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>
      <CodeProjectHierarchy />
      <div
        className="code-tree"
        role="tree"
        aria-label={text.codeTreeLabel}
        data-drop-root={dropTarget === ''}
        data-empty={treeEmpty}
        onDragOver={(event) => {
          // Background of the tree = the workspace root as a drop target.
          const source = dragSourceRef.current
          if (source === null || !canDrop(source, '')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          if (dropTarget !== '') setDropTarget('')
        }}
        onDragLeave={(event) => {
          // Ignore crossings between child rows — only clear when the pointer
          // truly leaves the tree region.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropTarget(null)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          const source = dragSourceRef.current
          const sourcePath = event.dataTransfer.getData(DRAG_MIME) || source?.path || ''
          dragSourceRef.current = null
          setDropTarget(null)
          if (sourcePath === '') return
          if (source !== null && !canDrop(source, '')) return
          void performMove(sourcePath, '')
        }}
      >
        {renderEntries('', 0)}
        {renderMore('')}
        {inline !== null && inline.mode !== 'rename' && renderInlineRow(inline.dir, 0, 'root')}
        {loadingDirs.has('') && (children[''] ?? []).length === 0 && (
          <div className="code-tree-loading" role="status"><LoaderCircle size={14} className="spin" /> {text.codeLoading}</div>
        )}
        {treeEmpty && (
          <div className="code-tree-empty">
            <FolderOpen size={32} aria-hidden="true" />
            <h3>{text.codeEmptyTreeTitle}</h3>
            <p>{text.codeEmptyTreeBody}</p>
            <button
              type="button"
              className="code-primary-button"
              onClick={() => setInline({ mode: 'new-file', dir: '', value: '' })}
            >
              <FilePlus size={13} /> {text.codeNewFile}
            </button>
          </div>
        )}
        {errorRecord !== null && (
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            className="code-tree-error"
            error={errorRecord}
            chrome={errorChrome}
          />
        )}
      </div>
      {menu !== null && (
        <CodeContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItemsFor(menu.entry)}
          onAction={(id) => runMenuAction(id, menu.entry)}
          onClose={() => setMenu(null)}
        />
      )}
      {pendingDelete !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeDeleteTitle} ref={deleteDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeDeleteTitle}</h2>
            <p className="code-dialog-body">{text.codeDeleteBody.replace('{name}', pendingDelete.name)}</p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setPendingDelete(null)}>{text.codeCancel}</button>
              <button className="code-danger-button" disabled={busy} onClick={() => void confirmDelete()}>
                {text.codeDeleteConfirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
