// Files screen model (PRD §11.3, §13.24 File item). Pure, DOM-free logic for the workspace's
// file reach: folder scopes and their access level + index state + residency, the file items in
// a folder (kind, size, modified, used-by, agent-write provenance, access stripe), the path
// breadcrumb, name filtering + sorting, indexing progress copy, the default exclusion globs, the
// right-click menu, and the empty/error copy. No Date.now/Math.random — callers pass nowMs so
// every function is deterministic. Imports nothing from the component layer.

/** The ten kinds a file item can take (§13.24). */
export type FileKind =
  | 'document' | 'spreadsheet' | 'image' | 'pdf' | 'code'
  | 'archive' | 'audio' | 'video' | 'folder' | 'other'

export const FILE_KIND_LABEL: Record<FileKind, string> = {
  document: 'Document', spreadsheet: 'Spreadsheet', image: 'Image', pdf: 'PDF', code: 'Code',
  archive: 'Archive', audio: 'Audio', video: 'Video', folder: 'Folder', other: 'File',
}

/** How much the agent may do with a folder. */
export type FolderAccess = 'read' | 'read-write'
/** A file can additionally be excluded (falls outside every added folder's reach). */
export type FileAccess = 'read' | 'read-write' | 'excluded'
export const ACCESS_LABEL: Record<FileAccess, string> = {
  read: 'Read', 'read-write': 'Read and write', excluded: 'Excluded',
}

/** The 2 px left stripe on a file row (§11.3): signal=read, volt=read/write, none=excluded. */
export type AccessStripe = 'signal' | 'volt' | 'none'
export function accessStripe(access: FileAccess): AccessStripe {
  switch (access) {
    case 'read': return 'signal'
    case 'read-write': return 'volt'
    case 'excluded': return 'none'
  }
}

/** On-device unless the workspace lets file contents reach cloud models (§11.3). */
export type FileResidency = 'on-device' | 'cloud'

/** A folder's index progress (§11.3): indexing shows a tick bar + "4,210 of 12,800". */
export type IndexStatus = 'indexing' | 'done' | 'queued'
export interface IndexState {
  status: IndexStatus
  indexed?: number
  total?: number
  fileCount?: number
}
export interface FolderScope {
  id: string
  name: string
  path: string
  access: FolderAccess
  index: IndexState
  residency: FileResidency
  /** Glob patterns excluded from indexing. */
  exclusions: readonly string[]
  /** Folder moved or deleted on disk (§11.3 point 12). */
  missing?: boolean
  /** OS denied read access. */
  denied?: boolean
  /** Folder temporarily unavailable (external drive unplugged). */
  offline?: boolean
}

/** The task that last wrote a file; hovering the volt dot names it (§11.3). */
export interface FileWriter { taskId: string; taskTitle: string }
export interface FileItem {
  id: string
  name: string
  /** Extension shown in text.tertiary after the name (§13.24), without the dot. */
  ext?: string
  kind: FileKind
  sizeBytes: number
  modifiedMs: number
  /** How many tasks read or wrote this file. */
  usedByCount: number
  access: FileAccess
  /** SXCLAW wrote this file → volt dot; hovering names the task. */
  writtenBy?: FileWriter
  /** Row still being indexed (§13.24 indexing state). */
  indexing?: boolean
  /** File moved or deleted since indexing (§13.24 missing state). */
  missing?: boolean
}

