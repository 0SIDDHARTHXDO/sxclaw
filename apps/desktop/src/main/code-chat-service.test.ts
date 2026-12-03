import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AdapterError, type ChatRequest, type ModelAdapter, type StreamEvent } from '@openassist/providers'
import { openDatabase, type OpenAssistDatabase, type ProviderRecord } from '@openassist/database'
import { codeChatMessageSchema, codeMessagesPageResultSchema, codeSessionsPageResultSchema, type CodeChatEvent } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeChatError, CodeChatService } from './code-chat-service'

/**
 * The chat service is verified with a scripted fake adapter — the REAL
 * provider adapters have their own suites in @openassist/providers. What is
 * tested here is the service's own contract: streaming order, stop semantics,
 * persistence, context attachment, and model resolution from the BYOK store.
 */

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const createDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-chat-test-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'test.sqlite'))
  openDatabases.push(database)
  return database
}

afterEach(() => {
  while (openDatabases.length > 0) openDatabases.pop()?.close()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

interface FakeAdapterOptions {
  readonly reply?: readonly string[]
  readonly failWith?: string
  readonly hang?: boolean
  /** When set, the adapter emits a provider `usage` event before finishing. */
  readonly usageEvent?: { inputTokens?: number; outputTokens?: number; totalTokens?: number }
  /** Captured requests for assertions. */
  readonly requests: Array<{ model: string; messages: Array<{ role: string; content: string }> }>
}

const createFakeAdapter = (options: FakeAdapterOptions): ModelAdapter => ({
  id: 'fake',
  label: 'Fake provider',
  baseUrl: 'http://localhost:11434',
  listModels: async () => [{ id: 'fake-model', name: 'Fake model' }],
  streamChat: (request) => {
    options.requests.push({
      model: request.model,
      messages: request.messages.map((message) => ({ role: message.role, content: typeof message.content === 'string' ? message.content : '' }))
    })
    const reply = options.reply ?? ['hello', ' world']
    async function* generate(): AsyncGenerator<StreamEvent> {
      if (options.failWith !== undefined) {
        throw new Error(options.failWith)
      }
      for (const chunk of reply) {
        // A hang keeps yielding until aborted, exercising STOP.
        if (!options.hang) {
          await new Promise((resolve) => setTimeout(resolve, 5))
        } else {
          await new Promise((resolve) => setTimeout(resolve, 25))
        }
        if (request.signal?.aborted === true) {
          const abortError = new Error('The operation was aborted.')
          abortError.name = 'AbortError'
          throw abortError
        }
        yield { type: 'text_delta', text: chunk }
      }
      if (options.usageEvent !== undefined) {
        yield { type: 'usage', ...options.usageEvent }
      }
      yield { type: 'finish', reason: 'stop' }
    }
    return generate()
  }
})

interface Fixture {
  readonly service: CodeChatService
  readonly database: OpenAssistDatabase
  readonly events: CodeChatEvent[]
  readonly adapterRequests: FakeAdapterOptions['requests']
}

const seedProvider = (database: OpenAssistDatabase, id = 'p1'): ProviderRecord =>
  database.providers.create({
    id,
    kind: 'ollama',
    label: 'Local Ollama',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'qwen2.5-coder',
    verification: {
      modelId: 'qwen2.5-coder',
      verifiedAt: 1,
      latencyMs: 1,
      capabilities: ['generation', 'streaming']
    },
    modelsCache: [
      { id: 'qwen2.5-coder', name: 'Qwen Coder', capabilities: ['tools'], contextWindow: 32768 },
      { id: 'llama3', capabilities: [], contextWindow: 8192 }
    ]
  })

const createFixture = (adapterOptions: Partial<FakeAdapterOptions> = {}): Fixture => {
  const database = createDatabase()
  seedProvider(database)
  const events: CodeChatEvent[] = []
  const requests: FakeAdapterOptions['requests'] = []
  const adapter = createFakeAdapter({
    reply: adapterOptions.reply ?? ['hello', ' world'],
    ...(adapterOptions.failWith === undefined ? {} : { failWith: adapterOptions.failWith }),
    ...(adapterOptions.hang === undefined ? {} : { hang: adapterOptions.hang }),
    ...(adapterOptions.usageEvent === undefined ? {} : { usageEvent: adapterOptions.usageEvent }),
    requests
  })
  const service = new CodeChatService({
    database,
    createAdapter: async () => adapter,
    onEvent: (event) => events.push(event)
  })
  return { service, database, events, adapterRequests: requests }
}

it('forwards provider-only activity through editor completion without exposing reasoning', async () => {
  const database = createDatabase()
  seedProvider(database)
  const adapter = createFakeAdapter({ requests: [] })
  adapter.streamChat = async function* (request) {
    request.onActivity?.()
    yield { type: 'text_delta', text: 'answer' }
    yield { type: 'finish', reason: 'stop' }
  }
  const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: () => {} })
  const onActivity = vi.fn()
  const result = await service.complete('p1/qwen2.5-coder', [{ role: 'user', content: 'Hi' }], new AbortController().signal, { onActivity })
  expect(result.text).toBe('answer')
  expect(onActivity.mock.calls).toEqual([[], [], []])
})

