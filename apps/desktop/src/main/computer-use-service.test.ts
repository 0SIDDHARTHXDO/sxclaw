import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { defaultComputerUseSettings } from '@openassist/shared-contracts'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { appendLedgerEvent, ledgerWorkspaceId } from './run-ledger'
import type { ScreenFrame } from '@openassist/computer-use'

// No default service test may start the PowerShell host, even during cleanup.
vi.mock('@openassist/computer-use', async importOriginal => {
  const actual = await importOriginal<typeof import('@openassist/computer-use')>()
  return { ...actual, createDesktopHost: () => ({ host: { releaseHeld: async () => {}, emergencyStop: async () => {}, dispose: async () => {} }, supported: true }) }
})

vi.mock('electron', () => {
  class MockBrowserWindow {
    readonly webContents = {
      executeJavaScript: async () => undefined,
      isLoading: () => false,
      once: (_event: string, ready: () => void) => ready()
    }
    setPosition(): void {}
    setBounds(): void {}
    hide(): void {}
    showInactive(): void {}
    isDestroyed(): boolean { return false }
    setAlwaysOnTop(): void {}
    setIgnoreMouseEvents(): void {}
    setContentProtection(): void {}
    destroy(): void {}
    async loadURL(): Promise<void> {}
  }
  return {
    BrowserWindow: MockBrowserWindow,
    safeStorage: {
      isEncryptionAvailable:()=>true,
      encryptString:(text:string)=>Buffer.from(text),
      decryptString:(data:Buffer)=>data.toString()
    },
    globalShortcut: {
      register: () => true,
      unregister: () => true
    },
    screen: {
      getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1280, height: 720 }, workArea: { x: 0, y: 0, width: 1280, height: 720 } })
    }
  }
})

interface Deferred<T> {
  readonly promise: Promise<T>
  resolve: (value: T) => void
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => { resolve = settle })
  return { promise, resolve }
}

const waitFor = async <T>(read: () => T | undefined, timeoutMs = 5_000): Promise<T> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('Timed out waiting for Computer Use ledger state.')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const originalPlatform = process.platform
const setPlatform = (value: NodeJS.Platform): void => {
  Object.defineProperty(process, 'platform', { configurable: true, value })
}
const forceWindows = (): void => setPlatform('win32')

// better-sqlite3 selects its native binary on first open. Only the desktop
// service should see the simulated Windows platform, never the SQLite loader.
const openFixtureDatabase = (directory: string): OpenAssistDatabase => {
  const platform = process.platform
  setPlatform(originalPlatform)
  try {
    return openDatabase(join(directory, 'data.sqlite'))
  } finally {
    setPlatform(platform)
  }
}

const createDatabase = (): { database: OpenAssistDatabase; directory: string } => {
  const directory = mkdtempSync(join(tmpdir(), 'computer-use-ledger-'))
  const database = openFixtureDatabase(directory)
  // operatorModel is set: without it start() now refuses BEFORE createAdapter (the
  // reported 'model can't see the screen' fix), so tests that exercise the adapter
  // path pick a dedicated operator model explicitly.
  database.settings.set('computer-use.settings', { ...defaultComputerUseSettings, enabled: true, operatorModel: 'fixture-provider/fixture-model' })
  return { database, directory }
}

let ComputerUseService: typeof import('./computer-use-service').ComputerUseService
const databases: OpenAssistDatabase[] = []
const directories: string[] = []

beforeAll(async () => {
  forceWindows()
  ;({ ComputerUseService } = await import('./computer-use-service'))
})

