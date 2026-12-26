/**
 * AI10 — inline code completion (ghost text) contracts.
 *
 * The renderer sends a BOUNDED window around the cursor; main resolves the same
 * configured model selection CODE chat uses and returns raw insert text. Any
 * failure is a typed error the renderer maps to "no suggestion".
 */

import { z } from 'zod'
import { modelReasoningOptionsSchema } from './model-options'

export const codeInlineCompletionInputSchema = z.object({
  /** Exact provider/model identity; generation verification is optional. */
  modelRef: z.string().min(3).max(440),
  reasoning: modelReasoningOptionsSchema.optional(),
  language: z.string().min(1).max(40),
  relatedSymbols: z.array(z.string().regex(/^[a-zA-Z_$][\w$]{1,79}$/)).max(24).optional(),
  prefix: z.string().max(8_000),
  suffix: z.string().max(2_000)
}).strict()
export type CodeInlineCompletionInput = z.infer<typeof codeInlineCompletionInputSchema>

export const codeInlineCompletionResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      text: z.string().max(4_000),
      modelId: z.string().min(1).max(300)
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type CodeInlineCompletionResult = z.infer<typeof codeInlineCompletionResultSchema>
