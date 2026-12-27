import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'
import { getMigrations } from './migrations'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const createDatabasePath = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-database-'))
  temporaryDirectories.push(directory)
  return join(directory, 'nested', 'openassist.sqlite')
}

const openTestDatabase = (path = createDatabasePath()): OpenAssistDatabase => {
  const database = openDatabase(path)
  openDatabases.push(database)
  return database
}

const createV1Database = (): string => {
  const path = createDatabasePath()
  mkdirSync(join(path, '..'), { recursive: true })
  const connection = new BetterSqlite3(path)
  try {
    let fts5Available = false
    try {
      connection.exec('CREATE VIRTUAL TABLE temp.__fts5_probe USING fts5(content)')
      connection.exec('DROP TABLE temp.__fts5_probe')
      fts5Available = true
    } catch {
      // The v1 fixture mirrors the capabilities of the local SQLite build.
    }

    connection.pragma('foreign_keys = ON')
    connection.exec(`
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      )
    `)
    getMigrations(fts5Available)[0]?.up(connection)
    connection
      .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, ?, 100)')
      .run('initial_schema')
    connection.exec(`
      INSERT INTO sessions (id, title, created_at, updated_at)
      VALUES ('legacy-session', 'Legacy', 10, 10);
      INSERT INTO messages (id, session_id, role, content, tokens_out, created_at)
      VALUES ('legacy-message', 'legacy-session', 'assistant', 'Existing answer', 3, 11);
    `)
  } finally {
    connection.close()
  }
  return path
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('openDatabase', () => {
  it('ensures the parent directory and applies all migrations', () => {
    const path = createDatabasePath()
    const database = openTestDatabase(path)
    const tables = database.connection
      .prepare<[], { name: string }>(`
        SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
        ORDER BY name
      `)
      .all()
      .map((row) => row.name)

    expect(existsSync(path)).toBe(true)
    expect(tables).toEqual(
      expect.arrayContaining([
        'messages',
        'providers',
        'schema_migrations',
        'sessions',
        'settings',
        'tutorial_progress',
        'meetings',
        'chat_attachments',
        'tasks',
        'runs',
        'events',
        'checkpoints'
      ])
    )
    expect(
      database.connection
        .prepare<[], { version: number; name: string }>(
          'SELECT version, name FROM schema_migrations'
        )
        .all()
    ).toEqual([
      { version: 1, name: 'initial_schema' },
      { version: 2, name: 'add_message_status' },
      { version: 3, name: 'add_prompt_attribution' },
      { version: 4, name: 'add_gateway_schedules' },
      { version: 5, name: 'add_channel_security_state' },
      { version: 6, name: 'add_meetings_and_attachments' },
      { version: 7, name: 'add_message_sequence' },
      { version: 8, name: 'add_skills' },
      { version: 9, name: 'add_message_branching' },
      { version: 10, name: 'add_code_ide_workspaces' },
      { version: 11, name: 'add_code_chat' },
      { version: 12, name: 'add_code_context_map' },
      { version: 13, name: 'add_code_patches' },
      { version: 14, name: 'add_code_agent_audit' },
      { version: 15, name: 'add_code_chat_usage' },
      { version: 16, name: 'add_provider_verification' },
      { version: 17, name: 'add_run_ledger' },
      { version: 18, name: 'add_ledger_producer_origins' },
      { version: 19, name: 'add_schedule_run_ledger_correlation' },
      { version: 20, name: 'add_chat_run_sources' },
      { version: 21, name: 'add_explicit_memory_items' },
      { version: 22, name: 'add_permission_grants_and_decisions' },
      { version: 23, name: 'add_run_execution_mode' },
      { version: 24, name: 'add_run_permission_mode' },
      { version: 25, name: 'add_environment_tables' },
      { version: 26, name: 'add_environment_permission_categories' },
      { version: 27, name: 'add_environment_run_origin' },
      { version: 28, name: 'add_extensions' },
      { version: 29, name: 'add_project_creations' },
      { version: 30, name: 'add_extension_configuration' },
      { version: 31, name: 'add_code_patch_file_state' },
      { version: 32, name: 'add_multi_window_state' },
      { version: 33, name: 'add_extension_runtime_state' },
      { version: 34, name: 'add_code_patch_hunks' },
      { version: 35, name: 'add_extension_auth_sessions' },
      { version: 36, name: 'add_history_paging_indexes' },
      { version: 37, name: 'add_code_conversation_kinds' },
      { version: 38, name: 'add_history_owner' }
    ])
  })

  it('upgrades a v17 ledger without losing rows and accepts new producer origins', () => {
    const path = createDatabasePath()
    mkdirSync(join(path, '..'), { recursive: true })
    const connection = new BetterSqlite3(path)
    const migrations = getMigrations(false)
    try {
      connection.pragma('foreign_keys = ON')
      connection.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
      for (const migration of migrations.filter((item) => item.version <= 17)) {
        migration.up(connection)
        connection.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(migration.version, migration.name, 1)
      }
      connection.exec(`
        INSERT INTO tasks (id, workspace_id, title, created_at, updated_at) VALUES ('task-v17', 'workspace', 'Legacy run', 1, 1);
        INSERT INTO runs (id, task_id, workspace_id, mode, model_id, profile_id, origin, started_at) VALUES ('run-v17', 'task-v17', 'workspace', 'ask', 'model', 'chat', 'composer', 2);
        INSERT INTO events (id, run_id, seq, at, type) VALUES ('event-v17', 'run-v17', 1, 2, 'run.started');
      `)
    } finally {
      connection.close()
    }
    const database = openTestDatabase(path)
    expect(database.health().migrationVersion).toBe(38)
    expect(database.runs.getRun('run-v17')?.events).toHaveLength(1)
    const task = database.runs.createTask({ workspaceId: 'workspace', title: 'New producer' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'model', profileId: 'computer-use', origin: 'computer-use' })
    expect(run.origin).toBe('computer-use')
  })

  it('upgrades v19 without inventing executable sources for historical runs', () => {
    const path = createDatabasePath()
    mkdirSync(join(path, '..'), { recursive: true })
    const connection = new BetterSqlite3(path)
    try {
      connection.pragma('foreign_keys = ON')
      connection.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
      for (const migration of getMigrations(false).filter((item) => item.version <= 19)) {
        migration.up(connection)
        connection.prepare('INSERT INTO schema_migrations VALUES (?, ?, 1)').run(migration.version, migration.name)
      }
      connection.exec(`
        INSERT INTO tasks (id, workspace_id, title, created_at, updated_at) VALUES ('old-task', 'workspace', 'Historical', 1, 1);
        INSERT INTO runs (id, task_id, workspace_id, mode, model_id, profile_id, origin, started_at) VALUES ('old-run', 'old-task', 'workspace', 'ask', 'model', 'chat', 'composer', 2);
        INSERT INTO events (id, run_id, seq, at, type) VALUES ('old-event', 'old-run', 1, 2, 'run.started');
      `)
    } finally { connection.close() }
    const database = openTestDatabase(path)
    expect(database.health().migrationVersion).toBe(38)
    expect(database.runs.getRun('old-run')?.events).toHaveLength(1)
    expect(database.runs.getChatSource('old-run')).toBeUndefined()
    expect(database.connection.pragma('foreign_key_check')).toEqual([])
  })

  it('reopens idempotently without reapplying migrations', () => {
    const path = createDatabasePath()
    const first = openTestDatabase(path)
    const firstMigrations = first.connection
      .prepare<[], { version: number; applied_at: number }>(
        'SELECT version, applied_at FROM schema_migrations ORDER BY version'
      )
      .all()
    first.close()

    const reopened = openTestDatabase(path)
    const migrations = reopened.connection
      .prepare<[], { version: number; applied_at: number }>(
        'SELECT version, applied_at FROM schema_migrations ORDER BY version'
      )
      .all()

    expect(migrations).toEqual(firstMigrations)
  })

  // E25: the category CHECK on permission_grants/permission_decisions was widened by
  // rebuilding both tables. The rebuild must preserve every existing row verbatim,
  // keep install_jobs.consent_decision_id → permission_decisions(id) resolvable
  // (that FK is why the migration disables foreign keys), and then accept the four
  // environment categories that the contracts already carry.
  it('widens permission categories at v26 without losing rows or breaking install-job links', () => {
    const path = createDatabasePath()
    mkdirSync(join(path, '..'), { recursive: true })
    const connection = new BetterSqlite3(path)
    try {
      connection.pragma('foreign_keys = ON')
      connection.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
      for (const migration of getMigrations(false).filter((item) => item.version <= 25)) {
        migration.up(connection)
        connection.prepare('INSERT INTO schema_migrations VALUES (?, ?, 1)').run(migration.version, migration.name)
      }
      connection.exec(`
        INSERT INTO permission_decisions (id, run_id, category, target, tier, outcome, decided_by, decided_at)
          VALUES ('decision-v25', NULL, 'system_change', 'run_shell', 'high', 'confirmed', 'user', 10);
        INSERT INTO permission_grants (id, scope, category, tool_key, workspace_id, task_id, created_at)
          VALUES ('grant-v25', 'workspace', 'write', 'edit_file', 'ws-1', NULL, 11);
        INSERT INTO install_jobs (id, kind, target, state, consent_decision_id, trigger, started_at)
          VALUES ('job-v25', 'runtime', 'node@22', 'planned', 'decision-v25', 'user', 12);
      `)
    } finally { connection.close() }

    const database = openTestDatabase(path)
    expect(database.health().migrationVersion).toBe(38)
    // Legacy rows survive the rebuild byte-for-byte.
    const decision = database.connection
      .prepare<[string], { id: string; category: string; target: string; outcome: string; decided_at: number }>(
        'SELECT id, category, target, outcome, decided_at FROM permission_decisions WHERE id = ?'
      )
      .get('decision-v25')
    expect(decision).toEqual({ id: 'decision-v25', category: 'system_change', target: 'run_shell', outcome: 'confirmed', decided_at: 10 })
    const grant = database.connection
      .prepare<[string], { id: string; category: string; tool_key: string }>(
        'SELECT id, category, tool_key FROM permission_grants WHERE id = ?'
      )
      .get('grant-v25')
    expect(grant).toEqual({ id: 'grant-v25', category: 'write', tool_key: 'edit_file' })
    // The install_jobs FK still resolves after the referenced table was rebuilt.
    expect(database.connection.pragma('foreign_key_check')).toEqual([])

    // The widened enum accepts the four E25 categories through the real repository
    // paths (write + read back), and still refuses a category outside the enum.
    const environmentDecision = database.permissions.recordDecision({
      runId: null,
      category: 'env.system_change',
      target: 'environment.exposure:enable',
      tier: 'medium',
      ruleId: 'env.system_change:exposure',
      outcome: 'confirmed',
      decidedBy: 'user',
      grantScope: null,
      expiresAt: null,
      now: 20
    })
    expect(environmentDecision.category).toBe('env.system_change')
    database.permissions.createGrant({
      scope: 'workspace',
      category: 'package.install',
      toolKey: 'run_shell',
      workspaceId: 'ws-1',
      taskId: null,
      now: 21
    })
    const activeGrant = database.permissions.findActiveGrant({
      category: 'package.install',
      toolKey: 'run_shell',
      workspaceId: 'ws-1',
      taskId: null,
      now: 22
    })
    expect(activeGrant?.category).toBe('package.install')
    expect(() =>
      database.permissions.recordDecision({
        runId: null,
        // @ts-expect-error deliberately invalid: outside the widened enum
        category: 'teleport',
        target: 'run_shell',
        tier: 'low',
        ruleId: null,
        outcome: 'allowed',
        decidedBy: 'policy',
        grantScope: null,
        expiresAt: null,
        now: 23
      })
    ).toThrow()
  })

  it('safely upgrades a v1 database and defaults existing messages to completed', () => {
    const path = createV1Database()
    const database = openTestDatabase(path)

    expect(database.health().migrationVersion).toBe(38)
    expect(database.messages.list('legacy-session')).toMatchObject([
      {
        id: 'legacy-message',
        content: 'Existing answer',
        status: 'completed',
        tokensOut: 3
      }
    ])
    expect(
      database.connection
        .prepare<[], { sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'messages'")
        .get()?.sql
    ).toContain("status IN ('streaming', 'completed', 'interrupted', 'error')")
    // The sequence backfill must give every pre-existing row a real, ordered
    // value. A legacy row left at the 0 default would sort ahead of new
    // messages and silently corrupt the transcript after an upgrade.
    const legacySeq = database.connection
      .prepare<[string], { seq: number; count: number }>(
        'SELECT MIN(seq) AS seq, COUNT(*) AS count FROM messages WHERE session_id = ?'
      )
      .get('legacy-session')
    expect(legacySeq?.count).toBeGreaterThan(0)
    expect(legacySeq?.seq).toBeGreaterThan(0)
  })

  it('configures WAL, foreign keys, and a busy timeout', () => {
    const database = openTestDatabase()

    expect(database.connection.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(database.connection.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(database.connection.pragma('busy_timeout', { simple: true })).toBe(5_000)
  })

  it('roundtrips JSON settings through a caller-provided schema', () => {
    const database = openTestDatabase()
    const themeSchema = {
      parse(value: unknown): { theme: 'dark' | 'light'; scale: number } {
        if (
          typeof value !== 'object' ||
          value === null ||
          !('theme' in value) ||
          !('scale' in value) ||
          (value.theme !== 'dark' && value.theme !== 'light') ||
          typeof value.scale !== 'number'
        ) {
          throw new Error('Invalid theme setting')
        }
        return { theme: value.theme, scale: value.scale }
      }
    }

    expect(database.settings.get('appearance', themeSchema)).toBeUndefined()
    database.settings.set('appearance', { theme: 'dark', scale: 1.25 })
    expect(database.settings.get('appearance', themeSchema)).toEqual({
      theme: 'dark',
      scale: 1.25
    })

    database.settings.set('appearance', { theme: 'light', scale: 1 })
    expect(database.settings.get('appearance', themeSchema)).toEqual({ theme: 'light', scale: 1 })
  })

  it('enforces message foreign keys', () => {
    const database = openTestDatabase()

    expect(() => {
      database.connection
        .prepare(`
          INSERT INTO messages (id, session_id, role, content, created_at)
          VALUES ('message-1', 'missing-session', 'user', 'hello', 1)
        `)
        .run()
    }).toThrow(/FOREIGN KEY constraint failed/i)
  })

  it('reports database health', () => {
    const database = openTestDatabase()

    expect(database.health()).toEqual({
      healthy: true,
      quickCheck: 'ok',
      migrationVersion: 38,
      fts5Available: database.fts5Available
    })
  })

  it('searches messages and synchronizes FTS updates when FTS5 is available', () => {
    const database = openTestDatabase()
    if (!database.fts5Available) {
      database.connection
        .prepare(`
          INSERT INTO sessions (id, title, created_at, updated_at)
          VALUES ('session-like', 'Test', 1, 1)
        `)
        .run()
      database.connection
        .prepare(`
          INSERT INTO messages (id, session_id, role, content, created_at)
          VALUES ('message-like', 'session-like', 'user', 'hello searchable world', 2)
        `)
        .run()
      expect(database.searchMessages('searchable')).toMatchObject([
        { id: 'message-like', sessionId: 'session-like', content: 'hello searchable world' }
      ])
      return
    }

    database.connection
      .prepare(`
        INSERT INTO sessions (id, title, created_at, updated_at)
        VALUES ('session-1', 'Test', 1, 1)
      `)
      .run()
    database.connection
      .prepare(`
        INSERT INTO messages (id, session_id, role, content, created_at)
        VALUES ('message-1', 'session-1', 'user', 'hello searchable world', 2)
      `)
      .run()

    expect(database.searchMessages('searchable')).toMatchObject([
      { id: 'message-1', sessionId: 'session-1', content: 'hello searchable world' }
    ])

    database.connection
      .prepare("UPDATE messages SET content = 'replacement phrase' WHERE id = 'message-1'")
      .run()
    expect(database.searchMessages('searchable')).toEqual([])
    expect(database.searchMessages('replacement')).toHaveLength(1)

    database.connection.prepare("DELETE FROM messages WHERE id = 'message-1'").run()
    expect(database.searchMessages('replacement')).toEqual([])
  })
})

it('keeps local history and two signed-in identities separate after reopening the database',()=>{
  const path=createDatabasePath()
  const db=openDatabase(path)
  try {
    db.sessions.create({id:'local-session',title:'Local'})
    db.setHistoryAccount('alpha')
    db.sessions.create({id:'private',title:'Alpha'})
    db.messages.append({id:'message',sessionId:'private',role:'user',content:'privateword'})
    const code=db.codeChat.createSession('Alpha code',null,'project')
    db.codeChat.appendMessage({sessionId:code.id,role:'user',content:'alpha code',modelRef:null,interrupted:false,createdAt:1})
    expect(db.searchMessages('privateword')).toHaveLength(1)
    db.setHistoryAccount('beta')
    expect(db.searchMessages('privateword')).toHaveLength(0)
    expect(db.sessions.list()).toEqual([])
    expect(db.sessions.listPage().items).toEqual([])
    expect(db.messages.get('message')).toBeUndefined()
    expect(db.messages.list('private')).toEqual([])
    expect(db.messages.activePathPage('private').items).toEqual([])
    expect(db.sessions.delete('private')).toBe(false)
    expect(()=>db.messages.append({id:'other',sessionId:'private',role:'user',content:'wrong'})).toThrow()
    expect(db.codeChat.listSessions('project')).toEqual([])
    expect(db.codeChat.getSession(code.id)).toBeNull()
    expect(db.codeChat.listMessages(code.id)).toEqual([])
    expect(db.codeChat.listMessagesPage(code.id).items).toEqual([])
    expect(db.codeChat.deleteSession(code.id)).toBe(false)
    expect(()=>db.codeChat.appendMessage({sessionId:code.id,role:'user',content:'wrong',modelRef:null,interrupted:false,createdAt:2})).toThrow()
    db.sessions.create({id:'second',title:'Beta'})
  }finally{db.close()}
  const reopened=openTestDatabase(path)
  expect(reopened.sessions.list().map(s=>s.id)).toEqual(['local-session'])
  reopened.setHistoryAccount('alpha')
  expect(reopened.sessions.list().map(s=>s.id)).toEqual(['private'])
  expect(reopened.messages.get('message')?.content).toBe('privateword')
  expect(reopened.codeChat.listSessions('project')).toHaveLength(1)
  reopened.setHistoryAccount('beta')
  expect(reopened.sessions.list().map(s=>s.id)).toEqual(['second'])
})
