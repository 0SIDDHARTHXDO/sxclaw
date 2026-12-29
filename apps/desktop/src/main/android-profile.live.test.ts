import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { androidProfileDataSchema, androidProfileInputSchema } from '@openassist/shared-contracts'
import { expect, it } from 'vitest'
import { sampleAndroidProcess } from './android-profile'

// Opt in on a test emulator with the debug sample already in the foreground.
// This only samples the fixed test package. No commands target a user's phone.
const serial = process.env.SXCLAW_QA_PROFILE_EMULATOR
const sdk = process.env.ANDROID_HOME
it.runIf(Boolean(serial && sdk))('reports frame timings and memory for a running Android sample', async () => {
  expect(serial).toMatch(/^emulator-\d+$/)
  const adb = join(sdk!, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb')
  const run = promisify(execFile)
  const input = androidProfileInputSchema.parse({ serial, packageName: 'com.sxclaw.sample' })
  const sample = await sampleAndroidProcess(input, async (args, optional) => {
    try {
      return (await run(adb, ['-s', input.serial, 'shell', ...args], {
        windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024
      })).stdout
    } catch (error) {
      if (!optional) throw error
      return ''
    }
  })
  const data = androidProfileDataSchema.parse(sample)
  console.log(JSON.stringify({frames:data.frames, p50:data.p50, p95:data.p95, p99:data.p99,
    slowUi:data.slowUi, slowDraw:data.slowDraw, missedVsync:data.missedVsync, pss:data.pss, rss:data.rss}))
  expect(data.pss).toBeGreaterThan(0)
  expect(data.frames).toBeGreaterThan(0)
  expect(data.p50).toBeGreaterThanOrEqual(0)
  expect(data.p95).toBeGreaterThanOrEqual(data.p50!)
  expect(data.p99).toBeGreaterThanOrEqual(data.p95!)
  for (const metric of [data.missedVsync, data.slowUi, data.slowDraw]) {
    expect(metric).toBeGreaterThanOrEqual(0)
  }
}, 90000)
