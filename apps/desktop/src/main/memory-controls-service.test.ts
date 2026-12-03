import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { MemoryService } from '@openassist/memory'
import type { ChatRequest, ModelAdapter } from '@openassist/providers'
import type { MemoryManageInput, MemoryManageResult } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryControlsService } from './memory-controls-service'
import { ChatService } from './chat-service'

const databases: OpenAssistDatabase[] = []
const roots: string[] = []
afterEach(async () => {
  for (const database of databases.splice(0)) database.close()
  for (const root of roots.splice(0)) await rm(root, { force: true, recursive: true })
})
const success = (result: MemoryManageResult) => {
  if (!result.ok) throw new Error(result.error.message)
  return result.data
}
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-memory-controls-'))
  roots.push(root)
  const path = join(root, 'app.sqlite')
  const database = openDatabase(path)
  databases.push(database)
  let workspace: string | null = 'workspace-a'
  let now = 1000
  const controls: MemoryControlsService = new MemoryControlsService(database, () => workspace, (text) => memory.redact(text), () => now)
  const memory: MemoryService = new MemoryService({ rootDirectory: join(root, 'memory'), contextEnabled: () => controls.contextEnabled(), getContextItems: () => controls.contextItems() })
  await memory.initialize()
  const manage = (input: MemoryManageInput) => success(controls.manage(input))
  return { root, path, database, memory, controls, manage, switchWorkspace: (next: string | null) => { workspace = next }, advance: (ms: number) => { now += ms } }
}

