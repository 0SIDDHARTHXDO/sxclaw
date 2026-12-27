import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { OpenAssistDatabase, ProviderRecord, ProviderVerificationRecord } from '@openassist/database'
import { createSecretReference, type EncryptedFileSecretStore, type SecretReference } from '@openassist/secure-storage'
import { modelMetadataSchema, type CreateProviderInput, type UpdateProviderInput, type ModelMetadata } from '@openassist/shared-contracts'
import { configuredProvider, setVisibleModels, setProviderReasoningCapabilities } from './provider-model-settings'
import type { ModelMetadata as AdapterModelMetadata } from '@openassist/providers'
import { normalizeProviderLabels, uniqueProviderLabel } from '@openassist/shared-contracts'

const discoverySchema = z.object({ revision: z.string().nullable(), attemptedAt: z.number(), succeeded: z.boolean() })
const discoveryKey = (id: string): string => `provider.registry.discovery.${id}`

const cleanupKey = 'provider.registry.pending-secret-cleanup'
const cleanupSchema = z.array(z.string().regex(/^provider-[a-zA-Z0-9_-]+$/u))
const revisionKey = (id: string): string => `provider.registry.revision.${id}`

export class ProviderRegistryError extends Error {
  constructor(readonly code: 'E-PROVIDER-DISABLED' | 'E-PROVIDER-NOT-FOUND' | 'E-PROVIDER-STALE' | 'E-PROVIDER-KEY-REQUIRED', message: string) {
    super(message)
    this.name = 'ProviderRegistryError'
  }
}

export interface ProviderSnapshot {
  readonly provider: ProviderRecord
  readonly revision: string | null
  readonly operation: 'models' | 'verification'
  readonly sequence: number
}

/** SQLite owns live references; immutable vault blobs are published only after encryption succeeds. */
export class ProviderRegistryService {
  readonly #database: OpenAssistDatabase
  readonly #secrets: Pick<EncryptedFileSecretStore, 'set' | 'delete' | 'has'>
  readonly #onChanged: () => void
  readonly #queues = new Map<string, Promise<unknown>>()
  readonly #sequences = new Map<string, number>()
  readonly #discoveries = new Map<string, Promise<ModelMetadata[]>>()
  readonly #loadModels: ((provider: ProviderRecord, signal: AbortSignal) => Promise<readonly AdapterModelMetadata[]>) | undefined
  readonly #now: () => number
  #refreshing: Promise<void> | undefined
  #recovery: Promise<void> | undefined

  constructor(options: {
    database: OpenAssistDatabase
    secrets: Pick<EncryptedFileSecretStore, 'set' | 'delete' | 'has'>
    onChanged?: () => void
    loadModels?: (provider: ProviderRecord, signal: AbortSignal) => Promise<readonly AdapterModelMetadata[]>
    now?: () => number
  }) {
    this.#database = options.database
    this.#secrets = options.secrets
    this.#onChanged = options.onChanged ?? (() => {})
    this.#loadModels = options.loadModels
    this.#now = options.now ?? Date.now
  }

