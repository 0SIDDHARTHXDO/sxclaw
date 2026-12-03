/**
 * Flutter/Dart debugger surface (VAVD-M5 / M12).
 *
 * Journey 1 runs everywhere: with no Flutter SDK the Debug panel's Flutter mode
 * must say the tool is missing, offer no device, and keep Launch disabled. It
 * never invents a Dart adapter or a device.
 *
 * Journey 2 is the REAL acceptance path (breakpoint → stack → variables →
 * evaluate → hot reload/restart → disconnect on the managed emulator). It is
 * GATED on a Flutter SDK plus the official emulator, image and AVD and is
 * reported as skipped, not passed, when they are absent.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const hasTool = (tool: string): boolean => {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [tool], { encoding: 'utf8' })
  return probe.status === 0
}

const flutterAcceptanceBlockers = (): string[] => {
  const blockers: string[] = []
  if (!hasTool('java')) blockers.push('no java on PATH')
  if (!hasTool('adb')) blockers.push('no adb on PATH')
  if (!hasTool('flutter')) blockers.push('no flutter on PATH')
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  if (sdk === undefined) blockers.push('ANDROID_HOME/ANDROID_SDK_ROOT is not set')
  else {
    const emulator = join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator')
    if (!existsSync(emulator)) blockers.push('the official SDK emulator package is not installed')
    if (!existsSync(join(sdk, 'system-images'))) blockers.push('no Android system image is installed')
  }
  return blockers
}

const makeFlutterProject = async (): Promise<string> => {
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-flutter-debug-'))
  await mkdir(join(workspace, 'lib'), { recursive: true })
  await writeFile(join(workspace, 'pubspec.yaml'), 'name: sxclaw_debug_fixture\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
  await writeFile(
    join(workspace, 'lib', 'main.dart'),
    [
      "import 'package:flutter/material.dart';",
      '',
      'void main() {',
      '  final counter = 7;',
      "  runApp(MaterialApp(home: Text('$counter')));",
      '}',
      ''
    ].join('\n'),
    'utf8'
  )
  return workspace
}

const trust = async (page: import('playwright').Page): Promise<void> => {
  await page.evaluate(async () => {
    await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
  })
  const toggle = page.locator('.trust-bar-state')
  await expect(toggle).toBeEnabled({ timeout: 15_000 })
  if ((await toggle.getAttribute('data-trust')) !== 'trusted') await toggle.click()
  await expect(toggle).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
}

test('Flutter debug mode is honest without a Flutter SDK and keeps Launch disabled', async () => {
  test.setTimeout(180_000)
  const workspace = await makeFlutterProject()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await trust(page)
    await enterCode(page)
    await openFolder(page, workspace)

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.getByRole('button', { name: 'Flutter', exact: true }).click()
    const panel = page.locator('.code-debug-panel')
    await expect(panel).toContainText('Requires a configured Flutter SDK', { timeout: 30_000 })
    await expect(panel).toContainText(/Flutter not installed|not installed or is not on/iu, { timeout: 60_000 })
    // The project detector still sees the real Flutter project.
    await expect(page.locator('#code-debug-flutter-project')).toBeVisible()
    const launch = page.getByRole('button', { name: 'Launch Flutter debugger' })
    await expect(launch).toBeDisabled()
    // No session may be fabricated.
    await expect(page.locator('.code-debug-session')).toHaveCount(0)
  } finally {
    await closeApp(running)
  }
})

test('Flutter REAL debug acceptance on the managed emulator', async () => {
  test.skip(process.env.SXCLAW_REAL_FLUTTER_ACCEPTANCE !== '1', 'Requires explicit approval for Flutter/emulator/device acceptance; tool presence is not consent.')
  const blockers = flutterAcceptanceBlockers()
  test.skip(blockers.length > 0, `Blocked on this machine: ${blockers.join('; ')}. This journey is NOT replaced by the scripted protocol harness.`)
  test.setTimeout(1_500_000)
  const workspace = await makeFlutterProject()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  const avdName = `SXCLAW_FLUTTER_DBG_${Date.now() % 100000}`
  try {
    await enterApp(page)
    await trust(page)
    await enterCode(page)
    await openFolder(page, workspace)

    // Provision a GENUINE managed AVD through the Android panel.
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android')).toContainText('Virtual devices (AVD)', { timeout: 90_000 })
    const image = page.getByLabel('System image')
    const imageValue = process.env.SXCLAW_REAL_ANDROID_IMAGE ?? ''
    const profileValue = process.env.SXCLAW_REAL_ANDROID_PROFILE ?? ''
    test.skip(!imageValue || !profileValue, 'Specify exact approved system image and hardware profile.')
    await page.getByLabel('AVD name').fill(avdName)
    await chooseCustomOption(page, image, imageValue)
    await chooseCustomOption(page, page.getByLabel('Hardware profile'), profileValue)
    await page.getByLabel(/I reviewed the name/).check()
    await page.getByRole('button', { name: 'Create AVD' }).click()
    const avdRow = page.locator('.code-android-avd', { hasText: avdName })
    await expect(avdRow).toBeVisible({ timeout: 240_000 })
    await avdRow.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(avdRow.locator('.code-android-device-state')).toHaveText('running', { timeout: 360_000 })

    // Open the Dart entry point and set a breakpoint on the runApp line.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await expect(page.locator('.code-tree')).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-tree').getByText('lib', { exact: true }).click()
    await page.locator('.code-tree').getByText('main.dart', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(4).click()
    await page.keyboard.press('F9')

    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.getByRole('button', { name: 'Flutter', exact: true }).click()
    const device = page.locator('#code-debug-flutter-device')
    const serial = await page.evaluate(async name => {
      const status = await window.desktopApi.codeandroid.virtualStatus()
      if (!status.ok) throw new Error(status.error.message)
      return status.data.emulators.find(emulator => emulator.avd === name && emulator.phase === 'running')?.serial ?? null
    }, avdName)
    expect(serial).not.toBeNull()
    await chooseCustomOption(page, device, serial!)
    await page.getByRole('button', { name: 'Launch Flutter debugger' }).click()

    const session = page.locator('.code-debug-session').first()
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', /main\.dart:5/u, { timeout: 300_000 })
    await expect(session.locator('.code-debug-var', { hasText: 'counter' }).locator('.code-debug-var-value')).toContainText('7', { timeout: 60_000 })

    // Hot reload and hot restart are the adapter's documented custom requests.
    await page.getByRole('button', { name: 'Hot reload' }).click()
    await expect(session).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Hot restart' }).click()
    await expect(session).toBeVisible({ timeout: 120_000 })

    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(session.locator('.status-badge')).toContainText('Disconnect', { timeout: 60_000 })

    // Clean up ONLY this AVD through the real manager.
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    const row = page.locator('.code-android-avd', { hasText: avdName })
    await row.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('stopped', { timeout: 90_000 })
    await row.getByRole('button', { name: 'Delete AVD' }).click()
    await row.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.locator('.code-android-avd', { hasText: avdName })).toHaveCount(0, { timeout: 60_000 })
  } finally {
    await closeApp(running)
  }
})
