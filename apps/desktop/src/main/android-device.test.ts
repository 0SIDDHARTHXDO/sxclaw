/**
 * ADB device service tests. Parsers and argument construction run everywhere;
 * two cases drive a REAL fake adb child process through `spawnTool`. A REAL adb
 * acceptance test is separate and environment-gated.
 */

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { spawnTool } from './android-process'
import {
  AndroidDeviceService,
  isValidActivity,
  isValidPackageName,
  isValidSerial,
  parseAdbDevices
} from './android-device'

const roots: string[] = []

const temp = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-adb-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const DEVICES = [
  'List of devices attached',
  'R58M12ABCDE            device product:beyond1lte model:SM_G973F device:beyond1 transport_id:1',
  'emulator-5554          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa transport_id:2',
  '0123456789ABCDEF       unauthorized usb:1-1 transport_id:3',
  'bad serial here        offline',
  '',
  '* daemon started successfully'
].join('\r\n')

describe('adb parsing and validation', () => {
  it('parses device rows and ignores headers/daemon noise', () => {
    expect(parseAdbDevices(DEVICES)).toEqual([
      { serial: 'R58M12ABCDE', state: 'device', product: 'beyond1lte', model: 'SM_G973F', device: 'beyond1', transportId: '1' },
      { serial: 'emulator-5554', state: 'device', product: 'sdk_gphone64_x86_64', model: 'sdk_gphone64_x86_64', device: 'emu64xa', transportId: '2' },
      { serial: '0123456789ABCDEF', state: 'unauthorized', product: null, model: null, device: null, transportId: '3' }
    ])
  })

  it('validates serials, package names and activity names', () => {
    expect(isValidSerial('emulator-5554')).toBe(true)
    expect(isValidSerial('a b')).toBe(false)
    expect(isValidPackageName('com.example.app')).toBe(true)
    expect(isValidPackageName('com.1bad')).toBe(false)
    expect(isValidPackageName('one')).toBe(false)
    expect(isValidActivity('.MainActivity')).toBe(true)
    expect(isValidActivity('com.example.app.MainActivity')).toBe(true)
    expect(isValidActivity('bad/name')).toBe(false)
  })
})

