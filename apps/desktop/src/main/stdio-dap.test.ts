/**
 * DAP over a real child process's stdio (the GDB 14+ transport).
 *
 * The child below is a scripted adapter, NOT a debugger: this test proves the
 * transport, Content-Length framing, request correlation, events and cleanup
 * over real OS pipes. It does not claim any language debugging support.
 */

import { ChildProcess, spawn } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DapClient } from '@openassist/computer-use'
import { stdioDapTransport } from './stdio-dap'

const roots: string[] = []
const children: import('node:child_process').ChildProcess[] = []

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const child of children.splice(0)) {
    if (child.exitCode === null) child.kill()
  }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

const ADAPTER = `
let buffer = ''
const send = (message) => {
  const body = JSON.stringify(message)
  process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
}
const handle = (request) => {
  if (request.type !== 'request') return
  const reply = (body) => send({ type: 'response', request_seq: request.seq, success: true, command: request.command, body })
  const args = request.arguments ?? {}
  switch (request.command) {
    case 'initialize':
      reply({ supportsConfigurationDoneRequest: true, supportsConditionalBreakpoints: true })
      return
    case 'launch':
      reply({})
      setTimeout(() => send({ type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1 } }), 10)
      return
    case 'setBreakpoints':
      reply({ breakpoints: (args.breakpoints ?? []).map((bp, index) => ({ id: index + 1, verified: true, line: bp.line })) })
      return
    case 'threads':
      reply({ threads: [{ id: 1, name: 'main' }] })
      return
    case 'stackTrace':
      reply({ stackFrames: [{ id: 1, name: 'main', line: 3, column: 1, source: { path: '/work/main.cpp' } }] })
      return
    case 'scopes':
      reply({ scopes: [{ name: 'Locals', variablesReference: 5 }] })
      return
    case 'variables':
      reply({ variables: [{ name: 'total', value: '42', variablesReference: 0 }] })
      return
    case 'disconnect':
      reply({})
      setTimeout(() => process.exit(0), 10)
      return
    default:
      reply({})
  }
}
process.stdin.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  for (;;) {
    const headerEnd = buffer.indexOf('\\r\\n\\r\\n')
    if (headerEnd === -1) return
    const match = /content-length:\\s*(\\d+)/i.exec(buffer.slice(0, headerEnd))
    if (match === null) return
    const length = Number(match[1])
    const start = headerEnd + 4
    if (buffer.length < start + length) return
    const body = buffer.slice(start, start + length)
    buffer = buffer.slice(start + length)
    handle(JSON.parse(body))
  }
})
`

describe('stdioDapTransport', () => {
  it('exchanges real DAP frames with a child process, then shuts it down', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-stdio-dap-'))
    roots.push(root)
    const script = join(root, 'adapter.mjs')
    await writeFile(script, ADAPTER, 'utf8')
    const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    children.push(child)

    const client = new DapClient(stdioDapTransport(child))
    const capabilities = await client.initialize('gdb')
    expect(capabilities.supportsConfigurationDoneRequest).toBe(true)
    expect(capabilities.supportsConditionalBreakpoints).toBe(true)

    await client.launch({ program: '/work/app', args: [], cwd: '/work', stopOnEntry: false, stopAtBeginningOfMainSubprogram: false })
    const stopped = await client.waitForStop()
    expect(stopped).toEqual({ reason: 'breakpoint', threadId: 1 })

    const breakpoints = await client.setBreakpoints('/work/main.cpp', [{ line: 3, condition: null, logMessage: null }])
    expect(breakpoints).toEqual([{ id: 1, verified: true, line: 3, message: null }])
    expect(await client.threads()).toEqual([{ id: 1, name: 'main' }])
    expect(await client.stackTrace(1)).toEqual([{ id: 1, name: 'main', line: 3, column: 1, sourcePath: '/work/main.cpp' }])
    expect(await client.scopes(1)).toEqual([{ name: 'Locals', variablesReference: 5 }])
    expect(await client.variables(5)).toEqual([{ name: 'total', value: '42', variablesReference: 0 }])

    await client.disconnect({ terminateDebuggee: true })
    const exited = await new Promise<boolean>((resolve) => {
      if (child.exitCode !== null) { resolve(true); return }
      const timer = setTimeout(() => resolve(false), 5_000)
      child.once('exit', () => { clearTimeout(timer); resolve(true) })
    })
    expect(exited).toBe(true)
  }, 30_000)

  it('signals close and rejects pending requests when the child dies', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-stdio-dap-dead-'))
    roots.push(root)
    const script = join(root, 'dead.mjs')
    await writeFile(script, 'process.exit(1)\n', 'utf8')
    const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    children.push(child)
    const client = new DapClient(stdioDapTransport(child))
    await expect(client.initialize('gdb')).rejects.toThrow(/closed unexpectedly|not connected/u)
    expect(client.closed).toBe(true)
  }, 20_000)
})

function localChild(): { child: ChildProcess; stdin: PassThrough; stdout: PassThrough } {
  // An unspawned ChildProcess with in-memory pipes gives deterministic close/
  // drain ordering. These tests do not claim native-debugger acceptance.
  const child = new ChildProcess()
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  child.stdin = stdin
  child.stdout = stdout
  return { child, stdin, stdout }
}

