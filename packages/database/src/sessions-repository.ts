import type BetterSqlite3 from 'better-sqlite3'
import {
  historyPageSize,
  historySearchPattern,
  sessionsPageInputSchema,
  type HistoryPage,
  type SessionsPageInput
} from '../../shared-contracts/src/history-pagination'

export interface SessionRecord {
  readonly id: string
  readonly title: string | null
  readonly createdAt: number
  readonly updatedAt: number
  readonly modelOverride: string | null
  readonly workspacePath: string | null
  readonly archived: boolean
}

export interface CreateSession {
  readonly id: string
  readonly title?: string | null
  readonly createdAt?: number
  readonly updatedAt?: number
  readonly modelOverride?: string | null
  readonly workspacePath?: string | null
  readonly archived?: boolean
}

export interface ListSessionsOptions {
  readonly archived?: boolean
}

interface SessionRow {
  readonly id: string
  readonly title: string | null
  readonly created_at: number
  readonly updated_at: number
  readonly model_override: string | null
  readonly workspace_path: string | null
  readonly archived: number
}

const SESSION_COLUMNS = `
  id, title, created_at, updated_at, model_override, workspace_path, archived
`

const toSessionRecord = (row: SessionRow): SessionRecord => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  modelOverride: row.model_override,
  workspacePath: row.workspace_path,
  archived: row.archived !== 0
})

export class SessionsRepository {
  readonly #database: BetterSqlite3.Database
  readonly #listStatement: BetterSqlite3.Statement<[], SessionRow>
  readonly #listByArchivedStatement: BetterSqlite3.Statement<[number], SessionRow>
  readonly #getStatement: BetterSqlite3.Statement<[string], SessionRow>
  readonly #createStatement: BetterSqlite3.Statement<
    [string, string | null, number, number, string | null, string | null, number],
    SessionRow
  >
  readonly #renameStatement: BetterSqlite3.Statement<[string | null, string], SessionRow>
  readonly #archiveStatement: BetterSqlite3.Statement<[number, string], SessionRow>
  readonly #updateTimestampStatement: BetterSqlite3.Statement<[number, string], SessionRow>
  readonly #deleteStatement: BetterSqlite3.Statement<[string], { readonly id: string }>

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
    this.#listStatement = database.prepare<[], SessionRow>(`
      SELECT ${SESSION_COLUMNS}
      FROM sessions WHERE history_owner=sx_history_owner()
      ORDER BY created_at, id
    `)
    this.#listByArchivedStatement = database.prepare<[number], SessionRow>(`
      SELECT ${SESSION_COLUMNS}
      FROM sessions
      WHERE history_owner=sx_history_owner() AND archived = ?
      ORDER BY created_at, id
    `)
    this.#getStatement = database.prepare<[string], SessionRow>(`
      SELECT ${SESSION_COLUMNS}
      FROM sessions
      WHERE history_owner=sx_history_owner() AND id = ?
    `)
    this.#createStatement = database.prepare<
      [string, string | null, number, number, string | null, string | null, number],
      SessionRow
    >(`
      INSERT INTO sessions (
        id, title, created_at, updated_at, model_override, workspace_path, archived, history_owner
      ) VALUES (?, ?, ?, ?, ?, ?, ?, sx_history_owner())
      RETURNING ${SESSION_COLUMNS}
    `)
    this.#renameStatement = database.prepare<[string | null, string], SessionRow>(`
      UPDATE sessions
      SET title = ?
      WHERE history_owner=sx_history_owner() AND id = ?
      RETURNING ${SESSION_COLUMNS}
    `)
    this.#archiveStatement = database.prepare<[number, string], SessionRow>(`
      UPDATE sessions
      SET archived = ?
      WHERE history_owner=sx_history_owner() AND id = ?
      RETURNING ${SESSION_COLUMNS}
    `)
    this.#updateTimestampStatement = database.prepare<[number, string], SessionRow>(`
      UPDATE sessions
      SET updated_at = ?
      WHERE history_owner=sx_history_owner() AND id = ?
      RETURNING ${SESSION_COLUMNS}
    `)
    this.#deleteStatement = database.prepare<[string], { readonly id: string }>(`
      DELETE FROM sessions
      WHERE history_owner=sx_history_owner() AND id = ?
      RETURNING id
    `)
  }

  create(session: CreateSession): SessionRecord {
    const createdAt = session.createdAt ?? Date.now()
    const row = this.#createStatement.get(
      session.id,
      session.title ?? null,
      createdAt,
      session.updatedAt ?? createdAt,
      session.modelOverride ?? null,
      session.workspacePath ?? null,
      session.archived === true ? 1 : 0
    )

    if (row === undefined) throw new Error('Failed to create session')
    return toSessionRecord(row)
  }

  list(options: ListSessionsOptions = {}): readonly SessionRecord[] {
    const rows =
      options.archived === undefined
        ? this.#listStatement.all()
        : this.#listByArchivedStatement.all(options.archived ? 1 : 0)
    return rows.map(toSessionRecord)
  }

  /**
   * Bounded, most-recently-active first. The id tiebreak is part of both ORDER BY
   * and the exclusive cursor predicate, so tied timestamps cannot skip rows.
   * This is a live list, not a snapshot: refresh page one after mutations.
   */
  listPage(input: SessionsPageInput = {}): HistoryPage<SessionRecord> {
    const options = sessionsPageInputSchema.parse(input)
    const limit = historyPageSize(options.limit)
    const where: string[] = ['history_owner=sx_history_owner()']
    const parameters: (string | number)[] = []
    if (options.archived !== undefined) {
      where.push('archived = ?')
      parameters.push(options.archived ? 1 : 0)
    }
    if (options.query) {
      where.push("COALESCE(title, '') LIKE ? ESCAPE '\\'")
      parameters.push(historySearchPattern(options.query))
    }
    if (options.cursor) {
      where.push('(updated_at, id) < (?, ?)')
      parameters.push(options.cursor.updatedAt, options.cursor.id)
    }
    const rows = this.#database.prepare<(string | number)[], SessionRow>(`
      SELECT ${SESSION_COLUMNS} FROM sessions
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY updated_at DESC, id DESC LIMIT ?
    `).all(...parameters, limit + 1)
    const items = rows.slice(0, limit).map(toSessionRecord)
    const last = items[items.length - 1]
    return {
      items,
      nextCursor: rows.length > limit && last ? { updatedAt: last.updatedAt, id: last.id } : null
    }
  }

  get(id: string): SessionRecord | undefined {
    const row = this.#getStatement.get(id)
    return row === undefined ? undefined : toSessionRecord(row)
  }

  rename(id: string, title: string | null): SessionRecord | undefined {
    const row = this.#renameStatement.get(title, id)
    return row === undefined ? undefined : toSessionRecord(row)
  }

  archive(id: string, archived = true): SessionRecord | undefined {
    const row = this.#archiveStatement.get(archived ? 1 : 0, id)
    return row === undefined ? undefined : toSessionRecord(row)
  }

  updateTimestamp(id: string, updatedAt = Date.now()): SessionRecord | undefined {
    const row = this.#updateTimestampStatement.get(updatedAt, id)
    return row === undefined ? undefined : toSessionRecord(row)
  }

  delete(id: string): boolean {
    return this.#deleteStatement.get(id) !== undefined
  }
}