it.each([32768, 2048])('bounds editor output to the declared %i-token context', async contextWindow => {
  const database = createDatabase()
  const seeded = seedProvider(database)
  database.providers.update(seeded.id, { modelsCache: [{ id: 'qwen2.5-coder', name: 'Qwen Coder', contextWindow }] })
  const requests: ChatRequest[] = []
  const adapter = createFakeAdapter({ requests: [] })
  adapter.streamChat = async function* (request) {
    requests.push(request)
    yield { type: 'text_delta', text: 'answer' }
    yield { type: 'finish', reason: 'stop' }
  }
  const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: () => {} })
  expect(await service.complete('p1/qwen2.5-coder', [{ role: 'user', content: 'Hi' }], new AbortController().signal)).toMatchObject({ text: 'answer', finishReason: 'stop' })
  expect(requests[0]?.maxTokens).toBeGreaterThan(0)
  expect(requests[0]?.maxTokens).toBeLessThan(contextWindow)
  if (contextWindow === 32768) expect(requests[0]?.maxTokens).toBe(8192)
})

const waitForDone = (events: CodeChatEvent[]): Promise<CodeChatEvent & { type: 'done' }> =>
  new Promise((resolve, reject) => {
    const deadline = Date.now() + 10_000
    const poll = (): void => {
      const done = events.find((event): event is CodeChatEvent & { type: 'done' } => event.type === 'done')
      if (done !== undefined) {
        resolve(done)
        return
      }
      if (Date.now() > deadline) {
        reject(new Error('Timed out waiting for the turn to finish.'))
        return
      }
      setTimeout(poll, 25)
    }
    poll()
  })

