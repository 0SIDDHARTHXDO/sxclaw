import type BetterSqlite3 from 'better-sqlite3'

/** Session M — authentication session metadata; tokens never enter this table. */
export interface ExtensionAuthSessionRow {
  readonly sessionId: string
  readonly extensionId: string
  readonly providerId: string
  readonly accountId: string
  readonly accountLabel: string
  readonly scopesJson: string
  readonly tokenRef: string
  readonly expiresAt: number | null
  readonly createdAt: number
}

interface RawRow {
  readonly session_id: string
  readonly extension_id: string
  readonly provider_id: string
  readonly account_id: string
  readonly account_label: string
  readonly scopes_json: string
  readonly token_ref: string
  readonly expires_at: number | null
  readonly created_at: number
}

const toRow = (row: RawRow): ExtensionAuthSessionRow => ({
  sessionId: row.session_id,
  extensionId: row.extension_id,
  providerId: row.provider_id,
  accountId: row.account_id,
  accountLabel: row.account_label,
  scopesJson: row.scopes_json,
  tokenRef: row.token_ref,
  expiresAt: row.expires_at,
  createdAt: row.created_at
})

export class ExtensionAuthRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  list(extensionId: string, providerId: string): readonly ExtensionAuthSessionRow[] {
    return this.#database
      .prepare<[string, string], RawRow>(
        'SELECT * FROM extension_auth_sessions WHERE extension_id = ? AND provider_id = ? ORDER BY created_at ASC'
      )
      .all(extensionId, providerId)
      .map(toRow)
  }

  get(sessionId: string): ExtensionAuthSessionRow | undefined {
    const row = this.#database
      .prepare<[string], RawRow>('SELECT * FROM extension_auth_sessions WHERE session_id = ?')
      .get(sessionId)
    return row === undefined ? undefined : toRow(row)
  }

  upsert(row: ExtensionAuthSessionRow): void {
    this.#database
      .prepare<[string, string, string, string, string, string, string, number | null, number]>(`
        INSERT INTO extension_auth_sessions (
          session_id, extension_id, provider_id, account_id, account_label,
          scopes_json, token_ref, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(extension_id, provider_id, account_id) DO UPDATE SET
          session_id = excluded.session_id,
          account_label = excluded.account_label,
          scopes_json = excluded.scopes_json,
          token_ref = excluded.token_ref,
          expires_at = excluded.expires_at,
          created_at = excluded.created_at
      `)
      .run(
        row.sessionId,
        row.extensionId,
        row.providerId,
        row.accountId,
        row.accountLabel,
        row.scopesJson,
        row.tokenRef,
        row.expiresAt,
        row.createdAt
      )
  }

  remove(sessionId: string): boolean {
    const result = this.#database.prepare<[string]>('DELETE FROM extension_auth_sessions WHERE session_id = ?').run(sessionId)
    return result.changes > 0
  }

  removeAll(extensionId: string): readonly string[] {
    const rows = this.#database
      .prepare<[string], { token_ref: string }>('SELECT token_ref FROM extension_auth_sessions WHERE extension_id = ?')
      .all(extensionId)
    this.#database.prepare<[string]>('DELETE FROM extension_auth_sessions WHERE extension_id = ?').run(extensionId)
    return rows.map((row) => row.token_ref)
  }
}
