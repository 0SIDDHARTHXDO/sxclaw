// Workspace Switcher row (PRD §11.4). A 52 px two-line option in the switcher listbox: a 10 px tint
// dot, the name in type.label.m, and a second line (folder count · residency · last active). The right
// side carries the running count (volt) and needs-you count (amber), plus the direct-switch key hint
// for the first eight rows (Ctrl+Shift+1..8). The active workspace shows a 2 px volt indicator bar and
// a check glyph. Presentational: the model derives labels; the parent owns focus/selection.
import { Check } from 'lucide-react'
import { Kbd } from '../primitives/Kbd'
import {
  switcherSubtitle, switcherRowAccessibleName, offlineFoldersNote, workspaceTintVar,
  type Workspace,
} from './workspacesModel'

export interface WorkspaceRowProps {
  workspace: Workspace
  nowMs: number
  /** The workspace currently in use (volt bar + check). */
  active?: boolean
  /** The row under the combobox cursor (aria-activedescendant target). */
  focused?: boolean
  /** Row id so the combobox can point aria-activedescendant at it. */
  id?: string
  /** Direct-switch hint, e.g. "Ctrl+Shift+1"; shown only for the first eight rows. */
  shortcut?: string | null
  onSelect?: () => void
  /** Hovering/arrowing a row previews its tint in the room's light (§11.4). */
  onPreview?: () => void
  onPreviewEnd?: () => void
  className?: string
}
export function WorkspaceRow(props: WorkspaceRowProps): React.JSX.Element {
  const { workspace: ws, nowMs, active, focused, id, shortcut, onSelect, onPreview, onPreviewEnd, className } = props
  const offline = offlineFoldersNote(ws)
  const cls = [
    'ap-ws-row',
    active ? 'is-active' : '',
    focused ? 'is-focused' : '',
    className ?? '',
  ].filter(Boolean).join(' ')

  return (
    <div
      role="option"
      id={id}
      className={cls}
      aria-selected={active ? true : undefined}
      aria-label={switcherRowAccessibleName(ws, nowMs)}
      onClick={onSelect}
      onMouseEnter={onPreview}
      onMouseLeave={onPreviewEnd}
    >
      <span className="ap-ws-row-dot" style={{ background: workspaceTintVar(ws.tint) }} aria-hidden>
        {offline ? <span className="ap-ws-row-offline" aria-hidden /> : null}
      </span>
      <span className="ap-ws-row-lines">
        <span className="ap-ws-row-top">
          <span className="ap-ws-row-name">{ws.name}</span>
          {active ? <Check size={14} strokeWidth={2} className="ap-ws-row-check" aria-hidden /> : null}
        </span>
        <span className="ap-ws-row-sub t-caps-xs">
          {switcherSubtitle(ws, nowMs)}
          {offline ? <span className="ap-ws-row-offline-text"> · {offline}</span> : null}
        </span>
      </span>
      <span className="ap-ws-row-right">
        {ws.runningCount > 0 ? (
          <span className="ap-ws-count is-running" title={`${ws.runningCount} running`}>{ws.runningCount}</span>
        ) : null}
        {ws.waitingCount > 0 ? (
          <span className="ap-ws-count is-waiting" title={`${ws.waitingCount} need you`}>{ws.waitingCount}</span>
        ) : null}
        {shortcut ? <Kbd keys={shortcut} size="small" className="ap-ws-row-kbd" /> : null}
      </span>
    </div>
  )
}
