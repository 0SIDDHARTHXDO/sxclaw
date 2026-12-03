/**
 * Structured patch persistence (PRDIDE §7.3, §11.5, PHASE 10; Session G).
 *
 * A proposed patch is stored before it is applied so the Changes review
 * surface can list pending work, an accepted patch is one auditable record,
 * and a rejected one leaves a trace. `ops`, `baseHashes` and `fileStatuses`
 * are opaque JSON — their shape is validated against `codePatchSchema` in the
 * service before it reaches this layer; the repository stores and returns them
 * verbatim and never invents a record that was not saved.
 *
 * Session G adds:
 *  - `workspace_path` so a proposal can never be listed/applied from another
 *    project (the service checks it again on every read);
 *  - per-file status JSON for file-level accept/reject;
 *  - pre-write backups keyed by (patch_id, path) for rollback/undo.
 */

import type BetterSqlite3 from 'better-sqlite3'

export type CodePatchStatus = 'proposed' | 'partially-applied' | 'applied' | 'rejected' | 'conflicted'

export interface CodePatchRow {
  readonly id: string
  readonly turnId: string | null
  readonly sessionId: string | null
  /** Opaque JSON: the validated `ops` array. */
  readonly opsJson: string
  /** Opaque JSON: the validated `baseHashes` record. */
  readonly baseHashesJson: string
  readonly status: CodePatchStatus
  /** Workspace root this proposal belongs to. '' = legacy/unscoped row. */
  readonly workspacePath: string
  /** Opaque JSON: path → proposed|applied|rejected|conflicted. */
  readonly fileStatusesJson: string
  readonly createdAt: number
  readonly appliedAt: number | null
}

export interface CodePatchBackupRow {
  readonly patchId: string
  readonly path: string
  readonly beforeExists: boolean
  readonly beforeContent: string
  /** sha256 of the content this apply wrote. */
  readonly afterHash: string
  readonly afterContent: string
  readonly afterExists: boolean
  readonly appliedAt: number
}

interface PatchDbRow {
  readonly id: string
  readonly turn_id: string | null
  readonly session_id: string | null
  readonly ops_json: string
  readonly base_hashes_json: string
  readonly status: CodePatchStatus
  readonly workspace_path: string
  readonly file_statuses_json: string
  readonly created_at: number
  readonly applied_at: number | null
}

interface BackupDbRow {
  readonly patch_id: string
  readonly path: string
  readonly before_exists: number
  readonly before_content: string
  readonly after_hash: string
  readonly after_content: string
  readonly after_exists: number
  readonly applied_at: number
}

const toRow = (row: PatchDbRow): CodePatchRow => ({
  id: row.id,
  turnId: row.turn_id,
  sessionId: row.session_id,
  opsJson: row.ops_json,
  baseHashesJson: row.base_hashes_json,
  status: row.status,
  workspacePath: row.workspace_path,
  fileStatusesJson: row.file_statuses_json,
  createdAt: row.created_at,
  appliedAt: row.applied_at
})

const toBackup = (row: BackupDbRow): CodePatchBackupRow => ({
  patchId: row.patch_id,
  path: row.path,
  beforeExists: row.before_exists === 1,
  beforeContent: row.before_content,
  afterHash: row.after_hash,
  afterContent: row.after_content,
  afterExists: row.after_exists === 1,
  appliedAt: row.applied_at
})

export interface CodePatchHunkFileRow {
  readonly patchId: string
  readonly path: string
  readonly beforeHash: string
  readonly beforeContent: string
  readonly currentHash: string
  readonly updatedAt: number
}

export interface CodePatchHunkRow {
  readonly patchId: string
  readonly path: string
  readonly hunkId: string
  readonly oldStart: number
  readonly oldLines: number
  readonly newStart: number
  readonly newLines: number
  readonly status: 'pending' | 'accepted' | 'rejected'
  readonly updatedAt: number
}

interface HunkFileDbRow {
  readonly patch_id: string
  readonly path: string
  readonly before_hash: string
  readonly before_content: string
  readonly current_hash: string
  readonly updated_at: number
}

interface HunkDbRow {
  readonly patch_id: string
  readonly path: string
  readonly hunk_id: string
  readonly old_start: number
  readonly old_lines: number
  readonly new_start: number
  readonly new_lines: number
  readonly status: 'pending' | 'accepted' | 'rejected'
  readonly updated_at: number
}

