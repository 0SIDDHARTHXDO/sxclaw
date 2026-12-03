import { describe, it, expect } from 'vitest'
import {
  wilsonLowerBound,
  rankSkills,
  promote,
  SkillStore,
  PersistentSkillStore,
  type SkillRecord,
  type SkillStatus,
  type SkillPersistencePort
} from './skills'

// TEST-ONLY: fences skills.ts — the skill LEARNING/RETRIEVAL store: Wilson
// lower-bound RANKING, the validated→promoted|quarantined PROMOTION gate, the
// in-memory SkillStore, and the durable PersistentSkillStore over a
// SkillPersistencePort (a genuinely NEW dimension vs demonstration.ts's
// SEGMENTATION/ABSTRACTION). skills.ts has ZERO imports → guaranteed
// pure/node-safe. The persistence port is satisfied by an in-memory FAKE here
// (the real SQLite adapter is never touched, never fenced). No source change.
// RULE-A: no prior skills.test.ts and no .test.ts imports ./skills.

function rec(overrides: Partial<SkillRecord> = {}): SkillRecord {
  return {
    id: 'id1',
    name: 'Skill',
    app: 'App',
    minTier: 'click',
    status: 'validated',
    steps: [{ action: 'left_click', args: {}, expected: 'ok' }],
    successCount: 0,
    trialCount: 0,
    ...overrides
  }
}
class FakePort implements SkillPersistencePort {
  readonly map = new Map<string, SkillRecord>()
  readonly calls: string[] = []
  list(): readonly SkillRecord[] {
    this.calls.push('list')
    return [...this.map.values()]
  }
  get(id: string): SkillRecord | null {
    this.calls.push(`get:${id}`)
    return this.map.get(id) ?? null
  }
  upsert(skill: SkillRecord, _now?: number): void {
    this.calls.push(`upsert:${skill.id}`)
    this.map.set(skill.id, skill)
  }
  setStatus(id: string, status: SkillStatus, _now?: number): void {
    this.calls.push(`setStatus:${id}:${status}`)
    const s = this.map.get(id)
    if (s !== undefined) this.map.set(id, { ...s, status })
  }
  recordTrial(id: string, succeeded: boolean, note?: string, _now?: number): void {
    this.calls.push(`recordTrial:${id}:${succeeded}:${note ?? ''}`)
  }
  remove(id: string): boolean {
    this.calls.push(`remove:${id}`)
    return this.map.delete(id)
  }
}
describe('wilsonLowerBound — statistical lower confidence bound', () => {
  it('returns 0 for zero or negative trials', () => {
    expect(wilsonLowerBound(5, 0)).toBe(0)
    expect(wilsonLowerBound(3, -1)).toBe(0)
  })

  it('collapses to the raw success rate when z is 0', () => {
    expect(wilsonLowerBound(7, 10, 0)).toBeCloseTo(0.7, 10)
  })

  it('never goes negative and is ~0 with no successes', () => {
    expect(wilsonLowerBound(0, 10)).toBeCloseTo(0, 6)
    expect(wilsonLowerBound(0, 10)).toBeGreaterThanOrEqual(0)
  })

  it('computes the known 95% lower bound for 90/100 and 80/100', () => {
    expect(wilsonLowerBound(90, 100)).toBeCloseTo(0.8256, 3)
    expect(wilsonLowerBound(80, 100)).toBeCloseTo(0.7112, 3)
  })

  it('rises toward the point estimate as the sample grows at a fixed rate', () => {
    expect(wilsonLowerBound(5, 10)).toBeLessThan(wilsonLowerBound(50, 100))
    expect(wilsonLowerBound(50, 100)).toBeLessThan(wilsonLowerBound(500, 1000))
  })

  it('defaults z to 1.96', () => {
    expect(wilsonLowerBound(80, 100)).toBe(wilsonLowerBound(80, 100, 1.96))
  })
})
describe('rankSkills — retrieval ordering and filtering', () => {
  const strong = rec({ id: 'strong', name: 'Compose mail', app: 'Gmail', successCount: 90, trialCount: 100 })
  const middle = rec({ id: 'middle', name: 'Reply thread', app: 'Gmail', successCount: 50, trialCount: 100 })
  const weak = rec({ id: 'weak', name: 'Search web', app: 'Chrome', successCount: 10, trialCount: 100 })
  const banned = rec({ id: 'banned', name: 'Compose mail', app: 'Gmail', successCount: 99, trialCount: 100, status: 'quarantined' })

  it('returns every non-quarantined skill for an empty query, best Wilson bound first', () => {
    expect(rankSkills([weak, strong, middle], '').map((s) => s.id)).toEqual(['strong', 'middle', 'weak'])
  })

  it('excludes quarantined skills even when they match and would rank highest', () => {
    expect(rankSkills([banned, weak], '').map((s) => s.id)).toEqual(['weak'])
  })

  it('matches the query against name or app, case-insensitively', () => {
    expect(rankSkills([strong, weak], 'CHROME').map((s) => s.id)).toEqual(['weak'])
    expect(rankSkills([strong, weak], 'compose').map((s) => s.id)).toEqual(['strong'])
    expect(rankSkills([strong, middle, weak], 'gmail').map((s) => s.id)).toEqual(['strong', 'middle'])
  })

  it('returns nothing when the query matches no skill', () => {
    expect(rankSkills([strong, weak], 'nonexistent')).toEqual([])
  })

  it('does not mutate the input array', () => {
    const input = [weak, strong, middle]
    rankSkills(input, '')
    expect(input.map((s) => s.id)).toEqual(['weak', 'strong', 'middle'])
  })
})
describe('promote — the Wilson-gated promotion decision', () => {
  it('promotes a validated skill whose lower bound clears 0.8', () => {
    expect(promote(rec({ status: 'validated', successCount: 90, trialCount: 100 })).status).toBe('promoted')
  })

  it('quarantines a validated skill whose lower bound is below 0.8', () => {
    expect(promote(rec({ status: 'validated', successCount: 80, trialCount: 100 })).status).toBe('quarantined')
  })

  it('quarantines a not-yet-validated skill regardless of its bound', () => {
    for (const status of ['draft', 'candidate', 'promoted', 'quarantined'] as SkillStatus[]) {
      expect(promote(rec({ status, successCount: 90, trialCount: 100 })).status).toBe('quarantined')
    }
  })

  it('does not mutate the input record', () => {
    const input = rec({ status: 'validated', successCount: 90, trialCount: 100 })
    promote(input)
    expect(input.status).toBe('validated')
  })
})
describe('SkillStore — in-memory learning store', () => {
  it('starts empty and returns undefined for an unknown id', () => {
    const store = new SkillStore()
    expect(store.list()).toEqual([])
    expect(store.get('missing')).toBeUndefined()
  })

  it('stores and retrieves a skill by id', () => {
    const store = new SkillStore()
    const skill = rec({ id: 'a' })
    store.put(skill)
    expect(store.get('a')).toEqual(skill)
    expect(store.list()).toHaveLength(1)
  })

  it('overwrites a skill put under an existing id', () => {
    const store = new SkillStore()
    store.put(rec({ id: 'a', name: 'First' }))
    store.put(rec({ id: 'a', name: 'Second' }))
    expect(store.list()).toHaveLength(1)
    expect(store.get('a')?.name).toBe('Second')
  })
  it('retrieve ranks by Wilson bound and honours the top cap', () => {
    const store = new SkillStore()
    store.put(rec({ id: 'weak', successCount: 10, trialCount: 100 }))
    store.put(rec({ id: 'strong', successCount: 90, trialCount: 100 }))
    store.put(rec({ id: 'middle', successCount: 50, trialCount: 100 }))
    expect(store.retrieve('').map((s) => s.id)).toEqual(['strong', 'middle', 'weak'])
    expect(store.retrieve('', 2).map((s) => s.id)).toEqual(['strong', 'middle'])
  })

  it('quarantine flips status, persists it, and returns undefined for an unknown id', () => {
    const store = new SkillStore()
    store.put(rec({ id: 'a', status: 'validated' }))
    expect(store.quarantine('a')?.status).toBe('quarantined')
    expect(store.get('a')?.status).toBe('quarantined')
    expect(store.quarantine('missing')).toBeUndefined()
  })

  it('tryPromote persists a promotion and a failed-promotion quarantine', () => {
    const store = new SkillStore()
    store.put(rec({ id: 'good', status: 'validated', successCount: 90, trialCount: 100 }))
    store.put(rec({ id: 'weak', status: 'validated', successCount: 80, trialCount: 100 }))
    expect(store.tryPromote('good')?.status).toBe('promoted')
    expect(store.get('good')?.status).toBe('promoted')
    expect(store.tryPromote('weak')?.status).toBe('quarantined')
    expect(store.get('weak')?.status).toBe('quarantined')
    expect(store.tryPromote('missing')).toBeUndefined()
  })
})
describe('PersistentSkillStore — durable store over a persistence port', () => {
  it('delegates list and get to the port', () => {
    const port = new FakePort()
    port.map.set('a', rec({ id: 'a' }))
    const store = new PersistentSkillStore(port)
    expect(store.list().map((s) => s.id)).toEqual(['a'])
    expect(store.get('a')?.id).toBe('a')
    expect(store.get('missing')).toBeNull()
  })

  it('refuses to persist a skill with no steps', () => {
    const port = new FakePort()
    const store = new PersistentSkillStore(port)
    store.put(rec({ id: 'empty', steps: [] }))
    expect(port.calls).not.toContain('upsert:empty')
    store.put(rec({ id: 'real' }))
    expect(port.calls).toContain('upsert:real')
  })

  it('retrieve ranks the port contents and honours the top cap', () => {
    const port = new FakePort()
    port.map.set('weak', rec({ id: 'weak', successCount: 10, trialCount: 100 }))
    port.map.set('strong', rec({ id: 'strong', successCount: 90, trialCount: 100 }))
    const store = new PersistentSkillStore(port)
    expect(store.retrieve('', 1).map((s) => s.id)).toEqual(['strong'])
  })

  it('quarantine writes the status through the port', () => {
    const port = new FakePort()
    port.map.set('a', rec({ id: 'a', status: 'validated' }))
    const store = new PersistentSkillStore(port)
    expect(store.quarantine('a')?.status).toBe('quarantined')
    expect(port.calls).toContain('setStatus:a:quarantined')
    expect(store.quarantine('missing')).toBeUndefined()
  })
  it('tryPromote writes the resulting status through the port', () => {
    const port = new FakePort()
    port.map.set('good', rec({ id: 'good', status: 'validated', successCount: 90, trialCount: 100 }))
    port.map.set('weak', rec({ id: 'weak', status: 'validated', successCount: 80, trialCount: 100 }))
    const store = new PersistentSkillStore(port)
    expect(store.tryPromote('good')?.status).toBe('promoted')
    expect(port.calls).toContain('setStatus:good:promoted')
    expect(store.tryPromote('weak')?.status).toBe('quarantined')
    expect(port.calls).toContain('setStatus:weak:quarantined')
    expect(store.tryPromote('missing')).toBeUndefined()
  })

  it('recordTrial forwards the outcome and note, defaulting the note to empty', () => {
    const port = new FakePort()
    const store = new PersistentSkillStore(port)
    store.recordTrial('a', true, 'flaky')
    store.recordTrial('a', false)
    expect(port.calls).toContain('recordTrial:a:true:flaky')
    expect(port.calls).toContain('recordTrial:a:false:')
  })

  it('forget removes through the port and reports whether anything was removed', () => {
    const port = new FakePort()
    port.map.set('a', rec({ id: 'a' }))
    const store = new PersistentSkillStore(port)
    expect(store.forget('a')).toBe(true)
    expect(store.forget('a')).toBe(false)
    expect(port.calls).toContain('remove:a')
  })
})