/** Prefilled exclusion globs in the Add-folder popover (§11.3). */
export const DEFAULT_EXCLUSIONS: readonly string[] = ['node_modules', '.git', '*.key', '*.pem']
/** Access choices offered when adding a folder. */
export const ADD_FOLDER_ACCESS: readonly { value: FolderAccess; label: string }[] = [
  { value: 'read', label: 'Read' },
  { value: 'read-write', label: 'Read and write' },
]
export type FileView = 'list' | 'columns'
const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const
/** Human size for the mono column (§13.24): "240 KB", "1.2 MB". Base 1024, ≤1 decimal. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10
  return `${rounded} ${SIZE_UNITS[unit]}`
}

/** Group digits with commas → "12,800". Locale-free so it is deterministic in tests. */
export function groupThousands(n: number): string {
  return Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const MIN_MS = 60_000, HOUR_MS = 3_600_000, DAY_MS = 86_400_000
/** Compact modified time for the mono column (§13.24): "just now", "5m", "3h", "2d", or a date. */
export function formatModified(ms: number, nowMs: number): string {
  const diff = nowMs - ms
  if (diff < 0) return 'soon'
  if (diff < MIN_MS) return 'just now'
  if (diff < HOUR_MS) return `${Math.floor(diff / MIN_MS)}m`
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}h`
  if (diff < 7 * DAY_MS) return `${Math.floor(diff / DAY_MS)}d`
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** Folder row index copy (§11.3): "Indexing 4,210 of 12,800" / "12,800 files". */
export function indexSummary(index: IndexState): string {
  if (index.status === 'queued') return 'Queued for indexing'
  if (index.status === 'indexing') {
    const done = groupThousands(index.indexed ?? 0)
    const total = index.total != null ? groupThousands(index.total) : '…'
    return `Indexing ${done} of ${total}`
  }
  const count = index.fileCount ?? index.total ?? 0
  return `${groupThousands(count)} ${count === 1 ? 'file' : 'files'}`
}
/** progressbar aria-valuetext, e.g. "4,210 of 12,800 files" (§11.3 point 15). */
export function indexProgressLabel(index: IndexState): string {
  const done = groupThousands(index.indexed ?? 0)
  const total = index.total != null ? groupThousands(index.total) : '?'
  return `${done} of ${total} files`
}
/** Indexing fraction in [0,1] for the tick bar; 0 when the total is unknown. */
export function indexFraction(index: IndexState): number {
  if (index.total == null || index.total <= 0) return 0
  return Math.max(0, Math.min(1, (index.indexed ?? 0) / index.total))
}
/** Search-results partial note when folders are still indexing (§11.3), else null. */
export function stillIndexingNote(folders: readonly FolderScope[]): string | null {
  const n = folders.filter((f) => f.index.status === 'indexing' || f.index.status === 'queued').length
  if (n === 0) return null
  return `Still indexing ${n} ${n === 1 ? 'folder' : 'folders'}`
}

/** A folder shows cloud only if this workspace lets file contents reach cloud models (§11.3). */
export function folderResidency(folder: FolderScope, workspaceAllowsCloud: boolean): FileResidency {
  return workspaceAllowsCloud && folder.residency === 'cloud' ? 'cloud' : 'on-device'
}

export interface Crumb { id: string; label: string; path: string }
/** Split a folder path into breadcrumb crumbs (§11.3 toolbar). Handles / and \ separators. */
export function breadcrumbs(path: string): readonly Crumb[] {
  const parts = path.split(/[/\\]+/).filter((p) => p.length > 0)
  const crumbs: Crumb[] = []
  let acc = ''
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part
    crumbs.push({ id: acc, label: part, path: acc })
  }
  return crumbs
}

export function filterFiles(items: readonly FileItem[], query: string): readonly FileItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter((f) => f.name.toLowerCase().includes(q))
}
export type FileSort = 'name' | 'size' | 'modified' | 'used-by'
export const FILE_SORT_LABEL: Record<FileSort, string> = {
  name: 'Name', size: 'Size', modified: 'Modified', 'used-by': 'Used by',
}
/** Folders sort before files, then by the chosen key (name asc, others desc). */
export function compareFiles(a: FileItem, b: FileItem, sort: FileSort): number {
  const aFolder = a.kind === 'folder'
  const bFolder = b.kind === 'folder'
  if (aFolder !== bFolder) return aFolder ? -1 : 1
  switch (sort) {
    case 'name': return a.name.localeCompare(b.name)
    case 'size': return b.sizeBytes - a.sizeBytes
    case 'modified': return b.modifiedMs - a.modifiedMs
    case 'used-by': return b.usedByCount - a.usedByCount
  }
}
export function sortFiles(items: readonly FileItem[], sort: FileSort): readonly FileItem[] {
  return items.slice().sort((a, b) => compareFiles(a, b, sort))
}

export type FilePlatform = 'mac' | 'windows' | 'linux'
export type FileMenuAction = 'open' | 'reveal' | 'attach' | 'exclude' | 'copy-path'
export interface FileMenuItem { id: FileMenuAction; label: string; danger?: boolean }
/** Right-click menu for a file row (§11.3). The Reveal label follows the platform. */
export function fileContextMenu(platform: FilePlatform): readonly FileMenuItem[] {
  const reveal = platform === 'mac' ? 'Reveal in Finder'
    : platform === 'windows' ? 'Reveal in Explorer' : 'Show in file manager'
  return [
    { id: 'open', label: 'Open' },
    { id: 'reveal', label: reveal },
    { id: 'attach', label: 'Attach to new task' },
    { id: 'exclude', label: 'Exclude from SXCLAW', danger: true },
    { id: 'copy-path', label: 'Copy path' },
  ]
}

export type FolderScopeAction = 'locate' | 'remove' | 'open-settings'
export interface FolderErrorCopy { glyph: 'missing' | 'denied' | 'offline'; message: string; actions: readonly FolderScopeAction[] }
/** Per-folder error state (§11.3 point 12), or null when the folder is healthy. */
export function folderError(folder: FolderScope): FolderErrorCopy | null {
  if (folder.missing) return { glyph: 'missing', message: 'Folder not found', actions: ['locate', 'remove'] }
  if (folder.denied) {
    return { glyph: 'denied', message: "SXCLAW can't read this folder. Grant access in system settings or choose another folder.", actions: ['open-settings', 'remove'] }
  }
  if (folder.offline) return { glyph: 'offline', message: 'Folder offline', actions: ['remove'] }
  return null
}
export const FOLDER_ACTION_LABEL: Record<FolderScopeAction, string> = {
  locate: 'Locate', remove: 'Remove', 'open-settings': 'Open settings',
}
export interface FilesEmptyCopy { title: string; description: string; action: string }
/** Files empty state (§11.3 point 11): explains the boundary, offers Add folder. */
export function filesEmptyCopy(): FilesEmptyCopy {
  return {
    title: 'SXCLAW can only read folders you add here.',
    description: 'Add a folder to give the agent a defined, visible reach into your files.',
    action: 'Add folder',
  }
}
/** Empty state for a folder with no matching items (filter active or genuinely empty). */
export function folderEmptyCopy(hasQuery: boolean): { title: string; description: string } {
  if (hasQuery) return { title: 'No files match.', description: 'Try a different search in this folder.' }
  return { title: 'This folder is empty.', description: 'Files SXCLAW can see in this folder will appear here.' }
}

/** Row accessible name (§11.3 point 15): name, access always as text, size, modified. */
export function fileAccessibleName(file: FileItem, nowMs: number): string {
  const parts = [file.name, ACCESS_LABEL[file.access], formatFileSize(file.sizeBytes), `modified ${formatModified(file.modifiedMs, nowMs)}`]
  if (file.usedByCount > 0) parts.push(`used by ${file.usedByCount} ${file.usedByCount === 1 ? 'task' : 'tasks'}`)
  if (file.writtenBy) parts.push(`written by ${file.writtenBy.taskTitle}`)
  return parts.join(', ')
}

// ---- Keyboard + selection (§11.3 pt14/pt6) ----
// Mirrors the sibling screen models (taskModel.matchTasksShortcut, skillsModel.matchSkillsShortcut):
// returns a discriminated action id — never a localized string — so the files/ .tsx owns wording
// and this increment adds no user-facing string (locale parity N/A). Delete excludes a file here;
// the Context screen's Delete deletes (contextModel.matchContextShortcut).
export type FilesShortcut = 'down' | 'up' | 'open' | 'quick-look' | 'attach' | 'exclude'
export function matchFilesShortcut(key: string, ctrlOrMeta: boolean, shift = false): FilesShortcut | null {
  if (ctrlOrMeta) {
    if (shift && (key === 'a' || key === 'A')) return 'attach' // Ctrl+Shift+A attaches the selection to the Composer
    return null
  }
  if (key === 'j' || key === 'J' || key === 'ArrowDown') return 'down'
  if (key === 'k' || key === 'K' || key === 'ArrowUp') return 'up'
  if (key === 'Enter') return 'open'
  if (key === ' ' || key === 'Spacebar' || key === 'Space') return 'quick-look'
  if (key === 'Delete' || key === 'Backspace') return 'exclude'
  return null
}
/** Flat file-id order for J / K navigation: the already filtered + sorted items in list order. */
export function flatFileOrder(items: readonly FileItem[]): string[] {
  return items.map((f) => f.id)
}
/** J / K move, clamped; from null lands on the first (down) or last (up) row. */
export function moveFileSelection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null
  if (current === null) return dir === 1 ? order[0]! : order[order.length - 1]!
  const i = order.indexOf(current)
  if (i === -1) return dir === 1 ? order[0]! : order[order.length - 1]!
  return order[Math.max(0, Math.min(order.length - 1, i + dir))]!
}
/** Toggle a single row's membership in the multi-selection (feeds Ctrl+Shift+A attach). */
export function toggleFileSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
}
/** Shift+click range: the ids from anchor to clicked, inclusive, in visual order. */
export function fileRangeIds(order: readonly string[], anchorId: string, clickedId: string): string[] {
  const b = order.indexOf(clickedId)
  if (b === -1) return []
  const a = order.indexOf(anchorId)
  if (a === -1) return [clickedId]
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return order.slice(lo, hi + 1)
}
/** Resolve a selection id set back to files, preserving the given list order. */
export function selectedFiles(items: readonly FileItem[], selectedIds: readonly string[]): FileItem[] {
  const set = new Set(selectedIds)
  return items.filter((f) => set.has(f.id))
}
/** A file can be excluded only when it is not already excluded (§11.3 Delete = exclude). */
export function canExcludeFile(file: FileItem): boolean { return file.access !== 'excluded' }
/** A missing file cannot be attached to the Composer / a new task (Ctrl+Shift+A). */
export function canAttachFile(file: FileItem): boolean { return file.missing !== true }