describe('Explicit memory controls and future context exclusion', () => {
  it('persists scopes, enabled state and deletion across restart without guessing workspace access', async () => {
    const f = await fixture()
    f.manage({ action: 'create', scope: 'global', text: 'Global convention' })
    const workspaceNote = f.manage({ action: 'create', scope: 'workspace', text: 'Workspace A convention' }).items.find((item) => item.scope === 'workspace')!
    expect(await f.memory.buildSystemContext()).toContain('Workspace A convention')
    f.switchWorkspace('workspace-b')
    expect(f.manage({ action: 'list' }).items.map((item) => item.text)).toEqual(['Global convention'])
    expect(await f.memory.buildSystemContext()).not.toContain('Workspace A convention')
    expect(f.controls.manage({ action: 'update', id: workspaceNote.id, enabled: false }).ok).toBe(false)
    f.switchWorkspace('workspace-a')
    f.manage({ action: 'update', id: workspaceNote.id, enabled: false })
    expect(await f.memory.buildSystemContext()).not.toContain('Workspace A convention')
    f.database.close()
    const reopened = openDatabase(f.path)
    databases.push(reopened)
    const controls = new MemoryControlsService(reopened, () => 'workspace-a', (text) => text)
    expect(controls.contextItems().map((item) => item.text)).toEqual(['Global convention'])
    success(controls.manage({ action: 'delete', id: workspaceNote.id }))
    expect(reopened.memoryItems.get(workspaceNote.id)).toBeUndefined()
  })

  it('hard deletes immediately, offers a real 10-second undo, and expires the token', async () => {
    const f = await fixture()
    const item = f.manage({ action: 'create', scope: 'global', text: 'Delete marker' }).items[0]!
    const removed = f.manage({ action: 'delete', id: item.id })
    expect(f.database.memoryItems.get(item.id)).toBeUndefined()
    expect(await f.memory.buildSystemContext()).not.toContain('Delete marker')
    const undo = removed.undo!
    f.advance(9999)
    f.manage({ action: 'undo', token: undo.token })
    expect(await f.memory.buildSystemContext()).toContain('Delete marker')
    expect(f.controls.manage({ action: 'undo', token: undo.token }).ok).toBe(false)
    const next = f.manage({ action: 'delete', id: item.id }).undo!
    f.advance(10000)
    expect(f.controls.manage({ action: 'undo', token: next.token })).toMatchObject({ ok: false, error: { message: expect.stringContaining('expired') } })
    expect(f.database.memoryItems.get(item.id)).toBeUndefined()
  })

  it('global and per-workspace switches exclude legacy files and daily notes as well as items', async () => {
    const f = await fixture()
    await f.memory.writeFile({ kind: 'MEMORY', content: 'Legacy memory marker' })
    await f.memory.appendDaily({ text: 'Daily memory marker' })
    f.manage({ action: 'create', scope: 'global', text: 'Explicit memory marker' })
    f.manage({ action: 'policy', workspaceEnabled: false })
    expect(await f.memory.buildSystemContext()).toBe('')
    f.switchWorkspace('workspace-b')
    expect(await f.memory.buildSystemContext()).toContain('Legacy memory marker')
    f.manage({ action: 'policy', enabled: false })
    expect(await f.memory.buildSystemContext()).toBe('')
    f.switchWorkspace('workspace-a')
    f.manage({ action: 'policy', enabled: true })
    expect(await f.memory.buildSystemContext()).toBe('')
    f.manage({ action: 'policy', workspaceEnabled: true })
    expect(await f.memory.buildSystemContext()).toContain('Daily memory marker')
    expect(await f.memory.buildSystemContext()).toContain('Explicit memory marker')
    f.database.close()
    const reopened = openDatabase(f.path)
    databases.push(reopened)
    expect(new MemoryControlsService(reopened, () => 'workspace-a', (text) => text).policy()).toEqual({ enabled: true, workspaceEnabled: true })
  })

  it('exports/imports validated JSON, binds target workspace, redacts before storage and rejects invalid batches', async () => {
    const f = await fixture()
    f.manage({ action: 'create', scope: 'workspace', text: `Private token sk-${'x'.repeat(24)}` })
    const json = f.manage({ action: 'export' }).exportJson!
    expect(json).not.toContain('x'.repeat(24))
    expect(f.database.connection.prepare('SELECT text FROM memory_items').all()).toEqual([{ text: 'Private token [redacted]' }])
    f.switchWorkspace('workspace-b')
    f.manage({ action: 'import', document: JSON.parse(json) })
    expect(f.manage({ action: 'list' }).items).toHaveLength(1)
    const before = f.database.connection.prepare('SELECT COUNT(*) AS n FROM memory_items').get()
    expect(f.controls.manage({ action: 'import', document: { version: 1, items: [{ scope: 'global', text: 'valid', enabled: true }, { scope: 'global', text: '', enabled: true }] } }).ok).toBe(false)
    expect(f.database.connection.prepare('SELECT COUNT(*) AS n FROM memory_items').get()).toEqual(before)
    f.switchWorkspace(null)
    expect(f.controls.manage({ action: 'create', scope: 'workspace', text: 'blocked' }).ok).toBe(false)
    expect(f.controls.manage({ action: 'import', document: JSON.parse(json) }).ok).toBe(false)
  })

  it('disabled/deleted items never enter the next actual ChatService assembled provider request', async () => {
    const f = await fixture()
    const item = f.manage({ action: 'create', scope: 'global', text: 'UNIQUE_MEMORY_MARKER' }).items[0]!
    const providerId = randomUUID()
    f.database.providers.create({ id: providerId, kind: 'local', label: 'Deterministic context test', defaultModel: 'fixture', verification: { modelId: 'fixture', verifiedAt: 1, latencyMs: 1, capabilities: ['generation', 'streaming'] } })
    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = { id: 'fixture', label: 'Fixture', baseUrl: 'http://127.0.0.1', listModels: async () => [], streamChat: async function* (request) { requests.push(request); yield { type: 'text_delta', text: 'Context fixture response' }; yield { type: 'finish', reason: 'stop' } } }
    const chat = new ChatService({ database: f.database, createAdapter: async () => adapter, getMemoryContext: () => f.memory.buildSystemContext() })
    const send = async (service = chat) => {
      let done = false
      const result = await service.send({ providerId, model: 'fixture', content: 'Test context assembly' }, (event) => { if (event.type === 'completed') done = true })
      expect(result.ok).toBe(true)
      await vi.waitFor(() => expect(done).toBe(true))
      return JSON.stringify(requests.at(-1)?.messages)
    }
    expect(await send()).toContain('UNIQUE_MEMORY_MARKER')
    f.manage({ action: 'update', id: item.id, enabled: false })
    expect(await send()).not.toContain('UNIQUE_MEMORY_MARKER')
    f.manage({ action: 'update', id: item.id, enabled: true })
    f.manage({ action: 'delete', id: item.id })
    expect(await send()).not.toContain('UNIQUE_MEMORY_MARKER')
    f.database.close()
    const reopened = openDatabase(f.path)
    databases.push(reopened)
    const controls = new MemoryControlsService(reopened, () => 'workspace-a', (text) => text)
    const memory = new MemoryService({ rootDirectory: join(f.root, 'memory'), contextEnabled: () => controls.contextEnabled(), getContextItems: () => controls.contextItems() })
    await memory.initialize()
    const restartedChat = new ChatService({ database: reopened, createAdapter: async () => adapter, getMemoryContext: () => memory.buildSystemContext() })
    expect(await send(restartedChat)).not.toContain('UNIQUE_MEMORY_MARKER')
  })
})
