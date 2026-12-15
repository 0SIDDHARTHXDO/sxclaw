import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { ChatRequest, ModelAdapter, ModelMetadata, StreamEvent } from '@openassist/providers'
import type { CodeAgentEvent, CodeAgentStartInput, CodePatchOp, Workspace } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeAgentService, type CodeAgentServiceOptions } from './code-agent-service'
import { CodeWorkspaceService } from './code-workspace-service'
import { CodePatchService } from './code-patch-service'
import { CodeTaskService } from './code-task-service'
import { ApprovalGateway } from './approval-gateway'

/**
 * End-to-end integration of the coding agent (PRDIDE §7.4–§7.10, §13.2) with NO
 * fakes in the tested subsystems. Only the LLM transport is deterministic: an
 * in-process ModelAdapter that implements the REAL provider interface and yields
 * scripted `tool_call_delta` → `finish` events, injected through the SAME
 * `createAdapter` seam production uses. Everything downstream is the real thing —
 * the shared AgentLoopRunner, the pure gate, CodePatchService against a REAL temp
 * workspace on disk, and the hash-chained audit trail persisted to a REAL sqlite
 * database. The assertions read genuine artifacts (files on disk, DB rows, chain
 * integrity), never a hardcoded pass.
 */

type ScriptedTurn =
  | { readonly kind: 'tool'; readonly id: string; readonly name: string; readonly args: unknown }
  | { readonly kind: 'finish'; readonly reason?: string }

/** Deterministic replacement for the network transport only. */
class ScriptedModelAdapter implements ModelAdapter {
  readonly id = 'scripted-provider'
  readonly label = 'Scripted deterministic adapter'
  readonly baseUrl = 'memory://scripted'
  #cursor = 0
  readonly #turns: readonly ScriptedTurn[]
  readonly #beforeTurn: ((index: number, signal: AbortSignal) => Promise<void>) | undefined

  constructor(turns: readonly ScriptedTurn[], beforeTurn?: (index: number, signal: AbortSignal) => Promise<void>) {
    this.#turns = turns
    this.#beforeTurn = beforeTurn
  }

  async listModels(): Promise<ModelMetadata[]> {
    return [{ id: 'scripted-model', name: 'Scripted Model' }]
  }

  readonly requests: ChatRequest[] = []
  async *streamChat(request: ChatRequest): AsyncIterable<StreamEvent> {
    const { signal: _signal, onActivity: _onActivity, ...snapshot } = request
    this.requests.push(structuredClone(snapshot))
    const index = this.#cursor
    this.#cursor += 1
    const signal = request.signal ?? new AbortController().signal
    if (this.#beforeTurn !== undefined) await this.#beforeTurn(index, signal)
    // A STOP that lands while we are blocked must yield ZERO output — a real
    // transport would have been cancelled mid-flight before emitting anything.
    if (signal.aborted) return
    const turn = this.#turns[index] ?? ({ kind: 'finish' } as const)
    if (turn.kind === 'tool') {
      yield {
        type: 'tool_call_delta',
        index: 0,
        id: turn.id,
        name: turn.name,
        argumentsDelta: JSON.stringify(turn.args)
      }
      yield { type: 'finish', reason: 'tool_calls' }
      return
    }
    yield { type: 'finish', reason: turn.reason ?? 'stop' }
  }
}

interface Deferred<T> {
  readonly promise: Promise<T>
  resolve: (value: T) => void
}

const defer = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const waitForAbort = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    signal.addEventListener('abort', () => resolve(), { once: true })
  })

const waitFor = async <T>(get: () => T | undefined, timeoutMs = 5_000): Promise<T> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = get()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('waitFor timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const snapshotDir = (root: string): Record<string, string> => {
  const files: Record<string, string> = {}
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) walk(join(dir, entry.name), rel)
      else files[rel] = readFileSync(join(dir, entry.name), 'utf8')
    }
  }
  walk(root, '')
  return files
}

const databases: OpenAssistDatabase[] = []
const workspaceServices: CodeWorkspaceService[] = []
const taskServices: CodeTaskService[] = []
const temporaryDirectories: string[] = []

interface Harness {
  readonly service: CodeAgentService
  readonly patchService: CodePatchService
  readonly database: OpenAssistDatabase
  readonly root: string
  readonly events: CodeAgentEvent[]
}

