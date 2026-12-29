import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { ModelAdapter, StreamEvent } from '@openassist/agent-runtime'
import type { ChatRequest } from '@openassist/providers'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { ChatEvent, Workspace } from '@openassist/shared-contracts'
import { createDefaultToolRegistry } from '@openassist/tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { ChatService } from './chat-service'
import { PermissionService } from './permission-service'
import { ToolRunner } from './tool-runner'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-chat-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'chat.sqlite'))
  openDatabases.push(database)
  return database
}

const createProvider = (database: OpenAssistDatabase): string => {
  const id = randomUUID()
  database.providers.create({
    id,
    kind: 'local',
    label: 'Local API',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    verification: {
      modelId: 'local-model',
      verifiedAt: 1,
      latencyMs: 1,
      capabilities: ['generation', 'streaming', 'tools']
    }
  })
  return id
}

const createAdapter = (
  events: readonly StreamEvent[],
  options: { readonly hangAfter?: number } = {}
): ModelAdapter => ({
  id: 'test',
  label: 'Test',
  baseUrl: 'http://127.0.0.1:1234/v1',
  listModels: async () => [],
  streamChat: async function* (_request: ChatRequest): AsyncGenerator<StreamEvent> {
    let emitted = 0
    for (const event of events) {
      yield event
      emitted += 1
      if (options.hangAfter !== undefined && emitted >= options.hangAfter) {
        await new Promise<never>(() => undefined)
      }
    }
  }
})

const waitForCompletion = (events: ChatEvent[]): Promise<void> =>
  new Promise((resolve) => {
    const check = (): void => {
      if (events.some((event) => event.type === 'completed')) resolve()
      else setTimeout(check, 2)
    }
    check()
  })

