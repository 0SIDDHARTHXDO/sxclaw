import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { AttributionRepository } from './attribution-repository'
import { ChatAttachmentsRepository } from './attachments-repository'
import { ChannelSecurityRepository } from './channel-security-repository'
import { CodeRepository } from './code-repository'
import { WindowRepository } from './window-repository'
import { CodeChatRepository } from './code-chat-repository'
import { CodePatchRepository } from './code-patch-repository'
import { CodeAgentAuditRepository } from './code-agent-audit-repository'
import { EnvironmentRepository } from './environment-repository'
import { ExtensionsRepository } from './extensions-repository'
import { ExtensionAuthRepository } from './extension-auth-repository'
import { ExtensionConfigurationRepository } from './extension-configuration-repository'
import { ExtensionRuntimeStateRepository } from './extension-runtime-state-repository'
import { MeetingsRepository } from './meetings-repository'
import { MemoryItemsRepository } from './memory-items-repository'
import { MessagesRepository } from './messages-repository'
import { getMigrations, type Migration } from './migrations'
import { PermissionRepository } from './permission-repository'
import { ProjectCreationsRepository } from './project-creations-repository'
import { ProvidersRepository } from './providers-repository'
import { RunLedgerRepository } from './run-ledger-repository'
import { SchedulesRepository } from './schedules-repository'
import { SessionsRepository } from './sessions-repository'
import { SettingsRepository } from './settings-repository'
import { SkillsRepository } from './skills-repository'

const BUSY_TIMEOUT_MS = 5_000

interface MigrationRow {
  readonly version: number
}

interface QuickCheckRow {
  readonly quick_check: string
}

interface MessageSearchRow {
  readonly id: string
  readonly session_id: string
  readonly content: string
  readonly created_at: number
  readonly rank: number
}

export interface DatabaseHealth {
  readonly healthy: boolean
  readonly quickCheck: string
  readonly migrationVersion: number
  readonly fts5Available: boolean
}

export interface MessageSearchResult {
  readonly id: string
  readonly sessionId: string
  readonly content: string
  readonly createdAt: number
  readonly rank: number
}

export interface OpenDatabaseOptions {
  readonly busyTimeoutMs?: number
}

export class OpenAssistDatabase {
  readonly connection: BetterSqlite3.Database
  readonly attribution: AttributionRepository
  readonly attachments: ChatAttachmentsRepository
  readonly channelSecurity: ChannelSecurityRepository
  readonly code: CodeRepository
  readonly windows: WindowRepository
  readonly codeChat: CodeChatRepository
  readonly codePatches: CodePatchRepository
  readonly codeAgentAudit: CodeAgentAuditRepository
  readonly environment: EnvironmentRepository
  readonly extensions: ExtensionsRepository
  readonly extensionConfiguration: ExtensionConfigurationRepository
  readonly extensionAuth: ExtensionAuthRepository
  readonly extensionRuntimeState: ExtensionRuntimeStateRepository
  readonly memoryItems: MemoryItemsRepository
  readonly meetings: MeetingsRepository
  readonly messages: MessagesRepository
  readonly permissions: PermissionRepository
  readonly projectCreations: ProjectCreationsRepository
  readonly providers: ProvidersRepository
  readonly runs: RunLedgerRepository
  readonly schedules: SchedulesRepository
  readonly sessions: SessionsRepository
  readonly settings: SettingsRepository
  readonly skills: SkillsRepository
  readonly #fts5Available: boolean

  #historyOwner = 'local'

  /** Account scope comes from main, never from IPC input. Prepared queries read
   * the current value on each execution, including after sign-out. */
  setHistoryAccount(account: string | null): void {
    this.#historyOwner = account === null ? 'local' : 'account:' + account
  }

