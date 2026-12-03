import type BetterSqlite3 from 'better-sqlite3'

/**
 * Project creation journal (Master PRD PRJ-006). One row per create attempt, updated at
 * every stage so an interrupted/failed creation can be resumed WITHOUT regenerating files
 * the user may have edited. Rows are only for creations this app started; the folder
 * contents remain ordinary project files.
 */

export type ProjectCreationStage = 'planned' | 'generating' | 'written' | 'verified' | 'ready' | 'failed'

export interface ProjectCreationRecord {
  readonly id: string
  readonly parentDir: string
  readonly projectName: string
  readonly template: string
  readonly stage: ProjectCreationStage
  readonly error: string | null
  readonly createdAt: number
  readonly updatedAt: number
}

interface Row {
  readonly id: string
  readonly parent_dir: string
  readonly project_name: string
  readonly template: string
  readonly stage: string
  readonly error: string | null
  readonly created_at: number
  readonly updated_at: number
}

const toRecord = (row: Row): ProjectCreationRecord => ({
  id: row.id,
  parentDir: row.parent_dir,
  projectName: row.project_name,
  template: row.template,
  stage: row.stage as ProjectCreationStage,
  error: row.error,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

export class ProjectCreationsRepository {
  readonly #insert: BetterSqlite3.Statement<[string, string, string, string, string, number, number]>
  readonly #stage: BetterSqlite3.Statement<[string, string | null, number, string]>
  readonly #get: BetterSqlite3.Statement<[string], Row>
  readonly #list: BetterSqlite3.Statement<[string], Row>
  readonly #remove: BetterSqlite3.Statement<[string]>

  constructor(database: BetterSqlite3.Database) {
    this.#insert = database.prepare<[string, string, string, string, string, number, number]>(`
      INSERT INTO project_creations (id, parent_dir, project_name, template, stage, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
    `)
    this.#stage = database.prepare<[string, string | null, number, string]>(`
      UPDATE project_creations SET stage = ?, error = ?, updated_at = ? WHERE id = ?
    `)
    this.#get = database.prepare<[string], Row>('SELECT * FROM project_creations WHERE id = ?')
    this.#list = database.prepare<[string], Row>(
      'SELECT * FROM project_creations WHERE stage != ? ORDER BY updated_at DESC LIMIT 20'
    )
    this.#remove = database.prepare<[string]>('DELETE FROM project_creations WHERE id = ?')
  }

  create(input: {
    readonly id: string
    readonly parentDir: string
    readonly projectName: string
    readonly template: string
    readonly now: number
  }): ProjectCreationRecord {
    this.#insert.run(input.id, input.parentDir, input.projectName, input.template, 'planned', input.now, input.now)
    const record = this.get(input.id)
    if (record === null) throw new Error('The creation journal row could not be recorded.')
    return record
  }

  setStage(id: string, stage: ProjectCreationStage, error: string | null, now: number): void {
    this.#stage.run(stage, error, now, id)
  }

  get(id: string): ProjectCreationRecord | null {
    const row = this.#get.get(id)
    return row === undefined ? null : toRecord(row)
  }

  /** Every creation that has not finished and is not `failed`-then-forgotten. */
  incomplete(): ProjectCreationRecord[] {
    return this.#list.all('ready').map(toRecord)
  }

  remove(id: string): boolean {
    return this.#remove.run(id).changes > 0
  }
}
