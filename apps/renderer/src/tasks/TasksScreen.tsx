// Tasks screen (PRD §11.1): the whole screen assembled from the tasks model + the
// TaskRow / TaskCard / TaskBoard components and the shared Aperture primitives. A 56 px
// header (title + New task, Ctrl+N), a 40 px toolbar (pill view Tabs with counts, filter
// chips, a 240 px filter field, sort + group-by menus, a List/Board toggle), then the
// grouped list or the board on the Stage, per-view empty and error states, and a 44 px
// bulk bar when rows are selected. Presentational: all data + callbacks come from props;
// nowMs is passed in so relative time stays deterministic. Mounting is the caller's job.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Plus, List as ListIcon, LayoutGrid, ArrowDownUp, Rows3, ChevronDown, Check, X, ListChecks } from 'lucide-react'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { TextField } from '../primitives/TextField'
import { Tabs, type TabItem } from '../primitives/Tabs'
import { Chip } from '../primitives/Chip'
import { Menu, type MenuItem } from '../primitives/Menu'
import { EmptyState, type EmptyStateAction } from '../primitives/EmptyState'
import { ErrorPanel } from '../primitives/ErrorPanel'
import { Kbd } from '../primitives/Kbd'
import { TaskRow } from './TaskRow'
import { TaskBoard } from './TaskBoard'
import { formatRelativeTime, formatTaskDuration } from './taskFormat'
import './tasks.css'
import {
  TASK_VIEW_ORDER, TASK_VIEW_LABEL, TASK_SORT_LABEL, TASK_STATE_LABEL,
  taskInView, queryTasks, groupTasks, boardColumns, defaultGroupBy,
  hasActiveFilters, taskTimestamp, taskEmptyCopy, bulkActionsForView,
  matchTasksShortcut, flatTaskOrder, moveTaskSelection, toggleTaskSelection,
  rangeTaskIds, cycleTaskView, toggleTaskLayout, ROW_NAV_SHORTCUTS,
  canArchiveTask, canRetryTask, canReRunTask,
  type Task, type TaskView, type TaskScope, type TaskFilters, type TaskSort,
  type GroupBy, type RowAction, type BulkAction, type TaskState, type TasksShortcut,
} from './taskModel'

const GROUP_LABEL: Record<GroupBy, string> = { none: 'No grouping', state: 'By status', date: 'By date' }
const ALL_STATES: readonly TaskState[] = [
  'queued', 'running', 'needs-you', 'paused', 'scheduled', 'done', 'failed', 'stopped', 'archived',
]

export interface TasksScreenError { title: string; description?: string }
export interface TasksScreenProps {
  tasks: readonly Task[]
  nowMs: number
  workspaceId: string
  loading?: boolean
  error?: TasksScreenError | null
  defaultView?: TaskView
  /** Under 1280 px the caller passes true: hide model + duration, drop the Done-today column. */
  compact?: boolean
  onNewTask?: () => void
  onOpenTask?: (task: Task) => void
  /** Space quick-look (§11.1 pt14). Wired only when the caller supplies a preview surface;
   *  with no handler, Space is a no-op (we never fake a preview). */
  onQuickLook?: (task: Task) => void
  onRowAction?: (task: Task, action: RowAction) => void
  onBulkAction?: (action: BulkAction, ids: readonly string[]) => void
  onOpenAutomations?: () => void
  onRetry?: () => void
  className?: string
}

