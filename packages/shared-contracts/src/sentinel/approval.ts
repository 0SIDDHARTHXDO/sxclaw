import { z } from 'zod'
import { permissionModeSchema } from './permission-modes'
import { actionCategorySchema, riskLevelSchema } from './policy'
import { permissionGrantScopeSchema } from './grants'

const nonEmptyStringSchema = z.string().trim().min(1)
const exactValuesSchema = z.array(nonEmptyStringSchema)

export const confirmationRequestSchema = z
  .object({
    id: nonEmptyStringSchema,
    category: actionCategorySchema,
    risk: riskLevelSchema,
    title: nonEmptyStringSchema,
    description: nonEmptyStringSchema,
    scopes: exactValuesSchema,
    paths: exactValuesSchema,
    preview: nonEmptyStringSchema.optional(),
    /** True only when the gated action belongs to a durable task, so the UI offers
     *  "Remember for this task" only when that scope can actually be honoured. Optional
     *  so every existing strict request stays valid. */
    taskScoped: z.boolean().optional(),
    /** The run's §30.1 permission mode, so the dialog can default its "remember" choice
     *  (e.g. Trust this task ⇒ default to a task grant). Optional for strict back-compat. */
    permissionMode: permissionModeSchema.optional(),
    createdAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true })
  })
  .strict()
  .superRefine((request, context) => {
    if (request.scopes.length === 0 && request.paths.length === 0) {
      context.addIssue({
        code: 'custom',
        message: 'At least one exact scope or path is required',
        path: ['scopes']
      })
    }

    if (Date.parse(request.expiresAt) <= Date.parse(request.createdAt)) {
      context.addIssue({
        code: 'custom',
        message: 'expiresAt must be later than createdAt',
        path: ['expiresAt']
      })
    }
  })

export const confirmationResponseTypeSchema = z.enum([
  'approve',
  'modify',
  'deny',
  'timeout'
])

const approveResponseSchema = z
  .object({
    requestId: nonEmptyStringSchema,
    response: z.literal('approve'),
    /**
     * Optional durable scope the user chose when approving. Absent means a
     * one-time approval. Added as optional so every existing approve payload
     * remains valid under this strict schema.
     */
    grantScope: permissionGrantScopeSchema.optional()
  })
  .strict()

const modifyResponseSchema = z
  .object({
    requestId: nonEmptyStringSchema,
    response: z.literal('modify'),
    scopes: exactValuesSchema,
    paths: exactValuesSchema
  })
  .strict()
  .refine((response) => response.scopes.length > 0 || response.paths.length > 0, {
    message: 'At least one modified scope or path is required',
    path: ['scopes']
  })

const denyResponseSchema = z
  .object({
    requestId: nonEmptyStringSchema,
    response: z.literal('deny')
  })
  .strict()

const timeoutResponseSchema = z
  .object({
    requestId: nonEmptyStringSchema,
    response: z.literal('timeout')
  })
  .strict()

export const confirmationResponseSchema = z.discriminatedUnion('response', [
  approveResponseSchema,
  modifyResponseSchema,
  denyResponseSchema,
  timeoutResponseSchema
])

export type ConfirmationRequest = z.infer<typeof confirmationRequestSchema>
export type ConfirmationResponseType = z.infer<
  typeof confirmationResponseTypeSchema
>
export type ConfirmationResponse = z.infer<typeof confirmationResponseSchema>

/**
 * §30.2 "Batching": consecutive same-category actions within one agent step (for
 * example 6 file deletes in `dist/`) are grouped into ONE approval with an
 * expandable list and per-item checkboxes. A batch request shares one category,
 * risk, and tool key across its items — that keeps a "remember" grant coherent
 * (one grant covers the grouped tool) and keeps the consent card truthful.
 */
export const batchApprovalItemSchema = z
  .object({
    /** The calling tool-call id, so per-item decisions map back to the exact action. */
    id: nonEmptyStringSchema,
    title: nonEmptyStringSchema,
    description: nonEmptyStringSchema,
    scopes: exactValuesSchema,
    paths: exactValuesSchema,
    preview: nonEmptyStringSchema.optional()
  })
  .strict()
