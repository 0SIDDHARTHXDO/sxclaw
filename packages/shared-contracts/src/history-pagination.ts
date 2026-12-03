import { z } from 'zod'
import { messageSchema, sessionSchema } from './chat'
import { codeChatMessageSchema, codeChatSessionSchema } from './code-chat'

export const HISTORY_DEFAULT_PAGE_SIZE = 50
export const HISTORY_MAX_PAGE_SIZE = 100
export const historyPageSizeSchema = z.number().int().min(1).max(HISTORY_MAX_PAGE_SIZE)

/** Keyset order is updated_at DESC, id DESC (SQLite BINARY collation). */
export const historyCursorSchema = z.object({
  updatedAt: z.number().int().nonnegative(),
  id: z.string().min(1).max(200)
}).strict()

export const historyPageInputSchema = z.object({
  limit: historyPageSizeSchema.optional(),
  cursor: historyCursorSchema.nullable().optional(),
  /** Literal, case-insensitive title substring; changing filters resets the cursor. */
  query: z.string().trim().max(200).optional()
}).strict()

export const codeSessionsPageInputSchema = historyPageInputSchema.extend({ kind: z.enum(['chat', 'agent']).optional() })
export type CodeSessionsPageInput = z.infer<typeof codeSessionsPageInputSchema>

export const sessionsPageInputSchema = historyPageInputSchema.extend({
  archived: z.boolean().optional()
})

/** Older pages must belong to the same active leaf; restart after a branch change. */
export const activePathCursorSchema = z.object({
  leafId: z.string().min(1).max(200),
  beforeId: z.string().min(1).max(200)
}).strict()
export const activePathPageOptionsSchema = z.object({
  limit: historyPageSizeSchema.optional(),
  cursor: activePathCursorSchema.nullable().optional()
}).strict()
export const messagesPageInputSchema = activePathPageOptionsSchema.extend({ sessionId: z.uuid() })

/** rowid breaks same-millisecond ties in the existing Code transcript insert order. */
export const codeMessagesCursorSchema = z.object({
  createdAt: z.number().int().nonnegative(),
  rowId: z.number().int().positive(),
  id: z.string().min(1).max(200)
}).strict()
export const codeMessagesPageOptionsSchema = z.object({
  limit: historyPageSizeSchema.optional(),
  cursor: codeMessagesCursorSchema.nullable().optional()
}).strict()
export const codeMessagesPageInputSchema = codeMessagesPageOptionsSchema.extend({ sessionId: z.uuid() })

export type HistoryCursor = z.infer<typeof historyCursorSchema>
export type HistoryPageInput = z.infer<typeof historyPageInputSchema>
export type SessionsPageInput = z.infer<typeof sessionsPageInputSchema>
export type ActivePathCursor = z.infer<typeof activePathCursorSchema>
export type ActivePathPageOptions = z.infer<typeof activePathPageOptionsSchema>
export type MessagesPageInput = z.infer<typeof messagesPageInputSchema>
export type CodeMessagesCursor = z.infer<typeof codeMessagesCursorSchema>
export type CodeMessagesPageOptions = z.infer<typeof codeMessagesPageOptionsSchema>
export type CodeMessagesPageInput = z.infer<typeof codeMessagesPageInputSchema>

/** No count query: nextCursor is null only after the end of this result set. */
export interface HistoryPage<T, Cursor = HistoryCursor> {
  readonly items: readonly T[]
  readonly nextCursor: Cursor | null
}

const page = <T extends z.ZodType, C extends z.ZodType>(item: T, cursor: C) => z.object({
  items: z.array(item).max(HISTORY_MAX_PAGE_SIZE),
  nextCursor: cursor.nullable()
}).strict()
// Mirrors apiErrorSchema without importing the barrel (which exports this file).
const errorSchema = z.object({ code: z.string(), message: z.string() })
const result = <T extends z.ZodType>(data: T) => z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data }),
  z.object({ ok: z.literal(false), error: errorSchema })
])

export const sessionsPageSchema = page(sessionSchema, historyCursorSchema)
/** Message chunks are chronological; prepend each older chunk to the displayed transcript. */
export const messagesPageSchema = page(messageSchema, activePathCursorSchema)
export const codeSessionsPageSchema = page(codeChatSessionSchema, historyCursorSchema)
export const codeMessagesPageSchema = page(codeChatMessageSchema, codeMessagesCursorSchema)
export const sessionsPageResultSchema = result(sessionsPageSchema)
export const messagesPageResultSchema = result(messagesPageSchema)
export const codeSessionsPageResultSchema = result(codeSessionsPageSchema)
export const codeMessagesPageResultSchema = result(codeMessagesPageSchema)
export type SessionsPageResult = z.infer<typeof sessionsPageResultSchema>
export type MessagesPageResult = z.infer<typeof messagesPageResultSchema>
export type CodeSessionsPageResult = z.infer<typeof codeSessionsPageResultSchema>
export type CodeMessagesPageResult = z.infer<typeof codeMessagesPageResultSchema>

/** Repository callers receive the same bounds as IPC callers; never SQLite LIMIT -1. */
export function historyPageSize(limit?: number): number {
  return historyPageSizeSchema.parse(limit ?? HISTORY_DEFAULT_PAGE_SIZE)
}

/** LIKE wildcards in a search box are literal, not an accidental match-all query. */
export function historySearchPattern(query = ''): string {
  return `%${query.trim().replace(/[\\%_]/g, (character) => `\\${character}`)}%`
}
