import { z } from 'zod'
import { actionCategorySchema } from './sentinel/policy'
import { executionModeSchema } from './sentinel/modes'
import { permissionModeSchema } from './sentinel/permission-modes'
import { promptOriginSchema } from './tutorial'
import { agentProfileSchema, chatReferenceSchema } from './agent-profile'
import { modelReasoningOptionsSchema } from './model-options'

export const messageRoleSchema = z.enum(['user', 'assistant', 'system', 'tool'])
export const messageStatusSchema = z.enum(['streaming', 'completed', 'interrupted', 'error'])

export const sessionSchema = z.object({
  id: z.uuid(),
  title: z.string().max(200).nullable(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  modelOverride: z.string().nullable(),
  workspacePath: z.string().nullable(),
  archived: z.boolean()
}).strict()

export const messageSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  role: messageRoleSchema,
  content: z.string(),
  status: messageStatusSchema,
  tokensIn: z.number().int().nonnegative().nullable(),
  tokensOut: z.number().int().nonnegative().nullable(),
  createdAt: z.number().int().nonnegative(),
  // Branching metadata. `parentId` is the message this one follows (null at the
  // root). `branchIndex`/`branchCount` describe this message's position among
  // the siblings that share its parent, so the UI can render "‹ 2 / 3 ›" and
  // offer navigation. They default so every existing construction site — the
  // tool-status fallback, the start event — stays valid without change; the
  // real values arrive on the active-path listing.
  parentId: z.uuid().nullable().default(null),
  branchIndex: z.number().int().positive().default(1),
  branchCount: z.number().int().positive().default(1),
  // Tool messages only: the Sentinel action category (read / write / delete /
  // external_send / …) of the tool that produced this card, so the transcript
  // can show what KIND of action it was at a glance. Optional — non-tool
  // messages omit it, and so do tool rows written before this field existed, so
  // the renderer falls back to a plain status glyph rather than inventing a type.
  // It is carried on the tool message's stored tool-calls payload, so it survives
  // a restart. Not `.default()`: a default would make the output type require the
  // field on every Message construction site (system prompts, start payloads),
  // whereas it is genuinely absent for those.
  toolCategory: actionCategorySchema.optional(),
  /** Sanitized persisted failure detail for this message, never a shared last-error. */
  error: z.object({ code: z.string().max(120), message: z.string().max(1000) }).strict().optional()
}).strict()

export const chatAttachmentSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  size: z.number().int().positive().max(25 * 1024 * 1024),
  kind: z.enum(['image', 'file'])
}).strict()

export const chatAttachmentDraftSchema = z.object({
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  bytes: z.instanceof(Uint8Array).refine(
    (bytes) => bytes.byteLength > 0 && bytes.byteLength <= 25 * 1024 * 1024,
    { message: 'Attachments must be between 1 byte and 25 MB' }
  )
}).strict()

export const chatSendSchema = z.object({
  sessionId: z.uuid().optional(),
  providerId: z.uuid(),
  model: z.string().trim().min(1).max(300),
  content: z.string().trim().max(100_000),
  // The §17.1 execution mode the user chose for this turn. Optional: absent means the
  // runtime keeps its existing behaviour (an Agent run when tools are available, Ask
  // otherwise), so every current caller and test stays valid without change.
  executionMode: executionModeSchema.optional(),
  // The §30.1 permission mode the user chose for this turn. Optional: absent means Ask,
  // which is today's behaviour, so every current caller and test stays valid.
  permissionMode: permissionModeSchema.optional(),
  origin: promptOriginSchema.optional(),
  profile: agentProfileSchema.optional(),
  reasoning: modelReasoningOptionsSchema.optional(),
  references: z.array(chatReferenceSchema).max(8).optional(),
  attachments: z.array(chatAttachmentDraftSchema).max(8).optional()
}).strict().superRefine((input, context) => {
  const hasText = input.content.trim().length > 0
  const hasAttachments = (input.attachments?.length ?? 0) > 0 || (input.references?.length ?? 0) > 0
  if (!hasText && !hasAttachments) {
    context.addIssue({
      code: 'custom',
      path: ['content'],
      message: 'A message needs text or at least one attachment'
    })
  }
})

export const chatStartSchema = z.object({
  turnId: z.uuid(),
  sessionId: z.uuid(),
  userMessage: messageSchema,
  assistantMessage: messageSchema
}).strict()

const chatEventBase = {
  turnId: z.uuid(),
  sessionId: z.uuid(),
  messageId: z.uuid()
}

