/**
 * ESLint integration contracts (Session 14, priority 1).
 *
 * The renderer sends the CURRENT buffer; main runs the project's real ESLint with
 * `--format json` over stdin and returns structured diagnostics. Paths are confined
 * to the workspace; a result that points outside is dropped, never displayed.
 */

import { z } from 'zod'

export const lintDiagnosticSchema = z.object({
  /** Workspace-relative POSIX path (1-based line/column, as ESLint reports). */
  file: z.string().min(1).max(1_024),
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  endLine: z.number().int().positive().nullable(),
  endColumn: z.number().int().positive().nullable(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string().min(1).max(2_000),
  ruleId: z.string().max(200).nullable()
}).strict()
export type LintDiagnostic = z.infer<typeof lintDiagnosticSchema>

export const codeLintInputSchema = z.object({
  path: z.string().min(1).max(2_048),
  content: z.string().max(2_000_000)
}).strict()
export type CodeLintInput = z.infer<typeof codeLintInputSchema>

/** Cancel whatever lint run is active for this path (supersede/stop). */
export const codeLintCancelInputSchema = z.object({ path: z.string().min(1).max(2_048) }).strict()
export type CodeLintCancelInput = z.infer<typeof codeLintCancelInputSchema>

export const codeLintResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      diagnostics: z.array(lintDiagnosticSchema).max(2_000),
      /** 'ignored' = ESLint's own config excluded this file; never "clean". */
      status: z.enum(['ok', 'ignored']),
      elapsedMs: z.number().int().nonnegative()
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type CodeLintResult = z.infer<typeof codeLintResultSchema>