describe('CodeChatService — models', () => {
  it('lists models from the BYOK provider store with locality and capabilities', async () => {
    const fixture = createFixture()
    const result = await fixture.service.listModels()
    const refs = result.models.map((model) => model.ref)
    expect(refs).toContain('p1/qwen2.5-coder')
    expect(refs).toContain('p1/llama3')
    expect(result.defaultRef).toBe('p1/qwen2.5-coder')
    const coder = result.models.find((model) => model.modelId === 'qwen2.5-coder')
    expect(coder?.locality).toBe('local')
    expect(coder?.modelName).toBe('Qwen Coder')
    expect(coder?.capabilities).toContain('tools')
    expect(coder?.contextWindow).toBe(32768)
  })

  it('ignores disabled providers', async () => {
    const fixture = createFixture()
    const provider = fixture.database.providers.list()[0]
    expect(provider).toBeDefined()
    if (provider !== undefined) fixture.database.providers.update(provider.id, { enabled: false })
    const result = await fixture.service.listModels()
    expect(result.models).toEqual([])
    expect(result.defaultRef).toBeNull()
  })

  it('never falls back to another provider when the selected adapter fails', async () => {
    const database = createDatabase()
    seedProvider(database, 'selected')
    database.providers.create({
      id: 'other',
      kind: 'custom',
      label: 'Other endpoint',
      baseUrl: 'https://other.example/v1',
      defaultModel: 'other-model',
      verification: { modelId: 'other-model', verifiedAt: 1, latencyMs: 1, capabilities: ['generation'] },
      modelsCache: [{ id: 'other-model', capabilities: ['generation'], contextWindow: 4096 }]
    })
    const selectedRequests: FakeAdapterOptions['requests'] = []
    const otherRequests: FakeAdapterOptions['requests'] = []
    const events: CodeChatEvent[] = []
    const service = new CodeChatService({
      database,
      createAdapter: async (provider) => provider.id === 'selected'
        ? createFakeAdapter({ failWith: 'selected endpoint exploded', requests: selectedRequests })
        : createFakeAdapter({ requests: otherRequests }),
      onEvent: (event) => events.push(event)
    })
    const sent = await service.send({
      sessionId: null,
      modelRef: 'selected/qwen2.5-coder',
      message: 'hello',
      context: []
    })
    const done = await waitForDone(events)
    expect(done.outcome).toBe('error')
    expect(done.errorMessage).toBe('The chat run failed')
    expect(JSON.stringify(done)).not.toContain('selected endpoint exploded')
    expect(selectedRequests).toHaveLength(1)
    expect(otherRequests).toEqual([])
    const messages = service.loadSession(sent.sessionId).messages
    expect(messages.at(-1)?.content).toBe('')
    expect(messages.at(-1)?.interrupted).toBe(true)
  })

  it('lists a configured, not-yet-verified custom model as usable (verification is info, not a gate)', async () => {
    const fixture = createFixture()
    fixture.database.providers.create({
      id: 'custom-endpoint',
      kind: 'custom',
      label: 'Team gateway',
      baseUrl: 'https://models.example.test/v1',
      defaultModel: 'team-coder',
      modelsCache: [{ id: 'team-coder', capabilities: ['tools'], contextWindow: 65536 }]
    })
    fixture.database.providers.update('p1', { enabled: false })
    const result = await fixture.service.listModels()
    const model = result.models.find((candidate) => candidate.ref === 'custom-endpoint/team-coder')
    expect(model).toBeDefined()
    expect(model?.verified).toBe(false)
    expect(model?.providerLabel).toBe('Team gateway')
    expect(model?.contextWindow).toBe(65536)
    // POLICY CHANGE: a configured default model becomes the active default
    // immediately — the real request's error (not a pre-verification gate) is
    // the feedback when it cannot reply.
    expect(result.defaultRef).toBe('custom-endpoint/team-coder')
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'custom-endpoint/team-coder',
      message: 'hello',
      context: []
    })
    expect(sent.sessionId).toBeTruthy()
    expect((await waitForDone(fixture.events)).outcome).toBe('completed')
  })
})

