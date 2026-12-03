import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type AppendMessage, type OpenAssistDatabase } from './index'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-branching-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'branching.sqlite'))
  openDatabases.push(database)
  return database
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

const seed = (database: OpenAssistDatabase): void => {
  database.sessions.create({ id: 'session-1', title: 'Conversation', createdAt: 10 })
}

const append = (
  database: OpenAssistDatabase,
  message: Omit<AppendMessage, 'sessionId'> & { sessionId?: string }
) => database.messages.append({ sessionId: 'session-1', ...message })

describe('message branching', () => {
  it('gives a plain linear conversation one branch with no alternates', () => {
    const database = openTestDatabase()
    seed(database)
    append(database, { id: 'u1', role: 'user', content: 'hi', createdAt: 11 })
    append(database, { id: 'a1', role: 'assistant', content: 'hello', createdAt: 12 })

    const path = database.messages.activePath('session-1')
    expect(path.map((message) => message.id)).toEqual(['u1', 'a1'])
    expect(path.map((message) => message.parentId)).toEqual([null, 'u1'])
    expect(path.every((message) => message.branchCount === 1 && message.branchIndex === 1)).toBe(true)
  })

  it('keeps both replies when an assistant turn is regenerated as a sibling', () => {
    const database = openTestDatabase()
    seed(database)
    append(database, { id: 'u1', role: 'user', content: 'hi', createdAt: 11 })
    const first = append(database, { id: 'a1', role: 'assistant', content: 'first', createdAt: 12 })

    // Regenerate: point the active leaf back at the user message, then append a
    // new assistant sibling under it. The original reply must survive.
    database.messages.setActiveLeaf('session-1', first.parentId ?? '')
    append(database, { id: 'a2', role: 'assistant', content: 'second', createdAt: 13 })

    expect(database.messages.list('session-1')).toHaveLength(3) // nothing deleted
    const path = database.messages.activePath('session-1')
    expect(path.map((message) => message.id)).toEqual(['u1', 'a2'])
    const active = path[1]
    expect(active?.content).toBe('second')
    expect(active?.branchIndex).toBe(2)
    expect(active?.branchCount).toBe(2)
  })

  it('switches back to an earlier branch and descends to its leaf', () => {
    const database = openTestDatabase()
    seed(database)
    append(database, { id: 'u1', role: 'user', content: 'hi', createdAt: 11 })
    const first = append(database, { id: 'a1', role: 'assistant', content: 'first', createdAt: 12 })
    // A follow-up lives under the first reply, so that branch has a real leaf.
    append(database, { id: 'u2', role: 'user', content: 'more on first', createdAt: 13 })
    database.messages.setActiveLeaf('session-1', first.parentId ?? '')
    append(database, { id: 'a2', role: 'assistant', content: 'second', createdAt: 14 })

    // Active branch is currently the regenerated one.
    expect(database.messages.activePath('session-1').map((message) => message.id)).toEqual(['u1', 'a2'])

    // Select the original reply: the path should follow it down to its own leaf.
    expect(database.messages.selectBranch('session-1', 'a1')).toBe(true)
    expect(database.messages.activePath('session-1').map((message) => message.id)).toEqual(['u1', 'a1', 'u2'])

    expect(database.messages.selectBranch('session-1', 'missing')).toBe(false)
  })

  it('falls back to the newest message when the active leaf was deleted', () => {
    const database = openTestDatabase()
    seed(database)
    append(database, { id: 'u1', role: 'user', content: 'hi', createdAt: 11 })
    append(database, { id: 'a1', role: 'assistant', content: 'hello', createdAt: 12 })
    // deleteFrom can remove the row the active-leaf pointer names.
    database.messages.deleteFrom('session-1', 12, 'a1')

    const path = database.messages.activePath('session-1')
    expect(path.map((message) => message.id)).toEqual(['u1'])
  })
})
