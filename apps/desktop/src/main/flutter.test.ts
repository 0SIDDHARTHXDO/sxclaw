import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FlutterDiscoveryService,
  FlutterRunService,
  parseFlutterDevices,
  parseFlutterVersion,
  validateLoopbackVmServiceUri
} from './flutter'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
})

const DEVICES = JSON.stringify([
  {
    name: 'sdk gphone64 x86 64',
    id: 'emulator-5554',
    isSupported: true,
    targetPlatform: 'android-x64',
    emulator: true,
    sdk: 'Android 15 (API 35)',
    capabilities: { hotReload: true, hotRestart: true, screenshot: true, fastStart: true }
  },
  { name: 'Pixel 9', id: 'R58M12345', targetPlatform: 'android-arm64', emulator: false, sdk: 'Android 15', capabilities: { hotReload: true } }
])

describe('Flutter parsing', () => {
  it('reads the documented devices --machine JSON array', () => {
    const rows = parseFlutterDevices(`daemon log line\n${DEVICES}\n`)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      id: 'emulator-5554',
      emulator: true,
      targetPlatform: 'android-x64',
      hotReload: true,
      hotRestart: true,
      supported: true
    })
    expect(rows[1]).toMatchObject({ id: 'R58M12345', emulator: false, hotRestart: false })
    expect(parseFlutterDevices('not json')).toEqual([])
  })

  it('withholds non-loopback or credentialed VM-service endpoints', () => {
    expect(validateLoopbackVmServiceUri('ws://127.0.0.1:4321/ws')).toBe('ws://127.0.0.1:4321/ws')
    expect(validateLoopbackVmServiceUri('ws://localhost:4321')).not.toBeNull()
    for (const value of ['ws://0.0.0.0:4321/ws', 'ws://user:pass@127.0.0.1:4321/ws', 'http://127.0.0.1:4321/ws', 'ws://127.0.0.1:99999/ws']) {
      expect(validateLoopbackVmServiceUri(value)).toBeNull()
    }
  })

  it('parses the Flutter version banner', () => {
    expect(parseFlutterVersion('Flutter 3.24.3 • channel stable • https://github.com/flutter/flutter')).toBe('3.24.3')
    expect(parseFlutterVersion('Flutter 3.27.0-1.0.pre.2 • channel master')).toBe('3.27.0-1.0.pre.2')
    expect(parseFlutterVersion('no version')).toBeNull()
  })
})

describe('FlutterDiscoveryService', () => {
  it('returns honest missing/unavailable states without spawning anything', async () => {
    const missing = await new FlutterDiscoveryService({ flutterPath: null, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }), environment: {} }).status()
    expect(missing).toMatchObject({ available: false, devices: [], version: null })
    expect(missing.message).toContain('not installed')

    const broken = await new FlutterDiscoveryService({
      flutterPath: 'flutter.bat',
      environment: {},
      run: async (_file, args) => args[0] === '--version'
        ? { stdout: 'Flutter 3.24.3 • channel stable', stderr: '', exitCode: 0 }
        : { stdout: '', stderr: 'device discovery failed', exitCode: 2 }
    }).status()
    expect(broken).toMatchObject({ available: true, version: '3.24.3', devices: [] })
    expect(broken.message).toContain('devices --machine failed')
  })

  it('returns parsed devices when the tool answers', async () => {
    const status = await new FlutterDiscoveryService({
      flutterPath: 'flutter.bat',
      environment: {},
      run: async (_file, args) => args[0] === '--version'
        ? { stdout: 'Flutter 3.24.3 • channel stable', stderr: '', exitCode: 0 }
        : { stdout: DEVICES, stderr: '', exitCode: 0 }
    }).status()
    expect(status.devices.map((device) => device.id)).toEqual(['emulator-5554', 'R58M12345'])
    expect(status.message).toBeNull()
  })
})

const FAKE_FLUTTER = String.raw`
const readline = require('node:readline')
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n')
send([{ event: 'app.start', params: { appId: 'app-1', deviceId: 'emulator-5554', mode: 'debug' } }])
send([{ event: 'app.debugPort', params: { appId: 'app-1', port: 4321, wsUri: 'ws://127.0.0.1:4321/ws' } }])
send([{ event: 'app.started', params: { appId: 'app-1' } }])
const rl = readline.createInterface({ input: process.stdin })
rl.on('line', (line) => {
  let messages
  try { messages = JSON.parse(line) } catch { return }
  for (const message of messages) {
    if (message.method === 'app.restart') {
      send([{ id: message.id, result: { code: 0, message: message.params.fullRestart ? 'restart-ok' : 'reload-ok' } }])
    } else if (message.method === 'app.stop') {
      send([{ id: message.id, result: true }])
      setTimeout(() => process.exit(0), 20)
    }
  }
})
`

