/**
 * REAL emulator acceptance (VAVD-A3), environment-gated.
 *
 * Requires an installed Android SDK emulator + adb AND an existing AVD named by
 * SXCLAW_REAL_AVD. It starts that AVD through the production service, waits for
 * `sys.boot_completed=1`, captures a real PNG and stops the owned tree. It is
 * SKIPPED on this host with the exact blockers and is NOT evidence here.
 *
 * Opt-in on purpose: starting somebody's existing AVD is intrusive, so the test
 * never picks one automatically. It also never creates or deletes an AVD.
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AndroidEmulatorService } from './android-emulator'
import { envToolRunner } from './android-process'
import { findAndroidSdkRoot } from './android-toolchain'
import { resolveAvdRoot } from './android-host'
import { listRegisteredAvds } from './android-avd'

const optedIn = process.env.SXCLAW_REAL_AVD_ACCEPTANCE === '1'
const sdk = optedIn ? findAndroidSdkRoot({ workspaceRoot: null, env: process.env, userHome: homedir() }) : null
const emulatorPath = sdk === null ? null : (['emulator.exe', 'emulator'].map((name) => join(sdk, 'emulator', name)).find((path) => existsSync(path)) ?? null)
const adbPath = sdk === null ? null : (['adb.exe', 'adb'].map((name) => join(sdk, 'platform-tools', name)).find((path) => existsSync(path)) ?? null)
const avd = process.env.SXCLAW_REAL_AVD ?? null
const registered = avd !== null && (sdk !== null) && listRegisteredAvds(resolveAvdRoot({ env: process.env })).some((row) => row.name === avd)

describe.skipIf(emulatorPath === null || adbPath === null || avd === null || !registered)('REAL emulator acceptance (gated)', () => {
  it('boots the named AVD through ADB, captures a PNG and stops cleanly', async () => {
    const service = new AndroidEmulatorService({
      emulatorPath,
      adbPath,
      environment: { ...process.env },
      isAvdRegistered: async (name) => listRegisteredAvds(resolveAvdRoot({ env: process.env })).some((row) => row.name === name),
      run: envToolRunner(() => undefined),
      pollIntervalMs: 1_000,
      bootTimeoutMs: 420_000,
      stopTimeoutMs: 30_000
    })
    try {
      const record = await service.start(avd as string)
      const deadline = Date.now() + 420_000
      while (service.list()[0]?.phase !== 'running' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1_000))
      }
      expect(service.list()[0]).toMatchObject({ phase: 'running', avd, serial: expect.stringMatching(/^emulator-\d{4,5}$/u) })
      const shot = await service.screenshot(record.serial)
      expect(shot.bytes).toBeGreaterThan(8)
      expect(Buffer.from(shot.base64, 'base64').subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      await expect(service.stop(avd as string)).resolves.toEqual({ stopped: true })
      expect(service.list()).toEqual([])
    } finally {
      await service.shutdown()
    }
  }, 600_000)
})
