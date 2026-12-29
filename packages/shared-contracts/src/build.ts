/**
 * Build orchestration contracts (Master PRD BLD-001..004 / §17.1).
 *
 * A run is a real dependency-aware execution over the project graph: per-node queue,
 * process state, exit code and bounded captured output. `cycle` is set when the graph
 * cannot be ordered and NOTHING was executed — the UI must say so instead of showing a
 * partial build.
 */

import { z } from 'zod'

export const buildConfigurationSchema = z.enum(['debug', 'release'])
export type BuildConfiguration = z.infer<typeof buildConfigurationSchema>

export const buildNodeStateSchema = z.enum(['queued', 'running', 'passed', 'failed', 'blocked', 'cancelled'])
export const buildRunStateSchema = z.enum(['running', 'passed', 'failed', 'cancelled'])

export const buildRunNodeSchema = z.object({
  id: z.string().min(1).max(1_024),
  label: z.string().min(1).max(200),
  projectKind: z.string().min(1).max(40),
  root: z.string().max(1_024),
  taskId: z.string().min(1).max(120).nullable(),
  commandPreview: z.string().max(400).nullable(),
  dependencies: z.array(z.string().min(1).max(1_024)).max(64),
  state: buildNodeStateSchema,
  exitCode: z.number().int().nullable(),
  startedAt: z.number().int().nonnegative().nullable(),
  finishedAt: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  /** Bounded tail of the real process output (the scheduler keeps the last 200k). */
  output: z.string().max(200_000),
  error: z.string().max(2_000).nullable(),
  note: z.enum(['nothing-to-build']).nullable()
}).strict()
export type BuildRunNode = z.infer<typeof buildRunNodeSchema>

export const buildRunSchema = z.object({
  id: z.uuid(),
  configuration: buildConfigurationSchema,
  state: buildRunStateSchema,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative().nullable(),
  cycle: z.array(z.string().min(1).max(1_024)).max(64).nullable(),
  error: z.string().max(2_000).nullable(),
  nodes: z.array(buildRunNodeSchema).max(64)
}).strict()
export type BuildRun = z.infer<typeof buildRunSchema>

const errorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()

const buildProjectId = z.string().min(1).max(1024)
export const buildStartInputSchema = z.object({
  configuration: buildConfigurationSchema.default('debug'),
  selection: z.object({
    project: buildProjectId,
    includeDependents: z.boolean(),
    // Echo the project list the developer reviewed. The desktop process
    // independently recomputes the closure and rejects drift before launch.
    expected: z.array(buildProjectId).min(1).max(64)
  }).strict().optional()
}).strict()
export type BuildStartInput = z.infer<typeof buildStartInputSchema>

/** Expand downstream first, then add prerequisites. Expanding in the other
 * order would accidentally build unrelated consumers of a shared library. */
export function buildSelection(nodes: readonly { id: string; references: readonly string[] }[],
  project: string, includeDependents: boolean): string[] {
  const deps = new Map(nodes.map(node => [node.id, node.references]))
  if (!deps.has(project)) return []
  const chosen = new Set([project])
  if (includeDependents) {
    const consumers = new Map<string, string[]>()
    for (const node of nodes) for (const ref of node.references) {
      const users = consumers.get(ref) ?? []
      users.push(node.id)
      consumers.set(ref, users)
    }
    for (const key of chosen) for (const consumer of consumers.get(key) ?? []) chosen.add(consumer)
  }
  for (const key of chosen) for (const dep of deps.get(key) ?? []) chosen.add(dep)
  return [...chosen].sort()
}

export const buildStartResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: buildRunSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const buildStateResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      run: buildRunSchema.nullable(),
      history: z.array(buildRunSchema).max(20)
    }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type BuildStateResult = z.infer<typeof buildStateResultSchema>

export const buildCancelResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

/** Validated workspace build profile (values are secret REFERENCES, never values). */
export const buildProfileSchema = z.object({
  configuration: buildConfigurationSchema,
  target: z.string().min(1).max(80).nullable(),
  args: z.record(z.string().max(200), z.array(z.string().min(1).max(200)).max(16)),
  envRefs: z.record(z.string().min(1).max(64), z.string().min(1).max(128))
}).strict()
export type BuildProfileContract = z.infer<typeof buildProfileSchema>

export const buildProfileResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: buildProfileSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const buildArtifactFileSchema = z.object({
  path: z.string().min(1).max(4_096),
  bytes: z.number().int().nonnegative(),
  modifiedAt: z.number().nonnegative()
}).strict()
export const buildArtifactRootSchema = z.object({
  root: z.string().min(1).max(1_024),
  state: z.enum(['expected', 'discovered', 'stale', 'missing', 'inaccessible']),
  files: z.array(buildArtifactFileSchema).max(100),
  error: z.string().max(500).nullable()
}).strict()
export const buildArtifactProjectSchema = z.object({
  projectId: z.string().min(1).max(1_024),
  projectLabel: z.string().min(1).max(200),
  roots: z.array(buildArtifactRootSchema).max(10)
}).strict()
export type BuildArtifactProject = z.infer<typeof buildArtifactProjectSchema>
export const buildArtifactsResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ projects: z.array(buildArtifactProjectSchema).max(24), discoveredAt: z.number().int().nonnegative() }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const buildRevealInputSchema = z.object({ path: z.string().min(1).max(4_096) }).strict()
export const buildRevealResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const signingStatusInputSchema = z.object({
  path: z.string().min(1).max(4_096),
  credentialRef: z.string().min(1).max(128).nullable().default(null)
}).strict()
export const signingIdentitySchema = z.object({
  path: z.string().min(1).max(4_096),
  bytes: z.number().int().nonnegative(),
  modifiedAt: z.number().nonnegative(),
  sha256: z.string().length(64)
}).strict()
export const signingStatusSchema = z.object({
  format: z.enum(['pe', 'apk', 'apple', 'unsupported']),
  provider: z.string().max(40).nullable(),
  tool: z.string().max(80).nullable(),
  version: z.string().max(80).nullable(),
  credential: z.enum(['configured', 'missing', 'not-configured']),
  state: z.enum(['unsupported', 'unavailable', 'unsigned', 'signing-ready', 'signed', 'verification-failed']),
  reason: z.string().max(500).nullable(),
  identity: signingIdentitySchema
}).strict()
export const signingStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: signingStatusSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const signingRequestSchema = z.object({
  path: z.string().min(1).max(4_096),
  approved: z.boolean(),
  credentialRef: z.string().min(1).max(128).nullable(),
  expectedSha256: z.string().length(64)
}).strict()
export type SigningRequest = z.infer<typeof signingRequestSchema>
export const signingSignResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ state: z.enum(['unsupported', 'unavailable', 'unsigned', 'signing-ready', 'signed', 'verification-failed']), identity: signingIdentitySchema }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const buildEnvStatusInputSchema = z.object({
  refs: z.array(z.string().min(1).max(128)).max(20)
}).strict()
export const buildEnvStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ statuses: z.record(z.string().max(128), z.enum(['available', 'missing', 'invalid'])) }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