const createWorkspace = (): Workspace => {
  const path = mkdtempSync(join(tmpdir(), 'openassist-chat-workspace-'))
  temporaryDirectories.push(path)
  return { path, name: 'workspace' }
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('ChatService', () => {
  it('streams a turn, persists the session, and finalizes the assistant message with usage', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () =>
        createAdapter([
          { type: 'text_delta', text: 'Hello ' },
          { type: 'text_delta', text: 'world' },
          { type: 'usage', inputTokens: 3, outputTokens: 5 },
          { type: 'finish', reason: 'stop' }
        ])
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Hi there' },
      (event) => events.push(event)
    )

    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    expect(events.filter((event) => event.type === 'text_delta')).toHaveLength(2)
    expect(events.at(-1)).toMatchObject({ type: 'completed', status: 'completed', content: 'Hello world' })

    const messages = database.messages.list(start.data.sessionId)
    expect(messages.map((message) => [message.role, message.content, message.status])).toEqual([
      ['user', 'Hi there', 'completed'],
      ['assistant', 'Hello world', 'completed']
    ])
    expect(messages[1]).toMatchObject({ tokensIn: 3, tokensOut: 5 })
    expect(database.sessions.get(start.data.sessionId)?.title).toBe('Hi there')
    const ledger = database.runs.getRun(start.data.turnId)
    expect(ledger?.run).toMatchObject({ id: start.data.turnId, status: 'completed', lastSeq: 2, mode: 'ask' })
    expect(ledger?.events.map((event) => event.type)).toEqual(['run.started', 'run.completed'])
    expect(service.activeTurnCount).toBe(0)
  })

  it('persists partial content as interrupted when a running turn is stopped', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () =>
        createAdapter([{ type: 'text_delta', text: 'Partial answer' }], { hangAfter: 1 })
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Explain streaming' },
      (event) => {
        events.push(event)
        if (event.type === 'text_delta') service.abort({ turnId: event.turnId })
      }
    )

    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    expect(events.at(-1)).toMatchObject({ type: 'completed', status: 'interrupted' })
    const assistant = database.messages
      .list(start.data.sessionId)
      .find((message) => message.role === 'assistant')
    expect(assistant).toMatchObject({ content: 'Partial answer', status: 'interrupted' })
    expect(service.activeTurnCount).toBe(0)
  })

  it('reports a failed provider stream without inventing assistant content', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () => ({
        id: 'test',
        label: 'Test',
        baseUrl: 'http://127.0.0.1:1234/v1',
        listModels: async () => [],
        streamChat: async function* (): AsyncGenerator<StreamEvent> {
          yield { type: 'text_delta', text: 'partial' }
          throw new Error('socket closed')
        }
      })
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Break please' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    expect(events.some((event) => event.type === 'error')).toBe(true)
    expect(events.at(-1)).toMatchObject({ type: 'completed', status: 'error' })
    const assistant = database.messages
      .list(start.data.sessionId)
      .find((message) => message.role === 'assistant')
    expect(assistant).toMatchObject({ content: 'partial', status: 'error' })
  })

  it('rejects invalid input and unknown providers without creating a session', async () => {
    const database = openTestDatabase()
    const service = new ChatService({
      database,
      createAdapter: async () => {
        throw new Error('adapter must not be created')
      }
    })

    const invalid = await service.send({ providerId: 'not-a-uuid', model: '', content: '' }, () => undefined)
    const unknown = await service.send(
      { providerId: randomUUID(), model: 'local-model', content: 'Hello' },
      () => undefined
    )

    expect(invalid).toMatchObject({ ok: false, error: { code: 'E-CHAT-INVALID' } })
    expect(unknown).toMatchObject({ ok: false, error: { code: 'E-CHAT-PROVIDER-NOT-FOUND' } })
    expect(database.sessions.list()).toEqual([])
  })

  it('runs a model-requested tool, persists it as a message, and keeps the transcript honest', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'notes.md'), 'workspace secret plan')

    let call = 0
    const turns: readonly (readonly StreamEvent[])[] = [
      [
        { type: 'tool_call_delta', index: 0, id: 'call-1', name: 'read_file', argumentsDelta: '{"path":"notes.md"}' },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'The note lists a plan.' }, { type: 'finish', reason: 'stop' }]
    ]

    let gateway: ApprovalGateway | undefined
    gateway = new ApprovalGateway({
      timeoutMs: 100,
      send: (request) => {
        queueMicrotask(() => gateway?.respond({ requestId: request.id, response: 'approve' }))
        return true
      }
    })

    const service = new ChatService({
      database,
      getWorkspace: () => workspace,
      toolRunner: new ToolRunner({
        registry: createDefaultToolRegistry(),
        approvals: gateway,
        getWorkspace: () => workspace
      }),
      createAdapter: async () => ({
        id: 'test',
        label: 'Test',
        baseUrl: 'http://127.0.0.1:1234/v1',
        listModels: async () => [],
        streamChat: function (): AsyncGenerator<StreamEvent> {
          const events = turns[Math.min(call, turns.length - 1)] ?? []
          call += 1
          return (async function* () {
            for (const event of events) yield event
          })()
        }
      })
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Summarize notes.md' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    const toolEvents = events.filter((event) => event.type === 'tool_status')
    expect(toolEvents.length).toBeGreaterThanOrEqual(2)
    expect(events.at(-1)).toMatchObject({
      type: 'completed',
      status: 'completed',
      content: 'The note lists a plan.'
    })

    const messages = database.messages.list(start.data.sessionId)
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool'])

    const toolMessage = messages[2]
    expect(toolMessage).toMatchObject({ role: 'tool', status: 'completed' })
    expect(toolMessage?.content.startsWith('Read file')).toBe(true)
    expect(messages[1]).toMatchObject({ content: 'The note lists a plan.', status: 'completed' })
    const ledger = database.runs.getRun(start.data.turnId)
    expect(ledger?.run).toMatchObject({ status: 'completed', mode: 'act' })
    expect(ledger?.events.map((event) => event.type)).toEqual([
      'run.started', 'tool.started', 'tool.completed', 'run.completed'
    ])
    expect(ledger?.events.some((event) => JSON.stringify(event.payload).includes('notes.md'))).toBe(false)
  })

  it('persists the user-selected §17.1 execution mode and its legacy alias', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () =>
        createAdapter([{ type: 'text_delta', text: 'Planned.' }, { type: 'finish', reason: 'stop' }])
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Plan this change', executionMode: 'plan' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    const ledger = database.runs.getRun(start.data.turnId)
    expect(ledger?.run).toMatchObject({ mode: 'plan', executionMode: 'plan' })
    expect(ledger?.events[0]).toMatchObject({ type: 'run.started', payload: { mode: 'plan', executionMode: 'plan' } })
  })

  it('rejects an unknown execution mode before creating a session', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () => {
        throw new Error('adapter must not be created')
      }
    })

    const result = await service.send(
      { providerId, model: 'local-model', content: 'Hello', executionMode: 'act' },
      () => undefined
    )
    expect(result).toMatchObject({ ok: false, error: { code: 'E-CHAT-INVALID' } })
    expect(database.sessions.list()).toEqual([])
  })

  it('enforces the selected execution mode on a model write tool (blocked in Ask)', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const workspace = createWorkspace()
    let call = 0
    const turns: readonly (readonly StreamEvent[])[] = [
      [
        { type: 'tool_call_delta', index: 0, id: 'c1', name: 'write_file', argumentsDelta: JSON.stringify({ path: 'made.txt', content: 'hi' }) },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'Done.' }, { type: 'finish', reason: 'stop' }]
    ]
    let gateway: ApprovalGateway | undefined
    gateway = new ApprovalGateway({
      timeoutMs: 100,
      send: (request) => {
        queueMicrotask(() => gateway?.respond({ requestId: request.id, response: 'approve' }))
        return true
      }
    })
    const permissions = new PermissionService({
      repository: database.permissions,
      approvals: gateway,
      workspaceIdFor: (root) => (root.length === 0 ? null : `ws-${root}`)
    })
    const service = new ChatService({
      database,
      getWorkspace: () => workspace,
      toolRunner: new ToolRunner({
        registry: createDefaultToolRegistry(),
        approvals: gateway,
        getWorkspace: () => workspace,
        authorize: (input, signal) => permissions.authorize(input, signal)
      }),
      createAdapter: async () => ({
        id: 'test',
        label: 'Test',
        baseUrl: 'http://127.0.0.1:1234/v1',
        listModels: async () => [],
        streamChat: function (): AsyncGenerator<StreamEvent> {
          const events = turns[Math.min(call, turns.length - 1)] ?? []
          call += 1
          return (async function* () {
            for (const event of events) yield event
          })()
        }
      })
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Create a file', executionMode: 'ask' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    // Ask is read-only: the write tool is blocked by mode before approval, so no file exists.
    expect(existsSync(join(workspace.path, 'made.txt'))).toBe(false)
    expect(database.runs.getRun(start.data.turnId)?.run).toMatchObject({ mode: 'ask', executionMode: 'ask' })
  })

  it('enforces the Read-only permission mode on a model write tool and persists it', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const workspace = createWorkspace()
    let call = 0
    const turns: readonly (readonly StreamEvent[])[] = [
      [
        { type: 'tool_call_delta', index: 0, id: 'c1', name: 'write_file', argumentsDelta: JSON.stringify({ path: 'made.txt', content: 'hi' }) },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'Done.' }, { type: 'finish', reason: 'stop' }]
    ]
    let gateway: ApprovalGateway | undefined
    gateway = new ApprovalGateway({
      timeoutMs: 100,
      send: (request) => {
        queueMicrotask(() => gateway?.respond({ requestId: request.id, response: 'approve' }))
        return true
      }
    })
    const permissions = new PermissionService({
      repository: database.permissions,
      approvals: gateway,
      workspaceIdFor: (root) => (root.length === 0 ? null : `ws-${root}`)
    })
    const service = new ChatService({
      database,
      getWorkspace: () => workspace,
      toolRunner: new ToolRunner({
        registry: createDefaultToolRegistry(),
        approvals: gateway,
        getWorkspace: () => workspace,
        authorize: (input, signal) => permissions.authorize(input, signal)
      }),
      createAdapter: async () => ({
        id: 'test',
        label: 'Test',
        baseUrl: 'http://127.0.0.1:1234/v1',
        listModels: async () => [],
        streamChat: function (): AsyncGenerator<StreamEvent> {
          const events = turns[Math.min(call, turns.length - 1)] ?? []
          call += 1
          return (async function* () {
            for (const event of events) yield event
          })()
        }
      })
    })

    const events: ChatEvent[] = []
    // Agent execution mode (so tools are exposed), but Read-only permission mode: the write is
    // blocked by the §30.1 hard cap even though it was approved in a normal Ask flow.
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Create a file', executionMode: 'agent', permissionMode: 'read-only' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    expect(existsSync(join(workspace.path, 'made.txt'))).toBe(false)
    expect(database.runs.getRun(start.data.turnId)?.run).toMatchObject({ mode: 'act', permissionMode: 'read-only' })
  })

  it('recovers streaming messages left behind by a crash and replays history after restart', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const service = new ChatService({
      database,
      createAdapter: async () =>
        createAdapter([
          { type: 'text_delta', text: 'Saved reply' },
          { type: 'finish', reason: 'stop' }
        ])
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Remember me' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    const orphanId = randomUUID()
    database.messages.append({
      id: orphanId,
      sessionId: start.data.sessionId,
      role: 'assistant',
      content: 'Never finished',
      status: 'streaming'
    })

    const restarted = new ChatService({
      database,
      createAdapter: async () => {
        throw new Error('adapter must not be created')
      }
    })
    expect(restarted.recoverInterruptedMessages()).toBe(1)

    const messages = restarted.listMessages(start.data.sessionId)
    expect(messages.ok).toBe(true)
    if (!messages.ok) return
    expect(messages.data.map((message) => message.status)).toEqual([
      'completed',
      'completed',
      'interrupted'
    ])
    expect(messages.data.find((message) => message.id === orphanId)?.content).toBe('Never finished')

    const sessions = restarted.listSessions()
    expect(sessions.ok && sessions.data).toHaveLength(1)
  })

  it('renames, archives, searches, exports, and regenerates without duplicating the user message', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const directory = temporaryDirectories[0]
    if (directory === undefined) throw new Error('temporary directory missing')
    const service = new ChatService({
      database,
      attachmentsRoot: join(directory, 'attachments'),
      createAdapter: async () =>
        createAdapter([
          { type: 'text_delta', text: 'First answer' },
          { type: 'finish', reason: 'stop' }
        ])
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Searchable hello' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    const renamed = service.renameSession({ id: start.data.sessionId, title: 'Renamed chat' })
    expect(renamed.ok && renamed.data.title).toBe('Renamed chat')

    const hits = service.search({ query: 'Searchable', limit: 8 })
    expect(hits.ok && hits.data.some((hit) => hit.sessionId === start.data.sessionId)).toBe(true)

    const exported = await service.exportSession(
      { sessionId: start.data.sessionId, format: 'markdown' },
      async (suggestedName, contents) => {
        const path = join(directory, suggestedName)
        writeFileSync(path, contents)
        return path
      }
    )
    expect(exported.ok).toBe(true)

    const regenerator = new ChatService({
      database,
      createAdapter: async () =>
        createAdapter([
          { type: 'text_delta', text: 'Second answer' },
          { type: 'finish', reason: 'stop' }
        ])
    })
    const regeneratedEvents: ChatEvent[] = []
    const regenerated = await regenerator.regenerate(
      {
        sessionId: start.data.sessionId,
        messageId: start.data.assistantMessage.id,
        providerId,
        model: 'local-model'
      },
      (event) => regeneratedEvents.push(event)
    )
    expect(regenerated.ok).toBe(true)
    if (!regenerated.ok) return
    await waitForCompletion(regeneratedEvents)

    const messages = database.messages.list(start.data.sessionId)
    expect(messages.filter((message) => message.role === 'user')).toHaveLength(1)
    expect(messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Second answer', status: 'completed' })

    const archived = service.archiveSession({ id: start.data.sessionId, archived: true })
    expect(archived.ok && archived.data.archived).toBe(true)
    const listed = service.listSessions()
    expect(listed.ok && listed.data).toHaveLength(0)

    const deleted = service.deleteSession({ id: start.data.sessionId })
    expect(deleted.ok).toBe(true)
  })
})

describe('ChatService attachment, model and history integration', () => {
  const capturedAdapter = (requests: ChatRequest[]): ModelAdapter => ({
    id: 'captured', label: 'Captured', baseUrl: 'http://unused.invalid', listModels: async () => [],
    streamChat: async function* (request: ChatRequest) {
      requests.push({ ...request, messages: structuredClone(request.messages) })
      yield { type: 'text_delta', text: 'Evidence received.' }
      yield { type: 'finish', reason: 'stop' }
    }
  })
  const requestText = (request: ChatRequest | undefined): string => JSON.stringify(request?.messages ?? [])

  it('isolates opted-in MCP from Talk, Web Search, Plan and the desktop agent',async()=>{
    const database=openTestDatabase()
    const providerId=createProvider(database)
    const requests:ChatRequest[]=[]
    const runner=new ToolRunner({registry:createDefaultToolRegistry(),approvals:new ApprovalGateway({send:()=>false}),getWorkspace:()=>null})
    const definitions=runner.definitions()
    vi.spyOn(runner,'definitions').mockReturnValue([...definitions,{name:'mcp_sample',description:'demo',inputSchema:{type:'object'}}])
    vi.spyOn(runner,'skillGuidance').mockResolvedValue('Guide for this turn')
    const service=new ChatService({database,createAdapter:async()=>capturedAdapter(requests),toolRunner:runner})
    for(const profile of ['chat','web','plan','mcp'] as const){
      const events:ChatEvent[]=[]
      const reply=await service.send({providerId,model:'local-model',content:'/demo:check',profile},event=>events.push(event))
      expect(reply.ok).toBe(true)
      await waitForCompletion(events)
      const req=requests.at(-1)
      expect(requestText(req)).toContain('Guide for this turn')
      const names=req?.tools?.map(t=>t.name)??[]
      if(profile==='mcp')expect(names).toEqual(['mcp_sample'])
      else expect(names).not.toContain('mcp_sample')
    }
  })

  it('sends desktop-sounding Talk requests without tools and restricts Web Search to web sources', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const requests: ChatRequest[] = []
    const service = new ChatService({
      database, createAdapter: async () => capturedAdapter(requests),
      toolRunner: new ToolRunner({ registry: createDefaultToolRegistry(), approvals: new ApprovalGateway({send: () => false}), getWorkspace: () => null })
    })
    for (const profile of ['chat','web','plan','computer'] as const) {
      const events: ChatEvent[] = []
      const reply = await service.send({providerId, model:'local-model', content:'Open YouTube in my browser', profile}, event => events.push(event))
      expect(reply.ok).toBe(true)
      await waitForCompletion(events)
    }
    expect(requests[0]?.tools ?? []).toEqual([])
    expect(requests[1]?.tools?.map(tool => tool.name).sort()).toEqual(['web_fetch','web_search'])
    expect(requests).toHaveLength(4)
    for (const request of requests) {
      expect(request.tools?.map(tool => tool.name) ?? []).not.toContain('computer_use')
    }
  })

  it('passes an approved Web Search query to the search backend and returns its source to the model', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const queries: string[] = []
    const requests: ChatRequest[] = []
    const approvals = new ApprovalGateway({send: request => {
      queueMicrotask(() => approvals.respond({requestId:request.id, response:'approve'}))
      return true
    }})
    const service = new ChatService({ database,
      toolRunner: new ToolRunner({registry:createDefaultToolRegistry(), approvals, getWorkspace:() => null,
        getSearchBackend: () => ({ label:'Search fixture', search:async query => {
          queries.push(query)
          return [{title:'Reference', url:'https://example.org/reference', snippet:'Search fixture source.'}]
        }}) }),
      createAdapter:async () => ({ ...capturedAdapter([]), streamChat:async function* (request: ChatRequest) {
        requests.push(request)
        if (requests.length === 1) {
          yield {type:'tool_call_delta', index:0, id:'lookup', name:'web_search', argumentsDelta:'{"query":"local reference"}'}
          yield {type:'finish', reason:'tool_calls'}
        } else {
          yield {type:'text_delta', text:'Reference found.'}
          yield {type:'finish', reason:'stop'}
        }
      } })
    })
    const events: ChatEvent[] = []
    const result = await service.send({providerId, model:'local-model', profile:'web', content:'Find the local reference'}, event => events.push(event))
    expect(result.ok).toBe(true)
    await waitForCompletion(events)
    expect(queries).toEqual(['local reference'])
    expect(requestText(requests[1])).toContain('https://example.org/reference')
  })

  it('deletes only the selected conversation and its unreferenced managed files', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const directory = temporaryDirectories.at(-1)!
    const root = join(directory, 'attachments')
    const projectFile = join(directory, 'project-source.ts')
    writeFileSync(projectFile, 'keep this project')
    const service = new ChatService({ database, attachmentsRoot: root, createAdapter: async () => capturedAdapter([]) })
    const events: ChatEvent[] = []
    const start = await service.send({ providerId, model: 'local-model', content: 'Read file', attachments: [{ name: 'facts.txt', mimeType: 'text/plain', bytes: Buffer.from('facts') }], profile: 'chat' }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    const attached = database.attachments.listBySession(start.data.sessionId)[0]!
    expect(existsSync(attached.path)).toBe(true)
    expect(service.deleteSession({ id: start.data.sessionId }).ok).toBe(true)
    expect(existsSync(attached.path)).toBe(false)
    expect(readFileSync(projectFile, 'utf8')).toBe('keep this project')
  })

  it('persists attachment/reference evidence and replays it through edit and regenerate branches', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const root = join(temporaryDirectories.at(-1)!, 'attachments')
    const requests: ChatRequest[] = []
    const service = new ChatService({ database, attachmentsRoot: root, createAdapter: async () => capturedAdapter(requests) })
    const events: ChatEvent[] = []
    const start = await service.send({ providerId, model: 'local-model', content: 'Read selected facts', attachments: [{ name: 'facts.csv', mimeType: 'text/csv', bytes: Buffer.from('planet,count\nSaturn,146') }], references: [{ id: randomUUID(), kind: 'selection', name: 'Selected lines', content: 'Immutable selected number 146\nOPENAI_API_KEY=should-never-leak' }] }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    expect(requestText(requests[0])).toContain('Saturn,146')
    expect(requestText(requests[0])).toContain('Immutable selected number 146')
    expect(requestText(requests[0])).not.toContain('should-never-leak')
    expect(start.data.userMessage.content).toBe('Read selected facts')
    const row = database.attachments.listByMessage(start.data.userMessage.id)[0]!
    expect(readFileSync(row.path, 'utf8')).toBe('planet,count\nSaturn,146')
    expect(JSON.stringify(database.messages.get(start.data.userMessage.id)?.toolCalls)).toContain(row.id)
    expect(JSON.stringify(database.messages.get(start.data.userMessage.id)?.toolCalls)).not.toContain('should-never-leak')
    const editedEvents: ChatEvent[] = []
    const edited = await service.editMessage({ sessionId: start.data.sessionId, messageId: start.data.userMessage.id, providerId, model: 'local-model', content: 'Edited question' }, (event) => editedEvents.push(event))
    expect(edited.ok).toBe(true); if (!edited.ok) return
    await waitForCompletion(editedEvents)
    expect(requestText(requests[1])).toContain('Saturn,146')
    expect(requestText(requests[1])).toContain('Immutable selected number 146')
    expect(requestText(requests[1])).not.toContain('Read selected facts')
    expect(database.attachments.listByMessage(edited.data.userMessage.id)[0]).toMatchObject({ path: row.path })
    expect(database.attachments.listByMessage(edited.data.userMessage.id)[0]?.id).not.toBe(row.id)
    const reloaded = new ChatService({ database, attachmentsRoot: root, createAdapter: async () => capturedAdapter(requests) })
    const retryEvents: ChatEvent[] = []
    const retry = await reloaded.regenerate({ sessionId: start.data.sessionId, messageId: start.data.assistantMessage.id, providerId, model: 'local-model' }, (event) => retryEvents.push(event))
    expect(retry.ok).toBe(true); if (!retry.ok) return
    await waitForCompletion(retryEvents)
    expect(requestText(requests[2])).toContain('Saturn,146')
    expect(requestText(requests[2])).not.toContain('Edited question')
  })

  it('sends image ContentParts based on declared vision with no verification gate', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    database.providers.update(providerId, { verification: null, modelsCache: [{ id: 'local-model', name: 'Local', capabilities: ['vision'] }] })
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC9sAAAAASUVORK5CYII=', 'base64')
    const requests: ChatRequest[] = []; const events: ChatEvent[] = []
    const service = new ChatService({ database, attachmentsRoot: join(temporaryDirectories.at(-1)!, 'attachments'), createAdapter: async () => capturedAdapter(requests) })
    const start = await service.send({ providerId, model: 'local-model', content: '', attachments: [{ name: 'pixel.png', mimeType: 'image/png', bytes }] }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    const parts = requests[0]?.messages.flatMap((entry) => typeof entry.content === 'string' ? [] : entry.content)
    expect(parts).toContainEqual({ type: 'image', mediaType: 'image/png', data: bytes.toString('base64') })
  })

  it('persists visible unsupported attachment diagnostics without fabricating extraction', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const requests: ChatRequest[] = []; const events: ChatEvent[] = []
    const service = new ChatService({ database, attachmentsRoot: join(temporaryDirectories.at(-1)!, 'attachments'), createAdapter: async () => capturedAdapter(requests) })
    const start = await service.send({ providerId, model: 'local-model', content: 'Read this', attachments: [{ name: 'file.pdf', mimeType: 'application/pdf', bytes: Buffer.from('%PDF-not-extracted') }] }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    expect(start.data.userMessage.error?.code).toBe('E-ATTACHMENT-UNSUPPORTED')
    const page = service.listMessagesPage({ sessionId: start.data.sessionId })
    expect(page.ok && page.data.items[0]?.error?.code).toBe('E-ATTACHMENT-UNSUPPORTED')
    expect(requestText(requests[0])).not.toContain('%PDF-not-extracted')
    expect(requestText(requests[0])).toContain('no safe text extractor')
  })

  it('accepts reference-only sends and forwards reasoning options for send, edit and regenerate', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const capabilities = { protocol: 'openai', modes: ['effort'], efforts: ['low', 'high'] }
    database.providers.update(providerId, { verification: null, modelsCache: [{ id: 'local-model', name: 'Custom', contextWindow: 64000, reasoningCapabilities: capabilities }] })
    const requests: ChatRequest[] = []; const events: ChatEvent[] = []
    const service = new ChatService({ database, createAdapter: async () => capturedAdapter(requests) })
    const start = await service.send({ providerId, model: 'local-model', content: '', references: [{ id: randomUUID(), kind: 'text', name: 'Context', content: 'Reference-only evidence' }], reasoning: { mode: 'effort', effort: 'high' }, profile: 'chat' }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    const editEvents: ChatEvent[] = []
    const edit = await service.editMessage({ providerId, model: 'local-model', sessionId: start.data.sessionId, messageId: start.data.userMessage.id, content: 'Edit with low effort', reasoning: { mode: 'effort', effort: 'low' }, profile: 'chat' }, (event) => editEvents.push(event))
    expect(edit.ok).toBe(true); if (!edit.ok) return
    await waitForCompletion(editEvents)
    const retryEvents: ChatEvent[] = []
    const retry = await service.regenerate({ providerId, model: 'local-model', sessionId: start.data.sessionId, messageId: edit.data.assistantMessage.id, reasoning: { mode: 'providerDefault' }, profile: 'chat' }, (event) => retryEvents.push(event))
    expect(retry.ok).toBe(true); if (!retry.ok) return
    await waitForCompletion(retryEvents)
    expect(requests.map((request) => request.reasoning)).toEqual([{ mode: 'effort', effort: 'high' }, { mode: 'effort', effort: 'low' }, { mode: 'providerDefault' }])
    for (const request of requests) {
      expect(request.reasoningCapabilities).toEqual(capabilities)
      expect(request.contextWindowTokens).toBe(64000)
      expect(request.tools).toBeUndefined()
      expect(requestText(request)).toContain('Reference-only evidence')
    }
  })

  it.each(['chat', 'plan'] as const)('enforces the %s profile despite full permission and model-requested writes', async (profile) => {
    const database = openTestDatabase(); const providerId = createProvider(database); const workspace = createWorkspace()
    const approval = vi.fn(() => false)
    const gateway = new ApprovalGateway({ timeoutMs: 100, send: approval })
    const permissions = new PermissionService({ repository: database.permissions, approvals: gateway, workspaceIdFor: () => 'workspace' })
    const requests: ChatRequest[] = []
    const service = new ChatService({
      database, getWorkspace: () => workspace,
      toolRunner: new ToolRunner({ registry: createDefaultToolRegistry(), approvals: gateway, getWorkspace: () => workspace, authorize: (input, signal) => permissions.authorize(input, signal) }),
      createAdapter: async () => ({
        id: 'test', label: 'Test', baseUrl: 'http://unused.invalid', listModels: async () => [],
        streamChat: async function* (request: ChatRequest) {
          requests.push({ ...request, messages: structuredClone(request.messages) })
          if (requests.length === 1) {
            yield { type: 'tool_call_delta', index: 0, id: 'write-attempt', name: 'write_file', argumentsDelta: JSON.stringify({ path: 'forbidden.txt', content: 'should not exist' }) }
            yield { type: 'finish', reason: 'tool_calls' }
          } else { yield { type: 'text_delta', text: 'Write unavailable.' }; yield { type: 'finish', reason: 'stop' } }
        }
      })
    })
    const events: ChatEvent[] = []
    const start = await service.send({ providerId, model: 'local-model', content: 'Try to write', profile, executionMode: 'agent', permissionMode: 'full' }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    expect(existsSync(join(workspace.path, 'forbidden.txt'))).toBe(false)
    expect(approval).not.toHaveBeenCalled()
    expect(database.runs.getRun(start.data.turnId)?.run.executionMode).toBe(profile === 'chat' ? 'ask' : 'plan')
    if (profile === 'chat') expect(requests[0]?.tools).toBeUndefined()
    else expect(requests[0]?.tools?.length).toBeGreaterThan(0)
  })

  it('hydrates sanitized provider errors per message after service reload', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const service = new ChatService({ database, createAdapter: async () => ({
      id: 'bad', label: 'Bad', baseUrl: 'http://unused.invalid', listModels: async () => [],
      streamChat: async function* () { throw new Error('Invalid API key OPENAI_API_KEY=super-private-key'); yield { type: 'finish', reason: 'stop' } }
    }) })
    const events: ChatEvent[] = []
    const start = await service.send({ providerId, model: 'local-model', content: 'Hello' }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    const reloaded = new ChatService({ database, createAdapter: async () => { throw new Error('not called') } })
    const page = reloaded.listMessagesPage({ sessionId: start.data.sessionId })
    expect(page.ok).toBe(true); if (!page.ok) return
    const error = page.data.items.find((item) => item.id === start.data.assistantMessage.id)?.error
    expect(error?.message).toContain('Invalid API key')
    expect(error?.message).toContain('[REDACTED]')
    expect(JSON.stringify(error)).not.toContain('super-private-key')
    expect(JSON.stringify(events)).not.toContain('super-private-key')
    expect(page.data.items[0]?.error).toBeUndefined()
  })

  it('uses bounded page history for model requests and validates public cursors', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database); const sessionId = randomUUID()
    database.sessions.create({ id: sessionId, title: 'Paged conversation' })
    for (let index = 0; index < 85; index += 1) database.messages.append({ id: randomUUID(), sessionId, role: index % 2 ? 'assistant' : 'user', content: `message-number-${index}` })
    const requests: ChatRequest[] = []
    const service = new ChatService({ database, createAdapter: async () => capturedAdapter(requests) })
    const first = service.listMessagesPage({ sessionId, limit: 10 }); expect(first.ok).toBe(true); if (!first.ok) return
    expect(first.data.items).toHaveLength(10); expect(first.data.nextCursor).not.toBeNull()
    expect(service.listMessagesPage({ sessionId, limit: 101 })).toMatchObject({ ok: false, error: { code: 'E-CHAT-PAGE-INVALID' } })
    expect(service.listSessionsPage({ limit: 1 })).toMatchObject({ ok: true, data: { items: [{ id: sessionId }] } })
    expect(service.listSessionsPage({ limit: -1 })).toMatchObject({ ok: false })
    const allPath = vi.spyOn(database.messages, 'activePath').mockImplementation(() => { throw new Error('unbounded history forbidden') })
    const pagePath = vi.spyOn(database.messages, 'activePathPage')
    const events: ChatEvent[] = []
    const start = await service.send({ sessionId, providerId, model: 'local-model', content: 'Latest question' }, (event) => events.push(event))
    expect(start.ok).toBe(true); if (!start.ok) return
    await waitForCompletion(events)
    expect(allPath).not.toHaveBeenCalled()
    expect(pagePath).toHaveBeenCalledWith(sessionId, { limit: 60 })
    expect(requests[0]?.messages.filter((item) => item.role !== 'system')).toHaveLength(60)
    expect(requestText(requests[0])).not.toContain('message-number-0')
    expect(service.listMessagesPage({ sessionId, limit: 10, cursor: first.data.nextCursor })).toMatchObject({ ok: false, error: { code: 'HISTORY_CURSOR_STALE' } })
  })

  it('never calls the model on attachment persistence failure and rolls back rows and files', async () => {
    const database = openTestDatabase(); const providerId = createProvider(database)
    const root = join(temporaryDirectories.at(-1)!, 'attachments'); const requests: ChatRequest[] = []
    vi.spyOn(database.attachments, 'create').mockImplementation(() => { throw new Error('disk row failure') })
    const service = new ChatService({ database, attachmentsRoot: root, createAdapter: async () => capturedAdapter(requests) })
    const result = await service.send({ providerId, model: 'local-model', content: 'Read', attachments: [{ name: 'text.txt', mimeType: 'text/plain', bytes: Buffer.from('not sent') }] }, () => undefined)
    expect(result).toMatchObject({ ok: false, error: { code: 'E-CHAT-MESSAGE-SAVE' } })
    expect(requests).toEqual([])
    const session = database.sessions.list()[0]!
    expect(database.messages.list(session.id)).toEqual([])
    expect(database.attachments.listBySession(session.id)).toEqual([])
    expect(readdirSync(join(root, session.id))).toEqual([])
  })
})

