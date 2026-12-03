/**
 * Real CTest Explorer contracts (Session V).
 *
 * The main process owns discovery and execution. The renderer receives only
 * bounded metadata and selected test ids; it never supplies a CTest command,
 * build directory, filter regex or executable path.
 */
import { z } from 'zod'

export const ctestProjectStateSchema = z.enum(['ready', 'not-configured', 'unavailable'])
export type CtestProjectState = z.infer<typeof ctestProjectStateSchema>

export const ctestSourceSchema = z.object({
  file: z.string().min(1).max(1_024),
  line: z.number().int().positive().max(10_000_000)
}).strict()
export type CtestSource = z.infer<typeof ctestSourceSchema>

export const ctestCaseSchema = z.object({
  /** Stable only inside one discovery snapshot; revalidated before every run. */
  id: z.string().min(1).max(120),
  /** The real CTest test number (1-based), used for exact -I selection. */
  index: z.number().int().positive().max(10_000_000),
  name: z.string().min(1).max(1_000),
  labels: z.array(z.string().min(1).max(100)).max(20),
  disabled: z.boolean(),
  timeoutSeconds: z.number().nonnegative().max(86_400).nullable(),
  source: ctestSourceSchema.nullable()
}).strict()
export type CtestCase = z.infer<typeof ctestCaseSchema>

export const ctestLabelSchema = z.object({
  name: z.string().min(1).max(100),
  count: z.number().int().nonnegative().max(1_000)
}).strict()
export type CtestLabel = z.infer<typeof ctestLabelSchema>

export const ctestDiscoverySchema = z.object({
  project: z.string().max(1_024),
  projectName: z.string().min(1).max(200),
  state: ctestProjectStateSchema,
  configurePreset: z.string().max(120).nullable(),
  testPreset: z.string().max(120).nullable(),
  generator: z.string().max(120).nullable(),
  configuration: z.string().max(40).nullable(),
  buildDirectory: z.string().max(1_024),
  tests: z.array(ctestCaseSchema).max(1_000),
  labels: z.array(ctestLabelSchema).max(100),
  notes: z.array(z.string().max(1_000)).max(16),
  error: z.string().max(2_000).nullable(),
  discoveredAt: z.number().int().nonnegative()
}).strict()
export type CtestDiscovery = z.infer<typeof ctestDiscoverySchema>

export const ctestCaseRunStateSchema = z.enum([
  'pending', 'running', 'passed', 'failed', 'skipped', 'not-run', 'cancelled', 'timed-out'
])
export type CtestCaseRunState = z.infer<typeof ctestCaseRunStateSchema>

export const ctestCaseRunSchema = z.object({
  id: z.string().min(1).max(120),
  index: z.number().int().positive().max(10_000_000),
  name: z.string().min(1).max(1_000),
  labels: z.array(z.string().min(1).max(100)).max(20),
  source: ctestSourceSchema.nullable(),
  state: ctestCaseRunStateSchema,
  durationMs: z.number().int().nonnegative().nullable(),
  output: z.string().max(20_000),
  failure: z.string().max(2_000).nullable()
}).strict()
export type CtestCaseRun = z.infer<typeof ctestCaseRunSchema>

export const ctestRunStateSchema = z.enum(['running', 'passed', 'failed', 'cancelled'])
export type CtestRunState = z.infer<typeof ctestRunStateSchema>

export const ctestRunSchema = z.object({
  id: z.string().min(1).max(120),
  project: z.string().max(1_024),
  projectName: z.string().min(1).max(200),
  discoveryAt: z.number().int().nonnegative(),
  state: ctestRunStateSchema,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative().nullable(),
  total: z.number().int().nonnegative().max(1_000),
  completed: z.number().int().nonnegative().max(1_000),
  currentTest: z.string().max(1_000).nullable(),
  cases: z.array(ctestCaseRunSchema).max(1_000),
  error: z.string().max(2_000).nullable(),
  outputTruncated: z.boolean()
}).strict()
export type CtestRun = z.infer<typeof ctestRunSchema>

export const ctestDiscoveryInputSchema = z.object({
  /** Omitted: every CMake project in the workspace. Empty: the workspace-root project. */
  project: z.string().max(1_024).optional()
}).strict()
export type CtestDiscoveryInput = z.infer<typeof ctestDiscoveryInputSchema>

export const ctestRunInputSchema = z.object({
  project: z.string().max(1_024),
  /** null = all runnable tests. Disabled tests remain visible but never execute. */
  testIds: z.array(z.string().min(1).max(120)).max(1_000).nullable()
}).strict()
export type CtestRunInput = z.infer<typeof ctestRunInputSchema>

const errorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()

export const ctestDiscoveryResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ projects: z.array(ctestDiscoverySchema).max(24) }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const ctestStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ runs: z.array(ctestRunSchema).max(24) }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const ctestRunResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ctestRunSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const ctestCancelResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ cancelled: z.boolean() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
