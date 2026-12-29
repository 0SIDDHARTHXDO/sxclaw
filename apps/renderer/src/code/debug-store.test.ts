import type { DapSession } from '@openassist/shared-contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDebugStore as store } from './debug-store'

// §31 retrofit: debugger failures are a locale-free op id + normalized SxError, and a
// failed stack-frame selection (previously swallowed silently) is now surfaced.

const session = { id: 'session-1', state: 'stopped', stackFrames: [] } as unknown as DapSession

let launch = vi.fn()
let control = vi.fn()
let selectFrame = vi.fn()
let launchFlutter = vi.fn()
let flutterCommand = vi.fn()
let probeServers = vi.fn()
let listSessions = vi.fn()

beforeEach(() => {
  store.setState({
    breakpoints: {},
    sessions: [],
    adapters: [{ id: 'node-inspector', kind: 'dap', available: true, languages: ['javascript', 'typescript'] } as never, { id: 'debugpy', kind: 'dap', available: true, languages: ['python'] } as never],
    launching: false,
    busy: null,
    error: null
  })
  launch = vi.fn()
  control = vi.fn()
  selectFrame = vi.fn()
  launchFlutter = vi.fn()
  flutterCommand = vi.fn()
  probeServers = vi.fn()
  listSessions = vi.fn()
  vi.stubGlobal('window', {
    desktopApi: {
      dap: { launch, control, selectFrame, launchFlutter, flutterCommand, listSessions },
      ide: { probeServers }
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('debug-store §31 errors', () => {
  it('sends gutter edits and removals only to active sessions', async () => {
    const write = vi.fn().mockResolvedValue({ok:true, data:{...session, state:'running', breakpoints:[]}})
    Object.assign(window.desktopApi.dap, {setBreakpoints:write})
    store.setState({sessions:[session, {...session, id:'gone', state:'exited'}]})
    const actions = store.getState()
    actions.toggleBreakpoint('abc.js', 5)
    actions.toggleBreakpoint('abc.js', 6)
    actions.clearFileBreakpoints('abc.js')
    actions.toggleBreakpoint('b.js', 2)
    actions.clearAllBreakpoints()
    await Promise.resolve()
    expect(write.mock.calls.map(([input]) => [input.sessionId,input.path,input.breakpoints.length])).toEqual([
      [session.id,'abc.js',1],[session.id,'abc.js',2],[session.id,'abc.js',0],[session.id,'b.js',1],[session.id,'b.js',0]
    ])
    expect(store.getState().sessions[0]?.state).toBe('stopped')
  })
  it('records a launch failure as op "launch" and clears launching', async () => {
    launch.mockResolvedValueOnce({ ok: false, error: { code: 'DAP_ADAPTER_MISSING', message: 'No debug adapter for .rb files.' } })
    await store.getState().launch('main.rb', false)
    const state = store.getState()
    expect(state.launching).toBe(false)
    expect(state.error?.op).toBe('launch')
    expect(state.error?.error).toMatchObject({ code: 'DAP_ADAPTER_MISSING', why: 'No debug adapter for .rb files.' })
  })

  it('records a control failure as op "control" and clears busy', async () => {
    control.mockResolvedValueOnce({ ok: false, error: { code: 'DAP_SESSION_GONE', message: 'Session already ended.' } })
    await store.getState().control(session, 'continue')
    expect(store.getState().busy).toBeNull()
    expect(store.getState().error?.op).toBe('control')
  })

  it('surfaces a failed frame selection instead of swallowing it', async () => {
    selectFrame.mockResolvedValueOnce({ ok: false, error: { code: 'DAP_TIMEOUT', message: 'Adapter did not answer stackTrace.' } })
    await store.getState().selectFrame(session, 7)
    expect(store.getState().busy).toBeNull()
    expect(store.getState().error?.op).toBe('frame')
    expect(store.getState().error?.error.why).toBe('Adapter did not answer stackTrace.')
  })

  it('a new launch clears the previous error before trying', async () => {
    store.setState({ error: { op: 'control', error: { code: 'X', what: 'x', why: 'y' } } })
    let seenDuring: unknown = 'unset'
    launch.mockImplementationOnce(async () => {
      seenDuring = store.getState().error
      return { ok: true, data: session }
    })
    await store.getState().launch('main.py', true)
    expect(seenDuring).toBeNull()
    expect(store.getState().error).toBeNull()
    expect(store.getState().sessions).toEqual([session])
  })

  it('launches Flutter on the chosen device and clears flutterLaunching', async () => {
    launchFlutter.mockResolvedValueOnce({ ok: true, data: { ...session, adapterId: 'flutter' } })
    await store.getState().launchFlutter({ project: 'app', target: 'lib/main.dart', deviceId: 'emulator-5554', stopOnEntry: false })
    expect(launchFlutter).toHaveBeenCalledWith({
      project: 'app',
      target: 'lib/main.dart',
      deviceId: 'emulator-5554',
      stopOnEntry: false,
      args: [],
      breakpoints: []
    })
    expect(store.getState().flutterLaunching).toBe(false)
    expect(store.getState().sessions[0]?.adapterId).toBe('flutter')
  })

  it('records a Flutter launch failure as op "flutter"', async () => {
    launchFlutter.mockResolvedValueOnce({ ok: false, error: { code: 'E-FLUTTER-DEVICE', message: 'Device gone.' } })
    await store.getState().launchFlutter({ project: '', target: 'lib/main.dart', deviceId: 'x', stopOnEntry: false })
    expect(store.getState().flutterLaunching).toBe(false)
    expect(store.getState().error?.op).toBe('flutter')
    expect(store.getState().error?.error.why).toBe('Device gone.')
  })

  it('hot reload/restart goes through the adapter and updates the row', async () => {
    flutterCommand.mockResolvedValueOnce({ ok: true, data: { ...session, adapterId: 'flutter', state: 'stopped' } })
    await store.getState().flutterCommand({ ...session, adapterId: 'flutter' } as DapSession, 'hotReload')
    expect(flutterCommand).toHaveBeenCalledWith({ sessionId: 'session-1', command: 'hotReload' })
    expect(store.getState().busy).toBeNull()
    expect(store.getState().error).toBeNull()
    flutterCommand.mockResolvedValueOnce({ ok: false, error: { code: 'DAP_FLUTTER_TIMEOUT', message: 'no answer' } })
    await store.getState().flutterCommand({ ...session, adapterId: 'flutter' } as DapSession, 'hotRestart')
    expect(store.getState().error?.op).toBe('flutter')
  })

  it('waits for an in-flight adapter probe before launching instead of sending an empty adapter id', async () => {
    store.setState({ adapters: [], launching: false, error: null, sessions: [] })
    probeServers.mockResolvedValueOnce({
      ok: true,
      data: { servers: [{ id: 'node-inspector', kind: 'dap', available: true }] }
    })
    listSessions.mockResolvedValueOnce({ ok: true, data: { sessions: [] } })
    launch.mockResolvedValueOnce({ ok: true, data: session })
    await store.getState().launch('main.js', false)
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ adapterId: 'node-inspector', program: 'main.js' }))
    expect(store.getState().error).toBeNull()
  })

  it('refuses honestly when no adapter is available, without hanging on "Launching"', async () => {
    store.setState({ adapters: [], launching: false, error: null, sessions: [] })
    probeServers.mockResolvedValueOnce({ ok: true, data: { servers: [] } })
    listSessions.mockResolvedValueOnce({ ok: true, data: { sessions: [] } })
    await store.getState().launch('main.rb', false)
    expect(launch).not.toHaveBeenCalled()
    expect(store.getState().launching).toBe(false)
    expect(store.getState().error?.op).toBe('launch')
    expect(store.getState().error?.error.code).toBe('E-DAP-ADAPTER-MISSING')
  })

  it('never lets a stale launch reply resurrect a session that already exited', async () => {
    const exited = { ...session, state: 'exited' } as unknown as DapSession
    store.setState({ sessions: [exited], adapters: [{ id: 'node-inspector', kind: 'dap', available: true } as never], launching: false, error: null })
    launch.mockResolvedValueOnce({ ok: true, data: { ...session, state: 'stopped' } })
    await store.getState().launch('main.js', false)
    expect(store.getState().sessions[0]?.state).toBe('exited')
  })

  it('never lets a stale control reply overwrite a terminal state', async () => {
    const exited = { ...session, state: 'exited' } as unknown as DapSession
    store.setState({ sessions: [exited], busy: null, error: null })
    control.mockResolvedValueOnce({ ok: true, data: { ...session, state: 'running' } })
    await store.getState().control(exited, 'continue')
    expect(store.getState().sessions[0]?.state).toBe('exited')
  })

  it('merges a stale refresh snapshot instead of downgrading a terminal session', async () => {
    const exited = { ...session, state: 'exited' } as unknown as DapSession
    store.setState({ sessions: [exited], adapters: [{ id: 'node-inspector', kind: 'dap', available: true } as never] })
    probeServers.mockResolvedValueOnce({ ok: true, data: { servers: [] } })
    listSessions.mockResolvedValueOnce({ ok: true, data: { sessions: [{ ...session, state: 'stopped' }] } })
    await store.getState().refresh()
    expect(store.getState().sessions[0]?.state).toBe('exited')
  })

})
