/**
 * Code IDE persistence (PRDIDE §11.5).
 *
 * One repository owns both Code tables. Rows out and layouts in are plain
 * data — path validation lives in the service layer (main process), and the
 * layout JSON is validated against `codeUiStateSchema` by the caller before
 * it is ever written here. This repository's contract is narrower: it never
 * throws on a missing row, and it never invents a record that was not saved.
 */

import { randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'

export interface CodeWorkspaceRow {
  readonly id: string
  readonly rootPath: string
  readonly name: string
  readonly permissionLevel: 'read-only' | 'propose' | 'edit' | 'execute'
  readonly openedAt: number
  readonly lastOpenedAt: number
}

interface CodeWorkspaceDbRow {
  readonly id: string
  readonly root_path: string
  readonly name: string
  readonly permission_level: 'read-only' | 'propose' | 'edit' | 'execute'
  readonly opened_at: number
  readonly last_opened_at: number
}

interface UiStateRow {
  readonly layout_json: string
}

interface MapCacheRow {
  readonly map_cache_json: string | null
  readonly map_cache_at: number | null
}

const toRow = (row: CodeWorkspaceDbRow): CodeWorkspaceRow => ({
  id: row.id,
  rootPath: row.root_path,
  name: row.name,
  permissionLevel: row.permission_level,
  openedAt: row.opened_at,
  lastOpenedAt: row.last_opened_at
})

export class CodeRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  /**
   * Records that a folder was opened, creating the recent on first sight and
   * bumping `last_opened_at` on every open. Returns the row as stored.
   */
  upsertOpened(rootPath: string, name: string, at: number = Date.now()): CodeWorkspaceRow {
    const existing = this.getByPath(rootPath)
    if (existing !== null) {
      this.#database
        .prepare<[string, number, string]>('UPDATE code_workspaces SET name = ?, last_opened_at = ? WHERE id = ?')
        .run(name, at, existing.id)
      return { ...existing, name, lastOpenedAt: at }
    }
    const row: CodeWorkspaceRow = {
      id: randomUUID(),
      rootPath,
      name,
      permissionLevel: 'propose',
      openedAt: at,
      lastOpenedAt: at
    }
    this.#database
      .prepare<[string, string, string, string, number, number]>(`
        INSERT INTO code_workspaces (id, root_path, name, permission_level, opened_at, last_opened_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(row.id, row.rootPath, row.name, row.permissionLevel, row.openedAt, row.lastOpenedAt)
    return row
  }

  listRecent(limit = 20): readonly CodeWorkspaceRow[] {
    return this.#database
      .prepare<[number], CodeWorkspaceDbRow>(`
        SELECT id, root_path, name, permission_level, opened_at, last_opened_at
        FROM code_workspaces
        ORDER BY last_opened_at DESC
        LIMIT ?
      `)
      .all(limit)
      .map(toRow)
  }

  getByPath(rootPath: string): CodeWorkspaceRow | null {
    const row = this.#database
      .prepare<[string], CodeWorkspaceDbRow>(`
        SELECT id, root_path, name, permission_level, opened_at, last_opened_at
        FROM code_workspaces WHERE root_path = ?
      `)
      .get(rootPath)
    return row === undefined ? null : toRow(row)
  }

  remove(id: string): void {
    this.#database.prepare<[string]>('DELETE FROM code_workspaces WHERE id = ?').run(id)
  }

  /**
   * Sets the per-workspace permission level (PRDIDE §7.4), keyed by root path
   * so it applies to whichever recents row holds that folder. Elevation is an
   * explicit user act; this is the only write that changes it. Returns true
   * when a row was updated.
   */
  setPermissionLevel(rootPath: string, level: CodeWorkspaceRow['permissionLevel']): boolean {
    const result = this.#database
      .prepare<[string, string]>('UPDATE code_workspaces SET permission_level = ? WHERE root_path = ?')
      .run(level, rootPath)
    return result.changes > 0
  }

  /** Raw layout JSON for a workspace, or null when none was ever saved. */
  getUiState(workspaceId: string): string | null {
    const row = this.#database
      .prepare<[string], UiStateRow>('SELECT layout_json FROM code_ui_state WHERE workspace_id = ?')
      .get(workspaceId)
    return row?.layout_json ?? null
  }

  setUiState(workspaceId: string, layoutJson: string, at: number = Date.now()): void {
    this.#database
      .prepare<[string, string, number]>(`
        INSERT INTO code_ui_state (workspace_id, layout_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(workspace_id) DO UPDATE SET layout_json = excluded.layout_json, updated_at = excluded.updated_at
      `)
      .run(workspaceId, layoutJson, at)
  }

  /**
   * The cached repository map JSON for a workspace path, or null when none was
   * built. Returned with its build time so the caller can decide staleness;
   * the row is looked up by path because the map belongs to a folder, not to a
   * recents id that a user can delete.
   */
  getMapCache(rootPath: string): { json: string; at: number } | null {
    const row = this.#database
      .prepare<[string], MapCacheRow>('SELECT map_cache_json, map_cache_at FROM code_workspaces WHERE root_path = ?')
      .get(rootPath)
    if (row === undefined || row.map_cache_json === null || row.map_cache_at === null) return null
    return { json: row.map_cache_json, at: row.map_cache_at }
  }

  setMapCache(rootPath: string, json: string, at: number = Date.now()): void {
    this.#database
      .prepare<[string, number, string]>('UPDATE code_workspaces SET map_cache_json = ?, map_cache_at = ? WHERE root_path = ?')
      .run(json, at, rootPath)
  }

  clearMapCache(rootPath: string): void {
    this.#database
      .prepare<[string]>('UPDATE code_workspaces SET map_cache_json = NULL, map_cache_at = NULL WHERE root_path = ?')
      .run(rootPath)
  }
}
