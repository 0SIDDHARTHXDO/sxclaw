import { describe, it, expect } from 'vitest'
import {
  visibleStepTreeNodes, stepIndexOfNode, moveStepFocus, moveActionFocus,
  stepEnterAction, toggleStepExpanded, liveStepId, stepTreeArrow,
  type StepTreeStep,
} from './stepTreeModel'

// Three steps: s1 expanded with a1/a2, s2 collapsed with a3/a4 (hidden), s3 expanded but childless.
function steps(over: Partial<Record<'s1' | 's2' | 's3', Partial<StepTreeStep>>> = {}): StepTreeStep[] {
  return [
    { id: 's1', actionIds: ['a1', 'a2'], expanded: true, ...over.s1 },
    { id: 's2', actionIds: ['a3', 'a4'], expanded: false, ...over.s2 },
    { id: 's3', actionIds: [], expanded: true, live: true, ...over.s3 },
  ]
}

describe('visibleStepTreeNodes', () => {
  it('lists every step and only the actions of expanded steps, with aria levels', () => {
    const nodes = visibleStepTreeNodes(steps())
    expect(nodes.map((n) => n.id)).toEqual(['s1', 'a1', 'a2', 's2', 's3'])
    expect(nodes.map((n) => n.kind)).toEqual(['step', 'action', 'action', 'step', 'step'])
    expect(nodes.map((n) => n.level)).toEqual([1, 2, 2, 1, 1])
    const a1 = nodes.find((n) => n.id === 'a1')!
    expect(a1).toMatchObject({ stepId: 's1', stepIndex: 0, hasChildren: false, expanded: false })
    expect(nodes.find((n) => n.id === 's1')!).toMatchObject({ hasChildren: true, expanded: true })
    expect(nodes.find((n) => n.id === 's3')!.live).toBe(true)
    expect(nodes.find((n) => n.id === 's1')!.live).toBe(false)
  })
})

describe('stepIndexOfNode', () => {
  it('resolves a step id or one of its action ids, -1 when unknown', () => {
    const s = steps()
    expect(stepIndexOfNode(s, 's2')).toBe(1)
    expect(stepIndexOfNode(s, 'a4')).toBe(1) // action resolves to its owning step even while collapsed
    expect(stepIndexOfNode(s, 'a1')).toBe(0)
    expect(stepIndexOfNode(s, 'zzz')).toBe(-1)
  })
})

describe('moveStepFocus (J / K)', () => {
  it('moves by owning-step index, clamped, entering from null', () => {
    const s = steps()
    expect(moveStepFocus(s, null, 1)).toBe('s1')
    expect(moveStepFocus(s, null, -1)).toBe('s3')
    expect(moveStepFocus(s, 's1', 1)).toBe('s2')
    expect(moveStepFocus(s, 's1', -1)).toBe('s1') // clamp at first
    expect(moveStepFocus(s, 's3', 1)).toBe('s3')  // clamp at last
    expect(moveStepFocus(s, 'a1', 1)).toBe('s2')  // from an action, anchor is its step (index 0)
    expect(moveStepFocus(s, 'a1', -1)).toBe('s1')
    expect(moveStepFocus(s, 'zzz', 1)).toBe('s1') // unknown -> edge
    expect(moveStepFocus([], 's1', 1)).toBeNull()
  })
})

describe('moveActionFocus (Shift+J / Shift+K)', () => {
  it('moves through visible action nodes only, null past the ends and when none are visible', () => {
    const s = steps()
    expect(moveActionFocus(s, null, 1)).toBe('a1')
    expect(moveActionFocus(s, null, -1)).toBe('a2') // a3/a4 are hidden (s2 collapsed)
    expect(moveActionFocus(s, 'a1', 1)).toBe('a2')
    expect(moveActionFocus(s, 'a2', 1)).toBeNull() // no visible action after a2
    expect(moveActionFocus(s, 'a2', -1)).toBe('a1')
    expect(moveActionFocus(s, 's1', 1)).toBe('a1') // from a step -> its first following action
    expect(moveActionFocus(s, 's2', -1)).toBe('a2') // last action before s2
    expect(moveActionFocus(s, 'zzz', 1)).toBe('a1') // unknown -> first
    expect(moveActionFocus([{ id: 's1', actionIds: [], expanded: true }], null, 1)).toBeNull()
  })
})

describe('stepEnterAction', () => {
  it('collapses / expands a step with children, nothing on a leaf, action, or null', () => {
    const s = steps()
    expect(stepEnterAction(s, 's1')).toBe('collapse') // expanded -> collapse
    expect(stepEnterAction(s, 's2')).toBe('expand')   // collapsed -> expand
    expect(stepEnterAction(s, 's3')).toBeNull()       // childless step
    expect(stepEnterAction(s, 'a1')).toBeNull()       // an action id is not a step
    expect(stepEnterAction(s, null)).toBeNull()
  })
})

describe('toggleStepExpanded', () => {
  it('adds or removes a step id from the expanded set', () => {
    expect(toggleStepExpanded([], 's2')).toEqual(['s2'])
    expect(toggleStepExpanded(['s1', 's2'], 's1')).toEqual(['s2'])
  })
})

describe('liveStepId (L)', () => {
  it('returns the live step id or null', () => {
    expect(liveStepId(steps())).toBe('s3')
    expect(liveStepId(steps({ s3: { live: false } }))).toBeNull()
  })
})

describe('stepTreeArrow (ARIA tree pattern)', () => {
  const s = steps()
  it('Up / Down step through the visible nodes and clamp at the edges', () => {
    expect(stepTreeArrow(s, null, 'down')).toEqual({ type: 'focus', id: 's1' })
    expect(stepTreeArrow(s, null, 'up')).toEqual({ type: 'focus', id: 's3' })
    expect(stepTreeArrow(s, 's1', 'down')).toEqual({ type: 'focus', id: 'a1' })
    expect(stepTreeArrow(s, 'a2', 'down')).toEqual({ type: 'focus', id: 's2' })
    expect(stepTreeArrow(s, 's3', 'down')).toBeNull()
    expect(stepTreeArrow(s, 's1', 'up')).toBeNull()
    expect(stepTreeArrow(s, 'a1', 'up')).toEqual({ type: 'focus', id: 's1' })
  })
  it('Right expands a collapsed step, then steps into the first child; nothing on a leaf/action', () => {
    expect(stepTreeArrow(s, 's2', 'right')).toEqual({ type: 'expand', stepId: 's2' })
    expect(stepTreeArrow(s, 's1', 'right')).toEqual({ type: 'focus', id: 'a1' }) // already expanded -> first child
    expect(stepTreeArrow(s, 's3', 'right')).toBeNull() // childless
    expect(stepTreeArrow(s, 'a1', 'right')).toBeNull() // an action has no children
  })
  it('Left collapses an expanded step, or moves an action to its parent step', () => {
    expect(stepTreeArrow(s, 's1', 'left')).toEqual({ type: 'collapse', stepId: 's1' })
    expect(stepTreeArrow(s, 'a2', 'left')).toEqual({ type: 'focus', id: 's1' })
    expect(stepTreeArrow(s, 's2', 'left')).toBeNull() // already collapsed
    expect(stepTreeArrow(s, 's3', 'left')).toBeNull() // childless
  })
  it('handles an unknown current id and an empty tree', () => {
    expect(stepTreeArrow(s, 'zzz', 'down')).toEqual({ type: 'focus', id: 's1' })
    expect(stepTreeArrow(s, 'zzz', 'right')).toBeNull()
    expect(stepTreeArrow([], null, 'down')).toBeNull()
  })
})
