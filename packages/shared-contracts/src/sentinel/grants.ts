import { z } from 'zod'
import { actionCategorySchema, riskLevelSchema } from './policy'

/**
 * Durable authorization records (arreui §§34–35). A grant remembers a scoped
 * "allow" so an identical model-driven action need not re-prompt; a decision is
 * the append-only trace of every authorization outcome, backing the
 * `events.permission_decision_id` link already present in the Run Ledger.
 *
 * Timestamps are epoch milliseconds to match the Run Ledger contract. Targets and
 * keys are summaries only — raw prompts, arguments, file contents, and
 * credentials never belong in an authorization record.
 */

const idSchema = z.string().min(1).max(120)
const toolKeySchema = z.string().min(1).max(200)
const targetSchema = z.string().min(1).max(400)
const epochMsSchema = z.number().int().nonnegative()
const errorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()

export const permissionGrantScopeSchema = z.enum(['task', 'workspace', 'global'])

export const permissionDecisionOutcomeSchema = z.enum([
  'allowed', // policy allowed outright; no approval was required
  'granted', // satisfied by a pre-existing, still-active grant
  'confirmed', // the user approved interactively
  'denied', // the user declined
  'blocked', // the safety policy blocked it
  'timeout' // the approval expired or was aborted
])

export const permissionDecisionDecidedBySchema = z.enum(['policy', 'grant', 'user', 'system'])

export const permissionGrantSchema = z
  .object({
    id: idSchema,
    scope: permissionGrantScopeSchema,
    category: actionCategorySchema,
    toolKey: toolKeySchema,
    workspaceId: idSchema.nullable(),
    taskId: idSchema.nullable(),
    createdAt: epochMsSchema,
    expiresAt: epochMsSchema.nullable(),
    revokedAt: epochMsSchema.nullable()
  })
  .strict()
  .superRefine((grant, context) => {
    if (grant.scope === 'global' && (grant.workspaceId !== null || grant.taskId !== null)) {
      context.addIssue({ code: 'custom', message: 'A global grant must not bind a workspace or task', path: ['scope'] })
    }
    if (grant.scope === 'workspace' && (grant.workspaceId === null || grant.taskId !== null)) {
      context.addIssue({ code: 'custom', message: 'A workspace grant must bind a workspace and no task', path: ['scope'] })
    }
    if (grant.scope === 'task' && (grant.workspaceId === null || grant.taskId === null)) {
      context.addIssue({ code: 'custom', message: 'A task grant must bind both a workspace and a task', path: ['scope'] })
    }
    if (grant.expiresAt !== null && grant.expiresAt <= grant.createdAt) {
      context.addIssue({ code: 'custom', message: 'expiresAt must be later than createdAt', path: ['expiresAt'] })
    }
  })

export const permissionDecisionSchema = z
  .object({
    id: idSchema,
    runId: idSchema.nullable(),
    category: actionCategorySchema,
    target: targetSchema,
    tier: riskLevelSchema,
    ruleId: z.string().min(1).max(120).nullable(),
    outcome: permissionDecisionOutcomeSchema,
    decidedBy: permissionDecisionDecidedBySchema,
    grantScope: permissionGrantScopeSchema.nullable(),
    expiresAt: epochMsSchema.nullable(),
    decidedAt: epochMsSchema
  })
  .strict()

export const permissionGrantsListInputSchema = z
  .object({
    workspaceId: idSchema.nullable().optional(),
    includeRevoked: z.boolean().optional()
  })
  .strict()

export const permissionGrantRevokeInputSchema = z.object({ id: idSchema }).strict()

export const permissionDecisionsListInputSchema = z
  .object({
    // Absent = list across runs. The E25 consent decisions (runtime.install,
    // env.system_change) are recorded without a run, so the settings-side trace
    // needs the run-less listing; the Run Ledger still passes its run id.
    runId: idSchema.optional(),
    limit: z.number().int().positive().max(1_000).optional()
  })
  .strict()

export const permissionGrantsResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      data: z.object({ grants: z.array(permissionGrantSchema).max(5_000) }).strict()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export const permissionDecisionsResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      data: z.object({ decisions: z.array(permissionDecisionSchema).max(5_000) }).strict()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])

export type PermissionGrantScope = z.infer<typeof permissionGrantScopeSchema>
export type PermissionDecisionOutcome = z.infer<typeof permissionDecisionOutcomeSchema>
export type PermissionDecisionDecidedBy = z.infer<typeof permissionDecisionDecidedBySchema>
export type PermissionGrant = z.infer<typeof permissionGrantSchema>
export type PermissionDecision = z.infer<typeof permissionDecisionSchema>
export type PermissionGrantsListInput = z.infer<typeof permissionGrantsListInputSchema>
export type PermissionGrantRevokeInput = z.infer<typeof permissionGrantRevokeInputSchema>
export type PermissionDecisionsListInput = z.infer<typeof permissionDecisionsListInputSchema>
export type PermissionGrantsResult = z.infer<typeof permissionGrantsResultSchema>
export type PermissionDecisionsResult = z.infer<typeof permissionDecisionsResultSchema>
