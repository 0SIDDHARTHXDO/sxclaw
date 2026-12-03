import type BetterSqlite3 from 'better-sqlite3'

/**
 * Session F — scoped extension configuration overrides.
 *
 * The package manifest declares defaults. The user can override a declared key at
 * user level (`workspace_id = ''`) or per CODE workspace. Only keys the package
 * declares are ever written; the service validates type, enum and range before
 * calling this repository, so a package cannot smuggle arbitrary settings or
 * untyped values into storage.
 */

export interface ExtensionConfigurationRow {
  readonly extensionId: string
  readonly key: string
  readonly workspaceId: string
  readonly valueJson: string
  readonly updatedAt: number
}

interface RawRow {
  readonly extension_id: string
  readonly key: string
  readonly workspace_id: string
  readonly value_json: string
  readonly updated_at: number
}

const toRow = (row: RawRow): ExtensionConfigurationRow => ({
  extensionId: row.extension_id,
  key: row.key,
  workspaceId: row.workspace_id,
  valueJson: row.value_json,
  updatedAt: row.updated_at
})

export class ExtensionConfigurationRepository {
  readonly #listStatement: BetterSqlite3.Statement<[string], RawRow>
  readonly #upsertStatement: BetterSqlite3.Statement<[string, string, string, string, number]>
  readonly #removeStatement: BetterSqlite3.Statement<[string, string, string]>
  readonly #removeAllStatement: BetterSqlite3.Statement<[string]>

  constructor(database: BetterSqlite3.Database) {
    this.#listStatement = database.prepare<[string], RawRow>(
      'SELECT * FROM extension_configuration WHERE extension_id = ? ORDER BY key ASC, workspace_id ASC'
    )
    this.#upsertStatement = database.prepare<[string, string, string, string, number]>(`
      INSERT INTO extension_configuration (extension_id, key, workspace_id, value_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(extension_id, key, workspace_id) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `)
    this.#removeStatement = database.prepare<[string, string, string]>(
      'DELETE FROM extension_configuration WHERE extension_id = ? AND key = ? AND workspace_id = ?'
    )
    this.#removeAllStatement = database.prepare<[string]>(
      'DELETE FROM extension_configuration WHERE extension_id = ?'
    )
  }

  listForExtension(extensionId: string): ExtensionConfigurationRow[] {
    return this.#listStatement.all(extensionId).map(toRow)
  }

  set(extensionId: string, key: string, workspaceId: string, valueJson: string, updatedAt: number): void {
    this.#upsertStatement.run(extensionId, key, workspaceId, valueJson, updatedAt)
  }

  remove(extensionId: string, key: string, workspaceId: string): void {
    this.#removeStatement.run(extensionId, key, workspaceId)
  }

  removeAll(extensionId: string): void {
    this.#removeAllStatement.run(extensionId)
  }
}
