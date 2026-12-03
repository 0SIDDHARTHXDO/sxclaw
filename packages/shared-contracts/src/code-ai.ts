/**
 * Session G — AI coding action and context contracts.
 *
 * The renderer never assembles context from raw file bytes it happened to cache:
 * it names the real editor selection, active file, open tabs, mentions and the
 * context sources it wants. MAIN reads/validates those sources, excludes
 * sensitive files, applies the shared SecretRedactor for remote providers, packs
 * to a token budget, and returns both the exact blocks and a disclosure list.
 *
 * The same bundle feeds chat/agent context blocks and the editor action runner,
 * so "what the user reviewed" and "what the model receives" are the same bytes.
 */

import { z } from 'zod'
import { modelReasoningOptionsSchema } from './model-options'
import { codeTurnUsageSchema } from './code-usage'
import { codeChatContextBlockSchema, codeChatContextTypeSchema } from './code-chat'
import { codePatchFileChangeKindSchema, codePatchIssueSchema } from './ide-patch'

export const codeAIContextKindSchema = codeChatContextTypeSchema

export const codeAISelectionSchema = z.object({
  /** Workspace-relative POSIX path. */
  path: z.string().min(1).max(4_096),
  /** 1-based, Monaco convention. */
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive()
}).strict().refine((selection) => selection.endLine >= selection.startLine, {
  message: 'endLine must be at or after startLine'
})
export type CodeAISelection = z.infer<typeof codeAISelectionSchema>

export const codeAIContextRequestSchema = z.object({
  /** The user's message or action instruction; used to find explicit @mentions. */
  message: z.string().max(40_000).default(''),
  /** Used only to choose the token budget from the model's context window. */
  modelRef: z.string().min(3).max(600).nullable().default(null),
  activeFile: z.string().min(1).max(4_096).nullable().default(null),
  selection: codeAISelectionSchema.nullable().default(null),
  openTabs: z.array(z.string().min(1).max(4_096)).max(40).default([]),
  /** Explicit workspace-relative file paths (from @mentions or a quick pick). */
  mentions: z.array(z.string().min(1).max(4_096)).max(20).default([]),
  includeOpenTabs: z.boolean().default(false),
  includeProject: z.boolean().default(false),
  includeDiagnostics: z.boolean().default(false),
  includeBuild: z.boolean().default(false),
  includeTests: z.boolean().default(false),
  /** A workspace-scoped text search; MAIN runs the real text search service. */
  searchQuery: z.string().max(200).nullable().default(null),
  /** User budget override; clamped by the configured AI context budget in main. */
  budgetTokens: z.number().int().min(500).max(64_000).nullable().default(null)
}).strict()
export type CodeAIContextRequest = z.infer<typeof codeAIContextRequestSchema>

export const codeAIContextItemSchema = z.object({
  kind: codeAIContextKindSchema,
  label: z.string().min(1).max(200),
  path: z.string().max(4_096).nullable(),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  /** The EXACT content the model receives (after redaction/truncation). */
  content: z.string().max(400_000),
  chars: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  explicit: z.boolean(),
  redacted: z.boolean(),
  truncated: z.boolean()
}).strict()
export type CodeAIContextItem = z.infer<typeof codeAIContextItemSchema>

export const codeAIContextDroppedSchema = z.object({
  kind: codeAIContextKindSchema,
  label: z.string().min(1).max(200),
  reason: z.enum(['budget', 'secret-guarded', 'empty', 'missing', 'unreadable', 'sensitive'])
}).strict()

export const codeAIContextBundleSchema = z.object({
  items: z.array(codeAIContextItemSchema).max(12),
  dropped: z.array(codeAIContextDroppedSchema).max(100),
  totalChars: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  budgetTokens: z.number().int().positive(),
  /** True when the model context window is unknown and a conservative budget was used. */
  conservative: z.boolean(),
  /** A stable hash of the exact block set, for audit/telemetry correlation. */
  fingerprint: z.string().length(64)
}).strict()
export type CodeAIContextBundle = z.infer<typeof codeAIContextBundleSchema>

export const codeAIContextResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeAIContextBundleSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type CodeAIContextResult = z.infer<typeof codeAIContextResultSchema>

export const codeAIActionSchema = z.enum([
  'explain',
  'fix',
  'refactor',
  'tests',
  'optimize',
  'document',
  'explain-error',
  'fix-build'
])
export type CodeAIAction = z.infer<typeof codeAIActionSchema>

/** Actions that MUST return a structured, reviewable file proposal. */
export const CODE_AI_PROPOSAL_ACTIONS: ReadonlySet<CodeAIAction> = new Set<CodeAIAction>([
  'fix', 'refactor', 'tests', 'optimize', 'document', 'fix-build'
])

export const codeAIActionInputSchema = z.object({
  action: codeAIActionSchema,
  modelRef: z.string().min(3).max(600),
  reasoning: modelReasoningOptionsSchema.optional(),
  context: codeAIContextRequestSchema,
  /** The disclosure fingerprint the user reviewed; MAIN refuses if context changed. */
  contextFingerprint: z.string().length(64).optional()
}).strict()
export type CodeAIActionInput = z.infer<typeof codeAIActionInputSchema>

export const codeAIProposalFileSchema = z.object({
  path: z.string().min(1).max(4_096),
  change: codePatchFileChangeKindSchema,
  addedLines: z.number().int().nonnegative(),
  removedLines: z.number().int().nonnegative()
}).strict()

export const codeAIActionResultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answer'),
    text: z.string().max(400_000),
    usage: codeTurnUsageSchema,
    context: codeAIContextBundleSchema
  }).strict(),
  z.object({
    kind: z.literal('proposal'),
    patchId: z.uuid(),
    summary: z.string().max(4_000),
    files: z.array(codeAIProposalFileSchema).max(64),
    issues: z.array(codePatchIssueSchema).max(128),
    context: codeAIContextBundleSchema
  }).strict()
])
export type CodeAIActionResult = z.infer<typeof codeAIActionResultSchema>

export const codeAIActionResultEnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeAIActionResultSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type CodeAIActionResultEnvelope = z.infer<typeof codeAIActionResultEnvelopeSchema>

/** Convert a packed bundle to the context blocks the existing chat/agent APIs accept. */
export function contextBlocksFromBundle(bundle: CodeAIContextBundle): Array<z.infer<typeof codeChatContextBlockSchema>> {
  return bundle.items.slice(0, 12).map((item) => ({
    type: item.kind,
    label: item.label,
    content: item.content
  }))
}
