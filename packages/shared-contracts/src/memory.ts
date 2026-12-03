import { z } from 'zod'

export const MEMORY_FILE_KINDS = ['MEMORY', 'IDENTITY', 'SOUL', 'USER', 'HEARTBEAT'] as const

export const memoryFileKindSchema = z.enum(MEMORY_FILE_KINDS)

export const memoryFileSchema = z.object({
  kind: memoryFileKindSchema,
  fileName: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(300),
  content: z.string().max(200_000),
  updatedAt: z.number().int().nonnegative(),
  revisions: z.number().int().nonnegative()
}).strict()

export const memoryWriteSchema = z.object({
  kind: memoryFileKindSchema,
  content: z.string().max(200_000)
}).strict()

export const memoryUndoSchema = z.object({ kind: memoryFileKindSchema }).strict()

export const memoryAppendDailySchema = z.object({
  text: z.string().trim().min(1).max(10_000)
}).strict()

export const memoryDailyNoteSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  content: z.string().max(200_000),
  updatedAt: z.number().int().nonnegative()
}).strict()

export const memorySearchQuerySchema = z.object({
  query: z.string().trim().min(1).max(500),
  limit: z.number().int().min(1).max(50).optional()
}).strict()

export const memorySearchHitSchema = z.object({
  id: z.string().min(1).max(300),
  source: z.string().min(1).max(300),
  title: z.string().min(1).max(300),
  snippet: z.string().max(1_200),
  score: z.number(),
  updatedAt: z.number().int().nonnegative()
}).strict()

export const redactionRulesSchema = z.object({
  patterns: z.array(z.string().trim().min(1).max(200)).max(200)
}).strict()

export const memoryStatusSchema = z.object({
  embedderLabel: z.string().min(1).max(120),
  semanticSearchAvailable: z.boolean(),
  indexedChunks: z.number().int().nonnegative(),
  lastIndexedAt: z.number().int().nonnegative().nullable(),
  redactionPatternCount: z.number().int().nonnegative()
}).strict()

export const memoryItemSchema = z.object({
  id: z.string().uuid(), scope: z.enum(['global', 'workspace']), workspaceId: z.string().max(120).nullable(),
  text: z.string().trim().min(1).max(10_000), enabled: z.boolean(), source: z.literal('manual'),
  createdAt: z.number().int().nonnegative(), updatedAt: z.number().int().nonnegative()
}).strict()
export const memoryPolicySchema = z.object({ enabled: z.boolean(), workspaceEnabled: z.boolean() }).strict()
export const memoryItemsExportSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({ text: z.string().trim().min(1).max(10_000), scope: z.enum(['global', 'workspace']), enabled: z.boolean() }).strict()).max(500)
}).strict()
export const memoryManageInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('create'), text: z.string().trim().min(1).max(10_000), scope: z.enum(['global', 'workspace']) }).strict(),
  z.object({ action: z.literal('update'), id: z.string().uuid(), text: z.string().trim().min(1).max(10_000).optional(), enabled: z.boolean().optional() }).strict().refine((value) => value.text !== undefined || value.enabled !== undefined),
  z.object({ action: z.literal('delete'), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('undo'), token: z.string().uuid() }).strict(),
  z.object({ action: z.literal('policy'), enabled: z.boolean().optional(), workspaceEnabled: z.boolean().optional() }).strict().refine((value) => value.enabled !== undefined || value.workspaceEnabled !== undefined),
  z.object({ action: z.literal('export') }).strict(),
  z.object({ action: z.literal('import'), document: memoryItemsExportSchema }).strict()
])
export const memoryManageResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    items: z.array(memoryItemSchema).max(1000), policy: memoryPolicySchema,
    workspaceAvailable: z.boolean(),
    undo: z.object({ token: z.string().uuid(), expiresAt: z.number().int().nonnegative() }).strict().optional(),
    exportJson: z.string().max(6_000_000).optional(),
    exportPath: z.string().min(1).optional()
  }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type MemoryItem = z.infer<typeof memoryItemSchema>
export type MemoryPolicy = z.infer<typeof memoryPolicySchema>
export type MemoryManageInput = z.infer<typeof memoryManageInputSchema>
export type MemoryManageResult = z.infer<typeof memoryManageResultSchema>

export type MemoryFileKind = z.infer<typeof memoryFileKindSchema>
export type MemoryFile = z.infer<typeof memoryFileSchema>
export type MemoryWriteInput = z.infer<typeof memoryWriteSchema>
export type MemoryUndoInput = z.infer<typeof memoryUndoSchema>
export type MemoryAppendDailyInput = z.infer<typeof memoryAppendDailySchema>
export type MemoryDailyNote = z.infer<typeof memoryDailyNoteSchema>
export type MemorySearchQuery = z.infer<typeof memorySearchQuerySchema>
export type MemorySearchHit = z.infer<typeof memorySearchHitSchema>
export type RedactionRules = z.infer<typeof redactionRulesSchema>
export type MemoryStatus = z.infer<typeof memoryStatusSchema>
