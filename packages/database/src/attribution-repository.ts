import type BetterSqlite3 from 'better-sqlite3'

export const PROMPT_ORIGIN_KINDS = ['manual', 'task', 'tutorial'] as const
export type PromptOriginKind = (typeof PROMPT_ORIGIN_KINDS)[number]

export interface SessionOriginRecord {
  readonly sessionId: string
  readonly kind: PromptOriginKind
  readonly originId: string | null
  readonly createdAt: number
}

export interface RecordSessionOrigin {
  readonly sessionId: string
  readonly kind: PromptOriginKind
  readonly originId?: string | null
  readonly createdAt?: number
}

export interface TutorialCompletionRecord {
  readonly itemId: string
  readonly completedAt: number
}

interface SessionOriginRow {
  readonly session_id: string
  readonly kind: string
  readonly origin_id: string | null
  readonly created_at: number
}

interface TutorialProgressRow {
  readonly item_id: string
  readonly completed_at: number
}

interface CountRow {
  readonly count: number
}

const isPromptOriginKind = (kind: string): kind is PromptOriginKind =>
  PROMPT_ORIGIN_KINDS.some((supported) => supported === kind)

const toSessionOrigin = (row: SessionOriginRow): SessionOriginRecord => {
  if (!isPromptOriginKind(row.kind)) throw new TypeError(`Unsupported prompt origin: ${row.kind}`)
  return {
    sessionId: row.session_id,
    kind: row.kind,
    originId: row.origin_id,
    createdAt: row.created_at
  }
}

/**
 * Records which task or tutorial prompt a conversation came from, and which tutorial items the
 * user has actually finished. Attribution is local-only bookkeeping; nothing is sent anywhere.
 */
export class AttributionRepository {
  readonly #recordStatement: BetterSqlite3.Statement<
    [string, PromptOriginKind, string | null, number],
    SessionOriginRow
  >
  readonly #getStatement: BetterSqlite3.Statement<[string], SessionOriginRow>
  readonly #listCompletionsStatement: BetterSqlite3.Statement<[], TutorialProgressRow>
  readonly #completeStatement: BetterSqlite3.Statement<[string, number]>
  readonly #clearCompletionStatement: BetterSqlite3.Statement<[string]>
  readonly #usageStatement: BetterSqlite3.Statement<[string], CountRow>

  constructor(database: BetterSqlite3.Database) {
    this.#recordStatement = database.prepare<
      [string, PromptOriginKind, string | null, number],
      SessionOriginRow
    >(`
      INSERT INTO session_origins (session_id, kind, origin_id, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        kind = excluded.kind,
        origin_id = excluded.origin_id
      RETURNING session_id, kind, origin_id, created_at
    `)
    this.#getStatement = database.prepare<[string], SessionOriginRow>(`
      SELECT session_id, kind, origin_id, created_at
      FROM session_origins
      WHERE session_id = ?
    `)
    this.#listCompletionsStatement = database.prepare<[], TutorialProgressRow>(`
      SELECT item_id, completed_at FROM tutorial_progress ORDER BY completed_at, item_id
    `)
    this.#completeStatement = database.prepare<[string, number]>(`
      INSERT INTO tutorial_progress (item_id, completed_at)
      VALUES (?, ?)
      ON CONFLICT(item_id) DO NOTHING
    `)
    this.#clearCompletionStatement = database.prepare<[string]>(`
      DELETE FROM tutorial_progress WHERE item_id = ?
    `)
    this.#usageStatement = database.prepare<[string], CountRow>(`
      SELECT COUNT(*) AS count FROM session_origins WHERE origin_id = ?
    `)
  }

  recordSessionOrigin(origin: RecordSessionOrigin): SessionOriginRecord {
    const row = this.#recordStatement.get(
      origin.sessionId,
      origin.kind,
      origin.originId ?? null,
      origin.createdAt ?? Date.now()
    )
    if (row === undefined) throw new Error('Failed to record the session origin')
    return toSessionOrigin(row)
  }

  getSessionOrigin(sessionId: string): SessionOriginRecord | undefined {
    const row = this.#getStatement.get(sessionId)
    return row === undefined ? undefined : toSessionOrigin(row)
  }

  listTutorialCompletions(): readonly TutorialCompletionRecord[] {
    return this.#listCompletionsStatement
      .all()
      .map((row) => ({ itemId: row.item_id, completedAt: row.completed_at }))
  }

  /** Completion is idempotent: the first completion time is kept. */
  setTutorialCompletion(itemId: string, completedAt: number | null): void {
    if (completedAt === null) this.#clearCompletionStatement.run(itemId)
    else this.#completeStatement.run(itemId, completedAt)
  }

  countOriginUsage(originId: string): number {
    return this.#usageStatement.get(originId)?.count ?? 0
  }
}
