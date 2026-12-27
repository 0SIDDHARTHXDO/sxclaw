import type BetterSqlite3 from 'better-sqlite3'
import type { JsonValue } from './providers-repository'
import {
  activePathPageOptionsSchema,
  historyPageSize,
  type ActivePathCursor,
  type ActivePathPageOptions,
  type HistoryPage
} from '../../shared-contracts/src/history-pagination'

export const MESSAGE_ROLES = ['user', 'assistant', 'system', 'tool'] as const
export type MessageRole = (typeof MESSAGE_ROLES)[number]

export const MESSAGE_STATUSES = ['streaming', 'completed', 'interrupted', 'error'] as const
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]
export type FinalMessageStatus = Exclude<MessageStatus, 'streaming'>

export interface MessageRecord {
  readonly id: string
  readonly sessionId: string
  readonly role: MessageRole
  readonly content: string
  readonly status: MessageStatus
  readonly toolCalls: JsonValue | null
  readonly toolResult: JsonValue | null
  readonly tokensIn: number | null
  readonly tokensOut: number | null
  readonly createdAt: number
  /** The message this one follows, or null at the root of the conversation tree. */
  readonly parentId: string | null
}

/**
 * A message on the active branch, carrying its position among the siblings that
 * share its parent. `branchCount > 1` is what the UI shows as "‹ 2 / 3 ›"; a
 * message with no alternates reports `{ branchIndex: 1, branchCount: 1 }`.
 */
export interface BranchMessage extends MessageRecord {
  readonly branchIndex: number
  readonly branchCount: number
}

export interface AppendMessage {
  readonly id: string
  readonly sessionId: string
  readonly role: MessageRole
  readonly content: string
  readonly status?: MessageStatus
  readonly toolCalls?: JsonValue | null
  readonly toolResult?: JsonValue | null
  readonly tokensIn?: number | null
  readonly tokensOut?: number | null
  readonly createdAt?: number
  /**
   * The parent to attach under. Omit it to extend the session's current active
   * branch (the ordinary case); pass a specific id to fork a sibling (edit or
   * regenerate); pass null to start a new root. Either way the appended message
   * becomes the new active leaf.
   */
  readonly parentId?: string | null
}

export interface UpdateMessage {
  readonly id: string
  readonly content: string
  readonly status: MessageStatus
  readonly tokensIn?: number | null
  readonly tokensOut?: number | null
  readonly updatedAt?: number
}

export interface FinalizeMessage extends Omit<UpdateMessage, 'status'> {
  readonly status: FinalMessageStatus
}

interface MessageRow {
  readonly id: string
  readonly session_id: string
  readonly role: string
  readonly content: string
  readonly status: string
  readonly tool_calls_json: string | null
  readonly tool_result_json: string | null
  readonly tokens_in: number | null
  readonly tokens_out: number | null
  readonly created_at: number
  /**
   * Per-session insert-order counter. Selected so the query shape and row type
   * stay in step with MESSAGE_COLUMNS; it is deliberately not surfaced on the
   * public MessageRecord, because callers order by the list and never need it.
   */
  readonly seq: number
  readonly parent_id: string | null
}

const MESSAGE_COLUMNS = `
  id, session_id, role, content, status, tool_calls_json, tool_result_json,
  tokens_in, tokens_out, created_at, seq, parent_id
`

const isJsonValue = (value: unknown, ancestors = new WeakSet<object>()): value is JsonValue => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object') return false
  if (ancestors.has(value)) return false

  ancestors.add(value)
  const valid = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, ancestors))
    : Object.values(value).every((item) => isJsonValue(item, ancestors))
  ancestors.delete(value)
  return valid
}

const serializeJson = (value: JsonValue | null | undefined, field: string): string | null => {
  if (value === null || value === undefined) return null
  if (!isJsonValue(value)) throw new TypeError(`${field} must be JSON-serializable`)
  return JSON.stringify(value)
}

const parseJson = (value: string | null): JsonValue | null => {
  if (value === null) return null

  try {
    const parsed = JSON.parse(value) as unknown
    return isJsonValue(parsed) ? parsed : null
  } catch {
    return null
  }
}

const isMessageRole = (role: string): role is MessageRole =>
  MESSAGE_ROLES.some((supportedRole) => supportedRole === role)

const assertMessageRole: (role: string) => asserts role is MessageRole = (role) => {
  if (!isMessageRole(role)) throw new TypeError(`Unsupported message role: ${role}`)
}

