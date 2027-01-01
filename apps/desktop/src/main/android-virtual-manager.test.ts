import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AndroidHostReport } from './android-host'
import { AndroidVirtualManager } from './android-virtual-manager'
import type { AndroidSdkLayout } from './android-toolchain'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const HOST: AndroidHostReport = {
  platform: 'win32',
  arch: 'x64',
  cpuModel: 'CPU',
  cpuCount: 8,
  memory: { totalBytes: 16 * 1024 ** 3, availableBytes: 8 * 1024 ** 3, minimumBytes: 4 * 1024 ** 3, sufficient: true },
  disk: { path: 'C:\\', freeBytes: 100 * 1024 ** 3, recommendedBytes: 8 * 1024 ** 3, sufficient: true },
  hypervisor: { present: true, firmwareVirtualization: false, slat: false, backend: 'hyperv', verified: false, detail: 'A hypervisor is present; the emulator is not installed.' },
  graphics: { adapters: ['GPU'], accelCheck: null, accelOk: null },
  issues: ['Hardware acceleration: the emulator binary is not installed.'],
  checkedAt: 5
}

describe('AndroidVirtualManager status composition', () => {
  it('reports real AVD registrations, installed images and missing tools without inventing a device', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-vmanager-'))
    roots.push(root)
    const sdk = join(root, 'sdk')
    const avdRoot = join(root, 'avd')
    mkdirSync(join(avdRoot, 'Foo.avd'), { recursive: true })
    writeFileSync(join(avdRoot, 'Foo.ini'), `path=${join(avdRoot, 'Foo.avd')}\ntarget=android-35\n`)
    writeFileSync(join(avdRoot, 'Foo.avd', 'config.ini'), 'tag.id=google_apis\nabi.type=x86_64\nhw.device.name=pixel_7\n')
    mkdirSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
    writeFileSync(join(sdk, 'system-images', 'android-35', 'google_apis', 'x86_64', 'system.img'), 'x'.repeat(1024))
    const layout: AndroidSdkLayout = {
      root: sdk,
      platforms: ['android-35'],
      buildTools: ['35.0.0'],
      cmdlineTools: [],
      adbPath: null,
      sdkmanagerPath: null,
      avdmanagerPath: null,
      emulatorPath: null,
      systemImages: [{ api: 'android-35', tag: 'google_apis', abi: 'x86_64' }],
      licenses: []
    }
    let probes = 0
    let environment = { ANDROID_AVD_HOME: avdRoot, PATH: '' }
    const manager = new AndroidVirtualManager({
      getLayout: () => layout,
      getEnvironment: () => environment,
      userHome: root,
      hostArch: HOST.arch,
      onEmulatorEvent: () => undefined,
      onFlutterEvent: () => undefined,
      probeHost: async () => { probes += 1; return HOST },
      now: () => 5
    })
    const status = await manager.status()
    expect(probes).toBe(1)
    expect(status.tools).toEqual({ avdmanager: false, emulator: false, adb: false, flutter: false })
    expect(status.avds).toHaveLength(1)
    expect(status.avds[0]).toMatchObject({ name: 'Foo', tag: 'google_apis', abi: 'x86_64', device: 'pixel_7', registered: true, broken: false })
    expect(status.images).toEqual([
      expect.objectContaining({ id: 'system-images;android-35;google_apis;x86_64', installed: true, compatible: true, license: 'sdk' }),
      expect.objectContaining({ id: 'system-images;android-35;google_apis_playstore;x86_64', installed: false, compatible: true, license: 'play' })
    ])
    expect(status.emulators).toEqual([])
    expect(status.warnings.join('\n')).toContain('avdmanager')
    expect(status.disk.avdRoot).toBe(avdRoot)
    expect(status.disk.totalBytes).toBeGreaterThan(0)
    expect(status.host.hypervisor.verified).toBe(false)

    // The host report is cached, so the expensive probe is not repeated.
    await manager.status()
    expect(probes).toBe(1)
    environment = { ...environment, ANDROID_AVD_HOME: join(root, 'other-avds') }
    const other = await manager.status()
    expect(probes).toBe(2)
    expect(other.avds).toEqual([])
    expect(other.disk.avdRoot).toBe(environment.ANDROID_AVD_HOME)
    environment = { ...environment, ANDROID_AVD_HOME: avdRoot }

    await expect(manager.createAvd({ name: 'Bar', imageId: 'system-images;android-35;google_apis;x86_64', deviceId: 'pixel_7', approved: true }))
      .rejects.toMatchObject({ code: 'E-AVD-TOOL-MISSING' })
    await expect(manager.deleteAvd({ name: 'Foo', confirmed: true })).rejects.toMatchObject({ code: 'E-AVD-TOOL-MISSING' })
    await expect(manager.emulatorStart('Foo')).rejects.toMatchObject({ code: 'E-EMULATOR-MISSING' })
    await expect(manager.screenshot('emulator-5554')).rejects.toMatchObject({ code: 'E-EMULATOR-ADB-MISSING' })
    const flutter = await manager.flutterStatus()
    expect(flutter.available).toBe(false)
    expect(flutter.devices).toEqual([])
  })
})