describe('AndroidDeviceService', () => {
  interface Call { file: string; args: readonly string[]; timeoutMs: number }
  const recording = (responses: (call: Call) => { stdout: string; stderr?: string; exitCode: number | null }) => {
    const calls: Call[] = []
    return {
      calls,
      run: async (file: string, args: readonly string[], timeoutMs: number) => {
        const call = { file, args, timeoutMs }
        calls.push(call)
        const response = responses(call)
        return { stdout: response.stdout, stderr: response.stderr ?? '', exitCode: response.exitCode }
      }
    }
  }

  it('reads only the explicitly selected authorized phone and refuses a lost connection',async()=>{
    let online = true
    const serial='R58M12ABCDE'
    const {calls,run} = recording(({args})=>{
      const cmd=args.slice(3).join(' ')
      const stdout = args[0]==='devices' ? (online?DEVICES:'') :
        cmd==='dumpsys package demo.app' ? 'Package [demo.app] flags=[ DEBUGGABLE ]' :
        cmd==='pidof -s demo.app' ? '142' :
        cmd==='dumpsys meminfo 142' ? '** MEMINFO in pid 142 [demo.app] **\nTOTAL PSS: 20000' : ''
      return {stdout,exitCode:0}
    })
    const service = new AndroidDeviceService({adbPath:'adb',run})
    const request = {serial,packageName:'demo.app'}
    await expect(service.profile({...request,serial:'0123456789ABCDEF'},()=>{})).rejects.toThrow('unauthorized')
    await expect(service.profile(request,()=>{})).resolves.toMatchObject({pid:142,pss:20000})
    online = false
    await expect(service.profile(request,()=>{})).rejects.toThrow('disconnected')
    online = true
    await expect(service.profile(request,()=>{})).resolves.toMatchObject({serial})
    const shell = calls.filter(c=>c.args[0]!=='devices').map(c=>c.args.join(' '))
    expect(shell.every(s=>s.startsWith('-s '+serial+' shell '))).toBe(true)
    expect(shell.filter(s=>s.includes('batterystats'))).toEqual(Array(2).fill(
      '-s '+serial+' shell dumpsys batterystats --checkin --charged demo.app'))
    expect(shell.join(' ')).not.toMatch(/--reset|install|unplug|am start/u)
  })

  it('lists devices with the exact adb arguments', async () => {
    const { run, calls } = recording(() => ({ stdout: DEVICES, exitCode: 0 }))
    const service = new AndroidDeviceService({ adbPath: 'C:/sdk/platform-tools/adb.exe', run })
    const devices = await service.listDevices()
    expect(devices).toHaveLength(3)
    expect(calls).toEqual([{ file: 'C:/sdk/platform-tools/adb.exe', args: ['devices', '-l'], timeoutMs: 20_000 }])
  })

  it('installs an APK, launches with a component, and returns a bounded logcat', async () => {
    const root = temp()
    const apk = join(root, 'app-debug.apk')
    writeFileSync(apk, 'APK')
    const { run, calls } = recording((call) => {
      if (call.args.includes('install')) return { stdout: 'Performing Streamed Install\nSuccess', exitCode: 0 }
      if (call.args.includes('am')) return { stdout: 'Starting: Intent { cmp=com.example/.MainActivity }', exitCode: 0 }
      return { stdout: '01-01 log line\n'.repeat(500), exitCode: 0 }
    })
    const service = new AndroidDeviceService({ adbPath: 'adb', run })
    expect(await service.installApk('R58M12ABCDE', apk)).toContain('Success')
    expect(calls[0]?.args).toEqual(['-s', 'R58M12ABCDE', 'install', apk])
    expect(await service.launch('R58M12ABCDE', 'com.example', 'com.example.MainActivity')).toContain('Starting')
    expect(calls[1]?.args).toEqual(['-s', 'R58M12ABCDE', 'shell', 'am', 'start', '-n', 'com.example/com.example.MainActivity'])
    const log = await service.logcat('R58M12ABCDE', 5)
    expect(calls[2]?.args).toEqual(['-s', 'R58M12ABCDE', 'logcat', '-d', '-t', '20'])
    expect(log.length).toBeLessThanOrEqual(200_000)
  })

  it('refuses an existing package and ambiguous absence without calling install', async () => {
    const root = temp(); const apk = join(root, 'app.apk'); writeFileSync(apk, 'APK')
    for (const response of [{ stdout: 'package:/data/app/existing/base.apk', exitCode: 0 }, { stdout: '', stderr: 'device offline', exitCode: 1 }]) {
      const { run, calls } = recording(() => response)
      const service = new AndroidDeviceService({ adbPath: 'adb', run })
      await expect(service.installApk('exact-device', apk, 'com.example.app')).rejects.toThrow()
      expect(calls).toHaveLength(1)
      expect(calls[0]?.args).toEqual(['-s', 'exact-device', 'shell', 'pm', 'path', 'com.example.app'])
    }
  })

  it('uses a non-replacing install after checking the exact package and serial', async () => {
    const root = temp(); const apk = join(root, 'app.apk'); writeFileSync(apk, 'APK')
    const { run, calls } = recording(call => ({ stdout: call.args.includes('install') ? 'Success' : '', exitCode: 0 }))
    const service = new AndroidDeviceService({ adbPath: 'adb', run })
    await service.installApk('exact-device', apk, 'com.example.app')
    expect(calls.map(call => call.args)).toEqual([
      ['-s', 'exact-device', 'shell', 'pm', 'path', 'com.example.app'],
      ['-s', 'exact-device', 'install', apk]
    ])
  })

  it('uses the launcher monkey when no activity is known', async () => {
    const { run, calls } = recording(() => ({ stdout: '', exitCode: 0 }))
    const service = new AndroidDeviceService({ adbPath: 'adb', run })
    await service.launch('emulator-5554', 'com.example', null)
    expect(calls[0]?.args).toEqual(['-s', 'emulator-5554', 'shell', 'monkey', '-p', 'com.example', '-c', 'android.intent.category.LAUNCHER', '1'])
  })

  it('refuses missing adb, a bad serial/package and failed commands honestly', async () => {
    const missing = new AndroidDeviceService({ adbPath: null, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    await expect(missing.listDevices()).rejects.toMatchObject({ code: 'E-ANDROID-ADB-MISSING' })

    const failing = new AndroidDeviceService({
      adbPath: 'adb',
      run: async () => ({ stdout: 'Failure [INSTALL_FAILED_INVALID_APK]', stderr: '', exitCode: 1 })
    })
    const root = temp()
    const apk = join(root, 'bad.apk')
    writeFileSync(apk, 'APK')
    await expect(failing.installApk('serial-1', apk)).rejects.toMatchObject({ code: 'E-ANDROID-INSTALL' })

    const ok = new AndroidDeviceService({ adbPath: 'adb', run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    await expect(ok.installApk('bad serial', apk)).rejects.toMatchObject({ code: 'E-ANDROID-SERIAL' })
    await expect(ok.launch('serial-1', 'not-a-package', null)).rejects.toMatchObject({ code: 'E-ANDROID-PACKAGE' })
    await expect(ok.installApk('serial-1', join(root, 'missing.apk'))).rejects.toMatchObject({ code: 'E-ANDROID-APK' })
  })
})

describe('real fake-adb process', () => {
  const writeFakeAdb = (root: string): string => {
    if (process.platform === 'win32') {
      const script = join(root, 'adb.cmd')
      writeFileSync(script, [
        '@echo off',
        'if "%~1"=="version" (',
        '  echo Android Debug Bridge version 1.0.41',
        '  exit /b 0',
        ')',
        'if "%~3"=="install" (',
        '  echo Success',
        '  exit /b 0',
        ')',
        'echo List of devices attached',
        'echo FAKE123 device product:panther model:Pixel_7 device:panther transport_id:1',
        'exit /b 0',
        ''
      ].join('\r\n'))
      return script
    }
    const script = join(root, 'adb')
    writeFileSync(script, [
      '#!/bin/sh',
      'if [ "$1" = "version" ]; then',
      '  echo "Android Debug Bridge version 1.0.41"',
      '  exit 0',
      'fi',
      'if [ "$3" = "install" ]; then',
      '  echo Success',
      '  exit 0',
      'fi',
      'echo "List of devices attached"',
      'echo "FAKE123 device product:panther model:Pixel_7 device:panther transport_id:1"',
      'exit 0',
      ''
    ].join('\n'))
    chmodSync(script, 0o755)
    return script
  }

  it('dispatches real child processes and parses their output', async () => {
    const root = temp()
    const adb = writeFakeAdb(root)
    const service = new AndroidDeviceService({ adbPath: adb, run: spawnTool })
    const devices = await service.listDevices()
    expect(devices).toEqual([{ serial: 'FAKE123', state: 'device', product: 'panther', model: 'Pixel_7', device: 'panther', transportId: '1' }])
    const apk = join(root, 'app.apk')
    writeFileSync(apk, 'APK')
    expect(await service.installApk('FAKE123', apk)).toContain('Success')
  })
})
