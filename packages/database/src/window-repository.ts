import type BetterSqlite3 from 'better-sqlite3'

/**
 * Session H — durable native-window records.
 *
 * `open` rows describe windows the next launch should restore. A user-closed
 * window is marked `closed`; quitting the app deliberately leaves rows `open`
 * so a restart (including after a crash) recovers the workspace set. Bounds
 * are stored as JSON and validated again by the window manager.
 */

export interface WindowBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface CodeWindowRow {
  readonly id: string
  readonly workspacePath: string | null
  readonly state: 'open' | 'closed'
  readonly bounds: WindowBounds
  readonly createdAt: number
  readonly updatedAt: number
}

interface RawRow {
  readonly id: string
  readonly workspace_path: string | null
  readonly state: 'open' | 'closed'
  readonly bounds_json: string
  readonly created_at: number
  readonly updated_at: number
}

const finiteInt = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value) ? value : fallback

export const parseWindowBounds = (value: unknown, fallback: WindowBounds): WindowBounds => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fallback
  const record = value as Record<string, unknown>
  const width = finiteInt(record['width'], fallback.width)
  const height = finiteInt(record['height'], fallback.height)
  return {
    x: finiteInt(record['x'], fallback.x),
    y: finiteInt(record['y'], fallback.y),
    width: Math.min(8_000, Math.max(1_104, width)),
    height: Math.min(6_000, Math.max(700, height))
  }
}

const toRow = (row: RawRow): CodeWindowRow => {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(row.bounds_json) as unknown
  } catch {
    parsed = null
  }
  return {
    id: row.id,
    workspacePath: row.workspace_path,
    state: row.state,
    bounds: parseWindowBounds(parsed, { x: 80, y: 60, width: 1_440, height: 900 }),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class WindowRepository {
  readonly #listOpen: BetterSqlite3.Statement<[], RawRow>
  readonly #listRecent: BetterSqlite3.Statement<[number], RawRow>
  readonly #get: BetterSqlite3.Statement<[string], RawRow>
  readonly #findOpenByWorkspace: BetterSqlite3.Statement<[string], RawRow>
  readonly #insert: BetterSqlite3.Statement<[string, string | null, string, number, number]>
  readonly #updateWorkspace: BetterSqlite3.Statement<[string | null, number, string]>
  readonly #updateBounds: BetterSqlite3.Statement<[string, number, string]>
  readonly #markClosed: BetterSqlite3.Statement<[number, string]>
  readonly #delete: BetterSqlite3.Statement<[string]>

  constructor(database: BetterSqlite3.Database) {
    this.#listOpen = database.prepare<[], RawRow>(
      'SELECT * FROM code_windows WHERE state = \'open\' ORDER BY created_at ASC'
    )
    this.#listRecent = database.prepare<[number], RawRow>(
      'SELECT * FROM code_windows ORDER BY updated_at DESC LIMIT ?'
    )
    this.#get = database.prepare<[string], RawRow>('SELECT * FROM code_windows WHERE id = ?')
    this.#findOpenByWorkspace = database.prepare<[string], RawRow>(
      'SELECT * FROM code_windows WHERE state = \'open\' AND workspace_path = ? LIMIT 1'
    )
    this.#insert = database.prepare<[string, string | null, string, number, number]>(`
      INSERT INTO code_windows (id, workspace_path, state, bounds_json, created_at, updated_at)
      VALUES (?, ?, 'open', ?, ?, ?)
    `)
    this.#updateWorkspace = database.prepare<[string | null, number, string]>(
      'UPDATE code_windows SET workspace_path = ?, updated_at = ? WHERE id = ?'
    )
    this.#updateBounds = database.prepare<[string, number, string]>(
      'UPDATE code_windows SET bounds_json = ?, updated_at = ? WHERE id = ?'
    )
    this.#markClosed = database.prepare<[number, string]>(
      'UPDATE code_windows SET state = \'closed\', updated_at = ? WHERE id = ?'
    )
    this.#delete = database.prepare<[string]>('DELETE FROM code_windows WHERE id = ?')
  }

  listOpen(): CodeWindowRow[] {
    return this.#listOpen.all().map(toRow)
  }

  listRecent(limit = 16): CodeWindowRow[] {
    return this.#listRecent.all(limit).map(toRow)
  }

  get(id: string): CodeWindowRow | null {
    const row = this.#get.get(id)
    return row === undefined ? null : toRow(row)
  }

  findOpenByWorkspace(workspacePath: string): CodeWindowRow | null {
    const row = this.#findOpenByWorkspace.get(workspacePath)
    return row === undefined ? null : toRow(row)
  }

  create(input: { id: string; workspacePath: string | null; bounds: WindowBounds; at?: number }): CodeWindowRow {
    const at = input.at ?? Date.now()
    this.#insert.run(input.id, input.workspacePath, JSON.stringify(input.bounds), at, at)
    return this.get(input.id) as CodeWindowRow
  }

  setWorkspace(id: string, workspacePath: string | null, at: number = Date.now()): boolean {
    return this.#updateWorkspace.run(workspacePath, at, id).changes > 0
  }

  setBounds(id: string, bounds: WindowBounds, at: number = Date.now()): boolean {
    return this.#updateBounds.run(JSON.stringify(bounds), at, id).changes > 0
  }

  markClosed(id: string, at: number = Date.now()): boolean {
    return this.#markClosed.run(at, id).changes > 0
  }

  remove(id: string): boolean {
    return this.#delete.run(id).changes > 0
  }
}
