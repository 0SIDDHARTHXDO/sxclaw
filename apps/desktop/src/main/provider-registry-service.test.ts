import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { SecretReference } from '@openassist/secure-storage'
import { visibleModels } from './provider-model-settings'
import { ProviderRegistryService } from './provider-registry-service'

const roots: string[] = []
const databases: OpenAssistDatabase[] = []
afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-registry-'))
  roots.push(root)
  const database = openDatabase(join(root, 'test.sqlite'))
  databases.push(database)
  const blobs = new Map<string, string>()
  const secrets = {
    set: vi.fn(async (ref: SecretReference, value: string) => { blobs.set(ref, value) }),
    has: vi.fn(async (ref: SecretReference) => blobs.has(ref)),
    delete: vi.fn(async (ref: SecretReference) => { blobs.delete(ref) })
  }
  const changed = vi.fn()
  const service = new ProviderRegistryService({ database, secrets, onChanged: changed })
  return { database, blobs, secrets, changed, service }
}
const input = { kind: 'custom' as const, label: 'Fixture endpoint', baseUrl: 'https://fixture.invalid/v1', apiKey: 'fixture-old-key', defaultModel: 'manual-model' }

describe('ProviderRegistryService', () => {
  it('isolates concurrent saves and display choices without invalidating model discovery', async () => {
    const { service, database } = fixture()
    const create = () => service.create({ ...input, label: 'Custom endpoint 1' })
    const [a, b] = await Promise.all([create(), create()])
    expect([a.label, b.label].sort()).toEqual(['Custom endpoint 1', 'Custom endpoint 2'])
    const snapshot = service.snapshot(a.id, 'models')
    await service.update({ id: a.id, visibleModels: ['vendor/shared'] })
    service.saveModels(snapshot, [{ id: 'vendor/shared', name: 'Shared' }])
    service.normalizeLabels()
    expect(visibleModels(database, a.id)).toEqual(['vendor/shared'])
    expect(visibleModels(database, b.id)).toEqual([])
    expect(database.providers.get(a.id)?.label).toBe(a.label)
    await service.update({ id: a.id, baseUrl: 'https://fixture.invalid/v2' })
    expect(visibleModels(database, a.id)).toEqual([])
    await service.delete(b.id)
    expect(database.providers.get(a.id)?.label).toBe(a.label)
  })

  it('rotates with immutable references, clears old discovery, and broadcasts committed changes', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.database.providers.update(old.id, { modelsCache: [{ id: 'old-model', name: 'Old' }], verification: { modelId: 'old-model', verifiedAt: 1, latencyMs: 1, capabilities: [] } })
    const updated = await f.service.update({ id: old.id, apiKey: 'fixture-new-key' })
    expect(updated.keyRef).not.toBe(old.keyRef)
    expect(updated.modelsCache).toBeNull()
    expect(updated.verification).toBeUndefined()
    expect(f.blobs.get(updated.keyRef!)).toBe('fixture-new-key')
    expect(f.blobs.has(old.keyRef!)).toBe(false)
    expect(f.changed).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(f.database.providers.list())).not.toContain('fixture-new-key')
  })

  it('keeps the live credential and metadata when the SQL update fails', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.database.connection.exec("CREATE TRIGGER reject_provider_update BEFORE UPDATE ON providers BEGIN SELECT RAISE(ABORT, 'fixture failure'); END")
    await expect(f.service.update({ id: old.id, apiKey: 'new-key' })).rejects.toThrow()
    expect(f.database.providers.get(old.id)).toEqual(old)
    expect([...f.blobs.entries()]).toEqual([[old.keyRef, input.apiKey]])
    expect(f.changed).toHaveBeenCalledTimes(1)
  })

  it('rolls back create and staged ciphertext if a settings write fails', async () => {
    const f = fixture()
    f.database.connection.exec("CREATE TRIGGER reject_revision BEFORE INSERT ON settings WHEN NEW.key LIKE 'provider.registry.revision.%' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END")
    await expect(f.service.create(input)).rejects.toThrow()
    expect(f.database.providers.list()).toEqual([])
    expect(f.blobs.size).toBe(0)
    expect(f.changed).not.toHaveBeenCalled()
  })

  it('never removes a live key when deleting its SQL row fails', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.database.connection.exec("CREATE TRIGGER reject_provider_delete BEFORE DELETE ON providers BEGIN SELECT RAISE(ABORT, 'fixture failure'); END")
    await expect(f.service.delete(old.id)).rejects.toThrow()
    expect(f.database.providers.get(old.id)).toEqual(old)
    expect(f.blobs.get(old.keyRef!)).toBe(input.apiKey)
    expect(f.secrets.delete).not.toHaveBeenCalled()
  })

  it('reports deferred vault removal for a privacy reset and retries on restart', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.secrets.delete.mockRejectedValueOnce(new Error('fixture vault locked'))
    await expect(f.service.delete(old.id, true)).rejects.toThrow('cleanup is pending')
    expect(f.database.providers.get(old.id)).toBeUndefined()
    await new ProviderRegistryService({ database: f.database, secrets: f.secrets }).recover()
    expect(f.blobs.size).toBe(0)
  })

  it('retries post-commit cleanup after restart without misreporting deletion as failed', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.secrets.delete.mockRejectedValueOnce(new Error('fixture vault locked'))
    await expect(f.service.delete(old.id)).resolves.toBeUndefined()
    expect(f.database.providers.get(old.id)).toBeUndefined()
    expect(f.blobs.has(old.keyRef!)).toBe(true)
    await new ProviderRegistryService({ database: f.database, secrets: f.secrets }).recover()
    expect(f.blobs.size).toBe(0)
  })

  it('cleans interrupted staging while preserving referenced blobs on restart', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.blobs.set('provider-orphan', 'staged-key')
    f.database.settings.set('provider.registry.pending-secret-cleanup', [old.keyRef, 'provider-orphan'])
    await new ProviderRegistryService({ database: f.database, secrets: f.secrets }).recover()
    expect([...f.blobs.keys()]).toEqual([old.keyRef])
  })

  it('serializes two rotations and a deletion without losing or resurrecting a provider', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    const first = f.service.update({ id: old.id, apiKey: 'second' })
    const second = f.service.update({ id: old.id, apiKey: 'third' })
    const remove = f.service.delete(old.id)
    const [a, b] = await Promise.all([first, second, remove])
    expect(a.keyRef).not.toBe(b.keyRef)
    expect(f.database.providers.get(old.id)).toBeUndefined()
    expect(f.blobs.size).toBe(0)
  })

  it('fences discovery after rotation, endpoint ABA changes, newer fetches and deletion', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    const rotated = f.service.snapshot(old.id, 'models')
    await f.service.update({ id: old.id, apiKey: 'new' })
    expect(() => f.service.saveModels(rotated, [])).toThrow(expect.objectContaining({ code: 'E-PROVIDER-STALE' }))
    const aba = f.service.snapshot(old.id, 'models')
    await expect(f.service.update({ id: old.id, baseUrl: 'https://other.invalid/v1' })).rejects.toMatchObject({ code: 'E-PROVIDER-KEY-REQUIRED' })
    await f.service.update({ id: old.id, baseUrl: 'https://other.invalid/v1', apiKey: 'other-provider-key' })
    await f.service.update({ id: old.id, baseUrl: input.baseUrl, apiKey: 'new' })
    expect(() => f.service.saveModels(aba, [])).toThrow(expect.objectContaining({ code: 'E-PROVIDER-STALE' }))
    const first = f.service.snapshot(old.id, 'models')
    const second = f.service.snapshot(old.id, 'models')
    f.service.saveModels(second, [{ id: 'actual-id', name: 'Actual display name' }])
    expect(() => f.service.saveModels(first, [])).toThrow(expect.objectContaining({ code: 'E-PROVIDER-STALE' }))
    expect(f.database.providers.get(old.id)?.modelsCache).toEqual([{ id: 'actual-id', name: 'Actual display name' }])
    const deleted = f.service.snapshot(old.id, 'verification')
    await f.service.delete(old.id)
    expect(() => f.service.saveVerification(deleted, { modelId: 'x', verifiedAt: 1, latencyMs: 1, capabilities: [] })).toThrow(expect.objectContaining({ code: 'E-PROVIDER-STALE' }))
  })

  it('deduplicates actual discovery, bounds automatic retries, and keeps cache across service restarts', async () => {
    const f = fixture()
    const provider = await f.service.create(input)
    let now = 1000
    let resolve!: (models: { id: string; name: string }[]) => void
    const loadModels = vi.fn(() => new Promise<{ id: string; name: string }[]>(done => { resolve = done }))
    const options = { database: f.database, secrets: f.secrets, loadModels, now: () => now }
    const service = new ProviderRegistryService(options)
    // A provider that was never discovered is left to the explicit Fetch action: saving
    // settings (which triggers this pass) must not issue an unsolicited network request.
    await service.refreshStale()
    expect(loadModels).not.toHaveBeenCalled()
    const auto = service.discover(provider.id)
    const manual = service.discover(provider.id)
    expect(loadModels).toHaveBeenCalledTimes(1)
    resolve([{ id: 'real-catalog-id', name: 'Readable catalog name' }])
    await auto
    expect(await manual).toEqual([{ id: 'real-catalog-id', name: 'Readable catalog name' }])
    await new ProviderRegistryService(options).refreshStale()
    expect(loadModels).toHaveBeenCalledTimes(1)
    now += 6 * 60 * 60 * 1000
    const refresh = service.refreshStale()
    expect(loadModels).toHaveBeenCalledTimes(2)
    resolve([{ id: 'new-catalog-id', name: 'New catalog' }])
    await refresh
    expect(f.database.providers.get(provider.id)?.modelsCache).toEqual([{ id: 'new-catalog-id', name: 'New catalog' }])
  })

  it('throttles automatic discovery errors without disabling configured models', async () => {
    const f = fixture()
    const provider = await f.service.create(input)
    let now = 1000
    const loadModels = vi.fn(async () => { throw new Error('fixture endpoint unavailable') })
    const service = new ProviderRegistryService({ database: f.database, secrets: f.secrets, loadModels, now: () => now })
    await service.refreshStale()
    await service.refreshStale()
    expect(loadModels).not.toHaveBeenCalled()
    await expect(service.discover(provider.id)).rejects.toThrow('fixture endpoint unavailable')
    expect(loadModels).toHaveBeenCalledTimes(1)
    expect(f.database.providers.get(provider.id)?.defaultModel).toBe('manual-model')
    // Failed automatic retries stay throttled to one per minute; the manual action is immediate.
    await service.refreshStale()
    expect(loadModels).toHaveBeenCalledTimes(1)
    now += 60_000
    await service.refreshStale()
    expect(loadModels).toHaveBeenCalledTimes(2)
    await expect(service.discover(provider.id)).rejects.toThrow('fixture endpoint unavailable')
    expect(loadModels).toHaveBeenCalledTimes(3)
  })

  it('preserves discovery and verification on an unchanged URL or default-only edit', async () => {
    const f = fixture()
    const old = await f.service.create(input)
    f.service.saveModels(f.service.snapshot(old.id, 'models'), [{ id: 'catalog-id', name: 'Catalog' }])
    const result = await f.service.update({ id: old.id, baseUrl: input.baseUrl, defaultModel: 'manual-other' })
    expect(result.modelsCache).toEqual([{ id: 'catalog-id', name: 'Catalog' }])
    expect(result.defaultModel).toBe('manual-other')
  })
})
