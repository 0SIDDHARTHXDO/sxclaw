/**
 * Session M — extension-scoped secrets and JSON state.
 *
 * Secret values never enter SQLite, renderer events or logs: they use the existing
 * encrypted secret store, addressed by a deterministic reference hashed from
 * (extension id, key). SQLite only keeps a reference index so uninstall can clean
 * up the right files. State is JSON in the versioned extension_state table, scoped
 * by extension + 'global'|'workspace' + workspace id.
 */

import { createHash } from 'node:crypto'
import type { ExtensionRuntimeStateRepository, ExtensionStateScope } from '@openassist/database'
import { createSecretReference, SecretStoreError, type EncryptedFileSecretStore } from '@openassist/secure-storage'

export type ExtensionStateValue = string | number | boolean | null | ExtensionStateValue[] | { [key: string]: ExtensionStateValue }

export interface ExtensionStateSnapshot {
  readonly global: Readonly<Record<string, ExtensionStateValue>>
  readonly workspace: Readonly<Record<string, ExtensionStateValue>>
  readonly workspaceId: string
}

const MAX_STATE_KEY = 200
const MAX_STATE_BYTES = 64 * 1024
const MAX_STATE_KEYS = 500
const MAX_SNAPSHOT_BYTES = 1024 * 1024
const MAX_SECRET_KEY = 200
const MAX_SECRET_BYTES = 64 * 1024

const keyIsValid = (key: unknown): key is string =>
  typeof key === 'string' && key.length > 0 && key.length <= MAX_STATE_KEY && !/[\u0000\u0001]/u.test(key)

/** Deterministic reference; the caller cannot choose which extension's file it reads. */
const secretReference = (extensionId: string, key: string): string =>
  `ext-${createHash('sha256').update(`${extensionId}\u0000${key}`, 'utf8').digest('hex')}`

export class ExtensionRuntimeStateService {
  readonly #repository: ExtensionRuntimeStateRepository
  readonly #secrets: EncryptedFileSecretStore

  constructor(repository: ExtensionRuntimeStateRepository, secrets: EncryptedFileSecretStore) {
    this.#repository = repository
    this.#secrets = secrets
  }