export type BatchApprovalItem = z.infer<typeof batchApprovalItemSchema>

export const batchConfirmationRequestSchema = z
  .object({
    kind: z.literal('batch'),
    id: nonEmptyStringSchema,
    category: actionCategorySchema,
    risk: riskLevelSchema,
    /** Shared tool key: grants minted from this approval apply to that exact key. */
    toolKey: nonEmptyStringSchema,
    title: nonEmptyStringSchema,
    description: nonEmptyStringSchema,
    items: z.array(batchApprovalItemSchema).min(1).max(50),
    taskScoped: z.boolean().optional(),
    permissionMode: permissionModeSchema.optional(),
    createdAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true })
  })
  .strict()
  .superRefine((request, context) => {
    if (Date.parse(request.expiresAt) <= Date.parse(request.createdAt)) {
      context.addIssue({
        code: 'custom',
        message: 'expiresAt must be later than createdAt',
        path: ['expiresAt']
      })
    }
    // Item ids are the per-item decision keys: duplicates would make one decision
    // apply to two actions.
    const seen = new Set<string>()
    for (const item of request.items) {
      if (seen.has(item.id)) {
        context.addIssue({ code: 'custom', message: 'Batch item ids must be unique', path: ['items'] })
        break
      }
      seen.add(item.id)
    }
  })

export type BatchConfirmationRequest = z.infer<typeof batchConfirmationRequestSchema>

const batchApproveResponseSchema = z
  .object({
    kind: z.literal('batch'),
    requestId: nonEmptyStringSchema,
    response: z.literal('approve'),
    /** The items the user left CHECKED; anything unchecked is denied. */
    approvedItemIds: z.array(nonEmptyStringSchema).max(50),
    grantScope: permissionGrantScopeSchema.optional()
  })
  .strict()

const batchDenyResponseSchema = z
  .object({
    kind: z.literal('batch'),
    requestId: nonEmptyStringSchema,
    response: z.literal('deny')
  })
  .strict()

const batchTimeoutResponseSchema = z
  .object({
    kind: z.literal('batch'),
    requestId: nonEmptyStringSchema,
    response: z.literal('timeout')
  })
  .strict()

export const batchConfirmationResponseSchema = z.discriminatedUnion('response', [
  batchApproveResponseSchema,
  batchDenyResponseSchema,
  batchTimeoutResponseSchema
])
export type BatchConfirmationResponse = z.infer<typeof batchConfirmationResponseSchema>

/** The set of approved item ids for any response; empty for deny/timeout/malformed. */
export function approvedBatchItemIds(response: unknown): ReadonlySet<string> {
  const parsed = batchConfirmationResponseSchema.safeParse(response)
  if (!parsed.success || parsed.data.response !== 'approve') return new Set()
  return new Set(parsed.data.approvedItemIds)
}

/** The durable scope chosen for a batch approval; null for anything that is not one. */
export function approvedBatchGrantScope(response: unknown): z.infer<typeof permissionGrantScopeSchema> | null {
  const parsed = batchConfirmationResponseSchema.safeParse(response)
  if (!parsed.success || parsed.data.response !== 'approve') return null
  return parsed.data.grantScope ?? null
}

/**
 * Fails closed: malformed, modified, denied, and timed-out responses never grant
 * approval. A modification must be presented as a new confirmation request.
 */
export function isConfirmationApproved(response: unknown): boolean {
  const parsedResponse = confirmationResponseSchema.safeParse(response)

  return parsedResponse.success && parsedResponse.data.response === 'approve'
}

/**
 * The durable scope the user chose when approving, or null for any response that
 * is not an approval or carries no scope. Fails closed with the rest of the
 * approval contract: only a parsed `approve` can yield a scope.
 */
export function approvedGrantScope(
  response: unknown
): z.infer<typeof permissionGrantScopeSchema> | null {
  const parsedResponse = confirmationResponseSchema.safeParse(response)
  if (!parsedResponse.success || parsedResponse.data.response !== 'approve') return null
  return parsedResponse.data.grantScope ?? null
}
