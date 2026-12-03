export type SkillStatus = 'draft' | 'candidate' | 'validated' | 'promoted' | 'quarantined'

export interface SkillStep {
  readonly action: string
  readonly args: Readonly<Record<string, unknown>>
  readonly expected: string
}

export interface SkillRecord {
  readonly id: string
  readonly name: string
  readonly app: string
  readonly minTier: 'click' | 'full'
  readonly status: SkillStatus
  readonly steps: readonly SkillStep[]
  readonly successCount: number
  readonly trialCount: number
}

export function wilsonLowerBound(successes: number, trials: number, z = 1.96): number {
  if (trials <= 0) return 0
  const p = successes / trials
  const z2 = z * z
  const denom = 1 + z2 / trials
  const centre = p + z2 / (2 * trials)
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * trials)) / trials)
  return Math.max(0, (centre - margin) / denom)
}

export function rankSkills(skills: readonly SkillRecord[], query: string): SkillRecord[] {
  const needle = query.toLowerCase()
  return [...skills]
    .filter((skill) => skill.status !== 'quarantined')
    .filter((skill) => `${skill.name} ${skill.app}`.toLowerCase().includes(needle) || needle.length === 0)
    .sort((left, right) => wilsonLowerBound(right.successCount, right.trialCount) - wilsonLowerBound(left.successCount, left.trialCount))
}

export function promote(skill: SkillRecord): SkillRecord {
  const bound = wilsonLowerBound(skill.successCount, skill.trialCount)
  if (skill.status !== 'validated' || bound < 0.8) {
    return { ...skill, status: 'quarantined' }
  }
  return { ...skill, status: 'promoted' }
}

/** In-memory skill store. Promotion of a faster-but-divergent variant is blocked by Wilson bound. */
export class SkillStore {
  readonly #skills = new Map<string, SkillRecord>()

  list(): readonly SkillRecord[] {
    return [...this.#skills.values()]
  }

  put(skill: SkillRecord): void {
    this.#skills.set(skill.id, skill)
  }

  get(id: string): SkillRecord | undefined {
    return this.#skills.get(id)
  }

  retrieve(query: string, top = 3): readonly SkillRecord[] {
    return rankSkills(this.list(), query).slice(0, top)
  }

  quarantine(id: string): SkillRecord | undefined {
    const skill = this.#skills.get(id)
    if (skill === undefined) return undefined
    const next = { ...skill, status: 'quarantined' as const }
    this.#skills.set(id, next)
    return next
  }

  tryPromote(id: string): SkillRecord | undefined {
    const skill = this.#skills.get(id)
    if (skill === undefined) return undefined
    const next = promote(skill)
    this.#skills.set(id, next)
    return next
  }
}

/**
 * The storage surface a persistent skill store needs.
 *
 * Declared as a port rather than importing the database package directly, so
 * this package keeps no dependency on SQLite and stays testable in memory —
 * the in-memory store above and the durable one below satisfy the same shape.
 */
export interface SkillPersistencePort {
  list(): readonly SkillRecord[]
  get(id: string): SkillRecord | null
  upsert(skill: SkillRecord, now?: number): void
  setStatus(id: string, status: SkillStatus, now?: number): void
  recordTrial(id: string, succeeded: boolean, note?: string, now?: number): void
  remove(id: string): boolean
}

/**
 * A skill store that survives restarts.
 *
 * Same ranking and promotion rules as `SkillStore` — both delegate to
 * `rankSkills` and `promote`, so a threshold change lands in one place. What
 * this adds is durability and a commit path: the in-memory store's `put` is
 * enough for a test but not for a user, whose learned procedures have to still
 * be there tomorrow.
 *
 * Reads go to the backing store every time rather than through a cache. A
 * recall happens once per turn at most, the table is small, and a cache here
 * would exist mainly to serve stale data after a concurrent session wrote a
 * new trial.
 */
export class PersistentSkillStore {
  readonly #port: SkillPersistencePort

  constructor(port: SkillPersistencePort) {
    this.#port = port
  }

  list(): readonly SkillRecord[] {
    return this.#port.list()
  }

  get(id: string): SkillRecord | null {
    return this.#port.get(id)
  }

  /**
   * Record a learned skill.
   *
   * A skill with no steps is refused rather than stored: `synthesize` returns
   * null for an observe-only session for the same reason, and an empty
   * procedure that ranks well would be retrieved forever and replayed as
   * nothing.
   */
  put(skill: SkillRecord): void {
    if (skill.steps.length === 0) return
    this.#port.upsert(skill)
  }

  retrieve(query: string, top = 3): readonly SkillRecord[] {
    return rankSkills(this.list(), query).slice(0, top)
  }

  quarantine(id: string): SkillRecord | undefined {
    const skill = this.#port.get(id)
    if (skill === null) return undefined
    this.#port.setStatus(id, 'quarantined')
    return { ...skill, status: 'quarantined' as const }
  }

  /**
   * Promote through the Wilson gate, then persist whichever status resulted.
   *
   * `promote` returns a quarantined record when the bound is too low, and that
   * outcome must be written too — a skill that failed promotion and was left
   * marked `validated` would look eligible again next time.
   */
  tryPromote(id: string): SkillRecord | undefined {
    const skill = this.#port.get(id)
    if (skill === null) return undefined
    const next = promote(skill)
    this.#port.setStatus(id, next.status)
    return next
  }

  /** Record the outcome of a replay. This is the counter the Wilson bound reads. */
  recordTrial(id: string, succeeded: boolean, note = ''): void {
    this.#port.recordTrial(id, succeeded, note)
  }

  /** User curation: drop a learned procedure the user does not want kept. */
  forget(id: string): boolean {
    return this.#port.remove(id)
  }
}
