/**
 * Real Android toolchain probe against THIS host (AND-001..006 evidence).
 *
 * This is not a mock: it scans real JDK release metadata and SDK layouts,
 * probes validated adb version, and lists real AVDs. Java/Gradle/Kotlin are never
 * launched for status. A discovered wrapper is not verified build readiness.
 * The assertions are honesty invariants — a path reported must
 * exist, and a readiness flag must be the AND of its real prerequisites — so the
 * test is meaningful whether or not Android tooling is installed here. The
 * observed report is printed as evidence for the session handoff.
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { resolveExecutable } from '@openassist/computer-use'
import { createAndroidToolRunner } from './android-process'
import { probeAndroidToolchain } from './android-toolchain'

const environment = (): Record<string, string> => {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  return env
}

describe('real Android toolchain probe (this host)', () => {
  it('reports only existing paths and derives every readiness flag from real prerequisites', async () => {
    const env = environment()
    const report = await probeAndroidToolchain({
      workspaceRoot: null,
      env,
      userHome: homedir(),
      resolve: (command) => resolveExecutable(command, { workspaceRoot: null, env }),
      run: createAndroidToolRunner(() => undefined)
    })
    console.log(`ANDROID_TOOLCHAIN_REPORT ${JSON.stringify(report)}`)

    for (const path of [
      report.jdk.home,
      report.jdk.javaPath,
      report.jdk.javacPath,
      report.sdk?.root ?? null,
      report.sdk?.adbPath ?? null,
      report.sdk?.sdkmanagerPath ?? null,
      report.sdk?.emulatorPath ?? null,
      report.gradle.path,
      report.kotlin.path,
      report.adb.path,
      report.emulator.path
    ]) {
      if (path !== null) expect(existsSync(path), `${path} was reported but does not exist`).toBe(true)
    }

    expect(report.ready.jdk).toBe(report.jdk.javaPath !== null && report.jdk.javacPath !== null)
    expect(report.ready.adb).toBe(report.adb.path !== null)
    expect(report.ready.gradle).toBe(report.gradle.path !== null)
    expect(report.ready.sdk).toBe(
      report.sdk !== null && report.sdk.platforms.length > 0 && report.sdk.buildTools.length > 0
    )
    expect(report.ready.virtualDevice).toBe(
      report.emulator.path !== null && (report.sdk?.systemImages.length ?? 0) > 0 && report.emulator.avds.length > 0
    )

    if (!report.ready.jdk) expect(report.missing.some((row) => row.startsWith('JDK:'))).toBe(true)
    if (!report.ready.sdk) expect(report.missing.some((row) => row.startsWith('Android SDK:'))).toBe(true)
    if (!report.ready.gradle) expect(report.missing.some((row) => row.startsWith('Gradle:'))).toBe(true)
    if (!report.ready.adb) {
      // Without an SDK root the single Android SDK row is what names the gap.
      expect(report.missing.some((row) => row.includes('platform-tools') || row.startsWith('Android SDK:'))).toBe(true)
    }
    if (report.sdk === null) expect(report.ready.virtualDevice).toBe(false)
    // A virtual device is never declared ready without the official emulator AND a real AVD.
    if (report.ready.virtualDevice) {
      expect(report.emulator.path).not.toBeNull()
      expect(report.emulator.avds.length).toBeGreaterThan(0)
      expect((report.sdk?.systemImages.length ?? 0)).toBeGreaterThan(0)
    }
  }, 180_000)
})