  constructor(connection: BetterSqlite3.Database, fts5Available: boolean) {
    connection.function('sx_history_owner', () => this.#historyOwner)
    // Temp triggers also cover late appends arriving after a switch. Keep
    // persistent schema independent of the connection's JS functions.
    connection.exec(`
      CREATE TEMP TRIGGER scope_chat_insert BEFORE INSERT ON main.messages
        WHEN EXISTS (SELECT 1 FROM sessions WHERE id=NEW.session_id AND history_owner<>sx_history_owner())
        BEGIN SELECT RAISE(ABORT,'Conversation is outside this account'); END;
      CREATE TEMP TRIGGER scope_code_insert BEFORE INSERT ON main.code_chat_messages
        WHEN EXISTS (SELECT 1 FROM code_chat_sessions WHERE id=NEW.session_id AND history_owner<>sx_history_owner())
        BEGIN SELECT RAISE(ABORT,'IDE conversation is outside this account'); END;
      CREATE TEMP TRIGGER scope_attachment_insert BEFORE INSERT ON main.chat_attachments
        WHEN EXISTS (SELECT 1 FROM messages m JOIN sessions s ON s.id=m.session_id
          WHERE m.id=NEW.message_id AND s.history_owner<>sx_history_owner())
        BEGIN SELECT RAISE(ABORT,'Attachment is outside this account'); END;
    `)
    this.connection = connection
    this.#fts5Available = fts5Available
    this.attribution = new AttributionRepository(connection)
    this.attachments = new ChatAttachmentsRepository(connection)
    this.channelSecurity = new ChannelSecurityRepository(connection)
    this.code = new CodeRepository(connection)
    this.windows = new WindowRepository(connection)
    this.codeChat = new CodeChatRepository(connection)
    this.codePatches = new CodePatchRepository(connection)
    this.codeAgentAudit = new CodeAgentAuditRepository(connection)
    this.environment = new EnvironmentRepository(connection)
    this.extensions = new ExtensionsRepository(connection)
    this.extensionConfiguration = new ExtensionConfigurationRepository(connection)
    this.extensionAuth = new ExtensionAuthRepository(connection)
    this.extensionRuntimeState = new ExtensionRuntimeStateRepository(connection)
    this.memoryItems = new MemoryItemsRepository(connection)
    this.meetings = new MeetingsRepository(connection)
    this.messages = new MessagesRepository(connection)
    this.permissions = new PermissionRepository(connection)
    this.projectCreations = new ProjectCreationsRepository(connection)
    this.providers = new ProvidersRepository(connection)
    this.runs = new RunLedgerRepository(connection)
    this.schedules = new SchedulesRepository(connection)
    this.sessions = new SessionsRepository(connection)
    this.settings = new SettingsRepository(connection)
    this.skills = new SkillsRepository(connection)
  }

  get fts5Available(): boolean {
    return this.#fts5Available
  }

  health(): DatabaseHealth {
    const quickCheck = this.connection.pragma('quick_check', { simple: true }) as string
    const row = this.connection
      .prepare<[], MigrationRow>('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get()

    return {
      healthy: quickCheck === 'ok',
      quickCheck,
      migrationVersion: row?.version ?? 0,
      fts5Available: this.#fts5Available
    }
  }

  searchMessages(query: string, limit = 50): readonly MessageSearchResult[] {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError('Search limit must be a positive integer')
    }

    const ftsQuery = toFtsQuery(query)
    if (this.#fts5Available && ftsQuery.length > 0) {
      try {
        const rows = this.connection
          .prepare<[string, number], MessageSearchRow>(`
            SELECT m.id, m.session_id, m.content, m.created_at,
                   bm25(messages_fts) AS rank
            FROM messages_fts
            JOIN messages AS m ON m.rowid = messages_fts.rowid
            WHERE messages_fts MATCH ? AND m.session_id IN (SELECT id FROM sessions WHERE history_owner=sx_history_owner())
            ORDER BY rank, m.created_at
            LIMIT ?
          `)
          .all(ftsQuery, limit)

        return rows.map((row) => ({
          id: row.id,
          sessionId: row.session_id,
          content: row.content,
          createdAt: row.created_at,
          rank: row.rank
        }))
      } catch {
        // Invalid FTS syntax falls back to a bounded LIKE search.
      }
    }

    const pattern = `%${query.replace(/[%_]/g, '').slice(0, 200)}%`
    const rows = this.connection
      .prepare<[string, number], MessageSearchRow>(`
        SELECT id, session_id, content, created_at, 0 AS rank
        FROM messages
        WHERE content LIKE ? AND session_id IN (SELECT id FROM sessions WHERE history_owner=sx_history_owner())
        ORDER BY created_at DESC, id DESC
        LIMIT ?
      `)
      .all(pattern, limit)

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      content: row.content,
      createdAt: row.created_at,
      rank: row.rank
    }))
  }

  close(): void {
    if (this.connection.open) this.connection.close()
  }
}

