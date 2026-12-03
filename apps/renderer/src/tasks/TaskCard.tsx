// Task Card (PRD §13.12): the board-column card. Fills its column (280–360 px), minimum 96 px,
// surface.raised with radius.l and an e1 shadow. Top row: a Core, the title clamped to two lines,
// and a More button on hover. Middle: the current step or result, clamped to two lines. Running
// cards add a full-width tick bar. Bottom: capability glyphs, output count, and relative time.
// Needs-you cards show a 2 px amber stripe on the inner left edge. The card is a button in a list.
import { Core } from '../aperture/Core'
import { Progress } from '../primitives/Progress'
import { IconButton } from '../primitives/IconButton'
import { MoreHorizontal, File, Globe, Terminal, Code, Search, Mail, MonitorSmartphone, Sparkles, type LucideIcon } from 'lucide-react'
import { taskStateVisual, taskLineTwo, taskRowAccessibleName, type Task, type RowAction } from './taskModel'

const CAP_ICON: Record<string, LucideIcon> = {
  files: File, web: Globe, browser: Globe, shell: Terminal, terminal: Terminal,
  code: Code, search: Search, email: Mail, messages: Mail, computer: MonitorSmartphone,
}

export interface TaskCardProps {
  task: Task
  relativeTime: string
  selected?: boolean
  onSelect?: () => void
  onOpen?: () => void
  onAction?: (action: RowAction) => void
  className?: string
}

export function TaskCard(props: TaskCardProps): React.JSX.Element {
  const { task, relativeTime, selected, onSelect, onOpen, onAction, className } = props
  const visual = taskStateVisual(task)
  const line2 = taskLineTwo(task)
  const running = task.state === 'running'
  const caps = (task.capabilities ?? []).slice(0, 4)
  const cls = ['ap-task-card', selected ? 'is-selected' : '', className ?? ''].filter(Boolean).join(' ')

  return (
    <button
      type="button"
      className={cls}
      data-state={task.state}
      aria-pressed={selected ? true : undefined}
      aria-label={taskRowAccessibleName(task, relativeTime)}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      <span className="ap-task-card-top">
        <span className="ap-task-card-core" aria-hidden>
          {visual.kind === 'core' ? <Core state={visual.core} size="s" progress={task.progress ?? 0} /> : null}
        </span>
        <span className="ap-task-card-title">{task.title}</span>
        <span className="ap-task-card-more">
          <IconButton size="xs" label="More" icon={<MoreHorizontal size={14} strokeWidth={2} />}
            onClick={(e) => { e.stopPropagation(); onAction?.('more') }} />
        </span>
      </span>

      <span className={`ap-task-card-mid ap-task-line-${line2.kind}`}>{line2.text}</span>

      {running ? (
        <span className="ap-task-card-progress">
          <Progress type="ticks" ticks={48} value={Math.round((task.progress ?? 0) * 100)} max={100} state="running" />
        </span>
      ) : null}

      <span className="ap-task-card-bottom">
        {caps.length > 0 ? (
          <span className="ap-task-card-caps" aria-hidden>
            {caps.map((id) => { const I = CAP_ICON[id] ?? Sparkles; return <I key={id} size={14} strokeWidth={2} /> })}
          </span>
        ) : null}
        {task.outputCount > 0 ? <span className="ap-task-card-outputs">{task.outputCount} {task.outputCount === 1 ? 'output' : 'outputs'}</span> : null}
        <span className="ap-task-card-time">{relativeTime}</span>
      </span>
    </button>
  )
}
