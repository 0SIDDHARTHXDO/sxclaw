// Task Row (PRD §13.11): the full-width two-line row used in the Tasks list. A 24 px state slot
// (a live Core for in-flight tasks, a 16 px glyph for finished ones), a title line, a status
// second line (step / question / result / failure), and a fixed-width right cluster of metadata
// (capability glyphs, workspace dot, model, a 48-tick progress bar for running, duration, time).
// Needs-you rows carry a 2 px amber left stripe. Hover reveals the state's actions (§11.1 point 6).
// Presentational only: the model derives every piece; timestamps arrive pre-formatted.
import { Core } from '../aperture/Core'
import { Progress } from '../primitives/Progress'
import { IconButton } from '../primitives/IconButton'
import {
  Check, X as XIcon, Square, Archive, Pause, Play, RotateCcw, FolderOpen, Eye, MoreHorizontal,
  File, Globe, Terminal, Code, Search, Mail, MonitorSmartphone, Sparkles, type LucideIcon,
} from 'lucide-react'
import {
  taskStateVisual, taskLineTwo, rowActionsFor, taskRowAccessibleName, ROW_ACTION_LABEL,
  type Task, type RowAction, type TaskStateGlyph,
} from './taskModel'

const STATE_GLYPH_ICON: Record<TaskStateGlyph, LucideIcon> = {
  'seal-check': Check, 'red-cross': XIcon, 'stop-square': Square, 'archive-box': Archive,
}
const ACTION_ICON: Record<RowAction, LucideIcon> = {
  pause: Pause, resume: Play, stop: Square, review: Eye, 're-run': RotateCcw,
  'open-outputs': FolderOpen, more: MoreHorizontal,
}
const CAPABILITY_ICON: Record<string, LucideIcon> = {
  files: File, web: Globe, browser: Globe, shell: Terminal, terminal: Terminal,
  code: Code, search: Search, email: Mail, messages: Mail, computer: MonitorSmartphone,
}
function capabilityIcon(id: string): LucideIcon {
  return CAPABILITY_ICON[id] ?? Sparkles
}

export interface TaskRowProps {
  task: Task
  /** Pre-formatted relative time (e.g. "2 hours ago"). */
  relativeTime: string
  /** Pre-formatted duration (e.g. "1m 20s"); omitted when unknown. */
  durationText?: string
  selected?: boolean
  /** All-workspaces scope adds the workspace dot column (§11.1 point 3). */
  showWorkspaceDot?: boolean
  /** Under 1280 px: hide model + duration, cap capability glyphs at 2 (§11.1 point 13). */
  compact?: boolean
  /** 1920 px and wider: show the latest output file name (§11.1 point 13). */
  latestOutput?: string
  /** Roving-tabindex value: 0 for the one active row, -1 for the rest (§11.1 point 15).
   *  Defaults to 0 so callers that don't manage focus keep every row Tab-reachable. */
  tabIndex?: number
  onSelect?: () => void
  onOpen?: () => void
  onAction?: (action: RowAction) => void
  className?: string
}
export function TaskRow(props: TaskRowProps): React.JSX.Element {
  const { task, relativeTime, durationText, selected, showWorkspaceDot, compact, latestOutput, tabIndex, onSelect, onOpen, onAction, className } = props
  const visual = taskStateVisual(task)
  const line2 = taskLineTwo(task)
  const actions = rowActionsFor(task.state)
  const maxGlyphs = compact ? 2 : 4
  const caps = (task.capabilities ?? []).slice(0, maxGlyphs)
  const running = task.state === 'running'
  const cls = [
    'ap-task-row',
    selected ? 'is-selected' : '',
    task.state === 'archived' ? 'is-archived' : '',
    className ?? '',
  ].filter(Boolean).join(' ')

  return (
    <div
      role="row"
      className={cls}
      data-state={task.state}
      data-task-id={task.id}
      aria-selected={selected ? true : undefined}
      aria-label={taskRowAccessibleName(task, relativeTime)}
      tabIndex={tabIndex ?? 0}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onKeyDown={(e) => {
        // The Tasks screen owns list navigation; the row owns only its own Enter → open,
        // stopping propagation so the screen-level handler doesn't also fire 'open' (§11.1).
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onOpen?.() }
      }}
    >
      <span className="ap-task-row-state" aria-hidden>
        {visual.kind === 'core'
          ? <Core state={visual.core} size="s" progress={task.progress ?? 0} />
          : <StateGlyph glyph={visual.glyph} />}
      </span>

      <span className="ap-task-row-lines">
        <span className="ap-task-row-title">{task.title}</span>
        <span className={`ap-task-row-sub ap-task-line-${line2.kind}`}>
          {line2.kind === 'question' ? <span className="ap-task-row-amberdot" aria-hidden /> : null}
          {line2.text}
        </span>
      </span>

      <span className="ap-task-row-meta">
        {caps.length > 0 ? (
          <span className="ap-task-row-caps" aria-hidden>
            {caps.map((id) => { const I = capabilityIcon(id); return <I key={id} size={14} strokeWidth={2} /> })}
          </span>
        ) : null}
        {showWorkspaceDot ? (
          <span className="ap-task-row-wsdot" aria-hidden style={workspaceDotStyle(task.workspaceTint)} title={task.workspaceName ?? ''} />
        ) : null}
        {!compact && task.model ? <span className="ap-task-row-model">{task.model}</span> : null}
        {running ? (
          <span className="ap-task-row-progress">
            <Progress type="ticks" ticks={48} value={Math.round((task.progress ?? 0) * 100)} max={100} state="running" />
          </span>
        ) : null}
        {!compact && durationText ? <span className="ap-task-row-dur">{durationText}</span> : null}
        {latestOutput ? <span className="ap-task-row-output">{latestOutput}</span> : null}
        <span className="ap-task-row-time">{relativeTime}</span>
      </span>

      <span className="ap-task-row-actions">
        {actions.map((a) => {
          const I = ACTION_ICON[a]
          return (
            <IconButton
              key={a}
              size="s"
              label={ROW_ACTION_LABEL[a]}
              icon={<I size={16} strokeWidth={2} />}
              onClick={(e) => { e.stopPropagation(); onAction?.(a) }}
            />
          )
        })}
      </span>
    </div>
  )
}

function StateGlyph({ glyph }: { glyph: TaskStateGlyph }): React.JSX.Element {
  const I = STATE_GLYPH_ICON[glyph]
  return <span className="ap-task-state-glyph" data-glyph={glyph}><I size={16} strokeWidth={2} /></span>
}

function workspaceDotStyle(tint: string | undefined): React.CSSProperties & Record<string, string> {
  return { '--ws-tint': tint ?? 'var(--neutral-400)' } as React.CSSProperties & Record<string, string>
}
