/**
 * Document formatting contracts (priority B). The renderer sends the CURRENT buffer
 * (unsaved content included); main formats it in memory and returns text the editor
 * applies as one undoable edit. Nothing is written to disk by main.
 */

import { z } from 'zod'

export const codeFormatInputSchema = z.object({
  /** Workspace-relative path (used for Prettier/Black language + config resolution). */
  path: z.string().min(1).max(2_048),
  content: z.string().max(2_000_000)
}).strict()
export type CodeFormatInput = z.infer<typeof codeFormatInputSchema>

export const codeFormatResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      text: z.string().max(2_000_000),
      formatter: z.enum(['prettier', 'black', 'ktfmt', 'clang-format']),
      changed: z.boolean()
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type CodeFormatResult = z.infer<typeof codeFormatResultSchema>
