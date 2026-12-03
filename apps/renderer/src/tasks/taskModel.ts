// Tasks screen model (PRD §11.1). Pure, DOM-free logic for the task ledger: the lifecycle
// states, the six views and their membership, scope, filters, sort, grouping (by state or
// date), the four Board columns, per-view empty copy, bulk actions, and the derived per-row
// pieces (state visual, line 2, hover actions, accessible name). No Date.now/Math.random —
// callers pass `nowMs` so every function is deterministic. Consumed by the tasks/ components;
// imports nothing from the component layer.

/** Task lifecycle states (the ledger; §11.1 point 3, §13.11 states). */
export type TaskState =
  | 'queued' | 'running' | 'needs-you' | 'paused'
  | 'scheduled' | 'done' | 'failed' | 'stopped' | 'archived'

/** The six views (matches the router's TASK_VIEWS, §4.5). */
export type TaskView = 'active' | 'needs-you' | 'scheduled' | 'done' | 'all' | 'archived'
export const TASK_VIEW_ORDER: readonly TaskView[] = ['active', 'needs-you', 'scheduled', 'done', 'all', 'archived']
export const TASK_VIEW_LABEL: Record<TaskView, string> = {
  active: 'Active', 'needs-you': 'Needs you', scheduled: 'Scheduled', done: 'Done', all: 'All', archived: 'Archived',
}

export type TaskScope = 'workspace' | 'all-workspaces'
export type TaskResidency = 'on-device' | 'used-cloud'

/** A live task's current step, for the running row's second line (§13.11). */
export interface TaskStep { index: number; total: number; label: string }

export interface Task {
  id: string
  title: string
  state: TaskState
  workspaceId: string
  workspaceName?: string
  workspaceTint?: string
  model?: string
  capabilities?: readonly string[]
  residency: TaskResidency
  outputCount: number
  hadError: boolean
  createdAt: number
  updatedAt: number
  finishedAt?: number
  scheduledFor?: number
  step?: TaskStep
  question?: string
  result?: string
  failureReason?: string
  progress?: number
  durationMs?: number
}
const DAY_MS = 86_400_000
function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
function sameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b)
}

const FINISHED: readonly TaskState[] = ['done', 'failed', 'stopped']
export function isFinished(state: TaskState): boolean {
  return FINISHED.includes(state)
}
/** When the task reached its current resting point (drives date grouping and done-today). */
export function taskTimestamp(task: Task): number {
  return task.finishedAt ?? task.scheduledFor ?? task.updatedAt ?? task.createdAt
}
function finishedToday(task: Task, nowMs: number): boolean {
  return isFinished(task.state) && task.finishedAt != null && sameDay(task.finishedAt, nowMs)
}

/** Whether a task belongs in a given view (§11.1 point 3). */
export function taskInView(task: Task, view: TaskView, nowMs: number): boolean {
  switch (view) {
    case 'active':
      return task.state === 'queued' || task.state === 'running' ||
        task.state === 'needs-you' || task.state === 'paused' || finishedToday(task, nowMs)
    case 'needs-you':
      return task.state === 'needs-you'
    case 'scheduled':
      return task.state === 'scheduled'
    case 'done':
      return isFinished(task.state)
    case 'all':
      return task.state !== 'archived'
    case 'archived':
      return task.state === 'archived'
  }
}
export interface DateRange { fromMs?: number; toMs?: number }
export interface TaskFilters {
  state?: TaskState
  capabilityClass?: string
  model?: string
  residency?: TaskResidency
  hasOutputs?: boolean
  hadErrors?: boolean
  dateRange?: DateRange
}
export function hasActiveFilters(f: TaskFilters): boolean {
  return f.state != null || f.capabilityClass != null || f.model != null || f.residency != null ||
    f.hasOutputs != null || f.hadErrors != null ||
    (f.dateRange != null && (f.dateRange.fromMs != null || f.dateRange.toMs != null))
}
export function taskMatchesFilters(task: Task, f: TaskFilters): boolean {
  if (f.state != null && task.state !== f.state) return false
  if (f.capabilityClass != null && !(task.capabilities ?? []).includes(f.capabilityClass)) return false
  if (f.model != null && task.model !== f.model) return false
  if (f.residency != null && task.residency !== f.residency) return false
  if (f.hasOutputs === true && task.outputCount <= 0) return false
  if (f.hasOutputs === false && task.outputCount > 0) return false
  if (f.hadErrors === true && !task.hadError) return false
  if (f.hadErrors === false && task.hadError) return false
  if (f.dateRange != null) {
    const t = taskTimestamp(task)
    if (f.dateRange.fromMs != null && t < f.dateRange.fromMs) return false
    if (f.dateRange.toMs != null && t > f.dateRange.toMs) return false
  }
  return true
}