export const chatEventSchema = z.discriminatedUnion('type', [
  z.object({ ...chatEventBase, type: z.literal('text_delta'), text: z.string() }).strict(),
  z.object({
    ...chatEventBase,
    type: z.literal('tool_call_delta'),
    index: z.number().int().nonnegative(),
    id: z.string().optional(),
    name: z.string().optional(),
    argumentsDelta: z.string().optional()
  }).strict(),
  z.object({
    ...chatEventBase,
    type: z.literal('usage'),
    inputTokens: z.number().int().nonnegative().optional(),
    outputTokens: z.number().int().nonnegative().optional(),
    totalTokens: z.number().int().nonnegative().optional()
  }).strict(),
  z.object({
    ...chatEventBase,
    type: z.literal('tool_status'),
    message: messageSchema
  }).strict(),
  z.object({
    ...chatEventBase,
    type: z.literal('completed'),
    status: z.enum(['completed', 'interrupted', 'error']),
    finishReason: z.string(),
    content: z.string()
  }).strict(),
  z.object({
    ...chatEventBase,
    type: z.literal('error'),
    code: z.string(),
    message: z.string()
  }).strict()
])

export const chatAbortSchema = z.object({ turnId: z.uuid() }).strict()

export const sessionIdSchema = z.object({ id: z.uuid() }).strict()

export const sessionRenameSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200)
}).strict()

export const sessionArchiveSchema = z.object({
  id: z.uuid(),
  archived: z.boolean()
}).strict()

export const chatSearchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  limit: z.number().int().min(1).max(50).optional()
}).strict()

export const chatSearchHitSchema = z.object({
  messageId: z.uuid(),
  sessionId: z.uuid(),
  sessionTitle: z.string().max(200).nullable(),
  snippet: z.string().max(500),
  createdAt: z.number().int().nonnegative()
}).strict()

export const chatExportSchema = z.object({
  sessionId: z.uuid(),
  format: z.enum(['markdown', 'text']).default('markdown')
}).strict()

export const chatExportResultSchema = z.object({
  path: z.string().min(1).max(1024),
  format: z.enum(['markdown', 'text'])
}).strict()

export const chatRegenerateSchema = z.object({
  sessionId: z.uuid(),
  messageId: z.uuid(),
  providerId: z.uuid(),
  model: z.string().trim().min(1).max(300),
  profile: agentProfileSchema.optional(),
  reasoning: modelReasoningOptionsSchema.optional()
}).strict()

export const chatNoticeSchema = z.object({
  sessionId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  detail: z.string().max(20_000)
}).strict()

/**
 * Edit an earlier user message. Rather than overwrite it, the service forks a
 * new user message as a sibling and generates a fresh reply, so the original
 * question and its answers remain reachable as another branch.
 */
export const chatEditSchema = z.object({
  sessionId: z.uuid(),
  messageId: z.uuid(),
  content: z.string().trim().min(1).max(100_000),
  providerId: z.uuid(),
  model: z.string().trim().min(1).max(300),
  profile: agentProfileSchema.optional(),
  reasoning: modelReasoningOptionsSchema.optional()
}).strict()

/**
 * Switch the active branch. With no `direction`, the branch running through
 * `messageId` becomes active. With a direction, the sibling before/after
 * `messageId` (among the messages that share its parent) becomes active — this
 * is what the "‹ ›" arrows on a branched message invoke.
 */
export const chatSelectBranchSchema = z.object({
  sessionId: z.uuid(),
  messageId: z.uuid(),
  direction: z.enum(['previous', 'next']).optional()
}).strict()

export type ChatSendInput = z.infer<typeof chatSendSchema>
export type ChatStart = z.infer<typeof chatStartSchema>
export type ChatEvent = z.infer<typeof chatEventSchema>
export type ChatAbortInput = z.infer<typeof chatAbortSchema>
export type ChatAttachment = z.infer<typeof chatAttachmentSchema>
export type ChatAttachmentDraft = z.infer<typeof chatAttachmentDraftSchema>
export type Session = z.infer<typeof sessionSchema>
export type Message = z.infer<typeof messageSchema>
export type SessionId = z.infer<typeof sessionIdSchema>
export type SessionRename = z.infer<typeof sessionRenameSchema>
export type SessionArchive = z.infer<typeof sessionArchiveSchema>
export type ChatSearchQuery = z.infer<typeof chatSearchSchema>
export type ChatSearchHit = z.infer<typeof chatSearchHitSchema>
export type ChatExportInput = z.infer<typeof chatExportSchema>
export type ChatExportResult = z.infer<typeof chatExportResultSchema>
export type ChatRegenerateInput = z.infer<typeof chatRegenerateSchema>
export type ChatNoticeInput = z.infer<typeof chatNoticeSchema>
export type ChatEditInput = z.infer<typeof chatEditSchema>
export type ChatSelectBranchInput = z.infer<typeof chatSelectBranchSchema>
