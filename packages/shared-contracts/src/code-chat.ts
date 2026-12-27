/**
 * Code AI chat contracts (PRDIDE §6.8, §8, FR-CODE-044…050, PHASE 8).
 *
 *  - One model ref identifies `providerId/modelId` — providers come from the
 *    EXISTING BYOK stack (providers-repository + secure-storage); the Code
 *    section adds no second credential store (§8.1).
 *  - Streaming is push-only: `delta` events land as they arrive, and STOP
 *    aborts the upstream request, marking the turn "stopped" (FR-049).
 *  - Context blocks are ATTACHED, ENUMERATED content — what the user sees as
 *    chips is exactly what reaches the model (§9.3, RULE A).
 */

import { z } from 'zod'
import { codeTurnUsageSchema } from './code-usage'
import { codingProfileSchema } from './agent-profile'
import { modelReasoningOptionsSchema, modelReasoningCapabilitiesSchema } from './model-options'

export const codeChatContextTypeSchema = z.enum([
  'file', 'selection', 'diagnostics', 'git', 'project',
  'open-tabs', 'build', 'tests', 'search', 'mention'
])

export const codeChatContextBlockSchema = z.object({
  type: codeChatContextTypeSchema,
  /** Chip label shown in the UI, e.g. "src/index.ts" or "selection (12 lines)". */
  label: z.string().min(1).max(200),
  /** The exact content sent to the model. */
  content: z.string().max(400_000)
}).strict()

export const codeChatModelSchema = z.object({
  ref: z.string().min(3).max(600),
  providerId: z.string().min(1).max(120),
  providerLabel: z.string().min(1).max(200),
  modelId: z.string().min(1).max(300),
  modelName: z.string().min(1).max(300).optional(),
  visibleByDefault: z.boolean().optional(),
  providerKind: z.string().max(60),
  locality: z.enum(['local', 'remote']),
  /** True only after the configured model completed a real generation probe. */
  verified: z.boolean(),
  /** Provider-reported capability tags, e.g. ['tools','vision']. Absent = unknown. */
  capabilities: z.array(z.string().max(40)).max(20),
  contextWindow: z.number().int().positive().nullable(),
  reasoningCapabilities: modelReasoningCapabilitiesSchema.optional()
}).strict()

export const codeChatModelsSchema = z.object({
  models: z.array(codeChatModelSchema).max(10_000),
  /** The user's configured default, when one exists. */
  defaultRef: z.string().max(600).nullable()
}).strict()

export const codeChatSendInputSchema = z.object({
  sessionId: z.uuid().nullable(),
  modelRef: z.string().min(3).max(600),
  message: z.string().min(1).max(40_000),
  profile: codingProfileSchema.optional(),
  reasoning: modelReasoningOptionsSchema.optional(),
  context: z.array(codeChatContextBlockSchema).max(12).default([])
}).strict()

export const codeChatMessageSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  role: z.enum(['user', 'assistant']),
  content: z.string().max(400_000),
  /** true = generation was interrupted (by STOP or an error). */
  interrupted: z.boolean(),
  modelRef: z.string().max(600).nullable(),
  createdAt: z.number().int().nonnegative(),
  /**
   * The persisted per-turn usage for an assistant message (FR-CODE-071): the
   * real token/latency/cost recorded when the turn finished, so it survives a
   * session reload. Null/absent for a user message or a turn that never ran.
   */
  usage: codeTurnUsageSchema.nullable().optional(),
  error: z.object({ code: z.string().max(120), message: z.string().max(1000) }).strict().optional()
}).strict()

export const codeChatSessionSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(200),
  modelRef: z.string().max(600).nullable(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative()
}).strict()

export const codeChatSessionIdInputSchema = z.object({
  sessionId: z.uuid()
}).strict()

/**
 * A grounded step in one IDE chat turn. Only the four operations the service
 * actually performs are representable: selecting a model, attaching context,
 * issuing the provider request and completing. No tool call is fabricated.
 */
export const codeChatActivitySchema = z.object({
  kind: z.enum(['model', 'context', 'request', 'complete', 'error']),
  label: z.string().min(1).max(240),
  detail: z.string().max(120).nullable()
}).strict()

export const codeChatEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), turnId: z.uuid(), text: z.string().max(16_000) }).strict(),
  z.object({
    type: z.literal('activity'),
    turnId: z.uuid(),
    activity: codeChatActivitySchema,
    at: z.number().int().nonnegative()
  }).strict(),
  z.object({
    type: z.literal('done'),
    turnId: z.uuid(),
    messageId: z.uuid().optional(),
    outcome: z.enum(['completed', 'stopped', 'error']),
    errorMessage: z.string().max(1_000).nullable(),
    /** Real per-turn usage meter (FR-CODE-074); absent when the turn never started. */
    usage: codeTurnUsageSchema.optional()
  }).strict()
])

export type CodeChatContextType = z.infer<typeof codeChatContextTypeSchema>
export type CodeChatContextBlock = z.infer<typeof codeChatContextBlockSchema>
export type CodeChatModel = z.infer<typeof codeChatModelSchema>
export type CodeChatModels = z.infer<typeof codeChatModelsSchema>
export type CodeChatSendInput = z.infer<typeof codeChatSendInputSchema>
export type CodeChatMessage = z.infer<typeof codeChatMessageSchema>
export type CodeChatSession = z.infer<typeof codeChatSessionSchema>
export type CodeChatSessionIdInput = z.infer<typeof codeChatSessionIdInputSchema>
export type CodeChatActivity = z.infer<typeof codeChatActivitySchema>
export type CodeChatEvent = z.infer<typeof codeChatEventSchema>