export type TaskSort = 'recent' | 'oldest' | 'title' | 'duration'
export const TASK_SORT_LABEL: Record<TaskSort, string> = {
  recent: 'Most recent', oldest: 'Oldest', title: 'Title', duration: 'Longest',
}
export function compareTasks(a: Task, b: Task, sort: TaskSort): number {
  switch (sort) {
    case 'recent': return taskTimestamp(b) - taskTimestamp(a)
    case 'oldest': return taskTimestamp(a) - taskTimestamp(b)
    case 'title': return a.title.localeCompare(b.title)
    case 'duration': return (b.durationMs ?? 0) - (a.durationMs ?? 0)
  }
}
export type GroupBy = 'state' | 'date' | 'none'
export function defaultGroupBy(view: TaskView): GroupBy {
  if (view === 'active') return 'state'
  if (view === 'done' || view === 'all') return 'date'
  return 'none'
}

export interface TaskQuery {
  view: TaskView
  scope: TaskScope
  filters: TaskFilters
  groupBy: GroupBy
  sort: TaskSort
}
export interface QueryContext { nowMs: number; workspaceId: string }

/** Filter (view + scope + fields) then sort a task list for a query (§11.1 point 18). */
export function queryTasks(tasks: readonly Task[], q: TaskQuery, ctx: QueryContext): readonly Task[] {
  return tasks
    .filter((t) => taskInView(t, q.view, ctx.nowMs))
    .filter((t) => q.scope === 'all-workspaces' || t.workspaceId === ctx.workspaceId)
    .filter((t) => taskMatchesFilters(t, q.filters))
    .slice()
    .sort((a, b) => compareTasks(a, b, q.sort))
}

// Date groups (§11.1 point 3): Today, Yesterday, This week, Earlier.
export type DateGroup = 'today' | 'yesterday' | 'this-week' | 'earlier'
export const DATE_GROUP_ORDER: readonly DateGroup[] = ['today', 'yesterday', 'this-week', 'earlier']
export const DATE_GROUP_LABEL: Record<DateGroup, string> = {
  today: 'Today', yesterday: 'Yesterday', 'this-week': 'This week', earlier: 'Earlier',
}
export function dateGroupOf(ts: number, nowMs: number): DateGroup {
  const today = startOfDay(nowMs)
  if (ts >= today) return 'today'
  if (ts >= today - DAY_MS) return 'yesterday'
  if (ts >= today - 6 * DAY_MS) return 'this-week'
  return 'earlier'
}
// State groups, ordered by the §11.1 point 16 hierarchy (needs-you first, then running).
const STATE_GROUP_ORDER: readonly TaskState[] = [
  'needs-you', 'running', 'paused', 'queued', 'scheduled', 'done', 'failed', 'stopped', 'archived',
]
export const TASK_STATE_LABEL: Record<TaskState, string> = {
  queued: 'Queued', running: 'Running', 'needs-you': 'Needs you', paused: 'Paused',
  scheduled: 'Scheduled', done: 'Done', failed: 'Failed', stopped: 'Stopped', archived: 'Archived',
}

export interface TaskGroup { id: string; label: string; tasks: readonly Task[] }

