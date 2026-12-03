import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AndroidAvdService,
  choosePixelProfile,
  directoryBytes,
  imageCompatible,
  imageKind,
  imageLicense,
  isValidAvdName,
  listRegisteredAvds,
  parseAvdmanagerListAvd,
  parseAvdmanagerListDevice,
  parseSystemImageId,
  systemImageOptions
} from './android-avd'

const roots: string[] = []
const temp = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-avd-'))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const AVD_TEXT = `
Available Android Virtual Devices:
    Name: Pixel_7_API_35
    Device: pixel_7 (Google)
  Path: PLACEHOLDER
Target: Google APIs (Google Inc.)
Based on: Android API 35 Tag/ABI: google_apis/x86_64
  Skin: pixel_7
  Sdcard: 512M
---------
    Name: Play_Phone
  Path: MISSING_PLACEHOLDER
Target: Google Play (Google Inc.)
Based on: Android API 34 Tag/ABI: google_apis_playstore/x86_64
---------
`

const DEVICE_TEXT = `
Available devices definitions:
id: 7 or "pixel_7"
    Name: Pixel 7
    OEM : Google
    Tag : android
---------
id: 12 or "pixel_6"
    Name: Pixel 6
    OEM : Google
    Tag : android
---------
id: 3 or "Nexus 5X"
    Name: Nexus 5X
    OEM : Google
    Tag : android