afterEach(() => {
  while (databases.length > 0) databases.pop()?.close()
  while (directories.length > 0) {
    const directory = directories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

afterAll(() => {
  setPlatform(originalPlatform)
})

describe('Computer Use durable Run Ledger producer', () => {
  it('binds standby to one window, account and workspace and rejects stale task ids',async()=>{
    const {database,directory}=createDatabase()
    databases.push(database);directories.push(directory)
    let workspace='A'
    const createAdapter=vi.fn(async()=>null)
    const service=new ComputerUseService({database,approvals:new ApprovalGateway({send:()=>false}),
      sessionsRoot:join(directory,'sessions'),createAdapter,onEvent:()=>{},getWorkspaceRoot:()=>workspace})
    const start=()=>service.control({action:'start_live'},'owner')
    expect(start().ok).toBe(true)
    expect(start().ok).toBe(false)
    expect(service.snapshot()).toMatchObject({state:'idle',liveMode:true,liveTasks:0})
    const liveId=service.snapshot().liveId!
    const task={task:'read a page',liveMode:true,liveId}
    expect(service.canUseWindow('other')).toBe(false)
    expect((await service.start(task,{windowId:'other'})).ok).toBe(false)
    expect((await service.start(task,{alreadyApproved:true,windowId:'owner'})).ok).toBe(false)
    expect((await service.start({task:'unscoped'},{windowId:'owner'})).ok).toBe(false)
    service.endLiveForWindow('other')
    expect(service.snapshot().liveMode).toBe(true)
    workspace='B'
    expect((await service.start(task,{windowId:'owner'})).ok).toBe(false)
    expect(service.snapshot().liveMode).toBe(false)
    expect(start().ok).toBe(true)
    expect(service.snapshot().liveId).not.toBe(liveId)
    expect((await service.start(task,{windowId:'owner'})).ok).toBe(false)
    expect(service.control({action:'stop'},'owner').ok).toBe(true)
    expect(service.snapshot().liveMode).toBe(false)
    expect(createAdapter).not.toHaveBeenCalled()
    await service.shutdown()
  })
  it('keeps the selected operator through toggles and service restart', async () => {
    const { database, directory } = createDatabase()
    databases.push(database); directories.push(directory)
    const options = { database, approvals: new ApprovalGateway({ send: () => false }), sessionsRoot: join(directory, 'sessions'), createAdapter: vi.fn(async () => null), onEvent: () => {} }
    const service = new ComputerUseService(options)
    expect(service.updateSettings({ operatorModel: 'provider/vendor/vision-model', standingNote: 'Keep my instructions', autonomyLevel: 2 }).ok).toBe(true)
    service.updateSettings({ enabled: false })
    service.updateSettings({ enabled: true })
    service.updateSettings({ maxSteps: 25 })
    expect(service.snapshot()).toMatchObject({ operatorModel: 'provider/vendor/vision-model', autonomyLevel: 2 })
    await service.shutdown()
    const reopened = new ComputerUseService(options)
    expect(reopened.snapshot()).toMatchObject({ operatorModel: 'provider/vendor/vision-model', autonomyLevel: 2 })
    await reopened.runToolTask('Check operator identity', new AbortController().signal)
    expect(options.createAdapter).toHaveBeenCalledWith('provider/vendor/vision-model')
    await reopened.shutdown()
  })
  it('rejects invalid long-task budgets before acquiring resources and preserves the actual async completion result', async () => {
    const { database, directory } = createDatabase()
    databases.push(database); directories.push(directory)
    const createAdapter = vi.fn(async () => null)
    const service = new ComputerUseService({ database, approvals: new ApprovalGateway({ send: () => false }), sessionsRoot: join(directory, 'sessions'), createAdapter, onEvent: () => {} })
    expect((await service.start({ task: 'fixture' }, { maxDurationMs: 31 * 60_000 })).ok).toBe(false)
    expect((await service.start({ task: 'fixture' }, { maxSteps: 201 })).ok).toBe(false)
    expect(createAdapter).not.toHaveBeenCalled()
    const aborted = new AbortController(); aborted.abort()
    await expect(service.runToolTask('fixture', aborted.signal)).resolves.toContain('cancelled before starting')
    expect(createAdapter).not.toHaveBeenCalled()
    await expect(service.runToolTask('fixture', new AbortController().signal)).resolves.toContain('The selected operator model is unavailable. Choose a configured model in Computer Use.')
    await service.shutdown()
  })

  it('requires specific consent for all apps and discards requests on account changes', async () => {
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const approvals = new ApprovalGateway({ send: () => false })
    let account = 'a'
    const request = vi.spyOn(approvals, 'request').mockImplementation(async () => {
      account = 'b'
      return true
    })
    const createAdapter = vi.fn(async () => null)
    const service = new ComputerUseService({
      database, approvals, sessionsRoot: join(directory, 'sessions'), createAdapter,
      getAccountId: () => account, onEvent: () => {}
    })
    const task = { task:'Inspect my desktop', allApps:true, autonomyLevel:1, appAccessMode:'all', learnWorkflow:false }
    await expect(service.start(task,{alreadyApproved:true})).resolves.toMatchObject({ok:false,error:{code:'E-CU-APP-SCOPE'}})
    await expect(service.start({...task,task:'Open cmd.exe'})).resolves.toMatchObject({ok:false,error:{code:'E-CU-APP-SCOPE'}})
    expect(request).not.toHaveBeenCalled()
    await expect(service.start(task)).resolves.toMatchObject({ok:false,error:{code:'E-CU-DENIED'}})
    expect(request.mock.calls[0]?.[0].preview).toContain('All apps')
    expect(request.mock.calls[0]?.[0].preview).not.toContain('Learn verified')
    expect(service.snapshot().allApps).toBe(false)
    expect(service.snapshot().state).toBe('idle')
    expect(createAdapter).not.toHaveBeenCalled()
    await service.shutdown()
  })

  it('cancels pending consent without starting capture or retaining the machine lock', async () => {
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const requests: string[] = []
    const approvals = new ApprovalGateway({ send: request => { requests.push(request.id); return true } })
    const createAdapter = vi.fn(async () => null)
    const service = new ComputerUseService({ database, approvals, sessionsRoot: join(directory, 'sessions'), createAdapter, onEvent: () => {} })
    const first = service.start({ task: 'Wait for explicit authorization' })
    expect(service.snapshot().state).toBe('consent')
    expect(service.control({ action: 'stop' }).ok).toBe(true)
    await expect(first).resolves.toMatchObject({ ok: false, error: { code: 'E-CU-CANCELLED' } })
    expect(approvals.pendingCount).toBe(0)
    expect(createAdapter).not.toHaveBeenCalled()
    expect(service.snapshot().state).toBe('idle')
    const second = service.start({ task: 'A new consent request' })
    expect(requests).toHaveLength(2)
    service.updateSettings({ enabled: false })
    await expect(second).resolves.toMatchObject({ ok: false })
    expect(approvals.pendingCount).toBe(0)
    expect(createAdapter).not.toHaveBeenCalled()
    await service.shutdown()
  })

  it('persists a safe started-to-failed record when no model is available', async () => {
    forceWindows()
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const secretTask = 'Transfer password hunter@example.test with screenshot output and raw args.'
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => null,
      onEvent: () => {},
      getWorkspaceRoot: () => join(directory, 'workspace')
    })

    const started = await service.start({ task: secretTask }, { alreadyApproved: true })
    expect(started.ok).toBe(true)
    const run = await waitFor(() => database.runs.listRuns()[0]?.endedAt === null ? undefined : database.runs.listRuns()[0])
    if (run === undefined) throw new Error('Run was not persisted.')
    const detail = database.runs.getRun(run.id)
    if (detail === undefined) throw new Error('Run detail was not persisted.')

    expect(run.origin).toBe('computer-use')
    expect(run.status).toBe('failed')
    expect(detail.events.map((event) => event.type)).toEqual(['run.started', 'run.failed'])
    expect(detail.events.at(-1)?.payload).toEqual({ reason: 'model_unavailable' })
    expect(database.runs.listTasks()[0]?.title).toBe('Computer Use task')
    const serialized = JSON.stringify(detail)
    expect(serialized).not.toContain(secretTask)
    expect(serialized).not.toContain('hunter@example.test')

    await service.shutdown()
  })

  it('records a thrown model setup as one failed terminal event without storing the error', async () => {
    forceWindows()
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const secretError = 'provider output included password=super-secret and raw screenshot bytes'
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => { throw new Error(secretError) },
      onEvent: () => {},
      getWorkspaceRoot: () => null
    })

    await service.start({ task: 'A private question with output' }, { alreadyApproved: true })
    const run = await waitFor(() => database.runs.listRuns()[0]?.endedAt === null ? undefined : database.runs.listRuns()[0])
    if (run === undefined) throw new Error('Run was not persisted.')
    const detail = database.runs.getRun(run.id)
    if (detail === undefined) throw new Error('Run detail was not persisted.')

    expect(detail.events.map((event) => event.type)).toEqual(['run.started', 'run.failed'])
    expect(detail.events.at(-1)?.payload).toEqual({ reason: 'runtime_error' })
    expect(JSON.stringify(detail)).not.toContain(secretError)
    await service.shutdown()
  })

  it('does not mark pause before the loop reaches a step boundary and stale cleanup cannot touch a newer run', async () => {
    forceWindows()
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const firstAdapter = deferred<null>()
    let calls = 0
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => {
        calls += 1
        if (calls === 1) return await firstAdapter.promise
        return null
      },
      onEvent: () => {},
      getWorkspaceRoot: () => join(directory, 'workspace')
    })

    await service.start({ task: 'first task' }, { alreadyApproved: true })
    const firstRun = await waitFor(() => database.runs.listRuns().find((run) => run.status === 'starting'))
    const paused = service.control({ action: 'pause' })
    expect(paused.ok).toBe(true)
    expect(paused.ok && paused.data.state).toBe('running')

    await waitFor(() => calls === 1 ? true : undefined)
    await service.stop('Stopped by you.')
    await service.start({ task: 'second task' }, { alreadyApproved: true })
    const secondRun = await waitFor(() => database.runs.listRuns().find((run) => run.id !== firstRun.id && run.status === 'failed'))
    firstAdapter.resolve(null)
    await new Promise((resolve) => setTimeout(resolve, 50))

    const firstDetail = database.runs.getRun(firstRun.id)
    const secondDetail = database.runs.getRun(secondRun.id)
    if (firstDetail === undefined || secondDetail === undefined) throw new Error('Run details were not persisted.')
    expect(firstDetail.events.map((event) => event.type)).toEqual(['run.started', 'run.stopped'])
    expect(secondDetail.events.map((event) => event.type)).toEqual(['run.started', 'run.failed'])
    expect(secondDetail.run.status).toBe('failed')
    expect(secondDetail.events.filter((event) => ['run.completed', 'run.failed', 'run.stopped'].includes(event.type))).toHaveLength(1)

    await service.shutdown()
  })

  it('uses a stable non-secret workspace identity and tolerates missing ledger rows', () => {
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    expect(ledgerWorkspaceId('/private/workspace/a')).toBe(ledgerWorkspaceId('/private/workspace/a'))
    expect(ledgerWorkspaceId('/private/workspace/a')).not.toContain('/private/workspace/a')
    expect(appendLedgerEvent(database, 'missing-run', 'run.failed', { output: 'never persisted' })).toBe(false)
  })
})