describe('CodeChatService — turns', () => {
  it('keeps general conversation tool-free and never reads an implicit project brief', async () => {
    const database = createDatabase()
    seedProvider(database)
    const requests: FakeAdapterOptions['requests'] = []
    const events: CodeChatEvent[] = []
    const getProjectBrief = vi.fn(() => 'PRIVATE_WORKSPACE_PATH_AND_TOOLCHAINS')
    const service = new CodeChatService({ database, createAdapter: async () => createFakeAdapter({ requests }), getProjectBrief, onEvent: event => events.push(event) })
    await service.send({ sessionId: null, modelRef: 'p1/qwen2.5-coder', message: 'Explain a rainbow', context: [] })
    expect((await waitForDone(events)).outcome).toBe('completed')
    expect(getProjectBrief).not.toHaveBeenCalled()
    expect(requests[0]?.messages[0]?.content).toContain('general-purpose')
    expect(JSON.stringify(requests)).not.toContain('PRIVATE_WORKSPACE')
    expect(JSON.stringify(requests)).not.toContain('Prefer code over prose')
  })

  it('creates a session, streams deltas in order, and persists both messages', async () => {
    const fixture = createFixture({ reply: ['Hel', 'lo', '!'] })
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Say hello',
      context: []
    })
    expect(sent.sessionId).toBeDefined()
    const done = await waitForDone(fixture.events)
    expect(done.outcome).toBe('completed')

    const deltas = fixture.events.filter((event) => event.type === 'delta')
    expect(deltas.map((event) => (event.type === 'delta' ? event.text : '')).join('')).toBe('Hello!')
    const activityKinds = fixture.events
      .filter((event): event is Extract<CodeChatEvent, { type: 'activity' }> => event.type === 'activity')
      .map((event) => event.activity.kind)
    expect(activityKinds).toEqual(['model', 'request', 'complete'])

    const { messages } = fixture.service.loadSession(sent.sessionId)
    expect(messages).toHaveLength(2)
    expect(messages[0]?.role).toBe('user')
    expect(messages[1]?.role).toBe('assistant')
    expect(messages[1]?.content).toBe('Hello!')
    expect(messages[1]?.interrupted).toBe(false)

    const session = fixture.service.listSessions().find((entry) => entry.id === sent.sessionId)
    expect(session?.title).toBe('Say hello')
    // The IPC contract is strict: the row's internal workspacePath must not leak.
    expect(Object.keys(session ?? {})).toEqual(['id', 'title', 'modelRef', 'createdAt', 'updatedAt'])
  })

  it('attaches context blocks verbatim to the request', async () => {
    const fixture = createFixture()
    await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Review this',
      context: [
        { type: 'file', label: 'src/index.ts', content: 'export const x = 1' },
        { type: 'diagnostics', label: '1 problem', content: 'error: x is unused' }
      ]
    })
    await waitForDone(fixture.events)
    const contextActivity = fixture.events.filter(
      (event): event is Extract<CodeChatEvent, { type: 'activity' }> => event.type === 'activity'
    ).filter((event) => event.activity.kind === 'context')
    expect(contextActivity.map((event) => event.activity.label)).toEqual([
      'file: src/index.ts',
      'diagnostics: 1 problem'
    ])
    const request = fixture.adapterRequests[0]
    expect(request).toBeDefined()
    const userMessage = request?.messages.at(-1)
    expect(userMessage?.content).toContain('export const x = 1')
    expect(userMessage?.content).toContain('error: x is unused')
    expect(userMessage?.content).toContain('context: file — src/index.ts')
    // The user's question must survive context attachment (regression: only blocks
    // were sent because the assistant stub was mistaken for the user turn).
    expect(userMessage?.content).toContain('Review this')
  })

  it('STOP aborts the stream and persists the partial reply as interrupted', async () => {
    const fixture = createFixture({ reply: ['a', 'b', 'c', 'd', 'e', 'f'], hang: true })
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Long answer please',
      context: []
    })
    // Let a couple of deltas land, then stop like the UI's STOP button does.
    await new Promise((resolve) => setTimeout(resolve, 60))
    fixture.service.stop(sent.turnId)
    const done = await waitForDone(fixture.events)
    expect(done.outcome).toBe('stopped')

    const { messages } = fixture.service.loadSession(sent.sessionId)
    const assistant = messages.find((message) => message.role === 'assistant')
    expect(assistant?.interrupted).toBe(true)
    expect(assistant?.content.length).toBeGreaterThan(0)
    expect(assistant?.content.length).toBeLessThan(6)
  })

  it('STOP promptly settles a provider that hangs after partial text and persists the exact interrupted row', async () => {
    const database = createDatabase()
    seedProvider(database)
    const events: CodeChatEvent[] = []
    const adapter = createFakeAdapter({ requests: [] })
    adapter.streamChat = async function* () {
      yield { type: 'text_delta', text: 'only partial' }
      await new Promise<never>(() => {})
    }
    const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: (event) => events.push(event) })
    const sent = await service.send({ sessionId: null, modelRef: 'p1/qwen2.5-coder', message: 'hi', context: [] })
    await vi.waitFor(() => expect(events.filter((event) => event.type === 'delta')).toHaveLength(1))
    service.stop(sent.turnId)
    const done = await waitForDone(events)
    expect(done).toMatchObject({ outcome: 'stopped', errorMessage: null })
    expect(service.loadSession(sent.sessionId).messages.at(-1)).toMatchObject({ id: done.messageId, content: 'only partial', interrupted: true })
    expect(service.loadSession(sent.sessionId).messages.at(-1)).not.toHaveProperty('error')
    expect(database.settings.get(`codechat.message-error.${done.messageId}`, codeChatMessageSchema.shape.error)).toBeUndefined()
  })

  it('shutdown aborts an owned stream and persists the interrupted partial reply', async () => {
    const fixture = createFixture({ reply: ['a', 'b', 'c', 'd', 'e', 'f'], hang: true })
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Long answer please',
      context: []
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    fixture.service.shutdown()
    const done = await waitForDone(fixture.events)
    expect(done.outcome).toBe('stopped')
    const assistant = fixture.service.loadSession(sent.sessionId).messages.find((message) => message.role === 'assistant')
    expect(assistant?.interrupted).toBe(true)
    expect(assistant?.content.length).toBeGreaterThan(0)
    expect(assistant?.content.length).toBeLessThan(6)
  })

  it('reports an adapter failure as an error outcome, not a completed turn', async () => {
    const fixture = createFixture({ failWith: 'connection refused' })
    await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Hi',
      context: []
    })
    const done = await waitForDone(fixture.events)
    expect(done.outcome).toBe('error')
    expect(done.errorMessage).toBe('The chat run failed')
    expect(JSON.stringify(done)).not.toContain('connection refused')
  })

  it.each([
    ['truncated', [{ type: 'text_delta', text: 'partial' }], 'MALFORMED_STREAM'],
    ['invalid tool', [{ type: 'text_delta', text: 'partial' }, { type: 'tool_call_delta', index: 0, id: 'one', name: 'read', argumentsDelta: '{' }, { type: 'finish', reason: 'tool_calls' }], 'MALFORMED_STREAM'],
    ['unsupported tool runtime', [{ type: 'text_delta', text: 'partial' }, { type: 'tool_call_delta', index: 0, id: 'one', name: 'read', argumentsDelta: '{}' }, { type: 'finish', reason: 'tool_calls' }], 'CONFIGURATION_ERROR']
  ])('persists exact interrupted error state for %s and returns the assistant identity', async (_name, stream, code) => {
    const database = createDatabase()
    seedProvider(database)
    const events: CodeChatEvent[] = []
    const adapter = createFakeAdapter({ requests: [] })
    adapter.streamChat = async function* () { yield* stream as StreamEvent[] }
    const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: (event) => events.push(event) })
    const sent = await service.send({ sessionId: null, modelRef: 'p1/qwen2.5-coder', message: 'Hello', context: [] })
    const done = await waitForDone(events)
    expect(done.outcome).toBe('error')
    expect(done.messageId).toBeDefined()
    const message = service.loadSession(sent.sessionId).messages.at(-1)
    expect(message).toMatchObject({ id: done.messageId, role: 'assistant', content: 'partial', interrupted: true, error: { code } })
    expect(message?.error?.message).toBe(done.errorMessage)
    expect(database.settings.get(`codechat.message-error.${done.messageId}`, codeChatMessageSchema.shape.error)).toEqual(message?.error)
    const page = service.listMessagesPage({ sessionId: sent.sessionId })
    expect(page.ok).toBe(true)
    if (page.ok) expect(page.data.items.at(-1)).toEqual(message)
  })

  it('does not echo provider credentials in live errors, saved diagnostics, or reloaded messages', async () => {
    const database = createDatabase()
    seedProvider(database)
    const events: CodeChatEvent[] = []
    const adapter = createFakeAdapter({ requests: [] })
    adapter.streamChat = async function* () {
      yield { type: 'text_delta', text: 'kept' }
      throw new AdapterError('NETWORK_ERROR', 'Authorization: Bearer sk-private-provider-key')
    }
    const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: (event) => events.push(event) })
    const sent = await service.send({ sessionId: null, modelRef: 'p1/qwen2.5-coder', message: 'Hello', context: [] })
    const done = await waitForDone(events)
    expect(done).toMatchObject({ outcome: 'error', errorMessage: 'The model request could not be completed' })
    const reloaded = new CodeChatService({ database, createAdapter: async () => null, onEvent: () => {} })
    const messages = reloaded.loadSession(sent.sessionId).messages
    expect(messages.at(-1)).toMatchObject({ id: done.messageId, content: 'kept', interrupted: true, error: { code: 'NETWORK_ERROR' } })
    expect(JSON.stringify({ events, messages, page: reloaded.listMessagesPage({ sessionId: sent.sessionId }) })).not.toContain('sk-private')
  })

  it('uses newest bounded history rather than the oldest rows once a transcript exceeds the limit', async () => {
    const fixture = createFixture()
    const session = fixture.service.createSession('Long transcript', 'p1/qwen2.5-coder')
    for (let index = 0; index < 80; index++) fixture.database.codeChat.appendMessage({ sessionId: session.id, role: index % 2 === 0 ? 'user' : 'assistant', content: `history-${index}`, interrupted: false, modelRef: null, createdAt: index })
    const listOldest = vi.spyOn(fixture.database.codeChat, 'listMessages').mockImplementation(() => { throw new Error('Oldest transcript path used for generation') })
    const sent = await fixture.service.send({ sessionId: session.id, modelRef: 'p1/qwen2.5-coder', message: 'new question', context: [{ type: 'file', label: 'latest.ts', content: 'LATEST_CONTEXT' }] })
    expect((await waitForDone(fixture.events)).outcome).toBe('completed')
    const messages = fixture.adapterRequests[0]?.messages ?? []
    expect(messages).toHaveLength(26)
    expect(messages[1]?.content).toBe('history-56')
    expect(messages.at(-2)?.content).toBe('history-79')
    expect(messages.at(-1)?.content).toContain('new question')
    expect(messages.at(-1)?.content).toContain('LATEST_CONTEXT')
    expect(messages.some((message) => message.content === 'history-0')).toBe(false)
    expect(listOldest).not.toHaveBeenCalled()
    expect(sent.sessionId).toBe(session.id)
  })

  it('passes declared per-model reasoning and context to send and complete without verification', async () => {
    const database = createDatabase()
    const reasoningCapabilities = { protocol: 'openai' as const, modes: ['effort' as const], efforts: ['high' as const] }
    database.providers.create({ id: 'reasoning-provider', kind: 'local', label: 'Declared endpoint', baseUrl: 'http://localhost:1234/v1', defaultModel: 'arbitrary-user-name', modelsCache: [{ id: 'arbitrary-user-name', contextWindow: 8192, reasoningCapabilities }, { id: 'unknown' }] })
    const requests: ChatRequest[] = []
    const adapter = createFakeAdapter({ requests: [] })
    adapter.listModels = vi.fn(async () => [])
    adapter.streamChat = async function* (request) { requests.push(request); yield { type: 'text_delta', text: 'ok' }; yield { type: 'finish', reason: 'stop' }; yield { type: 'usage', inputTokens: 3, outputTokens: 2, totalTokens: 5 } }
    const events: CodeChatEvent[] = []
    const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: (event) => events.push(event) })
    const models = await service.listModels()
    expect(models.models.find((model) => model.modelId === 'arbitrary-user-name')).toMatchObject({ verified: false, reasoningCapabilities, contextWindow: 8192 })
    expect(models.models.find((model) => model.modelId === 'unknown')).not.toHaveProperty('reasoningCapabilities')
    const reasoning = { mode: 'effort' as const, effort: 'high' as const }
    await service.send({ sessionId: null, modelRef: 'reasoning-provider/arbitrary-user-name', message: 'hi', context: [], reasoning })
    expect(await waitForDone(events)).toMatchObject({ outcome: 'completed', usage: { totalTokens: 5 } })
    expect(await service.complete('reasoning-provider/arbitrary-user-name', [{ role: 'user', content: 'again' }], new AbortController().signal, { reasoning })).toMatchObject({ text: 'ok', usage: { totalTokens: 5 } })
    expect(requests).toHaveLength(2)
    for (const request of requests) expect(request).toMatchObject({ model: 'arbitrary-user-name', reasoning, reasoningCapabilities, contextWindowTokens: 8192 })
    expect(adapter.listModels).not.toHaveBeenCalled()
  })

  it('one-shot completion rejects incomplete streams instead of returning apparent success', async () => {
    const database = createDatabase()
    seedProvider(database)
    const adapter = createFakeAdapter({ requests: [] })
    adapter.streamChat = async function* () { yield { type: 'text_delta', text: 'partial' } }
    const service = new CodeChatService({ database, createAdapter: async () => adapter, onEvent: () => {} })
    await expect(service.complete('p1/qwen2.5-coder', [{ role: 'user', content: 'hi' }], new AbortController().signal)).rejects.toMatchObject({ code: 'MALFORMED_STREAM', message: 'The model returned an invalid event sequence' })
  })

  it('rejects unknown providers and malformed refs', async () => {
    const fixture = createFixture()
    await expect(
      fixture.service.send({ sessionId: null, modelRef: 'nope/model', message: 'x', context: [] })
    ).rejects.toBeInstanceOf(CodeChatError)
    await expect(
      fixture.service.send({ sessionId: null, modelRef: 'malformed', message: 'x', context: [] })
    ).rejects.toBeInstanceOf(CodeChatError)
  })

  it('persists the provider-reported usage on the turn and reloads it (FR-CODE-071)', async () => {
    const fixture = createFixture({ reply: ['hi'], usageEvent: { inputTokens: 120, outputTokens: 40, totalTokens: 160 } })
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Say hi',
      context: []
    })
    const done = await waitForDone(fixture.events)
    expect(done.outcome).toBe('completed')
    // The live done event carries the real usage...
    expect(done.usage?.totalTokens).toBe(160)

    // ...and it survives a fresh load from the database (not just the live event).
    const { messages } = fixture.service.loadSession(sent.sessionId)
    const assistant = messages.find((message) => message.role === 'assistant')
    expect(assistant?.usage?.inputTokens).toBe(120)
    expect(assistant?.usage?.outputTokens).toBe(40)
    expect(assistant?.usage?.totalTokens).toBe(160)
    expect(assistant?.usage?.latencyMs).toBeGreaterThanOrEqual(0)
    expect(assistant?.usage?.costUsd).toBeNull()
    // The user message never gets a usage record.
    const user = messages.find((message) => message.role === 'user')
    expect(user?.usage ?? null).toBeNull()
  })

  it('records a turn with unavailable tokens when the provider stays silent (FR-CODE-071)', async () => {
    const fixture = createFixture({ reply: ['hi'] }) // no usageEvent
    const sent = await fixture.service.send({
      sessionId: null,
      modelRef: 'p1/qwen2.5-coder',
      message: 'Say hi',
      context: []
    })
    await waitForDone(fixture.events)
    const { messages } = fixture.service.loadSession(sent.sessionId)
    const assistant = messages.find((message) => message.role === 'assistant')
    // The turn ran (latency recorded) but reported no tokens → null, not 0.
    expect(assistant?.usage).not.toBeNull()
    expect(assistant?.usage?.totalTokens).toBeNull()
    expect(assistant?.usage?.inputTokens).toBeNull()
  })