/** Split an already-sorted, already-filtered list into sticky group sections (§11.0). */
export function groupTasks(tasks: readonly Task[], groupBy: GroupBy, nowMs: number): readonly TaskGroup[] {
  if (groupBy === 'none') return tasks.length ? [{ id: 'all', label: '', tasks }] : []
  if (groupBy === 'state') {
    return STATE_GROUP_ORDER
      .map((s): TaskGroup => ({ id: s, label: TASK_STATE_LABEL[s], tasks: tasks.filter((t) => t.state === s) }))
      .filter((g) => g.tasks.length > 0)
  }
  return DATE_GROUP_ORDER
    .map((d): TaskGroup => ({
      id: d, label: DATE_GROUP_LABEL[d],
      tasks: tasks.filter((t) => dateGroupOf(taskTimestamp(t), nowMs) === d),
    }))
    .filter((g) => g.tasks.length > 0)
}
export type BoardColumnId = 'queued' | 'running' | 'needs-you' | 'done-today'
export const BOARD_COLUMN_ORDER: readonly BoardColumnId[] = ['queued', 'running', 'needs-you', 'done-today']
export const BOARD_COLUMN_LABEL: Record<BoardColumnId, string> = {
  queued: 'Queued', running: 'Running', 'needs-you': 'Needs you', 'done-today': 'Done today',
}
/** Which board column a task sits in, or null if it belongs in none (§11.1 point 4). */
export function taskBoardColumn(task: Task, nowMs: number): BoardColumnId | null {
  switch (task.state) {
    case 'queued': return 'queued'
    case 'running': case 'paused': return 'running'
    case 'needs-you': return 'needs-you'
    default: return finishedToday(task, nowMs) ? 'done-today' : null
  }
}
export interface BoardColumn { id: BoardColumnId; label: string; tasks: readonly Task[] }
/** Board layout; under 1280 px Done today drops to a tab, leaving three columns (§11.1 point 13). */
export function boardColumns(tasks: readonly Task[], nowMs: number, compact = false): readonly BoardColumn[] {
  const ids = compact ? BOARD_COLUMN_ORDER.filter((c) => c !== 'done-today') : BOARD_COLUMN_ORDER
  return ids.map((id): BoardColumn => ({
    id, label: BOARD_COLUMN_LABEL[id], tasks: tasks.filter((t) => taskBoardColumn(t, nowMs) === id),
  }))
}
// Per-row derived pieces (§13.11 / §13.12).
export type TaskCoreState = 'ready' | 'executing' | 'waiting' | 'paused'
export type TaskStateGlyph = 'seal-check' | 'red-cross' | 'stop-square' | 'archive-box'
export type TaskStateVisual =
  | { kind: 'core'; core: TaskCoreState }
  | { kind: 'glyph'; glyph: TaskStateGlyph }
/** The left state slot: a live Core for in-flight tasks, a 16 px glyph for finished ones (§13.11). */
export function taskStateVisual(task: Task): TaskStateVisual {
  switch (task.state) {
    case 'queued': return { kind: 'core', core: 'ready' }
    case 'running': return { kind: 'core', core: 'executing' }
    case 'needs-you': return { kind: 'core', core: 'waiting' }
    case 'paused': return { kind: 'core', core: 'paused' }
    case 'scheduled': return { kind: 'core', core: 'ready' }
    case 'done': return { kind: 'glyph', glyph: 'seal-check' }
    case 'failed': return { kind: 'glyph', glyph: 'red-cross' }
    case 'stopped': return { kind: 'glyph', glyph: 'stop-square' }
    case 'archived': return { kind: 'glyph', glyph: 'archive-box' }
  }
}

export type LineTwoKind = 'step' | 'question' | 'result' | 'failure' | 'meta'
export interface TaskLineTwo { kind: LineTwoKind; text: string }
/** The row's second line and its kind (§13.11 Line 2). Relative-time text is added by the view. */
export function taskLineTwo(task: Task): TaskLineTwo {
  if (task.state === 'running' && task.step) {
    return { kind: 'step', text: `Step ${task.step.index} of ${task.step.total}: ${task.step.label}` }
  }
  if (task.state === 'needs-you' && task.question) return { kind: 'question', text: task.question }
  if (task.state === 'failed') return { kind: 'failure', text: task.failureReason ?? 'Task failed' }
  if (isFinished(task.state) && task.result) return { kind: 'result', text: task.result }
  if (task.result) return { kind: 'result', text: task.result }
  return { kind: 'meta', text: TASK_STATE_LABEL[task.state] }
}
export type RowAction = 'pause' | 'resume' | 'stop' | 'review' | 're-run' | 'open-outputs' | 'more'
export const ROW_ACTION_LABEL: Record<RowAction, string> = {
  pause: 'Pause', resume: 'Resume', stop: 'Stop', review: 'Review',
  're-run': 'Re-run', 'open-outputs': 'Open outputs', more: 'More',
}
/** Hover actions for a row, in order; More is always last (§11.1 point 6). */
export function rowActionsFor(state: TaskState): readonly RowAction[] {
  switch (state) {
    case 'running': return ['pause', 'stop', 'more']
    case 'paused': return ['resume', 'stop', 'more']
    case 'queued': return ['stop', 'more']
    case 'needs-you': return ['review', 'more']
    case 'done': case 'stopped': return ['re-run', 'open-outputs', 'more']
    case 'failed': return ['re-run', 'more']
    case 'scheduled': return ['more']
    case 'archived': return ['re-run', 'more']
  }
}

