import BetterSqlite3 from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionsRepository } from './sessions-repository'
import { MessagesRepository } from './messages-repository'
import { CodeChatRepository } from './code-chat-repository'
import type { ActivePathCursor, CodeMessagesCursor, HistoryCursor } from '../../shared-contracts/src/history-pagination'

const databases: BetterSqlite3.Database[] = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

// Deliberately in-memory: no installed app, user database or migrations are touched.
function fixture() {
  const db = new BetterSqlite3(':memory:')
  databases.push(db)
  db.function('sx_history_owner', () => 'local')
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE sessions(id TEXT PRIMARY KEY,history_owner TEXT NOT NULL DEFAULT 'local',title TEXT,created_at INTEGER,updated_at INTEGER,
      model_override TEXT,workspace_path TEXT,archived INTEGER DEFAULT 0);
    CREATE TABLE messages(id TEXT PRIMARY KEY,session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT,content TEXT,status TEXT,tool_calls_json TEXT,tool_result_json TEXT,tokens_in INTEGER,tokens_out INTEGER,
      created_at INTEGER,seq INTEGER,parent_id TEXT);
    CREATE TABLE session_active_branch(session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,leaf_id TEXT);
    CREATE TABLE chat_attachments(id TEXT PRIMARY KEY,message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,path TEXT);
    CREATE TABLE code_workspaces(id TEXT PRIMARY KEY,root_path TEXT);
    CREATE TABLE code_chat_sessions(id TEXT PRIMARY KEY,history_owner TEXT NOT NULL DEFAULT 'local',title TEXT,model_ref TEXT,workspace_path TEXT,kind TEXT NOT NULL DEFAULT 'chat',
      created_at INTEGER,updated_at INTEGER);
    CREATE TABLE code_chat_messages(id TEXT PRIMARY KEY,session_id TEXT REFERENCES code_chat_sessions(id) ON DELETE CASCADE,
      role TEXT,content TEXT,interrupted INTEGER,model_ref TEXT,created_at INTEGER,input_tokens INTEGER,
      output_tokens INTEGER,total_tokens INTEGER,cost_usd REAL,latency_ms INTEGER);
    CREATE INDEX sessions_updated_id_idx ON sessions(updated_at DESC,id DESC);
    CREATE INDEX sessions_archived_updated_id_idx ON sessions(archived,updated_at DESC,id DESC);
    CREATE INDEX code_chat_sessions_workspace_updated_id_idx ON code_chat_sessions(workspace_path,updated_at DESC,id DESC);
    CREATE INDEX messages_session_seq_idx ON messages(session_id,seq);
    CREATE INDEX messages_session_parent_order_idx ON messages(session_id,parent_id,created_at,seq,id);
    CREATE INDEX code_chat_messages_session_idx ON code_chat_messages(session_id,created_at);
  `)
  return { db, sessions: new SessionsRepository(db), messages: new MessagesRepository(db), code: new CodeChatRepository(db) }
}
const id = (i: number) => `history-${String(i).padStart(6, '0')}`

describe('bounded local session history', () => {
  it('pages thousands of tied timestamps by recent update without gaps or duplicates', () => {
    const { sessions, db } = fixture()
    db.transaction(() => {
      for (let i = 0; i < 3507; i++) sessions.create({ id: id(i), title: `Task ${i}`, createdAt: 9000 - i, updatedAt: i % 9, archived: i % 3 === 0 })
    })()
    const expected = db.prepare<{ archived: number }, { id: string }>(
      'SELECT id FROM sessions WHERE archived=@archived ORDER BY updated_at DESC,id DESC'
    ).all({ archived: 0 }).map((row) => row.id)
    let cursor: HistoryCursor | null = null
    const actual: string[] = []
    do {
      const page = sessions.listPage({ archived: false, limit: 37, cursor })
      expect(page.items.length).toBeLessThanOrEqual(37)
      actual.push(...page.items.map((row) => row.id))
      cursor = page.nextCursor
    } while (cursor)
    expect(actual).toEqual(expected)
    expect(new Set(actual).size).toBe(actual.length)
    expect(sessions.listPage().items).toHaveLength(50)
    sessions.updateTimestamp(id(1), 100_000)
    expect(sessions.listPage({ limit: 1 }).items[0]?.id).toBe(id(1))
  })

  it('searches the whole result set literally and keeps archive filters independent', () => {
    const { sessions } = fixture()
    sessions.create({ id: 'literal', title: 'BUDGET 20%_done\\now', createdAt: 1 })
    sessions.create({ id: 'other', title: 'Budget 2000 done', createdAt: 2 })
    sessions.create({ id: 'archived', title: 'Budget', archived: true, createdAt: 3 })
    expect(sessions.listPage({ query: '20%_done\\', archived: false }).items.map((row) => row.id)).toEqual(['literal'])
    expect(sessions.listPage({ query: 'budget', archived: true }).items.map((row) => row.id)).toEqual(['archived'])
    expect(sessions.listPage({ query: 'absent' })).toEqual({ items: [], nextCursor: null })
    for (const limit of [-1, 0, 101, 1.5, Infinity, NaN]) expect(() => sessions.listPage({ limit })).toThrow()
  })

  it('continues after a deleted cursor row, without timestamp-tie gaps', () => {
    const { sessions } = fixture()
    for (let i = 0; i < 10; i++) sessions.create({ id: id(i), createdAt: 1 })
    const first = sessions.listPage({ limit: 3 })
    expect(sessions.delete(first.items[2]!.id)).toBe(true)
    expect(sessions.listPage({ limit: 100, cursor: first.nextCursor }).items.map((row) => row.id))
      .toEqual(Array.from({ length: 7 }, (_, i) => id(6 - i)))
  })

  it('deletes only its own message/attachment refs and preserves other chats and projects', () => {
    const { db, sessions, messages } = fixture()
    db.prepare('INSERT INTO code_workspaces VALUES (?,?)').run('project', 'D:/project')
    for (const name of ['keep', 'delete']) {
      sessions.create({ id: name, workspacePath: 'D:/project' })
      messages.append({ id: `${name}-message`, sessionId: name, content: name, role: 'user' })
      db.prepare('INSERT INTO chat_attachments VALUES (?,?,?)').run(`${name}-attachment`, `${name}-message`, 'shared-path')
    }
    expect(sessions.delete('delete')).toBe(true)
    expect(sessions.delete('delete')).toBe(false)
    expect(messages.list('delete')).toEqual([])
    expect(messages.list('keep')).toHaveLength(1)
    expect(db.prepare('SELECT id FROM chat_attachments').all()).toEqual([{ id: 'keep-attachment' }])
    expect(db.prepare('SELECT id FROM code_workspaces').all()).toEqual([{ id: 'project' }])
  })

  it('preserves rows, messages and attachments when delete/archive fails', () => {
    const { db, sessions, messages } = fixture()
    sessions.create({ id: 'keep' })
    messages.append({ id: 'message', sessionId: 'keep', content: 'data', role: 'user' })
    db.prepare('INSERT INTO chat_attachments VALUES (?,?,?)').run('attachment', 'message', 'file')
    db.exec(`CREATE TRIGGER deny_delete AFTER DELETE ON sessions BEGIN SELECT RAISE(ABORT,'locked'); END;
      CREATE TRIGGER deny_archive BEFORE UPDATE OF archived ON sessions BEGIN SELECT RAISE(ABORT,'locked'); END;`)
    expect(() => sessions.delete('keep')).toThrow('locked')
    expect(() => sessions.archive('keep')).toThrow('locked')
    expect(sessions.get('keep')?.archived).toBe(false)
    expect(messages.list('keep')).toHaveLength(1)
    expect(db.prepare('SELECT id FROM chat_attachments').all()).toHaveLength(1)
  })
})

describe('bounded active branch history', () => {
  it('prepends large tied-timestamp pages in insertion/lineage order and keeps alternates', () => {
    const { db, sessions, messages } = fixture()
    sessions.create({ id: 'session' })
    db.transaction(() => {
      for (let i = 0; i < 1207; i++) messages.append({ id: id(i), sessionId: 'session', role: i % 2 ? 'assistant' : 'user', content: `message ${i}`, createdAt: 1 })
      messages.append({ id: 'alternate', sessionId: 'session', role: 'assistant', content: 'regenerated', createdAt: 1, parentId: id(1205) })
    })()
    let cursor: ActivePathCursor | null = null
    let actual: string[] = []
    do {
      const page = messages.activePathPage('session', { limit: 43, cursor })
      expect(page.items.length).toBeLessThanOrEqual(43)
      actual = [...page.items.map((row) => row.id), ...actual]
      cursor = page.nextCursor
    } while (cursor)
    expect(actual).toEqual(messages.activePath('session').map((row) => row.id))
    expect(messages.activePathPage('session').items.at(-1)).toMatchObject({ id: 'alternate', branchIndex: 2, branchCount: 2 })
    expect(messages.list('session')).toHaveLength(1208)
    expect(messages.selectBranch('session', id(1206))).toBe(true)
    expect(messages.activePathPage('session').items.at(-1)?.id).toBe(id(1206))
  })

  it('rejects stale or wrong-branch cursors instead of mixing transcripts', () => {
    const { sessions, messages } = fixture()
    sessions.create({ id: 'session' })
    for (let i = 0; i < 4; i++) messages.append({ id: id(i), sessionId: 'session', role: 'user', content: 'x', createdAt: 1 })
    const first = messages.activePathPage('session', { limit: 1 })
    messages.append({ id: 'fork', sessionId: 'session', role: 'user', content: 'fork', parentId: id(0), createdAt: 1 })
    expect(() => messages.activePathPage('session', { cursor: first.nextCursor })).toThrow(/History changed/)
    expect(() => messages.activePathPage('session', { cursor: { leafId: 'fork', beforeId: id(3) } })).toThrow(/History changed/)
    expect(messages.activePathPage('missing')).toEqual({ items: [], nextCursor: null })
  })

  it('does not follow cross-session links or use another session as a delete anchor', () => {
    const { sessions, messages } = fixture()
    sessions.create({ id: 'one' }); sessions.create({ id: 'two' })
    messages.append({ id: 'first', sessionId: 'one', role: 'user', content: 'keep' })
    messages.append({ id: 'second', sessionId: 'two', role: 'user', content: 'keep', parentId: 'first' })
    expect(messages.activePathPage('two').items.map((row) => row.id)).toEqual(['second'])
    expect(messages.deleteFrom('one', 0, 'second')).toBe(0)
    expect(messages.get('first')).toBeDefined()
  })
})

describe('bounded Code history', () => {
  it('pages workspace-scoped sessions with tied update times and literal search', () => {
    const { code, db } = fixture()
    db.transaction(() => {
      for (let i = 0; i < 1300; i++) code.createSession(`Title ${i}`, null, i % 2 ? 'A' : 'B', i % 7)
      code.createSession('100%_done', null, 'A', 900)
    })()
    let cursor: HistoryCursor | null = null
    const actual: string[] = []
    do {
      const page = code.listSessionsPage('A', { cursor, limit: 39 })
      expect(page.items.every((row) => row.workspacePath === 'A')).toBe(true)
      actual.push(...page.items.map((row) => row.id)); cursor = page.nextCursor
    } while (cursor)
    expect(actual).toEqual(code.listSessions('A', 2000).map((row) => row.id))
    expect(new Set(actual).size).toBe(651)
    expect(code.listSessionsPage('A', { query: '%_' }).items).toHaveLength(1)
    expect(() => code.listSessionsPage('A', { limit: -1 })).toThrow()
  })

  it('loads the most recent messages, preserving tie insertion order across older pages', () => {
    const { code, db } = fixture()
    const session = code.createSession('Code', null)
    db.transaction(() => {
      for (let i = 0; i < 1603; i++) code.appendMessage({ id: id(i), sessionId: session.id, content: String(i), role: i % 2 ? 'assistant' : 'user', modelRef: null, interrupted: false, createdAt: Math.floor(i / 400) })
    })()
    let cursor: CodeMessagesCursor | null = null
    let actual: string[] = []
    const first = code.listMessagesPage(session.id, { limit: 3 })
    expect(first.items.map((row) => row.id)).toEqual([id(1600), id(1601), id(1602)])
    do {
      const page = code.listMessagesPage(session.id, { cursor, limit: 47 })
      expect(page.items.length).toBeLessThanOrEqual(47)
      actual = [...page.items.map((row) => row.id), ...actual]; cursor = page.nextCursor
    } while (cursor)
    expect(actual).toEqual(code.listMessages(session.id, 2000).map((row) => row.id))
    expect(() => code.listMessagesPage('wrong-session', { cursor: first.nextCursor })).toThrow(/History changed/)
  })

  it('reports missing mutations and preserves history on a failed deletion', () => {
    const { code, db } = fixture()
    const session = code.createSession('Code', null)
    code.appendMessage({ sessionId: session.id, content: 'keep', role: 'user', modelRef: null, interrupted: false, createdAt: 1 })
    expect(code.renameSession(session.id, ' Renamed ')?.title).toBe('Renamed')
    expect(code.renameSession('missing', 'Name')).toBeNull()
    expect(code.deleteSession('missing')).toBe(false)
    db.exec("CREATE TRIGGER deny_code_delete AFTER DELETE ON code_chat_sessions BEGIN SELECT RAISE(ABORT,'locked'); END")
    expect(() => code.deleteSession(session.id)).toThrow('locked')
    expect(code.getSession(session.id)).not.toBeNull()
    expect(code.listMessages(session.id)).toHaveLength(1)
    db.exec('DROP TRIGGER deny_code_delete')
    expect(code.deleteSession(session.id)).toBe(true)
    expect(code.listMessages(session.id)).toEqual([])
  })
})
