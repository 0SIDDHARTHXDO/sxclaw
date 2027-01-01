/**
 * Protocol/OS fakes only. Structural PE/ELF/Mach-O headers below contain no
 * executable instructions. No real adapter, compiler, or native target is run.
 */
import { EventEmitter } from 'node:events'
import { PassThrough, Writable } from 'node:stream'
import { chmodSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }))
vi.mock('node:child_process', async (importOriginal) => ({ ...await importOriginal<typeof import('node:child_process')>(), spawn: spawnMock }))

type Request = { seq: number; command: string; arguments: Record<string, unknown> }
class ProtocolChild extends EventEmitter {
  readonly pid: number
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly stdin: Writable
  readonly requests: Request[] = []
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  readonly unref = vi.fn(() => this)
  readonly kill = vi.fn((_signal?: NodeJS.Signals) => { if (!this.resistKill) this.finish(null, 'SIGKILL'); return true })
  ended = false
  resistKill = false
  constructor(readonly onRequest: (request: Request, child: ProtocolChild) => void = () => undefined, exitOnEnd = true) {
    super()
    this.pid = 50000 + fakeChildren.length
    fakeChildren.push(this)
    this.stdin = new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        const text = chunk.toString('utf8')
        const request = JSON.parse(text.slice(text.indexOf('\r\n\r\n') + 4)) as Request
        this.requests.push(request)
        this.onRequest(request, this)
        done()
      },
      final: (done) => { done(); if (exitOnEnd) queueMicrotask(() => this.finish(0)) }
    })
  }
  respond(request: Request, body: unknown = { supportsConfigurationDoneRequest: true }, success = true): void {
    const payload = Buffer.from(JSON.stringify({ seq: 10, type: 'response', command: request.command, request_seq: request.seq, success, body, message: success ? undefined : 'PRIVATE_CREDENTIAL failure' }))
    this.stdout.write(Buffer.concat([Buffer.from(`Content-Length: ${payload.length}\r\n\r\n`), payload]))
  }
  finish(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.ended) return
    this.ended = true; this.exitCode = code; this.signalCode = signal
    this.stdout.end(); this.stderr.end()
    this.emit('exit', code, signal)
    this.emit('close', code, signal)
  }
}
let fakeChildren: ProtocolChild[] = []
let root: string
let probe: typeof import('./native-adapter-probe')
let selections: typeof import('./toolchain-selections')
let spawnBehavior: (file: string, args: readonly string[], options: SpawnOptions) => ProtocolChild
const nativeCalls = () => spawnMock.mock.calls.filter(([file]) => basename(String(file)).toLowerCase() !== 'taskkill.exe')
const identity = (text: string, code = 0): ProtocolChild => {
  const child = new ProtocolChild()
  queueMicrotask(() => { child.stdout.write(text); child.finish(code) })
  return child
}
const dap = (configure?: (request: Request, child: ProtocolChild) => void, exitOnEnd = true): ProtocolChild =>
  new ProtocolChild(configure ?? ((request, child) => child.respond(request)), exitOnEnd)
const extension = process.platform === 'win32' ? '.exe' : ''

function binary(name = 'lldb-dap', arch = process.arch, format: 'pe' | 'elf' | 'macho' = process.platform === 'win32' ? 'pe' : process.platform === 'darwin' ? 'macho' : 'elf'): string {
  const header = Buffer.alloc(512)
  if (format === 'pe') {
    header.write('MZ'); header.writeUInt32LE(128, 0x3c); header.write('PE\0\0', 128)
    header.writeUInt16LE(arch === 'arm64' ? 0xaa64 : arch === 'ia32' ? 0x14c : 0x8664, 132)
    header.writeUInt16LE(arch === 'ia32' ? 224 : 240, 148)
    header.writeUInt16LE(2, 150); header.writeUInt16LE(arch === 'ia32' ? 0x10b : 0x20b, 152)
  } else if (format === 'elf') {
    header.set([0x7f, 0x45, 0x4c, 0x46, arch === 'ia32' ? 1 : 2, 1, 1])
    header.writeUInt16LE(2, 16); header.writeUInt16LE(arch === 'arm64' ? 183 : arch === 'ia32' ? 3 : 62, 18)
    header.writeUInt32LE(4096, 24)
  } else {
    header.writeUInt32LE(arch === 'ia32' ? 0xfeedface : 0xfeedfacf, 0)
    header.writeUInt32LE(arch === 'arm64' ? 0x0100000c : arch === 'ia32' ? 7 : 0x01000007, 4)
    header.writeUInt32LE(2, 12)
  }
  const path = join(root, `${name}${extension}`)
  writeFileSync(path, header)
  if (process.platform !== 'win32') chmodSync(path, 0o755)
  return path
}

