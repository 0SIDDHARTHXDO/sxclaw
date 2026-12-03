import { describe, expect, it } from 'vitest'
import { TASK_GROUPS, TASK_TEMPLATES, tasksInGroup } from './taskTemplates'

// taskTemplates is a static catalog: TASK_TEMPLATES is a flat table of task
// starters, TASK_GROUPS is its de-duplicated group axis (first-appearance
// order), and tasksInGroup(group) filters the table to one group. The UI renders
// a tab per TASK_GROUPS entry and the rows from tasksInGroup under it, so the
// invariants that actually matter are structural: the groups partition the
// table with no orphan/loss/duplicate, and every id is unique (ids are React
// keys + selection handles). These tests derive their expectations from the
// catalog itself so they survive editors adding/removing templates, while still
// pinning a couple of concrete facts that a silent reshuffle would break.
const firstAppearanceGroups = (): string[] => {
  const seen: string[] = []
  for (const task of TASK_TEMPLATES) {
    if (!seen.includes(task.group)) seen.push(task.group)
  }
  return seen
}

describe('tasksInGroup', () => {
  it('returns exactly a group’s rows, in catalog order', () => {
    // pinned: the first catalogued group and its three members, in order
    expect(tasksInGroup('Tidy My Mess').map((t) => t.id)).toEqual([
      'organize-desktop-by-content',
      'sort-my-downloads',
      'clean-up-old-screenshots'
    ])
    // and, generally, it mirrors a stable filter of the table for every group
    for (const group of TASK_GROUPS) {
      expect(tasksInGroup(group)).toEqual(TASK_TEMPLATES.filter((t) => t.group === group))
    }
  })

  it('returns an empty array for empty, unknown, or wrong-case groups', () => {
    expect(tasksInGroup('')).toEqual([])
    expect(tasksInGroup('No Such Group')).toEqual([])
    expect(tasksInGroup('tidy my mess')).toEqual([]) // matching is case-sensitive
  })
})

describe('TASK_GROUPS', () => {
  it('is de-duplicated and preserves first-appearance order', () => {
    expect(new Set(TASK_GROUPS).size).toBe(TASK_GROUPS.length) // no duplicates
    expect([...TASK_GROUPS]).toEqual(firstAppearanceGroups()) // order matches the table
    expect(TASK_GROUPS[0]).toBe('Tidy My Mess')
  })

  it('references only real groups and every group has at least one template', () => {
    const groupSet = new Set(TASK_GROUPS)
    for (const task of TASK_TEMPLATES) {
      expect(groupSet.has(task.group)).toBe(true) // no template escapes the group axis
    }
    for (const group of TASK_GROUPS) {
      expect(tasksInGroup(group).length).toBeGreaterThan(0) // no empty tab
    }
  })
})

describe('TASK_TEMPLATES integrity', () => {
  it('has globally unique ids', () => {
    const ids = TASK_TEMPLATES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length) // a dup would collide React keys + selection
  })

  it('gives every row a non-empty id, group, title, and prompt', () => {
    expect(TASK_TEMPLATES.length).toBeGreaterThan(0)
    for (const task of TASK_TEMPLATES) {
      expect(task.id.trim().length).toBeGreaterThan(0)
      expect(task.group.trim().length).toBeGreaterThan(0)
      expect(task.title.trim().length).toBeGreaterThan(0)
      expect(task.prompt.trim().length).toBeGreaterThan(0)
    }
  })

  it('is exactly partitioned by its groups (no loss, no orphan, no duplicate)', () => {
    // Walking every group and concatenating its rows must reconstruct the whole
    // table as a set — proving the groups form a true partition of the catalog.
    const union = TASK_GROUPS.flatMap((group) => tasksInGroup(group))
    expect(union).toHaveLength(TASK_TEMPLATES.length)
    expect(new Set(union.map((t) => t.id)).size).toBe(TASK_TEMPLATES.length)
    expect(union.map((t) => t.id).sort()).toEqual(TASK_TEMPLATES.map((t) => t.id).sort())
  })
})