export class CodePatchRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  getHunkFile(patchId: string, path: string): CodePatchHunkFileRow | undefined {
    const row = this.#database
      .prepare<[string, string], HunkFileDbRow>('SELECT * FROM code_patch_hunk_files WHERE patch_id = ? AND path = ?')
      .get(patchId, path)
    return row === undefined ? undefined : {
      patchId: row.patch_id,
      path: row.path,
      beforeHash: row.before_hash,
      beforeContent: row.before_content,
      currentHash: row.current_hash,
      updatedAt: row.updated_at
    }
  }

  putHunkFile(row: CodePatchHunkFileRow): void {
    this.#database
      .prepare<[string, string, string, string, string, number]>(`
        INSERT INTO code_patch_hunk_files (patch_id, path, before_hash, before_content, current_hash, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(patch_id, path) DO UPDATE SET
          before_hash = excluded.before_hash,
          before_content = excluded.before_content,
          current_hash = excluded.current_hash,
          updated_at = excluded.updated_at
      `)
      .run(row.patchId, row.path, row.beforeHash, row.beforeContent, row.currentHash, row.updatedAt)
  }

  listHunks(patchId: string, path: string): readonly CodePatchHunkRow[] {
    return this.#database
      .prepare<[string, string], HunkDbRow>(
        'SELECT * FROM code_patch_hunks WHERE patch_id = ? AND path = ? ORDER BY old_start ASC, hunk_id ASC'
      )
      .all(patchId, path)
      .map((row) => ({
        patchId: row.patch_id,
        path: row.path,
        hunkId: row.hunk_id,
        oldStart: row.old_start,
        oldLines: row.old_lines,
        newStart: row.new_start,
        newLines: row.new_lines,
        status: row.status,
        updatedAt: row.updated_at
      }))
  }

  putHunk(row: CodePatchHunkRow): void {
    this.#database
      .prepare<[string, string, string, number, number, number, number, string, number]>(`
        INSERT INTO code_patch_hunks (
          patch_id, path, hunk_id, old_start, old_lines, new_start, new_lines, status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(patch_id, path, hunk_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
      `)
      .run(row.patchId, row.path, row.hunkId, row.oldStart, row.oldLines, row.newStart, row.newLines, row.status, row.updatedAt)
  }

  deleteHunks(patchId: string, path: string): void {
    this.#database.prepare<[string, string]>('DELETE FROM code_patch_hunks WHERE patch_id = ? AND path = ?').run(patchId, path)
  }

  deleteHunkFile(patchId: string, path: string): void {
    this.#database.prepare<[string, string]>('DELETE FROM code_patch_hunk_files WHERE patch_id = ? AND path = ?').run(patchId, path)
  }

  insert(row: CodePatchRow): CodePatchRow {
    this.#database
      .prepare<[string, string | null, string | null, string, string, string, string, string, number, number | null]>(`
        INSERT INTO code_patches (
          id, turn_id, session_id, ops_json, base_hashes_json, status,
          workspace_path, file_statuses_json, created_at, applied_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        row.id,
        row.turnId,
        row.sessionId,
        row.opsJson,
        row.baseHashesJson,
        row.status,
        row.workspacePath,
        row.fileStatusesJson,
        row.createdAt,
        row.appliedAt
      )
    return row
  }

  get(id: string): CodePatchRow | null {
    const row = this.#database
      .prepare<[string], PatchDbRow>(`
        SELECT id, turn_id, session_id, ops_json, base_hashes_json, status,
               workspace_path, file_statuses_json, created_at, applied_at
        FROM code_patches WHERE id = ?
      `)
      .get(id)
    return row === undefined ? null : toRow(row)
  }

  /**
   * Sets status (and applied_at when moving to a completed state). Returns true
   * when a row was updated — a missing patch id changes nothing.
   */
  setStatus(id: string, status: CodePatchStatus, appliedAt: number | null = null): boolean {
    const result = this.#database
      .prepare<[CodePatchStatus, number | null, string]>('UPDATE code_patches SET status = ?, applied_at = ? WHERE id = ?')
      .run(status, appliedAt, id)
    return result.changes > 0
  }

  setFileStatuses(id: string, fileStatusesJson: string, status: CodePatchStatus): boolean {
    const result = this.#database
      .prepare<[string, CodePatchStatus, string]>(
        'UPDATE code_patches SET file_statuses_json = ?, status = ? WHERE id = ?'
      )
      .run(fileStatusesJson, status, id)
    return result.changes > 0
  }

  list(filter: {
    turnId?: string | null
    status?: CodePatchStatus | null
    workspacePath?: string | null
    limit?: number
  } = {}): readonly CodePatchRow[] {
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (filter.turnId !== undefined && filter.turnId !== null) {
      clauses.push('turn_id = ?')
      params.push(filter.turnId)
    }
    if (filter.status !== undefined && filter.status !== null) {
      clauses.push('status = ?')
      params.push(filter.status)
    }
    if (filter.workspacePath !== undefined) {
      clauses.push('workspace_path = ?')
      params.push(filter.workspacePath ?? '')
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    params.push(filter.limit ?? 50)
    return this.#database
      .prepare<Array<string | number>, PatchDbRow>(`
        SELECT id, turn_id, session_id, ops_json, base_hashes_json, status,
               workspace_path, file_statuses_json, created_at, applied_at
        FROM code_patches
        ${where}
        ORDER BY created_at DESC
        LIMIT ?
      `)
      .all(...params)
      .map(toRow)
  }

  putBackup(row: CodePatchBackupRow): void {
    this.#database
      .prepare<[string, string, number, string, string, string, number, number]>(`
        INSERT INTO code_patch_backups (
          patch_id, path, before_exists, before_content, after_hash, after_content, after_exists, applied_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(patch_id, path) DO UPDATE SET
          before_exists = excluded.before_exists,
          before_content = excluded.before_content,
          after_hash = excluded.after_hash,
          after_content = excluded.after_content,
          after_exists = excluded.after_exists,
          applied_at = excluded.applied_at
      `)
      .run(
        row.patchId,
        row.path,
        row.beforeExists ? 1 : 0,
        row.beforeContent,
        row.afterHash,
        row.afterContent,
        row.afterExists ? 1 : 0,
        row.appliedAt
      )
  }

  listBackups(patchId: string): readonly CodePatchBackupRow[] {
    return this.#database
      .prepare<[string], BackupDbRow>(`
        SELECT patch_id, path, before_exists, before_content, after_hash, after_content, after_exists, applied_at
        FROM code_patch_backups WHERE patch_id = ? ORDER BY path ASC
      `)
      .all(patchId)
      .map(toBackup)
  }

  deleteBackups(patchId: string): void {
    this.#database.prepare<[string]>('DELETE FROM code_patch_backups WHERE patch_id = ?').run(patchId)
  }
}
