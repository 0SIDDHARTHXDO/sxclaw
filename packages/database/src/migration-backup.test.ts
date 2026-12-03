import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import BetterSqlite3 from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { openDatabase } from './database'
import { getMigrations } from './migrations'

function legacy(path: string): BetterSqlite3.Database {
  const db = new BetterSqlite3(path)
  db.pragma('journal_mode = WAL')
  db.pragma('wal_autocheckpoint = 0')
  db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)')
  for (const migration of getMigrations(false).filter((item) => item.version <= 20)) {
    migration.up(db)
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, 1)').run(migration.version, migration.name)
  }
  db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)').run('fixture-user-setting', JSON.stringify('committed-in-WAL'))
  return db
}

describe('pre-migration SQLite backup', () => {
  it('includes committed WAL data, verifies integrity, and does not repeat on ordinary reopen', () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-db-backup-'))
    const path = join(root, 'app.sqlite')
    const old = legacy(path)
    try {
      const upgraded = openDatabase(path)
      try { expect(upgraded.health().migrationVersion).toBe(37) } finally { upgraded.close() }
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
