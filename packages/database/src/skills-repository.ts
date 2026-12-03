import type BetterSqlite3 from 'better-sqlite3'

/**
 * Learned procedures, persisted.
 *
 * The skill store this replaces was an in-memory `Map`, so everything the
 * agent learned died with the process. Storing the records here is what makes
 * "learns from your work" a claim that survives a restart.
 *
 * Two things this repository deliberately does NOT do:
 *
 * - **It does not promote.** Promotion is a Wilson-bound decision that lives
 *   in `@openassist/computer-use`, and keeping the statistics here while the
 *   decision stays there means one place to change the threshold.
 * - **It does not store credentials.** `steps` is written by the caller after
 *   parameterisation; a value that looked like a secret has already been
 *   replaced with a vault reference by the time it arrives. This layer cannot
 *   verify that, so it is stated as the caller's contract rather than assumed.
 */

export const SKILL_STATUSES = ['draft', 'candidate', 'validated', 'promoted', 'quarantined'] as const
export type SkillStatusName = (typeof SKILL_STATUSES)[number]

export interface SkillStepRecord {
  readonly action: string
  readonly args: Readonly<Record<string, unknown>>
  readonly expected: string
}

export interface SkillRow {
  readonly id: string
  readonly name: string
  readonly app: string
  readonly minTier: 'click' | 'full'
  readonly status: SkillStatusName
  readonly steps: readonly SkillStepRecord[]
  readonly successCount: number
  readonly trialCount: number
  readonly createdAt: number
  readonly updatedAt: number
}

export interface UpsertSkill {
  readonly id: string
  readonly name: string
  readonly app: string
  readonly minTier: 'click' | 'full'
  readonly status: SkillStatusName
  readonly steps: readonly SkillStepRecord[]
  readonly successCount: number
  readonly trialCount: number
}

export interface SkillTrialRecord {
  readonly id: number
  readonly skillId: string
  readonly succeeded: boolean
  readonly at: number
  readonly note: string
}

interface SkillDbRow {
  readonly id: string
  readonly name: string
  readonly app: string
  readonly min_tier: string
  readonly status: string
  readonly steps: string
  readonly success_count: number
  readonly trial_count: number
  readonly created_at: number
  readonly updated_at: number
}

interface TrialDbRow {
  readonly id: number
  readonly skill_id: string
  readonly succeeded: number
  readonly at: number
  readonly note: string
}

const isStatus = (value: string): value is SkillStatusName =>
  (SKILL_STATUSES as readonly string[]).includes(value)

/**
 * Parse stored steps.
 *
 * A row whose JSON no longer parses is returned as an empty-step skill rather
 * than throwing. One corrupt record should not make the whole recall path fail
 * — the agent losing a learned procedure is a degraded outcome, while an
 * exception here would abort the run it was trying to help.
 */
function parseSteps(raw: string): readonly SkillStepRecord[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null) return []
      const row = entry as Record<string, unknown>
      if (typeof row.action !== 'string') return []
      return [{
        action: row.action,
        args: (typeof row.args === 'object' && row.args !== null ? row.args : {}) as Record<string, unknown>,
        expected: typeof row.expected === 'string' ? row.expected : ''
      }]
    })
  } catch {
    return []
  }
}

function toRecord(row: SkillDbRow): SkillRow {
  return {
    id: row.id,
    name: row.name,
    app: row.app,
    minTier: row.min_tier === 'full' ? 'full' : 'click',
    status: isStatus(row.status) ? row.status : 'draft',
    steps: parseSteps(row.steps),
    successCount: row.success_count,
    trialCount: row.trial_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class SkillsRepository {
  readonly #database: BetterSqlite3.Database

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
  }

  upsert(skill: UpsertSkill, now = Date.now()): void {
    this.#database
      .prepare(
        `INSERT INTO skills (id, name, app, min_tier, status, steps, success_count, trial_count, created_at, updated_at)
         VALUES (@id, @name, @app, @minTier, @status, @steps, @successCount, @trialCount, @now, @now)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           app = excluded.app,
           min_tier = excluded.min_tier,
           status = excluded.status,
           steps = excluded.steps,
           success_count = excluded.success_count,
           trial_count = excluded.trial_count,
           updated_at = excluded.updated_at`
      )
      .run({
        id: skill.id,
        name: skill.name,
        app: skill.app,
        minTier: skill.minTier,
        status: skill.status,
        steps: JSON.stringify(skill.steps),
        successCount: skill.successCount,
        trialCount: skill.trialCount,
        now
      })
  }

  get(id: string): SkillRow | null {
    const row = this.#database.prepare('SELECT * FROM skills WHERE id = ?').get(id) as SkillDbRow | undefined
    return row === undefined ? null : toRecord(row)
  }

  list(): readonly SkillRow[] {
    const rows = this.#database.prepare('SELECT * FROM skills ORDER BY updated_at DESC').all() as SkillDbRow[]
    return rows.map(toRecord)
  }

  /** Skills eligible for retrieval: everything that has not been quarantined. */
  listRetrievable(): readonly SkillRow[] {
    const rows = this.#database
      .prepare("SELECT * FROM skills WHERE status != 'quarantined' ORDER BY updated_at DESC")
      .all() as SkillDbRow[]
    return rows.map(toRecord)
  }

  setStatus(id: string, status: SkillStatusName, now = Date.now()): boolean {
    const result = this.#database
      .prepare('UPDATE skills SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, id)
    return result.changes > 0
  }

  /**
   * Record a trial and move the counters together.
   *
   * The increment happens in SQL rather than read-modify-write in JavaScript:
   * two concurrent sessions replaying the same skill would otherwise both read
   * the old count and one increment would be lost, quietly biasing the Wilson
   * bound that promotion depends on.
   */
  recordTrial(skillId: string, succeeded: boolean, note = '', now = Date.now()): void {
    const transaction = this.#database.transaction(() => {
      this.#database
        .prepare('UPDATE skills SET success_count = success_count + ?, trial_count = trial_count + 1, updated_at = ? WHERE id = ?')
        .run(succeeded ? 1 : 0, now, skillId)
      this.#database
        .prepare('INSERT INTO skill_trials (skill_id, succeeded, at, note) VALUES (?, ?, ?, ?)')
        .run(skillId, succeeded ? 1 : 0, now, note.slice(0, 500))
    })
    transaction()
  }

  trials(skillId: string, limit = 50): readonly SkillTrialRecord[] {
    const rows = this.#database
      .prepare('SELECT * FROM skill_trials WHERE skill_id = ? ORDER BY at DESC LIMIT ?')
      .all(skillId, limit) as TrialDbRow[]
    return rows.map((row) => ({
      id: row.id,
      skillId: row.skill_id,
      succeeded: row.succeeded === 1,
      at: row.at,
      note: row.note
    }))
  }

  remove(id: string): boolean {
    const transaction = this.#database.transaction(() => {
      this.#database.prepare('DELETE FROM skill_trials WHERE skill_id = ?').run(id)
      return this.#database.prepare('DELETE FROM skills WHERE id = ?').run(id).changes
    })
    return (transaction() as number) > 0
  }

  count(): number {
    const row = this.#database.prepare('SELECT COUNT(*) AS total FROM skills').get() as { total: number }
    return row.total
  }
}