export const TASK_STATE_A11Y: Record<TaskState, string> = {
  queued: 'queued', running: 'running', 'needs-you': 'needs you', paused: 'paused',
  scheduled: 'scheduled', done: 'completed', failed: 'failed', stopped: 'stopped', archived: 'archived',
}
/** Row accessible name: title, state, time (§11.1 point 15). */
export function taskRowAccessibleName(task: Task, relativeTime: string): string {
  return `${task.title}, ${TASK_STATE_A11Y[task.state]}, ${relativeTime}`
}
export type BulkAction = 'archive' | 're-run' | 'export' | 'delete'
export interface BulkActionDef { id: BulkAction; label: string; danger?: boolean }
/** Bulk-bar actions for the current view (§11.1 point 6). Delete is permanent only from Archived. */
export function bulkActionsForView(view: TaskView): readonly BulkActionDef[] {
  if (view === 'archived') {
    return [
      { id: 're-run', label: 'Re-run' },
      { id: 'export', label: 'Export' },
      { id: 'delete', label: 'Delete permanently', danger: true },
    ]
  }
  return [
    { id: 'archive', label: 'Archive' },
    { id: 're-run', label: 'Re-run' },
    { id: 'export', label: 'Export' },
    { id: 'delete', label: 'Delete', danger: true },
  ]
}
export type ExportFormat = 'json' | 'markdown'
export const EXPORT_FORMAT_LABEL: Record<ExportFormat, string> = { json: 'JSON', markdown: 'Markdown report' }

export interface EmptyCopyAction { label: string; shortcut?: string }
export interface TaskEmptyCopy { title: string; description: string; action?: EmptyCopyAction }
/** Per-view empty-state copy (§11.1 point 11). `hasFilters` overrides with the no-match copy. */
export function taskEmptyCopy(view: TaskView, hasFilters: boolean): TaskEmptyCopy {
  if (hasFilters) {
    return { title: 'No tasks match these filters.', description: 'Try removing a filter or widening the date range.', action: { label: 'Clear filters' } }
  }
  switch (view) {
    case 'active': return { title: 'Nothing is running.', description: 'Tasks you launch appear here while they work.', action: { label: 'New task', shortcut: 'Ctrl+N' } }
    case 'needs-you': return { title: 'Nothing needs you.', description: 'Approvals and questions from running tasks land here.' }
    case 'scheduled': return { title: 'No scheduled tasks.', description: 'Automations and the Run later option create them.', action: { label: 'Open Automations' } }
    case 'done': return { title: 'Nothing here yet.', description: 'Finished tasks and their outputs are kept here.' }
    case 'archived': return { title: 'Nothing archived.', description: 'Archived tasks are kept for 90 days, then deleted.' }
    case 'all': return { title: 'No tasks yet.', description: 'Everything SXCLAW runs in this workspace shows up here.' }
  }
}

// ---- Keyboard + selection (§11.1 pt14/pt6) ----
// Resolver mirrors the sibling screen models (skillsModel.matchSkillsShortcut,
// agentsModel.matchAgentShortcut). Returns a discriminated action id — never a localized
// string — so the tasks/ .tsx layer owns wording and this increment adds no user-facing string.
export type TaskLayout = 'list' | 'board'
/** V toggles List and Board (§11.1 pt14). */
export function toggleTaskLayout(layout: TaskLayout): TaskLayout {
  return layout === 'list' ? 'board' : 'list'
}
export type TasksShortcut =
  | 'down' | 'up' | 'open' | 'preview' | 'select-toggle' | 'select-range'
  | 'archive' | 'retry' | 're-run' | 'prev-view' | 'next-view'
  | 'toggle-layout' | 'filter' | 'clear-selection'
