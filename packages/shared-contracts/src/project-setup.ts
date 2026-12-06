import { z } from 'zod'
import { languageIdSchema } from './languages'
import type { CodeProjectKind } from './code-workspace'
import type { LanguageId } from './languages'

/** Project kinds, NOT Monaco language strings, determine installer identities. */
export const PROJECT_KIND_LANGUAGES: Readonly<Record<CodeProjectKind, readonly LanguageId[]>> = {
  node: ['node'], python: ['python'], csharp: ['dotnet'], java: ['java'], android: ['java'],
  flutter: ['flutter'], dart: ['flutter'], cpp: ['cpp', 'cmake'], c: ['cpp'], go: ['go'],
  rust: ['rust'], php: ['php'], ruby: ['ruby'], web: []
}
export const PROJECT_SETUP_CHANNELS = {
  plan: 'project-setup:plan', approve: 'project-setup:approve', status: 'project-setup:status', cancel: 'project-setup:cancel',
  pending: 'project-setup:pending', defer: 'project-setup:defer', removePending: 'project-setup:remove-pending', openReview: 'project-setup:open-review'
} as const
export const projectSetupPlanInputSchema = z.object({ workspacePath: z.string().min(1).max(2048) }).strict()
export const projectSetupIdInputSchema = z.object({ planId: z.string().uuid() }).strict()
export const projectSetupApproveInputSchema = projectSetupIdInputSchema.extend({
  approved: z.boolean(), entryIds: z.array(z.string().min(1).max(100)).max(24),
  acceptedLicenseIds: z.array(z.string().min(1).max(100)).max(24)
}).strict()
export const projectSetupLicenseSchema = z.object({ id: z.string(), label: z.string(), url: z.string().url(), requiresAcceptance: z.boolean() }).strict()
export const projectSetupEntrySchema = z.object({
  id: z.string(), tool: z.string(), language: languageIdSchema.nullable(), label: z.string(), version: z.string().nullable(),
  action: z.enum(['download', 'probe', 'repair', 'manual', 'workload']), source: z.string().nullable(), checksum: z.string().nullable(),
  sizeBytes: z.number().nonnegative().nullable(), destination: z.string().nullable(), licenses: z.array(projectSetupLicenseSchema),
  dependencies: z.array(z.string()), state: z.enum(['planned', 'queued', 'downloading', 'verifying', 'extracting', 'probing', 'ready', 'failed', 'cancelled', 'unsupported']),
  bytes: z.number().nonnegative(), message: z.string().nullable(),
  totalBytes: z.number().nonnegative().nullable().optional(),
  bytesPerSecond: z.number().nonnegative().nullable().optional(),
  etaSeconds: z.number().nonnegative().nullable().optional(),
  tier: z.enum(['essential', 'recommended', 'optional']).optional(),
  reason: z.string().max(1000).optional(),
  affectedCapabilities: z.array(z.string().max(100)).max(20).optional()
}).strict()
export const projectSetupPlanSchema = z.object({
  id: z.string().uuid(), workspacePath: z.string(), createdAt: z.number(), expiresAt: z.number(),
  state: z.enum(['review', 'running', 'completed', 'failed', 'cancelled', 'denied']),
  entries: z.array(projectSetupEntrySchema), approvedEntryIds: z.array(z.string()), notes: z.array(z.string())
}).strict()
export const projectSetupResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: projectSetupPlanSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type ProjectSetupPlan = z.infer<typeof projectSetupPlanSchema>
export type ProjectSetupEntry = z.infer<typeof projectSetupEntrySchema>
export type ProjectSetupApproveInput = z.infer<typeof projectSetupApproveInputSchema>
export type ProjectSetupResult = z.infer<typeof projectSetupResultSchema>
export const projectPendingDependencySchema = z.object({
  entry: projectSetupEntrySchema,
  status: z.enum(['pending', 'deferred', 'failed', 'installed', 'interrupted']),
  reason: z.string().max(1000),
  updatedAt: z.number(),
  required: z.boolean(),
  installation: z.object({ tool: z.string(), home: z.string(), executable: z.string(), version: z.string(), archive: z.string().optional(), manifestId: z.string().optional() }).strict().optional()
}).strict()
export const projectPendingStateSchema = z.object({
  workspacePath: z.string(),
  dependencies: z.array(projectPendingDependencySchema).max(200),
  history: z.array(projectSetupPlanSchema).max(20)
}).strict()
export const projectPendingResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: projectPendingStateSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export const projectSetupDeferSchema = projectSetupIdInputSchema.extend({
  entryIds: z.array(z.string().min(1).max(100)).min(1).max(24), reason: z.string().trim().min(1).max(1000)
}).strict()
export const projectPendingRemoveSchema = projectSetupPlanInputSchema.extend({ entryId: z.string().min(1).max(100) }).strict()
export type ProjectPendingState = z.infer<typeof projectPendingStateSchema>
export type ProjectPendingResult = z.infer<typeof projectPendingResultSchema>
export type ProjectSetupDeferInput = z.infer<typeof projectSetupDeferSchema>
export type ProjectPendingRemoveInput = z.infer<typeof projectPendingRemoveSchema>

export interface ProjectSetupApi {
  onOpenReview(listener: () => void): () => void
  pending(input: z.infer<typeof projectSetupPlanInputSchema>): Promise<ProjectPendingResult>
  defer(input: ProjectSetupDeferInput): Promise<ProjectPendingResult>
  removePending(input: ProjectPendingRemoveInput): Promise<ProjectPendingResult>
  plan(input: z.infer<typeof projectSetupPlanInputSchema>): Promise<ProjectSetupResult>
  approve(input: ProjectSetupApproveInput): Promise<ProjectSetupResult>
  status(input: z.infer<typeof projectSetupIdInputSchema>): Promise<ProjectSetupResult>
  cancel(input: z.infer<typeof projectSetupIdInputSchema>): Promise<ProjectSetupResult>
}
