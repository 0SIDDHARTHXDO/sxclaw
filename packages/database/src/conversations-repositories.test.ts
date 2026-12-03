import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import {
  MESSAGE_ROLES,
  MESSAGE_STATUSES,
  openDatabase,
  type AppendMessage,
  type CreateSession,
  type MessageRecord,
  type MessageRole,
  type MessageStatus,
  type OpenAssistDatabase,
  type SessionRecord
} from './index'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-conversations-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'conversations.sqlite'))
  openDatabases.push(database)
  return database
}

const createSession = (database: OpenAssistDatabase, id = 'session-1', createdAt = 10): SessionRecord =>
  database.sessions.create({ id, title: 'Conversation', createdAt })

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('SessionsRepository', () => {
  it('creates, gets, and chronologically lists typed sessions', () => {
    const database = openTestDatabase()
    const later = database.sessions.create({
      id: 'later',
      title: 'Later',
      createdAt: 20,
      updatedAt: 25,
      modelOverride: 'model-1',
      workspacePath: '/workspace',
      archived: true
    })
    const earlier = database.sessions.create({ id: 'earlier', createdAt: 10 })

    expect(later).toEqual({
      id: 'later',
      title: 'Later',
      createdAt: 20,
      updatedAt: 25,
      modelOverride: 'model-1',
      workspacePath: '/workspace',
      archived: true
    })
    expect(earlier.updatedAt).toBe(10)
    expect(database.sessions.get('later')).toEqual(later)
    expect(database.sessions.get('missing')).toBeUndefined()
    expect(database.sessions.list().map(({ id }) => id)).toEqual(['earlier', 'later'])
    expect(database.sessions.list({ archived: true })).toEqual([later])
    expect(database.sessions.list({ archived: false })).toEqual([earlier])
  })

  it('renames, archives, restores, and explicitly updates timestamps', () => {
    const database = openTestDatabase()
    createSession(database)

    expect(database.sessions.rename('session-1', 'Renamed')?.title).toBe('Renamed')
    expect(database.sessions.rename('session-1', null)?.title).toBeNull()
    expect(database.sessions.archive('session-1')?.archived).toBe(true)
    expect(database.sessions.archive('session-1', false)?.archived).toBe(false)
    expect(database.sessions.updateTimestamp('session-1', 99)?.updatedAt).toBe(99)

    expect(database.sessions.rename('missing', 'Nope')).toBeUndefined()
    expect(database.sessions.archive('missing')).toBeUndefined()
    expect(database.sessions.updateTimestamp('missing', 1)).toBeUndefined()
  })

  it('deletes sessions and reports whether they existed', () => {
    const database = openTestDatabase()
    createSession(database)

    expect(database.sessions.delete('session-1')).toBe(true)
    expect(database.sessions.get('session-1')).toBeUndefined()
    expect(database.sessions.delete('session-1')).toBe(false)
  })

  it('does not expose or persist provider secret fields', () => {
    type SecretField = 'apiKey' | 'api_key' | 'providerKey' | 'providerSecret'
    type HasSecretField<T> = Extract<keyof T, SecretField> extends never ? false : true

    expectTypeOf<HasSecretField<CreateSession>>().toEqualTypeOf<false>()
    expectTypeOf<HasSecretField<SessionRecord>>().toEqualTypeOf<false>()

    const database = openTestDatabase()
    const input = {
      id: 'safe-session',
      createdAt: 1,
      providerSecret: 'must-not-be-persisted'
    }
    database.sessions.create(input)
    const stored = database.connection
      .prepare<[string], Record<string, unknown>>('SELECT * FROM sessions WHERE id = ?')
      .get(input.id)

    expect(Object.values(stored ?? {})).not.toContain(input.providerSecret)
  })
})

