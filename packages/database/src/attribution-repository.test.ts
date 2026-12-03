import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-attribution-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'attribution.sqlite'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true })
})

describe('AttributionRepository', () => {
  it('records where a session came from and counts reuse of a template', () => {
    const database = openTestDatabase()
    database.sessions.create({ id: 'session-1', createdAt: 10 })
    database.sessions.create({ id: 'session-2', createdAt: 20 })

    const recorded = database.attribution.recordSessionOrigin({
      sessionId: 'session-1',
      kind: 'task',
      originId: 'sort-my-downloads',
      createdAt: 11
    })
    database.attribution.recordSessionOrigin({
      sessionId: 'session-2',
      kind: 'task',
      originId: 'sort-my-downloads',
      createdAt: 21
    })

    expect(recorded).toEqual({
      sessionId: 'session-1',
      kind: 'task',
      originId: 'sort-my-downloads',
      createdAt: 11
    })
    expect(database.attribution.getSessionOrigin('session-1')?.kind).toBe('task')
    expect(database.attribution.countOriginUsage('sort-my-downloads')).toBe(2)
    expect(database.attribution.getSessionOrigin('missing')).toBeUndefined()
  })

  it('keeps the first completion time and can clear it again', () => {
    const database = openTestDatabase()

    database.attribution.setTutorialCompletion('personal-memory', 100)
    database.attribution.setTutorialCompletion('personal-memory', 500)
    expect(database.attribution.listTutorialCompletions()).toEqual([
      { itemId: 'personal-memory', completedAt: 100 }
    ])

    database.attribution.setTutorialCompletion('personal-memory', null)
    expect(database.attribution.listTutorialCompletions()).toEqual([])
  })

  it('drops attribution when its session is deleted', () => {
    const database = openTestDatabase()
    database.sessions.create({ id: 'session-1', createdAt: 10 })
    database.attribution.recordSessionOrigin({ sessionId: 'session-1', kind: 'tutorial', originId: 'personal-memory' })

    expect(database.sessions.delete('session-1')).toBe(true)
    expect(database.attribution.getSessionOrigin('session-1')).toBeUndefined()
  })
})
