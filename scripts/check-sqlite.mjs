import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Resolve the same native dependency the database workspace will use.
const require = createRequire(new URL('../packages/database/package.json', import.meta.url))
const Database = require('better-sqlite3')
const dir = mkdtempSync(join(tmpdir(), 'sxclaw-sqlite-'))
const file = join(dir, 'probe.sqlite')
let db
try {
  db = new Database(file)
  db.exec('CREATE TABLE probe (value TEXT NOT NULL)')
  db.prepare('INSERT INTO probe VALUES (?)').run('SXCLAW')
  db.close()

  db = new Database(file, { readonly: true, fileMustExist: true })
  assert.equal(db.prepare('SELECT value FROM probe').pluck().get(), 'SXCLAW')
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
  const version = db.prepare('SELECT sqlite_version()').pluck().get()
  console.log(`SQLite ${version} persistence and integrity OK on Node ${process.version} (${process.platform}/${process.arch})`)
} finally {
  if (db?.open) db.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