beforeEach(async () => {
  vi.resetModules()
  fakeChildren = []
  root = mkdtempSync(join(tmpdir(), 'sxclaw-protocol-fake-'))
  spawnBehavior = (file, args) => args[0] === '--version'
    ? identity(basename(file).startsWith('gdb') ? 'GNU gdb (GDB) 14.2\n' : basename(file).startsWith('clangd') ? 'clangd version 18.1.8\n' : 'lldb-dap version 18.1.8\n')
    : dap()
  spawnMock.mockReset().mockImplementation((file: string, args: readonly string[], options: SpawnOptions) => {
    if (basename(file).toLowerCase() === 'taskkill.exe') {
      const child = new ProtocolChild()
      queueMicrotask(() => {
        const target = fakeChildren.find((candidate) => candidate.pid === Number(args[1]))
        if (target !== undefined && !target.resistKill) target.finish(null, 'SIGKILL')
        child.finish(0)
      })
      return child as unknown as ChildProcess
    }
    return spawnBehavior(file, args, options) as unknown as ChildProcess
  })
  vi.spyOn(process, 'kill').mockImplementation((pid) => {
    const child = fakeChildren.find((candidate) => candidate.pid === Math.abs(pid))
    if (child !== undefined && !child.resistKill) child.finish(null, 'SIGKILL')
    return true
  })
  probe = await import('./native-adapter-probe')
  selections = await import('./toolchain-selections')
})
afterEach(() => {
  for (const child of fakeChildren) child.finish(0)
  vi.useRealTimers(); vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

describe('native binary inspection (structural fixtures, no execution)', () => {
  it.each(['missing', 'relative', 'directory', 'nul'] as const)('returns an invalid-path result, not an exception, for %s', async (kind) => {
    const path = kind === 'missing' ? join(root, 'missing.exe') : kind === 'relative' ? 'lldb-dap' : kind === 'directory' ? root : `${root}\0secret`
    await expect(probe.probeNativeAdapter('lldb-dap', path, {})).resolves.toMatchObject({ path, identityValid: false, transportVerified: false, code: 'E-NATIVE-ADAPTER-INVALID' })
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it.each(['', '#!/bin/sh\nprintf lldb-dap', 'MZ'])('rejects non-native/truncated files %j before spawning', async (contents) => {
    const path = join(root, `lldb-dap${extension}`)
    writeFileSync(path, contents)
    if (process.platform !== 'win32') chmodSync(path, 0o755)
    expect((await probe.probeNativeAdapter('lldb-dap', path, {})).code).toBe('E-NATIVE-ADAPTER-INVALID')
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it('rejects a foreign architecture or operating-system image', async () => {
    const foreignArch = binary('foreign', process.arch === 'arm64' ? 'x64' : 'arm64')
    const foreignOs = binary('foreign-os', process.arch, process.platform === 'win32' ? 'elf' : 'pe')
    for (const path of [foreignArch, foreignOs]) expect((await probe.probeNativeAdapter('lldb-dap', path, {})).code).toBe('E-NATIVE-ADAPTER-INVALID')
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it.each(['pe', 'elf', 'macho'] as const)('reads %s architecture with bounded headers and preserves the selection export', (format) => {
    for (const [arch, expected] of [['x64', 'x64'], ['ia32', 'x86'], ['arm64', 'arm64']] as const) {
      const path = binary(`${format}-${arch}`, arch, format)
      expect(probe.binaryArchitecture(path)).toBe(expected)
      expect(selections.binaryArchitecture(path)).toBe(expected)
    }
  })
  it('rejects libraries as executable adapters', async () => {
    const path = binary()
    const data = Buffer.alloc(512)
    if (process.platform === 'win32') {
      data.write('MZ'); data.writeUInt32LE(128, 0x3c); data.write('PE\0\0', 128)
      data.writeUInt16LE(0x8664, 132); data.writeUInt16LE(240, 148); data.writeUInt16LE(0x2002, 150); data.writeUInt16LE(0x20b, 152)
    } else if (process.platform === 'darwin') {
      data.writeUInt32LE(0xfeedfacf, 0); data.writeUInt32LE(0x01000007, 4); data.writeUInt32LE(6, 12)
    } else {
      data.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); data.writeUInt16LE(3, 16); data.writeUInt16LE(62, 18)
    }
    writeFileSync(path, data)
    expect(probe.nativeExecutableArchitecture(path)).toBeNull()
    expect((await probe.probeNativeAdapter('lldb-dap', path, {})).code).toBe('E-NATIVE-ADAPTER-INVALID')
    expect(spawnMock).not.toHaveBeenCalled()
  })
})

describe('initialize-only adapter probe (protocol fakes, not native runtime acceptance)', () => {
  it('uses LLDB stdio/no argv and explicit fixed no-init extensions; sends only initialize', async () => {
    const path = binary()
    const result = await probe.probeNativeAdapter('lldb-dap', path, { PATH: 'safe-path', API_PASSWORD: 'hidden', OPENAI_API_KEY: 'hidden-provider' })
    expect(result).toMatchObject({ adapterId: 'lldb-dap', identityValid: true, version: '18.1.8', transport: 'stdio', transportVerified: true, supportsConfigurationDone: true, code: null })
    expect(result.note).toContain('No target was launched')
    expect(nativeCalls().map(([, args]) => args)).toEqual([['--version'], []])
    expect(fakeChildren.flatMap((child) => child.requests.map((request) => request.command))).toEqual(['initialize'])
    expect(fakeChildren[1]?.requests[0]?.arguments).toMatchObject({ sourceInitFile: false, '$__lldb_sourceInitFile': false })
    expect(nativeCalls()[0]?.[2]).toMatchObject({ shell: false, windowsHide: true, detached: process.platform !== 'win32' })
    expect(JSON.stringify(nativeCalls().map((call) => call[2]))).not.toContain('hidden')
    expect(fakeChildren.every((child) => child.ended && child.stdin.destroyed && child.stdout.destroyed && child.stderr.destroyed)).toBe(true)
  })
  it('recognizes a multi-line LLVM banner and still verifies the DAP transport', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version'
      ? identity('lldb-dap: LLVM (http://llvm.org/):\r\n  LLVM version 23.1.7\r\n  Optimized build.')
      : dap()
    const result = await probe.probeNativeAdapter('lldb-dap', binary(), {})
    expect(result).toMatchObject({ identityValid: true, version: '23.1.7', transportVerified: true })
    expect(nativeCalls().map(([, args]) => args)).toEqual([['--version'], []])
  })
  it('accepts LLDB 18 help identity when --version is unsupported, keeping version null', async () => {
    const path = binary()
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('unknown argument --version PRIVATE_CREDENTIAL', 1)
      : args[0] === '--help' ? identity('OVERVIEW: LLDB DAP\nUSAGE: lldb-dap [options]\nExample documentation 18.1.8') : dap()
    const result = await probe.probeNativeAdapter('lldb-dap', path, {})
    expect(result).toMatchObject({ identityValid: true, version: null, transportVerified: true })
    expect(result.note).toContain('version remains unverified')
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CREDENTIAL')
    expect(nativeCalls().map(([, args]) => args)).toEqual([['--version'], ['--help'], []])
  })
  it('does not accept a generic DAP help banner as LLDB identity', async () => {
    spawnBehavior = (_file, args) => identity(args[0] === '--version' ? 'unrelated 18.1.8' : 'Usage: random debug adapter DAP')
    expect((await probe.probeNativeAdapter('lldb-dap', binary(), {})).code).toBe('E-NATIVE-ADAPTER-IDENTITY')
    expect(fakeChildren.flatMap((child) => child.requests)).toEqual([])
  })
  it('requires actual initialize response for GDB, with exact no-init stdio arguments', async () => {
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result).toMatchObject({ identityValid: true, version: '14.2', transportVerified: true, code: null })
    expect(nativeCalls().map(([, args]) => args)).toEqual([['--version'], ['--interpreter=dap', '-nx', '-nh', '--quiet']])
    expect(fakeChildren[1]?.requests[0]?.arguments).not.toHaveProperty('sourceInitFile')
    expect(fakeChildren.flatMap((child) => child.requests.map((request) => request.command))).toEqual(['initialize'])
  })
  it('rejects GDB older than 14 before any DAP request', async () => {
    spawnBehavior = () => identity('GNU gdb (GDB) 13.2')
    expect(await probe.probeNativeAdapter('gdb', binary('gdb'), {})).toMatchObject({ identityValid: true, version: '13.2', transportVerified: false, code: 'E-NATIVE-ADAPTER-VERSION' })
    expect(nativeCalls()).toHaveLength(1)
  })
  it('does not confuse GDB 14 identity with a working Python/DAP interpreter', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : identity('Interpreter dap unavailable PRIVATE_CREDENTIAL', 1)
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result).toMatchObject({ identityValid: true, version: '14.2', transportVerified: false, code: 'E-NATIVE-TRANSPORT-UNSUPPORTED' })
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CREDENTIAL')
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
  })
  it('contains negative protocol responses without exposing adapter diagnostics', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap((request, child) => child.respond(request, {}, false))
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result.transportVerified).toBe(false)
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CREDENTIAL')
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
  })
  it.each(['identity', 'initialize'] as const)('contains synchronous spawn failures at %s', async (stage) => {
    spawnBehavior = (_file, args) => {
      if (stage === 'identity' || args[0] !== '--version') throw new Error('PRIVATE_CREDENTIAL spawn')
      return identity('GNU gdb (GDB) 14.2')
    }
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result.transportVerified).toBe(false)
    expect(JSON.stringify(result)).not.toContain('PRIVATE_CREDENTIAL')
  })
  it('bounds identity hangs and cleans a child that ignores EOF', async () => {
    vi.useFakeTimers()
    spawnBehavior = () => new ProtocolChild(() => undefined, false)
    const path = binary('gdb')
    const work = probe.probeNativeAdapter('gdb', path, {})
    await vi.advanceTimersByTimeAsync(5_500)
    expect((await work).code).toBe('E-NATIVE-PROBE-TIMEOUT')
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap()
    const retry = probe.probeNativeAdapter('gdb', path, {})
    await vi.advanceTimersByTimeAsync(100)
    expect((await retry).transportVerified).toBe(true)
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('bounds initialize hangs, never waits for initialized, and kills the owned tree', async () => {
    vi.useFakeTimers()
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap(() => undefined, false)
    const work = probe.probeNativeAdapter('gdb', binary('gdb'), {})
    await vi.advanceTimersByTimeAsync(6_500)
    expect((await work).code).toBe('E-NATIVE-TRANSPORT-UNSUPPORTED')
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
    expect(fakeChildren.flatMap((child) => child.requests.map((request) => request.command))).toEqual(['initialize'])
    expect(vi.getTimerCount()).toBe(0)
  })
  it('bounds identity output rather than retaining an unlimited banner', async () => {
    spawnBehavior = () => identity(`GNU gdb (GDB) 14.2\n${'x'.repeat(40_000)}`)
    expect((await probe.probeNativeAdapter('gdb', binary('gdb'), {})).code).toBe('E-NATIVE-ADAPTER-IDENTITY')
    expect(nativeCalls()).toHaveLength(1)
  })
  it.each(['malformed', 'oversized'] as const)('refuses %s DAP output and closes pipes', async (kind) => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2')
      : dap((_request, child) => { child.stdout.write(kind === 'malformed' ? 'Content-Length: wrong\r\n\r\n' : Buffer.alloc(1024 * 1024 + 1, 65)) })
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result.transportVerified).toBe(false)
    expect(fakeChildren.every((child) => child.ended && child.stdin.destroyed)).toBe(true)
  })
  it('drains a final byte-framed initialize response after exit and before close', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap((request, child) => {
      child.exitCode = 0
      child.emit('exit', 0, null)
      const payload = Buffer.from(JSON.stringify({ seq: 10, type: 'response', command: 'initialize', request_seq: request.seq, success: true, body: { supportsConfigurationDoneRequest: true, description: '项目' } }))
      const frame = Buffer.concat([Buffer.from(`Content-Length: ${payload.length}\r\n\r\n`), payload])
      const split = frame.indexOf(Buffer.from('项目')) + 1
      child.stdout.write(frame.subarray(0, split)); child.stdout.write(frame.subarray(split))
      child.finish(0)
    })
    const result = await probe.probeNativeAdapter('gdb', binary('gdb'), {})
    expect(result).toMatchObject({ transportVerified: true, supportsConfigurationDone: true, code: null })
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
  })
  it.each(['exitCode', 'signalCode'] as const)('does not kill an exited parent with held pipes (%s)', async (exitField) => {
    vi.useFakeTimers()
    let adapter: ProtocolChild | undefined
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : (adapter = dap((request, child) => {
      child.respond(request)
      if (exitField === 'exitCode') child.exitCode = 0
      else child.signalCode = 'SIGTERM'
      child.emit('exit', child.exitCode, child.signalCode)
      // A simulated descendant keeps pipes open; close never arrives.
    }, false))
    const work = probe.probeNativeAdapter('gdb', binary('gdb'), {})
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await work).toMatchObject({ code: 'E-NATIVE-PROBE-CLEANUP', transportVerified: false })
    expect(adapter?.kill).not.toHaveBeenCalled()
    expect(process.kill).not.toHaveBeenCalled()
    expect(spawnMock.mock.calls.every(([file]) => basename(String(file)).toLowerCase() !== 'taskkill.exe')).toBe(true)
    expect(adapter?.stdin.destroyed && adapter.stdout.destroyed && adapter.stderr.destroyed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('fails closed when child exit cannot be confirmed, even after tree cleanup', async () => {
    vi.useFakeTimers()
    spawnBehavior = (_file, args) => {
      if (args[0] === '--version') return identity('GNU gdb (GDB) 14.2')
      const child = dap(undefined, false); child.resistKill = true; return child
    }
    const work = probe.probeNativeAdapter('gdb', binary('gdb'), {})
    await vi.advanceTimersByTimeAsync(4_500)
    expect(await work).toMatchObject({ code: 'E-NATIVE-PROBE-CLEANUP', transportVerified: false, supportsConfigurationDone: false })
    const child = fakeChildren.find((entry) => entry.resistKill)!
    expect(child.stdin.destroyed && child.stdout.destroyed && child.stderr.destroyed).toBe(true)
    expect(child.unref).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('probe cache and admission bounds (fake processes)', () => {
  it('uses canonical paths and safe environment identity, ignoring withheld credentials', async () => {
    const path = binary('gdb')
    const env = { PATH: 'approved-path', PYTHONHOME: 'python-home', OPENAI_API_KEY: 'secret-one', DATABASE_PASSWORD: 'secret-two', LD_PRELOAD: 'untrusted-hook' }
    const first = await probe.probeNativeAdapter('gdb', path, env)
    const alias = `${root}/./${basename(path)}`
    await probe.probeNativeAdapter('gdb', alias, { ...env, OPENAI_API_KEY: 'different-secret', DATABASE_PASSWORD: 'another-secret' })
    expect(nativeCalls()).toHaveLength(2)
    expect(JSON.stringify(nativeCalls().map((entry) => entry[2]))).not.toMatch(/secret|untrusted-hook/u)
    expect(JSON.stringify(first)).not.toContain('approved-path')
    await probe.probeNativeAdapter('gdb', path, { ...env, PATH: 'new-path' })
    expect(nativeCalls()).toHaveLength(4)
    await probe.probeNativeAdapter('gdb', path, { ...env, PYTHONHOME: 'new-home' })
    expect(nativeCalls()).toHaveLength(6)
  })
  it('invalidates on binary stat change, explicit refresh, and TTL expiry', async () => {
    const path = binary('gdb')
    await probe.probeNativeAdapter('gdb', path, {})
    const future = new Date(Date.now() + 1000); utimesSync(path, future, future)
    await probe.probeNativeAdapter('gdb', path, {})
    await probe.probeNativeAdapter('gdb', path, {}, true)
    expect(nativeCalls()).toHaveLength(6)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    await probe.probeNativeAdapter('gdb', path, {})
    expect(nativeCalls()).toHaveLength(8)
  })
  it('refuses a binary replaced during an in-flight initialize', async () => {
    const path = binary('gdb')
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap((request, child) => {
      const future = new Date(Date.now() + 2000); utimesSync(path, future, future)
      child.respond(request)
    })
    expect(await probe.probeNativeAdapter('gdb', path, {})).toMatchObject({ identityValid: false, transportVerified: false, code: 'E-NATIVE-ADAPTER-INVALID' })
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
  })
  it('does not let a caller mutate a cached result', async () => {
    const path = binary('gdb')
    const first = await probe.probeNativeAdapter('gdb', path, {})
    ;(first as { note: string }).note = 'caller mutation'
    expect((await probe.probeNativeAdapter('gdb', path, {})).note).not.toBe('caller mutation')
  })
  it('coalesces identical in-flight work, including forced refreshes', async () => {
    let adapter: ProtocolChild | undefined
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : (adapter = dap(() => undefined))
    const path = binary('gdb')
    const first = probe.probeNativeAdapter('gdb', path, {})
    const second = probe.probeNativeAdapter('gdb', path, {}, true)
    await vi.waitFor(() => expect(adapter?.requests).toHaveLength(1))
    adapter!.respond(adapter!.requests[0]!)
    expect((await Promise.all([first, second])).every((result) => result.transportVerified)).toBe(true)
    expect(nativeCalls()).toHaveLength(2)
  })
  it('admits two distinct probes and returns busy instead of queueing more children', async () => {
    const adapters: ProtocolChild[] = []
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : (() => { const child = dap(() => undefined); adapters.push(child); return child })()
    const first = probe.probeNativeAdapter('gdb', binary('gdb-one'), {})
    const second = probe.probeNativeAdapter('gdb', binary('gdb-two'), {})
    const third = await probe.probeNativeAdapter('gdb', binary('gdb-three'), {})
    expect(third.code).toBe('E-NATIVE-PROBE-BUSY')
    await vi.waitFor(() => expect(adapters).toHaveLength(2))
    for (const child of adapters) child.respond(child.requests[0]!)
    expect((await Promise.all([first, second])).every((result) => result.transportVerified)).toBe(true)
    expect(nativeCalls()).toHaveLength(4)
  })
  it('keeps at most 32 completed cache entries', async () => {
    const paths = Array.from({ length: 33 }, (_, index) => binary(`gdb-${index}`))
    for (const path of paths) await probe.probeNativeAdapter('gdb', path, {})
    expect(nativeCalls()).toHaveLength(66)
    await probe.probeNativeAdapter('gdb', paths[32]!, {})
    expect(nativeCalls()).toHaveLength(66)
    await probe.probeNativeAdapter('gdb', paths[0]!, {})
    expect(nativeCalls()).toHaveLength(68)
  })
})

describe('selected optional native tools (protocol fakes, not real installations)', () => {
  it('validates an LLDB help-only identity and transport without fabricating a version', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('unknown --version', 1) : args[0] === '--help' ? identity('USAGE: lldb-dap [options]') : dap()
    const selected = await selections.validateInstallation('lldb-dap', binary(), { PRIVATE_TOKEN: 'hidden' })
    expect(selected).toMatchObject({ role: 'lldb-dap', version: null, state: 'validated' })
    expect(selected.details.join(' ')).toContain('acceptance remains unverified')
    expect(JSON.stringify(selected)).not.toContain('hidden')
  })
  it('refuses selected GDB when its version is new but DAP initialization fails', async () => {
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap((request, child) => child.respond(request, {}, false))
    await expect(selections.validateInstallation('gdb', binary('gdb'), {})).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
  })
  it('validates clangd identity only and explicitly leaves LSP acceptance unverified', async () => {
    const selected = await selections.validateInstallation('clangd', binary('clangd'), {})
    expect(selected).toMatchObject({ role: 'clangd', version: '18.1.8', state: 'validated' })
    expect(selected.details.join(' ')).toContain('LSP initialize, diagnostics and compile-command acceptance remain unverified')
    expect(nativeCalls().map(([, args]) => args)).toEqual([['--version']])
  })
  it('rejects scripts masquerading as selected clangd before spawning', async () => {
    const path = binary('clangd'); writeFileSync(path, '#!/bin/sh\nprintf clangd version 18.1.8')
    await expect(selections.validateInstallation('clangd', path, {})).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it('rejects another tool identifying itself as clang, not clangd', async () => {
    spawnBehavior = () => identity('clang version 18.1.8\nPRIVATE_CREDENTIAL')
    await expect(selections.validateInstallation('clangd', binary('clangd'), {})).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
  })
  it('bounds a selected clangd that never exits', async () => {
    vi.useFakeTimers()
    spawnBehavior = () => new ProtocolChild(() => undefined, false)
    const work = selections.validateInstallation('clangd', binary('clangd'), {}).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(5_500)
    expect(await work).toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
    expect(fakeChildren.every((child) => child.ended)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('leaves saved selections untouched when native transport validation fails', async () => {
    const store = { get: () => undefined, set: vi.fn() }
    spawnBehavior = (_file, args) => args[0] === '--version' ? identity('GNU gdb (GDB) 14.2') : dap((request, child) => child.respond(request, {}, false))
    const service = new selections.ToolchainSelections(store, {})
    await expect(service.select('gdb', 'user', null, binary('gdb'))).rejects.toMatchObject({ code: 'E-TOOLCHAIN-PATH' })
    expect(store.set).not.toHaveBeenCalled()
  })
})
