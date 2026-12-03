import { describe, expect, it } from 'vitest'
import {
  androidAvdCreateInputSchema,
  androidAvdDeleteInputSchema,
  androidEmulatorInputSchema,
  androidScreenshotDataSchema,
  androidVirtualStatusDataSchema,
  flutterCommandInputSchema,
  flutterRunInputSchema,
  flutterRunStateSchema
} from './android-virtual'

const host = {
  platform: 'win32',
  arch: 'x64',
  cpuModel: 'CPU',
  cpuCount: 8,
  memory: { totalBytes: 16, availableBytes: 8, minimumBytes: 4, sufficient: true },
  disk: { path: 'C:\\', freeBytes: 100, recommendedBytes: 8, sufficient: true },
  hypervisor: { present: true, firmwareVirtualization: false, slat: false, backend: 'whpx', verified: true, detail: 'WHPX is installed and usable.' },
  graphics: { adapters: ['GPU'], accelCheck: 'WHPX is installed and usable.', accelOk: true },
  issues: [],
  checkedAt: 1
}

describe('Virtual Android Phone contracts', () => {
  it('accepts a truthful status with no AVD and no emulator', () => {
    const parsed = androidVirtualStatusDataSchema.parse({
      host,
      avds: [],
      profiles: [],
      images: [],
      emulators: [],
      disk: { totalBytes: 0, freeBytes: null, avdRoot: 'C:\\Users\\demo\\.android\\avd' },
      tools: { avdmanager: false, emulator: false, adb: false, flutter: false },
      warnings: ['Android command-line tools are missing.'],
      checkedAt: 1
    })
    expect(parsed.avds).toEqual([])
    expect(parsed.emulators).toEqual([])
  })

  it('requires explicit approval for create and confirmation for delete', () => {
    expect(() => androidAvdCreateInputSchema.parse({ name: 'X', imageId: 'system-images;a;b;c', deviceId: 'pixel_7', approved: false })).toThrow()
    expect(androidAvdCreateInputSchema.parse({ name: 'SXCLAW_Pixel', imageId: 'system-images;a;b;c', deviceId: 'pixel_7', approved: true })).toBeTruthy()
    expect(() => androidAvdDeleteInputSchema.parse({ name: 'X', confirmed: false })).toThrow()
    expect(() => androidAvdCreateInputSchema.parse({ name: '../x', imageId: 'i', deviceId: 'd', approved: true })).toThrow()
    expect(() => androidEmulatorInputSchema.parse({ avd: 'a b' })).toThrow()
  })

  it('bounds screenshots and validates the Flutter session frames', () => {
    expect(() => androidScreenshotDataSchema.parse({ mime: 'image/png', base64: '', bytes: 0, capturedAt: 1 })).toThrow()
    expect(androidScreenshotDataSchema.parse({ mime: 'image/png', base64: 'aGVsbG8=', bytes: 5, capturedAt: 1 }).bytes).toBe(5)
    const state = {
      phase: 'started',
      project: 'C:\\workspace\\app',
      target: 'lib/main.dart',
      deviceId: 'emulator-5554',
      appId: 'app-1',
      debugPort: 4321,
      wsUri: 'ws://127.0.0.1:4321/ws',
      events: [{ at: 1, kind: 'app.started', message: 'app started' }],
      error: null
    }
    expect(flutterRunStateSchema.parse(state)).toMatchObject({ phase: 'started', appId: 'app-1' })
    expect(flutterRunStateSchema.parse({ ...state, pid: undefined, appId: null })).toBeTruthy()
    expect(() => flutterRunStateSchema.parse({ ...state, phase: 'running' })).toThrow()
    expect(() => flutterRunInputSchema.parse({ project: '', target: '../x.dart', deviceId: 'd' })).toThrow()
    expect(flutterRunInputSchema.parse({ project: '', target: 'lib/main.dart', deviceId: 'emulator-5554' })).toBeTruthy()
    expect(flutterCommandInputSchema.parse({ command: 'hot-reload' })).toEqual({ command: 'hot-reload' })
    expect(() => flutterCommandInputSchema.parse({ command: 'debug' })).toThrow()
  })
})
