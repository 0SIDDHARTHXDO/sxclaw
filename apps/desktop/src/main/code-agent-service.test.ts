import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { ChatRequest, ModelAdapter, ModelMetadata, StreamEvent } from '@openassist/providers'
import { AdapterError } from '@openassist/providers'
import type { CodeAgentEvent, CodeAgentStartInput, CodePatchOp, Workspace } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeAgentService, type CodeAgentServiceOptions } from './code-agent-service'
import { CodeWorkspaceService } from './code-workspace-service'
import { CodePatchService } from './code-patch-service'
import { CodeTaskService } from './code-task-service'
import { ApprovalGateway } from './approval-gateway'
import { challengeFiles, challenges } from './code-agent-challenges.fixture'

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
    const { signal: _signal, onActivity: _onActivity, onRepairWait: _onRepairWait, ...snapshot } = request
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

it.each([true, false])('routes the turn only to an explicitly selected enabled backup (enabled %s)', async enabled => {
  const primary = new ScriptedModelAdapter([], async () => { throw new AdapterError('RATE_LIMITED', 'limit', 429) })
  const second = new ScriptedModelAdapter([{kind:'tool',id:'files',name:'list_dir',args:{path:'.'}},{kind:'finish'}])
  const {service, database, events} = createHarness(primary, {}, {
    createAdapter: async provider => provider.id === 'second' ? second : primary
  })
  database.providers.create({id:'second', kind:'openai-compatible', label:'Other', enabled, defaultModel:'family/model'})
  const {turnId} = service.start({...startInput('List the workspace files'), fallbackModelRef:'second/family/model'})
  await waitFor(() => findDone(events,turnId))
  expect(primary.requests).toHaveLength(1)
  expect(second.requests.map(item=>item.model)).toEqual(enabled ? ['family/model','family/model'] : [])
})

describe.runIf(process.env.SXCLAW_REPAIR_MATRIX === '1')('Approved repair matrix', () => {
  it('contains 50 independent tasks', () => {
    expect(new Set(challenges.map(([title]) => title)).size).toBe(50)
  })
  for (const challenge of challenges) {
    const [title, solution] = challenge
    it(title, async () => {
      const propose = (id: string, expression: string): ScriptedTurn => ({
        kind:'tool', id, name:'propose_patch', args:{ops:[
          {op:'REPLACE_FILE', path:'solution.cjs', content:'module.exports = ' + expression + '\n'}
        ]}
      })
      const adapter = new ScriptedModelAdapter([propose('broken','() => Symbol("wrong")'),
        propose('fix',solution), {kind:'finish'}])
      const fixture = challengeFiles(challenge)
      const {service, patchService, root, events} = createHarness(adapter, fixture,
        {approvals:{ request: async () => true } as unknown as ApprovalGateway})
      service.setPermission('execute')
      const {turnId} = service.start({...startInput(title), verifyEdits:true, maxRepairAttempts:1})
      for (let index = 0; index < 2; index++) {
        const patchId = await waitFor(() => events.filter(e=>e.type==='proposal')[index]?.patchId, 30_000)
        expect((await patchService.apply({patchId, dirtyPaths:[]})).status).toBe('applied')
      }
      await waitFor(() => findDone(events,turnId),30_000)
      const observed = adapter.requests.map(request => String(request.messages.filter(m=>m.role==='tool').at(-1)?.content))
      expect(observed[1]).toContain('repair check failed')
      expect(observed[2]).toContain('stage(s) passed')
      expect(readFileSync(join(root,'check.cjs'),'utf8')).toBe(fixture['check.cjs'])
      expect(readFileSync(join(root,'solution.cjs'),'utf8')).toBe('module.exports = ' + solution + '\n')
    }, 95_000)
  }
})

