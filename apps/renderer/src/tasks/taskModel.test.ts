import { describe, it, expect } from 'vitest'
import {
  TASK_VIEW_ORDER, TASK_VIEW_LABEL, isFinished, taskTimestamp, taskInView,
  hasActiveFilters, taskMatchesFilters, compareTasks, defaultGroupBy, queryTasks,
  dateGroupOf, DATE_GROUP_ORDER, groupTasks, taskBoardColumn, boardColumns,
  taskStateVisual, taskLineTwo, rowActionsFor, taskRowAccessibleName,
  bulkActionsForView, taskEmptyCopy, TASK_STATE_LABEL,
  toggleTaskLayout, matchTasksShortcut, cycleTaskView, flatTaskOrder, moveTaskSelection,
  toggleTaskSelection, rangeTaskIds, selectedTasks, canArchiveTask, canRetryTask, canReRunTask,
  ROW_NAV_SHORTCUTS,
  type Task, type TaskView, type TaskFilters, type TaskGroup,
} from './taskModel'

// A fixed "now" at local noon so start-of-day math is timezone-robust in the node env.
const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()
const DAY = 86_400_000

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1', title: 'Rename invoices', state: 'done', workspaceId: 'w1',
    residency: 'on-device', outputCount: 3, hadError: false,
    createdAt: NOW - DAY, updatedAt: NOW, finishedAt: NOW, ...over,
  }
}

describe('views', () => {
  it('orders and labels the six views', () => {
    expect(TASK_VIEW_ORDER).toEqual(['active', 'needs-you', 'scheduled', 'done', 'all', 'archived'])
    expect(TASK_VIEW_LABEL['needs-you']).toBe('Needs you')
  })

  it('active holds in-flight tasks and today-finished ones', () => {
    for (const s of ['queued', 'running', 'needs-you', 'paused'] as const) {
      expect(taskInView(task({ state: s }), 'active', NOW)).toBe(true)
    }
    expect(taskInView(task({ state: 'done', finishedAt: NOW }), 'active', NOW)).toBe(true)
    expect(taskInView(task({ state: 'done', finishedAt: NOW - 3 * DAY }), 'active', NOW)).toBe(false)
    expect(taskInView(task({ state: 'scheduled' }), 'active', NOW)).toBe(false)
  })

  it('needs-you / scheduled / archived are exact; done is any finished; all excludes archived', () => {
    expect(taskInView(task({ state: 'needs-you' }), 'needs-you', NOW)).toBe(true)
    expect(taskInView(task({ state: 'scheduled' }), 'scheduled', NOW)).toBe(true)
    expect(taskInView(task({ state: 'archived' }), 'archived', NOW)).toBe(true)
    for (const s of ['done', 'failed', 'stopped'] as const) {
      expect(taskInView(task({ state: s }), 'done', NOW)).toBe(true)
    }
    expect(taskInView(task({ state: 'archived' }), 'all', NOW)).toBe(false)
    expect(taskInView(task({ state: 'running' }), 'all', NOW)).toBe(true)
  })
})
describe('finished + timestamp', () => {
  it('isFinished covers done/failed/stopped only', () => {
    expect(isFinished('done')).toBe(true)
    expect(isFinished('failed')).toBe(true)
    expect(isFinished('stopped')).toBe(true)
    expect(isFinished('running')).toBe(false)
  })
  it('taskTimestamp prefers finishedAt, then scheduledFor, then updatedAt', () => {
    expect(taskTimestamp(task({ finishedAt: 5, updatedAt: 2, createdAt: 1 }))).toBe(5)
    const noFinish = task({ state: 'scheduled', scheduledFor: 9, updatedAt: 2 })
    delete (noFinish as { finishedAt?: number }).finishedAt
    expect(taskTimestamp(noFinish)).toBe(9)
  })
})

