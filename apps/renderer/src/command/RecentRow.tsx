// Recent row (PRD §9.6, §13.11 compact variant). A 32 px compact row for a finished task:
// a state glyph (core.s), the title, the output count, a workspace dot when viewing across
// workspaces, and the relative finish time in mono. Hover reveals Re-run, Open outputs, and
// More; they replace the metadata they cover (§9.9). `nowMs` is supplied by the parent so
// the relative time stays a pure render.
import { useCallback } from 'react'
import { RotateCcw, FolderOpen, MoreHorizontal } from 'lucide-react'
import { Core } from '../aperture'
import type { RecentItem } from './sectionsModel'
import { outputCountPhrase, relativeTime } from './sectionsModel'
import { workspaceTintVar } from './workspaceSelectorModel'

export interface RecentRowProps {
  item: RecentItem
  nowMs: number
  showWorkspaceDot?: boolean
  onOpen: (item: RecentItem) => void
  onRerun: (item: RecentItem) => void
  onOpenOutputs: (item: RecentItem) => void
  onMore: (item: RecentItem, anchor: HTMLElement) => void
  className?: string
}

export function RecentRow(props: RecentRowProps): React.JSX.Element {
  const { item, nowMs, showWorkspaceDot = false, onOpen, onRerun, onOpenOutputs, onMore, className } = props

  const open = useCallback(() => onOpen(item), [onOpen, item])
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault()
        onOpen(item)
      }
    },
    [onOpen, item],
  )
  const act = useCallback(
    (e: React.MouseEvent, fn: (i: RecentItem) => void): void => {
      e.stopPropagation()
      fn(item)
    },
    [item],
  )

  return (
    <div
      className={`ap-crow${className ? ` ${className}` : ''}`}
      role="listitem"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <span className="ap-crow-core" aria-hidden="true">
        <Core state={item.state} size="s" />
      </span>
      <span className="ap-crow-title">{item.title}</span>
      <span className="ap-crow-meta">
        <span className="ap-crow-outputs">{outputCountPhrase(item.outputCount)}</span>
        {showWorkspaceDot && item.workspaceTint ? (
          <span className="ap-crow-ws" aria-hidden="true" style={{ background: workspaceTintVar(item.workspaceTint) }} />
        ) : null}
        <span className="ap-crow-time t-mono-xs">{relativeTime(item.finishedAtMs, nowMs)}</span>
      </span>
      <span className="ap-crow-hover">
        <button type="button" className="ap-row-icon" title="Re-run" onClick={(e) => act(e, onRerun)}>
          <RotateCcw size={14} absoluteStrokeWidth />
        </button>
        <button type="button" className="ap-row-icon" title="Open outputs" onClick={(e) => act(e, onOpenOutputs)}>
          <FolderOpen size={14} absoluteStrokeWidth />
        </button>
        <button
          type="button"
          className="ap-row-icon"
          title="More"
          onClick={(e) => {
            e.stopPropagation()
            onMore(item, e.currentTarget)
          }}
        >
          <MoreHorizontal size={14} absoluteStrokeWidth />
        </button>
      </span>
    </div>
  )
}
