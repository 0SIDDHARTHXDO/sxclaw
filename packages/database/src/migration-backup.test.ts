import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import BetterSqlite3 from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { openDatabase } from './database'
import { getMigrations } from './migrations'

function legacy(path: string, version=20): BetterSqlite3.Database {
  const db = new BetterSqlite3(path)
  db.pragma('journal_mode = WAL')
  db.pragma('wal_autocheckpoint = 0')
  db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
  for (const migration of getMigrations(false).filter((item) => item.version <= version)) {
    if (migration.disableForeignKeys) db.pragma('foreign_keys = OFF')
    try {
      db.transaction(() => {
        migration.up(db)
        if (migration.disableForeignKeys) expect(db.pragma('foreign_key_check')).toEqual([])
      })()
    } finally {
      if (migration.disableForeignKeys) db.pragma('foreign_keys = ON')
    }
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, 1)').run(migration.version, migration.name)
  }
  db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)').run('fixture-user-setting', JSON.stringify('committed-in-WAL'))
  return db
}

describe('pre-migration SQLite backup', () => {
  it('keeps legacy chat and code history offline and preserves the pre-owner database for rollback', () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-history-migration-'))
    const path = join(root, 'app.db')
    try {
      const prior = legacy(path,37)
      try {
        prior.exec(`INSERT INTO sessions (id,title,created_at,updated_at,archived)
          VALUES ('old','Prior session',1,1,0);
          INSERT INTO code_chat_sessions (id,title,workspace_path,created_at,updated_at,kind)
          VALUES ('ide','Prior code','example',1,1,'chat');`)
      } finally { prior.close() }
      const upgraded = openDatabase(path)
      try {
        expect(upgraded.sessions.list().map(s=>s.id)).toEqual(['old'])
        expect(upgraded.codeChat.getSession('ide')?.title).toBe('Prior code')
        upgraded.setHistoryAccount('test-account')
        expect(upgraded.sessions.list()).toHaveLength(0)
        expect(upgraded.codeChat.getSession('ide')).toBeNull()
        upgraded.sessions.create({id:'new',title:'Signed in'})
      } finally { upgraded.close() }
      const folder=path+'.backups'
      const backups=readdirSync(folder)
      expect(backups).toHaveLength(1)
      const snapshot=new BetterSqlite3(join(folder,backups[0]!),{readonly:true})
      try {
        expect(snapshot.pragma('quick_check',{simple:true})).toBe('ok')
        expect(snapshot.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({version:37})
        expect(snapshot.prepare('SELECT id FROM sessions').all()).toEqual([{id:'old'}])
        expect(snapshot.prepare('SELECT id FROM code_chat_sessions').all()).toEqual([{id:'ide'}])
      } finally { snapshot.close() }
    } finally { rmSync(root,{recursive:true,force:true}) }
  })

  it('includes committed WAL data, verifies integrity, and does not repeat on ordinary reopen', () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-db-backup-'))
    const path = join(root, 'app.sqlite')
    const old = legacy(path)
    try {
      const upgraded = openDatabase(path)
      try { expect(upgraded.health().migrationVersion).toBe(38) } finally { upgraded.close() }
      const backups = join(root, 'app.sqlite.backups')
      const names = readdirSync(backups)
      expect(names).toHaveLength(1)
      expect(names[0]).toMatch(/^before-v20-.*\.sqlite$/)
      const snapshot = new BetterSqlite3(join(backups, names[0]!), { readonly: true })
      try {
        expect(snapshot.pragma('quick_check', { simple: true })).toBe('ok')
        expect(snapshot.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 20 })
        expect(snapshot.prepare('SELECT value_json FROM settings WHERE key = ?').get('fixture-user-setting')).toEqual({ value_json: JSON.stringify('committed-in-WAL') })
        expect(snapshot.prepare("SELECT name FROM sqlite_master WHERE name = 'memory_items'").get()).toBeUndefined()
      } finally { snapshot.close() }
      openDatabase(path).close()
      expect(readdirSync(backups)).toEqual(names)
    } finally { old.close(); rmSync(root, { force: true, recursive: true }) }
  })

  it('refuses to migrate when a valid backup cannot be created and preserves the original rows', () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-db-backup-fail-'))
    const path = join(root, 'app.sqlite')
    const old = legacy(path)
    writeFileSync(`${path}.backups`, 'block directory creation')
    try {
      expect(() => openDatabase(path)).toThrow(/Database backup failed/)
      expect(old.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 20 })
      expect(old.prepare("SELECT name FROM sqlite_master WHERE name = 'memory_items'").get()).toBeUndefined()
      expect(old.prepare('SELECT COUNT(*) AS count FROM settings').get()).toEqual({ count: 1 })
    } finally { old.close(); rmSync(root, { force: true, recursive: true }) }
  })
})
