/**
 * Real host capability probe (VAVD-010/011 evidence).
 *
 * Executes the actual Windows CIM/PowerShell probe (falling back to systeminfo),
 * reads the real memory and free disk, and prints the report. It asserts only
 * measured invariants, so it runs on any machine while the emulator itself may
 * be absent. No emulator is started and no device is claimed.
 */

import { homedir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { createAndroidToolRunner } from './android-process'
import { probeAndroidHost, resolveAvdRoot } from './android-host'

describe('real host capability probe (this machine)', () => {
  it('measures memory, disk and hypervisor facts without inventing a device', async () => {
    const userHome = homedir()
    const report = await probeAndroidHost({
      environment: process.env,
      userHome,
      sdkRoot: null,
      avdRoot: resolveAvdRoot({ env: process.env, userHome }),
      emulatorPath: null,
      run: createAndroidToolRunner(() => undefined),
      cpus: undefined as never
    })
    console.log(`ANDROID_HOST_REPORT ${JSON.stringify(report)}`)

    expect(['win32', 'darwin', 'linux', 'other']).toContain(report.platform)
    expect(report.cpuCount).toBeGreaterThan(0)
    expect(report.memory.totalBytes).toBeGreaterThan(0)
    expect(report.memory.availableBytes).toBeGreaterThanOrEqual(0)
    expect(report.disk.path).not.toBeNull()
    expect(report.disk.freeBytes).not.toBeNull()
    expect(report.disk.freeBytes ?? 0).toBeGreaterThan(0)
    expect(Array.isArray(report.issues)).toBe(true)
    if (report.hypervisor.present === true) expect(report.hypervisor.detail).toContain('hypervisor')
    if (report.hypervisor.verified) expect(report.graphics.accelOk).toBe(true)
    // Without the emulator package, acceleration can never be called verified.
    expect(report.hypervisor.verified).toBe(false)
  }, 120_000)
})
