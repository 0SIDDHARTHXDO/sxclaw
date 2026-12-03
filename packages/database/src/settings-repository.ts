import type BetterSqlite3 from 'better-sqlite3'

export interface SettingsSchema<T> {
  parse(value: unknown): T
}

interface SettingRow {
  readonly value_json: string
}

export class SettingsRepository {
  readonly #getStatement: BetterSqlite3.Statement<[string], SettingRow>
  readonly #setStatement: BetterSqlite3.Statement<[string, string]>

  constructor(database: BetterSqlite3.Database) {
    this.#getStatement = database.prepare<[string], SettingRow>(
      'SELECT value_json FROM settings WHERE key = ?'
    )
    this.#setStatement = database.prepare<[string, string]>(`
      INSERT INTO settings (key, value_json)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `)
  }

  get<T>(key: string, schema: SettingsSchema<T>): T | undefined {
    const row = this.#getStatement.get(key)
    if (row === undefined) return undefined

    return schema.parse(JSON.parse(row.value_json) as unknown)
  }

  set(key: string, value: unknown): void {
    const serialized = JSON.stringify(value)
    if (serialized === undefined) {
      throw new TypeError('Setting values must be JSON-serializable')
    }

    this.#setStatement.run(key, serialized)
  }
}
