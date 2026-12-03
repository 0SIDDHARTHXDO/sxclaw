import { describe, it, expect } from 'vitest'
import {
  promptOriginKindSchema,
  promptOriginSchema,
  tutorialItemSchema,
  tutorialCategorySchema,
  tutorialStateSchema,
  tutorialCompletionSchema
} from './tutorial'

const item = {
  id: 'i1',
  categoryId: 'c1',
  title: 'First prompt',
  prompt: 'Try asking me to summarize a page',
  completedAt: null as number | null
}
const category = { id: 'c1', title: 'Getting started', total: 3, completed: 1 }
const state = { categories: [category], items: [item], completed: 1, total: 3 }
const completion = { itemId: 'i1', completed: true }

describe('promptOriginKindSchema', () => {
  it('is exactly manual/task/tutorial', () => {
    expect(promptOriginKindSchema.options).toEqual(['manual', 'task', 'tutorial'])
    expect(promptOriginKindSchema.safeParse('auto').success).toBe(false)
  })
})

describe('promptOriginSchema', () => {
  it('lets manual omit an id but requires one for task and tutorial', () => {
    expect(promptOriginSchema.safeParse({ kind: 'manual' }).success).toBe(true)
    expect(promptOriginSchema.safeParse({ kind: 'manual', id: 'x' }).success).toBe(true)
    expect(promptOriginSchema.safeParse({ kind: 'task', id: 't1' }).success).toBe(true)
    expect(promptOriginSchema.safeParse({ kind: 'tutorial', id: 'onboarding' }).success).toBe(true)
    const task = promptOriginSchema.safeParse({ kind: 'task' })
    expect(task.success).toBe(false)
    if (!task.success) {
      expect(task.error.issues.some((issue) => issue.path[0] === 'id')).toBe(true)
    }
    expect(promptOriginSchema.safeParse({ kind: 'tutorial' }).success).toBe(false)
  })

  it('enforces id bounds, the kind enum, and strictness', () => {
    expect(promptOriginSchema.safeParse({ kind: 'task', id: '' }).success).toBe(false)
    expect(promptOriginSchema.safeParse({ kind: 'task', id: 'x'.repeat(121) }).success).toBe(false)
    expect(promptOriginSchema.safeParse({ kind: 'auto', id: 'x' }).success).toBe(false)
    expect(promptOriginSchema.safeParse({ kind: 'manual', extra: 1 }).success).toBe(false)
  })
})

describe('tutorialItemSchema', () => {
  it('accepts an item, treats completedAt as a nullable nonneg int, and is strict', () => {
    expect(tutorialItemSchema.parse(item)).toEqual(item)
    expect(tutorialItemSchema.safeParse({ ...item, completedAt: 0 }).success).toBe(true)
    expect(tutorialItemSchema.safeParse({ ...item, completedAt: 1_700_000_000 }).success).toBe(true)
    expect(tutorialItemSchema.safeParse({ ...item, completedAt: -1 }).success).toBe(false)
    expect(tutorialItemSchema.safeParse({ ...item, completedAt: 1.5 }).success).toBe(false)
    expect(tutorialItemSchema.safeParse({ ...item, title: '' }).success).toBe(false)
    expect(tutorialItemSchema.safeParse({ ...item, prompt: 'x'.repeat(2_001) }).success).toBe(false)
    expect(tutorialItemSchema.safeParse({ ...item, extra: 1 }).success).toBe(false)
  })
})

describe('tutorialCategorySchema', () => {
  it('requires nonneg int counters and is strict', () => {
    expect(tutorialCategorySchema.parse(category)).toEqual(category)
    expect(tutorialCategorySchema.safeParse({ ...category, total: 0, completed: 0 }).success).toBe(true)
    expect(tutorialCategorySchema.safeParse({ ...category, total: -1 }).success).toBe(false)
    expect(tutorialCategorySchema.safeParse({ ...category, completed: 1.5 }).success).toBe(false)
    expect(tutorialCategorySchema.safeParse({ ...category, id: '' }).success).toBe(false)
    expect(tutorialCategorySchema.safeParse({ ...category, extra: 1 }).success).toBe(false)
  })
})

describe('tutorialStateSchema', () => {
  it('accepts a full state but rejects a bad nested category or item', () => {
    expect(tutorialStateSchema.parse(state)).toEqual(state)
    expect(tutorialStateSchema.safeParse({ ...state, categories: [{ ...category, total: -1 }] }).success).toBe(false)
    expect(tutorialStateSchema.safeParse({ ...state, items: [{ ...item, completedAt: 1.5 }] }).success).toBe(false)
    expect(tutorialStateSchema.safeParse({ ...state, completed: -1 }).success).toBe(false)
    expect(tutorialStateSchema.safeParse({ ...state, extra: 1 }).success).toBe(false)
  })
})

describe('tutorialCompletionSchema', () => {
  it('requires a bounded itemId plus a boolean and is strict', () => {
    expect(tutorialCompletionSchema.parse(completion)).toEqual(completion)
    expect(tutorialCompletionSchema.safeParse({ ...completion, completed: false }).success).toBe(true)
    expect(tutorialCompletionSchema.safeParse({ ...completion, itemId: '' }).success).toBe(false)
    expect(tutorialCompletionSchema.safeParse({ ...completion, itemId: 'x'.repeat(121) }).success).toBe(false)
    expect(tutorialCompletionSchema.safeParse({ ...completion, completed: 'yes' }).success).toBe(false)
    expect(tutorialCompletionSchema.safeParse({ ...completion, extra: 1 }).success).toBe(false)
  })
})