const createHarness = (adapter: ModelAdapter, fixture: Record<string, string> = {}, options: Partial<CodeAgentServiceOptions> = {}): Harness => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-agent-test-'))
  temporaryDirectories.push(directory)
  const root = join(directory, 'workspace')
  mkdirSync(root, { recursive: true })
  for (const [name, content] of Object.entries(fixture)) {
    const abs = join(root, name)
    mkdirSync(join(abs, '..'), { recursive: true })
    writeFileSync(abs, content, 'utf8')
  }

  const database = openDatabase(join(directory, 'db', 'agent.sqlite'))
  databases.push(database)
  database.providers.create({
    id: 'scripted-provider',
    kind: 'openai-compatible',
    label: 'Scripted',
    enabled: true,
    defaultModel: 'scripted-model',
    verification: {
      modelId: 'scripted-model',
      verifiedAt: 1,
      latencyMs: 1,
      capabilities: ['generation', 'streaming', 'tools']
    }
  })

  // The workspace pointer starts null so CodeWorkspaceService's constructor does
  // NOT open an fs watcher on the temp dir (a stray handle blocks rmSync on
  // Windows); we point it at the real fixture immediately afterwards.
  let workspace: Workspace | null = null
  const getWorkspace = (): Workspace | null => workspace
  const events: CodeAgentEvent[] = []

  const workspaceService = new CodeWorkspaceService({
    database,
    getWorkspace,
    setWorkspace: (next) => {
      workspace = next
    },
    pickFolder: async () => undefined,
    trashItem: async () => undefined,
    onEvent: () => undefined
  })
  workspaceServices.push(workspaceService)

  const patchService = new CodePatchService({
    database,
    getWorkspace,
    trashItem: async () => undefined,
    onApplied: () => undefined
  })

  const taskService = new CodeTaskService({
    getWorkspaceRoot: () => workspace?.path ?? null,
    onEvent: () => undefined
  })
  taskServices.push(taskService)

  const service = new CodeAgentService({
    database,
    getWorkspace,
    createAdapter: async () => adapter,
    approvals: new ApprovalGateway({ send: () => false }),
    workspaceService,
    patchService,
    taskService,
    onEvent: (event) => events.push(event),
    ...options
  })

  workspace = { path: root, name: 'workspace' }
  return { service, patchService, database, root, events }
}

const startInput = (message: string): CodeAgentStartInput => ({
  sessionId: null,
  modelRef: 'scripted-provider/scripted-model',
  message,
  context: []
})

const findDone = (events: CodeAgentEvent[], turnId: string) =>
  events.find(
    (event): event is Extract<CodeAgentEvent, { type: 'done' }> =>
      event.type === 'done' && event.turnId === turnId
  )

afterEach(async () => {
  while (taskServices.length > 0) taskServices.pop()?.shutdown()
  while (workspaceServices.length > 0) workspaceServices.pop()?.shutdown()
  for (const database of databases.splice(0)) database.close()
  await new Promise((resolve) => setTimeout(resolve, 300))
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true, maxRetries: 12, retryDelay: 500 })
    }
  }
})

