import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelAdapter, StreamEvent } from '@openassist/agent-runtime'
import { openDatabase, type OpenAssistDatabase, type ScheduleRecord } from '@openassist/database'
import type { ChatRequest } from '@openassist/providers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatService } from './chat-service'
import { AppScheduleExecutor, resolveScheduleProvider } from './schedule-executor'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-schedule-executor-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  return database
}

const createProvider = (
  database: OpenAssistDatabase,
  options: { readonly enabled?: boolean; readonly model?: string | null } = {}
): string => {
  const id = randomUUID()
  const model = options.model === undefined ? 'local-model' : options.model
  database.providers.create({
    id,
    kind: 'local',
    label: 'Local provider',
    baseUrl: 'http://127.0.0.1:1234/v1',
    enabled: options.enabled ?? true,
    defaultModel: model,
    ...(model === null ? {} : {
      verification: {
        modelId: model,
        verifiedAt: 1,
        latencyMs: 1,
        capabilities: ['generation', 'streaming']
      }
    })
  })
  return id
}

const createSchedule = (
  database: OpenAssistDatabase,
  overrides: Partial<Parameters<OpenAssistDatabase['schedules']['create']>[0]> = {}
): ScheduleRecord => database.schedules.create({
  id: overrides.id ?? randomUUID(),
  name: overrides.name ?? 'Daily summary',
  kind: overrides.kind ?? 'interval',
  intervalMs: overrides.intervalMs === undefined ? 60_000 : overrides.intervalMs,
  timezone: overrides.timezone ?? 'UTC',
  prompt: overrides.prompt ?? 'Summarize today',
  model: overrides.model === undefined ? null : overrides.model,
  deliveryKind: overrides.deliveryKind ?? 'app',
  enabled: overrides.enabled ?? true,
  timeoutMs: overrides.timeoutMs ?? 60_000,
  retryCount: overrides.retryCount ?? 0,
  overlapPolicy: overrides.overlapPolicy ?? 'skip',
  missedRunPolicy: overrides.missedRunPolicy ?? 'skip',
  nextRunAt: overrides.nextRunAt === undefined ? 60_000 : overrides.nextRunAt,
  createdAt: overrides.createdAt ?? 0,
  ...overrides
})

