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

const remoteEndpoint = z.object({
  kind: z.enum(['ssh', 'sftp']),
  chooseKey: z.boolean().optional(),
  target: z.string().max(96).regex(/^(?:[a-zA-Z0-9_][\w.-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]*$/u),
  port: z.number().int().min(1).max(65535).optional(),
  forward: z.object({
    local: z.number().int().min(1024).max(65535),
    remote: z.number().int().min(1).max(65535)
  }).strict().optional()
}).strict().refine(value => value.kind === 'ssh' || !value.forward)
const guestName=z.string().max(96).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/u)
export const terminalTargetSchema = z.union([
  remoteEndpoint,
  z.object({kind:z.literal('wsl'),target:guestName}).strict(),
  z.object({kind:z.enum(['docker','podman']),target:guestName,distribution:guestName.optional()}).strict()
])
export type TerminalTarget = z.infer<typeof terminalTargetSchema>

export const codeTermSessionSchema = z.object({
  remote: terminalTargetSchema.optional(),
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
  devContainer: z.union([z.literal(true),z.object({distribution:guestName}).strict()]).optional(),
  remote: terminalTargetSchema.optional(),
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

// One bounded operation on an active user-owned SSH session.
const remoteName = z.string().min(1).max(255).refine(name =>
  name !== '.' && name !== '..' && !/[\u0000-\u001f\u007f/\\]/u.test(name))
export const remoteWorkspaceInputSchema=z.object({sessionId:z.uuid(),path:z.array(remoteName).min(1).max(48),installVsix:z.boolean().optional()}).strict()
export const remoteFilesInputSchema = z.object({
  sessionId: z.uuid(),
  path: z.array(remoteName).max(48),
  create:z.enum(["file","folder"]).optional(),
  search:z.string().min(1).max(128).regex(/^[^\r\n\u0000]+$/u).optional(),
  save: z.object({sha: z.string().regex(/^[a-f0-9]{64}$/u), text: z.string().max(524288)}).strict().optional()
}).strict().refine(req=>[req.search,req.create,req.save].filter(Boolean).length<=1 &&
  (req.path.length>0 || (!req.create && !req.save)))
export type RemoteFilesInput = z.infer<typeof remoteFilesInputSchema>
export const remoteFilesResultSchema = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('matches'), partial:z.boolean(), hits:z.array(z.object({
    path:z.array(remoteName).min(1).max(48), line:z.int().positive(), column:z.int().positive(), preview:z.string().max(400)
  })).max(100)}),
  z.object({kind:z.literal('folder'), entries:z.array(z.object({name:remoteName, folder:z.boolean()})).max(1000)}),
  z.object({kind:z.literal('file'), uri:z.string().max(8192).optional(), text:z.string().max(524288), sha:z.string().regex(/^[a-f0-9]{64}$/u)}),
  z.object({kind:z.literal('error'), message:z.string().min(1).max(512)})
])
export type RemoteFilesResult = z.infer<typeof remoteFilesResultSchema>

const queryPosition = z.object({line:z.int().min(0).max(524288),character:z.int().min(0).max(524288)}).strict()
const remoteSession = {sessionId:z.uuid(), handle:z.uuid()}
export const remoteLanguageInputSchema = z.discriminatedUnion('action', [
  z.object({...remoteSession, action:z.literal('start'), path:z.array(remoteName).min(1).max(48)}).strict(),
  z.object({...remoteSession, action:z.literal('change'), text:z.string().max(524288), version:z.int().positive()}).strict(),
  z.object({...remoteSession, action:z.enum(['hover','completion','definition','references']), position:queryPosition}).strict(),
  z.object({...remoteSession, action:z.enum(['stop','diagnostics','saved','symbols'])}).strict()
])
export const remoteLanguageResultSchema = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('ready'), name:z.string().max(64)}),
  z.object({kind:z.literal('error'), message:z.string().min(1).max(512)}),
  z.object({kind:z.literal('hover'), text:z.string().max(8000)}),
  z.object({kind:z.literal('completion'), labels:z.array(z.string().max(240)).max(150)}),
  z.object({kind:z.literal('definition'), position:queryPosition.nullable(), path:z.array(remoteName).min(1).max(48).optional()}),
  z.object({kind:z.literal('references'), positions:z.array(queryPosition).max(500)}),
  z.object({kind:z.literal('symbols'), items:z.array(z.object({name:z.string().max(255),position:queryPosition})).max(250)}),
  z.object({kind:z.literal('diagnostics'), version:z.int(), items:z.array(z.object({
    start:queryPosition, end:queryPosition, message:z.string().max(2000), severity:z.enum(['error','warning','info','hint'])
  })).max(150)})
])
export type RemoteLanguageInput = z.infer<typeof remoteLanguageInputSchema>
export type RemoteLanguageResult = z.infer<typeof remoteLanguageResultSchema>