describe('CodeAgentService (real subsystems, deterministic transport)', () => {
  it.each(['plan', 'chat'] as const)('hard-filters writes and task/browser execution in %s profile even at execute level', async profile => {
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'forged-write', name: 'propose_patch', args: { ops: [{ op: 'CREATE_FILE', path: 'bad.ts', content: 'x' }] } }])
    const { service, events, root } = createHarness(adapter)
    service.setPermission('execute')
    const { turnId } = service.start(startInput('Inspect only'), { profile })
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.patchIds).toEqual([])
    expect(existsSync(join(root, 'bad.ts'))).toBe(false)
    expect(adapter.requests[0]?.tools?.map(tool => tool.name)).not.toEqual(expect.arrayContaining(['propose_patch']))
    expect(adapter.requests[0]?.tools?.some(tool => ['run_task', 'verify', 'browser_verify', 'browser_open', 'browser_act'].includes(tool.name))).toBe(false)
  })

  it('reattaches an active turn and consumes a restart checkpoint once for the same owner', async () => {
    const adapter = new ScriptedModelAdapter([{ kind: 'finish' }, { kind: 'finish' }],
      async (index, signal) => { if (index === 0) await waitForAbort(signal) })
    let owner = 'original owner'
    const { service, events } = createHarness(adapter, {}, {
      getOwnerIdentity: () => owner, getWorkspaceTrust: () => 'trusted'
    })
    const { turnId, sessionId } = service.start(startInput('Finish the calculator'))
    await waitFor(() => adapter.requests[0])
    expect(service.reconnect().activeTurn).toMatchObject({ turnId, sessionId })
    service.checkpointForQuit()
    service.shutdown()
    await waitFor(() => findDone(events, turnId))
    owner = 'different owner'
    expect(service.reconnect().activeTurn).toBeUndefined()
    owner = 'original owner'
    const next = service.reconnect().activeTurn!
    expect(next.sessionId).toBe(sessionId)
    expect(next.turnId).not.toBe(turnId)
    await waitFor(() => findDone(events, next.turnId))
    expect(service.reconnect().activeTurn).toBeUndefined()
    expect(adapter.requests).toHaveLength(2)
  })

  it('forwards only guarded registry tools with the exact turn signal and run identity; bounds untrusted output', async () => {
    const execute = vi.fn(async () => ({ content: 'documentation '.repeat(5000), isError: false }))
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'docs', name: 'web_fetch', args: { url: 'https://docs.example.test/' } }])
    const { service, events } = createHarness(adapter, {}, { toolRunner: { execute, definitions: () => ['web_fetch', 'run_shell', 'edit_file', 'computer_use'].map(name => ({ name, description: name, inputSchema: { type: 'object' } })) } })
    const { turnId } = service.start(startInput('Find docs'))
    await waitFor(() => findDone(events, turnId))
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'web_fetch' }), expect.objectContaining({ runId: turnId, permissionMode: 'ask', signal: expect.any(AbortSignal) }))
    expect(adapter.requests[0]?.tools?.some(tool => ['run_shell', 'edit_file', 'computer_use'].includes(tool.name))).toBe(false)
    const result = adapter.requests[1]?.messages.find(message => message.role === 'tool')?.content
    expect(typeof result).toBe('string')
    expect(String(result)).toContain('Untrusted data')
    expect(String(result).length).toBeLessThanOrEqual(24_000)
  })

  it('blocks registry network in untrusted workspaces and does not call an unconfigured search backend', async () => {
    const execute = vi.fn(async () => ({ content: 'must not run', isError: false }))
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'docs', name: 'web_fetch', args: { url: 'https://docs.example.test/' } }, { kind: 'tool', id: 'search', name: 'web_search', args: { query: 'x' } }])
    const { service, events } = createHarness(adapter, {}, { getWorkspaceTrust: () => 'untrusted', toolRunner: { execute, definitions: () => ['web_fetch', 'web_search'].map(name => ({ name, description: name, inputSchema: { type: 'object' } })) } })
    const { turnId } = service.start(startInput('Read docs'))
    await waitFor(() => findDone(events, turnId))
    expect(execute).not.toHaveBeenCalled()
    expect(adapter.requests[0]?.tools?.some(tool => tool.name === 'web_search')).toBe(false)
  })

  it('does not forward secret-guarded file contents through search_code', async () => {
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'search', name: 'search_code', args: { query: 'secret-marker' } }])
    const { service, events } = createHarness(adapter, { '.env': 'secret-marker=must-not-egress', 'index.ts': '// secret-marker is a test label' })
    const { turnId } = service.start(startInput('Find a label'))
    await waitFor(() => findDone(events, turnId))
    const messages = JSON.stringify(adapter.requests[1]?.messages)
    expect(messages).not.toContain('must-not-egress')
    expect(messages).toContain('index.ts')
  })

  it('cancels the old owner turn before forwarding a completed tool result to another model request', async () => {
    let owner = 'owner-a'
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'docs', name: 'web_fetch', args: { url: 'https://docs.example.test/' } }])
    const { service, events } = createHarness(adapter, {}, { getOwnerIdentity: () => owner, toolRunner: { definitions: () => [{ name: 'web_fetch', description: 'docs', inputSchema: { type: 'object' } }], execute: async () => { owner = 'owner-b'; return { content: 'private old owner data', isError: false } } } })
    const { turnId } = service.start(startInput('Read docs'))
    await waitFor(() => findDone(events, turnId))
    expect(adapter.requests).toHaveLength(1)
  })

  it('returns the failed check to the model and reruns it after a second approved repair', async () => {
    const adapter = new ScriptedModelAdapter([
      {kind:'tool', id:'first', name:'propose_patch', args:{ops:[{op:'REPLACE_FILE',path:'total.cjs',content:'module.exports = (a,b) => a-b\n'}]}},
      {kind:'tool', id:'repair', name:'propose_patch', args:{ops:[{op:'REPLACE_FILE',path:'total.cjs',content:'module.exports = (a,b) => a+b\n'}]}},
      {kind:'finish'}
    ])
    const {service, patchService, events, root} = createHarness(adapter,{
      'total.cjs':'module.exports = () => 0\n',
      'package.json': JSON.stringify({name:'retry-workflow',private:true,scripts:{test:'node check.cjs'}}),
      'check.cjs': "const total=require('./total.cjs')(18,24);require('node:fs').appendFileSync('history.txt',String(total)+';');require('node:assert').equal(total,42,'incorrect total')"
    },{approvals:{request:async()=>true} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start({...startInput('Fix addition'),verifyEdits:true,maxRepairAttempts:1})
    for (let i=0;i<2;i++) {
      const patchId = await waitFor(() => events.filter(e=>e.type==='proposal')[i]?.patchId, 30_000)
      expect((await patchService.apply({patchId, dirtyPaths:[]})).status).toBe('applied')
    }
    await waitFor(() => findDone(events,turnId),30_000)
    expect(readFileSync(join(root,'history.txt'),'utf8')).toBe('-6;42;')
    expect(String(adapter.requests[1]?.messages.find(m=>m.role==='tool')?.content)).toContain('incorrect total')
    expect(String(adapter.requests.at(-1)?.messages.filter(m=>m.role==='tool').at(-1)?.content)).toContain('stage(s) passed')
  },70_000)

  it('waits for both files and verifies only the changed package in a monorepo', async () => {
    const adapter = new ScriptedModelAdapter([
      {kind:'tool', id:'multi', name:'propose_patch', args:{ops:[
        {op:'CREATE_FILE', path:'web/a.cjs', content:'module.exports = 6\n'},
        {op:'CREATE_FILE', path:'web/b.cjs', content:'module.exports = 7\n'}
      ]}},
      {kind:'finish'}
    ])
    const request = vi.fn(async () => true)
    const manifest = JSON.stringify({name:'fixture',private:true,scripts:{test:'node check.cjs'}})
    const {service, patchService, events, root} = createHarness(adapter, {
      'web/package.json':manifest,
      'web/check.cjs':"require('node:assert').equal(require('./a.cjs') * require('./b.cjs'),42);require('node:fs').writeFileSync('checked.txt','ok')",
      'api/package.json':manifest,
      'api/check.cjs':"require('node:fs').writeFileSync('wrong-project.txt','error')"
    },{approvals:{request} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start({...startInput('Update web'),verifyEdits:true})
    const patchId = await waitFor(() => events.find(e => e.type === 'proposal')?.patchId)
    expect((await patchService.apply({patchId,onlyPaths:['web/a.cjs'],dirtyPaths:[]})).status).toBe('partially-applied')
    await new Promise(resolve => setTimeout(resolve,650))
    expect(request).not.toHaveBeenCalled()
    expect(findDone(events,turnId)).toBeUndefined()
    expect((await patchService.apply({patchId,onlyPaths:['web/b.cjs'],dirtyPaths:[]})).status).toBe('applied')
    await waitFor(() => findDone(events,turnId), 30_000)
    expect(existsSync(join(root,'web/checked.txt'))).toBe(true)
    expect(existsSync(join(root,'api/wrong-project.txt'))).toBe(false)
  }, 40_000)

  it.each(['apply','reject','deny','pending','revoke'])('checks the reviewed edit only on approval (%s)', async action => {
    const adapter = new ScriptedModelAdapter([
      {kind:'tool', id:'fix', name:'propose_patch', args:{ops:[{op:'CREATE_FILE', path:'src/sum.cjs', content:'module.exports = (a,b) => a+b\n'}]}},
      ...(action === 'pending' ? [{kind:'tool' as const, id:'check', name:'verify', args:{}}] : []),
      {kind:'finish'}
    ])
    const request = vi.fn(async () => action !== 'deny')
    const {service, patchService, events, root} = createHarness(adapter,{
      'package.json': JSON.stringify({name:'review-workflow',private:true,scripts:{test:'node check.cjs'}}),
      'check.cjs': "require('node:assert').equal(require('./src/sum.cjs')(20,22),42);require('node:fs').writeFileSync('checked.txt','ok')"
    },{approvals:{request} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start({...startInput('Create sum'),verifyEdits:action !== 'pending'})
    const patchId = await waitFor(() => events.find(e => e.type === 'proposal')?.patchId)
    expect(existsSync(join(root,'checked.txt'))).toBe(false)
    if (action === 'revoke') service.setPermission('read-only')
    if (action === 'apply' || action === 'deny') expect((await patchService.apply({patchId, dirtyPaths:[]})).status).toBe('applied')
    if (action === 'reject') patchService.reject(patchId)
    await waitFor(() => findDone(events,turnId), 30_000)
    const result = adapter.requests.at(-1)?.messages.filter(m=>m.role==='tool').map(m=>m.content).join('\n')
    if (action === 'apply') expect(result).toContain('stage(s) passed')
    if (action === 'pending') expect(result).toContain('not fully applied')
    if (action === 'deny') expect(result).toMatch(/not approved|did not approve/)
    expect(existsSync(join(root,'checked.txt'))).toBe(action==='apply')
    if (['revoke','pending','reject'].includes(action)) expect(request).not.toHaveBeenCalled()
  }, 40_000)

  it.skipIf(process.env.SXCLAW_TEST_REAL_BROWSER !== '1')('hands a verified dev URL to the IDE using a real browser and a rendered DOM check', async () => {
    const { createServer } = await import('node:http')
    const { BrowserWorker } = await import('@openassist/browser')
    const server = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end('<title>Loading</title><script>document.title="Workspace demo"</script><main>Dashboard</main>')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing loopback address')
    const url = 'http://127.0.0.1:' + address.port
    const task = { id:'npm:dev', label:'dev server', argv:['npm','run','dev'] }
    const stop = vi.fn()
    const keep = vi.fn()
    const taskService = {
      detect: async () => ({tasks:[task],runs:[]}),
      runUntilReady: async () => ({state:'running',runId:'web-demo',output:'Local: ' + url}),
      stop
    } as unknown as CodeTaskService
    try {
      const adapter = new ScriptedModelAdapter([{kind:'tool',id:'demo',name:'browser_verify',args:{taskId:task.id,path:'/dashboard',layout:true,showPreview:true,expect:[{kind:'title_contains',value:'Workspace demo'}]}}])
      const {service, events} = createHarness(adapter, {}, {taskService,keepDevPreview:keep,createBrowserWorker:() => new BrowserWorker(),approvals:{request:async () => true} as unknown as ApprovalGateway})
      service.setPermission('execute')
      const {turnId} = service.start(startInput('Show my project dashboard'))
      await waitFor(() => findDone(events,turnId), 100_000)
      const result = String(adapter.requests[1]?.messages.find(m => m.role === 'tool')?.content)
      expect(result).toContain('running in the project Preview')
      for (const width of [390,768,1440]) expect(result).toContain(width + 'px')
      expect(keep).toHaveBeenCalledWith('web-demo', 'http://localhost:' + address.port + '/dashboard')
      expect(stop).not.toHaveBeenCalled()
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
  }, 120_000)

  it.each(['mismatch', 'captcha', 'navigation-error'])('does not call HTTP-only success VERIFIED after %s', async scenario => {
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'browser', name: 'browser_verify', args: { url: 'http://localhost:5173', expect: [{ kind: 'title_contains', value: 'Expected app' }] } }])
    const approvals = { request: vi.fn(async () => true) } as unknown as ApprovalGateway
    const worker = { open: async () => { if (scenario === 'navigation-error') throw new Error('failed navigation'); return { url: 'http://localhost:5173', title: scenario === 'captcha' ? 'CAPTCHA' : 'Wrong app', html: scenario === 'captcha' ? '<p>Verify you are human captcha</p>' : '<p>Wrong content</p>' } }, close: async () => {}, matches: async () => 0 }
    const { service, events } = createHarness(adapter, {}, { approvals, createBrowserWorker: () => worker as unknown as import('@openassist/browser').BrowserWorker, browserHttpGet: async () => ({ status: 200, body: 'OK' }) })
    service.setPermission('execute')
    const { turnId } = service.start(startInput('Verify preview'))
    await waitFor(() => findDone(events, turnId))
    const result = String(adapter.requests[1]?.messages.find(message => message.role === 'tool')?.content)
    expect(result).toContain('NOT VERIFIED')
    expect(result).not.toContain('You may report the UI as verified')
  })

  it('passes main-owned model metadata and reasoning into every coding model iteration', async () => {
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'plan', name: 'update_plan', args: { items: [{ title: 'Inspect', status: 'pending' }] } }])
    const { service, events } = createHarness(adapter, {}, { getModelOptions: () => ({ contextWindowTokens: 32_768, reasoningCapabilities: { protocol: 'openai', modes: ['effort'], efforts: ['high'] } }) })
    const { turnId } = service.start(startInput('Inspect'), { reasoning: { mode: 'effort', effort: 'high' }, contextWindowTokens: 999_999 })
    await waitFor(() => findDone(events, turnId))
    expect(adapter.requests).toHaveLength(2)
    for (const request of adapter.requests) {
      expect(request.contextWindowTokens).toBe(32_768)
      expect(request.reasoning).toEqual({ mode: 'effort', effort: 'high' })
      expect(request.reasoningCapabilities?.protocol).toBe('openai')
    }
  })

  it('reads existing LSP diagnostics and symbols without launching a language server', async () => {
    const symbols = vi.fn(async () => ({ symbols: [{ name: 'example' }], locations: [], hover: null }))
    const ide = { probeServers: () => ({ servers: [] }), listLspSessions: () => [{ id: 'existing', filePath: 'index.ts', state: 'ready', diagnosticsReceived: false, diagnostics: [], features: { documentSymbol: true } }], symbols, definition: vi.fn(), references: vi.fn(), cancelQuery: vi.fn(), listDapSessions: () => [] } as unknown as NonNullable<CodeAgentServiceOptions['ideService']>
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'diagnostics', name: 'code_diagnostics', args: {} }, { kind: 'tool', id: 'symbols', name: 'code_symbols', args: { path: 'index.ts' } }])
    const { service, events } = createHarness(adapter, { 'index.ts': 'const example = 1' }, { ideService: ide })
    const { turnId } = service.start(startInput('Inspect the symbols'))
    await waitFor(() => findDone(events, turnId))
    expect(symbols).toHaveBeenCalledWith('existing')
    expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('diagnosticsReceived')
    expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('not a clean verification result')
  })

  it.each([['', false, []], ['native',true,['cmake:build@native']], ['native',false,['cmake:build@native','cmake:test@native']]] as const)(
    'verifies a selected project and never tests stale CMake artifacts (%s, build failure %s)', async (project, broken, expected) => {
      const calls: string[] = []
      const tasks = ['npm:test@other','cmake:test@native','cmake:build@native'].map(id => ({
        id, label: id, cwd: id.split('@')[1], argv: ['command']
      }))
      const taskService = {
        detect: async () => ({tasks,runs:[]}),
        runToCompletion: async (id:string) => {
          calls.push(id)
          return {run:{state:broken?'failed':'passed', exitCode:broken?1:0, durationMs:12},output:'result'}
        }
      } as unknown as CodeTaskService
      const adapter = new ScriptedModelAdapter([{kind:'tool',id:'verify-project',name:'verify',args:project ? {project} : {}}])
      const {service,events} = createHarness(adapter,{}, {taskService, approvals:{request: async () => true} as unknown as ApprovalGateway})
      service.setPermission('execute')
      const {turnId} = service.start(startInput('Verify changed code'))
      await waitFor(() => findDone(events,turnId))
      expect(calls).toEqual(expected)
      if (!project) expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('Multiple project folders')
      if (broken) expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('stale CTest')
    })
  it('blocks a changed dependency even if the root task still matches', async () => {
    const tasks = [{id:'npm:build',label:'Build',argv:['npm','run','build'],dependsOn:['npm:prepare']},
      {id:'npm:prepare',label:'Prepare',argv:['npm','run','prepare']}]
    const runToCompletion = vi.fn()
    const taskService = {detect:async () => ({tasks:structuredClone(tasks), runs:[]}),runToCompletion} as unknown as CodeTaskService
    const adapter = new ScriptedModelAdapter([{kind:'tool',id:'graph',name:'run_task',args:{taskId:'npm:build'}}])
    const request = vi.fn(async () => { tasks[1]!.argv = ['new-command']; return true })
    const {service,events} = createHarness(adapter,{}, {taskService, approvals:{request} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start(startInput('Build this project'))
    await waitFor(() => findDone(events,turnId))
    expect(request).toHaveBeenCalled()
    expect(runToCompletion).not.toHaveBeenCalled()
  })

  it('refuses a task denied by common approval even when code execute level permits it', async () => {
    const runToCompletion = vi.fn()
    const taskService = { detect: async () => ({ tasks: [{ id: 'npm:test', label: 'test', argv: ['npm', 'test'] }], runs: [] }), runToCompletion } as unknown as CodeTaskService
    const request = vi.fn(async () => false)
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'task', name: 'run_task', args: { taskId: 'npm:test' } }])
    const { service, events } = createHarness(adapter, {}, { taskService, approvals: { request } as unknown as ApprovalGateway })
    service.setPermission('execute')
    const { turnId } = service.start(startInput('Run a test'))
    await waitFor(() => findDone(events, turnId))
    expect(request).toHaveBeenCalled()
    expect(runToCompletion).not.toHaveBeenCalled()
  })

  it('refuses execution when workspace trust is revoked while task approval waits', async () => {
    let trust: 'trusted' | 'untrusted' = 'trusted'
    const runToCompletion = vi.fn()
    const taskService = { detect: async () => ({ tasks: [{ id: 'npm:test', label: 'test', argv: ['npm', 'test'] }], runs: [] }), runToCompletion } as unknown as CodeTaskService
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', id: 'task', name: 'run_task', args: { taskId: 'npm:test' } }])
    const { service, events } = createHarness(adapter, {}, { taskService, getWorkspaceTrust: () => trust, approvals: { request: async () => { trust = 'untrusted'; return true } } as unknown as ApprovalGateway })
    service.setPermission('execute')
    const { turnId } = service.start(startInput('Run a test'))
    await waitFor(() => findDone(events, turnId))
    expect(runToCompletion).not.toHaveBeenCalled()
  })

  it('persists an Agent transcript, usage and options and supplies prior turns on continuation', async () => {
    const adapter = new ScriptedModelAdapter([])
    const { service, database, events, root } = createHarness(adapter)
    const first = service.start(startInput('Remember the selected module is app'))
    await waitFor(() => findDone(events, first.turnId))
    expect(database.codeChat.getSession(first.sessionId)).toMatchObject({ kind: 'agent', workspacePath: root })
    expect(database.codeChat.listMessages(first.sessionId).map(row => row.role)).toEqual(['user', 'assistant'])
    expect(database.codeChat.listMessages(first.sessionId)[1]).toMatchObject({ interrupted: false, usage: { latencyMs: expect.any(Number) } })
    expect(database.codeChat.listSessionsPage(root).items).toEqual([])
    expect(database.codeChat.listSessionsPage(root, {}, 'agent').items[0]?.id).toBe(first.sessionId)
    const second = service.start({ ...startInput('Which module did I select?'), sessionId: first.sessionId })
    await waitFor(() => findDone(events, second.turnId))
    expect(adapter.requests[1]?.messages).toContainEqual({ role: 'user', content: 'Remember the selected module is app' })
    expect(database.codeChat.listMessages(first.sessionId)).toHaveLength(4)
    const chat = database.codeChat.createSession('ordinary chat', null, root)
    expect(() => service.start({ ...startInput('wrong surface'), sessionId: chat.id })).toThrow('Select an Agent conversation')
  })

  it('exposes durable dependency inspection and requests setup without installing anything', async () => {
    const adapter = new ScriptedModelAdapter([
      { kind: 'tool', id: 'deps', name: 'project_dependencies', args: {} },
      { kind: 'tool', id: 'setup', name: 'request_project_setup', args: {} },
      { kind: 'finish' }
    ])
    const requestProjectSetup = vi.fn(async () => {})
    const projectDependencies = vi.fn(async () => ({ dependencies: [{ tool: 'jdk', status: 'deferred' }] }))
    const { service, events } = createHarness(adapter, {}, { projectDependencies, requestProjectSetup })
    const { turnId } = service.start(startInput('Review missing Java dependencies'))
    await waitFor(() => findDone(events, turnId))
    expect(projectDependencies).toHaveBeenCalledTimes(1)
    expect(requestProjectSetup).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(adapter.requests)).toContain('Nothing has been installed or approved')
  })

  it('answers env_check through the real registry tool (E25 env.inspect via the CODE agent)', async () => {
    const adapter = new ScriptedModelAdapter([
      { kind: 'tool', id: 'call-env', name: 'env_check', args: { tool: 'node' } },
      { kind: 'finish', reason: 'stop' }
    ])
    const { service, database, events } = createHarness(adapter, { 'README.md': '# Fixture\n' })
    const { turnId } = service.start(startInput('What node does this workspace resolve?'))
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.outcome).toBe('completed')

    // The tool result reached the model as untrusted data and the ledger recorded it.
    const ledger = database.runs.getRun(turnId)
    expect(ledger?.events.map((event) => event.type)).toEqual(expect.arrayContaining(['tool.started', 'tool.completed']))
    const toolEvent = ledger?.events.find((event) => event.type === 'tool.completed')
    expect(toolEvent).toBeDefined()
  })

  it('drives a real multi-file propose_patch, persists an intact audit chain, then applies to disk', async () => {
    const ops: CodePatchOp[] = [
      { op: 'CREATE_FILE', path: 'src/added-one.ts', content: 'export const one = 1\n' },
      { op: 'CREATE_FILE', path: 'src/added-two.ts', content: 'export const two = 2\n' },
      { op: 'CREATE_FILE', path: 'docs/notes.md', content: '# Notes\n\nGenerated by the agent.\n' }
    ]
    const adapter = new ScriptedModelAdapter([
      { kind: 'tool', id: 'call-propose', name: 'propose_patch', args: { ops } },
      { kind: 'finish', reason: 'stop' }
    ])
    const onDraft = vi.fn()
    const { service, patchService, database, root, events } = createHarness(adapter, { 'README.md': '# Fixture\n' }, { onDraft })

    const { turnId, sessionId } = service.start(startInput('Add two modules and a note.'))
    const done = await waitFor(() => findDone(events, turnId))

    expect(done.outcome).toBe('completed')
    expect(done.errorMessage).toBeNull()
    expect(done.patchIds).toHaveLength(1)

    const ledger = database.runs.getRun(turnId)
    expect(ledger?.run).toMatchObject({ origin: 'code', profileId: 'code-agent', status: 'completed' })
    expect(ledger?.events.map((event) => event.type)).toEqual(expect.arrayContaining(['run.started', 'tool.started', 'tool.completed', 'run.completed']))
    expect(ledger?.events.every((event) => !JSON.stringify(event).includes('should-never-exist'))).toBe(true)

    const patchId = done.patchIds[0]!
    const patch = patchService.get(patchId)
    expect(onDraft.mock.calls.map(([event]) => event.file?.path).filter(Boolean)).toEqual(ops.map(op => op.path))
    expect(patch.status).toBe('proposed')
    expect(patch.ops).toHaveLength(3)

    // propose_patch NEVER writes: the three targets must not exist yet.
    for (const op of ops) expect(existsSync(join(root, op.path))).toBe(false)

    // The audit trail is real, persisted, ordered, and hash-intact.
    const audit = service.listAudit(sessionId)
    expect(audit.integrity.ok).toBe(true)
    expect(audit.events.map((event) => event.type)).toEqual(['turn.start', 'patch.proposed', 'turn.done'])

    // apply is the ONLY disk-touching path — now the files land for real.
    const applied = await patchService.apply({ patchId, dirtyPaths: [] })
    expect(applied.status).toBe('applied')
    expect([...applied.appliedPaths].sort()).toEqual([
      'docs/notes.md',
      'src/added-one.ts',
      'src/added-two.ts'
    ])
    for (const op of ops) {
      if (op.op !== 'CREATE_FILE') continue
      expect(existsSync(join(root, op.path))).toBe(true)
      expect(readFileSync(join(root, op.path), 'utf8')).toBe(op.content)
    }
  })

  it('STOP mid-turn produces zero side effects and a clean stopped audit terminus', async () => {
    const reached = defer<void>()
    const ops: CodePatchOp[] = [
      { op: 'CREATE_FILE', path: 'src/should-never-exist.ts', content: 'nope\n' }
    ]
    const adapter = new ScriptedModelAdapter(
      [{ kind: 'tool', id: 'call-propose', name: 'propose_patch', args: { ops } }],
      async (index, signal) => {
        if (index !== 0) return
        reached.resolve()
        await waitForAbort(signal)
      }
    )
    const { service, root, events } = createHarness(adapter, {
      'README.md': '# Fixture\n',
      'src/index.ts': 'export const answer = 42\n'
    })
    const before = snapshotDir(root)

    const { turnId, sessionId } = service.start(startInput('Try to change something; I will stop you.'))
    await reached.promise
    service.stop(turnId)

    const done = await waitFor(() => findDone(events, turnId))
    expect(done.outcome).toBe('stopped')
    expect(done.patchIds).toHaveLength(0)
    expect(done.errorMessage).toBeNull()

    // Not one byte changed on disk after STOP.
    expect(snapshotDir(root)).toEqual(before)

    // The trail ends cleanly at turn.start → turn.done, with no patch proposed.
    const audit = service.listAudit(sessionId)
    expect(audit.integrity.ok).toBe(true)
    expect(audit.events.map((event) => event.type)).toEqual(['turn.start', 'turn.done'])
  })

  it('forwards the model\'s update_plan calls verbatim as plan events with stable step ids, and audits them', async () => {
    const createOp: CodePatchOp = { op: 'CREATE_FILE', path: 'src/added.ts', content: 'export const added = 1\n' }
    // The model posts a plan, proposes a patch, then flips both steps to done.
    const adapter = new ScriptedModelAdapter([
      {
        kind: 'tool',
        id: 'call-plan-1',
        name: 'update_plan',
        args: { items: [{ title: 'Add module', status: 'running' }, { title: 'Verify build', status: 'pending' }] }
      },
      { kind: 'tool', id: 'call-patch', name: 'propose_patch', args: { ops: [createOp] } },
      {
        kind: 'tool',
        id: 'call-plan-2',
        name: 'update_plan',
        args: { items: [{ title: 'Add module', status: 'done' }, { title: 'Verify build', status: 'done' }] }
      },
      { kind: 'finish', reason: 'stop' }
    ])
    const { service, root, events } = createHarness(adapter, { 'README.md': '# Fixture\n' })

    const { turnId, sessionId } = service.start(startInput('Add a module and check the build.'))
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.outcome).toBe('completed')
    expect(done.patchIds).toHaveLength(1)

    // Exactly the two plan events the model emitted — nothing fabricated (RULE B).
    const planEvents = events.filter(
      (event): event is Extract<CodeAgentEvent, { type: 'plan' }> => event.type === 'plan' && event.turnId === turnId
    )
    expect(planEvents).toHaveLength(2)

    const first = planEvents[0]!.items
    const second = planEvents[1]!.items
    // Titles and statuses are exactly what the model sent, in order.
    expect(first.map((item) => [item.title, item.status])).toEqual([['Add module', 'running'], ['Verify build', 'pending']])
    expect(second.map((item) => [item.title, item.status])).toEqual([['Add module', 'done'], ['Verify build', 'done']])
    // Ids are real uuids and stay STABLE across updates (same title → same id),
    // so a checkbox keeps its identity as its status flips.
    for (const item of first) expect(item.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(second.map((item) => item.id)).toEqual(first.map((item) => item.id))

    // The patch never wrote to disk; only apply does (RULE C) — proven elsewhere.
    expect(existsSync(join(root, 'src/added.ts'))).toBe(false)

    // The plan updates are real, ordered audit rows and the chain stays intact.
    const audit = service.listAudit(sessionId)
    expect(audit.integrity.ok).toBe(true)
    expect(audit.events.map((event) => event.type)).toEqual([
      'turn.start',
      'plan.update',
      'patch.proposed',
      'plan.update',
      'turn.done'
    ])
  })
})