export function TasksScreen(props: TasksScreenProps): React.JSX.Element {
  const { tasks, nowMs, workspaceId, loading = false, error, compact = false, className } = props
  const { onNewTask, onOpenTask, onQuickLook, onRowAction, onBulkAction, onOpenAutomations, onRetry } = props

  const [view, setView] = useState<TaskView>(props.defaultView ?? 'active')
  const [scope] = useState<TaskScope>('workspace')
  const [filters, setFilters] = useState<TaskFilters>({})
  const [textQuery, setTextQuery] = useState('')
  const [sort, setSort] = useState<TaskSort>('recent')
  const [groupByOverride, setGroupByOverride] = useState<GroupBy | null>(null)
  const [layout, setLayout] = useState<'list' | 'board'>('list')
  const [selected, setSelected] = useState<readonly string[]>([])
  // Roving keyboard focus (§11.1 pt14/15): focusedId is the row the arrows/J·K land on,
  // anchorId is where a Shift+X range extends from. sectionRef scopes the DOM focus queries.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [anchorId, setAnchorId] = useState<string | null>(null)
  const sectionRef = useRef<HTMLElement | null>(null)

  const groupBy = groupByOverride ?? defaultGroupBy(view)
  const filtersActive = hasActiveFilters(filters) || textQuery.trim().length > 0

  const changeView = useCallback((v: string): void => {
    setView(v as TaskView)
    setGroupByOverride(null)
    setSelected([])
    setFocusedId(null)
    setAnchorId(null)
  }, [])
  const clearFilters = useCallback((): void => { setFilters({}); setTextQuery('') }, [])
  const toggleSelect = useCallback((t: Task): void => {
    setSelected((prev) => (prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]))
  }, [])
  const clearSelection = useCallback((): void => setSelected([]), [])
  const setFilter = useCallback(<K extends keyof TaskFilters>(key: K, value: TaskFilters[K] | undefined): void => {
    setSelected([])
    setFilters((prev) => {
      const next = { ...prev }
      if (value == null) delete next[key]
      else next[key] = value
      return next
    })
  }, [])

  const relativeTime = useCallback((t: Task): string => formatRelativeTime(taskTimestamp(t), nowMs), [nowMs])

  const counts = useMemo(() => {
    const inScope = tasks.filter((t) => scope === 'all-workspaces' || t.workspaceId === workspaceId)
    const c = {} as Record<TaskView, number>
    for (const v of TASK_VIEW_ORDER) c[v] = inScope.filter((t) => taskInView(t, v, nowMs)).length
    return c
  }, [tasks, scope, workspaceId, nowMs])

  const filtered = useMemo(() => {
    const base = queryTasks(tasks, { view, scope, filters, groupBy, sort }, { nowMs, workspaceId })
    const q = textQuery.trim().toLowerCase()
    return q ? base.filter((t) => t.title.toLowerCase().includes(q)) : base
  }, [tasks, view, scope, filters, groupBy, sort, nowMs, workspaceId, textQuery])

  const groups = useMemo(() => groupTasks(filtered, groupBy, nowMs), [filtered, groupBy, nowMs])
  const columns = useMemo(() => boardColumns(filtered, nowMs, compact), [filtered, nowMs, compact])
  // Flat visual order for J/K roving focus and Shift+X range selection (list view).
  const order = useMemo(() => flatTaskOrder(groups), [groups])
  // One tab stop: the focused row if it still exists, else the first row (§11.1 pt15).
  const rovingId = focusedId && order.includes(focusedId) ? focusedId : (order[0] ?? null)
  const taskById = useCallback((id: string | null): Task | undefined =>
    id ? filtered.find((t) => t.id === id) : undefined, [filtered])
  const focusRow = useCallback((id: string | null): void => {
    setFocusedId(id)
    if (!id) return
    const el = sectionRef.current?.querySelector(`[data-task-id="${id}"]`)
    if (el instanceof HTMLElement) el.focus()
  }, [])

  const modelsAvailable = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.model).filter((m): m is string => !!m))).sort(),
    [tasks],
  )
  const capsAvailable = useMemo(
    () => Array.from(new Set(tasks.flatMap((t) => t.capabilities ?? []))).sort(),
    [tasks],
  )

  const check = <Check size={14} strokeWidth={2} aria-hidden />
  const sortItems: MenuItem[] = (['recent', 'oldest', 'title', 'duration'] as TaskSort[]).map((s) => ({
    id: s, label: TASK_SORT_LABEL[s], ...(s === sort ? { icon: check } : {}), onSelect: () => setSort(s),
  }))
  const groupItems: MenuItem[] = (['none', 'state', 'date'] as GroupBy[]).map((g) => ({
    id: g, label: GROUP_LABEL[g], ...(g === groupBy ? { icon: check } : {}), onSelect: () => setGroupByOverride(g),
  }))
  const statusItems: MenuItem[] = [
    { id: '__any', label: 'Any status', ...(filters.state == null ? { icon: check } : {}), onSelect: () => setFilter('state', undefined) },
    { id: '__sep', kind: 'separator' },
    ...ALL_STATES.map((s): MenuItem => ({
      id: s, label: TASK_STATE_LABEL[s], ...(filters.state === s ? { icon: check } : {}), onSelect: () => setFilter('state', s),
    })),
  ]
  const modelItems: MenuItem[] = [
    { id: '__any', label: 'Any model', ...(filters.model == null ? { icon: check } : {}), onSelect: () => setFilter('model', undefined) },
    { id: '__sep', kind: 'separator' },
    ...modelsAvailable.map((m): MenuItem => ({
      id: m, label: m, ...(filters.model === m ? { icon: check } : {}), onSelect: () => setFilter('model', m),
    })),
  ]
  const capItems: MenuItem[] = [
    { id: '__any', label: 'Any capability', ...(filters.capabilityClass == null ? { icon: check } : {}), onSelect: () => setFilter('capabilityClass', undefined) },
    { id: '__sep', kind: 'separator' },
    ...capsAvailable.map((cap): MenuItem => ({
      id: cap, label: cap, ...(filters.capabilityClass === cap ? { icon: check } : {}), onSelect: () => setFilter('capabilityClass', cap),
    })),
  ]

  const copy = taskEmptyCopy(view, filtersActive)
  const emptyHandler =
    copy.action?.label === 'New task' ? onNewTask
    : copy.action?.label === 'Open Automations' ? onOpenAutomations
    : copy.action?.label === 'Clear filters' ? clearFilters
    : undefined
  const emptyAction: EmptyStateAction | undefined = copy.action
    ? {
        label: copy.action.label,
        variant: 'primary',
        ...(copy.action.shortcut ? { shortcut: copy.action.shortcut } : {}),
        ...(emptyHandler ? { onClick: emptyHandler } : {}),
        ...(copy.action.label === 'New task' ? { leadingIcon: <Plus size={16} strokeWidth={2} /> } : {}),
      }
    : undefined

  // §11.1 pt14 keyboard map. The pure resolver (matchTasksShortcut) turns a key into an intent;
  // this owns the side effects. Row-focus intents apply to the list only; while the caller is
  // typing in the filter field we yield everything except the Ctrl-chords.
  const ROW_NAV: ReadonlySet<TasksShortcut> = ROW_NAV_SHORTCUTS
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const ctrlOrMeta = e.ctrlKey || e.metaKey
    if (ctrlOrMeta && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); onNewTask?.(); return }
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    if (typing && !ctrlOrMeta) return
    const s = matchTasksShortcut(e.key, ctrlOrMeta, e.shiftKey)
    if (!s) return
    if (layout === 'board' && ROW_NAV.has(s)) return // 2-D board nav is out of scope here
    switch (s) {
      case 'down': e.preventDefault(); focusRow(moveTaskSelection(order, focusedId, 1)); break
      case 'up': e.preventDefault(); focusRow(moveTaskSelection(order, focusedId, -1)); break
      case 'open': { const t = taskById(focusedId ?? rovingId); if (t) { e.preventDefault(); onOpenTask?.(t) } break }
      case 'preview': { const t = taskById(focusedId ?? rovingId); if (t && onQuickLook) { e.preventDefault(); onQuickLook(t) } break }
      case 'select-toggle': { const id = focusedId ?? rovingId; if (id) { e.preventDefault(); setSelected((p) => toggleTaskSelection(p, id)); setAnchorId(id) } break }
      case 'select-range': {
        const id = focusedId ?? rovingId
        if (!id) break
        e.preventDefault()
        if (anchorId) setSelected((p) => Array.from(new Set([...p, ...rangeTaskIds(order, anchorId, id)])))
        else { setSelected((p) => toggleTaskSelection(p, id)); setAnchorId(id) }
        break
      }
      case 'archive': { const t = taskById(focusedId ?? rovingId); if (t && canArchiveTask(t)) { e.preventDefault(); onBulkAction?.('archive', [t.id]) } break }
      case 'retry': { const t = taskById(focusedId ?? rovingId); if (t && canRetryTask(t)) { e.preventDefault(); onRowAction?.(t, 're-run') } break }
      case 're-run': { const t = taskById(focusedId ?? rovingId); if (t && canReRunTask(t)) { e.preventDefault(); onRowAction?.(t, 're-run') } break }
      case 'prev-view': e.preventDefault(); changeView(cycleTaskView(view, -1)); break
      case 'next-view': e.preventDefault(); changeView(cycleTaskView(view, 1)); break
      case 'toggle-layout': e.preventDefault(); setLayout(toggleTaskLayout); break
      case 'filter': {
        e.preventDefault()
        const input = sectionRef.current?.querySelector('.ap-tasks-search input')
        if (input instanceof HTMLElement) input.focus()
        break
      }
      case 'clear-selection':
        e.preventDefault()
        if (selected.length > 0) clearSelection()
        else setFocusedId(null)
        break
    }
  }
  const tabs: TabItem[] = TASK_VIEW_ORDER.map((v) => ({ id: v, label: TASK_VIEW_LABEL[v], count: counts[v] }))

  return (
    <section ref={sectionRef} className={`ap-tasks${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-tasks-header">
        <h1 className="ap-tasks-title t-title-l">Tasks</h1>
        <div className="ap-tasks-header-actions">
          <Button variant="primary" size="m" leadingIcon={<Plus size={16} strokeWidth={2} />} onClick={onNewTask}>New task</Button>
          <Kbd keys="Ctrl+N" size="small" />
        </div>
      </header>

      <div className="ap-tasks-toolbar">
        <Tabs variant="pill" label="Task views" tabs={tabs} value={view} onChange={changeView} className="ap-tasks-views" />
        <div className="ap-tasks-toolbar-spacer" />
        <div className="ap-tasks-filters">
          <MenuTrigger items={statusItems}>
            {(toggle) => (
              <Chip variant="filter" label={filters.state ? `Status: ${TASK_STATE_LABEL[filters.state]}` : 'Status'}
                active={filters.state != null} onClick={toggle} />
            )}
          </MenuTrigger>
          {modelsAvailable.length > 0 ? (
            <MenuTrigger items={modelItems}>
              {(toggle) => (
                <Chip variant="filter" label={filters.model ? `Model: ${filters.model}` : 'Model'}
                  active={filters.model != null} onClick={toggle} />
              )}
            </MenuTrigger>
          ) : null}
          {capsAvailable.length > 0 ? (
            <MenuTrigger items={capItems}>
              {(toggle) => (
                <Chip variant="filter" label={filters.capabilityClass ? `Uses: ${filters.capabilityClass}` : 'Capability'}
                  active={filters.capabilityClass != null} onClick={toggle} />
              )}
            </MenuTrigger>
          ) : null}
          <Chip variant="filter" label="Has outputs" active={filters.hasOutputs === true}
            onClick={() => setFilter('hasOutputs', filters.hasOutputs === true ? undefined : true)} />
          <Chip variant="filter" label="Had errors" active={filters.hadErrors === true}
            onClick={() => setFilter('hadErrors', filters.hadErrors === true ? undefined : true)} />
          <Chip variant="filter" label="Used cloud" active={filters.residency === 'used-cloud'}
            onClick={() => setFilter('residency', filters.residency === 'used-cloud' ? undefined : 'used-cloud')} />
          {filtersActive ? <Button variant="ghost" size="s" onClick={clearFilters}>Clear</Button> : null}
        </div>
        <div className="ap-tasks-search">
          <TextField variant="search" size="s" label="Filter tasks" placeholder="Filter tasks" value={textQuery} onChange={setTextQuery} />
        </div>
        <MenuTrigger items={sortItems}>
          {(toggle) => (
            <Button variant="ghost" size="s" leadingIcon={<ArrowDownUp size={14} />} trailingIcon={<ChevronDown size={14} />} onClick={toggle}>
              {TASK_SORT_LABEL[sort]}
            </Button>
          )}
        </MenuTrigger>
        <MenuTrigger items={groupItems}>
          {(toggle) => (
            <Button variant="ghost" size="s" leadingIcon={<Rows3 size={14} />} trailingIcon={<ChevronDown size={14} />} onClick={toggle}>
              {GROUP_LABEL[groupBy]}
            </Button>
          )}
        </MenuTrigger>
        <span className="ap-tasks-layout" role="group" aria-label="Layout">
          <IconButton variant="toggle" size="s" label="List view" pressed={layout === 'list'} icon={<ListIcon size={16} />} onClick={() => setLayout('list')} />
          <IconButton variant="toggle" size="s" label="Board view" pressed={layout === 'board'} icon={<LayoutGrid size={16} />} onClick={() => setLayout('board')} />
        </span>
      </div>

      <div className="ap-tasks-body">
        {loading ? (
          <div className="ap-tasks-skeletons" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="ap-tasks-skeleton" />)}
          </div>
        ) : error ? (
          <ErrorPanel title={error.title} {...(error.description ? { description: error.description } : {})} {...(onRetry ? { onRetry } : {})} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<ListChecks size={20} />} title={copy.title} description={copy.description} {...(emptyAction ? { action: emptyAction } : {})} />
        ) : layout === 'board' ? (
          <TaskBoard
            columns={columns}
            relativeTime={relativeTime}
            {...(selected.length === 1 ? { selectedId: selected[0]! } : {})}
            onSelect={toggleSelect}
            {...(onOpenTask ? { onOpen: onOpenTask } : {})}
            onAction={(t, a) => onRowAction?.(t, a)}
          />
        ) : (
          <div className="ap-tasks-list" role="grid" aria-label={`Tasks, ${TASK_VIEW_LABEL[view]}`} aria-rowcount={filtered.length}>
            {groups.map((g) => (
              <div key={g.id} className="ap-tasks-group" role="rowgroup" {...(g.label ? { 'aria-label': g.label } : {})}>
                {g.label ? (
                  <div className="ap-tasks-group-head" aria-hidden>
                    <span className="ap-tasks-group-label t-caps-xs">{g.label}</span>
                    <span className="ap-tasks-group-count t-mono-xs">{g.tasks.length}</span>
                  </div>
                ) : null}
                {g.tasks.map((t) => {
                  const dur = formatTaskDuration(t.durationMs)
                  return (
                    <TaskRow
                      key={t.id}
                      task={t}
                      relativeTime={relativeTime(t)}
                      {...(dur ? { durationText: dur } : {})}
                      selected={selected.includes(t.id)}
                      showWorkspaceDot={scope === 'all-workspaces'}
                      compact={compact}
                      tabIndex={t.id === rovingId ? 0 : -1}
                      onSelect={() => { toggleSelect(t); setFocusedId(t.id); setAnchorId(t.id) }}
                      onOpen={() => onOpenTask?.(t)}
                      onAction={(a) => onRowAction?.(t, a)}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {selected.length > 0 ? (
        <div className="ap-tasks-bulkbar" role="region" aria-label="Bulk actions">
          <span className="ap-tasks-bulk-count t-label-m">{selected.length} selected</span>
          <div className="ap-tasks-bulk-actions">
            {bulkActionsForView(view).map((b) => (
              <Button key={b.id} variant={b.danger ? 'danger' : 'secondary'} size="s"
                onClick={() => { onBulkAction?.(b.id, selected); if (b.id === 'archive' || b.id === 'delete') clearSelection() }}>
                {b.label}
              </Button>
            ))}
          </div>
          <IconButton variant="ghost" size="s" label="Clear selection" icon={<X size={16} />} onClick={clearSelection} />
        </div>
      ) : null}
    </section>
  )
}
// A filter chip / toolbar button that opens a Menu anchored to its own bottom-left. The
// trigger is supplied via render-child so the same wrapper serves both Chip and Button
// triggers; the anchor rect is read from the wrapping span (neither Chip nor Button
// forwards a ref). Open state is local — the toolbar owns only the filter/sort values.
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
      <Menu open={open} items={items} anchorRect={anchorRect} onClose={() => setOpen(false)} minWidth={minWidth ?? 200} />
    </span>
  )
}

