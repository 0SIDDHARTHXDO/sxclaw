// Task Board (PRD §11.1 point 4): the Board view. Four columns — Queued, Running, Needs you,
// Done today — each 280–360 px wide, holding Task Cards with 12 px gaps; the board scrolls
// horizontally when the Stage is too narrow. Under 1280 px it shows three columns (the screen
// passes compact-computed columns). Cards never drag between columns — the agent owns task state.
import { TaskCard } from './TaskCard'
import { type BoardColumn, type Task, type RowAction } from './taskModel'
import './tasks.css'

export interface TaskBoardProps {
  columns: readonly BoardColumn[]
  /** Pre-formatted relative time for a task. */
  relativeTime: (task: Task) => string
  selectedId?: string
  onSelect?: (task: Task) => void
  onOpen?: (task: Task) => void
  onAction?: (task: Task, action: RowAction) => void
  className?: string
}

export function TaskBoard(props: TaskBoardProps): React.JSX.Element {
  const { columns, relativeTime, selectedId, onSelect, onOpen, onAction, className } = props
  return (
    <div className={`ap-task-board${className ? ` ${className}` : ''}`}>
      {columns.map((col) => (
        <section key={col.id} className="ap-task-col" aria-label={`${col.label}, ${col.tasks.length}`}>
          <header className="ap-task-col-head">
            <span className="ap-task-col-label">{col.label}</span>
            <span className="ap-task-col-count">{col.tasks.length}</span>
          </header>
          <ul className="ap-task-col-list" role="list">
            {col.tasks.map((task) => (
              <li key={task.id}>
                <TaskCard
                  task={task}
                  relativeTime={relativeTime(task)}
                  selected={task.id === selectedId}
                  {...(onSelect ? { onSelect: () => onSelect(task) } : {})}
                  {...(onOpen ? { onOpen: () => onOpen(task) } : {})}
                  {...(onAction ? { onAction: (a: RowAction) => onAction(task, a) } : {})}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