describe('filters', () => {
  it('hasActiveFilters detects any set field including a partial date range', () => {
    expect(hasActiveFilters({})).toBe(false)
    expect(hasActiveFilters({ model: 'opus' })).toBe(true)
    expect(hasActiveFilters({ dateRange: {} })).toBe(false)
    expect(hasActiveFilters({ dateRange: { fromMs: 1 } })).toBe(true)
    expect(hasActiveFilters({ hasOutputs: false })).toBe(true)
  })
  it('matches on state, capability, model, residency, outputs, errors, range', () => {
    const t = task({ state: 'done', capabilities: ['files', 'web'], model: 'opus', residency: 'used-cloud', outputCount: 2, hadError: true, finishedAt: NOW })
    expect(taskMatchesFilters(t, { state: 'done' })).toBe(true)
    expect(taskMatchesFilters(t, { state: 'failed' })).toBe(false)
    expect(taskMatchesFilters(t, { capabilityClass: 'files' })).toBe(true)
    expect(taskMatchesFilters(t, { capabilityClass: 'shell' })).toBe(false)
    expect(taskMatchesFilters(t, { model: 'opus' })).toBe(true)
    expect(taskMatchesFilters(t, { residency: 'on-device' })).toBe(false)
    expect(taskMatchesFilters(t, { hasOutputs: true })).toBe(true)
    expect(taskMatchesFilters(t, { hasOutputs: false })).toBe(false)
    expect(taskMatchesFilters(t, { hadErrors: true })).toBe(true)
    expect(taskMatchesFilters(t, { dateRange: { fromMs: NOW - DAY, toMs: NOW + DAY } })).toBe(true)
    expect(taskMatchesFilters(t, { dateRange: { fromMs: NOW + DAY } })).toBe(false)
  })
})

describe('sort + query', () => {
  it('compareTasks orders by recency, age, title, duration', () => {
    const a = task({ id: 'a', title: 'Alpha', finishedAt: NOW - DAY, durationMs: 10 })
    const b = task({ id: 'b', title: 'Bravo', finishedAt: NOW, durationMs: 99 })
    expect(compareTasks(a, b, 'recent')).toBeGreaterThan(0)
    expect(compareTasks(a, b, 'oldest')).toBeLessThan(0)
    expect(compareTasks(a, b, 'title')).toBeLessThan(0)
    expect(compareTasks(a, b, 'duration')).toBeGreaterThan(0)
  })
  it('queryTasks applies view, scope and filters then sorts', () => {
    const tasks = [
      task({ id: 'a', state: 'running', workspaceId: 'w1', updatedAt: NOW }),
      task({ id: 'b', state: 'done', workspaceId: 'w2', finishedAt: NOW }),
      task({ id: 'c', state: 'archived', workspaceId: 'w1' }),
    ]
    const q = { view: 'all' as TaskView, scope: 'workspace' as const, filters: {} as TaskFilters, groupBy: 'none' as const, sort: 'recent' as const }
    const res = queryTasks(tasks, q, { nowMs: NOW, workspaceId: 'w1' })
    expect(res.map((t) => t.id)).toEqual(['a']) // b is other workspace, c is archived
    const all = queryTasks(tasks, { ...q, scope: 'all-workspaces' }, { nowMs: NOW, workspaceId: 'w1' })
    expect(all.map((t) => t.id).sort()).toEqual(['a', 'b'])
  })
})
describe('grouping', () => {
  it('defaultGroupBy: active by state, done/all by date, else none', () => {
    expect(defaultGroupBy('active')).toBe('state')
    expect(defaultGroupBy('done')).toBe('date')
    expect(defaultGroupBy('all')).toBe('date')
    expect(defaultGroupBy('needs-you')).toBe('none')
  })
  it('dateGroupOf buckets today/yesterday/this-week/earlier', () => {
    expect(dateGroupOf(NOW, NOW)).toBe('today')
    expect(dateGroupOf(NOW - DAY, NOW)).toBe('yesterday')
    expect(dateGroupOf(NOW - 3 * DAY, NOW)).toBe('this-week')
    expect(dateGroupOf(NOW - 30 * DAY, NOW)).toBe('earlier')
    expect(DATE_GROUP_ORDER[0]).toBe('today')
  })
  it('groupTasks by none/state/date drops empty groups and keeps order', () => {
    const tasks = [
      task({ id: 'r', state: 'running', finishedAt: NOW }),
      task({ id: 'n', state: 'needs-you', finishedAt: NOW }),
    ]
    expect(groupTasks(tasks, 'none', NOW)).toHaveLength(1)
    const byState = groupTasks(tasks, 'state', NOW)
    expect(byState.map((g) => g.id)).toEqual(['needs-you', 'running']) // needs-you first (§16)
    expect(byState[0]?.label).toBe(TASK_STATE_LABEL['needs-you'])
    const dated = groupTasks([task({ id: 'x', finishedAt: NOW - 30 * DAY })], 'date', NOW)
    expect(dated.map((g) => g.id)).toEqual(['earlier'])
  })
})