export function matchTasksShortcut(key: string, ctrlOrMeta: boolean, shift = false): TasksShortcut | null {
  if (ctrlOrMeta) {
    if (key === 'r' || key === 'R') return shift ? 're-run' : 'retry' // Ctrl+Shift+R re-runs, Ctrl+R retries
    if (key === 'f' || key === 'F') return 'filter'
    return null
  }
  if (key === 'j' || key === 'J' || key === 'ArrowDown') return 'down'
  if (key === 'k' || key === 'K' || key === 'ArrowUp') return 'up'
  if (key === 'Enter') return 'open'
  if (key === ' ' || key === 'Spacebar' || key === 'Space') return 'preview'
  if (key === 'x' || key === 'X') return shift ? 'select-range' : 'select-toggle'
  if (key === 'e' || key === 'E') return 'archive'
  if (key === '[') return 'prev-view'
  if (key === ']') return 'next-view'
  if (key === 'v' || key === 'V') return 'toggle-layout'
  if (key === 'Escape' || key === 'Esc') return 'clear-selection'
  return null
}
/** Intents that act on the focused row (list view only). The rest — prev/next-view,
 *  toggle-layout, filter, clear-selection — are screen-level and stay live in board layout
 *  too, so the .tsx suppresses only THIS set while the board (2-D nav) is showing (§11.1 pt14). */
export const ROW_NAV_SHORTCUTS: ReadonlySet<TasksShortcut> = new Set<TasksShortcut>([
  'down', 'up', 'open', 'preview', 'select-toggle', 'select-range', 'archive', 'retry', 're-run',
])
/** [ and ] step to the previous / next view, wrapping around the fixed ring (§11.1 pt14). */
export function cycleTaskView(current: TaskView, dir: 1 | -1): TaskView {
  const n = TASK_VIEW_ORDER.length
  const i = TASK_VIEW_ORDER.indexOf(current)
  const start = i === -1 ? 0 : i
  return TASK_VIEW_ORDER[(start + dir + n) % n]!
}

/** Flat task-id order for J / K navigation: the tasks in group order (list view). */
export function flatTaskOrder(groups: readonly TaskGroup[]): string[] {
  return groups.flatMap((g) => g.tasks.map((t) => t.id))
}
/** J / K move, clamped; from null lands on the first (down) or last (up) row. */
export function moveTaskSelection(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null
  if (current === null) return dir === 1 ? order[0]! : order[order.length - 1]!
  const i = order.indexOf(current)
  if (i === -1) return dir === 1 ? order[0]! : order[order.length - 1]!
  const next = Math.max(0, Math.min(order.length - 1, i + dir))
  return order[next]!
}
/** X toggles a single row's membership in the multi-selection (§11.1 pt14). */
export function toggleTaskSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
}
/** Shift+X range (§11.1 pt14): the ids from the anchor to the focused row, inclusive, in
 *  visual order — the caller unions these into the current selection. */
export function rangeTaskIds(order: readonly string[], anchorId: string, targetId: string): string[] {
  const b = order.indexOf(targetId)
  if (b === -1) return []
  const a = order.indexOf(anchorId)
  if (a === -1) return [targetId]
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return order.slice(lo, hi + 1)
}
/** Resolve a selection id set back to tasks, preserving the given list order (bulk bar). */
export function selectedTasks(tasks: readonly Task[], selectedIds: readonly string[]): Task[] {
  const set = new Set(selectedIds)
  return tasks.filter((t) => set.has(t.id))
}
// Per-task guards for the keyboard actions, so the caller only fires when honest (§11.1 pt6/14).
export function canArchiveTask(task: Task): boolean { return task.state !== 'archived' }
export function canRetryTask(task: Task): boolean { return task.state === 'failed' } // Ctrl+R
export function canReRunTask(task: Task): boolean { return isFinished(task.state) || task.state === 'archived' } // Ctrl+Shift+R
