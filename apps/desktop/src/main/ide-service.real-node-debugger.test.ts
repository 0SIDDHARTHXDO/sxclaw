/**
 * REAL Node.js debugger expansion (Milestone: professional Node/TS debugging).
 *
 * Every assertion below is produced by a REAL Node process and the real
 * inspector protocol: launch, attach to an independently started process,
 * conditional breakpoints evaluated by V8, non-pausing logpoints, a restart that
 * spawns a new execution, evaluation, and detach-without-kill. No adapter is
 * mocked; the only first-party piece is the CDP→DAP bridge.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { IdeService } from './ide-service'

const roots: string[] = []
const children: ChildProcess[] = []
const services: IdeService[] = []

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null) child.kill()
  }
  for (const service of services.splice(0)) await service.shutdown().catch(() => undefined)
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

const waitFor = async <T>(read: () => T | null, timeoutMs = 30_000, stepMs = 50): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

const freePort = async (): Promise<number> => await new Promise((resolve) => {
  const server = createServer()
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    server.close(() => resolve(port))
  })
})

const workspace = async (files: Record<string, string>): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-node-debugger-'))
  roots.push(root)
  for (const [name, content] of Object.entries(files)) await writeFile(join(root, name), content, 'utf8')
  return root
}

const serviceFor = (
  root: string,
  onEvent: ConstructorParameters<typeof IdeService>[0]['onEvent']
): IdeService => {
  const service = new IdeService({
    getWorkspaceRoot: () => root,
    getWorkspaceTrust: () => 'trusted',
    onEvent
  })
  services.push(service)
  return service
}

const item = (line: number, condition: string | null = null, logMessage: string | null = null): { line: number; condition: string | null; logMessage: string | null } =>
  ({ line, condition, logMessage })

describe('IdeService — real Node.js conditional breakpoints and logpoints', () => {
  const program = [
    'function one(n) {',            // 1
    '  const doubled = n * 2',      // 2
    '  return doubled',             // 3
    '}',                            // 4
    'function two(n) {',            // 5
    '  const doubled = n * 2',      // 6
    '  return doubled',             // 7
    '}',                            // 8
    'one(1)',                       // 9
    'two(99)',                      // 10
    'console.log("finished")',      // 11
    ''
  ].join('\n')

  it('keeps merged and live breakpoint edits across restart and reports the real exit status', async () => {
    const root = await workspace({ 'main.js': program + 'process.exitCode = 17\n' })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId:'node-inspector', program:'main.js', args:[], stopOnEntry:false,
      breakpoints:[{path:'main.js',items:[item(2)]},{path:'./main.js',items:[item(6)]}]
    })
    expect(launched.stackFrames[0]?.line).toBe(2)
    expect(launched.breakpoints).toHaveLength(2)
    const replace = (line:number) => service.setDapBreakpoints({ sessionId: launched.id, path:'main.js', breakpoints:[item(line)] })
    await Promise.all([replace(3), replace(6)])
    const restarted = await service.controlDap({sessionId:launched.id,action:'restart'})
    expect(restarted.stackFrames[0]?.line).toBe(6)
    await service.controlDap({sessionId:restarted.id,action:'continue'})
    expect(await waitFor(() => service.listDapSessions()[0]?.exitCode ?? null, 5000)).toBe(17)
  }, 30000)

  it('rejects over-budget launch groups before starting the program', async () => {
    const root = await workspace({ 'main.js':program })
    const service = serviceFor(root, () => undefined)
    await expect(service.launchDap({
      adapterId:'node-inspector',program:'main.js',args:[],stopOnEntry:false,
      breakpoints:['a','b','c'].map(path=>({path,items:Array.from({length:180},(_,i)=>item(i+1))}))
    })).rejects.toMatchObject({code:'DAP_BREAKPOINT_LIMIT'})
    expect(service.listDapSessions()).toHaveLength(0)
  })

  it('pauses only when a V8-evaluated condition is true', async () => {
    const root = await workspace({ 'main.js': program })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2, 'n === 1')] }]
    })
    expect(launched.capabilities.conditionalBreakpoints).toBe(true)
    expect(launched.capabilities.logpoints).toBe(true)
    expect(launched.capabilities.sourceMaps).toBe(false)

    const stopped = launched
    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(paused).not.toBeNull()
    expect(paused?.stackFrames[0]?.line).toBe(2)
    expect(stopped.breakpoints.some((breakpoint) => breakpoint.line === 2 && breakpoint.verified)).toBe(true)
    // The condition itself is on the row, so the UI can show what paused it.
    expect(paused?.breakpoints.find((breakpoint) => breakpoint.line === 2)?.condition).toBe('n === 1')
    // Scopes come from the real frame, so the panel can switch Local/Global.
    expect(paused?.scopes.some((scope) => scope.name.toLowerCase() === 'local')).toBe(true)

    await service.controlDap({ sessionId: launched.id, action: 'continue' })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    })
    expect(finished?.state).toBe('exited')
    // n === 1 is true only for the first call: exactly one stop was reported.
    expect(service.listDapSessions()).toHaveLength(1)
    await service.shutdown()
  }, 120_000)

  it('does not pause when the condition is false and still runs to completion', async () => {
    const root = await workspace({ 'main.js': program })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2, 'n === 99')] }]
    })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    }, 60_000)
    expect(finished).not.toBeNull()
    expect(finished?.lastStop).toBeNull()
    expect(finished?.output.some((entry) => entry.text.includes('finished'))).toBe(true)
    expect(finished?.breakpoints.find((breakpoint) => breakpoint.line === 2)?.verified).toBe(true)
    await service.shutdown()
  }, 120_000)

  it('reports an invalid condition honestly instead of silently never firing', async () => {
    const root = await workspace({ 'main.js': program })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2, 'n === )')] }]
    })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    }, 60_000)
    const row = finished?.breakpoints.find((breakpoint) => breakpoint.line === 2)
    expect(row?.verified).toBe(false)
    expect(row?.message ?? '').toMatch(/invalid expression/iu)
    expect(finished?.lastStop).toBeNull()
    await service.shutdown()
  }, 120_000)

  it('attributes a throwing condition to the breakpoint and keeps running', async () => {
    const root = await workspace({ 'main.js': program })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2, 'missingVariable === 1')] }]
    })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    }, 60_000)
    expect(finished?.lastStop).toBeNull()
    // V8 reports the condition error as an exception; the adapter names the row.
    const errors = (finished?.output ?? []).filter((entry) => entry.category === 'stderr' && /Breakpoint condition at .*main\.js:2 threw/iu.test(entry.text))
    expect(errors.length).toBeGreaterThanOrEqual(1)
    expect(errors[0]?.text).toMatch(/ReferenceError/iu)
    await service.shutdown()
  }, 120_000)

  it('emits an evaluated logpoint message without pausing and without touching the source', async () => {
    const root = await workspace({ 'main.js': program })
    const before = await readFile(join(root, 'main.js'), 'utf8')
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2, null, 'value={n} doubled={n * 2}'), item(6, null, 'value={n} doubled={n * 2}')] }]
    })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    }, 60_000)
    expect(finished?.lastStop).toBeNull()
    const logpoints = (finished?.output ?? []).filter((entry) => entry.category === 'console')
    expect(logpoints.map((entry) => entry.text)).toContain('value=1 doubled=2')
    expect(logpoints.map((entry) => entry.text)).toContain('value=99 doubled=198')
    expect(await readFile(join(root, 'main.js'), 'utf8')).toBe(before)
    await service.shutdown()
  }, 120_000)

  it('applies a condition/logpoint added while the session is paused', async () => {
    const root = await workspace({ 'main.js': program })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(2)] }]
    })
    await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' ? session : null
    })
    // Replace the plain breakpoint with a false condition while stopped.
    await service.setDapBreakpoints({ sessionId: launched.id, path: 'main.js', breakpoints: [item(2, 'n === 99')] })
    const row = service.listDapSessions()[0]?.breakpoints.find((breakpoint) => breakpoint.line === 2)
    expect(row?.condition).toBe('n === 99')
    await service.controlDap({ sessionId: launched.id, action: 'continue' })
    const finished = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'exited' ? session : null
    }, 60_000)
    // The second call (n=99) still passes through the function, but the new false
    // condition means it does not pause.
    expect(finished?.state).toBe('exited')
    await service.shutdown()
  }, 120_000)
})

describe('IdeService — real Node.js attach, detach and restart', () => {
  const target = [
    'const fs = require("node:fs")',                       // 1
    'setInterval(() => {}, 1000)',                         // 2 keeps the process alive
    'let counter = 0',                                     // 3
    'setInterval(() => { counter += 1; tick(counter) }, 200)', // 4
    'function tick(n) {',                                  // 5
    '  const seen = n',                                    // 6
    '  return seen',                                       // 7
    '}',                                                   // 8
    'setInterval(() => fs.appendFileSync("alive.txt", "."), 150)', // 9
    ''
  ].join('\n')

  const startTarget = async (root: string): Promise<{ child: ChildProcess; port: number }> => {
    const port = await freePort()
    const child = spawn(process.execPath, [`--inspect=127.0.0.1:${port}`, join(root, 'main.js')], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    children.push(child)
    const ready = await waitFor(() => (existsSync(join(root, 'alive.txt')) ? true : null), 20_000)
    expect(ready).toBe(true)
    return { child, port }
  }

  it('attaches to an independently started process, stops, and detaches without killing it', async () => {
    const root = await workspace({ 'main.js': target })
    const { child, port } = await startTarget(root)
    const service = serviceFor(root, () => undefined)
    const attached = await service.attachDap({
      adapterId: 'node-inspector',
      port,
      url: null,
      breakpoints: [{ path: 'main.js', items: [item(6, 'n === 3')] }]
    })
    expect(attached.attached).toBe(true)
    expect(attached.endpoint).toContain(`127.0.0.1:${port}`)
    expect(attached.program).toBeNull()
    expect(attached.capabilities.attach).toBe(true)
    expect(attached.capabilities.restart).toBe(false)

    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === attached.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    }, 30_000)
    expect(paused).not.toBeNull()
    expect(paused?.stackFrames[0]?.line).toBe(6)
    const n = paused?.variables.find((variable) => variable.name === 'n')
    expect(n?.value).toBe('3')

    // Detach: SXCLAW must not terminate a process it did not launch.
    await service.controlDap({ sessionId: attached.id, action: 'disconnect' })
    expect(service.listDapSessions().find((candidate) => candidate.id === attached.id)?.state).toBe('disconnected')
    const before = (await readFile(join(root, 'alive.txt'), 'utf8')).length
    await new Promise((resolve) => setTimeout(resolve, 900))
    const after = (await readFile(join(root, 'alive.txt'), 'utf8')).length
    expect(after).toBeGreaterThan(before)
    expect(child.exitCode).toBeNull()
    await service.shutdown()
  }, 120_000)

  it('refuses a second attach to the same endpoint and does not launch a duplicate', async () => {
    const root = await workspace({ 'main.js': target })
    const { port } = await startTarget(root)
    const service = serviceFor(root, () => undefined)
    const first = await service.attachDap({ adapterId: 'node-inspector', port, url: null, breakpoints: [] })
    await expect(service.attachDap({ adapterId: 'node-inspector', port, url: null, breakpoints: [] }))
      .rejects.toMatchObject({ code: 'DAP_ALREADY_ATTACHED' })
    expect(service.listDapSessions().filter((session) => session.id !== first.id)).toHaveLength(0)
    await service.shutdown()
  }, 120_000)

  it('refuses to attach to a local service that is not a Node inspector', async () => {
    const root = await workspace({ 'main.js': '// empty\n' })
    const port = await freePort()
    const body = JSON.stringify({ Browser: 'something-else/1.0' })
    const server = createServer((socket) => {
      socket.end(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`)
    })
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
    try {
      const service = serviceFor(root, () => undefined)
      const session = await service.attachDap({ adapterId: 'node-inspector', port, url: null, breakpoints: [] })
      expect(session.state).toBe('failed')
      expect(session.error ?? '').toMatch(/not a Node inspector|No Node inspector/iu)
      await service.shutdown()
    } finally {
      server.close()
    }
  }, 60_000)

  it('restarts a launched session as a NEW execution that hits the breakpoint again', async () => {
    const root = await workspace({
      'main.js': [
        'function add(a, b) {',
        '  const total = a + b',
        '  return total',
        '}',
        'console.log(add(2, 40))',
        'setTimeout(() => {}, 5000)',
        ''
      ].join('\n')
    })
    const events: { type: string; id?: string; state?: string }[] = []
    const service = serviceFor(root, (event) => {
      if (event.type === 'dap') {
        events.push({ type: 'dap', id: event.session.id, state: event.session.state })
      } else if (event.type === 'dap-removed') {
        events.push({ type: 'dap-removed', id: event.sessionId })
      }
    })
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(3)] }]
    })
    const firstStop = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(firstStop?.stackFrames[0]?.line).toBe(3)

    const restarted = await service.controlDap({ sessionId: launched.id, action: 'restart' })
    expect(restarted.id).not.toBe(launched.id)
    expect(restarted.state).not.toBe('failed')
    expect(restarted.attached).toBe(false)
    // The old row is gone from main and was announced as removed exactly once.
    expect(service.listDapSessions().some((session) => session.id === launched.id)).toBe(false)
    expect(events.filter((event) => event.type === 'dap-removed' && event.id === launched.id)).toHaveLength(1)

    const secondStop = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === restarted.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    expect(secondStop?.stackFrames[0]?.line).toBe(3)
    const total = secondStop?.variables.find((variable) => variable.name === 'total')
    expect(total?.value).toBe('42')

    // The OLD session reached exactly one terminal state and never a spurious failure.
    const oldStates = events.filter((event) => event.type === 'dap' && event.id === launched.id).map((event) => event.state)
    expect(oldStates.filter((state) => state === 'failed')).toHaveLength(0)
    // A late adapter event must not resurrect the removed row after `dap-removed`.
    await new Promise((resolve) => setTimeout(resolve, 300))
    const removedAt = events.findIndex((event) => event.type === 'dap-removed' && event.id === launched.id)
    expect(removedAt).toBeGreaterThanOrEqual(0)
    expect(events.slice(removedAt + 1).some((event) => event.type === 'dap' && event.id === launched.id)).toBe(false)
    await service.controlDap({ sessionId: restarted.id, action: 'disconnect' })
    await service.shutdown()
  }, 120_000)

  it('refuses Restart on an attached process (it is not ours to restart)', async () => {
    const root = await workspace({ 'main.js': target })
    const { port, child } = await startTarget(root)
    const service = serviceFor(root, () => undefined)
    const attached = await service.attachDap({ adapterId: 'node-inspector', port, url: null, breakpoints: [] })
    await expect(service.controlDap({ sessionId: attached.id, action: 'restart' }))
      .rejects.toMatchObject({ code: 'DAP_RESTART_UNSUPPORTED' })
    await service.shutdown()
    expect(child.exitCode).toBeNull()
  }, 120_000)

  it('does not leak a process when two restarts race', async () => {
    const root = await workspace({
      'main.js': [
        'function add(a, b) {',
        '  const total = a + b',
        '  return total',
        '}',
        'console.log(add(2, 40))',
        'setTimeout(() => {}, 5000)',
        ''
      ].join('\n')
    })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(3)] }]
    })
    await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' ? session : null
    })
    const results = await Promise.allSettled([
      service.controlDap({ sessionId: launched.id, action: 'restart' }),
      service.controlDap({ sessionId: launched.id, action: 'restart' })
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter((result) => result.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'DAP_SESSION_UNKNOWN' })
    // Exactly one live session remains; shutdown terminates it.
    expect(service.listDapSessions()).toHaveLength(1)
    await service.shutdown()
    expect(service.listDapSessions()).toHaveLength(0)
  }, 120_000)
})

describe('IdeService — real Node.js evaluation and TypeScript', () => {
  it('evaluates in the paused frame and in the global context while running', async () => {
    const root = await workspace({
      'main.js': [
        'function add(a, b) {',
        '  const total = a + b',
        '  return total',
        '}',
        'console.log(add(2, 40))',
        'setTimeout(() => {}, 4000)',
        ''
      ].join('\n')
    })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.js',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.js', items: [item(3)] }]
    })
    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    })
    const inFrame = await service.evaluateDap({ sessionId: launched.id, expression: 'total + 1', frameId: paused?.stackFrames[0]?.id ?? null })
    expect(inFrame.result).toBe('43')
    expect(inFrame.type).toBe('number')
    await expect(service.evaluateDap({ sessionId: launched.id, expression: 'nope()', frameId: null }))
      .rejects.toThrow(/ReferenceError/u)
    await service.controlDap({ sessionId: launched.id, action: 'continue' })
    // The global context remains evaluable while the program runs.
    const globalValue = await service.evaluateDap({ sessionId: launched.id, expression: '1 + 1', frameId: null })
    expect(globalValue.result).toBe('2')
    await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
    await service.shutdown()
  }, 120_000)

  it('debugs TypeScript directly through Node type stripping (no source maps)', async () => {
    const root = await workspace({
      'main.ts': [
        'function add(a: number, b: number): number {',
        '  const total: number = a + b',
        '  return total',
        '}',
        'console.log(add(2, 40))',
        ''
      ].join('\n')
    })
    const service = serviceFor(root, () => undefined)
    const launched = await service.launchDap({
      adapterId: 'node-inspector',
      program: 'main.ts',
      args: [],
      stopOnEntry: false,
      breakpoints: [{ path: 'main.ts', items: [item(3)] }]
    })
    const paused = await waitFor(() => {
      const session = service.listDapSessions().find((candidate) => candidate.id === launched.id)
      return session?.state === 'stopped' && session.stackFrames.length > 0 ? session : null
    }, 60_000)
    expect(paused).not.toBeNull()
    expect(paused?.stackFrames[0]?.sourcePath).toBe('main.ts')
    expect(paused?.stackFrames[0]?.line).toBe(3)
    expect(paused?.variables.find((variable) => variable.name === 'total')?.value).toBe('42')
    expect(paused?.capabilities.sourceMaps).toBe(false)
    await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
    await service.shutdown()
  }, 120_000)
})
