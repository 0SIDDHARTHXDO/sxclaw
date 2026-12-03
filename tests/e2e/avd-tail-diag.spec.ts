// DIAGNOSTIC (not part of the acceptance suite): start the existing SXCLAW_Pixel
// AVD through the app's own emulator service and dump the REAL output tail the
// service records, so a stalled boot shows its true cause.
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('diag: emulator output tail through the app service', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-avd-diag-'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.getByLabel('AVD name')).toBeVisible({ timeout: 60_000 })

    const probe = await page.evaluate(async () => {
      const result = await window.desktopApi.codeandroid.status()
      if (!result.ok) return { error: JSON.stringify(result.error) }
      const tools = result.data.toolchain
      return tools ?? 'no-toolchain-field'
    })
    console.log('STATUS PROBE:', JSON.stringify(probe).slice(0, 1_500))

    const started = await page.evaluate(async () => {
      const result = await window.desktopApi.codeandroid.startEmulator({ avd: 'SXCLAW_Pixel' })
      return result.ok ? result.data : { error: JSON.stringify(result.error) }
    })
    console.log('START RESULT:', JSON.stringify(started).slice(0, 400))
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(10_000)
      const status = await page.evaluate(async () => {
        const result = await window.desktopApi.codeandroid.virtualStatus()
        if (!result.ok) return { error: JSON.stringify(result.error) }
        return {
          emulators: result.data.emulators.map((row) => ({ avd: row.avd, phase: row.phase, serial: row.serial, error: row.error, tail: row.outputTail.slice(-700) }))
        }
      })
      console.log(`T+${(i + 1) * 10}s:`, JSON.stringify(status, null, 1).slice(0, 1_600))
      const running = await page.evaluate(async () => {
        const result = await window.desktopApi.codeandroid.virtualStatus()
        return result.ok && result.data.emulators.some((row) => row.phase === 'running')
      })
      if (running) break
    }
    await page.evaluate(async () => { await window.desktopApi.codeandroid.stopEmulator({ avd: 'SXCLAW_Pixel' }) }).catch(() => undefined)
  } finally {
    await closeApp(running)
  }
})