describe('CodeChatService — workspace scoping', () => {
  it('pages sessions and chronological message chunks within one workspace, preserving legacy APIs', () => {
    const database = createDatabase()
    const scoped = (workspace: string) => new CodeChatService({ database, createAdapter: async () => null, getWorkspacePath: () => workspace, onEvent: () => {} })
    const alpha = scoped('alpha')
    const beta = scoped('beta')
    const rows = Array.from({ length: 6 }, (_, index) => database.codeChat.createSession(`alpha ${index}`, null, 'alpha', index))
    const foreign = database.codeChat.createSession('private beta', null, 'beta', 99)
    const first = alpha.listSessionsPage({ limit: 2 })
    expect(codeSessionsPageResultSchema.safeParse(first).success).toBe(true)
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('Expected first page')
    expect(first.data.items.map((row) => row.id)).toEqual([rows[5]?.id, rows[4]?.id])
    const second = alpha.listSessionsPage({ limit: 2, cursor: first.data.nextCursor })
    expect(second.ok).toBe(true)
    if (second.ok) expect(second.data.items.map((row) => row.id)).toEqual([rows[3]?.id, rows[2]?.id])
    expect(alpha.listSessions().map((row) => row.id)).not.toContain(foreign.id)
    expect(beta.listSessions().map((row) => row.id)).toEqual([foreign.id])
    const search = alpha.listSessionsPage({ query: 'alpha 0' })
    expect(search.ok && search.data.items.map((row) => row.id)).toEqual([rows[0]?.id])
    const session = rows[0]!
    for (let index = 0; index < 5; index++) database.codeChat.appendMessage({ sessionId: session.id, role: index % 2 ? 'assistant' : 'user', content: `message ${index}`, interrupted: false, modelRef: null, createdAt: 100 })
    const newest = alpha.listMessagesPage({ sessionId: session.id, limit: 2 })
    expect(codeMessagesPageResultSchema.safeParse(newest).success).toBe(true)
    if (!newest.ok) throw new Error('Expected newest messages')
    expect(newest.data.items.map((message) => message.content)).toEqual(['message 3', 'message 4'])
    const older = alpha.listMessagesPage({ sessionId: session.id, limit: 2, cursor: newest.data.nextCursor })
    expect(older.ok && older.data.items.map((message) => message.content)).toEqual(['message 1', 'message 2'])
    expect(alpha.loadSession(session.id).messages).toHaveLength(5)
    expect(beta.listMessagesPage({ sessionId: session.id })).toEqual({ ok: false, error: { code: 'E-CHAT-OTHER-WORKSPACE', message: 'That conversation belongs to a different workspace.' } })
    expect(alpha.listMessagesPage({ sessionId: foreign.id })).toEqual({ ok: false, error: { code: 'E-CHAT-OTHER-WORKSPACE', message: 'That conversation belongs to a different workspace.' } })
    const stale = alpha.listMessagesPage({ sessionId: rows[1]!.id, cursor: newest.data.nextCursor })
    expect(stale).toEqual({ ok: false, error: { code: 'HISTORY_CURSOR_STALE', message: 'History changed. Reload this conversation before loading older messages.' } })
  })

  it('rejects malformed pagination and suppresses raw database error details', () => {
    const fixture = createFixture()
    expect(fixture.service.listSessionsPage({ limit: -1 })).toEqual({ ok: false, error: { code: 'E-CHAT-INPUT', message: 'Invalid history page request.' } })
    expect(fixture.service.listMessagesPage({ sessionId: 'not-a-uuid' })).toEqual({ ok: false, error: { code: 'E-CHAT-INPUT', message: 'Invalid message page request.' } })
    vi.spyOn(fixture.database.codeChat, 'listSessionsPage').mockImplementation(() => { throw Object.assign(new Error('sk-private-error'), { code: 'sk-private-code' }) })
    expect(fixture.service.listSessionsPage()).toEqual({ ok: false, error: { code: 'E-CHAT-FAILED', message: 'The chat operation could not be completed.' } })
  })
  const createScopedFixture = (workspacePath: string): ReturnType<typeof createFixture> => {
    const fixture = createFixture()
    // Rebuild the service with a workspace path (the production wiring passes the
    // active CODE workspace); sessions are stored and listed per workspace.
    const scoped = new CodeChatService({
      database: fixture.database,
      createAdapter: async () => null,
      getWorkspacePath: () => workspacePath,
      onEvent: fixture.events.push
    })
    return { ...fixture, service: scoped }
  }

  it('stores, lists and loads sessions per workspace and refuses other workspaces', async () => {
    const alpha = createScopedFixture('/tmp/alpha')
    const beta = createScopedFixture('/tmp/beta')
    const created = alpha.service.createSession('alpha chat', null)
    expect(alpha.database.codeChat.getSession(created.id)?.workspacePath).toBe('/tmp/alpha')
    expect(alpha.service.listSessions().map((session) => session.id)).toEqual([created.id])
    expect(beta.service.listSessions()).toEqual([])
    expect(beta.service.loadSession(created.id).session).toBeNull()
    beta.service.deleteSession(created.id)
    // The cross-workspace delete must be a no-op, not a silent success.
    expect(alpha.service.loadSession(created.id).session?.id).toBe(created.id)
    // The owning workspace can still delete its own session.
    alpha.service.deleteSession(created.id)
    expect(alpha.database.codeChat.getSession(created.id)).toBeNull()
    // The row is gone for its own workspace; no orphan remains.
    expect(alpha.service.listSessions()).toEqual([])
  })

  it('completes one-shot provider calls without requiring verification', async () => {
    const fixture = createFixture({ reply: ['one', 'shot'] })
    const completion = await fixture.service.complete('p1/qwen2.5-coder', [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' }
    ], new AbortController().signal)
    expect(completion.text).toBe('oneshot')
    expect(completion.usage.totalTokens).toBeNull()
  })
})

})

