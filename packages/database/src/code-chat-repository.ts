/**
 * Code AI chat persistence (PRDIDE §11.5, PHASE 8).
 *
 * One repository owns the chat transcript tables. Titles: the first user
 * message sets the title (truncated); updates bump `updated_at` so the
 * session list sorts by recency. Interrupted assistant messages keep their
 * partial content — history is append-only here.
 */

import { randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'
import type { CodeTurnUsage } from '@openassist/shared-contracts'
import {
  codeMessagesPageOptionsSchema,
  historyPageInputSchema,
  historyPageSize,
  historySearchPattern,
  type CodeMessagesCursor,
  type CodeMessagesPageOptions,
  type HistoryPage,
  type HistoryPageInput
} from '../../shared-contracts/src/history-pagination'

export interface CodeChatSessionRow {
  readonly id: string
  readonly title: string
  readonly modelRef: string | null
  /** Workspace root this conversation belongs to. '' = no workspace/legacy row. */
  readonly workspacePath: string
  readonly kind: 'chat' | 'agent'
  readonly createdAt: number
  readonly updatedAt: number
}

export interface CodeChatMessageRow {
  readonly id: string
  readonly sessionId: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly interrupted: boolean
  readonly modelRef: string | null
  readonly createdAt: number
  /**
   * Persisted per-turn usage for an assistant turn (FR-CODE-071): the real
   * token/latency/cost recorded when the turn finished. Null for a user message
   * or an assistant row whose turn never ran (nothing was recorded).
   */
  readonly usage: CodeTurnUsage | null
}

interface SessionDbRow {
  readonly id: string
  readonly title: string
  readonly model_ref: string | null
  readonly workspace_path: string
  readonly kind: 'chat' | 'agent'
  readonly created_at: number
  readonly updated_at: number
}

interface MessageDbRow {
  readonly id: string
  readonly session_id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly interrupted: number
  readonly model_ref: string | null
  readonly created_at: number
  readonly input_tokens: number | null
  readonly output_tokens: number | null
  readonly total_tokens: number | null
  readonly cost_usd: number | null
  readonly latency_ms: number | null
}

const toSessionRow = (row: SessionDbRow): CodeChatSessionRow => ({
  id: row.id,
  title: row.title,
  modelRef: row.model_ref,
  workspacePath: row.workspace_path,
  kind: row.kind,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

const toMessageRow = (row: MessageDbRow): CodeChatMessageRow => ({
  id: row.id,
  sessionId: row.session_id,
  role: row.role,
  content: row.content,
  interrupted: row.interrupted === 1,
  modelRef: row.model_ref,
  createdAt: row.created_at,
  // A turn that ran always recorded a measured latency, so `latency_ms IS NOT
  // NULL` is the marker that usage exists — even when the provider stayed silent
  // and every token column is null (the UI then shows "unavailable", RULE A).
  usage: row.latency_ms === null
    ? null
    : {
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        totalTokens: row.total_tokens,
        latencyMs: row.latency_ms,
        costUsd: row.cost_usd
      }
})

export class CodeChatRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  createSession(
    title: string,
    modelRef: string | null,
    workspacePath = '',
    at: number = Date.now(),
    kind: 'chat' | 'agent' = 'chat'
  ): CodeChatSessionRow {
    const row: CodeChatSessionRow = { id: randomUUID(), title, modelRef, workspacePath, kind, createdAt: at, updatedAt: at }
    this.#database
      .prepare<[string, string, string | null, string, number, number, string]>(`
        INSERT INTO code_chat_sessions (id, title, model_ref, workspace_path, created_at, updated_at, kind, history_owner)
        VALUES (?, ?, ?, ?, ?, ?, ?, sx_history_owner())
      `)
      .run(row.id, row.title, row.modelRef, row.workspacePath, row.createdAt, row.updatedAt, row.kind)
    return row
  }

  listSessions(workspacePath = '', limit = 100): readonly CodeChatSessionRow[] {
    return this.#database
      .prepare<[string, number], SessionDbRow>(`
        SELECT id, title, model_ref, workspace_path, kind, created_at, updated_at
        FROM code_chat_sessions
        WHERE history_owner=sx_history_owner() AND workspace_path = ?
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
      `)
      .all(workspacePath, limit)
      .map(toSessionRow)
  }

  listSessionsPage(workspacePath = '', input: HistoryPageInput = {}, kind: 'chat' | 'agent' = 'chat'): HistoryPage<CodeChatSessionRow> {
    const options = historyPageInputSchema.parse(input)
    const limit = historyPageSize(options.limit)
    const where = ['history_owner=sx_history_owner()', 'workspace_path = ?', 'kind = ?']
    const parameters: (string | number)[] = [workspacePath, kind]
    if (options.query) {
      where.push("title LIKE ? ESCAPE '\\'")
      parameters.push(historySearchPattern(options.query))
    }
    if (options.cursor) {
      where.push('(updated_at, id) < (?, ?)')
      parameters.push(options.cursor.updatedAt, options.cursor.id)
    }
    const rows = this.#database.prepare<(string | number)[], SessionDbRow>(`
      SELECT id, title, model_ref, workspace_path, kind, created_at, updated_at
      FROM code_chat_sessions WHERE ${where.join(' AND ')}
      ORDER BY updated_at DESC, id DESC LIMIT ?
    `).all(...parameters, limit + 1)
    const items = rows.slice(0, limit).map(toSessionRow)
    const last = items[items.length - 1]
    return { items, nextCursor: rows.length > limit && last ? { updatedAt: last.updatedAt, id: last.id } : null }
  }

  getSession(id: string): CodeChatSessionRow | null {
    const row = this.#database
      .prepare<[string], SessionDbRow>('SELECT id, title, model_ref, workspace_path, kind, created_at, updated_at FROM code_chat_sessions WHERE history_owner=sx_history_owner() AND id = ?')
      .get(id)
    return row === undefined ? null : toSessionRow(row)
  }

  touchSession(id: string, modelRef: string | null, at: number = Date.now()): void {
    this.#database
      .prepare<[number, string | null, string]>('UPDATE code_chat_sessions SET updated_at = ?, model_ref = COALESCE(?, model_ref) WHERE history_owner=sx_history_owner() AND id = ?')
      .run(at, modelRef, id)
  }

  renameIfFirstMessage(sessionId: string, message: string, at: number = Date.now()): void {
    const count = this.#database
      .prepare<[string], { readonly count: number }>('SELECT COUNT(*) AS count FROM code_chat_messages WHERE session_id = ? AND role = \'user\'')
      .get(sessionId)?.count ?? 0
    if (Number(count) === 0) {
      const title = message.trim().slice(0, 80) || 'Session'
      this.#database
        .prepare<[string, number, string]>('UPDATE code_chat_sessions SET title = ?, updated_at = ? WHERE history_owner=sx_history_owner() AND id = ?')
        .run(title, at, sessionId)
      return
    }
    this.#database
      .prepare<[number, string]>('UPDATE code_chat_sessions SET updated_at = ? WHERE history_owner=sx_history_owner() AND id = ?')
      .run(at, sessionId)
  }

  renameSession(id: string, title: string): CodeChatSessionRow | null {
    const normalized = title.trim()
    if (!normalized || normalized.length > 200) throw new RangeError('History titles must contain 1 to 200 characters')
    const row = this.#database.prepare<[string, string], SessionDbRow>(`
      UPDATE code_chat_sessions SET title = ? WHERE history_owner=sx_history_owner() AND id = ?
      RETURNING id, title, model_ref, workspace_path, kind, created_at, updated_at
    `).get(normalized, id)
    return row ? toSessionRow(row) : null
  }

  /** Cascades transcript/own audit rows only; never removes a workspace or files. */
  deleteSession(id: string): boolean {
    return this.#database.prepare<[string]>('DELETE FROM code_chat_sessions WHERE history_owner=sx_history_owner() AND id = ?').run(id).changes > 0
  }

  appendMessage(message: Omit<CodeChatMessageRow, 'id' | 'usage'> & { id?: string }): CodeChatMessageRow {
    const row: CodeChatMessageRow = {
      id: message.id ?? randomUUID(),
      sessionId: message.sessionId,
      role: message.role,
      content: message.content,
      interrupted: message.interrupted,
      modelRef: message.modelRef,
      createdAt: message.createdAt,
      // Usage is recorded later, when the turn finishes (recordUsage); a freshly
      // appended row has none yet.
      usage: null
    }
    this.#database
      .prepare<[string, string, string, string, number, string | null, number]>(`
        INSERT INTO code_chat_messages (id, session_id, role, content, interrupted, model_ref, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(row.id, row.sessionId, row.role, row.content, row.interrupted ? 1 : 0, row.modelRef, row.createdAt)
    return row
  }

  updateMessageContent(id: string, content: string, interrupted: boolean): void {
    this.#database
      .prepare<[string, number, string]>('UPDATE code_chat_messages SET content = ?, interrupted = ? WHERE id = ? AND EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=code_chat_messages.session_id AND history_owner=sx_history_owner())')
      .run(content, interrupted ? 1 : 0, id)
  }

  /**
   * Persist a finished turn's real usage against its assistant message
   * (FR-CODE-071). Null token/cost fields are written as NULL so a reloaded
   * session shows "unavailable" for a silent provider rather than a fabricated
   * 0; `latency_ms` is always a real measurement, and its presence is what marks
   * the row as having usage.
   */
  recordUsage(messageId: string, usage: CodeTurnUsage): void {
    this.#database
      .prepare<[number | null, number | null, number | null, number | null, number, string]>(`
        UPDATE code_chat_messages
        SET input_tokens = ?, output_tokens = ?, total_tokens = ?, cost_usd = ?, latency_ms = ?
        WHERE id = ? AND EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=code_chat_messages.session_id AND history_owner=sx_history_owner())
      `)
      .run(usage.inputTokens, usage.outputTokens, usage.totalTokens, usage.costUsd, usage.latencyMs, messageId)
  }

  /** Most recent messages first on disk; each chunk is chronological for display/context. */
  listMessagesPage(
    sessionId: string,
    input: CodeMessagesPageOptions = {}
  ): HistoryPage<CodeChatMessageRow, CodeMessagesCursor> {
    const options = codeMessagesPageOptionsSchema.parse(input)
    const limit = historyPageSize(options.limit)
    return this.#database.transaction((): HistoryPage<CodeChatMessageRow, CodeMessagesCursor> => {
      const parameters: (string | number)[] = [sessionId]
      let before = ''
      if (options.cursor) {
        const cursor = options.cursor
        const anchor = this.#database.prepare<[string, string, number, number], { id: string }>(`
          SELECT id FROM code_chat_messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=code_chat_messages.session_id AND history_owner=sx_history_owner()) AND id = ? AND created_at = ? AND rowid = ?
        `).get(sessionId, cursor.id, cursor.createdAt, cursor.rowId)
        if (!anchor) throw Object.assign(new Error('History changed. Reload this conversation before loading older messages.'), {
          code: 'HISTORY_CURSOR_STALE'
        })
        before = 'AND (created_at, rowid) < (?, ?)'
        parameters.push(cursor.createdAt, cursor.rowId)
      }
      const rows = this.#database.prepare<(string | number)[], MessageDbRow & { row_id: number }>(`
        SELECT rowid AS row_id, id, session_id, role, content, interrupted, model_ref, created_at,
               input_tokens, output_tokens, total_tokens, cost_usd, latency_ms
        FROM code_chat_messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=code_chat_messages.session_id AND history_owner=sx_history_owner()) ${before}
        ORDER BY created_at DESC, rowid DESC LIMIT ?
      `).all(...parameters, limit + 1)
      const selected = rows.slice(0, limit).reverse()
      const oldest = selected[0]
      return {
        items: selected.map(toMessageRow),
        nextCursor: rows.length > limit && oldest
          ? { createdAt: oldest.created_at, rowId: oldest.row_id, id: oldest.id }
          : null
      }
    })()
  }

  listMessages(sessionId: string, limit = 500): readonly CodeChatMessageRow[] {
    return this.#database
      .prepare<[string, number], MessageDbRow>(`
        SELECT id, session_id, role, content, interrupted, model_ref, created_at,
               input_tokens, output_tokens, total_tokens, cost_usd, latency_ms
        FROM code_chat_messages
        WHERE session_id = ? AND EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=code_chat_messages.session_id AND history_owner=sx_history_owner())
        ORDER BY created_at ASC, rowid ASC
        LIMIT ?
      `)
      .all(sessionId, limit)
      .map(toMessageRow)
  }
}
