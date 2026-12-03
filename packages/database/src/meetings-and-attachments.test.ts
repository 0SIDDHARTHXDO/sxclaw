import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-meetings-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'meetings.sqlite'))
  openDatabases.push(database)
  return database
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('MeetingsRepository', () => {
  it('creates, updates, searches, and deletes meeting notes', () => {
    const database = openTestDatabase()
    const created = database.meetings.create({
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Weekly sync',
      source: 'manual',
      notes: 'Talked about launch'
    })

    expect(created.status).toBe('ready')
    expect(database.meetings.update(created.id, { notes: 'Updated notes', summary: 'Ship it' })?.notes).toBe(
      'Updated notes'
    )
    expect(database.meetings.search('Ship').map(({ id }) => id)).toEqual([created.id])
    expect(database.meetings.delete(created.id)).toBe(true)
    expect(database.meetings.get(created.id)).toBeUndefined()
  })
})

describe('ChatAttachmentsRepository', () => {
  it('stores attachment metadata against a message', () => {
    const database = openTestDatabase()
    database.sessions.create({ id: 'session-1', createdAt: 1 })
    database.messages.append({
      id: 'message-1',
      sessionId: 'session-1',
      role: 'user',
      content: 'See attached',
      createdAt: 2
    })

    const attachment = database.attachments.create({
      id: '22222222-2222-4222-8222-222222222222',
      messageId: 'message-1',
      name: 'notes.txt',
      mimeType: 'text/plain',
      size: 12,
      path: '/tmp/notes.txt'
    })

    expect(database.attachments.listByMessage('message-1')).toEqual([attachment])
    expect(database.attachments.listBySession('session-1')).toEqual([attachment])
  })
})