describe('board', () => {
  it('taskBoardColumn maps states; paused rides Running; today-finished is Done today', () => {
    expect(taskBoardColumn(task({ state: 'queued' }), NOW)).toBe('queued')
    expect(taskBoardColumn(task({ state: 'running' }), NOW)).toBe('running')
    expect(taskBoardColumn(task({ state: 'paused' }), NOW)).toBe('running')
    expect(taskBoardColumn(task({ state: 'needs-you' }), NOW)).toBe('needs-you')
    expect(taskBoardColumn(task({ state: 'done', finishedAt: NOW }), NOW)).toBe('done-today')
    expect(taskBoardColumn(task({ state: 'done', finishedAt: NOW - 3 * DAY }), NOW)).toBeNull()
    expect(taskBoardColumn(task({ state: 'scheduled' }), NOW)).toBeNull()
  })
  it('boardColumns is four columns, three when compact (Done today drops)', () => {
    expect(boardColumns([], NOW).map((c) => c.id)).toEqual(['queued', 'running', 'needs-you', 'done-today'])
    expect(boardColumns([], NOW, true).map((c) => c.id)).toEqual(['queued', 'running', 'needs-you'])
  })
})
describe('row derived pieces', () => {
  it('taskStateVisual: Core for live, glyph for finished', () => {
    expect(taskStateVisual(task({ state: 'running' }))).toEqual({ kind: 'core', core: 'executing' })
    expect(taskStateVisual(task({ state: 'needs-you' }))).toEqual({ kind: 'core', core: 'waiting' })
    expect(taskStateVisual(task({ state: 'paused' }))).toEqual({ kind: 'core', core: 'paused' })
    expect(taskStateVisual(task({ state: 'done' }))).toEqual({ kind: 'glyph', glyph: 'seal-check' })
    expect(taskStateVisual(task({ state: 'failed' }))).toEqual({ kind: 'glyph', glyph: 'red-cross' })
    expect(taskStateVisual(task({ state: 'stopped' }))).toEqual({ kind: 'glyph', glyph: 'stop-square' })
    expect(taskStateVisual(task({ state: 'archived' }))).toEqual({ kind: 'glyph', glyph: 'archive-box' })
  })
  it('taskLineTwo picks step / question / result / failure', () => {
    expect(taskLineTwo(task({ state: 'running', step: { index: 3, total: 6, label: 'Filling the expense form' } })))
      .toEqual({ kind: 'step', text: 'Step 3 of 6: Filling the expense form' })
    expect(taskLineTwo(task({ state: 'needs-you', question: 'Approve payment?' })))
      .toEqual({ kind: 'question', text: 'Approve payment?' })
    expect(taskLineTwo(task({ state: 'done', result: 'Renamed 42 files, 3 outputs' })))
      .toEqual({ kind: 'result', text: 'Renamed 42 files, 3 outputs' })
    expect(taskLineTwo(task({ state: 'failed', failureReason: 'Network error' })))
      .toEqual({ kind: 'failure', text: 'Network error' })
    expect(taskLineTwo(task({ state: 'queued', result: undefined as unknown as string })).kind).toBe('meta')
  })
  it('rowActionsFor: state-specific, More always last', () => {
    expect(rowActionsFor('running')).toEqual(['pause', 'stop', 'more'])
    expect(rowActionsFor('paused')).toEqual(['resume', 'stop', 'more'])
    expect(rowActionsFor('needs-you')).toEqual(['review', 'more'])
    expect(rowActionsFor('done')).toEqual(['re-run', 'open-outputs', 'more'])
    expect(rowActionsFor('failed')).toEqual(['re-run', 'more'])
    for (const s of ['running', 'paused', 'queued', 'needs-you', 'done', 'failed', 'scheduled', 'archived', 'stopped'] as const) {
      expect(rowActionsFor(s).at(-1)).toBe('more')
    }
  })
  it('taskRowAccessibleName is title, state, time (§15)', () => {
    expect(taskRowAccessibleName(task({ title: 'Rename invoices', state: 'done' }), '2 hours ago'))
      .toBe('Rename invoices, completed, 2 hours ago')
  })
})

