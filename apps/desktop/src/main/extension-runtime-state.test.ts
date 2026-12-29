import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { EncryptedFileSecretStore, type EncryptionCodec } from '@openassist/secure-storage'
import { ExtensionRuntimeStateService } from './extension-runtime-state'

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

const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-ext-state-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  const secrets = new EncryptedFileSecretStore(join(directory, 'secrets'), new FakeCodec())
  return { directory, database, service: new ExtensionRuntimeStateService(database.extensionRuntimeState, secrets) }
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('ExtensionRuntimeStateService — state', () => {
  it('round trips null and reserved keys and refuses writes that cannot fit on restart', () => {
    const { service } = fixture()
    const save = (key: string, value: string | null) => service.update('acme.ext', 'workspace', 'a', key, value)
    save('__proto__', 'value')
    save('mode', null)
    expect(service.get('acme.ext', 'workspace', 'a', 'mode', 'default')).toBeNull()
    expect(service.snapshot('acme.ext', 'a').workspace['__proto__']).toBe('value')
    expect(() => save('big', '界'.repeat(24_000))).toThrow(/64 KB/)
    for (let i = 0; i < 16; i++) save(String(i), 'x'.repeat(65_500))
    expect(() => save('extra', 'x'.repeat(800))).toThrow(/1 MB/)
    save('0', 'small')
    save('extra', 'x'.repeat(800))
    expect(service.snapshot('acme.ext', 'a').workspace.extra).toHaveLength(800)
  })
  it('keeps global and workspace state isolated and persists across reopen', () => {
    const { directory, database, service } = fixture()
    service.update('acme.ext', 'global', 'ws-a', 'theme', 'dark')
    service.update('acme.ext', 'workspace', 'ws-a', 'root', 'a')
    service.update('acme.ext', 'workspace', 'ws-b', 'root', 'b')
    expect(service.snapshot('acme.ext', 'ws-a').global).toEqual({ theme: 'dark' })
    expect(service.snapshot('acme.ext', 'ws-a').workspace).toEqual({ root: 'a' })
    expect(service.snapshot('acme.ext', 'ws-b').workspace).toEqual({ root: 'b' })
    expect(service.snapshot('other.ext', 'ws-a').global).toEqual({})

    database.close()
    databases.splice(databases.indexOf(database), 1)
    const reopened = openDatabase(join(directory, 'app.sqlite'))
    databases.push(reopened)
    const service2 = new ExtensionRuntimeStateService(reopened.extensionRuntimeState, new EncryptedFileSecretStore(join(directory, 'secrets'), new FakeCodec()))
    expect(service2.snapshot('acme.ext', 'ws-a').workspace).toEqual({ root: 'a' })
    expect(service2.snapshot('acme.ext', 'ws-b').workspace).toEqual({ root: 'b' })
  })

  it('removes a key when update receives undefined and rejects oversized/unsafe values', () => {
    const { service } = fixture()
    service.update('acme.ext', 'global', null, 'k', { nested: [1, true, null] })
    expect(service.get('acme.ext', 'global', null, 'k', 'fallback')).toEqual({ nested: [1, true, null] })
    service.update('acme.ext', 'global', null, 'k', undefined)
    expect(service.get('acme.ext', 'global', null, 'k', 'fallback')).toBe('fallback')
    expect(() => service.update('acme.ext', 'global', null, '', 1)).toThrow(/keys/)
    expect(() => service.update('acme.ext', 'global', null, 'huge', 'x'.repeat(70 * 1024))).toThrow(/64 KB/)
  })
})

describe('ExtensionRuntimeStateService — secrets', () => {
  it('stores encrypted extension-scoped secrets and isolates extensions', async () => {
    const { service } = fixture()
    await service.storeSecret('acme.ext', 'api-key', 'super-secret')
    expect(await service.getSecret('acme.ext', 'api-key')).toBe('super-secret')
    expect(await service.getSecret('other.ext', 'api-key')).toBeUndefined()
    await service.deleteSecret('acme.ext', 'api-key')
    expect(await service.getSecret('acme.ext', 'api-key')).toBeUndefined()
    // Deleting a missing secret is a no-op, matching SecretStorage semantics.
    await expect(service.deleteSecret('acme.ext', 'api-key')).resolves.toBeUndefined()
  })

  it('removes all state and indexed secrets on uninstall', async () => {
    const { service } = fixture()
    service.update('acme.ext', 'global', null, 'k', 1)
    await service.storeSecret('acme.ext', 'a', 'one')
    await service.storeSecret('acme.ext', 'b', 'two')
    await service.removeAllForExtension('acme.ext')
    expect(service.snapshot('acme.ext', null).global).toEqual({})
    expect(await service.getSecret('acme.ext', 'a')).toBeUndefined()
    expect(await service.getSecret('acme.ext', 'b')).toBeUndefined()
  })
})
