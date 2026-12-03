import { describe, expect, it } from 'vitest'
import {
  RAIL_DESTINATIONS,
  RAIL_SETTINGS,
  railGroups,
  destinationById,
  recentTasks,
  pinnedTasks,
  canPin,
  moveRailFocus,
  MAX_PINS,
  RECENT_LIMIT,
  type RecentTaskLike,
} from './railModel'

describe('RAIL_DESTINATIONS', () => {
  it('lists the nine destinations plus Settings in order with Ctrl+N shortcuts', () => {
    expect(RAIL_DESTINATIONS.map((d) => d.id)).toEqual([
      'command', 'tasks', 'computer', 'files', 'context', 'automations', 'skills', 'agents', 'models', 'settings',
    ])
    expect(RAIL_DESTINATIONS.map((d) => d.shortcut).slice(0, 9)).toEqual([
      'Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+6', 'Ctrl+7', 'Ctrl+8', 'Ctrl+9',
    ])
    expect(RAIL_SETTINGS.shortcut).toBe('Ctrl+,')
    expect(destinationById('models')?.icon).toBe('i-models')
  })
})

describe('railGroups', () => {
  it('returns the three groups with the workspace name and Settings excluded', () => {
    const groups = railGroups('Acme')
    expect(groups.map((g) => g.id)).toEqual(['primary', 'workspace', 'capabilities'])
    expect(groups[0]!.label).toBeNull()
    expect(groups[1]!.label).toBe('Acme')
    expect(groups[2]!.label).toBe('CAPABILITIES')
    expect(groups[0]!.destinations.map((d) => d.id)).toEqual(['command', 'tasks', 'computer'])
    expect(groups[1]!.destinations.map((d) => d.id)).toEqual(['files', 'context', 'automations'])
    expect(groups[2]!.destinations.map((d) => d.id)).toEqual(['skills', 'agents', 'models'])
    expect(groups.flatMap((g) => g.destinations).some((d) => d.id === 'settings')).toBe(false)
  })
})

describe('recentTasks', () => {
  const t = (id: string, openedAt: number, running = false): RecentTaskLike => ({ id, openedAt, running })
  it('shows the most recent up to the limit', () => {
    const list = recentTasks([t('a', 5), t('b', 4), t('c', 3), t('d', 2), t('e', 1), t('f', 0)])
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(RECENT_LIMIT).toBe(5)
  })
  it('keeps every running task even when older, leading the list, and can exceed the limit', () => {
    const list = recentTasks([
      t('new1', 10), t('new2', 9), t('new3', 8), t('new4', 7), t('new5', 6), t('oldRun', 1, true),
    ])
    expect(list.map((x) => x.id)).toContain('oldRun')
    expect(list[0]!.id).toBe('oldRun')
    const manyRunning = recentTasks([t('r1', 3, true), t('r2', 2, true), t('r3', 1, true), t('i', 9)])
    expect(manyRunning.map((x) => x.id)).toEqual(['r1', 'r2', 'r3', 'i'])
  })
})

describe('pinnedTasks / canPin', () => {
  const tasks = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('returns pins in pin order and skips ids with no task', () => {
    expect(pinnedTasks(['c', 'x', 'a'], tasks).map((t) => t.id)).toEqual(['c', 'a'])
  })
  it('caps at MAX_PINS and reports capacity', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `p${i}`)
    const many = ids.map((id) => ({ id }))
    expect(pinnedTasks(ids, many)).toHaveLength(MAX_PINS)
    expect(canPin(ids)).toBe(false)
    expect(canPin(['a', 'b'])).toBe(true)
  })
})

describe('moveRailFocus', () => {
  const order = ['command', 'tasks', 'computer', 'settings']
  it('wraps forward and backward and defaults an unknown id to the first item', () => {
    expect(moveRailFocus(order, 'command', 1)).toBe('tasks')
    expect(moveRailFocus(order, 'settings', 1)).toBe('command')
    expect(moveRailFocus(order, 'command', -1)).toBe('settings')
    expect(moveRailFocus(order, 'nope', 1)).toBe('command')
  })
})
