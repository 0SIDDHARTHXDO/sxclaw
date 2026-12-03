// Files screen (PRD §11.3): the workspace's file reach, assembled from the files model, the
// FolderScopeList and FileItemRow components, and the shared primitives. A 56 px header (title +
// Add folder), a 40 px toolbar (breadcrumb of the selected folder, a filter field, a List/Columns
// view toggle, a sort menu), then the body — a 240 px folder rail (a toolbar dropdown under 1280 px),
// the virtualised file list on the Stage, and an Inspector (Preview / Details / Used by) when a file
// is selected. Right-click opens the file menu. Presentational: all data + callbacks come from props;
// nowMs is passed in so relative time stays deterministic. Mounting is the caller's job.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Plus, FilterX, List as ListIcon, Columns3, ArrowDownUp, ChevronDown, FolderTree, ChevronRight, HardDrive, Cloud, Check, FileText } from 'lucide-react'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { TextField } from '../primitives/TextField'
import { Menu, type MenuItem } from '../primitives/Menu'
import { EmptyState } from '../primitives/EmptyState'
import { ErrorPanel } from '../primitives/ErrorPanel'
import { Tabs, type TabItem } from '../primitives/Tabs'
import { FolderScopeList } from './FolderScopeList'
import { FileItemRow } from './FileItemRow'
import './files.css'
import {
  breadcrumbs, filterFiles, sortFiles, fileContextMenu, filesEmptyCopy, folderEmptyCopy,
  indexSummary, folderResidency, stillIndexingNote, formatFileSize, formatModified,
  ACCESS_LABEL, FILE_KIND_LABEL, FILE_SORT_LABEL,
  matchFilesShortcut, flatFileOrder, moveFileSelection, toggleFileSelection, fileRangeIds,
  selectedFiles, canExcludeFile, canAttachFile,
  type FolderScope, type FileItem, type FileSort, type FileView, type FilePlatform,
  type FileMenuAction, type FolderScopeAction,
} from './filesModel'

const SORTS: readonly FileSort[] = ['name', 'size', 'modified', 'used-by']

export interface FilesScreenError { title: string; description?: string }
export interface FilesScreenProps {
  folders: readonly FolderScope[]
  /** File items per folder, keyed by folder id. */
  filesByFolder: Record<string, readonly FileItem[]>
  nowMs: number
  platform?: FilePlatform
  workspaceAllowsCloud?: boolean
  /** Under 1280 px the folder rail collapses to a toolbar dropdown. */
  compact?: boolean
  loading?: boolean
  error?: FilesScreenError | null
  defaultFolderId?: string
  onAddFolder?: () => void
  onSelectFolder?: (folder: FolderScope) => void
  onOpenFile?: (file: FileItem) => void
  onQuickLook?: (file: FileItem) => void
  onAttachFiles?: (files: FileItem[]) => void
  onExcludeFiles?: (files: FileItem[]) => void
  onFileMenuAction?: (action: FileMenuAction, file: FileItem) => void
  onFolderAction?: (folder: FolderScope, action: FolderScopeAction) => void
  onRetry?: () => void
  className?: string
}

