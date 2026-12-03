// Breadcrumb trail tests (§4.5). Pure/deterministic — a fixed label map, no DOM.
import { describe, expect, it } from 'vitest'
import { breadcrumbTrail, isNavigableCrumb } from './breadcrumbModel'
import type { ScreenId } from './routerModel'

const LABELS: Record<ScreenId, string> = {
  command: 'Command Center',
  tasks: 'Tasks',
  task: 'Task',
  run: 'Run',
  computer: 'Computer',
  files: 'Files',
  context: 'Context',
  automations: 'Automations',
  automation: 'Automation',
  skills: 'Skills',
  skill: 'Skill',
  agents: 'Agents',
  agent: 'Agent',
  models: 'Models',
  model: 'Model',
  settings: 'Settings',
  workspaces: 'Workspaces',
}

describe('breadcrumbTrail', () => {
  it('renders a single crumb for a top-level destination', () => {
    expect(breadcrumbTrail('models', LABELS)).toEqual([{ id: 'models', label: 'Models' }])
    expect(breadcrumbTrail('command', LABELS)).toEqual([{ id: 'command', label: 'Command Center' }])
  })
  it('renders [parent, entity] for a detail screen with an entity name', () => {
    expect(breadcrumbTrail('model', LABELS, 'Claude Opus 4.8')).toEqual([
      { id: 'models', label: 'Models' },
      { id: 'model', label: 'Claude Opus 4.8' },
    ])
    expect(breadcrumbTrail('task', LABELS, 'Audit auth flow')).toEqual([
      { id: 'tasks', label: 'Tasks' },
      { id: 'task', label: 'Audit auth flow' },
    ])
  })
  it('maps every detail screen to its list parent', () => {
    expect(breadcrumbTrail('run', LABELS)[0]?.id).toBe('tasks')
    expect(breadcrumbTrail('skill', LABELS)[0]?.id).toBe('skills')
    expect(breadcrumbTrail('agent', LABELS)[0]?.id).toBe('agents')
    expect(breadcrumbTrail('automation', LABELS)[0]?.id).toBe('automations')
  })
  it('falls back to the screen label when the entity name is missing or blank', () => {
    expect(breadcrumbTrail('model', LABELS)).toEqual([
      { id: 'models', label: 'Models' },
      { id: 'model', label: 'Model' },
    ])
    expect(breadcrumbTrail('model', LABELS, '   ')[1]?.label).toBe('Model')
  })
})

describe('isNavigableCrumb', () => {
  it('is true for a parent list hop, false for the current leaf and detail ids', () => {
    expect(isNavigableCrumb('model', 'models')).toBe(true) // parent hop → navigable
    expect(isNavigableCrumb('model', 'model')).toBe(false) // the current leaf itself
    expect(isNavigableCrumb('models', 'models')).toBe(false) // current top-level screen
    expect(isNavigableCrumb('command', 'command')).toBe(false)
  })
})