const isMessageStatus = (status: string): status is MessageStatus =>
  MESSAGE_STATUSES.some((supportedStatus) => supportedStatus === status)

const assertMessageStatus: (status: string) => asserts status is MessageStatus = (status) => {
  if (!isMessageStatus(status)) throw new TypeError(`Unsupported message status: ${status}`)
}

const validateTokenCount = (value: number | null | undefined, field: string): number | null => {
  if (value === null || value === undefined) return null
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer`)
  }
  return value
}

const toMessageRecord = (row: MessageRow): MessageRecord => {
  assertMessageRole(row.role)
  assertMessageStatus(row.status)
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    content: row.content,
    status: row.status,
    toolCalls: parseJson(row.tool_calls_json),
    toolResult: parseJson(row.tool_result_json),
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    createdAt: row.created_at,
    parentId: row.parent_id
  }
}

const ROOT_KEY = '\u0000root'

export class MessagesRepository {
  readonly #database: BetterSqlite3.Database
  readonly #appendStatement: BetterSqlite3.Statement<
    [
      string,
      string,
      MessageRole,
      string,
      MessageStatus,
      string | null,
      string | null,
      number | null,
      number | null,
      number,
      string | null,
      // Bound last for the subquery that reads the session's highest sequence.
      string
    ],
    MessageRow
  >
  readonly #updateStatement: BetterSqlite3.Statement<
    [string, MessageStatus, number, number | null, number, number | null, string],
    MessageRow
  >
  readonly #getStatement: BetterSqlite3.Statement<[string], MessageRow>
  readonly #listStatement: BetterSqlite3.Statement<[string], MessageRow>
  readonly #interruptStreamingStatement: BetterSqlite3.Statement<[]>
  readonly #deleteFromStatement: BetterSqlite3.Statement<[string, string]>
  readonly #touchSessionStatement: BetterSqlite3.Statement<[number, string]>
  readonly #activeLeafStatement: BetterSqlite3.Statement<[string], { leaf_id: string }>
  readonly #setActiveLeafStatement: BetterSqlite3.Statement<[string, string]>
  readonly #appendTransaction: (message: AppendMessage) => MessageRecord
  readonly #updateTransaction: (message: UpdateMessage) => MessageRecord | undefined

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
    this.#appendStatement = database.prepare<
      [
        string,
        string,
        MessageRole,
        string,
        MessageStatus,
        string | null,
        string | null,
        number | null,
        number | null,
        number,
        string | null,
        string
      ],
      MessageRow
    >(`
      INSERT INTO messages (
        id, session_id, role, content, status, tool_calls_json, tool_result_json,
        tokens_in, tokens_out, created_at, parent_id, seq
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        -- Assigned at insert time, not derived at read time: a per-session
        -- counter is the only ordering that survives same-millisecond writes
        -- (a streamed turn writes user, assistant and tool together) and stays
        -- stable across restarts. COALESCE guards the first row.
        COALESCE((SELECT MAX(seq) FROM messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())), 0) + 1
      )
      RETURNING ${MESSAGE_COLUMNS}
    `)
    this.#updateStatement = database.prepare<
      [string, MessageStatus, number, number | null, number, number | null, string],
      MessageRow
    >(`
      UPDATE messages
      SET content = ?,
          status = ?,
          tokens_in = CASE WHEN ? = 1 THEN ? ELSE tokens_in END,
          tokens_out = CASE WHEN ? = 1 THEN ? ELSE tokens_out END
      WHERE id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())
      RETURNING ${MESSAGE_COLUMNS}
    `)
    this.#getStatement = database.prepare<[string], MessageRow>(`
      SELECT ${MESSAGE_COLUMNS}
      FROM messages
      WHERE id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())
    `)
    this.#listStatement = database.prepare<[string], MessageRow>(`
      SELECT ${MESSAGE_COLUMNS}
      FROM messages
      WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())
      -- Chronological, with the insert-time counter as the tiebreak.
      --
      -- The tiebreak is the point. A streamed turn writes the user message,
      -- the assistant message and the tool message inside one millisecond, and
      -- the old tiebreak was the random UUID id, so their order — and therefore
      -- the transcript — was effectively random from run to run. Ordering by
      -- created_at first keeps the historical chronological contract that the
      -- repository tests assert, while seq makes same-millisecond rows stable
      -- and correctly ordered.
      ORDER BY created_at, seq
    `)
    this.#interruptStreamingStatement = database.prepare<[]>(`
      UPDATE messages
      SET status = 'interrupted'
      WHERE status = 'streaming'
    `)
    this.#deleteFromStatement = database.prepare<[string, string]>(`
      DELETE FROM messages
      WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())
        -- Anchored on the target's own insert-time sequence. The previous
        -- "created_at >= ? AND id >= ?" form compared a millisecond against a
        -- random UUID, so which messages it removed depended on UUID luck.
        AND seq >= (SELECT anchor.seq FROM messages AS anchor
                    WHERE anchor.id = ? AND anchor.session_id = messages.session_id)
    `)
    this.#touchSessionStatement = database.prepare<[number, string]>(`
      UPDATE sessions
      SET updated_at = MAX(updated_at, ?)
      WHERE id = ? AND history_owner=sx_history_owner()
    `)
    this.#activeLeafStatement = database.prepare<[string], { leaf_id: string }>(`
      SELECT leaf_id FROM session_active_branch WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=session_active_branch.session_id AND history_owner=sx_history_owner())
    `)
    this.#setActiveLeafStatement = database.prepare<[string, string]>(`
      INSERT INTO session_active_branch (session_id, leaf_id)
      VALUES (?, ?)
      ON CONFLICT(session_id) DO UPDATE SET leaf_id = excluded.leaf_id
    `)
    this.#appendTransaction = database.transaction((message: AppendMessage): MessageRecord => {
      const role: string = message.role
      const status: string = message.status ?? 'completed'
      assertMessageRole(role)
      assertMessageStatus(status)
      const createdAt = message.createdAt ?? Date.now()
      // An omitted parent extends the current active branch; an explicit value
      // (including null for a new root) forks. Threading the default here rather
      // than in every caller keeps the ordinary send path a one-liner.
      const parentId =
        message.parentId !== undefined
          ? message.parentId
          : this.#activeLeafStatement.get(message.sessionId)?.leaf_id ?? null
      const row = this.#appendStatement.get(
        message.id,
        message.sessionId,
        role,
        message.content,
        status,
        serializeJson(message.toolCalls, 'Message tool calls'),
        serializeJson(message.toolResult, 'Message tool result'),
        validateTokenCount(message.tokensIn, 'Message input tokens'),
        validateTokenCount(message.tokensOut, 'Message output tokens'),
        createdAt,
        parentId,
        message.sessionId
      )
      if (row === undefined) throw new Error('Failed to append message')

      // Appending always advances the active leaf: the new message is the tip of
      // the branch the user is currently on.
      this.#setActiveLeafStatement.run(message.sessionId, message.id)
      this.#touchSessionStatement.run(createdAt, message.sessionId)
      return toMessageRecord(row)
    })
    this.#updateTransaction = database.transaction(
      (message: UpdateMessage): MessageRecord | undefined => {
        const status: string = message.status
        assertMessageStatus(status)
        const tokensIn = validateTokenCount(message.tokensIn, 'Message input tokens')
        const tokensOut = validateTokenCount(message.tokensOut, 'Message output tokens')
        const row = this.#updateStatement.get(
          message.content,
          status,
          message.tokensIn === undefined ? 0 : 1,
          tokensIn,
          message.tokensOut === undefined ? 0 : 1,
          tokensOut,
          message.id
        )
        if (row === undefined) return undefined

        this.#touchSessionStatement.run(message.updatedAt ?? Date.now(), row.session_id)
        return toMessageRecord(row)
      }
    )
  }

  append(message: AppendMessage): MessageRecord {
    return this.#appendTransaction(message)
  }

  update(message: UpdateMessage): MessageRecord | undefined {
    return this.#updateTransaction(message)
  }

  finalize(message: FinalizeMessage): MessageRecord | undefined {
    const status: string = message.status
    if (status === 'streaming') {
      throw new TypeError('A finalized message cannot have streaming status')
    }
    return this.#updateTransaction(message)
  }

  get(id: string): MessageRecord | undefined {
    const row = this.#getStatement.get(id)
    return row === undefined ? undefined : toMessageRecord(row)
  }

  /**
   * Every message in the session, in insert order. This is the whole tree, not
   * one branch — used by export, search, and the branch resolver below. Callers
   * that want what the user is looking at want {@link activePath} instead.
   */
  list(sessionId: string): readonly MessageRecord[] {
    return this.#listStatement.all(sessionId).map(toMessageRecord)
  }

  /**
   * The single root-to-leaf path the user is currently viewing, oldest first,
   * with each message's position among its siblings.
   *
   * Resolution is deliberately tolerant: if the stored active leaf is missing
   * (never set, or removed by {@link deleteFrom}) it falls back to the
   * highest-`seq` message, so the transcript never comes back empty just
   * because a pointer dangled. Walking up by `parent_id` is unique — a message
   * has exactly one parent — so the path is unambiguous; a broken link (a
   * parent that no longer exists) simply ends the walk, treating that message
   * as a root.
   */
  activePath(sessionId: string): readonly BranchMessage[] {
    const rows = this.#listStatement.all(sessionId)
    if (rows.length === 0) return []

    const byId = new Map<string, MessageRow>()
    const childrenByParent = new Map<string, MessageRow[]>()
    for (const row of rows) {
      byId.set(row.id, row)
      const key = row.parent_id ?? ROOT_KEY
      const siblings = childrenByParent.get(key)
      if (siblings === undefined) childrenByParent.set(key, [row])
      else siblings.push(row)
    }
    // `rows` is already ordered by (created_at, seq), so each sibling list is in
    // display order and the last row is the highest-seq message overall.

    const storedLeaf = this.#activeLeafStatement.get(sessionId)?.leaf_id
    const newestRow = rows[rows.length - 1]
    let cursor: MessageRow | undefined =
      (storedLeaf !== undefined ? byId.get(storedLeaf) : undefined) ?? newestRow

    const reversed: MessageRow[] = []
    const guard = new Set<string>()
    while (cursor !== undefined && !guard.has(cursor.id)) {
      guard.add(cursor.id)
      reversed.push(cursor)
      cursor = cursor.parent_id === null ? undefined : byId.get(cursor.parent_id)
    }
    reversed.reverse()

    return reversed.map((row) => {
      const siblings = childrenByParent.get(row.parent_id ?? ROOT_KEY) ?? [row]
      const index = siblings.findIndex((candidate) => candidate.id === row.id)
      return {
        ...toMessageRecord(row),
        branchIndex: index < 0 ? 1 : index + 1,
        branchCount: siblings.length
      }
    })
  }

  /**
   * Newest active-branch chunk, returned rootward-to-leafward for display. Older
   * chunks are prepended. Reads at most limit + 1 message payloads, never the
   * entire tree; sibling counts are index-backed aggregates. The cursor anchors
   * the active leaf so a branch switch cannot silently splice two transcripts.
   */
  activePathPage(
    sessionId: string,
    input: ActivePathPageOptions = {}
  ): HistoryPage<BranchMessage, ActivePathCursor> {
    const options = activePathPageOptionsSchema.parse(input)
    const limit = historyPageSize(options.limit)
    return this.#database.transaction((): HistoryPage<BranchMessage, ActivePathCursor> => {
      const storedLeaf = this.#activeLeafStatement.get(sessionId)?.leaf_id
      const storedRow = storedLeaf ? this.#getStatement.get(storedLeaf) : undefined
      const leaf = storedRow?.session_id === sessionId ? storedRow : this.#database
        .prepare<[string], MessageRow>(`
          SELECT ${MESSAGE_COLUMNS} FROM messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner())
          ORDER BY created_at DESC, seq DESC LIMIT 1
        `).get(sessionId)
      const stale = (): never => {
        throw Object.assign(new Error('History changed. Reload this conversation before loading older messages.'), {
          code: 'HISTORY_CURSOR_STALE'
        })
      }
      if (!leaf) {
        if (options.cursor) stale()
        return { items: [], nextCursor: null }
      }
      let row: MessageRow | undefined = leaf
      if (options.cursor) {
        if (options.cursor.leafId !== leaf.id) stale()
        // Validate ancestry using only ids/links (not unbounded message bodies).
        // UNION, not UNION ALL, also terminates on corrupt historical cycles.
        const ancestor = this.#database.prepare<[string, string, string, string], { id: string }>(`
          WITH RECURSIVE path(id, parent_id) AS (
            SELECT id, parent_id FROM messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner()) AND id = ?
            UNION
            SELECT m.id, m.parent_id FROM messages m JOIN path p ON m.id = p.parent_id
            WHERE m.session_id = ?
          ) SELECT id FROM path WHERE id = ? LIMIT 1
        `).get(sessionId, leaf.id, sessionId, options.cursor.beforeId)
        if (!ancestor) stale()
        const before = this.#getStatement.get(options.cursor.beforeId)
        row = before?.parent_id ? this.#getStatement.get(before.parent_id) : undefined
        if (row && before && row.seq >= before.seq) row = undefined
      }
      const newestFirst: MessageRow[] = []
      while (row?.session_id === sessionId && newestFirst.length <= limit) {
        newestFirst.push(row)
        const parent = row.parent_id ? this.#getStatement.get(row.parent_id) : undefined
        // Insert order must decrease along parent links. Never loop or cross sessions
        // if a manually edited/legacy record has an invalid link.
        row = parent && parent.seq < row.seq ? parent : undefined
      }
      const hasMore = newestFirst.length > limit
      const selected = newestFirst.slice(0, limit).reverse()
      const siblings = this.#database.prepare<
        [number, number, string, string, string | null],
        { branch_index: number; branch_count: number }
      >(`
        SELECT COUNT(*) AS branch_count,
          COUNT(CASE WHEN (created_at, seq, id) <= (?, ?, ?) THEN 1 END) AS branch_index
        FROM messages WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id=messages.session_id AND history_owner=sx_history_owner()) AND parent_id IS ?
      `)
      const items = selected.map((message): BranchMessage => {
        const counts = siblings.get(message.created_at, message.seq, message.id, sessionId, message.parent_id)
        return { ...toMessageRecord(message), branchIndex: counts?.branch_index ?? 1, branchCount: counts?.branch_count ?? 1 }
      })
      return {
        items,
        nextCursor: hasMore && items[0] ? { leafId: leaf.id, beforeId: items[0].id } : null
      }
    })()
  }

  /**
   * Points the active branch at the message the user selected, then follows the
   * newest child at each step down to a leaf so the whole path below the chosen
   * point is well defined. Returns false when the message is not in the session.
   */
  selectBranch(sessionId: string, messageId: string): boolean {
    const rows = this.#listStatement.all(sessionId)
    const childrenByParent = new Map<string, MessageRow[]>()
    let target: MessageRow | undefined
    for (const row of rows) {
      if (row.id === messageId) target = row
      const key = row.parent_id ?? ROOT_KEY
      const siblings = childrenByParent.get(key)
      if (siblings === undefined) childrenByParent.set(key, [row])
      else siblings.push(row)
    }
    if (target === undefined) return false

    // Descend by newest child (sibling lists are seq-ordered, so the last entry
    // is newest) until a message with no children — that is the branch's leaf.
    let leaf = target
    const guard = new Set<string>()
    for (;;) {
      if (guard.has(leaf.id)) break
      guard.add(leaf.id)
      const children = childrenByParent.get(leaf.id)
      const newest = children?.[children.length - 1]
      if (newest === undefined) break
      leaf = newest
    }
    this.#setActiveLeafStatement.run(sessionId, leaf.id)
    return true
  }

  /**
   * The id of the sibling immediately before or after `messageId` among the
   * messages sharing its parent, or undefined when there is none (no such
   * message, or already at the end). Siblings are ordered the way the transcript
   * reads, so "next" is the more recently created alternate.
   */
  siblingOf(
    sessionId: string,
    messageId: string,
    direction: 'previous' | 'next'
  ): string | undefined {
    const rows = this.#listStatement.all(sessionId)
    const target = rows.find((row) => row.id === messageId)
    if (target === undefined) return undefined
    const siblings = rows.filter((row) => row.parent_id === target.parent_id)
    const index = siblings.findIndex((row) => row.id === messageId)
    if (index < 0) return undefined
    const next = direction === 'next' ? index + 1 : index - 1
    return siblings[next]?.id
  }

  /**
   * Points the active branch directly at a chosen leaf id (no descent). Used
   * before forking a sibling: setting the leaf to the fork's intended parent
   * makes the next {@link append} attach there and become the new active tip.
   */
  setActiveLeaf(sessionId: string, leafId: string): void {
    this.#setActiveLeafStatement.run(sessionId, leafId)
  }

  /**
   * Removes a message and every message that follows it in the session.
   *
   * `createdAt` is retained in the signature for API compatibility with the
   * existing caller, but ordering no longer uses it: the deletion is anchored
   * on the target row's own `seq`, which is exact. The previous form compared
   * against a timestamp and then a random UUID, so which messages survived
   * depended on UUID luck whenever two shared a millisecond.
   */
  deleteFrom(sessionId: string, createdAt: number, id: string): number {
    void createdAt
    return this.#deleteFromStatement.run(sessionId, id).changes
  }

  /**
   * Marks every message still flagged as streaming as interrupted. Used on startup so a
   * crash or forced quit never leaves a message pretending to still be generating.
   */
  interruptStreaming(): number {
    return this.#interruptStreamingStatement.run().changes
  }
}