  /** Repair older installations that already contain duplicate display labels. */
  normalizeLabels(): void {
    const updates = normalizeProviderLabels(this.#database.providers.list())
    if (updates.length === 0) return
    this.#database.connection.transaction(() => {
      for (const { id, label } of updates) this.#database.providers.update(id, { label })
    })()
    this.#notify()
  }

  #pending(): string[] {
    return this.#database.settings.get(cleanupKey, cleanupSchema) ?? []
  }

  #queueCleanup(reference: string): void {
    this.#database.settings.set(cleanupKey, [...new Set([...this.#pending(), reference])])
  }

  #forgetCleanup(reference: string): void {
    this.#database.settings.set(cleanupKey, this.#pending().filter(value => value !== reference))
  }

  async #cleanup(reference: string): Promise<void> {
    // Recovery never removes a blob still referenced by any provider, including legacy shared refs.
    if (this.#database.providers.list().some(provider => provider.keyRef === reference)) {
      this.#forgetCleanup(reference)
      return
    }
    try {
      const ref = createSecretReference(reference)
      if (await this.#secrets.has(ref)) await this.#secrets.delete(ref)
      this.#forgetCleanup(reference)
    } catch {
      // Keep the durable entry for next startup; a committed mutation stays successful.
    }
  }

  recover(): Promise<void> {
    this.#recovery ??= (async () => {
      for (const reference of this.#pending()) await this.#cleanup(reference)
    })()
    return this.#recovery
  }

  async #serialize<T>(id: string, operation: () => Promise<T>): Promise<T> {
    await this.recover()
    const previous = this.#queues.get(id) ?? Promise.resolve()
    const current = previous.catch(() => undefined).then(operation)
    this.#queues.set(id, current)
    try { return await current }
    finally { if (this.#queues.get(id) === current) this.#queues.delete(id) }
  }

  #require(id: string): ProviderRecord {
    const provider = this.#database.providers.get(id)
    if (provider === undefined) throw new ProviderRegistryError('E-PROVIDER-NOT-FOUND', 'Provider was not found.')
    return provider
  }

  #changed(id: string): void {
    this.#database.settings.set(revisionKey(id), randomUUID())
  }

  #notify(): void {
    try { this.#onChanged() } catch { /* A renderer closing cannot roll back a committed mutation. */ }
  }

  async #stageSecret(id: string, apiKey: string | undefined): Promise<SecretReference | undefined> {
    if (apiKey === undefined) return undefined
    const reference = createSecretReference(`provider-${id}-${randomUUID()}`)
    // A crash on either side of the vault write leaves a recoverable, unreferenced entry.
    this.#queueCleanup(reference)
    try { await this.#secrets.set(reference, apiKey) }
    catch (error) { await this.#cleanup(reference); throw error }
    return reference
  }

  async create(input: CreateProviderInput): Promise<ProviderRecord> {
    const id = randomUUID()
    return this.#serialize(id, async () => {
      const reference = await this.#stageSecret(id, input.apiKey)
      let provider: ProviderRecord
      try {
        provider = this.#database.connection.transaction(() => {
          const label = uniqueProviderLabel(input.label, this.#database.providers.list())
          const created = this.#database.providers.create({ id, kind: input.kind, label,
            ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
            ...(input.defaultModel === undefined ? {} : { defaultModel: input.defaultModel }),
            ...(reference === undefined ? {} : { keyRef: reference }) })
          if (input.reasoningCapabilities !== undefined) setProviderReasoningCapabilities(this.#database, id, input.reasoningCapabilities)
          this.#changed(id)
          if (reference !== undefined) this.#forgetCleanup(reference)
          return created
        })()
      } catch (error) { if (reference !== undefined) await this.#cleanup(reference); throw error }
      this.#notify()
      return provider
    })
  }

  async update(input: UpdateProviderInput): Promise<ProviderRecord> {
    return this.#serialize(input.id, async () => {
      const existing = this.#require(input.id)
      if (existing.keyRef && input.apiKey === undefined && input.baseUrl && input.baseUrl !== existing.baseUrl &&
          (!existing.baseUrl || new URL(input.baseUrl).origin !== new URL(existing.baseUrl).origin)) {
        throw new ProviderRegistryError('E-PROVIDER-KEY-REQUIRED', 'Enter the API key for the new provider address before saving.')
      }
      const reference = await this.#stageSecret(existing.id, input.apiKey)
      const identityChanged = reference !== undefined || (input.baseUrl !== undefined && input.baseUrl !== existing.baseUrl)
      let provider: ProviderRecord
      try {
        provider = this.#database.connection.transaction(() => {
          const label = input.label === undefined ? undefined
            : uniqueProviderLabel(input.label, this.#database.providers.list(), existing.id)
          const updated = this.#database.providers.update(existing.id, {
            ...(label === undefined ? {} : { label }),
            ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
            ...(input.defaultModel === undefined ? {} : { defaultModel: input.defaultModel }),
            ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
            ...(reference === undefined ? {} : { keyRef: reference }),
            ...(identityChanged ? { modelsCache: null, verification: null } : {})
          })
          if (updated === undefined) throw new ProviderRegistryError('E-PROVIDER-NOT-FOUND', 'Provider was not found.')
          if (input.reasoningCapabilities !== undefined) setProviderReasoningCapabilities(this.#database, existing.id, input.reasoningCapabilities)
          if (input.baseUrl !== undefined && input.baseUrl !== existing.baseUrl) {
            setVisibleModels(this.#database, existing.id, [])
          } else if (input.visibleModels !== undefined) {
            setVisibleModels(this.#database, existing.id, input.visibleModels)
          }
          // A display preference must not invalidate a running discovery or trigger a new request.
          if (Object.keys(input).some(key => key !== 'id' && key !== 'visibleModels')) this.#changed(existing.id)
          if (reference !== undefined) {
            this.#forgetCleanup(reference)
            if (existing.keyRef !== null) this.#queueCleanup(existing.keyRef)
          }
          return updated
        })()
      } catch (error) { if (reference !== undefined) await this.#cleanup(reference); throw error }
      this.#notify()
      if (reference !== undefined && existing.keyRef !== null) await this.#cleanup(existing.keyRef)
      return provider
    })
  }

  async delete(id: string, requireCleanup = false): Promise<void> {
    return this.#serialize(id, async () => {
      const provider = this.#require(id)
      this.#database.connection.transaction(() => {
        if (!this.#database.providers.delete(id)) throw new ProviderRegistryError('E-PROVIDER-NOT-FOUND', 'Provider was not found.')
        setProviderReasoningCapabilities(this.#database, id, null)
        setVisibleModels(this.#database, id, [])
        this.#changed(id)
        if (provider.keyRef !== null) this.#queueCleanup(provider.keyRef)
      })()
      this.#notify()
      if (provider.keyRef !== null) {
        await this.#cleanup(provider.keyRef)
        if (requireCleanup && this.#pending().includes(provider.keyRef)) throw new Error('Key cleanup is pending')
      }
    })
  }

  snapshot(id: string, operation: ProviderSnapshot['operation']): ProviderSnapshot {
    const provider = this.#require(id)
    if (!provider.enabled) throw new ProviderRegistryError('E-PROVIDER-DISABLED', 'Turn on this provider in Settings to use its models.')
    const key = `${id}/${operation}`
    const sequence = (this.#sequences.get(key) ?? 0) + 1
    this.#sequences.set(key, sequence)
    return { provider, revision: this.#database.settings.get(revisionKey(id), z.string()) ?? null, operation, sequence }
  }

  #assertCurrent(snapshot: ProviderSnapshot): void {
    const current = this.#database.providers.get(snapshot.provider.id)
    const revision = this.#database.settings.get(revisionKey(snapshot.provider.id), z.string()) ?? null
    if (current === undefined || revision !== snapshot.revision || current.keyRef !== snapshot.provider.keyRef ||
      current.baseUrl !== snapshot.provider.baseUrl || current.kind !== snapshot.provider.kind || current.enabled !== snapshot.provider.enabled ||
      this.#sequences.get(`${snapshot.provider.id}/${snapshot.operation}`) !== snapshot.sequence) {
      throw new ProviderRegistryError('E-PROVIDER-STALE', 'Provider settings changed while the request was running. Refresh and try again.')
    }
  }

  async discover(id: string): Promise<ModelMetadata[]> {
    if (this.#loadModels === undefined) throw new Error('Model discovery is not configured')
    this.#require(id)
    const revision = this.#database.settings.get(revisionKey(id), z.string()) ?? null
    const key = `${id}/${revision ?? 'legacy'}`
    const inFlight = this.#discoveries.get(key)
    if (inFlight !== undefined) return inFlight
    const snapshot = this.snapshot(id, 'models')
    const loadModels = this.#loadModels
    const request = (async () => {
      this.#database.settings.set(discoveryKey(id), { revision: snapshot.revision, attemptedAt: this.#now(), succeeded: false })
      const models = this.saveModels(snapshot, await loadModels(snapshot.provider, AbortSignal.timeout(50_000)))
      this.#database.settings.set(discoveryKey(id), { revision: snapshot.revision, attemptedAt: this.#now(), succeeded: true })
      return models
    })()
    this.#discoveries.set(key, request)
    try { return await request }
    finally { if (this.#discoveries.get(key) === request) this.#discoveries.delete(key) }
  }

  /** One serial refresh pass, cached across windows/restarts; no generation or project data is sent. */
  refreshStale(): Promise<void> {
    if (this.#loadModels === undefined) return Promise.resolve()
    if (this.#refreshing !== undefined) return this.#refreshing
    const work = (async () => {
      for (const provider of this.#database.providers.list()) {
        if (!configuredProvider(provider)) continue
        const revision = this.#database.settings.get(revisionKey(provider.id), z.string()) ?? null
        const last = this.#database.settings.get(discoveryKey(provider.id), discoverySchema)
        // Automatic refresh only re-reads a catalog that was fetched before. A provider that has
        // never been discovered is left to the explicit "Fetch models" action, so saving settings
        // never issues an unsolicited network request.
        if (last === undefined) continue
        const age = this.#now() - last.attemptedAt
        const interval = last.succeeded ? 6 * 60 * 60 * 1000 : 60 * 1000
        if (last.revision === revision && age >= 0 && age < interval) continue
        try { await this.discover(provider.id) } catch { /* Manual Fetch exposes the error; configured models remain selectable. */ }
      }
    })()
    this.#refreshing = work
    void work.finally(() => { if (this.#refreshing === work) this.#refreshing = undefined }).catch(() => undefined)
    return work
  }

  saveModels(snapshot: ProviderSnapshot, input: readonly AdapterModelMetadata[]): ModelMetadata[] {
    const models = z.array(modelMetadataSchema).max(500).parse(input)
    const unique = [...new Map(models.map(model => [model.id, model])).values()]
    this.#database.connection.transaction(() => {
      this.#assertCurrent(snapshot)
      this.#database.providers.update(snapshot.provider.id, { modelsCache: JSON.parse(JSON.stringify(unique)) })
    })()
    this.#notify()
    return unique
  }

  saveVerification(snapshot: ProviderSnapshot, verification: ProviderVerificationRecord): void {
    this.#database.connection.transaction(() => {
      this.#assertCurrent(snapshot)
      this.#database.providers.update(snapshot.provider.id, { verification })
    })()
    this.#notify()
  }
}