describe.skipIf(process.platform !== 'win32')('FlutterRunService against a REAL child speaking the documented frames', () => {
  it('starts, exposes the VM service URI, hot reloads, hot restarts and stops', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-flutter-'))
    roots.push(root)
    const script = join(root, 'fake-flutter.js')
    writeFileSync(script, FAKE_FLUTTER)
    const flutter = join(root, 'flutter.cmd')
    writeFileSync(flutter, `@echo off\r\nnode "${script}" %*\r\n`)
    const events: string[] = []
    const service = new FlutterRunService({
      flutterPath: flutter,
      environment: { ...process.env },
      onEvent: (state) => events.push(state.phase),
      commandTimeoutMs: 5_000
    })
    const started = await service.start({ project: root, target: 'lib/main.dart', deviceId: 'emulator-5554' })
    expect(started.phase).toBe('starting')
    const deadline = Date.now() + 5_000
    while (service.state()?.phase !== 'started' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(service.state()).toMatchObject({
      phase: 'started',
      appId: 'app-1',
      debugPort: 4321,
      wsUri: 'ws://127.0.0.1:4321/ws'
    })
    await expect(service.hotReload()).resolves.toEqual({ code: 0, message: 'reload-ok' })
    await expect(service.hotRestart()).resolves.toEqual({ code: 0, message: 'restart-ok' })
    await expect(service.start({ project: root, target: 'lib/main.dart', deviceId: 'emulator-5554' }))
      .rejects.toMatchObject({ code: 'E-FLUTTER-BUSY' })
    await service.stop()
    expect(service.state()?.phase).toBe('stopped')
    expect(events).toContain('started')
    expect(events).toContain('stopping')
    expect(events).toContain('stopped')
  }, 30_000)

  it('fails honestly when the process exits before starting', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-flutter-crash-'))
    roots.push(root)
    const script = join(root, 'crash.js')
    writeFileSync(script, "process.stderr.write('flutter exploded'); process.exit(3)\n")
    const flutter = join(root, 'flutter.cmd')
    writeFileSync(flutter, `@echo off\r\nnode "${script}" %*\r\n`)
    const service = new FlutterRunService({ flutterPath: flutter, environment: { ...process.env } })
    await service.start({ project: root, target: 'lib/main.dart', deviceId: 'emulator-5554' })
    const deadline = Date.now() + 5_000
    while (service.state()?.phase === 'starting' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(service.state()?.phase).toBe('failed')
    expect(service.state()?.error).toContain('exited')
  }, 15_000)

  it('refuses hot reload before an appId exists and refuses to start without Flutter', async () => {
    const service = new FlutterRunService({ flutterPath: null, environment: {} })
    await expect(service.start({ project: 'x', target: 'lib/main.dart', deviceId: 'emulator-5554' }))
      .rejects.toMatchObject({ code: 'E-FLUTTER-MISSING' })
    const noApp = new FlutterRunService({ flutterPath: 'flutter.cmd', environment: {} })
    await expect(noApp.hotReload()).rejects.toMatchObject({ code: 'E-FLUTTER-NOT-STARTED' })
  })
})

describe('Flutter run exit ownership', () => {
  it('retains ownership until exit is observed and ignores callbacks from an old run', async () => {
    const handles: { output: (chunk: string) => void; exit: (code: number | null) => void }[] = []
    const service = new FlutterRunService({
      flutterPath: 'fixture', environment: {}, stopTimeoutMs: 25,
      killTree: async () => {},
      spawn: () => {
        const callbacks = { output: (_chunk: string) => {}, exit: (_code: number | null) => {} }; handles.push(callbacks)
        return { pid: 999999, onStdout: listener => { callbacks.output = listener }, onStderr: () => {}, onExit: listener => { callbacks.exit = listener }, write: () => {} }
      }
    })
    const input = { project: 'fixture', target: 'lib/main.dart', deviceId: 'windows' }
    await service.start(input)
    await expect(service.stop()).rejects.toMatchObject({ code: 'E-FLUTTER-STOP-UNCONFIRMED' })
    expect(service.state()?.phase).toBe('stopping')
    await expect(service.start(input)).rejects.toMatchObject({ code: 'E-FLUTTER-BUSY' })
    handles[0]!.exit(0); await service.stop()
    await service.start(input)
    handles[0]!.output('[{"event":"app.started","params":{"appId":"old"}}]\n'); handles[0]!.exit(3)
    expect(service.state()).toMatchObject({ phase: 'starting', appId: null })
    handles[1]!.exit(0)
    await service.shutdown()
  })
})
