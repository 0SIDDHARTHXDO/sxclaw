import {
  chmod,
  mkdir,
  open,
  readFile,
  stat,
  unlink
} from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { atomicRename } from './atomic-rename.js'

const secretReferenceBrand: unique symbol = Symbol('SecretReference')
const SECRET_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export type SecretReference = string & {
  readonly [secretReferenceBrand]: true
}

export interface EncryptionCodec {
  isAvailable(): boolean
  encryptString(plaintext: string): Buffer
  decryptString(ciphertext: Buffer): string
}

export type SecretStoreErrorCode =
  | 'ENCRYPTION_UNAVAILABLE'
  | 'ENCRYPTION_FAILED'
  | 'INVALID_SECRET_REFERENCE'
  | 'SECRET_CORRUPT'
  | 'SECRET_MISSING'
  | 'STORAGE_IO_ERROR'

export class SecretStoreError extends Error {
  readonly code: SecretStoreErrorCode
  readonly reference: string | undefined

  constructor(
    code: SecretStoreErrorCode,
    message: string,
    options: { cause?: unknown; reference?: string } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'SecretStoreError'
    this.code = code
    this.reference = options.reference
  }
}

export function createSecretReference(value: string): SecretReference {
  assertValidReference(value)
  return value as SecretReference
}

export function isSecretReference(value: unknown): value is SecretReference {
  return typeof value === 'string' && SECRET_REFERENCE_PATTERN.test(value)
}

export class EncryptedFileSecretStore {
  readonly #root: string
  readonly #codec: EncryptionCodec
  readonly #operations = new Map<string, Promise<unknown>>()