const createAdapter = (turns: readonly (readonly StreamEvent[])[]): ModelAdapter => {
  let call = 0
  return {
    id: 'test',
    label: 'Test',
    baseUrl: 'http://127.0.0.1:1234/v1',
    listModels: async () => [],
    streamChat: async function* (_request: ChatRequest): AsyncGenerator<StreamEvent> {
      const events = turns[Math.min(call, turns.length - 1)] ?? []
      call += 1
      for (const event of events) yield event
    }
  }
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('resolveScheduleProvider', () => {
  it('routes a scheduled brief to its exact enabled non-default model and rejects stale selections',()=>{
    const db=openTestDatabase()
    const id=createProvider(db)
    db.providers.update(id,{modelsCache:[{id:'vendor/fast'}]})
    expect(resolveScheduleProvider(db,id+'/vendor/fast').model).toBe('vendor/fast')
    expect(()=>resolveScheduleProvider(db,'vendor/fast')).toThrow()
    db.providers.update(id,{modelsCache:[]})
    expect(()=>resolveScheduleProvider(db,id+'/vendor/fast')).toThrow()
  })
  it('uses the enabled configured provider whose default matches an explicit model', () => {
    const database = openTestDatabase()
    createProvider(database, { model: 'first-model' })
    const expectedId = createProvider(database, { model: 'selected-model' })

    const selection = resolveScheduleProvider(database, 'selected-model')

    expect(selection).toMatchObject({ model: 'selected-model', provider: { id: expectedId } })
  })

  it('uses the first enabled configured provider with a default model when none is requested', () => {
    const database = openTestDatabase()
    createProvider(database, { enabled: false, model: 'disabled-model' })
    createProvider(database, { model: null })
    const expectedId = createProvider(database, { model: 'default-model' })

    const selection = resolveScheduleProvider(database, null)

    expect(selection).toMatchObject({ model: 'default-model', provider: { id: expectedId } })
  })

  it('resolves exact provider/model and refuses ambiguous legacy or default choices', () => {
    const database = openTestDatabase()
    const first = createProvider(database, { model: 'shared-model' })
    const second = createProvider(database, { model: 'shared-model' })
    expect(() => resolveScheduleProvider(database, 'shared-model')).toThrow(expect.objectContaining({ code: 'SCHEDULE_PROVIDER_AMBIGUOUS' }))
    expect(() => resolveScheduleProvider(database, null)).toThrow(expect.objectContaining({ code: 'SCHEDULE_PROVIDER_AMBIGUOUS' }))
    expect(resolveScheduleProvider(database, `${second}/shared-model`).provider.id).toBe(second)
    database.providers.delete(second)
    expect(() => resolveScheduleProvider(database, `${second}/shared-model`)).toThrow(expect.objectContaining({ code: 'SCHEDULE_PROVIDER_NOT_FOUND' }))
    expect(resolveScheduleProvider(database, 'shared-model').provider.id).toBe(first)
  })

  it('executes validated cron through the existing isolated chat path', async () => {
    const database = openTestDatabase()
    const provider = createProvider(database)
    const schedule = createSchedule(database, { kind: 'cron', cronExpression: '0 0 8 * * *', timezone: 'Asia/Kolkata', intervalMs: null, model: `${provider}/local-model` })
    const chat = new ChatService({ database, createAdapter: async () => createAdapter([[{ type: 'text_delta', text: 'cron-result' }, { type: 'finish', reason: 'stop' }]]) })
    const executor = new AppScheduleExecutor({ database, chat })
    const result = await executor.execute(schedule, new AbortController().signal)
    expect(result.outputSummary).toBe('cron-result')
    expect(database.runs.getRun(result.ledgerRunId!)?.run.status).toBe('completed')
  })

  it('rejects missing, disabled, and model-less providers with structured errors', () => {
    const database = openTestDatabase()
    createProvider(database, { enabled: false, model: 'disabled-model' })
    createProvider(database, { model: null })

    expect(() => resolveScheduleProvider(database, 'missing-model')).toThrow(
      expect.objectContaining({ code: 'SCHEDULE_PROVIDER_NOT_FOUND' })
    )
    expect(() => resolveScheduleProvider(database, null)).toThrow(
      expect.objectContaining({ code: 'SCHEDULE_PROVIDER_NOT_FOUND' })
    )
  })
})

describe('AppScheduleExecutor', () => {
  it('runs in a fresh attributed session and returns bounded persisted output', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const schedule = createSchedule(database)
    const output = 'x'.repeat(50_100)
    const adapter = createAdapter([[{ type: 'text_delta', text: output }, { type: 'finish', reason: 'stop' }]])
    const chat = new ChatService({
      database,
      createAdapter: async () => adapter,
      getMemoryContext: async () => 'Private local memory'
    })
    const executor = new AppScheduleExecutor({ database, chat })

    const result = await executor.execute(schedule, new AbortController().signal, {
      scheduleRunId: 'schedule-run-1',
      gatewayExecutionId: '11111111-1111-4111-8111-111111111111'
    })

    expect(result.outputSummary).toHaveLength(50_000)
    expect(result.sessionId).toBeDefined()
    if (result.sessionId === undefined) return
    expect(database.sessions.get(result.sessionId)).toMatchObject({
      title: schedule.name,
      modelOverride: 'local-model'
    })
    expect(database.attribution.getSessionOrigin(result.sessionId)).toMatchObject({
      kind: 'task',
      originId: `schedule:${schedule.id}`
    })
    expect(database.messages.list(result.sessionId)).toMatchObject([
      { role: 'user', content: schedule.prompt, status: 'completed' },
      { role: 'assistant', content: output.slice(0, 50_000), status: 'completed' }
    ])
    const ledger = database.runs.getRun(result.sessionId)
    expect(result.ledgerRunId).toBe(result.sessionId)
    expect(ledger?.run).toMatchObject({
      id: result.sessionId,
      origin: 'automation',
      profileId: 'schedule',
      scheduleRunId: 'schedule-run-1',
      gatewayExecutionId: '11111111-1111-4111-8111-111111111111',
      status: 'completed'
    })
    expect(ledger?.events.map((event) => event.type)).toEqual(['run.started', 'run.completed'])
    expect(ledger?.events.every((event) => !JSON.stringify(event).includes(schedule.prompt))).toBe(true)
  })

  it('creates isolated sessions for separate executions', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const first = createSchedule(database, { id: randomUUID(), prompt: 'First prompt' })
    const second = createSchedule(database, { id: randomUUID(), prompt: 'Second prompt' })
    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = {
      id: 'test',
      label: 'Test',
      baseUrl: 'http://127.0.0.1:1234/v1',
      listModels: async () => [],
      streamChat: async function* (request): AsyncGenerator<StreamEvent> {
        requests.push(request)
        yield { type: 'text_delta', text: 'done' }
        yield { type: 'finish', reason: 'stop' }
      }
    }
    const chat = new ChatService({ database, createAdapter: async () => adapter })
    const executor = new AppScheduleExecutor({ database, chat })

    const firstResult = await executor.execute(first, new AbortController().signal)
    const secondResult = await executor.execute(second, new AbortController().signal)

    expect(firstResult.sessionId).not.toBe(secondResult.sessionId)
    expect(requests).toHaveLength(2)
    expect(requests[0]?.messages).toEqual([{ role: 'user', content: first.prompt }])
    expect(requests[1]?.messages).toEqual([{ role: 'user', content: second.prompt }])
  })

  it('keeps scheduled tools deny-by-default by exposing no tool definitions', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const schedule = createSchedule(database)
    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = {
      id: 'test',
      label: 'Test',
      baseUrl: 'http://127.0.0.1:1234/v1',
      listModels: async () => [],
      streamChat: async function* (request): AsyncGenerator<StreamEvent> {
        requests.push(request)
        yield { type: 'tool_call_delta', index: 0, id: 'call-1', name: 'write_file', argumentsDelta: '{}' }
        yield { type: 'finish', reason: 'tool_calls' }
      }
    }
    const chat = new ChatService({ database, createAdapter: async () => adapter })
    const executor = new AppScheduleExecutor({ database, chat })

    await expect(executor.execute(schedule, new AbortController().signal)).rejects.toThrow(
      /no tool runtime is available/i
    )
    expect(requests[0]?.tools).toBeUndefined()
  })

  it('honors cancellation and does not notify for a user-cancelled execution', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const schedule = createSchedule(database)
    const controller = new AbortController()
    const notifyFailure = vi.fn()
    const adapter: ModelAdapter = {
      id: 'test',
      label: 'Test',
      baseUrl: 'http://127.0.0.1:1234/v1',
      listModels: async () => [],
      streamChat: async function* (): AsyncGenerator<StreamEvent> {
        controller.abort()
        await new Promise<void>((resolve) => setTimeout(resolve, 1))
        yield { type: 'finish', reason: 'stop' }
      }
    }
    const chat = new ChatService({ database, createAdapter: async () => adapter })
    const executor = new AppScheduleExecutor({ database, chat, notifyFailure })

    await expect(executor.execute(schedule, controller.signal)).rejects.toThrow(/cancelled/i)
    expect(notifyFailure).not.toHaveBeenCalled()
  })

  it('durably records provider-selection failure before model execution', async () => {
    const database = openTestDatabase()
    const schedule = createSchedule(database, { model: 'missing-model' })
    const chat = new ChatService({ database, createAdapter: async () => createAdapter([]) })
    const executor = new AppScheduleExecutor({ database, chat })

    await expect(executor.execute(schedule, new AbortController().signal, {
      scheduleRunId: 'schedule-run-preselection',
      gatewayExecutionId: '22222222-2222-4222-8222-222222222222'
    })).rejects.toMatchObject({
      name: 'ScheduleExecutionError',
      ledgerRunId: expect.any(String)
    })

    const failedRun = database.runs.listRuns()[0]
    expect(failedRun).toMatchObject({
      origin: 'automation',
      status: 'failed',
      scheduleRunId: 'schedule-run-preselection',
      gatewayExecutionId: '22222222-2222-4222-8222-222222222222'
    })
    expect(database.runs.getRun(failedRun!.id)?.events.map((event) => event.type)).toEqual([
      'run.started',
      'run.failed'
    ])
    expect(JSON.stringify(database.runs.getRun(failedRun!.id))).not.toContain(schedule.prompt)
  })

  it('notifies on terminal provider failure', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const schedule = createSchedule(database)
    const notifyFailure = vi.fn()
    const chat = new ChatService({
      database,
      createAdapter: async () => {
        throw new Error('provider unavailable')
      }
    })
    const executor = new AppScheduleExecutor({ database, chat, notifyFailure })

    await expect(executor.execute(schedule, new AbortController().signal)).rejects.toThrow(
      /could not be prepared/i
    )
    const failedRun = database.runs.listRuns()[0]
    expect(failedRun).toMatchObject({ origin: 'automation', status: 'failed' })
    expect(database.runs.getRun(failedRun!.id)?.events.map((event) => event.type)).toEqual(['run.started', 'run.failed'])
    expect(notifyFailure).toHaveBeenCalledWith({
      title: `Task ${schedule.name} failed`,
      body: 'The model provider could not be prepared.'
    })
  })

  it('rejects invalid cron and unsupported channel delivery with structured errors', async () => {
    const database = openTestDatabase()
    createProvider(database)
    const chat = new ChatService({
      database,
      createAdapter: async () => createAdapter([[{ type: 'finish', reason: 'stop' }]])
    })
    const executor = new AppScheduleExecutor({ database, chat })
    const cron = createSchedule(database, {
      id: randomUUID(),
      kind: 'cron',
      cronExpression: '0 8 * * *',
      intervalMs: null
    })
    const channel = createSchedule(database, {
      id: randomUUID(),
      deliveryKind: 'channel',
      deliveryTarget: 'untrusted-target'
    })

    await expect(executor.execute(cron, new AbortController().signal)).rejects.toThrow(
      expect.objectContaining({ code: 'INVALID_CRON_EXPRESSION' })
    )
    await expect(executor.execute(channel, new AbortController().signal)).rejects.toThrow(
      expect.objectContaining({ code: 'SCHEDULE_CHANNEL_UNSUPPORTED' })
    )
  })
})