// §30.2 end-to-end: one model step with THREE deletes becomes ONE grouped approval;
// the checked subset executes, the unchecked action is denied, and every action keeps
// its own durable decision row.
describe('ChatService §30.2 batch approval', () => {
  it('groups consecutive deletes into one approval and applies the per-item outcome', async () => {
    const database = openTestDatabase()
    const providerId = createProvider(database)
    const workspace = createWorkspace()
    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      writeFileSync(join(workspace.path, name), 'content')
    }

    const sentBatches: Array<{ id: string; items: Array<{ id: string; title: string }> }> = []
    let gateway: ApprovalGateway | undefined
    gateway = new ApprovalGateway({
      send: () => false, // a single prompt must NOT be needed for the grouped deletes
      sendBatch: (request) => {
        sentBatches.push({ id: request.id, items: request.items.map((item) => ({ id: item.id, title: item.title })) })
        queueMicrotask(() => {
          gateway?.respondBatch({
            kind: 'batch',
            requestId: request.id,
            response: 'approve',
            approvedItemIds: [request.items[0]!.id, request.items[2]!.id]
          })
        })
        return true
      }
    })

    const permissions = new PermissionService({
      repository: database.permissions,
      approvals: gateway,
      workspaceIdFor: () => 'ws-1'
    })
    const trashed: string[] = []
    const toolRunner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      approvals: gateway,
      getWorkspace: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      authorize: (input, signal) => permissions.authorize(input, signal),
      trashItem: async (absolutePath) => {
        trashed.push(absolutePath)
      }
    })

    let call = 0
    const turns: readonly (readonly StreamEvent[])[] = [
      [
        { type: 'tool_call_delta', index: 0, id: 'call-1', name: 'move_to_trash', argumentsDelta: '{"path":"a.txt"}' },
        { type: 'tool_call_delta', index: 1, id: 'call-2', name: 'move_to_trash', argumentsDelta: '{"path":"b.txt"}' },
        { type: 'tool_call_delta', index: 2, id: 'call-3', name: 'move_to_trash', argumentsDelta: '{"path":"c.txt"}' },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'Deleted two of three.' }, { type: 'finish', reason: 'stop' }]
    ]
    const service = new ChatService({
      database,
      getWorkspace: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      authorizeBatch: (entries, options, signal) => permissions.authorizeBatch(entries, options, signal),
      toolRunner,
      createAdapter: async () => ({
        id: 'test',
        label: 'Test',
        baseUrl: 'http://127.0.0.1:1234/v1',
        listModels: async () => [],
        streamChat: function (): AsyncGenerator<StreamEvent> {
          const events = turns[Math.min(call, turns.length - 1)] ?? []
          call += 1
          return (async function* () {
            for (const event of events) yield event
          })()
        }
      })
    })

    const events: ChatEvent[] = []
    const start = await service.send(
      { providerId, model: 'local-model', content: 'Delete a.txt, b.txt and c.txt' },
      (event) => events.push(event)
    )
    expect(start.ok).toBe(true)
    if (!start.ok) return
    await waitForCompletion(events)

    // ONE grouped request carrying all three calls, in order.
    expect(sentBatches).toHaveLength(1)
    expect(sentBatches[0]?.items.map((item) => item.id)).toEqual(['call-1', 'call-2', 'call-3'])

    // The checked items executed; the unchecked one did not.
    expect(trashed.map((path) => basename(path)).sort()).toEqual(['a.txt', 'c.txt'])

    // One durable decision per action, all attributed to the grouped approval.
    const decisions = database.permissions.listDecisions({ runId: start.data.turnId })
    expect(decisions).toHaveLength(3)
    expect(decisions.map((decision) => decision.outcome).sort()).toEqual(['confirmed', 'confirmed', 'denied'])
    expect(decisions.every((decision) => decision.ruleId === 'batch-approval')).toBe(true)

    // The denied call is reported as denied to the model and the turn still completes.
    const toolStatuses = events.filter((event) => event.type === 'tool_status')
    expect(toolStatuses.length).toBeGreaterThanOrEqual(3)
    expect(events.at(-1)).toMatchObject({ type: 'completed', content: 'Deleted two of three.' })
  })
})
