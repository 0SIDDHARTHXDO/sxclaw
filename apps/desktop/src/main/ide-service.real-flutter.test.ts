import { join, resolve } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync, spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { IdeService } from './ide-service'
import { AndroidEmulatorService } from './android-emulator'
import { envToolRunner } from './android-process'
import { listRegisteredAvds } from './android-avd'
import { resolveAvdRoot } from './android-host'
import { readFlutterProject } from './flutter-project'

// Explicit disposable, already built fixture. Never selects a user's project/device.
const root = process.env.SXCLAW_REAL_FLUTTER_PROJECT
const device = process.env.SXCLAW_REAL_FLUTTER_DEVICE
const avd = process.env.SXCLAW_REAL_FLUTTER_AVD
const androidAppId = process.env.SXCLAW_REAL_FLUTTER_ANDROID_APP_ID
describe.skipIf(!root || (!device && !avd))('real Flutter adapter application acceptance', () => {
  it('binds a breakpoint, evaluates locals, hot reloads/restarts and disconnects', async () => {
    const sourcePath = resolve(root!, 'lib/main.dart')
    const original = await readFile(sourcePath, 'utf8')
    expect(original).toContain('final counter = 7;')
    expect(readFlutterProject(resolve(root!), '')?.packageConfig).toMatchObject({ present: true, parsed: true, missingPackages: [], unavailableRoots: 0 })
    const service = new IdeService({ getWorkspaceRoot: () => resolve(root!), getWorkspaceTrust: () => 'trusted', onEvent: () => undefined })
    let emulator: AndroidEmulatorService | undefined
    try {
      let target = device
      if (avd) {
        expect(androidAppId, 'Android acceptance requires the disposable fixture application ID').toMatch(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u)
        const sdk = process.env.ANDROID_HOME!
        expect(sdk).toBeTruthy()
        emulator = new AndroidEmulatorService({
          emulatorPath: join(sdk, 'emulator', 'emulator.exe'), adbPath: join(sdk, 'platform-tools', 'adb.exe'),
          environment: { ...process.env }, run: envToolRunner(() => undefined),
          isAvdRegistered: async name => listRegisteredAvds(resolveAvdRoot({ env: process.env })).some(row => row.name === name),
          pollIntervalMs: 1_000, bootTimeoutMs: 420_000, stopTimeoutMs: 30_000
        })
        const boot = await emulator.start(avd)
        const bootDeadline = Date.now() + 420_000
        while (emulator.list()[0]?.phase !== 'running') {
          const state = emulator.list()[0]
          if (!state || ['failed', 'stopped'].includes(state.phase) || Date.now() >= bootDeadline) throw new Error(`Flutter emulator boot failed: ${JSON.stringify(state)}`)
          await new Promise(done => setTimeout(done, 500))
        }
        target = boot.serial
      }
      const launched = await service.launchDap({ adapterId: 'flutter-debug-adapter', program: 'lib/main.dart', args: [], stopOnEntry: false,
        breakpoints: [{ path: 'lib/main.dart', items: [{ line: 5, condition: null, logMessage: null }] }]
      }, { languageId: 'dart', cwd: resolve(root!), flutterDeviceId: target! })
      expect(['failed', 'exited', 'disconnected'], JSON.stringify(launched)).not.toContain(launched.state)
      const stopped = async () => {
        const deadline = Date.now() + 180_000
        while (Date.now() < deadline) {
          const session = service.listDapSessions()[0]
          if (session && ['failed', 'exited', 'disconnected'].includes(session.state)) throw new Error(JSON.stringify(session))
          if (session?.state === 'stopped' && session.stackFrames.length > 0) return session
          await new Promise((done) => setTimeout(done, 50))
        }
        throw new Error(`No populated Flutter breakpoint: ${JSON.stringify(service.listDapSessions()[0])}`)
      }
      const paused = await stopped()
      expect(paused.stackFrames[0]?.sourcePath).toContain('main.dart')
      expect(paused.stackFrames[0]?.line).toBe(5)
      expect(paused.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === 5)).toBe(true)
      const ownedPids: number[] = []
      if (process.platform === 'win32' && device === 'windows') {
        const rows = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath | ConvertTo-Json -Compress'], { encoding: 'utf8', windowsHide: true })) as { ProcessId: number; ParentProcessId: number; ExecutablePath: string | null }[]
        const executable = resolve(root!, 'build/windows/x64/runner/Debug/sxclaw_flutter_probe.exe').toLowerCase()
        const app = rows.find(row => row.ExecutablePath?.toLowerCase() === executable)
        expect(app, 'The real Windows Flutter fixture must be running').toBeDefined()
        ownedPids.push(app!.ParentProcessId)
        for (let index = 0; index < ownedPids.length; index++) {
          for (const row of rows.filter(row => row.ParentProcessId === ownedPids[index])) {
            if (!ownedPids.includes(row.ProcessId)) ownedPids.push(row.ProcessId)
          }
        }
      }
      expect((await service.evaluateDap({ sessionId: launched.id, frameId: paused.stackFrames[0]!.id, expression: 'counter' })).result).toBe('7')
      const adb = emulator ? join(process.env.ANDROID_HOME!, 'platform-tools/adb.exe') : null
      if (adb) expect(execFileSync(adb, ['-s', target!, 'shell', 'pidof', androidAppId!], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }).trim()).toMatch(/^\d+(?: \d+)*$/u)
      await service.controlDap({ sessionId: launched.id, action: 'continue' })
      await writeFile(sourcePath, original.replace('final counter = 7;', 'final counter = 8;').replace('SXCLAW Flutter 7', 'SXCLAW Flutter 8')
        .replace("debugPrint('counter=$counter');", "WidgetsBinding.instance.addPostFrameCallback((_) => debugPrint('rendered counter=$counter'));"))
      await service.flutterCommand(launched.id, 'hotReload')
      await service.flutterCommand(launched.id, 'hotRestart')
      const restarted = await stopped()
      expect(restarted.stackFrames[0]?.line).toBe(5)
      expect((await service.evaluateDap({ sessionId: launched.id, frameId: restarted.stackFrames[0]!.id, expression: 'counter' })).result).toBe('8')
      if (emulator) {
        await service.controlDap({ sessionId: launched.id, action: 'continue' })
        await expect.poll(() => service.listDapSessions()[0]?.output.map(row => row.text).join(''), { timeout: 30_000 }).toContain('rendered counter=8')
        const shot = await emulator.screenshot(target!)
        expect(Buffer.from(shot.base64, 'base64').subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        await writeFile(resolve(root!, 'flutter-device-acceptance.png'), Buffer.from(shot.base64, 'base64'))
      }
      await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
      expect(service.listDapSessions()[0]?.state).toBe('disconnected')
      if (adb) {
        // Check the application has stopped BEFORE shutting down its emulator.
        await expect.poll(() => {
          const result = spawnSync(adb, ['-s', target!, 'shell', 'pidof', androidAppId!], { encoding: 'utf8', windowsHide: true, timeout: 10_000 })
          return result.error === undefined && result.status === 1 && result.stdout.trim() === '' && result.stderr.trim() === ''
        }, { timeout: 15_000 }).toBe(true)
      }
      for (const pid of ownedPids) {
        await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 10_000 }).toBe(false)
      }
    } finally {
      try { await service.shutdown() } finally {
        try { await emulator?.shutdown() } finally { await writeFile(sourcePath, original) }
      }
    }
  }, 900_000)
})