describe('stdioDapTransport deterministic byte and teardown regressions', () => {
  it('preserves split multibyte stdout bytes through a DapClient', async () => {
    const { child, stdout } = localChild()
    const transport = stdioDapTransport(child)
    const client = new DapClient(transport)
    const received: unknown[] = []
    client.onEvent((name, body) => { if (name === 'output') received.push(body) })
    const body = JSON.stringify({ type: 'event', event: 'output', body: { output: 'café 中 🧪' } })
    const bytes = Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    for (let index = 0; index < bytes.length; index++) stdout.write(bytes.subarray(index, index + 1))
    expect(received).toEqual([{ output: 'café 中 🧪' }])
    child.emit('close', 0, null)
    await client.dispose()
  })

  it('drains a final response after child exit before signaling close', async () => {
    const { child, stdout } = localChild()
    const transport = stdioDapTransport(child)
    const client = new DapClient(transport)
    const closed = vi.fn()
    client.onEvent((name) => { if (name === 'closed') closed() })
    const pending = client.threads()
    Object.defineProperty(child, 'exitCode', { value: 0 })
    child.emit('exit', 0, null)
    expect(client.closed).toBe(false)
    const body = JSON.stringify({ type: 'response', request_seq: 1, success: true, body: { threads: [{ id: 1, name: 'last' }] } })
    stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    expect(await pending).toEqual([{ id: 1, name: 'last' }])
    child.emit('close', 0, null)
    child.emit('close', 0, null)
    expect(closed).toHaveBeenCalledTimes(1)
    expect(() => transport.send('late')).toThrow('not connected')
    await client.dispose()
  })

  it('shares bounded disposal, signals only the owned live child once and cleans timers', async () => {
    vi.useFakeTimers()
    const { child, stdin, stdout } = localChild()
    const kill = vi.spyOn(child, 'kill').mockReturnValue(true)
    const transport = stdioDapTransport(child)
    const close = vi.fn()
    transport.onClose(close)
    const disposal = transport.dispose()
    expect(transport.dispose()).toBe(disposal)
    expect(stdin.writableEnded).toBe(true)
    expect(() => transport.send('late')).toThrow('not connected')
    await vi.advanceTimersByTimeAsync(1499)
    expect(kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(kill).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(250)
    await disposal
    expect(close).toHaveBeenCalledTimes(1)
    expect(stdin.destroyed).toBe(true)
    expect(stdout.destroyed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    child.emit('close', 0, null)
    expect(close).toHaveBeenCalledTimes(1)
    await transport.dispose()
    expect(kill).toHaveBeenCalledTimes(1)
  })

  it('cancels disposal timers when close arrives during the grace period', async () => {
    vi.useFakeTimers()
    const { child } = localChild()
    const kill = vi.spyOn(child, 'kill').mockReturnValue(true)
    const transport = stdioDapTransport(child)
    const disposal = transport.dispose()
    await vi.advanceTimersByTimeAsync(100)
    Object.defineProperty(child, 'exitCode', { value: 0 })
    child.emit('close', 0, null)
    await disposal
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(kill).not.toHaveBeenCalled()
  })

  it.each(['exited', 'signaled', 'already killed'])('never signals a child handle that is %s', async (state) => {
    vi.useFakeTimers()
    const { child } = localChild()
    if (state === 'exited') Object.defineProperty(child, 'exitCode', { value: 0 })
    if (state === 'signaled') Object.defineProperty(child, 'signalCode', { value: 'SIGTERM' })
    if (state === 'already killed') Object.defineProperty(child, 'killed', { value: true })
    const kill = vi.spyOn(child, 'kill').mockReturnValue(true)
    const transport = stdioDapTransport(child)
    const disposal = transport.dispose()
    await vi.advanceTimersByTimeAsync(1750)
    await disposal
    expect(kill).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still completes bounded disposal if stdin.end and child.kill throw', async () => {
    vi.useFakeTimers()
    const { child, stdin } = localChild()
    vi.spyOn(stdin, 'end').mockImplementation(() => { throw new Error('broken pipe') })
    const kill = vi.spyOn(child, 'kill').mockImplementation(() => { throw new Error('OS refused') })
    const transport = stdioDapTransport(child)
    const disposal = transport.dispose()
    await vi.advanceTimersByTimeAsync(1750)
    await disposal
    expect(kill).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still tears down a live child after stdout errors close the protocol', async () => {
    vi.useFakeTimers()
    const { child, stdout } = localChild()
    const kill = vi.spyOn(child, 'kill').mockReturnValue(true)
    const transport = stdioDapTransport(child)
    const closed = vi.fn()
    transport.onClose(closed)
    stdout.emit('error', new Error('unreadable pipe'))
    expect(closed).toHaveBeenCalledTimes(1)
    const disposal = transport.dispose()
    await vi.advanceTimersByTimeAsync(1750)
    await disposal
    expect(kill).toHaveBeenCalledTimes(1)
    expect(closed).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('treats pipe errors as unavailable sends without losing pending stdout before close', async () => {
    const { child, stdin, stdout } = localChild()
    const transport = stdioDapTransport(child)
    const received: (string | Buffer)[] = []
    const closed = vi.fn()
    transport.onData((chunk) => received.push(chunk))
    transport.onClose(closed)
    expect(() => stdin.emit('error', new Error('EPIPE'))).not.toThrow()
    expect(() => transport.send('request')).toThrow('not connected')
    stdout.write(Buffer.from('last bytes'))
    expect(received).toEqual([Buffer.from('last bytes')])
    expect(closed).not.toHaveBeenCalled()
    child.emit('close', 1, null)
    expect(closed).toHaveBeenCalledTimes(1)
    await transport.dispose()
  })
})
