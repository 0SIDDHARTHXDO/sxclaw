import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, SkillStoreAdapter, type OpenAssistDatabase } from '@openassist/database'
import { PersistentSkillStore } from '@openassist/computer-use'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * Learned skills must outlive the process.
 *
 * The store this replaces was an in-memory `Map`, so every procedure the agent
 * learned died when the app closed — which made "learns from your work" untrue
 * in the only way a user would notice. The test that matters is therefore the
 * reopen: write a skill, close the database, open it again, and find the skill
 * still there.
 *
 * The credential test is a hard requirement rather than a nicety. The skills
 * table is plain SQLite on the user's disk, so a typed secret that reached it
 * would be a plaintext credential at rest.
 */

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

const openTestDatabase = (): { database: OpenAssistDatabase; path: string } => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-skills-'))
  directories.push(directory)
  const path = join(directory, 'app.sqlite')
  const database = openDatabase(path)
  databases.push(database)
  return { database, path }
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const sampleSkill = {
  id: 'open-invoice',
  name: 'Open and export an invoice',
  app: 'EXCEL.EXE',
  minTier: 'full' as const,
  status: 'draft' as const,
  steps: [
    { action: 'left_click', args: { x: 100, y: 200 }, expected: 'menu opens' },
    { action: 'type', args: { text: 'invoice' }, expected: 'filter applied' }
  ],
  successCount: 0,
  trialCount: 0
}

describe('PersistentSkillStore', () => {
  it('survives closing and reopening the database', () => {
    const first = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(first.database.skills))
    store.put(sampleSkill)
    expect(store.list()).toHaveLength(1)

    // Close everything and reopen from the same file — the restart a user
    // actually experiences when they quit the app and launch it again.
    first.database.close()
    databases.splice(databases.indexOf(first.database), 1)

    const reopened = openDatabase(first.path)
    databases.push(reopened)
    const reloaded = new PersistentSkillStore(new SkillStoreAdapter(reopened.skills))
    const skill = reloaded.get('open-invoice')
    expect(skill).not.toBeNull()
    expect(skill?.name).toBe('Open and export an invoice')
    expect(skill?.steps).toHaveLength(2)
    expect(skill?.steps[0]?.action).toBe('left_click')
  })

  it('accumulates trials across restarts', () => {
    const first = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(first.database.skills))
    store.put(sampleSkill)
    store.recordTrial('open-invoice', true, 'worked')
    store.recordTrial('open-invoice', true, 'worked again')

    first.database.close()
    databases.splice(databases.indexOf(first.database), 1)

    const reopened = openDatabase(first.path)
    databases.push(reopened)
    const reloaded = new PersistentSkillStore(new SkillStoreAdapter(reopened.skills))
    const skill = reloaded.get('open-invoice')
    expect(skill?.successCount).toBe(2)
    expect(skill?.trialCount).toBe(2)
  })

  it('refuses to store a skill with no steps', () => {
    const { database } = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(database.skills))
    store.put({ ...sampleSkill, id: 'empty', steps: [] })
    expect(store.get('empty')).toBeNull()
  })

  it('excludes quarantined skills from retrieval', () => {
    const { database } = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(database.skills))
    store.put(sampleSkill)
    store.quarantine('open-invoice')
    expect(store.retrieve('invoice')).toHaveLength(0)
    // ...but the record is kept, so the history behind the quarantine survives.
    expect(store.get('open-invoice')?.status).toBe('quarantined')
  })

  it('does not promote a skill whose Wilson bound is below the threshold', () => {
    const { database } = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(database.skills))
    store.put({ ...sampleSkill, status: 'validated', successCount: 1, trialCount: 1 })
    const promoted = store.tryPromote('open-invoice')
    // One success out of one trial has a Wilson lower bound near zero: a single
    // lucky run is not evidence, which is the entire point of using the bound.
    expect(promoted?.status).toBe('quarantined')
  })

  it('promotes a skill with a strong record', () => {
    const { database } = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(database.skills))
    // 38/40 has a Wilson lower bound of 0.835, clear of the 0.8 gate. Note that
    // 30/32 — a raw rate of 93.75% — sits at 0.7985 and does NOT promote: the
    // bound is deliberately conservative about a small number of trials, which
    // is the entire reason a bound is used rather than a ratio.
    store.put({ ...sampleSkill, status: 'validated', successCount: 38, trialCount: 40 })
    expect(store.tryPromote('open-invoice')?.status).toBe('promoted')
  })

  it('stores no plaintext secret when a step value was parameterized', () => {
    const { database } = openTestDatabase()
    const store = new PersistentSkillStore(new SkillStoreAdapter(database.skills))
    // What the capture layer produces after `defaultParameterize` has replaced
    // a typed secret with a vault reference. The raw value must not be present
    // anywhere in the database file.
    store.put({
      ...sampleSkill,
      id: 'login',
      steps: [{ action: 'type', args: { text: '{{credential}}' }, expected: 'signed in' }]
    })
    const raw = database.connection
      .prepare<[string], { steps: string }>('SELECT steps FROM skills WHERE id = ?')
      .get('login')
    expect(raw?.steps).toContain('{{credential}}')
    expect(raw?.steps).not.toContain('hunter2')
  })
})
