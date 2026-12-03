import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { ChatRequest, ModelAdapter, StreamEvent } from '@openassist/providers'
import { runActionInputSchema, runActionResultSchema, type ChatEvent, type ChatStart, type Workspace } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatService } from './chat-service'

const directories: string[] = []
const databases: OpenAssistDatabase[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'run-actions-'))
  directories.push(directory)
  const path = join(directory, 'test.sqlite')
  const database = openDatabase(path)
  databases.push(database)
  const providerId = randomUUID()
  database.providers.create({ id: providerId, kind: 'local', label: 'Local', defaultModel: 'verified-model',
    verification: { modelId: 'verified-model', verifiedAt: 1, latencyMs: 1, capabilities: ['generation', 'streaming'] } })
  const requests: ChatRequest[] = []
  let failStream = false
  let hang = false
  let workspace: Workspace | null = null
  let verbosity: 'concise' | 'detailed' = 'concise'
  const adapter: ModelAdapter = {
    id: 'test', label: 'Test', baseUrl: 'http://127.0.0.1', listModels: async () => [],
    streamChat: async function* (request: ChatRequest): AsyncGenerator<StreamEvent> {
      requests.push(request)
      yield { type: 'text_delta', text: 'PRIVATE assistant output' }
      if (hang) await new Promise<never>(() => undefined)
      if (failStream) throw new Error('PRIVATE provider failure')
      yield { type: 'finish', reason: 'stop' }
    }
  }
  const createAdapter = vi.fn(async () => adapter)
  const makeService = (db = database) => new ChatService({ database: db, createAdapter,
    getWorkspace: () => workspace,
    getAgentBehavior: () => ({ agentVerbosity: verbosity, agentClarify: 'often', agentVerification: 'basic' }) })
  const service = makeService()
  const events: ChatEvent[] = []
  const emit = (event: ChatEvent) => { events.push(event) }
  const complete = async (turnId: string) => {
    await vi.waitFor(() => expect(events.some((event) => event.turnId === turnId && event.type === 'completed')).toBe(true))
  }
  const start = async (content = 'PRIVATE original user request'): Promise<ChatStart> => {
    const result = await service.send({ providerId, model: 'verified-model', content }, emit)
    if (!result.ok) throw new Error(result.error.code)
    await complete(result.data.turnId)
    return result.data
  }
  return { database, path, providerId, requests, createAdapter, service, makeService, events, emit, complete, start,
    fail: () => { failStream = true }, hang: () => { hang = true },
    changeSettings: () => { verbosity = 'detailed' }, changeWorkspace: () => { workspace = { path: directory, name: 'Other' } } }
}