describe('bulk + empty copy', () => {
  it('bulkActionsForView: Archived deletes permanently; others move to Archived', () => {
    expect(bulkActionsForView('done').map((b) => b.id)).toEqual(['archive', 're-run', 'export', 'delete'])
    const arch = bulkActionsForView('archived')
    expect(arch.map((b) => b.id)).toEqual(['re-run', 'export', 'delete'])
    expect(arch.find((b) => b.id === 'delete')?.label).toBe('Delete permanently')
    expect(arch.find((b) => b.id === 'delete')?.danger).toBe(true)
  })
  it('taskEmptyCopy per view, with filter override', () => {
    expect(taskEmptyCopy('active', false).action?.shortcut).toBe('Ctrl+N')
    expect(taskEmptyCopy('scheduled', false).action?.label).toBe('Open Automations')
    expect(taskEmptyCopy('archived', false).description).toContain('90 days')
    const filtered = taskEmptyCopy('active', true)
    expect(filtered.title).toBe('No tasks match these filters.')
    expect(filtered.action?.label).toBe('Clear filters')
  })
})

describe('keyboard + selection (§11.1 pt14/pt6)', () => {
  const groups: TaskGroup[] = [
    { id: 'running', label: 'Running', tasks: [task({ id: 'a' }), task({ id: 'b' })] },
    { id: 'done', label: 'Done', tasks: [task({ id: 'c' })] },
  ]
  const order = flatTaskOrder(groups)

  it('resolves the §11.1 pt14 shortcuts, including shift/ctrl variants', () => {
    expect(matchTasksShortcut('j', false)).toBe('down')
    expect(matchTasksShortcut('ArrowDown', false)).toBe('down')
    expect(matchTasksShortcut('k', false)).toBe('up')
    expect(matchTasksShortcut('Enter', false)).toBe('open')
    expect(matchTasksShortcut(' ', false)).toBe('preview')
    expect(matchTasksShortcut('x', false)).toBe('select-toggle')
    expect(matchTasksShortcut('X', false, true)).toBe('select-range')
    expect(matchTasksShortcut('e', false)).toBe('archive')
    expect(matchTasksShortcut('r', true)).toBe('retry')
    expect(matchTasksShortcut('r', true, true)).toBe('re-run')
    expect(matchTasksShortcut('f', true)).toBe('filter')
    expect(matchTasksShortcut('[', false)).toBe('prev-view')
    expect(matchTasksShortcut(']', false)).toBe('next-view')
    expect(matchTasksShortcut('v', false)).toBe('toggle-layout')
    expect(matchTasksShortcut('Escape', false)).toBe('clear-selection')
    expect(matchTasksShortcut('z', false)).toBeNull()
    expect(matchTasksShortcut('x', true)).toBeNull() // Ctrl+X is not a Tasks shortcut
  })

  it('classifies row-focus intents vs screen-level ones (ROW_NAV_SHORTCUTS)', () => {
    // Every row-focus intent is in the set; the screen-level ones (live in board layout too) are not.
    for (const s of ['down', 'up', 'open', 'preview', 'select-toggle', 'select-range', 'archive', 'retry', 're-run'] as const) {
      expect(ROW_NAV_SHORTCUTS.has(s)).toBe(true)
    }
    for (const s of ['prev-view', 'next-view', 'toggle-layout', 'filter', 'clear-selection'] as const) {
      expect(ROW_NAV_SHORTCUTS.has(s)).toBe(false)
    }
  })

  it('toggles the List/Board layout and cycles views with wrap', () => {
    expect(toggleTaskLayout('list')).toBe('board')
    expect(toggleTaskLayout('board')).toBe('list')
    expect(cycleTaskView('active', 1)).toBe('needs-you')
    expect(cycleTaskView('active', -1)).toBe('archived') // wraps
    expect(cycleTaskView('archived', 1)).toBe('active')   // wraps
    expect(cycleTaskView('done', -1)).toBe('scheduled')
  })

  it('flattens groups and moves J/K clamped, null-wrapping to first/last', () => {
    expect(order).toEqual(['a', 'b', 'c'])
    expect(moveTaskSelection(order, null, 1)).toBe('a')
    expect(moveTaskSelection(order, null, -1)).toBe('c')
    expect(moveTaskSelection(order, 'a', 1)).toBe('b')
    expect(moveTaskSelection(order, 'a', -1)).toBe('a')
    expect(moveTaskSelection(order, 'c', 1)).toBe('c')
    expect(moveTaskSelection(order, 'zzz', 1)).toBe('a')
    expect(moveTaskSelection([], 'a', 1)).toBeNull()
  })

  it('toggles selection membership and builds the Shift+X inclusive range', () => {
    expect(toggleTaskSelection([], 'a')).toEqual(['a'])
    expect(toggleTaskSelection(['a', 'b'], 'a')).toEqual(['b'])
    expect(toggleTaskSelection(['a'], 'b')).toEqual(['a', 'b'])
    expect(rangeTaskIds(order, 'a', 'c')).toEqual(['a', 'b', 'c'])
    expect(rangeTaskIds(order, 'c', 'a')).toEqual(['a', 'b', 'c']) // direction-independent
    expect(rangeTaskIds(order, 'b', 'b')).toEqual(['b'])
    expect(rangeTaskIds(order, 'zzz', 'b')).toEqual(['b']) // unknown anchor → just the focus
    expect(rangeTaskIds(order, 'a', 'zzz')).toEqual([])     // unknown focus → nothing
  })

  it('resolves a selection set back to tasks in list order for the bulk bar', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' }), task({ id: 'c' })]
    expect(selectedTasks(tasks, ['c', 'a']).map((t) => t.id)).toEqual(['a', 'c'])
    expect(selectedTasks(tasks, [])).toEqual([])
  })

  it('guards the archive / retry / re-run actions by task state', () => {
    expect(canArchiveTask(task({ state: 'archived' }))).toBe(false)
    expect(canArchiveTask(task({ state: 'running' }))).toBe(true)
    expect(canRetryTask(task({ state: 'failed' }))).toBe(true)
    expect(canRetryTask(task({ state: 'done' }))).toBe(false)
    for (const s of ['done', 'failed', 'stopped', 'archived'] as const) {
      expect(canReRunTask(task({ state: s }))).toBe(true)
    }
    expect(canReRunTask(task({ state: 'running' }))).toBe(false)
  })
})
