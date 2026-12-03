import type BetterSqlite3 from 'better-sqlite3'

/**
 * Session M — extension-owned JSON state and the secret-reference index.
 *
 * State is scoped by (extension, 'global'|'workspace', workspace_id). The scope is
 * part of the primary key, so a workspace row can never be read as global state.
 * The secret index stores only deterministic secret REFERENCE names; values remain
 * in the encrypted secret store.
 */

export type ExtensionStateScope = 'global' | 'workspace'

export interface ExtensionStateRow {
  readonly extensionId: string
  readonly scope: ExtensionStateScope
  readonly workspaceId: string
  readonly key: string
  readonly valueJson: string
  readonly updatedAt: number
}

interface RawStateRow {
  readonly extension_id: string
  readonly scope: ExtensionStateScope
  readonly workspace_id: string
  readonly key: string
  readonly value_json: string
  readonly updated_at: number
}

interface RawSecretRow {
  readonly secret_key: string
}

const toState = (row: RawStateRow): ExtensionStateRow => ({
  extensionId: row.extension_id,
  scope: row.scope,
  workspaceId: row.workspace_id,
  key: row.key,
  valueJson: row.value_json,
  updatedAt: row.updated_at
})

export class ExtensionRuntimeStateRepository {
  readonly #listState: BetterSqlite3.Statement<[string, string, string], RawStateRow>
  readonly #getState: BetterSqlite3.Statement<[string, string, string, string], RawStateRow>
  readonly #upsertState: BetterSqlite3.Statement<[string, string, string, string, string, number]>
  readonly #removeState: BetterSqlite3.Statement<[string, string, string, string]>
  readonly #removeAllState: BetterSqlite3.Statement<[string]>
  readonly #listSecrets: BetterSqlite3.Statement<[string], RawSecretRow>
  readonly #upsertSecret: BetterSqlite3.Statement<[string, string, number]>
  readonly #removeSecret: BetterSqlite3.Statement<[string, string]>
  readonly #removeAllSecrets: BetterSqlite3.Statement<[string]>

  constructor(database: BetterSqlite3.Database) {
    this.#listState = database.prepare<[string, string, string], RawStateRow>(
      'SELECT * FROM extension_state WHERE extension_id = ? AND scope = ? AND workspace_id = ? ORDER BY key ASC'
    )
    this.#getState = database.prepare<[string, string, string, string], RawStateRow>(
      'SELECT * FROM extension_state WHERE extension_id = ? AND scope = ? AND workspace_id = ? AND key = ?'
    )
    this.#upsertState = database.prepare<[string, string, string, string, string, number]>(`
      INSERT INTO extension_state (extension_id, scope, workspace_id, key, value_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(extension_id, scope, workspace_id, key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `)
    this.#removeState = database.prepare<[string, string, string, string]>(
      'DELETE FROM extension_state WHERE extension_id = ? AND scope = ? AND workspace_id = ? AND key = ?'
    )
    this.#removeAllState = database.prepare<[string]>(
      'DELETE FROM extension_state WHERE extension_id = ?'
    )
    this.#listSecrets = database.prepare<[string], RawSecretRow>(
      'SELECT secret_key FROM extension_secret_index WHERE extension_id = ? ORDER BY secret_key ASC'
    )
    this.#upsertSecret = database.prepare<[string, string, number]>(`
      INSERT INTO extension_secret_index (extension_id, secret_key, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(extension_id, secret_key) DO UPDATE SET updated_at = excluded.updated_at
    `)
    this.#removeSecret = database.prepare<[string, string]>(
      'DELETE FROM extension_secret_index WHERE extension_id = ? AND secret_key = ?'
    )
    this.#removeAllSecrets = database.prepare<[string]>(
      'DELETE FROM extension_secret_index WHERE extension_id = ?'
    )
  }

  listState(extensionId: string, scope: ExtensionStateScope, workspaceId: string): ExtensionStateRow[] {
    return this.#listState.all(extensionId, scope, workspaceId).map(toState)
  }

  getState(extensionId: string, scope: ExtensionStateScope, workspaceId: string, key: string): ExtensionStateRow | undefined {
    const row = this.#getState.get(extensionId, scope, workspaceId, key)
    return row === undefined ? undefined : toState(row)
  }

  setState(extensionId: string, scope: ExtensionStateScope, workspaceId: string, key: string, valueJson: string, updatedAt: number): void {
    this.#upsertState.run(extensionId, scope, workspaceId, key, valueJson, updatedAt)
  }

  removeState(extensionId: string, scope: ExtensionStateScope, workspaceId: string, key: string): void {
    this.#removeState.run(extensionId, scope, workspaceId, key)
  }

  removeAllState(extensionId: string): void {
    this.#removeAllState.run(extensionId)
  }

  secretKeys(extensionId: string): string[] {
    return this.#listSecrets.all(extensionId).map((row) => row.secret_key)
  }

  addSecretKey(extensionId: string, secretKey: string, updatedAt: number): void {
    this.#upsertSecret.run(extensionId, secretKey, updatedAt)
  }

  removeSecretKey(extensionId: string, secretKey: string): void {
    this.#removeSecret.run(extensionId, secretKey)
  }

  removeAllSecretKeys(extensionId: string): void {
    this.#removeAllSecrets.run(extensionId)
  }
}