  async #ordered<T>(reference: string, action: () => Promise<T>): Promise<T> {
    const previous = this.#operations.get(reference) ?? Promise.resolve()
    const current = previous.catch(() => undefined).then(action)
    this.#operations.set(reference, current)
    try { return await current }
    finally { if (this.#operations.get(reference) === current) this.#operations.delete(reference) }
  }

  constructor(root: string, codec: EncryptionCodec) {
    if (root.length === 0) {
      throw new TypeError('Secret storage root must not be empty')
    }

    this.#root = resolve(root)
    this.#codec = codec
  }

  async set(reference: SecretReference, plaintext: string): Promise<void> {
    return this.#ordered(reference, () => this.#setSecret(reference, plaintext))
  }

  async #setSecret(reference: SecretReference, plaintext: string): Promise<void> {
    const normalizedReference = assertValidReference(reference)
    this.#assertEncryptionAvailable(normalizedReference)

    let ciphertext: Buffer
    try {
      ciphertext = this.#codec.encryptString(plaintext)
    } catch (error) {
      throw new SecretStoreError(
        'ENCRYPTION_FAILED',
        `Could not encrypt secret ${normalizedReference}`,
        { cause: error, reference: normalizedReference }
      )
    }

    if (!Buffer.isBuffer(ciphertext)) {
      throw new SecretStoreError(
        'ENCRYPTION_FAILED',
        'The encryption codec did not return a Buffer',
        { reference: normalizedReference }
      )
    }

    await this.#writeAtomically(
      this.#pathFor(normalizedReference),
      ciphertext,
      normalizedReference
    )
  }

  async get(reference: SecretReference): Promise<string> {
    return this.#ordered(reference, () => this.#readSecret(reference))
  }

  async #readSecret(reference: SecretReference): Promise<string> {
    const normalizedReference = assertValidReference(reference)
    this.#assertEncryptionAvailable(normalizedReference)

    let ciphertext: Buffer
    try {
      ciphertext = await readFile(this.#pathFor(normalizedReference))
    } catch (error) {
      if (isMissingFileError(error)) {
        throw missingSecretError(normalizedReference, error)
      }

      throw storageError('read', normalizedReference, error)
    }

    try {
      const plaintext = this.#codec.decryptString(ciphertext)
      if (typeof plaintext !== 'string') {
        throw new TypeError('The encryption codec did not return a string')
      }
      return plaintext
    } catch (error) {
      throw new SecretStoreError(
        'SECRET_CORRUPT',
        `Secret ${normalizedReference} could not be decrypted`,
        { cause: error, reference: normalizedReference }
      )
    }
  }

  async delete(reference: SecretReference): Promise<void> {
    return this.#ordered(reference, () => this.#deleteSecret(reference))
  }

  async #deleteSecret(reference: SecretReference): Promise<void> {
    const normalizedReference = assertValidReference(reference)

    try {
      await unlink(this.#pathFor(normalizedReference))
    } catch (error) {
      if (isMissingFileError(error)) {
        throw missingSecretError(normalizedReference, error)
      }

      throw storageError('delete', normalizedReference, error)
    }
  }

  async has(reference: SecretReference): Promise<boolean> {
    const normalizedReference = assertValidReference(reference)

    try {
      await stat(this.#pathFor(normalizedReference))
      return true
    } catch (error) {
      if (isMissingFileError(error)) {
        return false
      }

      throw storageError('inspect', normalizedReference, error)
    }
  }

  #assertEncryptionAvailable(reference: string): void {
    let available = false
    try {
      available = this.#codec.isAvailable()
    } catch (error) {
      throw new SecretStoreError(
        'ENCRYPTION_UNAVAILABLE',
        'Encryption is unavailable; secret storage is disabled',
        { cause: error, reference }
      )
    }

    if (!available) {
      throw new SecretStoreError(
        'ENCRYPTION_UNAVAILABLE',
        'Encryption is unavailable; secret storage is disabled',
        { reference }
      )
    }
  }

  #pathFor(reference: string): string {
    const encodedReference = Buffer.from(reference, 'utf8').toString('base64url')
    const path = resolve(this.#root, `${encodedReference}.secret`)
    const relativePath = relative(this.#root, path)

    if (
      relativePath.length === 0 ||
      relativePath.startsWith('..') ||
      isAbsolute(relativePath)
    ) {
      throw new SecretStoreError(
        'INVALID_SECRET_REFERENCE',
        'Secret reference resolves outside the storage root',
        { reference }
      )
    }

    return path
  }

  async #writeAtomically(
    destination: string,
    ciphertext: Buffer,
    reference: string
  ): Promise<void> {
    try {
      await mkdir(this.#root, { recursive: true, mode: 0o700 })
      if (process.platform !== 'win32') {
        await chmod(this.#root, 0o700)
      }
    } catch (error) {
      throw storageError('prepare storage for', reference, error)
    }

    const temporaryPath = join(
      this.#root,
      `.${randomUUID()}.secret.tmp`
    )
    let temporaryExists = false

    try {
      const file = await open(temporaryPath, 'wx', 0o600)
      temporaryExists = true
      try {
        await file.writeFile(ciphertext)
        await file.sync()
        if (process.platform !== 'win32') {
          await file.chmod(0o600)
        }
      } finally {
        await file.close()
      }

      await atomicRename(temporaryPath, destination)
      temporaryExists = false
    } catch (error) {
      throw storageError('write', reference, error)
    } finally {
      if (temporaryExists) {
        await unlink(temporaryPath).catch(() => undefined)
      }
    }
  }
}

function assertValidReference(value: unknown): string {
  if (!isSecretReference(value)) {
    throw new SecretStoreError(
      'INVALID_SECRET_REFERENCE',
      'Secret reference must contain 1-128 ASCII letters, digits, underscores, or hyphens and must start with a letter or digit',
      typeof value === 'string' ? { reference: value } : {}
    )
  }

  return value
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  )
}

function missingSecretError(reference: string, cause: unknown): SecretStoreError {
  return new SecretStoreError(
    'SECRET_MISSING',
    `Secret ${reference} does not exist`,
    { cause, reference }
  )
}

function storageError(
  operation: string,
  reference: string,
  cause: unknown
): SecretStoreError {
  return new SecretStoreError(
    'STORAGE_IO_ERROR',
    `Could not ${operation} secret ${reference}`,
    { cause, reference }
  )
}
