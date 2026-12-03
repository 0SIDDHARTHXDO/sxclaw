import { describe, expect, it } from 'vitest'
import {
  parseRoute,
  buildPath,
  activeDestination,
  normalizeTaskView,
  DEFAULT_ROUTE,
  TASK_VIEWS,
} from './routerModel'

describe('parseRoute', () => {
  it('routes the default and bare paths to the Command Center', () => {
    expect(parseRoute('/command').screen).toBe('command')
    expect(parseRoute('/').screen).toBe('command')
    expect(parseRoute('').screen).toBe('command')
  })
  it('matches most-specific patterns first', () => {
    expect(parseRoute('/tasks').screen).toBe('tasks')
    expect(parseRoute('/tasks/t1')).toMatchObject({ screen: 'task', params: { taskId: 't1' } })
    expect(parseRoute('/tasks/t1/runs/r9')).toMatchObject({
      screen: 'run',
      params: { taskId: 't1', runId: 'r9' },
    })
  })
  it('captures single- and multi-param routes', () => {
    expect(parseRoute('/models/openai/gpt')).toMatchObject({
      screen: 'model',
      params: { providerId: 'openai', modelId: 'gpt' },
    })
    expect(parseRoute('/settings/privacy')).toMatchObject({ screen: 'settings', params: { section: 'privacy' } })
    expect(parseRoute('/automations/a2')).toMatchObject({ screen: 'automation', params: { id: 'a2' } })
  })
  it('parses the query string and the scrubber at= param', () => {
    expect(parseRoute('/tasks?view=all').query).toEqual({ view: 'all' })
    expect(parseRoute('/tasks/t1/runs/r9?at=act44')).toMatchObject({
      screen: 'run',
      params: { taskId: 't1', runId: 'r9' },
      query: { at: 'act44' },
    })
    expect(parseRoute('/files?path=%2Fhome%2Fx').query).toEqual({ path: '/home/x' })
  })
  it('accepts the sxclaw:// deep-link scheme one-to-one', () => {
    expect(parseRoute('sxclaw://tasks/t1?view=done')).toMatchObject({
      screen: 'task',
      params: { taskId: 't1' },
      query: { view: 'done' },
    })
    expect(parseRoute('SXCLAW://command').screen).toBe('command')
  })
  it('falls back to the Command Center on an unknown path', () => {
    expect(parseRoute('/nope/nowhere')).toMatchObject({ screen: 'command', path: DEFAULT_ROUTE })
  })
})

describe('buildPath', () => {
  it('is the inverse of parseRoute for param + query routes', () => {
    expect(buildPath('tasks', {}, { view: 'all' })).toBe('/tasks?view=all')
    expect(buildPath('run', { taskId: 't1', runId: 'r9' }, { at: 'a3' })).toBe('/tasks/t1/runs/r9?at=a3')
    expect(buildPath('model', { providerId: 'openai', modelId: 'gpt' })).toBe('/models/openai/gpt')
  })
  it('omits empty query values and encodes params', () => {
    expect(buildPath('tasks', {}, { view: '' })).toBe('/tasks')
    expect(buildPath('files', {}, { path: '/home/x' })).toBe('/files?path=%2Fhome%2Fx')
  })
  it('round-trips the section-less Settings route (a bare buildPath no longer dangles a slash)', () => {
    // Regression: buildPath('settings') used to emit '/settings/', which parseRoute couldn't match and so
    // bounced to the Command Center — the Rail's Settings destination went nowhere. Now it round-trips.
    expect(buildPath('settings')).toBe('/settings')
    expect(parseRoute(buildPath('settings')).screen).toBe('settings')
    // A supplied section still selects the deep-link pattern.
    expect(buildPath('settings', { section: 'privacy' })).toBe('/settings/privacy')
    expect(parseRoute('/settings')).toMatchObject({ screen: 'settings', params: {} })
  })
})

describe('activeDestination', () => {
  it('maps detail screens back to their Rail destination', () => {
    expect(activeDestination('task')).toBe('tasks')
    expect(activeDestination('run')).toBe('tasks')
    expect(activeDestination('model')).toBe('models')
    expect(activeDestination('command')).toBe('command')
  })
  it('has no Rail destination for the workspace overview', () => {
    expect(activeDestination('workspaces')).toBeNull()
  })
})

describe('normalizeTaskView', () => {
  it('accepts valid views and defaults the rest to active', () => {
    for (const v of TASK_VIEWS) expect(normalizeTaskView(v)).toBe(v)
    expect(normalizeTaskView(undefined)).toBe('active')
    expect(normalizeTaskView('bogus')).toBe('active')
  })
})