const toFtsQuery = (query: string): string => {
  const tokens = query.match(/[A-Za-z0-9_]+/g) ?? []
  return tokens.slice(0, 12).map((token) => `"${token.replaceAll('"', '')}"`).join(' AND ')
}

const detectFts5 = (database: BetterSqlite3.Database): boolean => {
  try {
    database.exec('CREATE VIRTUAL TABLE temp.__openassist_fts5_probe USING fts5(content)')
    database.exec('DROP TABLE temp.__openassist_fts5_probe')
    return true
  } catch {
    return false
  }
}

const runMigrations = (
  database: BetterSqlite3.Database,
  migrations: readonly Migration[]
): void => {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `)

  const appliedVersions = new Set(
    database
      .prepare<[], MigrationRow>('SELECT version FROM schema_migrations ORDER BY version')
      .all()
      .map((row) => row.version)
  )
  const latestKnownVersion = migrations.at(-1)?.version ?? 0
  const unsupportedVersion = [...appliedVersions].find((version) => version > latestKnownVersion)
  if (unsupportedVersion !== undefined) {
    throw new Error(`Database schema version ${unsupportedVersion} is newer than this application supports`)
  }

  // SQLite creates a consistent snapshot including committed WAL pages. A raw
  // copy of only the .db file can silently omit recent user data. Fail closed:
  // existing schemas must not be changed if backup or its integrity check fails.
  if (appliedVersions.size > 0 && migrations.some((migration) => !appliedVersions.has(migration.version))) {
    const backupDirectory = join(dirname(database.name), `${basename(database.name)}.backups`)
    const backupPath = join(backupDirectory, `before-v${Math.max(...appliedVersions)}-${randomUUID()}.sqlite`)
    const temporary = `${backupPath}.pending`
    try {
      mkdirSync(backupDirectory, { recursive: true, mode: 0o700 })
      database.prepare('VACUUM INTO ?').run(temporary)
      const snapshot = new BetterSqlite3(temporary, { readonly: true, fileMustExist: true })
      try {
        if (snapshot.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('Backup integrity check failed.')
      } finally { snapshot.close() }
      renameSync(temporary, backupPath)
    } catch {
      try { rmSync(temporary, { force: true }) } catch { /* Preserve source; never delete the user's database. */ }
      throw new Error('Database backup failed. Existing data was not migrated. Check disk space and access to the database backup directory, then retry.')
    }
  }

  const insertMigration = database.prepare<[number, string, number]>(`
    INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)
  `)

  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) continue

    // A rebuild that widens a CHECK on a referenced table follows SQLite's recipe:
    // FKs off outside the transaction, rebuild + rename, then validate the whole
    // schema before committing so a broken reference can never be committed.
    const rebuild = migration.disableForeignKeys === true
    if (rebuild) database.pragma('foreign_keys = OFF')
    try {
      database.transaction(() => {
        migration.up(database)
        if (rebuild) {
          const violations = database.pragma('foreign_key_check') as unknown[]
          if (violations.length > 0) {
            throw new Error(
              `Migration ${migration.version} (${migration.name}) would leave ${violations.length} foreign-key violation(s)`
            )
          }
        }
        insertMigration.run(migration.version, migration.name, Date.now())
      }).immediate()
    } finally {
      if (rebuild) database.pragma('foreign_keys = ON')
    }
  }
}

export const openDatabase = (
  databasePath: string,
  options: OpenDatabaseOptions = {}
): OpenAssistDatabase => {
  const resolvedPath = resolve(databasePath)
  mkdirSync(dirname(resolvedPath), { recursive: true })

  const connection = new BetterSqlite3(resolvedPath)
  try {
    connection.pragma(`busy_timeout = ${options.busyTimeoutMs ?? BUSY_TIMEOUT_MS}`)
    connection.pragma('foreign_keys = ON')
    connection.pragma('journal_mode = WAL')

    const fts5Available = detectFts5(connection)
    runMigrations(connection, getMigrations(fts5Available))
    const database = new OpenAssistDatabase(connection, fts5Available)
    // A process restart is a real interruption, not a completed run. Marking
    // these records during open keeps the next UI snapshot truthful without
    // inventing a resume event or pretending the runtime survived the exit.
    database.runs.markActiveRunsInterrupted()
    return database
  } catch (error) {
    connection.close()
    throw error
  }
}