export function FilesScreen(props: FilesScreenProps): React.JSX.Element {
  const {
    folders, filesByFolder, nowMs, platform = 'mac', workspaceAllowsCloud = false,
    compact = false, loading = false, error, className,
  } = props
  const { onAddFolder, onSelectFolder, onOpenFile, onQuickLook, onAttachFiles, onExcludeFiles,
    onFileMenuAction, onFolderAction, onRetry } = props
  const sectionRef = useRef<HTMLElement | null>(null)

  const firstId = props.defaultFolderId ?? folders[0]?.id ?? null
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(firstId)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<FileView>('list')
  const [sort, setSort] = useState<FileSort>('name')
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [anchorId, setAnchorId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ file: FileItem; x: number; y: number } | null>(null)

  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) ?? null,
    [folders, selectedFolderId],
  )
  const rawFiles = selectedFolderId ? (filesByFolder[selectedFolderId] ?? []) : []
  const files = useMemo(() => sortFiles(filterFiles(rawFiles, query), sort), [rawFiles, query, sort])
  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? null,
    [files, selectedFileId],
  )
  const order = useMemo(() => flatFileOrder(files), [files])
  const rovingId = focusedId && order.includes(focusedId) ? focusedId : (order[0] ?? null)
  const fileById = useCallback((id: string | null): FileItem | undefined =>
    id ? files.find((f) => f.id === id) : undefined, [files])
  const focusRow = useCallback((id: string | null): void => {
    setFocusedId(id)
    setSelectedFileId(id)
    if (!id) return
    setSelectedIds([id])
    setAnchorId(id)
    const el = sectionRef.current?.querySelector(`[data-file-id="${id}"]`)
    if (el instanceof HTMLElement) el.focus()
  }, [])
  const selectFile = useCallback((file: FileItem, e?: React.MouseEvent): void => {
    const additive = !!e && (e.ctrlKey || e.metaKey)
    const range = !!e?.shiftKey && anchorId !== null
    setFocusedId(file.id)
    setSelectedFileId(file.id)
    setSelectedIds((previous) => {
      if (range && anchorId) return Array.from(new Set([...previous, ...fileRangeIds(order, anchorId, file.id)]))
      if (additive) return toggleFileSelection(previous, file.id)
      return [file.id]
    })
    setAnchorId(file.id)
  }, [anchorId, order])
  const actionFiles = useCallback((activeId: string | null): FileItem[] => {
    const ids = selectedIds.length > 0 ? selectedIds : (activeId ? [activeId] : [])
    return selectedFiles(files, ids)
  }, [files, selectedIds])
  const crumbs = selectedFolder ? breadcrumbs(selectedFolder.path) : []
  const indexingNote = stillIndexingNote(folders)
  const hasQuery = query.trim().length > 0

  const selectFolder = useCallback((f: FolderScope): void => {
    setSelectedFolderId(f.id)
    setSelectedFileId(null)
    setSelectedIds([])
    setAnchorId(null)
    setFocusedId(null)
    onSelectFolder?.(f)
  }, [onSelectFolder])

  // §11.3 keyboard map. The model owns intent and ordering; this screen owns focus and optional
  // callbacks. Actions remain honest in the shell demo: absent callbacks are simply no-ops.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    if (typing && !(e.ctrlKey || e.metaKey)) return
    if (target?.closest('button,a,input,textarea,select,[contenteditable="true"]')) return
    const shortcut = matchFilesShortcut(e.key, e.ctrlKey || e.metaKey, e.shiftKey)
    if (!shortcut) return
    const activeId = focusedId ?? rovingId
    const active = fileById(activeId)
    switch (shortcut) {
      case 'down': e.preventDefault(); focusRow(moveFileSelection(order, activeId, 1)); break
      case 'up': e.preventDefault(); focusRow(moveFileSelection(order, activeId, -1)); break
      case 'open': if (active) { e.preventDefault(); onOpenFile?.(active) } break
      case 'quick-look': if (active && onQuickLook) { e.preventDefault(); onQuickLook(active) } break
      case 'attach': { const picked = actionFiles(activeId); if (picked.length && onAttachFiles) { e.preventDefault(); onAttachFiles(picked) } break }
      case 'exclude': { const picked = actionFiles(activeId).filter(canExcludeFile); if (picked.length && onExcludeFiles) { e.preventDefault(); onExcludeFiles(picked) } break }
    }
  }

  const menuItems: MenuItem[] = menu
    ? fileContextMenu(platform).map((m) => ({
        id: m.id, label: m.label, ...(m.danger ? { destructive: true } : {}),
        onSelect: () => { onFileMenuAction?.(m.id, menu.file); setMenu(null) },
      }))
    : []
  const sortItems: MenuItem[] = SORTS.map((s) => ({
    id: s, label: FILE_SORT_LABEL[s],
    ...(s === sort ? { icon: <Check14 /> } : {}),
    onSelect: () => setSort(s),
  }))
  const folderItems: MenuItem[] = folders.map((f) => ({
    id: f.id, label: f.name,
    ...(f.id === selectedFolderId ? { icon: <Check14 /> } : {}),
    onSelect: () => selectFolder(f),
  }))
  return (
    <section ref={sectionRef} className={`ap-files${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-files-header">
        <h1 className="ap-files-title t-title-l">Files</h1>
        <div className="ap-files-header-actions">
          <Button variant="primary" size="m" leadingIcon={<Plus size={16} strokeWidth={2} />} onClick={onAddFolder}>Add folder</Button>
        </div>
      </header>

      <div className="ap-files-toolbar">
        {compact && folders.length > 0 ? (
          <MenuTrigger items={folderItems} minWidth={220}>
            {(toggle) => (
              <Button variant="ghost" size="s" leadingIcon={<FolderTree size={14} />} trailingIcon={<ChevronDown size={14} />} onClick={toggle}>
                {selectedFolder?.name ?? 'Folders'}
              </Button>
            )}
          </MenuTrigger>
        ) : null}
        <nav className="ap-files-crumbs" aria-label="Folder path">
          {crumbs.map((c, i) => (
            <span key={c.id} className="ap-files-crumb">
              {i > 0 ? <ChevronRight size={12} className="ap-files-crumb-sep" aria-hidden /> : null}
              <span className="ap-files-crumb-label">{c.label}</span>
            </span>
          ))}
        </nav>
        <div className="ap-files-toolbar-spacer" />
        <div className="ap-files-search">
          <TextField variant="search" size="s" label="Filter files" placeholder="Filter files" value={query} onChange={setQuery} />
        </div>
        <MenuTrigger items={sortItems}>
          {(toggle) => (
            <Button variant="ghost" size="s" leadingIcon={<ArrowDownUp size={14} />} trailingIcon={<ChevronDown size={14} />} onClick={toggle}>
              {FILE_SORT_LABEL[sort]}
            </Button>
          )}
        </MenuTrigger>
        <span className="ap-files-viewtoggle" role="group" aria-label="View">
          <IconButton variant="toggle" size="s" label="List view" pressed={view === 'list'} icon={<ListIcon size={16} />} onClick={() => setView('list')} />
          <IconButton variant="toggle" size="s" label="Columns view" pressed={view === 'columns'} icon={<Columns3 size={16} />} onClick={() => setView('columns')} />
        </span>
      </div>
      <div className="ap-files-body">
        {folders.length === 0 ? (
          <div className="ap-files-empty-wrap">
            <EmptyState
              icon={<FolderTree size={20} />}
              title={filesEmptyCopy().title}
              description={filesEmptyCopy().description}
              action={{
                label: filesEmptyCopy().action, variant: 'primary',
                leadingIcon: <Plus size={16} strokeWidth={2} />,
                ...(onAddFolder ? { onClick: onAddFolder } : {}),
              }}
            />
          </div>
        ) : (
          <>
            {!compact ? (
              <aside className="ap-files-rail">
                <FolderScopeList
                  folders={folders}
                  workspaceAllowsCloud={workspaceAllowsCloud}
                  {...(selectedFolderId ? { selectedId: selectedFolderId } : {})}
                  onSelect={selectFolder}
                  {...(onFolderAction ? { onFolderAction } : {})}
                />
              </aside>
            ) : null}

            <div className="ap-files-main">
              {indexingNote ? <div className="ap-files-indexnote t-caps-xs">{indexingNote}</div> : null}
              {loading ? (
                <div className="ap-files-skeletons" aria-hidden>
                  {Array.from({ length: 8 }).map((_, i) => <div key={i} className="ap-files-skeleton" />)}
                </div>
              ) : error ? (
                <ErrorPanel title={error.title} {...(error.description ? { description: error.description } : {})} {...(onRetry ? { onRetry } : {})} />
              ) : files.length === 0 ? (
                <div className="ap-files-empty-wrap">
                  <EmptyState
                    icon={<FolderTree size={20} />}
                    title={folderEmptyCopy(hasQuery).title}
                    description={folderEmptyCopy(hasQuery).description}
                    {...(hasQuery ? { action: { label: 'Clear filter', variant: 'secondary' as const, leadingIcon: <FilterX size={16} strokeWidth={2} />, onClick: () => setQuery('') } } : {})}
                  />
                </div>
              ) : (
                <div
                  className={`ap-files-list${view === 'columns' ? ' is-columns' : ''}`}
                  role="grid"
                  aria-label={`Files in ${selectedFolder?.name ?? 'folder'}`}
                  aria-rowcount={files.length}
                >
                  {view === 'list' ? (
                    <div className="ap-files-listhead" role="row" aria-hidden>
                      <span className="ap-files-listhead-glyph" />
                      <span>Name</span>
                      <span className="ap-files-listhead-r">Size</span>
                      <span className="ap-files-listhead-r">Modified</span>
                      <span className="ap-files-listhead-r">Used by</span>
                    </div>
                  ) : null}
                  {files.map((f) => (
                    <FileItemRow
                      key={f.id}
                      file={f}
                      nowMs={nowMs}
                      selected={selectedIds.includes(f.id)}
                      tabIndex={f.id === rovingId ? 0 : -1}
                      onSelect={(e) => selectFile(f, e)}
                      onFocus={() => { setFocusedId(f.id); setSelectedFileId(f.id); setSelectedIds([f.id]); setAnchorId(f.id) }}
                      {...(onOpenFile ? { onOpen: () => onOpenFile(f) } : {})}
                      onContextMenu={(at) => setMenu({ file: f, x: at.x, y: at.y })}
                    />
                  ))}
                </div>
              )}
            </div>

            {selectedFile ? (
              <FileInspector file={selectedFile} folder={selectedFolder} nowMs={nowMs} workspaceAllowsCloud={workspaceAllowsCloud} />
            ) : null}
          </>
        )}
      </div>

      {menu ? (
        <Menu open items={menuItems} at={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} minWidth={200} />
      ) : null}

    </section>
  )
}
// A ghost toolbar button that opens a Menu anchored to its own bottom-left (mirrors the Tasks
// screen). The anchor rect is read from the wrapping span; open state is local.
function MenuTrigger({ items, minWidth, children }: {
  items: MenuItem[]
  minWidth?: number
  children: (toggle: () => void, open: boolean) => React.ReactNode
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [open, setOpen] = useState(false)
  const r = open ? ref.current?.getBoundingClientRect() : undefined
  const anchorRect = r ? { left: r.left, bottom: r.bottom, width: r.width } : null
  return (
    <span className="ap-menu-anchor" ref={ref}>
      {children(() => setOpen((o) => !o), open)}
      <Menu open={open} items={items} anchorRect={anchorRect} onClose={() => setOpen(false)} minWidth={minWidth ?? 180} />
    </span>
  )
}
function Check14(): React.JSX.Element {
  return <Check size={14} strokeWidth={2} aria-hidden />
}
// Inspector (§11.3): Preview / Details / Used by for the selected file. No real file contents are
// available here, so Preview shows the kind and name; Details lists the derived fields; Used by
// reports the task count and the last writer.
type InspectorTab = 'preview' | 'details' | 'used-by'
function FileInspector({ file, folder, nowMs, workspaceAllowsCloud }: {
  file: FileItem
  folder: FolderScope | null
  nowMs: number
  workspaceAllowsCloud: boolean
}): React.JSX.Element {
  const [tab, setTab] = useState<InspectorTab>('details')
  const tabs: TabItem[] = [
    { id: 'preview', label: 'Preview' },
    { id: 'details', label: 'Details' },
    { id: 'used-by', label: 'Used by', count: file.usedByCount },
  ]
  const residency = folder ? folderResidency(folder, workspaceAllowsCloud) : 'on-device'
  const fullName = `${file.name}${file.ext ? `.${file.ext}` : ''}`
  const path = folder ? `${folder.path}/${fullName}` : fullName

  return (
    <aside className="ap-files-inspector" aria-label="File details">
      <div className="ap-files-inspector-head">
        <span className="ap-files-inspector-name">{fullName}</span>
      </div>
      <Tabs variant="pill" label="File inspector" tabs={tabs} value={tab} onChange={(v) => setTab(v as InspectorTab)} className="ap-files-inspector-tabs" />
      <div className="ap-files-inspector-body">
        {tab === 'preview' ? (
          <div className="ap-files-preview">
            <span className="ap-files-preview-glyph" aria-hidden><FileText size={40} strokeWidth={1.5} /></span>
            <span className="ap-files-preview-name">{fullName}</span>
            <span className="ap-files-preview-kind t-caps-xs">{FILE_KIND_LABEL[file.kind]}</span>
            <span className="ap-files-preview-note">No inline preview available.</span>
          </div>
        ) : tab === 'details' ? (
          <dl className="ap-files-details">
            <InspectorRow label="Path" value={path} mono />
            <InspectorRow label="Kind" value={FILE_KIND_LABEL[file.kind]} />
            <InspectorRow label="Size" value={formatFileSize(file.sizeBytes)} mono />
            <InspectorRow label="Modified" value={formatModified(file.modifiedMs, nowMs)} mono />
            <InspectorRow label="Access" value={ACCESS_LABEL[file.access]} />
            <div className="ap-files-details-row">
              <dt className="ap-files-details-key t-caps-xs">Residency</dt>
              <dd className="ap-files-details-val">
                <span className={`ap-files-residency is-${residency}`}>
                  {residency === 'cloud' ? <Cloud size={12} strokeWidth={2} aria-hidden /> : <HardDrive size={12} strokeWidth={2} aria-hidden />}
                  {residency === 'cloud' ? 'Cloud' : 'On device'}
                </span>
              </dd>
            </div>
            {folder ? <InspectorRow label="Folder index" value={indexSummary(folder.index)} /> : null}
          </dl>
        ) : (
          <div className="ap-files-usedby-pane">
            {file.usedByCount === 0 ? (
              <p className="ap-files-usedby-empty">Not used by any task yet.</p>
            ) : (
              <p className="ap-files-usedby-count">Read or written by {file.usedByCount} {file.usedByCount === 1 ? 'task' : 'tasks'}.</p>
            )}
            {file.writtenBy ? <p className="ap-files-usedby-writer">Last written by <strong>{file.writtenBy.taskTitle}</strong>.</p> : null}
          </div>
        )}
      </div>
    </aside>
  )
}
function InspectorRow({ label, value, mono }: { label: string; value: string; mono?: boolean }): React.JSX.Element {
  return (
    <div className="ap-files-details-row">
      <dt className="ap-files-details-key t-caps-xs">{label}</dt>
      <dd className={`ap-files-details-val${mono ? ' t-mono-xs' : ''}`}>{value}</dd>
    </div>
  )
}
