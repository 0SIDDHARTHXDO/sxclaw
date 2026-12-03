import { z } from 'zod'

export const promptOriginKindSchema = z.enum(['manual', 'task', 'tutorial'])

export const promptOriginSchema = z.object({
  kind: promptOriginKindSchema,
  id: z.string().trim().min(1).max(120).optional()
}).strict().superRefine((origin, context) => {
  if (origin.kind !== 'manual' && origin.id === undefined) {
    context.addIssue({ code: 'custom', path: ['id'], message: 'Task and tutorial prompts require an id' })
  }
})

export const tutorialItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  categoryId: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  prompt: z.string().trim().min(1).max(2_000),
  completedAt: z.number().int().nonnegative().nullable()
}).strict()

export const tutorialCategorySchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative()
}).strict()

export const tutorialStateSchema = z.object({
  categories: z.array(tutorialCategorySchema),
  items: z.array(tutorialItemSchema),
  completed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative()
}).strict()

export const tutorialCompletionSchema = z.object({
  itemId: z.string().trim().min(1).max(120),
  completed: z.boolean()
}).strict()

export type PromptOriginKind = z.infer<typeof promptOriginKindSchema>
export type PromptOrigin = z.infer<typeof promptOriginSchema>
export type TutorialItem = z.infer<typeof tutorialItemSchema>
export type TutorialCategory = z.infer<typeof tutorialCategorySchema>
export type TutorialState = z.infer<typeof tutorialStateSchema>
export type TutorialCompletion = z.infer<typeof tutorialCompletionSchema>