describe('Computer Use — explicit screen preview and live guidance (AH)', () => {
  const frame = (): ScreenFrame => ({ png: Buffer.from([1, 2, 3, 4]), width: 4, height: 3, scaleFactor: 1, frameId: 'preview-f', capturedAt: 1, monitorIndex: 0 })

  it('refuses a preview while Computer Use is disabled', async () => {
    forceWindows()
    const directory = mkdtempSync(join(tmpdir(), 'computer-use-preview-'))
    directories.push(directory)
    const database = openFixtureDatabase(directory)
    databases.push(database)
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => null,
      onEvent: () => {},
      captureFrame: async () => frame()
    })
    await expect(service.previewScreen()).resolves.toMatchObject({ ok: false, error: { code: 'E-CU-001' } })
    await service.shutdown()
  })

  it('returns a local preview only to the original request and never caches it as a task frame', async () => {
    forceWindows()
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    const captured: unknown[] = []
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => null,
      onEvent: () => {},
      captureFrame: async blocked => {
        captured.push(blocked)
        return frame()
      }
    })
    const view = await service.previewScreen('owner')
    expect(view).toMatchObject({ ok: true, data: { width: 4, height: 3, capturedAt: 1 } })
    expect(captured).toEqual([[]])
    for (const id of ['owner', 'other', undefined]) {
      expect(service.view(id)).toMatchObject({ ok: true, data: { width: 0, pngBase64: null } })
    }
    await service.shutdown()
  })

  it.each(['account', 'workspace', 'window', 'lock', 'disable', 'standby'])(
    'discards a late screen preview on %s change',
    async boundary => {
      forceWindows()
      const { database, directory } = createDatabase()
      databases.push(database)
      directories.push(directory)
      const capture = deferred<ScreenFrame>()
      let account = 'alpha'
      let workspace = directory
      const service = new ComputerUseService({
        database,
        approvals: new ApprovalGateway({ send: () => true }),
        sessionsRoot: join(directory, 'sessions'),
        createAdapter: async () => null,
        onEvent: () => {},
        captureFrame: async () => capture.promise,
        getAccountId: () => account,
        getWorkspaceRoot: () => workspace
      })
      const pending = service.previewScreen('one')
      if (boundary === 'account') account = 'beta'
      if (boundary === 'workspace') workspace = join(directory, 'other')
      if (boundary === 'window') service.endLiveForWindow('one')
      if (boundary === 'lock') service.revokeScreenAccess('Windows locked or suspended.')
      if (boundary === 'disable') {
        service.updateSettings({ enabled: false })
        service.updateSettings({ enabled: true })
      }
      if (boundary === 'standby') {
        expect(service.control({action: 'start_live'}, 'two').ok).toBe(true)
        await expect(service.previewScreen('one')).resolves.toMatchObject({ ok: false, error: { code: 'E-CU-BUSY' } })
      }
      capture.resolve(frame())
      await expect(pending).resolves.toMatchObject({ ok: false, error: { code: 'E-CU-CANCELLED' } })
      expect(service.view('one').data.pngBase64).toBeNull()
      await service.shutdown()
    }
  )

  it('isolates single-task events and reports and forgets them on a privacy boundary', async () => {
    const { database, directory } = createDatabase()
    databases.push(database)
    directories.push(directory)
    let account = 'one'
    const adapter = deferred<null>()
    const recipients: (string | undefined)[] = []
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: () => adapter.promise,
      getAccountId: () => account,
      onEvent: (event, id) => {
        if (event.type === 'status' && (event.snapshot.task || event.snapshot.taskReport)) recipients.push(id)
      }
    })
    const start = () => service.start({ task: 'Private fixture task' }, { windowId: 'one', alreadyApproved: true })
    expect((await start()).ok).toBe(true)
    expect(service.canUseWindow('two')).toBe(false)
    await service.stop('Stopped by you.')
    expect(service.canUseWindow('two')).toBe(true)
    expect(service.status('one').data.taskReport).toContain('Private fixture task')
    expect(service.status('two').data.taskReport).toBeNull()
    account = 'two'
    expect(service.status('one').data.taskReport).toBeNull()
    account = 'one'
    expect((await start()).ok).toBe(true)
    service.revokeScreenAccess('Windows locked or suspended.')
    expect(service.status('one').data).toMatchObject({ task: null, taskReport: null, sessionId: null })
    adapter.resolve(null)
    await waitFor(() => service.canUseWindow('two') ? true : undefined)
    expect(service.status('one').data.taskReport).toBeNull()
    expect(new Set(recipients)).toEqual(new Set(['one']))
    await service.shutdown()
  })

  it('queues bounded live guidance for the running session and resets per session', async () => {
    forceWindows()
    const { database, directory } = createDatabase()
    const gates: Array<() => void> = []
    let calls = 0
    const service = new ComputerUseService({
      database,
      approvals: new ApprovalGateway({ send: () => true }),
      sessionsRoot: join(directory, 'sessions'),
      createAdapter: async () => {
        calls += 1
        await new Promise<void>(resolve => { gates.push(resolve) })
        return null
      },
      onEvent: () => {}
    })

    await service.start({ task: 'First long task' }, { alreadyApproved: true })
    expect(service.guide({ text: 'Use the Export menu' })).toMatchObject({ ok: true, data: { accepted: 1 } })
    for (let index = 2; index <= 5; index += 1) {
      expect(service.guide({ text: `note ${index}` })).toMatchObject({ ok: true, data: { accepted: index } })
    }
    // Acknowledging a sixth correction used to discard the first silently.
    expect(service.guide({ text: 'note 6' })).toMatchObject({ ok: false, error: { code: 'E-CU-BUSY' } })
    expect(service.guide({ text: '' })).toMatchObject({ ok: false, error: { code: 'E-CU-INVALID' } })
    await waitFor(() => calls === 1 ? true : undefined)
    await service.stop('Stopped by you.')
    expect(service.guide({ text: 'late' })).toMatchObject({ ok: false, error: { code: 'E-CU-INVALID' } })

    await service.start({ task: 'Second long task' }, { alreadyApproved: true })
    expect(service.guide({ text: 'fresh session' })).toMatchObject({ ok: true, data: { accepted: 1 } })

    await waitFor(() => calls === 2 ? true : undefined)
    for (const release of gates) release()
    await waitFor(() => database.runs.listRuns().some(run => run.status === 'failed') ? true : undefined)
    await service.shutdown()
    expect(calls).toBe(2)
  })
})
