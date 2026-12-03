/**
 * PROCESS-LEVEL lifecycle harness — explicitly NOT emulator acceptance.
 *
 * This test spawns REAL child processes (a Windows .cmd "emulator" whose tree
 * includes a `ping` child, and a .cmd "adb" that answers the official CLI forms)
 * to prove that the service owns the process, observes boot through ADB, kills
 * the tree on stop and captures a PNG. It is a harness: no Android image is
 * booted and nothing here is evidence for VAVD-A2/A3. The real acceptance test
 * is environment-gated and skipped without the official emulator.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AndroidEmulatorService } from './android-emulator'
import { envToolRunner } from './android-process'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => { resolve = yes })
  return { promise, resolve }
}

describe('deterministic concurrent-start process ownership (not Android acceptance)', () => {
  it.each(['registration', 'discovery'] as const)('spawns exactly one owned child while %s is pending; retry failure never kills the exited PID', async (stage) => {
    const entered = deferred<void>()
    const release = deferred<void>()
    const children: ChildProcess[] = []
    const closes: Promise<unknown>[] = []
    const kills: number[] = []
    let hold = true
    let registered = true
    let registrationCalls = 0
    let discoveryCalls = 0
    const service = new AndroidEmulatorService({
      emulatorPath: process.execPath,
      adbPath: 'deterministic-adb-fixture',
      environment: process.env,
      isAvdRegistered: async () => {
        registrationCalls++
        if (hold && stage === 'registration') { entered.resolve(); await release.promise }
        return registered
      },
      run: async (_file, args) => {
        if (args[0] === 'devices') {
          discoveryCalls++
          if (hold && stage === 'discovery') { entered.resolve(); await release.promise }
          return { stdout: 'List of devices attached\n', stderr: '', exitCode: 0 }
        }
        if (args.includes('get-state')) return { stdout: 'device\n', stderr: '', exitCode: 0 }
        if (args.includes('getprop')) return { stdout: '1\n', stderr: '', exitCode: 0 }
        return { stdout: '', stderr: '', exitCode: 0 }
      },
      // REAL, harmless owned process; protocol responses above are fixtures.
      // No installed emulator/SDK or shell script is run by this harness.
      spawn: () => {
        const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
        children.push(child)
        closes.push(once(child, 'close'))
        return {
          pid: child.pid,
          onOutput: listener => { child.stdout?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))) },
          onExit: listener => { child.once('close', listener) }
        }
      },
      killTree: async pid => { kills.push(pid) },
      pollIntervalMs: 5,
      bootTimeoutMs: 5_000
    })
    const starting = service.start('Pixel_7')
    try {
      await entered.promise
      expect(service.isActive('Pixel_7')).toBe(true)
      expect(service.hasActive()).toBe(true)
      await expect(service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
      await expect(service.stop('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
      expect(registrationCalls).toBe(1)
      expect(discoveryCalls).toBe(stage === 'discovery' ? 1 : 0)
      expect(children).toHaveLength(0)
      hold = false
      release.resolve()
      const record = await starting
      expect(children).toHaveLength(1)
      expect(record.pid).toBeGreaterThan(0)
      expect(isAlive(record.pid as number)).toBe(true)
      await expect(service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
      expect(children).toHaveLength(1)

      // Natural close is the authority. Failure of the NEXT start must not use
      // the old PID as rollback authority, even if the OS could reuse it.
      children[0]?.stdin?.end()
      await closes[0]
      expect(isAlive(record.pid as number)).toBe(false)
      registered = false
      await expect(service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-AVD-UNKNOWN' })
      expect(service.hasActive()).toBe(false)
      expect(kills).toEqual([])
      registered = true
      const retry = await service.start('Pixel_7')
      expect(children).toHaveLength(2)
      expect(retry.port).toBe(record.port)
      expect(kills).toEqual([])
      children[1]?.stdin?.end()
      await closes[1]
    } finally {
      hold = false
      release.resolve()
      await starting.catch(() => undefined)
      for (const child of children) child.stdin?.end()
      await Promise.all(closes)
      await service.shutdown()
    }
    expect(kills).toEqual([])
  })
})

describe('exit-confirmed cleanup with real fixture children (not Android acceptance)', () => {
  it.each(['stop', 'shutdown'] as const)('retains ownership after refused %s and ignores a late boot response', async (operation) => {
    const bootEntered = deferred<void>()
    const bootResponse = deferred<string>()
    const children: ChildProcess[] = []
    const closes: Promise<unknown>[] = []
    const events: string[] = []
    const kills: number[] = []
    const service = new AndroidEmulatorService({
      emulatorPath: process.execPath,
      adbPath: 'deterministic-adb-fixture',
      environment: process.env,
      isAvdRegistered: async () => true,
      run: async (_file, args) => {
        if (args[0] === 'devices') return { stdout: 'List of devices attached\n', stderr: '', exitCode: 0 }
        if (args.includes('get-state')) return { stdout: 'device\n', stderr: '', exitCode: 0 }
        if (args.includes('getprop')) {
          bootEntered.resolve()
          return { stdout: await bootResponse.promise, stderr: '', exitCode: 0 }
        }
        return { stdout: 'OK\n', stderr: '', exitCode: 0 }
      },
      spawn: () => {
        const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
        children.push(child)
        closes.push(once(child, 'close'))
        return {
          pid: child.pid,
          onOutput: listener => { child.stdout?.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))) },
          onExit: listener => { child.once('close', listener) }
        }
      },
      killTree: async pid => { kills.push(pid); throw new Error('fixture refuses termination') },
      stopTimeoutMs: 10,
      bootTimeoutMs: 5_000,
      pollIntervalMs: 5,
      onEvent: record => events.push(record.phase)
    })
    try {
      const record = await service.start('Pixel_7')
      await bootEntered.promise
      await expect(operation === 'stop' ? service.stop('Pixel_7') : service.shutdown()).rejects.toMatchObject({
        code: operation === 'stop' ? 'E-EMULATOR-STOP-UNCONFIRMED' : 'E-EMULATOR-SHUTDOWN-UNCONFIRMED'
      })
      expect(isAlive(record.pid as number)).toBe(true)
      expect(service.list()[0]).toMatchObject({ phase: 'failed', pid: record.pid, stoppedAt: null, bootedAt: null })
      expect(service.hasActive()).toBe(true)
      expect(service.isRunning('Pixel_7')).toBe(true)
      bootResponse.resolve('1\n')
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(service.list()[0]?.phase).toBe('failed')
      expect(events).not.toContain('running')
      expect(events).not.toContain('stopped')
      expect(kills).toEqual([record.pid])
      if (operation === 'stop') {
        await expect(service.restart('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-STOP-UNCONFIRMED' })
        expect(children).toHaveLength(1)
      }
      // Test-owned handles, not stored PIDs, provide deterministic natural exit.
      children[0]?.stdin?.end()
      await closes[0]
      expect(isAlive(record.pid as number)).toBe(false)
      expect(service.hasActive()).toBe(false)
      expect(service.list()).toEqual([])
    } finally {
      bootResponse.resolve('0\n')
      for (const child of children) child.stdin?.end()
      await Promise.all(closes)
      await service.shutdown()
    }
  })
})

describe.skipIf(process.platform !== 'win32')('real child-process lifecycle harness', () => {
  it('starts, reaches booted, screenshots, and kills the owned tree on stop', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-emu-proc-'))
    roots.push(root)
    const emulator = join(root, 'fake-emulator.cmd')
    // A cmd process with a `ping` child: terminateProcessTree must kill both.
    writeFileSync(emulator, '@echo off\r\necho fake-emulator-started\r\nping -n 30 127.0.0.1 >nul\r\nexit /b 0\r\n')
    const adbJs = join(root, 'fake-adb.js')
    writeFileSync(adbJs, [
      "const args = process.argv.slice(2)",
      "if (args[0] === 'devices') { process.stdout.write('List of devices attached\\r\\n') }",
      "else if (args.includes('get-state')) process.stdout.write('device\\r\\n')",
      "else if (args.includes('getprop')) process.stdout.write('1\\r\\n')",
      "else if (args.includes('emu') && args.includes('kill')) process.stdout.write('OK\\r\\n')",
      "else if (args.includes('screencap')) process.stdout.write(Buffer.from(process.env.FAKE_PNG ?? '', 'base64'))",
      "else { process.stderr.write('unexpected adb args: ' + args.join(' ')); process.exitCode = 2 }"
    ].join('\r\n'))
    const adb = join(root, 'fake-adb.cmd')
    writeFileSync(adb, `@echo off\r\nset FAKE_PNG=${PNG_BASE64}\r\nnode "${adbJs}" %*\r\n`)
    // A directory that `commandSpec` accepts (no quotes/metacharacters).
    const events: string[] = []
    const service = new AndroidEmulatorService({
      emulatorPath: emulator,
      adbPath: adb,
      environment: { ...process.env, FAKE_PNG: PNG_BASE64 },
      isAvdRegistered: async () => true,
      run: envToolRunner(() => undefined),
      now: () => Date.now(),
      pollIntervalMs: 50,
      bootTimeoutMs: 10_000,
      stopTimeoutMs: 500,
      adbTimeoutMs: 5_000,
      onEvent: (record) => events.push(record.phase)
    })
    const record = await service.start('Pixel_7')
    expect(record.pid).toBeGreaterThan(0)
    const deadline = Date.now() + 10_000
    while (service.list()[0]?.phase !== 'running' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    expect(service.list()[0]?.phase).toBe('running')
    expect(events).toContain('booting')
    expect(events).toContain('running')

    const shot = await service.screenshot(record.serial)
    expect(shot.bytes).toBeGreaterThan(8)
    expect(Buffer.from(shot.base64, 'base64').subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

    const pid = record.pid as number
    expect(isAlive(pid)).toBe(true)
    await expect(service.stop('Pixel_7')).resolves.toEqual({ stopped: true })
    expect(service.list()).toEqual([])
    // The spawned cmd process is gone; terminateProcessTree also kills its ping child.
    expect(isAlive(pid)).toBe(false)
    expect(events).toContain('stopping')
    expect(events).toContain('stopped')
  }, 60_000)
})
