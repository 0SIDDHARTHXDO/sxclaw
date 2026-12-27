import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { openDatabase } from '@openassist/database'
import { SecretStoreError, type EncryptedFileSecretStore } from '@openassist/secure-storage'
import { AppSettingsService } from './app-settings-service'

vi.mock('electron', () => ({ app: {}, powerSaveBlocker: {}, shell: {} }))

const cleanup: (() => void)[] = []
afterEach(() => { for (const close of cleanup.splice(0)) close() })

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-privacy-'))
  const database = openDatabase(join(root, 'app.sqlite'))
  cleanup.push(() => { database.close(); rmSync(root, { force: true, recursive: true }) })
  const secrets = { delete: vi.fn(async () => { throw new SecretStoreError('SECRET_MISSING', 'No key') }) }
  const settings = new AppSettingsService(database, secrets as unknown as EncryptedFileSecretStore, root)
  return { root, settings, secrets, database }
}

it('exports only recognized startup event metadata even from a legacy diagnostic log', () => {
  const { root, settings } = fixture()
  const logs = join(root, 'logs')
  mkdirSync(logs)
  const source = join(logs, 'startup.jsonl')
  const destination = join(root, 'events.jsonl')
  const event = { event: 'app_ready', level: 'info', timestamp: new Date().toISOString() }
  const record = JSON.stringify({ ...event, details: { path: 'private', session: 'fixture' } })
  writeFileSync(source, [record, JSON.stringify({ ...event, event: 'private' }), '{unfinished'].join('\n'))
  expect(settings.exportLogs(destination).ok).toBe(true)
  expect(readFileSync(destination, 'utf8')).toBe(JSON.stringify(event, ['timestamp', 'level', 'event']) + '\n')
  expect(settings.exportLogs(source).ok).toBe(false)
  expect(settings.exportLogs(destination).ok).toBe(false)
  expect(settings.exportLogs(join(root, 'unrelated.txt')).ok).toBe(false)
  expect(readFileSync(source, 'utf8')).toContain('fixture')
})

it('keeps local data until confirmation, clears profile and provider preferences and signs out once', async () => {
  const { database, settings, secrets } = fixture()
  const keys = ['profile.local', 'profile.user.a', 'profile.user.b', 'provider.visible-models.a', 'provider.registry.discovery.a']
  for (const key of [...keys, 'unrelated']) database.settings.set(key, 'fixture')
  const row = database.connection.prepare('SELECT key FROM settings WHERE key = ?')
  const signOut = vi.fn(async () => {})
  const remove = vi.fn(async () => {})
  expect((await settings.reset({ confirmation: 'reset' }, signOut, remove)).ok).toBe(false)
  expect(signOut).not.toHaveBeenCalled()
  expect(secrets.delete).not.toHaveBeenCalled()
  expect(row.get(keys[0])).toBeDefined()
  const operation = settings.reset({ confirmation: 'RESET' }, signOut, remove)
  expect((await settings.reset({ confirmation: 'RESET' }, signOut, remove)).ok).toBe(false)
  expect((await operation).ok).toBe(true)
  for (const key of keys) expect(row.get(key)).toBeUndefined()
  expect(row.get('unrelated')).toBeDefined()
  expect(signOut).toHaveBeenCalledTimes(1)
})

it('reports a vault failure instead of claiming reset succeeded', async () => {
  const { settings, secrets } = fixture()
  secrets.delete.mockRejectedValueOnce(new Error('unavailable'))
  expect(await settings.reset({ confirmation: 'RESET' }, async () => {}, async () => {}))
    .toMatchObject({ ok: false, error: { code: 'E-RESET-FAILED' } })
})
