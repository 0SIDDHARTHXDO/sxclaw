import { expect, test } from 'playwright/test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile } from 'node:fs/promises'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Existing explicitly selected fixture/AVD. No fake ADB, image or emulator state.
test('real Android device preview captures, refreshes, pauses, rotates and clears on stop', async ({}, info) => {
  const workspace = process.env.SXCLAW_REAL_FLUTTER_PROJECT
  const avd = process.env.SXCLAW_REAL_AVD
  test.skip(!workspace || !avd, 'Requires an explicit disposable Android/Flutter workspace and existing test AVD.')
  test.setTimeout(900_000)
  const sdk = process.env.SXCLAW_REAL_ANDROID_SDK
  const running = await launchApp({ env: {
    OPENASSIST_E2E_WORKSPACE: workspace!,
    ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {})
  } })
  const { page } = running
  let deviceSerial: string | undefined
  try {
    await enterApp(page)
    await page.evaluate(async () => { await window.desktopApi.workspace.choose() })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page); await openFolder(page, workspace!)
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    const row = page.locator('.code-android-avd', { hasText: avd! })
    await expect(row).toBeVisible({ timeout: 120_000 })
    await row.getByRole('button', { name: 'Start', exact: true }).click()
    const bootDeadline = Date.now() + 420_000
    while (true) {
      const state = await row.locator('.code-android-device-state').textContent()
      const failure = page.locator('.code-android .code-tree-error')
      if (await failure.isVisible()) {
        const status = await page.evaluate(() => window.desktopApi.codeandroid.virtualStatus())
        if (status.ok) await info.attach('emulator-host', { body: JSON.stringify(status.data.host), contentType: 'application/json' })
        throw new Error(await failure.innerText())
      }
      if (state === 'failed' || state === 'crashed') throw new Error(`Emulator ${state}: ${await row.textContent()}`)
      if (state === 'running') break
      if (Date.now() >= bootDeadline) throw new Error(`Emulator did not boot: ${await row.textContent()}`)
      await page.waitForTimeout(500)
    }
    const device = page.locator('.code-android-device', { hasText: `AVD ${avd}` })
    await expect(device).toBeVisible({ timeout: 60_000 }); await device.click()
    const serial = await page.evaluate(async name => {
      const result = await window.desktopApi.codeandroid.virtualStatus()
      if (!result.ok) throw new Error(result.error.message)
      return result.data.emulators.find(value => value.avd === name)?.serial
    }, avd!)
    expect(serial).toBeTruthy()
    deviceSerial = serial
    const flutter = page.getByRole('region', { name: 'Flutter', exact: true })
    await flutter.getByRole('button', { name: 'Check Flutter', exact: true }).click()
    await expect(flutter.getByRole('button', { name: 'Flutter project', exact: true })).toHaveAttribute('data-value', '.', { timeout: 90_000 })
    // A fresh SDK may prepare the Flutter tool before enumerating devices.
    // Status runs the version and device probes sequentially, each with a 60 s budget.
    const flutterDevice = flutter.locator('.code-android-device', { hasText: serial! })
    try {
      await expect(flutterDevice).toBeVisible({ timeout: 125_000 })
    } catch (error) {
      await info.attach('flutter-discovery', { body: await flutter.innerText(), contentType: 'text/plain' })
      throw error
    }
    await flutterDevice.click()
    await expect(flutter.getByRole('button', { name: 'Flutter run', exact: true })).toBeEnabled()
    await flutter.getByRole('button', { name: 'Flutter run', exact: true }).click()
    const runDeadline = Date.now() + 240_000
    while (true) {
      const notes = await flutter.locator('.code-android-note').allTextContents()
      const failure = notes.find(value => value.startsWith('failed'))
      if (failure) throw new Error(failure)
      if (notes.includes('started')) break
      if (Date.now() >= runDeadline) throw new Error(`Flutter did not start: ${notes.join('\n')}`)
      await page.waitForTimeout(500)
    }
    // A started Flutter daemon does not prove the app is visible: an emulator
    // system ANR can cover it. Observe the real focused Android window first.
    await expect.poll(async () => {
      const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'dumpsys', 'window'], { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
      return result.stdout.split(/\r?\n/).find(line => line.includes('mCurrentFocus=')) ?? ''
    }, { timeout: 60_000 }).toContain('com.example.sxclaw_flutter_probe')
    // Exercise the real Flutter daemon protocol through the visible controls.
    // A running app alone does not qualify these development actions.
    await flutter.getByRole('button', { name: 'Hot reload', exact: true }).click()
    await expect(flutter.locator('.code-android-diagnostic').filter({ hasText: 'hot reload complete' })).toBeVisible({ timeout: 120_000 })
    await flutter.getByRole('button', { name: 'Hot restart', exact: true }).click()
    await expect(flutter.locator('.code-android-diagnostic').filter({ hasText: 'hot restart complete' })).toBeVisible({ timeout: 120_000 })
    await expect.poll(async () => {
      const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'dumpsys', 'window'], { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
      return result.stdout.split(/\r?\n/).find(line => line.includes('mCurrentFocus=')) ?? ''
    }, { timeout: 60_000 }).toContain('com.example.sxclaw_flutter_probe')
    // The AVD shortcut must reveal the shared preview in Devices, not a hidden
    // image beneath host provisioning controls.
    await row.getByRole('button', { name: 'Screenshot', exact: true }).click()
    const preview = page.getByRole('region', { name: 'Device preview', exact: true })
    const image = preview.locator('img')
    await expect(image).toBeVisible({ timeout: 60_000 })
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
    await preview.getByRole('button', { name: 'Rotate preview', exact: true }).click()
    await expect(preview.locator('.code-device-preview-screen')).toHaveAttribute('data-rotation', '90')
    await preview.getByRole('button', { name: 'Auto-refresh', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Pause preview', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const first = await preview.locator('time').textContent()
    await expect.poll(() => preview.locator('time').textContent(), { timeout: 60_000 }).not.toBe(first)
    await preview.getByRole('button', { name: 'Pause preview', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Auto-refresh', exact: true })).toHaveAttribute('aria-pressed', 'false')
    // Let any in-flight capture settle, then verify Pause actually stops frames.
    await page.waitForTimeout(2_000)
    const paused = await preview.locator('time').textContent()
    await page.waitForTimeout(2_000)
    await expect(preview.locator('time')).toHaveText(paused!)
    await page.screenshot({ path: info.outputPath('real-device-preview.png') })
    await preview.screenshot({ path: info.outputPath('device-preview-panel.png') })
    const source = await image.getAttribute('src')
    expect(source).toMatch(/^data:image\/png;base64,/)
    await writeFile(info.outputPath('device-frame.png'), Buffer.from(source!.split(',')[1]!, 'base64'))
    await flutter.getByRole('button', { name: 'Stop Flutter', exact: true }).click()
    await expect.poll(async () => {
      try {
        const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'pidof', 'com.example.sxclaw_flutter_probe'], { timeout: 15_000, windowsHide: true })
        return result.stdout.trim()
      } catch (error) {
        if ((error as { code?: number }).code === 1) return ''
        throw error
      }
    }, { timeout: 30_000 }).toBe('')
    await row.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('stopped', { timeout: 90_000 })
    await expect(image).toHaveCount(0, { timeout: 30_000 })
    await expect(preview.getByRole('button', { name: 'Auto-refresh', exact: true })).toBeDisabled()
  } catch (error) {
    // Preserve guest evidence BEFORE the owned emulator is shut down. A failed
    // foreground assertion must remain failed, even when diagnostic collection fails.
    if (deviceSerial !== undefined) {
      const serial = deviceSerial
      await Promise.all([
        ['last-anr.txt', ['shell', 'dumpsys', 'activity', 'lastanr']],
        ['guest-events.txt', ['logcat', '-b', 'events', '-d', '-t', '3000']],
        ['guest-window.txt', ['shell', 'dumpsys', 'window']]
      ].map(async ([name, args]) => {
        try {
          const result = await promisify(execFile)('adb', ['-s', serial, ...(args as string[])], {
            timeout: 10_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024
          })
          await writeFile(info.outputPath(name as string), result.stdout)
        } catch { /* Diagnostic failure must not replace the original test failure. */ }
      }))
    }
    throw error
  } finally { await closeApp(running) }
})
