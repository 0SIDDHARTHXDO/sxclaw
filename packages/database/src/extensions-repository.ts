import type BetterSqlite3 from 'better-sqlite3'

/**
 * A25 §25 / E23 — the installed-extension registry.
 *
 * Tier 2 packages contribute declaratively (languages, snippets, themes, grammars);
 * Tier 1 packages opt in through the manifest and are started only in the sandboxed
 * host after the user approves their permissions. The row is the durable truth:
 * enable/disable/uninstall survive restart, and the activation payload is derived
 * from the stored manifest rather than re-reading files on every renderer mount.
 */

export type ExtensionSource = 'vsix' | 'open-vsx'
export type ExtensionCompatibility = 'compatible' | 'partial'

export interface ExtensionRecord {
  readonly id: string
  readonly version: string
  readonly source: ExtensionSource
  readonly enabled: boolean
  readonly approvedPermissionsJson: string
  readonly installedAt: number
  readonly displayName: string | null
  readonly description: string | null
  readonly path: string
  readonly manifestJson: string
  readonly compatibility: ExtensionCompatibility
  readonly contributionsJson: string
}

export interface UpsertExtension {
  readonly id: string
  readonly version: string
  readonly source: ExtensionSource
  readonly enabled: boolean
  readonly approvedPermissionsJson: string
  readonly installedAt: number
  readonly displayName: string | null
  readonly description: string | null
  readonly path: string
  readonly manifestJson: string
  readonly compatibility: ExtensionCompatibility
  readonly contributionsJson: string
}

interface ExtensionRow {
  readonly id: string
  readonly version: string
  readonly source: ExtensionSource
  readonly enabled: number
  readonly approved_permissions_json: string
  readonly installed_at: number
  readonly display_name: string | null
  readonly description: string | null
  readonly path: string
  readonly manifest_json: string
  readonly compatibility: ExtensionCompatibility
  readonly contributions_json: string
}

const toRecord = (row: ExtensionRow): ExtensionRecord => ({
  id: row.id,
  version: row.version,
  source: row.source,
  enabled: row.enabled === 1,
  approvedPermissionsJson: row.approved_permissions_json,
  installedAt: row.installed_at,
  displayName: row.display_name,
  description: row.description,
  path: row.path,
  manifestJson: row.manifest_json,
  compatibility: row.compatibility,
  contributionsJson: row.contributions_json
})

export class ExtensionsRepository {
  readonly #listStatement: BetterSqlite3.Statement<[], ExtensionRow>
  readonly #getStatement: BetterSqlite3.Statement<[string], ExtensionRow>
  readonly #upsertStatement: BetterSqlite3.Statement<[string, string, ExtensionSource, number, string, number, string | null, string | null, string, string, ExtensionCompatibility, string]>
  readonly #enabledStatement: BetterSqlite3.Statement<[number, string]>
  readonly #permissionsStatement: BetterSqlite3.Statement<[string, string]>
  readonly #removeStatement: BetterSqlite3.Statement<[string]>

  constructor(database: BetterSqlite3.Database) {
    this.#listStatement = database.prepare<[], ExtensionRow>(
      'SELECT * FROM extensions ORDER BY installed_at DESC, id ASC'
    )
    this.#getStatement = database.prepare<[string], ExtensionRow>(
      'SELECT * FROM extensions WHERE id = ?'
    )
    this.#upsertStatement = database.prepare<[string, string, ExtensionSource, number, string, number, string | null, string | null, string, string, ExtensionCompatibility, string]>(`
      INSERT INTO extensions (
        id, version, source, enabled, approved_permissions_json, installed_at,
        display_name, description, path, manifest_json, compatibility, contributions_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        source = excluded.source,
        enabled = excluded.enabled,
        approved_permissions_json = excluded.approved_permissions_json,
        installed_at = excluded.installed_at,
        display_name = excluded.display_name,
        description = excluded.description,
        path = excluded.path,
        manifest_json = excluded.manifest_json,
        compatibility = excluded.compatibility,
        contributions_json = excluded.contributions_json
    `)
    this.#enabledStatement = database.prepare<[number, string]>(
      'UPDATE extensions SET enabled = ? WHERE id = ?'
    )
    this.#permissionsStatement = database.prepare<[string, string]>(
      'UPDATE extensions SET approved_permissions_json = ? WHERE id = ?'
    )
    this.#removeStatement = database.prepare<[string]>(
      'DELETE FROM extensions WHERE id = ?'
    )
  }

  list(): ExtensionRecord[] {
    return this.#listStatement.all().map(toRecord)
  }

  get(id: string): ExtensionRecord | undefined {
    const row = this.#getStatement.get(id)
    return row === undefined ? undefined : toRecord(row)
  }

  upsert(record: UpsertExtension): void {
    this.#upsertStatement.run(
      record.id,
      record.version,
      record.source,
      record.enabled ? 1 : 0,
      record.approvedPermissionsJson,
      record.installedAt,
      record.displayName,
      record.description,
      record.path,
      record.manifestJson,
      record.compatibility,
      record.contributionsJson
    )
  }

  setEnabled(id: string, enabled: boolean): boolean {
    return this.#enabledStatement.run(enabled ? 1 : 0, id).changes > 0
  }

  /** Persist the user's explicit permission grant for a Tier 1 package. */
  setApprovedPermissions(id: string, approvedPermissionsJson: string): boolean {
    return this.#permissionsStatement.run(approvedPermissionsJson, id).changes > 0
  }

  remove(id: string): boolean {
    return this.#removeStatement.run(id).changes > 0
  }
}