  #workspaceKey(scope: ExtensionStateScope, workspaceId: string | null): string {
    return scope === 'workspace' ? (workspaceId ?? '') : ''
  }

  #parse(valueJson: string): ExtensionStateValue | undefined {
    try {
      return JSON.parse(valueJson) as ExtensionStateValue
    } catch {
      return undefined
    }
  }

  /** Snapshot loaded at host activation; `get()` in the extension stays synchronous. */
  snapshot(extensionId: string, workspaceId: string | null): ExtensionStateSnapshot {
    const read = (scope: ExtensionStateScope): Record<string, ExtensionStateValue> => {
      const out: Record<string, ExtensionStateValue> = Object.create(null)
      let bytes = 0
      for (const row of this.#repository.listState(extensionId, scope, this.#workspaceKey(scope, workspaceId))) {
        const value = this.#parse(row.valueJson)
        if (value === undefined) continue
        const cost = Buffer.byteLength(row.valueJson) + Buffer.byteLength(row.key)
        if (bytes + cost > MAX_SNAPSHOT_BYTES) continue
        bytes += cost
        out[row.key] = value
      }
      return out
    }
    return {
      global: read('global'),
      workspace: read('workspace'),
      workspaceId: workspaceId ?? ''
    }
  }

  get(extensionId: string, scope: ExtensionStateScope, workspaceId: string | null, key: string, fallback: ExtensionStateValue | undefined): ExtensionStateValue | undefined {
    const row = this.#repository.getState(extensionId, scope, this.#workspaceKey(scope, workspaceId), key)
    if (row === undefined) return fallback
    const value = this.#parse(row.valueJson)
    return value === undefined ? fallback : value
  }

  /** `undefined` removes the key (VS Code Memento update semantics). */
  update(extensionId: string, scope: ExtensionStateScope, workspaceId: string | null, key: string, value: ExtensionStateValue | undefined): void {
    if (!keyIsValid(key)) throw new Error('State keys must be 1-200 characters with no control delimiters.')
    const ws = this.#workspaceKey(scope, workspaceId)
    if (value === undefined) {
      this.#repository.removeState(extensionId, scope, ws, key)
      return
    }
    let serialized: string
    try {
      serialized = JSON.stringify(value)
    } catch {
      throw new Error('State values must be JSON-serializable.')
    }
    if (typeof serialized !== 'string' || Buffer.byteLength(serialized) > MAX_STATE_BYTES) throw new Error('State values are limited to 64 KB.')
    const other = this.#repository.listState(extensionId, scope, ws).filter(row => row.key !== key)
    if (other.length >= MAX_STATE_KEYS) {
      throw new Error(`An extension may store at most ${MAX_STATE_KEYS} keys in one scope.`)
    }
    const used = other.reduce((sum, row) => sum + Buffer.byteLength(row.valueJson) + Buffer.byteLength(row.key), 0)
    if (used + Buffer.byteLength(key) + Buffer.byteLength(serialized) > MAX_SNAPSHOT_BYTES) {
      throw new Error('This extension has reached its 1 MB state limit. Remove unused keys and retry.')
    }
    this.#repository.setState(extensionId, scope, ws, key, serialized, Date.now())
  }

  keys(extensionId: string, scope: ExtensionStateScope, workspaceId: string | null): string[] {
    return this.#repository.listState(extensionId, scope, this.#workspaceKey(scope, workspaceId)).map((row) => row.key)
  }

  async getSecret(extensionId: string, key: string): Promise<string | undefined> {
    if (!keyIsValid(key) || key.length > MAX_SECRET_KEY) throw new Error('Secret keys must be 1-200 characters.')
    try {
      return await this.#secrets.get(createSecretReference(secretReference(extensionId, key)))
    } catch (error) {
      if (error instanceof SecretStoreError && (error.code === 'SECRET_MISSING' || error.code === 'ENCRYPTION_UNAVAILABLE')) return undefined
      throw error
    }
  }

  async storeSecret(extensionId: string, key: string, value: string): Promise<void> {
    if (!keyIsValid(key) || key.length > MAX_SECRET_KEY) throw new Error('Secret keys must be 1-200 characters.')
    if (typeof value !== 'string' || Buffer.byteLength(value) > MAX_SECRET_BYTES) throw new Error('Secret values are limited to 64 KB.')
    const reference = secretReference(extensionId, key)
    try {
      await this.#secrets.set(createSecretReference(reference), value)
      this.#repository.addSecretKey(extensionId, reference, Date.now())
    } catch (error) {
      await this.#secrets.delete(createSecretReference(reference)).catch(() => undefined)
      throw error
    }
  }

  async deleteSecret(extensionId: string, key: string): Promise<void> {
    if (!keyIsValid(key) || key.length > MAX_SECRET_KEY) throw new Error('Secret keys must be 1-200 characters.')
    const reference = secretReference(extensionId, key)
    await this.#secrets.delete(createSecretReference(reference)).catch((error: unknown) => {
      if (error instanceof SecretStoreError && error.code === 'SECRET_MISSING') return
      throw error
    })
    this.#repository.removeSecretKey(extensionId, reference)
  }

  /** Uninstall policy: remove state and every indexed encrypted secret. */
  async removeAllForExtension(extensionId: string): Promise<void> {
    const references = this.#repository.secretKeys(extensionId)
    for (const reference of references) {
      await this.#secrets.delete(createSecretReference(reference)).catch(() => undefined)
    }
    this.#repository.removeAllSecretKeys(extensionId)
    this.#repository.removeAllState(extensionId)
  }
}