describe('Run Ledger Chat actions', () => {
  it('retry uses real regenerate with original branch/settings, same task and a fresh linked run', async () => {
    const f = fixture()
    const original = await f.start()
    const later = await f.service.send({ sessionId: original.sessionId, providerId: f.providerId, model: 'verified-model', content: 'PRIVATE later request' }, f.emit)
    if (!later.ok) throw new Error(later.error.code)
    await f.complete(later.data.turnId)
    f.changeSettings()
    const regenerate = vi.spyOn(f.service, 'regenerate')
    const result = await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    await f.complete(result.data.turnId)
    expect(regenerate).toHaveBeenCalledOnce()
    expect(result.data).toMatchObject({ parentRunId: original.turnId, kind: 'retry', sessionId: original.sessionId })
    expect(result.data.runId).not.toBe(original.turnId)
    expect(f.database.runs.getRun(result.data.runId)?.run).toMatchObject({
      taskId: f.database.runs.getRun(original.turnId)?.run.taskId, parentRunId: original.turnId, kind: 'retry', status: 'completed'
    })
    const request = f.requests.at(-1)!
    expect(request.messages.filter((message) => message.role !== 'system')).toEqual([{ role: 'user', content: 'PRIVATE original user request' }])
    expect(JSON.stringify(request.messages)).toContain('Keep progress updates minimal')
    expect(JSON.stringify(request.messages)).not.toContain('Explain your steps as you go')
    expect(f.database.messages.list(original.sessionId).filter((message) => message.role === 'assistant')).toHaveLength(3)
  })

  it('continue calls real send and uses the selected run conversation, not the current sibling/latest branch', async () => {
    const f = fixture()
    const original = await f.start()
    const later = await f.service.send({ sessionId: original.sessionId, providerId: f.providerId, model: 'verified-model', content: 'PRIVATE unrelated later turn' }, f.emit)
    if (!later.ok) throw new Error(later.error.code)
    await f.complete(later.data.turnId)
    const send = vi.spyOn(f.service, 'send')
    const result = await f.service.runAction({ action: 'continue', runId: original.turnId, message: 'PRIVATE continuation' }, f.emit)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    await f.complete(result.data.turnId)
    expect(send).toHaveBeenCalledOnce()
    expect(f.requests.at(-1)?.messages.filter((message) => message.role !== 'system')).toEqual([
      { role: 'user', content: 'PRIVATE original user request' },
      { role: 'assistant', content: 'PRIVATE assistant output' },
      { role: 'user', content: 'PRIVATE continuation' }
    ])
    expect(f.database.runs.getRun(result.data.runId)?.run).toMatchObject({ parentRunId: original.turnId, kind: 'continue', taskId: f.database.runs.getRun(original.turnId)?.run.taskId })
    expect(f.database.runs.getChatSource(result.data.runId)?.userMessageId).not.toBe(original.userMessage.id)
  })

  it('duplicate starts a new real task/session/run with original request and settings and no ledger content', async () => {
    const f = fixture()
    const original = await f.start()
    f.changeSettings()
    const send = vi.spyOn(f.service, 'send')
    const result = await f.service.runAction({ action: 'duplicate', runId: original.turnId }, f.emit)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    await f.complete(result.data.turnId)
    expect(send).toHaveBeenCalledOnce()
    expect(result.data.sessionId).not.toBe(original.sessionId)
    expect(result.data.taskId).not.toBe(f.database.runs.getRun(original.turnId)?.run.taskId)
    expect(f.database.runs.getRun(result.data.runId)?.run).toMatchObject({ kind: 'duplicate', parentRunId: original.turnId, mode: 'ask', modelId: 'verified-model' })
    expect(f.database.sessions.get(result.data.sessionId)?.modelOverride).toBe('verified-model')
    expect(f.database.messages.list(result.data.sessionId).map((message) => message.content)).toEqual(['PRIVATE original user request', 'PRIVATE assistant output'])
    expect(f.requests.at(-1)?.messages.filter((message) => message.role !== 'system')).toEqual([{ role: 'user', content: 'PRIVATE original user request' }])
    const stored = ['tasks', 'runs', 'events', 'run_chat_sources'].map((table) => f.database.connection.prepare(`SELECT * FROM ${table}`).all())
    expect(JSON.stringify(stored)).not.toContain('PRIVATE')
    expect(Object.keys(f.database.connection.prepare('SELECT * FROM run_chat_sources LIMIT 1').get()!)).toEqual(['run_id', 'session_id', 'user_message_id', 'assistant_message_id', 'provider_id'])
    expect(runActionResultSchema.parse(result)).toEqual(result)
  })

  it('durable mappings execute after reopening the database', async () => {
    const f = fixture()
    const original = await f.start()
    f.database.close()
    const reopened = openDatabase(f.path)
    databases.push(reopened)
    const result = await f.makeService(reopened).runAction({ action: 'retry', runId: original.turnId }, f.emit)
    expect(result.ok).toBe(true)
    if (result.ok) await f.complete(result.data.turnId)
    expect(f.requests).toHaveLength(2)
  })

  it.each(['retry', 'continue', 'duplicate'] as const)('returns unavailable without new runs for %s with missing/deleted source', async (action) => {
    const f = fixture()
    const original = await f.start()
    f.database.sessions.delete(original.sessionId)
    const count = f.database.runs.listRuns().length
    const result = await f.service.runAction({ action, runId: original.turnId, ...(action === 'continue' ? { message: 'Continue' } : {}) }, f.emit)
    expect(result).toMatchObject({ ok: false, error: { code: 'E-RUN-ACTION-UNAVAILABLE', reason: 'unavailable' } })
    expect(f.database.runs.listRuns()).toHaveLength(count)
    expect(f.createAdapter).toHaveBeenCalledTimes(1)
  })

  it('does not guess sources for historical or non-Chat runs', async () => {
    const f = fixture()
    const task = f.database.runs.createTask({ workspaceId: 'none', title: 'Historical' })
    const run = f.database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'ask', modelId: 'verified-model', profileId: 'chat', origin: 'composer' })
    const result = await f.service.runAction({ action: 'retry', runId: run.id }, f.emit)
    expect(result).toMatchObject({ ok: false, error: { reason: 'unavailable' } })
    expect(f.database.runs.listRuns()).toHaveLength(1)
    expect(f.createAdapter).not.toHaveBeenCalled()
  })

  it('fails closed for changed workspace, unavailable provider, malformed and oversized input', async () => {
    const f = fixture()
    const original = await f.start()
    for (const message of ['', ' '.repeat(10), 'x'.repeat(100_001)]) {
      expect(await f.service.runAction({ action: 'continue', runId: original.turnId, message }, f.emit)).toMatchObject({ ok: false, error: { reason: 'invalid' } })
    }
    expect(runActionInputSchema.safeParse({ action: 'retry', runId: original.turnId, providerId: f.providerId }).success).toBe(false)
    f.database.providers.update(f.providerId, { enabled: false })
    expect(await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)).toMatchObject({ ok: false, error: { reason: 'unavailable' } })
    f.changeWorkspace()
    expect(await f.service.runAction({ action: 'duplicate', runId: original.turnId }, f.emit)).toMatchObject({ ok: false, error: { reason: 'workspace' } })
    expect(f.database.runs.listRuns()).toHaveLength(1)
    expect(f.createAdapter).toHaveBeenCalledTimes(1)
  })

  it('records provider execution failure on the new linked run without raw error/output in ledger', async () => {
    const f = fixture()
    const original = await f.start()
    f.fail()
    const result = await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)
    if (!result.ok) throw new Error(result.error.code)
    await f.complete(result.data.turnId)
    const detail = f.database.runs.getRun(result.data.runId)
    expect(detail?.run.status).toBe('failed')
    expect(detail?.events.map((event) => event.type)).toEqual(['run.started', 'run.failed'])
    expect(JSON.stringify(detail)).not.toContain('PRIVATE')
    expect(f.database.runs.getRun(original.turnId)?.run.status).toBe('completed')
  })

  it('uses existing abort and refuses overlapping actions while a real run is active', async () => {
    const f = fixture()
    const original = await f.start()
    f.hang()
    const result = await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)
    if (!result.ok) throw new Error(result.error.code)
    expect(await f.service.runAction({ action: 'duplicate', runId: original.turnId }, f.emit)).toMatchObject({ ok: false, error: { reason: 'busy' } })
    expect(f.service.abort({ turnId: result.data.turnId }).ok).toBe(true)
    await f.complete(result.data.turnId)
    expect(f.database.runs.getRun(result.data.runId)?.run.status).toBe('stopped')
    expect(f.service.activeTurnCount).toBe(0)
    expect(f.database.runs.listRuns()).toHaveLength(2)
  })

  it('does not create a run when adapter preparation fails and releases the action lock', async () => {
    const f = fixture()
    const original = await f.start()
    f.createAdapter.mockRejectedValueOnce(new Error('PRIVATE setup error'))
    const failed = await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)
    expect(failed).toMatchObject({ ok: false, error: { reason: 'execution' } })
    expect(JSON.stringify(failed)).not.toContain('PRIVATE')
    expect(f.database.runs.listRuns()).toHaveLength(1)
    const retry = await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)
    if (!retry.ok) throw new Error(retry.error.code)
    await f.complete(retry.data.turnId)
  })

  it('refuses actions while an ordinary Chat adapter is still preparing', async () => {
    const f = fixture()
    const original = await f.start()
    const adapter = await f.createAdapter()
    let release!: (value: ModelAdapter) => void
    f.createAdapter.mockImplementationOnce(() => new Promise<ModelAdapter>((resolve) => { release = resolve }))
    const pending = f.service.send({ providerId: f.providerId, model: 'verified-model', content: 'Another turn' }, f.emit)
    expect(await f.service.runAction({ action: 'retry', runId: original.turnId }, f.emit)).toMatchObject({ ok: false, error: { reason: 'busy' } })
    release(adapter)
    const started = await pending
    if (!started.ok) throw new Error(started.error.code)
    await f.complete(started.data.turnId)
  })

  it('rolls back ledger creation and does not invoke the model when source persistence fails', async () => {
    const f = fixture()
    const original = await f.start()
    vi.spyOn(f.database.runs, 'setChatSource').mockImplementation(() => { throw new Error('disk failure') })
    expect(await f.service.runAction({ action: 'duplicate', runId: original.turnId }, f.emit)).toMatchObject({ ok: false, error: { reason: 'execution' } })
    expect(f.database.runs.listRuns()).toHaveLength(1)
    expect(f.database.runs.listTasks()).toHaveLength(1)
    expect(f.requests).toHaveLength(1)
    expect(f.service.activeTurnCount).toBe(0)
  })
})
