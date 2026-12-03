import { z } from 'zod'

export const modelReasoningEffortSchema = z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/** Provider defaults send no reasoning fields. Explicit modes are mutually exclusive. */
export const modelReasoningOptionsSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('providerDefault') }).strict(),
  z.object({ mode: z.literal('disabled') }).strict(),
  z.object({ mode: z.literal('effort'), effort: modelReasoningEffortSchema }).strict(),
  z.object({ mode: z.literal('budget'), budgetTokens: z.number().int().positive().max(10_000_000) }).strict(),
  z.object({ mode: z.literal('adaptive'), effort: modelReasoningEffortSchema.optional() }).strict()
])

/**
 * Declared per-model capabilities (or an explicit user compatibility override).
 * An absent declaration means unknown, NOT that all models of a brand support thinking.
 * providerDefault is always available and deliberately absent from modes.
 */
export const modelReasoningCapabilitiesSchema = z.object({
  protocol: z.enum(['openai', 'anthropic', 'gemini']),
  modes: z.array(z.enum(['disabled', 'effort', 'budget', 'adaptive'])).max(4),
  efforts: z.array(modelReasoningEffortSchema).max(6).optional(),
  minBudgetTokens: z.number().int().positive().optional(),
  maxBudgetTokens: z.number().int().positive().optional(),
  /** Some reasoning endpoints reject sampling parameters when reasoning is enabled. */
  temperature: z.enum(['allowed', 'omit']).optional(),
  /** Explicit OpenAI-compatible gateways may retain the legacy output-limit field. */
  outputTokenParameter: z.enum(['max_tokens', 'max_completion_tokens']).optional()
}).strict().superRefine((value, context) => {
  const allowed = value.protocol === 'openai' ? ['disabled', 'effort']
    : value.protocol === 'anthropic' ? ['disabled', 'budget', 'adaptive']
      : ['disabled', 'budget', 'effort']
  if (new Set(value.modes).size !== value.modes.length || value.modes.some((mode) => !allowed.includes(mode))) {
    context.addIssue({ code: 'custom', path: ['modes'], message: 'Reasoning modes must match the declared protocol' })
  }
  const efforts = value.protocol === 'openai' ? ['minimal', 'low', 'medium', 'high', 'xhigh']
    : value.protocol === 'anthropic' ? ['low', 'medium', 'high', 'max']
      : ['minimal', 'low', 'medium', 'high']
  if (value.efforts?.some((effort) => !efforts.includes(effort))) {
    context.addIssue({ code: 'custom', path: ['efforts'], message: 'Reasoning efforts must match the declared protocol' })
  }
  if (value.minBudgetTokens !== undefined && value.maxBudgetTokens !== undefined && value.minBudgetTokens > value.maxBudgetTokens) {
    context.addIssue({ code: 'custom', path: ['maxBudgetTokens'], message: 'Reasoning budget bounds are invalid' })
  }
})

export type ModelReasoningEffort = z.infer<typeof modelReasoningEffortSchema>
export type ModelReasoningOptions = z.infer<typeof modelReasoningOptionsSchema>
export type ModelReasoningCapabilities = z.infer<typeof modelReasoningCapabilitiesSchema>
