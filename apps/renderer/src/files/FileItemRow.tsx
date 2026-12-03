// File Item Row (PRD §13.24): the row variant at --row-1. A 2 px left access stripe (signal for
// read, volt for read/write, none for excluded), a 16 px kind glyph, the name in type.body.m with
// the extension trailing in text.tertiary, mono size + modified columns, a used-by count, and a
// volt dot when SXCLAW wrote the file (its title attribute names the task). Excluded rows drop to
// 50 % opacity and carry an "Excluded" chip; missing rows show a red glyph; indexing rows swap the
// size/modified columns for a tick bar. Presentational: the model derives every label.
import { Progress } from '../primitives/Progress'
import {
  FileText, Sheet, Image, FileType, FileCode, FileArchive, FileAudio, FileVideo,
  Folder, File, type LucideIcon,
} from 'lucide-react'
import {
  accessStripe, formatFileSize, formatModified, fileAccessibleName,
  type FileItem, type FileKind,
} from './filesModel'

const KIND_ICON: Record<FileKind, LucideIcon> = {
  document: FileText, spreadsheet: Sheet, image: Image, pdf: FileType, code: FileCode,
  archive: FileArchive, audio: FileAudio, video: FileVideo, folder: Folder, other: File,
}

export interface FileItemRowProps {
  file: FileItem
  nowMs: number
  selected?: boolean
  /** Roving-tabindex value: 0 for the one active row, -1 for the rest (§11.3 point 15).
   *  Defaults to 0 so callers that don't manage focus keep every row Tab-reachable. */
  tabIndex?: number
  /** Receives the mouse event so the screen can read Shift (range) / Ctrl-Cmd (toggle) selection. */
  onSelect?: (e?: React.MouseEvent) => void
  onFocus?: () => void
  onOpen?: () => void
  onContextMenu?: (at: { x: number; y: number }) => void
  className?: string
}
export function FileItemRow(props: FileItemRowProps): React.JSX.Element {
  const { file, nowMs, selected, tabIndex, onSelect, onFocus, onOpen, onContextMenu, className } = props
  const Icon = KIND_ICON[file.kind]
  const stripe = accessStripe(file.access)
  const excluded = file.access === 'excluded'
  const cls = [
    'ap-file-row',
    selected ? 'is-selected' : '',
    excluded ? 'is-excluded' : '',
    file.missing ? 'is-missing' : '',
    className ?? '',
  ].filter(Boolean).join(' ')

  return (
    <div
      role="row"
      className={cls}
      data-stripe={stripe}
      data-kind={file.kind}
      data-file-id={file.id}
      aria-selected={selected ? true : undefined}
      aria-label={fileAccessibleName(file, nowMs)}
      tabIndex={tabIndex ?? 0}
      onClick={(e) => onSelect?.(e)}
      onFocus={onFocus}
      onDoubleClick={onOpen}
      onKeyDown={(e) => {
        // The Files screen owns list navigation; the row owns only its own Enter → open, stopping
        // propagation so the screen-level handler doesn't also fire 'open' (§11.3).
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onOpen?.() }
      }}
      onContextMenu={(e) => {
        if (!onContextMenu) return
        e.preventDefault()
        onContextMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      <span className="ap-file-row-glyph" aria-hidden><Icon size={16} strokeWidth={2} /></span>

      <span className="ap-file-row-name-cell">
        <span className="ap-file-row-name">{file.name}</span>
        {file.ext ? <span className="ap-file-row-ext">.{file.ext}</span> : null}
        {excluded ? <span className="ap-file-row-badge">Excluded</span> : null}
        {file.missing ? <span className="ap-file-row-badge is-missing">Missing</span> : null}
      </span>

      {file.indexing ? (
        <span className="ap-file-row-indexing" role="cell">
          <Progress type="ticks" ticks={12} indeterminate state="running" label="Indexing" />
          <span className="ap-file-row-indexing-text">Indexing…</span>
        </span>
      ) : (
        <>
          <span className="ap-file-row-size t-mono-xs" role="cell">{formatFileSize(file.sizeBytes)}</span>
          <span className="ap-file-row-modified t-mono-xs" role="cell">{formatModified(file.modifiedMs, nowMs)}</span>
        </>
      )}

      <span className="ap-file-row-usedby" role="cell">
        {file.usedByCount > 0 ? <span className="t-mono-xs">{file.usedByCount}</span> : <span aria-hidden>—</span>}
        {file.writtenBy ? (
          <span className="ap-file-row-writer" title={`Written by ${file.writtenBy.taskTitle}`} aria-hidden />
        ) : null}
      </span>
    </div>
  )
}