---------
`

describe('AVD parsing', () => {
  it('parses avdmanager list avd including registration and broken state', () => {
    const root = temp()
    const dir = join(root, 'Pixel_7_API_35.avd')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'config.ini'), 'hw.ramSize=2048\n')
    const rows = parseAvdmanagerListAvd(AVD_TEXT.replace('PLACEHOLDER', dir).replace('MISSING_PLACEHOLDER', join(root, 'gone.avd')))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      name: 'Pixel_7_API_35',
      device: 'pixel_7',
      tag: 'google_apis',
      abi: 'x86_64',
      registered: true,
      broken: false
    })
    expect(rows[0]?.sizeBytes).toBeGreaterThan(0)
    expect(rows[1]).toMatchObject({ name: 'Play_Phone', broken: true, registered: true })
  })

  it('parses device profiles and chooses a real Pixel profile', () => {
    const profiles = parseAvdmanagerListDevice(DEVICE_TEXT)
    expect(profiles.map((row) => [row.id, row.name, row.pixel])).toEqual([
      ['pixel_7', 'Pixel 7', true],
      ['pixel_6', 'Pixel 6', true],
      ['Nexus 5X', 'Nexus 5X', false]
    ])
    expect(choosePixelProfile(profiles)?.id).toBe('pixel_7')
    expect(choosePixelProfile(profiles.filter((row) => row.id !== 'pixel_7' || row.name !== 'Pixel 7'))?.id).toBe('pixel_6')
    expect(choosePixelProfile([])).toBeNull()
  })

  it('validates image ids and classifies licence/ABI compatibility', () => {
    expect(parseSystemImageId('system-images;android-35;google_apis;x86_64')).toEqual({ api: 'android-35', tag: 'google_apis', abi: 'x86_64' })
    expect(parseSystemImageId('system-images;android-35;google_apis')).toBeNull()
    expect(parseSystemImageId('platforms;android-35')).toBeNull()
    expect(imageKind('google_apis_playstore')).toBe('google_apis_playstore')
    expect(imageLicense('google_apis_playstore')).toBe('play')
    expect(imageLicense('google_apis')).toBe('sdk')
    expect(imageCompatible('x86_64', 'x64')).toBe(true)
    expect(imageCompatible('arm64-v8a', 'x64')).toBe(false)
    expect(imageCompatible('arm64-v8a', 'arm64')).toBe(true)
    expect(isValidAvdName('SXCLAW_Pixel_7')).toBe(true)
    expect(isValidAvdName('../escape')).toBe(false)
    expect(isValidAvdName('a b')).toBe(false)
  })

  it('builds image options with installed sizes and real repository ids', () => {
    const sdk = temp()
    mkdirSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
    writeFileSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64', 'system.img'), 'x'.repeat(2048))
    const rows = systemImageOptions({
      sdkRoot: sdk,
      installed: [{ api: 'android-35', tag: 'google_apis', abi: 'x86_64' }],
      packageIds: [
        'system-images;android-35;google_apis;x86_64',
        'system-images;android-35;google_apis_playstore;x86_64',
        'system-images;android-34;default;arm64-v8a'
      ],
      hostArch: 'x64'
    })
    expect(rows.map((row) => [row.id, row.installed, row.compatible, row.license, row.bytes !== null])).toEqual([
      ['system-images;android-35;google_apis;x86_64', true, true, 'sdk', true],
      ['system-images;android-35;google_apis_playstore;x86_64', false, true, 'play', false],
      ['system-images;android-34;default;arm64-v8a', false, false, 'sdk', false]
    ])
  })

  it('lists real on-disk AVD registrations with config details', () => {
    const avdRoot = temp()
    mkdirSync(join(avdRoot, 'Foo.avd'), { recursive: true })
    const devicePath = join(avdRoot, 'Foo.avd')
    writeFileSync(join(avdRoot, 'Foo.ini'), `path=${devicePath.replaceAll('\\', '\\\\')}\ntarget=android-35\n`)
    writeFileSync(join(avdRoot, 'Foo.avd', 'config.ini'), 'tag.id=google_apis\nabi.type=x86_64\nhw.device.name=pixel_7\n')
    expect(listRegisteredAvds(avdRoot)).toEqual([
      { name: 'Foo', path: devicePath, target: 'android-35', tag: 'google_apis', abi: 'x86_64', device: 'pixel_7' }
    ])
    expect(directoryBytes(join(avdRoot, 'nope'))).toBeNull()
  })

  it('reads relocated device metadata from its registered path, not a stale default folder', () => {
    const avdRoot = temp()
    const relocated = join(temp(), 'device data.avd')
    mkdirSync(relocated)
    mkdirSync(join(avdRoot, 'Relocated.avd'))
    writeFileSync(join(avdRoot, 'Relocated.avd', 'config.ini'), 'tag.id=google_apis\nabi.type=arm64-v8a\nhw.device.name=old\n')
    writeFileSync(join(relocated, 'config.ini'), 'tag.id=default\nabi.type=x86_64\nhw.device.name=pixel_7\n')
    writeFileSync(join(avdRoot, 'Relocated.ini'), `path=${relocated.replaceAll('\\', '\\\\')}\ntarget=android-35\n`)
    expect(listRegisteredAvds(avdRoot)).toEqual([
      { name: 'Relocated', path: relocated, target: 'android-35', tag: 'default', abi: 'x86_64', device: 'pixel_7' }
    ])
  })

  it('does not substitute another device config when the registered location is missing', () => {
    const avdRoot = temp()
    mkdirSync(join(avdRoot, 'Missing.avd'))
    writeFileSync(join(avdRoot, 'Missing.avd', 'config.ini'), 'tag.id=google_apis\nabi.type=arm64-v8a\n')
    writeFileSync(join(avdRoot, 'Missing.ini'), 'path=C\\:\\\\Users\\\\demo\\\\.android\\\\avd\\\\gone.avd\ntarget=android-35\n')
    expect(listRegisteredAvds(avdRoot)).toEqual([
      { name: 'Missing', path: 'C:\\Users\\demo\\.android\\avd\\gone.avd', target: 'android-35', tag: null, abi: null, device: null }
    ])
  })
})

describe('AndroidAvdService', () => {
  const makeService = (input: {
    text?: (created: string | null) => string
    onCreate?: (args: readonly string[]) => void
    deleteOk?: boolean
  } = {}): { service: AndroidAvdService; calls: string[][]; sdk: string; avdRoot: string } => {
    const sdk = temp()
    const avdRoot = temp()
    mkdirSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
    writeFileSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64', 'system.img'), 'x'.repeat(4096))
    const calls: string[][] = []
    let created: string | null = null
    const service = new AndroidAvdService({
      avdmanagerPath: 'avdmanager.bat',
      sdkRoot: sdk,
      avdRoot,
      hostArch: 'x64',
      environment: { JAVA_HOME: 'C:\\jdk' },
      freeBytes: () => 100 * 1024 ** 3,
      run: async (_file, args) => {
        calls.push([...args])
        if (args[0] === 'list' && args[1] === 'avd') {
          return { stdout: (input.text ?? ((name) => name === null ? 'Available Android Virtual Devices:\n' : `Available Android Virtual Devices:\n    Name: ${name}\n  Path: ${join(avdRoot, `${name}.avd`)}\nBased on: Android API 35 Tag/ABI: google_apis/x86_64\n----------\n`))(created), stderr: '', exitCode: 0 }
        }
        if (args[0] === 'list' && args[1] === 'device') return { stdout: DEVICE_TEXT, stderr: '', exitCode: 0 }
        if (args[0] === 'create') {
          input.onCreate?.(args)
          const name = args[args.indexOf('-n') + 1] as string
          created = name
          mkdirSync(join(avdRoot, `${name}.avd`), { recursive: true })
          writeFileSync(join(avdRoot, `${name}.ini`), `path=${join(avdRoot, `${name}.avd`)}\n`)
          return { stdout: 'AVD created successfully.', stderr: '', exitCode: 0 }
        }
        if (args[0] === 'delete') {
          const name = args[args.indexOf('-n') + 1] as string
          created = null
          rmSync(join(avdRoot, `${name}.ini`), { force: true })
          rmSync(join(avdRoot, `${name}.avd`), { recursive: true, force: true })
          return { stdout: 'AVD deleted.', stderr: '', exitCode: input.deleteOk === false ? 1 : 0 }
        }
        return { stdout: '', stderr: 'unexpected', exitCode: 2 }
      }
    })
    return { service, calls, sdk, avdRoot }
  }

  it('creates through avdmanager with the reviewed image and profile, and verifies registration', async () => {
    const calls: string[][] = []
    const { service } = makeService({ onCreate: (args) => calls.push([...args]) })
    const avd = await service.create({
      name: 'SXCLAW_Pixel_7',
      imageId: 'system-images;android-35;google_apis;x86_64',
      deviceId: 'pixel_7',
      approved: true
    })
    expect(avd).toMatchObject({ name: 'SXCLAW_Pixel_7', tag: 'google_apis', abi: 'x86_64', registered: true })
    expect(calls[0]).toEqual([
      'create', 'avd', '-n', 'SXCLAW_Pixel_7', '-k', 'system-images;android-35;google_apis;x86_64', '-d', 'pixel_7'
    ])
    expect(calls[0]).not.toContain('--force')
  })

  it('refuses unapproved creation before running any tool', async () => {
    const { service, calls } = makeService()
    await expect(service.create({ name: 'X', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'pixel_7', approved: false }))
      .rejects.toMatchObject({ code: 'E-AVD-CONSENT' })
    expect(calls).toEqual([])
  })

  it('refuses an uninstalled image, unknown profile, duplicate name and low disk', async () => {
    const { service, sdk, avdRoot } = makeService()
    await expect(service.create({ name: 'X', imageId: 'system-images;android-34;default;x86_64', deviceId: 'pixel_7', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-IMAGE-MISSING' })
    await expect(service.create({ name: 'X', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'nope', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-PROFILE-MISSING' })
    mkdirSync(join(avdRoot, 'Taken.avd'))
    writeFileSync(join(avdRoot, 'Taken.ini'), `path=${join(avdRoot, 'Taken.avd')}\n`)
    await expect(service.create({ name: 'Taken', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'pixel_7', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-EXISTS' })

    const low = new AndroidAvdService({
      avdmanagerPath: 'avdmanager.bat',
      sdkRoot: sdk,
      avdRoot,
      hostArch: 'x64',
      environment: {},
      freeBytes: () => 1024,
      run: async () => ({ stdout: DEVICE_TEXT, stderr: '', exitCode: 0 })
    })
    await expect(low.create({ name: 'Low', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'pixel_7', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-DISK' })
  })

  it('reports a licence hint when avdmanager fails on a licence', async () => {
    const service = new AndroidAvdService({
      avdmanagerPath: 'avdmanager.bat',
      sdkRoot: (() => {
        const sdk = temp()
        mkdirSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
        return sdk
      })(),
      avdRoot: temp(),
      hostArch: 'x64',
      environment: {},
      freeBytes: () => 100 * 1024 ** 3,
      run: async (_file, args) => args[0] === 'list' && args[1] === 'device'
        ? { stdout: DEVICE_TEXT, stderr: '', exitCode: 0 }
        : args[0] === 'list'
          ? { stdout: '', stderr: '', exitCode: 0 }
          : { stdout: '', stderr: 'A licence is required', exitCode: 1 }
    })
    await expect(service.create({ name: 'X', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'pixel_7', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-CREATE', message: expect.stringContaining('sdkmanager --licenses') })
  })

  it('deletes only after confirmation, refuses a running AVD, and verifies removal', async () => {
    const { service, avdRoot } = makeService()
    mkdirSync(join(avdRoot, 'Old.avd'))
    writeFileSync(join(avdRoot, 'Old.ini'), `path=${join(avdRoot, 'Old.avd')}\n`)
    await expect(service.remove({ name: 'Old', confirmed: false, running: false })).rejects.toMatchObject({ code: 'E-AVD-DELETE-CONSENT' })
    await expect(service.remove({ name: 'Old', confirmed: true, running: true })).rejects.toMatchObject({ code: 'E-AVD-RUNNING' })
    await expect(service.remove({ name: 'Nope', confirmed: true, running: false })).rejects.toMatchObject({ code: 'E-AVD-UNKNOWN' })
    const result = await service.remove({ name: 'Old', confirmed: true, running: false })
    expect(result).toEqual({ name: 'Old', removed: true })
  })
})
