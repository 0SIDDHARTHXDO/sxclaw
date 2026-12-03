/**
 * PROCESS-LEVEL AVD harness — explicitly NOT virtual-device acceptance.
 *
 * Spawns a real Windows .cmd "avdmanager" child that maintains its own state,
 * writes real `<name>.ini`/`config.ini` files and answers the official CLI
 * forms. This proves command construction, the composed environment, argv-only
 * execution and post-create/delete verification. No Android image exists and no
 * emulator is started; the gated E2E is the only acceptance evidence.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AndroidAvdService } from './android-avd'
import { envToolRunner } from './android-process'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const root = process.argv[2]
const statePath = path.join(root, 'state.json')
const avdRoot = path.join(root, 'avd')
const read = () => { try { return JSON.parse(fs.readFileSync(statePath, 'utf8')) } catch { return [] } }
const write = (value) => fs.writeFileSync(statePath, JSON.stringify(value))
const args = process.argv.slice(3)
fs.writeFileSync(path.join(root, 'invocation.json'), JSON.stringify({ args, javaHome: process.env.JAVA_HOME, androidHome: process.env.ANDROID_HOME }))
if (args[0] === 'list' && args[1] === 'avd') {
  const rows = read()
  process.stdout.write('Available Android Virtual Devices:\n' + rows.map((row) => '    Name: ' + row.name + '\n  Path: ' + path.join(avdRoot, row.name + '.avd') + '\nBased on: Android API 35 Tag/ABI: google_apis/x86_64\n---------\n').join(''))
} else if (args[0] === 'list' && args[1] === 'device') {
  process.stdout.write('Available devices definitions:\nid: 7 or "pixel_7"\n    Name: Pixel 7\n    OEM : Google\n    Tag : android\n---------\n')
} else if (args[0] === 'create') {
  const name = args[args.indexOf('-n') + 1]
  const image = args[args.indexOf('-k') + 1]
  const device = args[args.indexOf('-d') + 1]
  const rows = read()
  rows.push({ name, image, device })
  write(rows)
  fs.mkdirSync(path.join(avdRoot, name + '.avd'), { recursive: true })
  fs.writeFileSync(path.join(avdRoot, name + '.ini'), 'path=' + path.join(avdRoot, name + '.avd') + '\n')
  fs.writeFileSync(path.join(avdRoot, name + '.avd', 'config.ini'), 'tag.id=google_apis\nabi.type=x86_64\nhw.device.name=' + device + '\n')
  process.stdout.write('AVD created successfully.\n')
} else if (args[0] === 'delete') {
  const name = args[args.indexOf('-n') + 1]
  write(read().filter((row) => row.name !== name))
  fs.rmSync(path.join(avdRoot, name + '.ini'), { force: true })
  fs.rmSync(path.join(avdRoot, name + '.avd'), { recursive: true, force: true })
  process.stdout.write('AVD deleted.\n')
} else {
  process.stderr.write('unexpected args: ' + args.join(' '))
  process.exitCode = 2
}
`

describe.skipIf(process.platform !== 'win32')('real child-process AVD harness', () => {
  it('creates and deletes through a real .cmd avdmanager with the composed environment', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-avd-proc-'))
    roots.push(root)
    const sdk = join(root, 'sdk')
    mkdirSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
    writeFileSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64', 'system.img'), 'x'.repeat(4096))
    const script = join(root, 'fake-avdmanager.js')
    writeFileSync(script, SCRIPT)
    const avdmanager = join(root, 'avdmanager.cmd')
    writeFileSync(avdmanager, `@echo off\r\nnode "${script}" "${root}" %*\r\n`)
    const avdRoot = join(root, 'avd')
    mkdirSync(avdRoot, { recursive: true })
    const service = new AndroidAvdService({
      avdmanagerPath: avdmanager,
      sdkRoot: sdk,
      avdRoot,
      hostArch: 'x64',
      environment: { ...process.env, JAVA_HOME: 'C:\\FakeJdk', ANDROID_HOME: sdk },
      freeBytes: () => 100 * 1024 ** 3,
      run: envToolRunner(() => undefined)
    })

    const created = await service.create({
      name: 'SXCLAW_Pixel_7',
      imageId: 'system-images;android-35;google_apis;x86_64',
      deviceId: 'pixel_7',
      approved: true
    })
    expect(created).toMatchObject({ name: 'SXCLAW_Pixel_7', tag: 'google_apis', abi: 'x86_64', device: 'pixel_7', registered: true })
    expect(existsSync(join(avdRoot, 'SXCLAW_Pixel_7.ini'))).toBe(true)
    expect(existsSync(join(avdRoot, 'SXCLAW_Pixel_7.avd', 'config.ini'))).toBe(true)
    const invocation = JSON.parse(readFileSync(join(root, 'invocation.json'), 'utf8')) as {
      args: string[]
      javaHome: string
      androidHome: string
    }
    expect(invocation.javaHome).toBe('C:\\FakeJdk')
    expect(invocation.androidHome).toBe(sdk)
    const lastCreate = readFileSync(join(root, 'state.json'), 'utf8')
    expect(lastCreate).toContain('SXCLAW_Pixel_7')

    const removed = await service.remove({ name: 'SXCLAW_Pixel_7', confirmed: true, running: false })
    expect(removed).toEqual({ name: 'SXCLAW_Pixel_7', removed: true })
    expect(existsSync(join(avdRoot, 'SXCLAW_Pixel_7.ini'))).toBe(false)
    expect(existsSync(join(avdRoot, 'SXCLAW_Pixel_7.avd'))).toBe(false)
    // The system image was never touched by delete.
    expect(existsSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64', 'system.img'))).toBe(true)
  }, 60_000)
})
