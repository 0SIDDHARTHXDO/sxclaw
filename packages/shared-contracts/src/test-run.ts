/**
 * Test run-all contracts (Master PRD TST-002). Suite states are explicit; counts are null
 * when the runner's output is not machine-shaped (never invented).
 */
import { z } from 'zod'

export const testSuiteStateSchema = z.enum(['pending', 'queued', 'running', 'passed', 'failed', 'blocked', 'cancelled', 'skipped', 'unsupported'])
export const testRunStateSchema = z.enum(['running', 'passed', 'failed', 'cancelled'])

export const testSuiteRunSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(200),
  projectKind: z.string().min(1).max(40),
  root: z.string().max(1_024),
  taskId: z.string().min(1).max(120).nullable(),
  state: testSuiteStateSchema,
  exitCode: z.number().int().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  output: z.string().max(200_000),
  passed: z.number().int().nonnegative().nullable(),
  failed: z.number().int().nonnegative().nullable(),
  skipped: z.number().int().nonnegative().nullable(),
  runningTest: z.string().max(300).nullable(),
  error: z.string().max(2_000).nullable()
}).strict()
export type TestSuiteRunContract = z.infer<typeof testSuiteRunSchema>

export const testRunSchema = z.object({
  id: z.string().min(1).max(120),
  state: testRunStateSchema,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative().nullable(),
  selected: z.number().int().nonnegative(),
  /** Active limit this run started with (1-4). */
  concurrency: z.number().int().min(1).max(4),
  suites: z.array(testSuiteRunSchema).max(64),
  error: z.string().max(2_000).nullable()
}).strict()
export type TestRunContract = z.infer<typeof testRunSchema>

const errorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()

export const testRunStartInputSchema = z.object({
  /** null = every executable suite (Run All). */
  suiteIds: z.array(z.string().min(1).max(120)).max(64).nullable().default(null)
}).strict()
export type TestRunStartInput = z.infer<typeof testRunStartInputSchema>

export const testRunStartResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: testRunSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const testRunStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ run: testRunSchema.nullable(), history: z.array(testRunSchema).max(10) }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const testCancelSuiteInputSchema = z.object({ suiteId: z.string().min(1).max(120) }).strict()
export const testCancelSuiteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ cancelled: z.boolean() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const testRunCancelResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const testConcurrencySchema = z.object({ concurrency: z.number().int().min(1).max(4) }).strict()
export const testConcurrencyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: testConcurrencySchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
