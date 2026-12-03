import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { EncryptedFileSecretStore, type EncryptionCodec } from '@openassist/secure-storage'
import { ExtensionAuthService, LOCAL_AUTH_PROVIDER_ID } from './extension-auth-service'

class FakeCodec implements EncryptionCodec {
  isAvailable(): boolean { return true }
  encryptString(plaintext: string): Buffer { return Buffer.from(`enc:${plaintext}`, 'utf8') }
  decryptString(ciphertext: Buffer): string {
    const value = ciphertext.toString('utf8')
    if (!value.startsWith('enc:')) throw new Error('corrupt')
    return value.slice(4)
  }
}

const directories: string[] = []
const databases: OpenAssistDatabase[] = []
afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const fixture = (allow = true, now = () => Date.now()) => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-ext-auth-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  const confirm = vi.fn(async () => allow)
  const service = new ExtensionAuthService({
    database: database.extensionAuth,
    secretStore: new EncryptedFileSecretStore(join(directory, 'secrets'), new FakeCodec()),
    confirm,
    now
  })
  return { database, service, confirm }
}

describe('ExtensionAuthService — local provider lifecycle', () => {
  it('creates a consented local session and returns the token only through getSession', async () => {
    const { database, service, confirm } = fixture()
    const session = await service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: true, silent: false })
    expect(session).not.toBeNull()
    expect(session?.account).toEqual({ id: 'local-user', label: 'Local user' })
    expect(session?.scopes).toEqual(['profile'])
    expect(session?.accessToken.length).toBeGreaterThan(20)
    expect(confirm).toHaveBeenCalledOnce()
    const row = database.extensionAuth.get(session!.id)
    expect(row?.tokenRef).not.toContain(session!.accessToken)
    expect(JSON.stringify(row)).not.toContain(session!.accessToken)
  })

  it('reuses an existing session silently and returns no session when consent is denied', async () => {
    const { service, confirm } = fixture()
    const first = await service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: true, silent: false })
    confirm.mockClear()
    const second = await service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: true, silent: false })
    expect(second?.id).toBe(first?.id)
    expect(confirm).not.toHaveBeenCalled()

    const denied = fixture(false)
    expect(await denied.service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: true, silent: false })).toBeNull()
    expect(denied.database.extensionAuth.list('acme.ext', LOCAL_AUTH_PROVIDER_ID)).toEqual([])
  })

  it('isolates extensions, revokes sessions and reports unsupported scopes', async () => {
    const { service } = fixture()
    const a = await service.getSession('acme.a', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: true, silent: false })
    expect(a).not.toBeNull()
    expect(await service.getSession('acme.b', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: false, silent: true })).toBeNull()
    expect(await service.removeSession('acme.b', a!.id)).toBe(false)
    expect(await service.removeSession('acme.a', a!.id)).toBe(true)
    expect(await service.getSession('acme.a', LOCAL_AUTH_PROVIDER_ID, ['profile'], { createIfNone: false, silent: true })).toBeNull()
    await expect(service.getSession('acme.a', LOCAL_AUTH_PROVIDER_ID, ['repo'], { createIfNone: true, silent: false })).rejects.toMatchObject({ code: 'E-AUTH-SCOPE' })
    await expect(service.getSession('acme.a', 'github', ['profile'], { createIfNone: true, silent: false })).rejects.toMatchObject({ code: 'E-AUTH-PROVIDER' })
  })

  it('expires sessions and lists only live accounts', async () => {
    let now = 1_000
    const { service } = fixture(true, () => now)
    const session = await service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['email'], { createIfNone: true, silent: false })
    expect(session?.expiresAt).toBe(now + 8 * 60 * 60_000)
    expect(service.getAccounts('acme.ext', LOCAL_AUTH_PROVIDER_ID)).toHaveLength(1)
    now += 8 * 60 * 60_000 + 1
    expect(service.getAccounts('acme.ext', LOCAL_AUTH_PROVIDER_ID)).toEqual([])
    expect(await service.getSession('acme.ext', LOCAL_AUTH_PROVIDER_ID, ['email'], { createIfNone: false, silent: true })).toBeNull()
  })
})
