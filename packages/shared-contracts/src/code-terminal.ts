/**
 * Code terminal contracts (PRDIDE §6.6, FR-CODE-033…039).
 *
 * Design points:
 *  - Output streams as pushed chunks (`codeTermEventSchema`), never polled.
 *  - A session snapshot always carries `exitCode: null` while running —
 *    "still alive" is never reported as "exited 0".
 *  - `mode` is the honest transport report: 'pty' today, 'pipe' if a future
 *    fallback is needed (PRD R2). The renderer badges degraded mode instead
 *    of hiding it.
 */

import { z } from 'zod'

export const codeTermShellIdSchema = z.enum(['pwsh', 'powershell', 'cmd', 'gitbash', 'wsl'])

export const codeTermShellSchema = z.object({
  id: codeTermShellIdSchema,
  label: z.string().min(1).max(60),
  executable: z.string().min(1).max(1_024),
  available: z.boolean(),
  /** Shown when unavailable, e.g. "Install WSL". Null when available. */
  note: z.string().max(200).nullable()
}).strict()

export const codeTermSessionStateSchema = z.enum(['starting', 'running', 'exited'])

export const codeTermSessionSchema = z.object({
  id: z.uuid(),
  shellId: codeTermShellIdSchema,
  title: z.string().min(1).max(120),
  cwd: z.string().max(4_096),
  state: codeTermSessionStateSchema,
  exitCode: z.number().int().nullable(),
  createdBy: z.enum(['user', 'agent']),
  createdAt: z.number().int().nonnegative()
}).strict()

export const codeTermStateSchema = z.object({
  mode: z.enum(['pty', 'pipe']),
  defaultShellId: codeTermShellIdSchema.nullable(),
  shells: z.array(codeTermShellSchema).max(16),
  sessions: z.array(codeTermSessionSchema).max(24)
}).strict()

export const codeTermCreateInputSchema = z.object({
  shellId: codeTermShellIdSchema.optional(),
  /** Workspace-relative cwd; '' = workspace root. */
  cwd: z.string().max(4_096).default(''),
  title: z.string().min(1).max(120).optional(),
  cols: z.number().int().min(20).max(500).default(100),
  rows: z.number().int().min(4).max(200).default(28)
}).strict()

export const codeTermSessionIdInputSchema = z.object({
  sessionId: z.uuid()
}).strict()

export const codeTermWriteInputSchema = z.object({
  sessionId: z.uuid(),
  data: z.string().min(1).max(64_000)
}).strict()

export const codeTermResizeInputSchema = z.object({
  sessionId: z.uuid(),
  cols: z.number().int().min(20).max(500),
  rows: z.number().int().min(4).max(200)
}).strict()

/** Agent-facing execution (PRDIDE FR-CODE-037/038). Never silent. */
export const codeTermExecInputSchema = z.object({
  command: z.string().min(1).max(2_000),
  cwd: z.string().max(4_096).default(''),
  timeoutMs: z.number().int().min(1_000).max(600_000).default(120_000)
}).strict()

export const codeTermExecRiskSchema = z.enum(['safe', 'caution', 'danger'])

export const codeTermExecResultSchema = z.object({
  exitCode: z.number().int().nullable(),
  stdout: z.string().max(200_000),
  stderr: z.string().max(100_000),
  durationMs: z.number().int().nonnegative(),
  timedOut: z.boolean(),
  truncated: z.boolean()
}).strict()

export const codeTermEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('data'), sessionId: z.uuid(), chunk: z.string().max(64_000) }).strict(),
  z.object({ type: z.literal('exit'), sessionId: z.uuid(), exitCode: z.number().int().nullable() }).strict(),
  z.object({ type: z.literal('session'), session: codeTermSessionSchema }).strict(),
  z.object({ type: z.literal('state'), state: codeTermStateSchema }).strict()
])

export type CodeTermShellId = z.infer<typeof codeTermShellIdSchema>
export type CodeTermShell = z.infer<typeof codeTermShellSchema>
export type CodeTermSessionState = z.infer<typeof codeTermSessionStateSchema>
export type CodeTermSession = z.infer<typeof codeTermSessionSchema>
export type CodeTermState = z.infer<typeof codeTermStateSchema>
export type CodeTermCreateInput = z.infer<typeof codeTermCreateInputSchema>
export type CodeTermSessionIdInput = z.infer<typeof codeTermSessionIdInputSchema>
export type CodeTermWriteInput = z.infer<typeof codeTermWriteInputSchema>
export type CodeTermResizeInput = z.infer<typeof codeTermResizeInputSchema>
export type CodeTermExecInput = z.infer<typeof codeTermExecInputSchema>
export type CodeTermExecRisk = z.infer<typeof codeTermExecRiskSchema>
export type CodeTermExecResult = z.infer<typeof codeTermExecResultSchema>
export type CodeTermEvent = z.infer<typeof codeTermEventSchema>
