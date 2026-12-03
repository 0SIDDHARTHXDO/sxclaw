import type { SkillPersistencePort, SkillRecord, SkillStatus } from '@openassist/computer-use'
import type { SkillsRepository } from './skills-repository'

/**
 * Adapt `SkillsRepository` to the persistence port `@openassist/computer-use`
 * declares.
 *
 * The port exists so the computer-use package does not depend on SQLite: it
 * owns the ranking and promotion rules, while this package owns the storage.
 * The adapter is the seam between them, and it is deliberately thin — it maps
 * field names and shapes, and makes no decisions. Anything that looked like a
 * policy call here (normalising a status, defaulting a count) would be a second
 * place where the meaning of a skill record is defined.
 */
export class SkillStoreAdapter implements SkillPersistencePort {
  readonly #repository: SkillsRepository

  constructor(repository: SkillsRepository) {
    this.#repository = repository
  }

  list(): readonly SkillRecord[] {
    return this.#repository.list().map((row) => ({
      id: row.id,
      name: row.name,
      app: row.app,
      minTier: row.minTier,
      status: row.status,
      steps: row.steps.map((step) => ({ action: step.action, args: step.args, expected: step.expected })),
      successCount: row.successCount,
      trialCount: row.trialCount
    }))
  }

  get(id: string): SkillRecord | null {
    const row = this.#repository.get(id)
    if (row === null) return null
    return {
      id: row.id,
      name: row.name,
      app: row.app,
      minTier: row.minTier,
      status: row.status,
      steps: row.steps.map((step) => ({ action: step.action, args: step.args, expected: step.expected })),
      successCount: row.successCount,
      trialCount: row.trialCount
    }
  }

  upsert(skill: SkillRecord, now = Date.now()): void {
    this.#repository.upsert({
      id: skill.id,
      name: skill.name,
      app: skill.app,
      minTier: skill.minTier,
      status: skill.status,
      steps: skill.steps.map((step) => ({ action: step.action, args: step.args, expected: step.expected })),
      successCount: skill.successCount,
      trialCount: skill.trialCount
    }, now)
  }

  setStatus(id: string, status: SkillStatus, now = Date.now()): void {
    this.#repository.setStatus(id, status, now)
  }

  recordTrial(id: string, succeeded: boolean, note = '', now = Date.now()): void {
    this.#repository.recordTrial(id, succeeded, note, now)
  }

  remove(id: string): boolean {
    return this.#repository.remove(id)
  }
}