describe('MessagesRepository', () => {
  it('supports only the schema message roles and statuses at type and runtime boundaries', () => {
    expect(MESSAGE_ROLES).toEqual(['user', 'assistant', 'system', 'tool'])
    expectTypeOf<MessageRole>().toEqualTypeOf<'user' | 'assistant' | 'system' | 'tool'>()
    expect(MESSAGE_STATUSES).toEqual(['streaming', 'completed', 'interrupted', 'error'])
    expectTypeOf<MessageStatus>().toEqualTypeOf<
      'streaming' | 'completed' | 'interrupted' | 'error'
    >()

    const database = openTestDatabase()
    createSession(database)
    expect(() =>
      database.messages.append({
        id: 'invalid-role',
        sessionId: 'session-1',
        role: 'developer',
        content: 'not supported'
      } as unknown as AppendMessage)
    ).toThrow(/unsupported message role/i)
    expect(() =>
      database.messages.append({
        id: 'invalid-status',
        sessionId: 'session-1',
        role: 'assistant',
        content: 'not supported',
        status: 'pending'
      } as unknown as AppendMessage)
    ).toThrow(/unsupported message status/i)
    expect(() =>
      database.connection
        .prepare(`
          INSERT INTO messages (id, session_id, role, content, status, created_at)
          VALUES ('invalid-sql-status', 'session-1', 'assistant', 'Nope', 'pending', 1)
        `)
        .run()
    ).toThrow(/check constraint failed/i)
    expect(database.messages.list('session-1')).toEqual([])
  })

  it('appends and chronologically lists messages with tool JSON and token usage', () => {
    const database = openTestDatabase()
    createSession(database)

    const assistant = database.messages.append({
      id: 'message-b',
      sessionId: 'session-1',
      role: 'assistant',
      content: 'Calling a tool',
      toolCalls: [{ id: 'call-1', function: { name: 'search', arguments: { query: 'docs' } } }],
      tokensIn: 12,
      tokensOut: 7,
      createdAt: 30
    })
    const user = database.messages.append({
      id: 'message-a',
      sessionId: 'session-1',
      role: 'user',
      content: 'Please search',
      createdAt: 20
    })
    const tool = database.messages.append({
      id: 'message-c',
      sessionId: 'session-1',
      role: 'tool',
      content: 'Search result',
      toolResult: { callId: 'call-1', results: ['one', 'two'] },
      createdAt: 30
    })

    expect(assistant.toolCalls).toEqual([
      { id: 'call-1', function: { name: 'search', arguments: { query: 'docs' } } }
    ])
    expect(assistant.status).toBe('completed')
    expect(assistant.tokensIn).toBe(12)
    expect(assistant.tokensOut).toBe(7)
    expect(user.toolCalls).toBeNull()
    expect(tool.toolResult).toEqual({ callId: 'call-1', results: ['one', 'two'] })
    expect(database.messages.list('session-1').map(({ id }) => id)).toEqual([
      'message-a',
      'message-b',
      'message-c'
    ])
    expect(database.messages.list('missing')).toEqual([])
  })

  it('transactionally appends a message and advances the session timestamp', () => {
    const database = openTestDatabase()
    createSession(database, 'session-1', 10)

    database.messages.append({
      id: 'newer',
      sessionId: 'session-1',
      role: 'user',
      content: 'Hello',
      createdAt: 50
    })
    expect(database.sessions.get('session-1')?.updatedAt).toBe(50)

    database.messages.append({
      id: 'backfilled',
      sessionId: 'session-1',
      role: 'system',
      content: 'Earlier context',
      createdAt: 40
    })
    expect(database.sessions.get('session-1')?.updatedAt).toBe(50)

    expect(() =>
      database.messages.append({
        id: 'orphan',
        sessionId: 'missing',
        role: 'user',
        content: 'Cannot commit',
        createdAt: 60
      })
    ).toThrow(/foreign key constraint/i)
    expect(
      database.connection.prepare('SELECT id FROM messages WHERE id = ?').get('orphan')
    ).toBeUndefined()
  })

  it('rejects invalid JSON and token usage without partially inserting', () => {
    const database = openTestDatabase()
    createSession(database)

    const circular: { self?: unknown } = {}
    circular.self = circular
    expect(() =>
      database.messages.append({
        id: 'circular',
        sessionId: 'session-1',
        role: 'tool',
        content: 'bad payload',
        toolResult: circular as never
      })
    ).toThrow(/JSON-serializable/i)

    for (const tokensOut of [-1, 1.5, Number.POSITIVE_INFINITY]) {
      expect(() =>
        database.messages.append({
          id: `bad-tokens-${tokensOut}`,
          sessionId: 'session-1',
          role: 'assistant',
          content: 'bad usage',
          tokensOut
        })
      ).toThrow(/non-negative integer/i)
    }
    expect(database.messages.list('session-1')).toEqual([])
    expect(database.sessions.get('session-1')?.updatedAt).toBe(10)
  })

  it('finalizes a streaming message and transactionally touches its session', () => {
    const database = openTestDatabase()
    createSession(database)
    database.messages.append({
      id: 'streaming-assistant',
      sessionId: 'session-1',
      role: 'assistant',
      content: 'Partial',
      status: 'streaming',
      tokensIn: 8,
      createdAt: 15
    })

    const finalized = database.messages.finalize({
      id: 'streaming-assistant',
      content: 'Complete answer',
      status: 'completed',
      tokensOut: 5,
      updatedAt: 40
    })

    expect(finalized).toMatchObject({
      content: 'Complete answer',
      status: 'completed',
      tokensIn: 8,
      tokensOut: 5
    })
    expect(database.sessions.get('session-1')?.updatedAt).toBe(40)
  })

  it('preserves partial content when a streaming message is interrupted', () => {
    const database = openTestDatabase()
    createSession(database)
    database.messages.append({
      id: 'partial-assistant',
      sessionId: 'session-1',
      role: 'assistant',
      content: '',
      status: 'streaming',
      createdAt: 15
    })

    const interrupted = database.messages.finalize({
      id: 'partial-assistant',
      content: 'This response was interrupted mid-sent',
      status: 'interrupted',
      tokensOut: 6,
      updatedAt: 20
    })

    expect(interrupted).toMatchObject({
      content: 'This response was interrupted mid-sent',
      status: 'interrupted',
      tokensOut: 6
    })
    expect(database.messages.list('session-1')).toEqual([interrupted])
  })

  it('cascade-deletes all messages with their session', () => {
    const database = openTestDatabase()
    createSession(database)
    database.messages.append({
      id: 'message-1',
      sessionId: 'session-1',
      role: 'user',
      content: 'One',
      createdAt: 11
    })
    database.messages.append({
      id: 'message-2',
      sessionId: 'session-1',
      role: 'assistant',
      content: 'Two',
      createdAt: 12
    })

    expect(database.sessions.delete('session-1')).toBe(true)
    expect(database.messages.list('session-1')).toEqual([])
    expect(
      database.connection.prepare('SELECT COUNT(*) AS count FROM messages').get()
    ).toEqual({ count: 0 })
  })

  it('gets a message and deletes later turns from a branch point', () => {
    const database = openTestDatabase()
    createSession(database)
    database.messages.append({
      id: 'user-1',
      sessionId: 'session-1',
      role: 'user',
      content: 'First',
      createdAt: 11
    })
    database.messages.append({
      id: 'assistant-1',
      sessionId: 'session-1',
      role: 'assistant',
      content: 'Answer',
      createdAt: 12
    })
    database.messages.append({
      id: 'user-2',
      sessionId: 'session-1',
      role: 'user',
      content: 'Follow up',
      createdAt: 13
    })

    expect(database.messages.get('assistant-1')?.content).toBe('Answer')
    expect(database.messages.deleteFrom('session-1', 12, 'assistant-1')).toBe(2)
    expect(database.messages.list('session-1').map(({ id }) => id)).toEqual(['user-1'])
  })

  it('does not expose provider secret fields on message APIs', () => {
    type SecretField = 'apiKey' | 'api_key' | 'providerKey' | 'providerSecret'
    type HasSecretField<T> = Extract<keyof T, SecretField> extends never ? false : true

    expectTypeOf<HasSecretField<AppendMessage>>().toEqualTypeOf<false>()
    expectTypeOf<HasSecretField<MessageRecord>>().toEqualTypeOf<false>()
  })
})