describe('CodeAgentService (real subsystems, deterministic transport)', () => {
  it('limits project metadata to an explicit trusted request and updates a path query', async () => {
    const adapter = new ScriptedModelAdapter([
      { kind: 'finish' },
      { kind: 'tool', id: 'inspect', name: 'workspace_insights', args: { path: 'ledger.ts' } },
      { kind: 'finish' }
    ])
    let trust: 'trusted' | 'untrusted' = 'untrusted'
    const { service, events } = createHarness(adapter, {
      'ledger.ts': 'export class PaymentLedger { total() { return "do-not-include-body" } }',
      'cart.ts': 'import "./ledger"',
      '.gitignore': 'internal.ts',
      'internal.ts': 'export const HiddenPaymentLedger = 2'
    }, { getWorkspaceTrust: () => trust })
    const input = startInput('Where is PaymentLedger used?')
    expect(() => service.start({ ...input, workflow: 'map' })).toThrow(/Trust/)
    trust = 'trusted'
    expect(() => service.start({ ...input, workflow: 'team' })).toThrow(/Execute/)
    const standard = service.start(input)
    await waitFor(() => findDone(events, standard.turnId))
    expect(adapter.requests[0]?.tools?.some(t => t.name === 'workspace_insights')).toBe(false)
    expect(JSON.stringify(adapter.requests[0]?.messages)).not.toContain('ledger.ts')
    const { turnId } = service.start({ ...input, workflow: 'map' })
    await waitFor(() => findDone(events, turnId))
    const prompt = JSON.stringify(adapter.requests[1]?.messages)
    expect(prompt).toContain('ledger.ts')
    expect(prompt).toContain('cart.ts')
    expect(prompt).not.toMatch(/do-not-include-body|HiddenPaymentLedger/)
    expect(adapter.requests[2]?.messages.find(m => m.role === 'tool')?.content).toContain('impact')
  })

  it('restores the interrupted plan for the same session and reports missing verification honestly', async () => {
    const adapter = new ScriptedModelAdapter([
      { kind: 'tool', id: 'plan', name: 'update_plan', args: { items: [{ title: 'Check the route contract', status: 'running' }] } },
      { kind: 'finish' }, { kind: 'finish' }
    ], async (index, signal) => { if (index === 1) await waitForAbort(signal) })
    const { service, events } = createHarness(adapter, {}, { getOwnerIdentity: () => 'alice', getWorkspaceTrust: () => 'trusted' })
    service.setPermission('execute')
    const { turnId, sessionId } = service.start({ ...startInput('Repair billing'), workflow: 'engineering' })
    await waitFor(() => adapter.requests[1])
    service.stop(turnId)
    await waitFor(() => findDone(events, turnId))
    expect(service.reconnect().activeTurn).toBeUndefined()
    const resumed = service.start({ ...startInput('Continue'), workflow: 'engineering', sessionId, resumeCheckpoint: true })
    const done = await waitFor(() => findDone(events, resumed.turnId))
    expect(String(adapter.requests[2]?.messages.at(-1)?.content)).toContain('Check the route contract')
    expect(done.summary).toContain('0/1 steps')
    expect(done.summary).toContain('No completed verification')
  })

  it.each([false, true])('reviews, tests and undoes parallel worktree edits with a new file = %s', async (create) => {
    const jobs = [{ path: 'left.cjs', task: 'Use six' }, { path: 'right.cjs', task: 'Use seven', create }]
    const coordinator = new ScriptedModelAdapter([{ kind: 'tool', name: 'parallel_develop', id: 'parallel', args: { jobs } }, { kind: 'finish' }])
    const requests: ChatRequest[] = []
    const ready = defer<void>()
    let worktrees = ''
    const adapter: ModelAdapter = {
      id: coordinator.id, baseUrl: coordinator.baseUrl, label: coordinator.label, listModels: () => coordinator.listModels(),
      async *streamChat(input) {
        if (input.model !== 'worker') { yield* coordinator.streamChat(input); return }
        requests.push(input)
        if (requests.length === 2) {
          worktrees = git('worktree', 'list', '--porcelain')
          ready.resolve()
        }
        await ready.promise
        const file = JSON.parse(String(input.messages.at(-1)!.content)) as { path: string }
        const result = create && file.path === 'right.cjs' ? { content: 'module.exports = 7\n' }
          : { edits: [{ find: '= 0', replace: file.path === 'left.cjs' ? '= 6' : '= 7' }] }
        yield { type: 'text_delta', text: JSON.stringify(result) }
        yield { type: 'usage', inputTokens: 5, outputTokens: 3, totalTokens: 8 }
        yield { type: 'finish', reason: 'stop' }
      }
    }
    const request = vi.fn(async () => true)
    const fixture = createHarness(adapter, {
      'left.cjs': 'module.exports = 0\n', ...(create ? {} : { 'right.cjs': 'module.exports = 0\n' }),
      'package.json': JSON.stringify({ name: 'team-testing', private: true, scripts: { test: 'node verify.cjs' } }),
      'verify.cjs': "require('node:assert').equal(require('./left.cjs') * require('./right.cjs'),42);require('node:fs').writeFileSync('checked.txt','42')"
    }, { approvals: { request } as unknown as ApprovalGateway, getWorkspaceTrust: () => 'trusted' })
    const { root, service, patchService, events } = fixture
    const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=NUL', ...args], { encoding: 'utf8', windowsHide: true })
    git('init', '-q')
    git('add', '.')
    git('commit', '--no-gpg-sign', '-qm', 'Test')
    service.setPermission('execute')
    const { turnId } = service.start({ ...startInput('Fix the pair'), workflow: 'team', teamModelRef: 'scripted-provider/worker' })
    await waitFor(() => events.find(e => e.type === 'proposal' || e.type === 'done'), 35_000)
    const proposal = events.find(e => e.type === 'proposal')
    if (!proposal) throw new Error(String(coordinator.requests.at(-1)?.messages.at(-1)?.content))
    expect(requests).toHaveLength(2)
    expect(worktrees.match(/^worktree /gm)).toHaveLength(3)
    expect(git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1)
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ paths: ['left.cjs', 'right.cjs'] }), expect.anything())
    expect(readFileSync(join(root, 'left.cjs'), 'utf8')).toContain('= 0')
    expect((await patchService.apply({ patchId: proposal.patchId, dirtyPaths: [] })).status).toBe('applied')
    const done = await waitFor(() => findDone(events, turnId), 35_000)
    expect(readFileSync(join(root, 'checked.txt'), 'utf8')).toBe('42')
    expect(done.summary).toContain('test — passed')
    expect(done.usage?.totalTokens).toBe(16)
    await patchService.undo({ patchId: proposal.patchId })
    for (const job of jobs) {
      if (job.create) expect(existsSync(join(root, job.path))).toBe(false)
      else expect(readFileSync(join(root, job.path), 'utf8')).toEqual('module.exports = 0\n')
    }
  }, 85_000)

  it('checks five modified packages after one reviewed engineering patch without running sibling scripts', async () => {
    const packages = ['client', 'server', 'shared', 'worker', 'admin']
    const agent = new ScriptedModelAdapter([{ kind: 'tool', id: 'pair', name: 'propose_patch', args: {
      ops: packages.map(dir => ({ op: 'CREATE_FILE', path: dir + '/contract.cjs', content: 'module.exports = 42\n' }))
    } }])
    const fixture: Record<string,string> = {}
    for (const name of [...packages, 'unrelated']) {
      fixture[name + '/package.json'] = JSON.stringify({ name, private: true, scripts: { test: 'node check.cjs' } })
      fixture[name + '/check.cjs'] = "require('node:fs').writeFileSync('ran.txt','ran');require('node:assert').equal(require('./contract.cjs'),42)"
    }
    const request = vi.fn(async () => true)
    const { root, service, patchService, events } = createHarness(agent, fixture, {
      getWorkspaceTrust: () => 'trusted', approvals: { request } as unknown as ApprovalGateway
    })
    service.setPermission('execute')
    const { turnId } = service.start({ ...startInput('Align client and server contracts'), workflow: 'engineering' })
    const patchId = await waitFor(() => events.find(e => e.type === 'proposal')?.patchId)
    expect((await patchService.apply({ patchId, dirtyPaths: [] })).status).toBe('applied')
    const done = await waitFor(() => findDone(events, turnId), 45_000)
    for (const name of packages) expect(done.summary).toContain(name + ' · test — passed')
    expect(request).toHaveBeenCalledTimes(packages.length)
    expect(existsSync(join(root, 'unrelated', 'ran.txt'))).toBe(false)
  }, 55_000)

  it.each(['pass','regression','decline','source only'])('follows shared code through a real server into an untouched app after review (%s)', async scenario => {
    const adapter = new ScriptedModelAdapter([{kind:'tool', id:'price', name:'propose_patch',args:{ops:[
      {op:'CREATE_FILE',path:'shared/price.cjs',content:'module.exports = cents => Math.round(cents / 100)\n'}
    ]}}])
    const files: Record<string,string> = {
      'shared/check.cjs': "require('node:assert').equal(require('./price.cjs')(200),2)",
      'server/api.cjs': "exports.amount = require('../shared/price.cjs')",
      'server/check.cjs': "require('node:assert').equal(require('./api.cjs').amount(200),2)",
      'client/check.cjs': "require('node:assert').equal(require('../server/api.cjs').amount(250),"+(scenario==='regression'?2:3)+")",
      'unrelated/check.cjs': "// require('../shared/price.cjs')\nthrow new Error('should never run')"
    }
    for (const name of ['shared','server','client','unrelated']) {
      const log = (stage:string) => "node -e \"require('node:fs').appendFileSync('../order.txt','"+name+"-"+stage+" ')\""
      files[name+'/package.json'] = JSON.stringify({name,private:true,scripts:{
        build:log('build')+' && node --check check.cjs',test:log('test')+' && node check.cjs'
      }})
    }
    let approvals = 0
    if (scenario==='source only') files['shared/package.json']=JSON.stringify({name:'shared',scripts:{start:'node price.cjs'}})
    const request = vi.fn(async () => ++approvals !== 3 || scenario !== 'decline')
    const {root,service,events,patchService} = createHarness(adapter,files,{
      getWorkspaceTrust: ()=>'trusted', approvals:{request} as unknown as ApprovalGateway
    })
    service.setPermission('execute')
    const {turnId} = service.start({...startInput('Add the shared price calculation'),workflow:'engineering'})
    const patchId = await waitFor(()=>events.find(e=>e.type==='proposal')?.patchId)
    expect(approvals).toBe(0)
    expect((await patchService.apply({patchId,dirtyPaths:[]})).status).toBe('applied')
    const done = await waitFor(()=>findDone(events,turnId), 50_000)
    const order = readFileSync(join(root,'order.txt'),'utf8').trim().split(' ')
    const expected = ['shared-test','shared-build','server-test','server-build','client-test','client-build']
    expect(order).toEqual(scenario==='decline' ? expected.slice(0,2) : scenario==='source only' ? expected.slice(2) : expected)
    expect(approvals).toBe(scenario==='decline'?3:order.length)
    expect(done.summary).toContain('Dependent projects (2)')
    if (scenario==='pass') expect(done.summary).toContain('Local build and test passed for 3 affected')
    else {
      expect(done.summary).toContain('Review required')
      expect(done.summary).not.toContain('Local build and test passed')
      expect(done.summary).toContain(scenario==='decline'?'not approved':scenario==='source only'?'no runnable checks':'client · test — failed')
    }
  },65_000)

  it('blocks worker calls when approval is declined', async () => {
    const jobs = [{ path: 'file.ts', task: 'One' }, { path: 'other.ts', task: 'Two' }]
    const adapter = new ScriptedModelAdapter([{ kind: 'tool', name: 'parallel_develop', id: 'no', args: { jobs } }])
    const { service, events } = createHarness(adapter, {}, { getWorkspaceTrust: () => 'trusted', approvals: { request: async () => false } as unknown as ApprovalGateway })
    service.setPermission('execute')
    const { turnId } = service.start({ ...startInput('Parallel'), workflow: 'team' })
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.patchIds).toEqual([])
    expect(adapter.requests[1]?.messages.at(-1)?.content).toContain('declined')
  })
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
    const connected = service.reconnect().activeTurn
    expect(connected).toMatchObject({ turnId, sessionId, startedAt: expect.any(Number) })
    expect(service.reconnect().activeTurn?.startedAt).toBe(connected?.startedAt)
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

  it('includes selected skills and forwards only the connected MCP tool in an execute turn', async () => {
    const execute=vi.fn(async()=>({content:'README evidence',isError:false}))
    const adapter=new ScriptedModelAdapter([{kind:'tool',id:'mcp',name:'mcp_read',args:{}}])
    const {service,events}=createHarness(adapter,{}, {toolRunner:{
      execute,definitions:()=>[{name:'mcp_read',description:'Read docs',inputSchema:{type:'object'}}],
      skillGuidance:async()=> 'Check prerequisites'
    }})
    service.setPermission('execute')
    const {turnId}=service.start(startInput('/demo:onboard'))
    await waitFor(()=>findDone(events,turnId))
    expect(JSON.stringify(adapter.requests[0]?.messages)).toContain('Check prerequisites')
    expect(adapter.requests[0]?.tools?.some(t=>t.name==='mcp_read')).toBe(true)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('README evidence')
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

  it('halts a repair cycle even when two different failed edits alternate', async () => {
    const proposals: ScriptedTurn[] = [1,2,1,3].map((value,index)=>({
      kind:'tool', id:'candidate'+index, name:'propose_patch',
      args:{ops:[{op:'REPLACE_FILE',path:'value.cjs',content:'module.exports = '+value+'\n'}]}
    }))
    const adapter = new ScriptedModelAdapter([...proposals,{kind:'finish'}])
    const {service,patchService,events} = createHarness(adapter,{
      'value.cjs':'module.exports = 0\n',
      'package.json':JSON.stringify({name:'loop',private:true,scripts:{test:'node test.cjs'}}),
      'test.cjs':"console.error('Unexpected value',require('./value.cjs'));process.exitCode=1"
    },{approvals:{request:async()=>true} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start({...startInput('Repair the calculation'),verifyEdits:true,maxRepairAttempts:4})
    for (let i=0;i<3;i++) {
      const patchId = await waitFor(() => events.filter(e=>e.type==='proposal')[i]?.patchId, 20_000)
      expect((await patchService.apply({patchId,dirtyPaths:[]})).status).toBe('applied')
    }
    await waitFor(()=>findDone(events,turnId),20_000)
    expect(events.filter(e=>e.type==='proposal')).toHaveLength(3)
    expect(JSON.stringify(adapter.requests)).toContain('Repeated failure')
  },90_000)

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
    expect(String(adapter.requests[1]?.messages.find(m=>m.role==='tool')?.content)).toContain('No pre-edit check')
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
      res.end('<title>Loading</title><script>document.title="Workspace demo"</script><main>Dashboard</main>' +
        '<input id="title" aria-label="Task"><button id="add">Add</button><p hidden id="result">Saved</p>' +
        '<script>document.querySelector("#add").onclick=()=>{if(document.querySelector("#title").value==="Review release notes")setTimeout(()=>document.querySelector("#result").hidden=false,100)}</script>')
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
      const journey = [{action:'fill',id:'title'},{action:'click',id:'add'},{action:'visible',id:'result'}]
      const adapter = new ScriptedModelAdapter([{kind:'tool',id:'demo',name:'browser_verify',args:{taskId:task.id,path:'/dashboard',journey,layout:true,showPreview:true,expect:[{kind:'title_contains',value:'Workspace demo'}]}}])
      const {service, events} = createHarness(adapter, {}, {taskService,keepDevPreview:keep,createBrowserWorker:() => new BrowserWorker(),approvals:{request:async () => true} as unknown as ApprovalGateway})
      service.setPermission('execute')
      const {turnId} = service.start(startInput('Show my project dashboard'))
      await waitFor(() => findDone(events,turnId), 100_000)
      const result = String(adapter.requests[1]?.messages.find(m => m.role === 'tool')?.content)
      expect(result).toContain('running in the project Preview')
      expect(result).toContain('Interaction passed')
      for (const width of [390,768,1440]) expect(result).toContain(width + 'px')
      expect(keep).toHaveBeenCalledWith('web-demo', 'http://localhost:' + address.port + '/dashboard')
      expect(stop).not.toHaveBeenCalled()
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
  }, 120_000)

  it('refuses browser interactions at explicit URLs before any action', async () => {
    const adapter = new ScriptedModelAdapter([{kind:'tool',id:'unsafe',name:'browser_verify',args:{url:'https://example.org',journey:[{action:'click',id:'add'},{action:'visible',id:'result'}]}}])
    const createBrowserWorker = vi.fn()
    const {service,events} = createHarness(adapter, {}, {createBrowserWorker})
    service.setPermission('execute')
    const {turnId} = service.start(startInput('Test page'))
    await waitFor(() => findDone(events,turnId))
    expect(adapter.requests[1]?.messages.find(m => m.role === 'tool')?.content).toContain('local dev taskId')
    expect(createBrowserWorker).not.toHaveBeenCalled()
  })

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
  it('keeps failed and empty checks visible across green sibling projects in the same folder', async () => {
    const ids = ['npm:test', 'npm:jest', 'gradle:test#:app', 'gradle:test#:lib', 'gradle:build#:app', 'gradle:build#:lib']
    const calls: string[] = []
    const taskService = {
      detect: async () => ({tasks:ids.map(id => ({ id, label:id, argv:['unit'] })),runs:[]}),
      runToCompletion: async (id:string) => {
        calls.push(id)
        const bad = id === 'npm:test'
        return {run:{state:bad?'failed':'passed',exitCode:bad?1:0,durationMs:2},
          output:bad?'FAIL client.spec.ts':id === 'gradle:test#:app'?'> Task :app:testDebugUnitTest NO-SOURCE':'OK'}
      }
    } as unknown as CodeTaskService
    const adapter = new ScriptedModelAdapter([{kind:'tool',id:'checks',name:'verify',args:{}}])
    const {service,events} = createHarness(adapter,{}, {taskService,approvals:{request:async()=>true} as unknown as ApprovalGateway})
    service.setPermission('execute')
    const {turnId} = service.start(startInput('Check the entire project'))
    await waitFor(() => findDone(events,turnId))
    expect(calls).toEqual(ids.filter(id => id !== 'npm:jest'))
    const report = String(adapter.requests[1]?.messages.find(m => m.role === 'tool')?.content)
    expect(report).toContain('2 stage(s) failed')
    expect(report).toContain('No tests ran')
    expect(report).toContain('FAIL client.spec.ts')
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

  it('uses a compact request for an attached file and preserves tools for broader tasks', async () => {
    const source = 'export const total = 6 + 7'
    const adapter = new ScriptedModelAdapter([{kind:'tool', id:'focused-edit', name:'propose_patch', args:{ops:[
      {op:'REPLACE_FILE', path:'price.ts', content:'export const total = 6 * 7'}
    ]}}, {kind:'finish',reason:'stop'}])
    const {service, root, events} = createHarness(adapter, {'price.ts':source}, {getWorkspaceTrust: () => 'trusted'})
    service.setPermission('propose')
    const run = (message:string) => {
      const {turnId} = service.start({...startInput(message), profile:'code', workflow:'map',
        context:[{type:'file', label:'price.ts', content:source}]})
      return waitFor(() => findDone(events, turnId))
    }
    const fast = await run('Fix only the wrong operator. Do not run commands.')
    expect(fast.outcome).toBe('completed')
    expect(fast.usage?.timing).toMatchObject({requests:1, focused:true, proposalMs:expect.any(Number)})
    expect(adapter.requests[0]?.tools?.map(tool => tool.name).sort()).toEqual(
      ['list_dir','propose_patch','read_file','search_code','workspace_insights'])
    expect(readFileSync(join(root,'price.ts'), 'utf8')).toBe(source)
    const full = await run('Fix this file and run tests')
    expect(full.usage?.timing?.focused).toBe(false)
    expect(JSON.stringify(adapter.requests[0]!.tools).length).toBeLessThan(JSON.stringify(adapter.requests[1]!.tools).length)
  })

  it('previews a unique literal edit locally and never falls back to a model for ambiguous input', async () => {
    const source = 'export function totalPrice(price: number, count: number) { return price + count }'
    const adapter = new ScriptedModelAdapter([])
    const {service,events,root} = createHarness(adapter, {'price.ts':source}, {getWorkspaceTrust: () => 'trusted', createAdapter: async () => { throw Error('offline') }})
    service.setPermission('propose')
    const run = (message:string) => {
      const {turnId} = service.start({...startInput(message), profile:'code', workflow:'map',
        context:[{type:'file', label:'price.ts', content:source}]})
      return waitFor(() => findDone(events, turnId))
    }
    const done = await run('/replace "price + count" "price * count"')
    expect(done.outcome).toBe('completed')
    expect(done.patchIds).toHaveLength(1)
    expect(done.usage?.timing).toMatchObject({requests:0,focused:true,proposalMs:expect.any(Number)})
    console.log('Local replacement to review (ms)',done.usage?.timing?.proposalMs)
    const natural = await run('Please replace "price + count" with "price * count".')
    expect(natural.outcome).toBe('completed')
    expect(natural.usage?.timing?.requests).toBe(0)
    expect((await run('/replace "number" "string"')).outcome).toBe('failed')
    expect((await run('/replace "not here" "string"')).outcome).toBe('failed')
    expect(readFileSync(join(root,'price.ts'), 'utf8')).toBe(source)
    expect(adapter.requests).toHaveLength(0)
  })

  it('refuses stale focused attachments without contacting the model', async () => {
    const adapter = new ScriptedModelAdapter([])
    const {service,events} = createHarness(adapter, {'price.ts':'const x = 1'}, {getWorkspaceTrust: () => 'trusted'})
    service.setPermission('propose')
    const {turnId} = service.start({...startInput('Fix the attached file'), profile:'code', workflow:'map',
      context:[{type:'file', label:'price.ts', content:'const x = 2'}]})
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.outcome).toBe('failed')
    expect(done.errorMessage).toContain('differs from disk')
    expect(adapter.requests).toHaveLength(0)
  })

  it('checks a draft and repairs only from user examples before showing a single review',async()=>{
    const adapter = new ScriptedModelAdapter(['n=>n+2','n=>n*2'].map((fn,i)=>({
      kind:'tool' as const,id:'proposal'+i,name:'propose_patch',args:{ops:[
        {op:'REPLACE_FILE',path:'double.cjs',content:'module.exports='+fn}
      ]}
    })))
    const {service,root,events}=createHarness(adapter,{'double.cjs':'module.exports=null'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const {turnId}=service.start({...startInput('Edit double.cjs\nExamples: [[[2],4],[[5],10]]'),profile:'code',workflow:'map',maxRepairAttempts:1})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(adapter.requests).toHaveLength(2)
    expect(adapter.requests[1]?.messages.find(m=>m.role==='tool')?.content).toContain('expected 10')
    expect(done.summary).toContain('Examples passed · 2/2')
    expect(done.patchIds).toHaveLength(1)
    expect(events.filter(e=>e.type==='proposal')).toHaveLength(1)
    expect(readFileSync(join(root,'double.cjs'),'utf8')).toBe('module.exports=null')
  })

  it('corrects wrapped argument lists locally and keeps the original file untouched until approval',async()=>{
    const adapter = new ScriptedModelAdapter([{kind:'tool',id:'wrapped',name:'propose_patch',
      args:{ops:[{op:'REPLACE_FILE',path:'math.cjs',content:'module.exports=[([a,b])=>a/b, ([x,y])=>x*y, ([a])=>a.length]'}]}}])
    const {service,events,patchService,root}=createHarness(adapter,{'math.cjs':'module.exports=[]'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const prompt=['Edit math.cjs as module.exports = [ ... ] with examples',
      '01 Divide [[[8,2],4],[[15,3],5]]','02 Product of two coordinates [[[[2,3]],6],[[[4,5]],20]]',
      '03 Array length [[[[7,8]],2],[[[]],0]]'].join('\n')
    const {turnId}=service.start({...startInput(prompt),profile:'code',workflow:'map',maxRepairAttempts:1})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(done.summary).toContain('Examples passed · 6/6')
    expect(adapter.requests).toHaveLength(1)
    expect(done.patchIds).toHaveLength(1)
    expect((await patchService.reviewExisting(done.patchIds[0]!)).files[0]?.after).toBe('module.exports=[(a,b)=>a/b, ([x,y])=>x*y, (a)=>a.length]')
    expect(readFileSync(join(root,'math.cjs'),'utf8')).toBe('module.exports=[]')
  })

  it('repairs only failed function spans and rechecks every example before review',async()=>{
    const adapter=new ScriptedModelAdapter([
      {kind:'tool',id:'initial',name:'propose_patch',args:{ops:[{op:'REPLACE_FILE',path:'math.cjs',
        content:'module.exports=[x=>x*3, n=>n+1, a=>a-4]'}]}},
      {kind:'tool',id:'correction',name:'propose_patch',args:{replacements:[
        {number:3,code:'a=>a-5'}, {number:1,code:'x=>x*4'}
      ]}}
    ])
    const {service,events,patchService}=createHarness(adapter,{'math.cjs':'module.exports=[]'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const prompt='Edit math.cjs as module.exports = [ ... ] with examples\n01 Quadruple [[[3],12]]\n02 Add one [[[5],6]]\n03 Subtract five [[[8],3]]'
    const {turnId}=service.start({...startInput(prompt),profile:'code',workflow:'map',maxRepairAttempts:1})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(done.summary).toContain('Examples passed · 3/3')
    expect(adapter.requests).toHaveLength(2)
    const correction=adapter.requests[1]!
    expect(correction.tools?.map(t=>t.name)).toEqual(['propose_patch'])
    expect(JSON.stringify(correction.messages)).not.toContain('n=>n+1')
    expect((await patchService.reviewExisting(done.patchIds[0]!)).files[0]?.after).toBe('module.exports=[x=>x*4, n=>n+1, a=>a-5]')
  })

  it('keeps the first draft if a correction breaks a previously passing example',async()=>{
    const adapter=new ScriptedModelAdapter([
      {kind:'tool',id:'partial',name:'propose_patch',args:{ops:[{op:'REPLACE_FILE',path:'f.js',content:'module.exports=x=>x'}]}},
      {kind:'tool',id:'regressed',name:'propose_patch',args:{ops:[{op:'REPLACE_FILE',path:'f.js',content:'module.exports=x=>x+2'}]}}
    ])
    const {service,events,patchService}=createHarness(adapter,{'f.js':'module.exports=null'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const {turnId}=service.start({...startInput('Edit f.js\nExamples: [[[0],0],[[2],4]]'),profile:'code',workflow:'map',maxRepairAttempts:2})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(done.summary).toContain('Repair discarded')
    expect(done.patchIds).toHaveLength(1)
    expect((await patchService.reviewExisting(done.patchIds[0]!)).files[0]?.after).toBe('module.exports=x=>x')
  })
  it('keeps the first draft for review when the repair provider is unavailable',async()=>{
    const adapter=new ScriptedModelAdapter([{kind:'tool',id:'bad',name:'propose_patch',
      args:{ops:[{op:'REPLACE_FILE',path:'f.js',content:'module.exports=x=>x'}]}}],
      async i=>{if (i>0) throw new Error('provider unavailable')})
    const {service,root,events,patchService}=createHarness(adapter,{'f.js':'module.exports=null'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const {turnId}=service.start({...startInput('Edit f.js\nExample: [[3],9]'),profile:'code',workflow:'map',maxRepairAttempts:1})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(done.outcome).toBe('failed')
    expect(done.patchIds).toHaveLength(1)
    expect(patchService.get(done.patchIds[0]!).status).toBe('proposed')
    expect(readFileSync(join(root,'f.js'),'utf8')).toBe('module.exports=null')
  })

  it.each([0,3])('stops repairs at a zero cap or an identical failed draft (cap %i)',async cap=>{
    const adapter=new ScriptedModelAdapter([1,2,3].map(id=>({kind:'tool' as const,id:String(id),name:'propose_patch',
      args:{ops:[{op:'REPLACE_FILE',path:'f.js',content:'module.exports=x=>x'}]}})))
    const {service,events}=createHarness(adapter,{'f.js':'module.exports=null'},{getWorkspaceTrust:()=>'trusted'})
    service.setPermission('propose')
    const {turnId}=service.start({...startInput('Edit f.js\nExample: [[3],9]'),profile:'code',workflow:'map',maxRepairAttempts:cap})
    const done=await waitFor(()=>findDone(events,turnId))
    expect(adapter.requests).toHaveLength(cap ? 2 : 1)
    expect(done.summary).toContain('Automatic repair stopped')
    expect(done.patchIds).toHaveLength(1)
  })

  it('ends a map proposal at review without waiting for an extra model call or writing files', async () => {
    const adapter = new ScriptedModelAdapter([{kind:'tool', id:'map-edit', name:'propose_patch', args:{ops:[
      {op:'REPLACE_FILE', path:'price.ts', content:'export const total = 6 * 7'}
    ]}}])
    const {service, root, events} = createHarness(adapter, {'price.ts':'export const total = 6 + 7'}, {getWorkspaceTrust: () => 'trusted'})
    service.setPermission('propose')
    const {turnId} = service.start({...startInput('Fix total'), profile:'code', workflow:'map'})
    const done = await waitFor(() => findDone(events, turnId))
    expect(done.outcome).toBe('completed')
    expect(done.summary).toContain('Ready for review')
    const tool = adapter.requests[0]?.tools?.find(candidate => candidate.name === 'propose_patch')
    expect(tool?.inputSchema).toMatchObject({ properties: { ops: { maxItems: 64, items: { properties: {
      op: { enum: expect.arrayContaining(['REPLACE_FILE', 'REPLACE_RANGE', 'CREATE_FILE']) },
      start: { required: ['line', 'column'] }
    } } } } })
    expect(adapter.requests).toHaveLength(1)
    expect(readFileSync(join(root,'price.ts'), 'utf8')).toContain('6 + 7')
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
    const proposal = service.listAudit(sessionId).events.find(event => event.type === 'patch.proposed')
    expect(proposal).toMatchObject({ patchId, turnId, changes: { messageId: expect.any(String) } })
    expect(proposal?.changes?.files).toHaveLength(3)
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
