import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createSecretReference,
  EncryptedFileSecretStore,
  SecretStoreError,
  type EncryptionCodec,
  type SecretReference
} from './index.js'

class FakeCodec implements EncryptionCodec {
  available = true
  failEncryption = false

  isAvailable(): boolean {
    return this.available
  }

  encryptString(plaintext: string): Buffer {
    if (this.failEncryption) {
      throw new Error('simulated encryption failure')
    }

    const bytes = Buffer.from(`fake-codec:${plaintext}`, 'utf8')
    return Buffer.from(bytes.map((byte) => byte ^ 0xa5))
  }

  decryptString(ciphertext: Buffer): string {
    const decoded = Buffer.from(ciphertext.map((byte) => byte ^ 0xa5)).toString('utf8')
    if (!decoded.startsWith('fake-codec:')) {
      throw new Error('invalid ciphertext')
    }

    return decoded.slice('fake-codec:'.length)
  }
}

describe('EncryptedFileSecretStore', () => {
  let root: string
  let codec: FakeCodec
  let store: EncryptedFileSecretStore
  const reference = createSecretReference('provider_account-1')

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'secure-storage-test-'))
    codec = new FakeCodec()
    store = new EncryptedFileSecretStore(root, codec)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('round-trips a secret without writing plaintext to disk', async () => {
    const plaintext = 'super-secret-value-123'

    await store.set(reference, plaintext)

    expect(await store.get(reference)).toBe(plaintext)
    const files = await readdir(root)
    expect(files).toHaveLength(1)
    const bytes = await readFile(join(root, files[0]!))
    expect(bytes.includes(Buffer.from(plaintext))).toBe(false)
    expect(bytes.toString('utf8')).not.toContain(plaintext)

    if (process.platform !== 'win32') {
      expect((await stat(join(root, files[0]!))).mode & 0o777).toBe(0o600)
      expect((await stat(root)).mode & 0o777).toBe(0o700)
    }
  })

  it('fails closed when encryption is unavailable', async () => {
    codec.available = false

    await expect(store.set(reference, 'must-not-leak')).rejects.toMatchObject({
      code: 'ENCRYPTION_UNAVAILABLE',
      reference
    })
    expect(await readdir(root)).toEqual([])

    codec.available = true
    await store.set(reference, 'encrypted-first')
    codec.available = false
    await expect(store.get(reference)).rejects.toMatchObject({
      code: 'ENCRYPTION_UNAVAILABLE',
      reference
    })
  })

  it.each([
    '../escape',
    '..\\escape',
    '/absolute',
    'nested/secret',
    '.',
    '..',
    '',
    'white space'
  ])('rejects an unsafe reference: %s', async (unsafeReference) => {
    expect(() => createSecretReference(unsafeReference)).toThrowError(
      expect.objectContaining({ code: 'INVALID_SECRET_REFERENCE' })
    )

    await expect(
      store.set(unsafeReference as SecretReference, 'secret')
    ).rejects.toMatchObject({ code: 'INVALID_SECRET_REFERENCE' })
    expect(await readdir(root)).toEqual([])
  })

  it('atomically overwrites the prior encrypted blob', async () => {
    await store.set(reference, 'first-value')
    const [filename] = await readdir(root)
    const firstBlob = await readFile(join(root, filename!))

    await store.set(reference, 'second-value')

    const files = await readdir(root)
    expect(files).toEqual([filename])
    expect(files.some((file) => file.endsWith('.tmp'))).toBe(false)
    expect(await readFile(join(root, filename!))).not.toEqual(firstBlob)
    expect(await store.get(reference)).toBe('second-value')
  })

  it('preserves the prior blob when an overwrite cannot be encrypted', async () => {
    await store.set(reference, 'original-value')
    const [filename] = await readdir(root)
    const originalBlob = await readFile(join(root, filename!))
    codec.failEncryption = true

    await expect(store.set(reference, 'replacement-value')).rejects.toMatchObject({
      code: 'ENCRYPTION_FAILED',
      reference
    })

    expect(await readFile(join(root, filename!))).toEqual(originalBlob)
    codec.failEncryption = false
    expect(await store.get(reference)).toBe('original-value')
  })

  it('orders live readers before retirement and serializes writes without losing ciphertext', async () => {
    await store.set(reference, 'original')
    const reading = store.get(reference)
    const retiring = store.delete(reference)
    expect(await reading).toBe('original')
    await retiring
    await expect(store.get(reference)).rejects.toMatchObject({ code: 'SECRET_MISSING' })
    const first = store.set(reference, 'first')
    const second = store.set(reference, 'second')
    const latest = store.get(reference)
    await Promise.all([first, second])
    expect(await latest).toBe('second')
  })

  it('reports presence and deletes a secret', async () => {
    expect(await store.has(reference)).toBe(false)
    await store.set(reference, 'delete-me')
    expect(await store.has(reference)).toBe(true)

    await store.delete(reference)

    expect(await store.has(reference)).toBe(false)
    await expect(store.get(reference)).rejects.toMatchObject({
      code: 'SECRET_MISSING',
      reference
    })
    await expect(store.delete(reference)).rejects.toMatchObject({
      code: 'SECRET_MISSING',
      reference
    })
  })

  it('reports corrupt ciphertext with a structured error', async () => {
    await store.set(reference, 'valid-secret')
    const [filename] = await readdir(root)
    await writeFile(join(root, filename!), Buffer.from('not-valid-ciphertext'))

    const result = store.get(reference)
    await expect(result).rejects.toBeInstanceOf(SecretStoreError)
    await expect(result).rejects.toMatchObject({
      code: 'SECRET_CORRUPT',
      reference
    })
  })
})
