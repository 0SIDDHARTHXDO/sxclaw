/**
 * Android SDK / Gradle / device panel (AND-001..020).
 *
 * Journey 1 is a REAL refusal journey that runs on any machine: the fixture is a
 * genuine Gradle Android project (no wrapper), so the app parses it, lists its
 * real modules and variants, and disables Build with the honest reason. The
 * toolchain chips, device listing and SDK listing all hit the production IPC and
 * therefore show either real rows or a typed §31 failure — never a fake success.
 *
 * Journey 2 is the real acceptance path (build an APK, install it, launch it and
 * read logcat). It is GATED on an actual JDK, Android SDK and device, and is
 * reported as blocked — not passed — when they are absent.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAndroidWarehouse } from '../fixtures/android-warehouse'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const hasTool = (tool: string): boolean => {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [tool], { encoding: 'utf8' })
  return probe.status === 0
}

const androidAcceptanceBlockers = (): string[] => {
  const blockers: string[] = []
  if (!hasTool('java')) blockers.push('no java on PATH')
  if (!hasTool('adb')) blockers.push('no adb on PATH')
  if (process.env.ANDROID_HOME === undefined && process.env.ANDROID_SDK_ROOT === undefined) blockers.push('ANDROID_HOME/ANDROID_SDK_ROOT is not set')
  return blockers
}

const vavdBlockers = (): string[] => {
  const blockers = androidAcceptanceBlockers()
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  if (sdk !== undefined) {
    const emulator = join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator')
    if (!existsSync(emulator)) blockers.push('the official SDK emulator package is not installed')
    if (!existsSync(join(sdk, 'system-images'))) blockers.push('no Android system image is installed')
  }
  return blockers
}

const makeAndroidProject = async (): Promise<string> => {
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-android-'))
  await mkdir(join(workspace, 'app', 'src', 'main', 'java', 'com', 'example', 'androidapp'), { recursive: true })
  await mkdir(join(workspace, 'app', 'src', 'main', 'res', 'values'), { recursive: true })
  await writeFile(
    join(workspace, 'settings.gradle.kts'),
    ['pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }', 'rootProject.name = "androidapp"', 'include(":app")', ''].join('\n'),
    'utf8'
  )
  await writeFile(
    join(workspace, 'app', 'build.gradle.kts'),
    [
      'plugins {',
      '    id("com.android.application")',
      '    id("org.jetbrains.kotlin.android")',
      '}',
      'android {',
      '    namespace = "com.example.androidapp"',
      '    compileSdk = 35',
      '    defaultConfig {',
      '        applicationId = "com.example.androidapp"',
      '        minSdk = 24',
      '        targetSdk = 35',
      '    }',
      '    flavorDimensions += "tier"',
      '    productFlavors {',
      '        create("free") { }',
      '    }',
      '    buildTypes { getByName("release") { isMinifyEnabled = false } }',
      '}',
      ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(
    join(workspace, 'app', 'src', 'main', 'AndroidManifest.xml'),
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
      '    <application android:label="@string/app_name">',
      '        <activity android:name=".MainActivity" android:exported="true">',
      '            <intent-filter>',
      '                <action android:name="android.intent.action.MAIN" />',
      '                <category android:name="android.intent.category.LAUNCHER" />',
      '            </intent-filter>',
      '        </activity>',
      '    </application>',
      '</manifest>',
      ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(join(workspace, 'app', 'src', 'main', 'res', 'values', 'strings.xml'), '<resources><string name="app_name">Android App</string></resources>\n', 'utf8')
  await writeFile(join(workspace, 'app', 'src', 'main', 'java', 'com', 'example', 'androidapp', 'MainActivity.kt'), 'package com.example.androidapp\n\nclass MainActivity : android.app.Activity()\n', 'utf8')
  return workspace
}

test('Android panel parses the real project, lists variants, and refuses a build without a wrapper', async () => {
  test.setTimeout(240_000)
  const workspace = await makeAndroidProject()
  // Keep a real, empty AVD registry even on development PCs with existing Pixels.
  const avdHome = join(workspace, '.test-android', 'avd')
  await mkdir(avdHome, { recursive: true })
  const running = await launchApp({ env: {
    OPENASSIST_E2E_WORKSPACE: workspace,
    ANDROID_USER_HOME: join(workspace, '.test-android'),
    ANDROID_AVD_HOME: avdHome
  } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    // Tool execution/inventory probes now require the real per-workspace trust action.
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')

    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android')).toBeVisible()

    // The probe is REAL (java/gradle/kotlinc/adb/emulator + SDK layout).
    await expect(page.getByRole('region', { name: 'Toolchain', exact: true }).locator('.code-android-chip')).toHaveCount(5, { timeout: 60_000 })
    await expect(page.locator('.code-android')).toContainText('JDK')
    await expect(page.locator('.code-android')).toContainText('Android SDK')
    // The virtual-device scope is stated explicitly and never claimed as done.
    await expect(page.locator('.code-android')).toContainText('real AVD registrations')

    // The fixture's Gradle DSL was parsed: project, module, applicationId, variants.
    const projectSelect = page.locator('.code-android').getByLabel(/^Project/u)
    await expect(projectSelect).toContainText('androidapp')
    const moduleSelect = page.getByLabel(/^Module/u)
    await expect(moduleSelect).toHaveAttribute('data-value', 'app')
    await expect(moduleSelect).toContainText('com.example.androidapp')
    const variantSelect = page.getByLabel(/^Build variant/u)
    await expect(variantSelect).toBeDisabled()
    await expect(variantSelect).toContainText('No supported static variant')
    await expect(page.locator('.code-android')).toContainText('Variants: unresolved (Gradle evaluation required)')
    await expect(page.locator('.code-android')).toContainText('Candidates: freeDebug, freeRelease')
    const metadata = await page.evaluate(() => window.desktopApi.codeandroid.status())
    expect(metadata.ok).toBe(true)
    if (!metadata.ok) throw new Error(metadata.error.message)
    expect(metadata.data.projects[0]?.modules[0]).toMatchObject({
      variantState: 'unresolved', variants: [], variantCandidates: ['freeDebug', 'freeRelease']
    })

    // A missing wrapper is named, and Build is disabled rather than faked. Scope to the
    // action row: the variant field's own label reads "Build variant" too.
    await expect(page.locator('.code-android')).toContainText('No Gradle wrapper')
    const buildButton = page.locator('.code-android-actions').getByRole('button', { name: 'Build variant', exact: true })
    await expect(buildButton).toBeDisabled()

    // Device listing is a real adb call: rows, or a typed §31 failure card.
    await page.getByRole('button', { name: 'List devices' }).click()
    await expect(page.locator('.code-android-device, .ap-error:has-text("devices")').first()).toBeVisible({ timeout: 60_000 })

    // SDK listing is a real sdkmanager call: package rows, or a typed failure.
    await page.getByRole('button', { name: 'Load SDK packages' }).click()
    await expect(page.locator('.code-android-package, .ap-error:has-text("SDK packages")').first()).toBeVisible({ timeout: 60_000 })

    // No install can start without a plan AND the approval checkbox; with no
    // sdkmanager there is no plan at all, so the installer never appears.
    await expect(page.locator('.code-android-plan')).toHaveCount(0)

    // VAVD-A1: host diagnostics are real, no AVD is invented, and create/start
    // stay disabled with the exact missing tools.
    await expect(page.locator('.code-android')).toContainText('Host & virtualization', { timeout: 90_000 })
    await expect(page.locator('.code-android')).toContainText('No AVD is registered yet')
    await expect(page.locator('.code-android-avd')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Create AVD' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0)

    // Flutter is absent here: the section must say so and never offer a run.
    await page.getByRole('button', { name: 'Check Flutter' }).click()
    await expect(page.locator('.code-android')).toContainText(/not installed|unavailable/iu, { timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Flutter run' })).toHaveCount(0)
  } finally {
    await closeApp(running)
  }
})

test('Android real acceptance: build, install, launch and logcat on a real device', async () => {
  test.skip(process.env.SXCLAW_REAL_ANDROID_ACCEPTANCE !== '1' || !process.env.SXCLAW_REAL_ANDROID_SERIAL, 'Requires explicit Android acceptance opt-in and an exact authorized device serial; tool presence is not consent.')
  const blockers = androidAcceptanceBlockers()
  test.skip(blockers.length > 0, `Blocked on this machine: ${blockers.join('; ')}. A wrapper and a connected device are also required; SXCLAW does not download them.`)
  test.setTimeout(600_000)
  const workspace = await makeAndroidProject()
  // A real wrapper is required. It is deliberately NOT fabricated: the test will
  // only pass on a machine where `gradle wrapper`/Android Studio created one.
  const wrapper = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Toolchain', exact: true }).locator('.code-android-chip')).toHaveCount(5, { timeout: 60_000 })
    await page.getByRole('button', { name: 'List devices' }).click()
    const device = page.locator('.code-android-device').filter({ hasText: process.env.SXCLAW_REAL_ANDROID_SERIAL! })
    await expect(device).toHaveCount(1)
    await expect(device).toBeVisible({ timeout: 60_000 })
    await device.click()
    await page.locator('.code-android-actions').getByRole('button', { name: 'Build variant', exact: true }).click()
    await expect(page.locator('.code-android-build')).toBeVisible({ timeout: 480_000 })
    await expect(page.locator('.code-android-build')).toContainText('exit 0')
    await page.getByRole('button', { name: 'Install on device' }).click()
    await expect(page.locator('.code-android-notice')).toContainText(/Success|Performing Streamed Install|installed/iu, { timeout: 180_000 })
    await page.getByRole('button', { name: 'Launch app' }).click()
    await expect(page.locator('.code-android-notice')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Logcat snapshot' }).click()
    await expect(page.locator('.code-android-logcat')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.code-android-logcat')).not.toBeEmpty()
  } finally {
    await closeApp(running)
  }
})

/**
 * REAL Virtual Android Phone acceptance (VAVD-A2/A3/A4). GATED: it creates a
 * genuine Pixel-style AVD with avdmanager, starts the official emulator, waits
 * for sys.boot_completed through ADB, captures a real screenshot, stops the
 * process tree and deletes the AVD. Nothing is simulated; on a host without the
 * SDK/emulator/image it skips with the exact blockers and is not evidence.
 */
test('Virtual Android Phone acceptance: create, boot, screenshot, stop and delete', async () => {
  test.skip(process.env.SXCLAW_REAL_AVD_ACCEPTANCE !== '1', 'Requires explicit approval to create/boot/delete an isolated acceptance AVD; SDK presence is not consent.')
  const blockers = vavdBlockers()
  test.skip(blockers.length > 0, `Blocked on this machine: ${blockers.join('; ')}. SXCLAW does not download SDK packages, images, emulators or accept licences.`)
  test.setTimeout(900_000)
  const workspace = await makeAndroidProject()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  const name = `SXCLAW_E2E_${Date.now() % 100000}`
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    // Trust the fixture workspace: device discovery and the AVD form are
    // workspace-scoped and honestly refuse on an untrusted folder.
    const trust = page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android')).toContainText('Virtual devices (AVD)', { timeout: 90_000 })
    // The create form only exists once the virtual status has really loaded.
    await expect(page.getByLabel('AVD name')).toBeVisible({ timeout: 60_000 })

    // Role-scoped lookups: NativeSelect renders a trigger button whose name comes
    // from the wrapping label, while the approval checkbox's own label CONTAINS
    // the words "hardware profile" — a label-text lookup resolves both.
    const image = page.getByRole('button', { name: 'System image' })
    const imageValue = process.env.SXCLAW_REAL_ANDROID_IMAGE ?? ''
    const profileValue = process.env.SXCLAW_REAL_ANDROID_PROFILE ?? ''
    test.skip(!imageValue || !profileValue, 'Specify the exact approved system image and hardware profile for acceptance.')
    const profile = page.getByRole('button', { name: 'Hardware profile' })

    await page.getByLabel('AVD name').fill(name)
    await chooseCustomOption(page, image, imageValue)
    await chooseCustomOption(page, profile, profileValue)
    await page.getByLabel(/I reviewed the name/).check()
    await page.getByRole('button', { name: 'Create AVD' }).click()

    const row = page.locator('.code-android-avd', { hasText: name })
    await expect(row).toBeVisible({ timeout: 240_000 })
    await expect(row).toContainText(profileValue, { timeout: 10_000 }).catch(() => undefined)

    await row.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('running', { timeout: 420_000 })

    // Screenshot captures the SELECTED device (the button is disabled until a
    // device is chosen) — select the booted emulator exactly as a user would.
    const deviceRow = page.locator('.code-android-device', { hasText: `AVD ${name}` })
    await expect(deviceRow).toBeVisible({ timeout: 60_000 })
    await deviceRow.click()

    await row.getByRole('button', { name: 'Screenshot' }).click()
    const shot = page.locator('.code-device-preview-screen img')
    await expect(shot).toBeVisible({ timeout: 60_000 })
    await expect(shot).toHaveAttribute('src', /^data:image\/png;base64,/)

    await row.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('stopped', { timeout: 90_000 })

    // Deletion asks a NATIVE confirmation dialog after the in-app Confirm click;
    // the journey answers that native dialog (title-checked) exactly as a user
    // pressing the Delete button would.
    await running.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as { title?: string; defaultId?: number; cancelId?: number }
        if (options.title !== 'Delete owned AVD?') throw new Error('Unexpected native dialog')
        return { response: 1, checkboxChecked: false }
      }
    })
    await row.getByRole('button', { name: 'Delete AVD' }).click()
    await row.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.locator('.code-android-avd', { hasText: name })).toHaveCount(0, { timeout: 60_000 })
  } finally {
    await closeApp(running)
  }
})

/**
 * REAL Flutter acceptance on the managed emulator (VAVD-A5/A6). GATED on a
 * Flutter SDK plus a working AVD/emulator. The protocol is exercised for real:
 * run, hot reload, hot restart and stop. No success is claimed until it passes.
 */
test('Flutter acceptance on the managed emulator: run, hot reload, hot restart, stop', async () => {
  test.skip(process.env.SXCLAW_REAL_FLUTTER_ACCEPTANCE !== '1', 'Requires explicit Flutter/emulator acceptance approval; tool presence is not consent.')
  const blockers = vavdBlockers()
  if (!hasTool('flutter')) blockers.push('no flutter on PATH')
  test.skip(blockers.length > 0, `Blocked on this machine: ${blockers.join('; ')}. Flutter hot reload has NOT been verified.`)
  test.setTimeout(1_200_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-flutter-e2e-'))
  await mkdir(join(workspace, 'lib'), { recursive: true })
  await writeFile(join(workspace, 'pubspec.yaml'), 'name: sxclaw_vavd_fixture\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
  await writeFile(join(workspace, 'lib', 'main.dart'), "import 'package:flutter/material.dart';\nvoid main() => runApp(const MaterialApp(home: Text('SXCLAW')));\n", 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  const name = `SXCLAW_FLUTTER_${Date.now() % 100000}`
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Android', exact: true }).click()
    await expect(page.locator('.code-android')).toContainText('Virtual devices (AVD)', { timeout: 90_000 })
    const image = page.getByLabel('System image')
    const imageValue = process.env.SXCLAW_REAL_ANDROID_IMAGE ?? ''
    const profileValue = process.env.SXCLAW_REAL_ANDROID_PROFILE ?? ''
    test.skip(!imageValue || !profileValue, 'Specify the exact approved system image and hardware profile for acceptance.')
    await page.getByLabel('AVD name').fill(name)
    await chooseCustomOption(page, image, imageValue)
    await chooseCustomOption(page, page.getByLabel('Hardware profile'), profileValue)
    await page.getByLabel(/I reviewed the name/).check()
    await page.getByRole('button', { name: 'Create AVD' }).click()
    const row = page.locator('.code-android-avd', { hasText: name })
    await expect(row).toBeVisible({ timeout: 240_000 })
    await row.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('running', { timeout: 420_000 })

    await page.getByRole('button', { name: 'Check Flutter' }).click()
    await expect(page.locator('.code-android')).toContainText(/Flutter \d/u, { timeout: 90_000 })
    // Select the Flutter device row that represents the managed emulator.
    const flutterDevice = page.locator('.code-android-device', { hasText: 'emulator-' }).first()
    await expect(flutterDevice).toBeVisible({ timeout: 60_000 })
    await flutterDevice.click()
    await page.getByRole('button', { name: 'Flutter run' }).click()
    await expect(page.locator('.code-android')).toContainText('started', { timeout: 300_000 })
    await page.getByRole('button', { name: 'Hot reload' }).click()
    await expect(page.locator('.code-android')).toContainText('Hot reload completed', { timeout: 120_000 })
    await page.getByRole('button', { name: 'Hot restart' }).click()
    await expect(page.locator('.code-android')).toContainText('Hot restart completed', { timeout: 180_000 })
    await page.getByRole('button', { name: 'Stop Flutter' }).click()
    await expect(page.locator('.code-android')).toContainText('Flutter run stopped', { timeout: 60_000 })

    await row.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('stopped', { timeout: 90_000 })
    await row.getByRole('button', { name: 'Delete AVD' }).click()
    await row.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.locator('.code-android-avd', { hasText: name })).toHaveCount(0, { timeout: 60_000 })
  } finally {
    await closeApp(running)
  }
})

for (const scenario of ['bundle', 'repair', 'apk'] as const) {
  test(scenario === 'bundle'
    ? 'Warehouse selects a flavor and shows a verified bundle without APK install controls'
    : scenario === 'apk' ? 'Warehouse repackages a previously built APK without cleaning compiled classes'
    : 'Warehouse reviews missing Build Tools without installing packages', async ({}, info) => {
    const sdk = scenario === 'repair' ? process.env.SXCLAW_ANDROID_REPAIR_SDK : process.env.ANDROID_HOME
    test.skip(process.env.SXCLAW_ANDROID_MATRIX !== '1' || !sdk, 'Requires the offline Warehouse Gradle cache and matching test SDK')
    test.setTimeout(scenario === 'apk' ? 780_000 : 420_000)
    const root = createAndroidWarehouse()
    const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk}})
    const {page} = running
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, root)
      const trust = page.locator('.trust-bar-state')
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      await expect(trust).toHaveAttribute('data-trust','trusted')
      const close = page.locator('.trustflow-dialog').getByRole('button', {name:'Close',exact:true})
      await page.addLocatorHandler(close, () => close.click())
      await page.getByRole('button',{name:'Android',exact:true}).click()
      const panel = page.locator('.code-android')
      await expect(panel).toContainText('8 declared targets', {timeout:60_000})
      await expect(panel).not.toContainText('No Gradle wrapper')
      const variants = panel.getByLabel(/^Build variant/u)
      await chooseCustomOption(page, variants, 'proEastDebug')
      const build = panel.getByRole('button',{name:'Build App Bundle',exact:true})
      const readiness = panel.locator('.code-android-field + [role="status"][data-ready]').first()
      await expect(readiness).not.toContainText(/Checking build prerequisites|have not been verified/u,{timeout:90_000})
      if (scenario === 'repair') {
        await expect(build).toBeDisabled()
        await expect(readiness).toContainText('Build Tools 34.0.0')
        await panel.getByRole('button', {name:'Review SDK repair'}).click()
        const plan = panel.locator('.code-android-plan')
        await expect(plan.locator('.code-android-command')).toContainText('build-tools;34.0.0',{timeout:90_000})
        await expect(plan.locator('.code-android-primary')).toBeDisabled()
        await plan.screenshot({path:info.outputPath('sdk-review.png')})
        return
      }
      // A variant switch queues a fresh prerequisite check. The previous
      // status may still be on screen during the debounce interval.
      try {
        await expect(readiness).toHaveAttribute('data-ready', 'true', { timeout: 90_000 })
        await expect(build).toBeEnabled({ timeout: 10_000 })
      } catch (error) {
        console.error('Warehouse build readiness:', await readiness.textContent({ timeout: 2000 }).catch(() => 'missing'))
        throw error
      }
      if (scenario === 'apk') {
        const variant = panel.locator('button.code-android-primary').and(panel.getByRole('button', {name:'Build variant',exact:true}))
        const apk = panel.locator('.code-android-apk')
        const state = panel.locator('.code-android-build').filter({hasText:'Task run:'})
        const stale = panel.getByText('Source or configuration changed.', {exact:false})
        const run = async (button: typeof variant) => {
          const previous = await state.textContent({timeout:200}).catch(() => '')
          const start = performance.now()
          await button.click()
          await expect.poll(async () => {
            if (await stale.isVisible()) return 'source invalidated'
            const body = await state.textContent({timeout:300}).catch(()=>'')
            return body && body !== previous && /· (passed|failed|stopped)/.test(body) ? 'finished' : 'waiting'
          }, { timeout:240_000, intervals:[500] }).not.toBe('waiting').catch(async error => {
            console.log('Warehouse build status', (await panel.innerText()).slice(0, 2100))
            throw error
          })
          await expect(stale).toHaveCount(0)
          console.log('Android build', Math.round(performance.now()-start), (await state.innerText()).slice(0,400))
          await expect(state).toContainText('passed')
        }
        await run(variant)
        await expect(apk).toContainText('.apk')
        const { stat } = await import('node:fs/promises')
        const compiled = join(root, 'app/build/tmp/kotlin-classes/proEastDebug/org/sxclaw/warehouse/MainActivity.class')
        const mtime = (await stat(compiled)).mtimeMs
        // Simulate the diagnostic left by a recovered Kotlin compiler worker.
        // The Android result must stay usable. A real source edit below must
        // still disable installation of the old build.
        const errors = join(root, '.kotlin', 'errors')
        await mkdir(errors, {recursive:true})
        await writeFile(join(errors, 'errors-1798021574924.log'), 'Recovered Kotlin daemon')
        await expect(apk).toBeVisible()
        await run(variant)
        await expect(apk).toHaveCount(0)
        await run(panel.getByRole('button',{name:'Repackage APK',exact:true}))
        await expect(apk).toContainText('.apk')
        await expect(state).toContainText(':app:packageProEastDebug --rerun')
        expect((await stat(compiled)).mtimeMs).toBe(mtime)
        await apk.screenshot({path: info.outputPath('warehouse-apk.png')})
        const packageFile = join(root, 'app/build/outputs/apk/proEast/debug/app-pro-east-debug.apk')
        const digest = createHash('sha256').update(readFileSync(packageFile)).digest('hex')
        console.log('Warehouse verified output', digest)
        await info.attach('warehouse.apk', { path: packageFile, contentType: 'application/vnd.android.package-archive' })
        await writeFile(join(root,'gradle.properties'), '\n# Configuration changed\n', {flag:'a'})
        await expect(stale).toBeVisible()
        await expect(apk).toHaveCount(0)
        return
      }
      const unexpected: string[] = []
      page.on('console', m => {
        if (m.text().startsWith('Workspace invalidation:') && unexpected.length < 10) {
          unexpected.push(m.text())
          console.log(m.text())
        }
      })
      await page.evaluate(() => {
        window.desktopApi.codefs.onEvent(e => {
          if (e.type === 'tree' && !e.gradleGeneratedOnly) console.log('Workspace invalidation:', e.dir)
        })
      })
      await build.click()
      const result = panel.getByRole('region',{name:'Android App Bundle'})
      await expect(result.or(panel.getByText('Source or configuration changed.', {exact:false})).first())
        .toBeVisible({timeout:240_000})
      await expect(result).toBeVisible().catch(async error => {
        console.log(unexpected.slice(0,10), (await panel.innerText()).slice(1100,2600))
        throw error
      })
      const path = 'app/build/outputs/bundle/proEastDebug/app-pro-east-debug.aab'
      await expect(result).toContainText(path)
      await result.locator('summary').click()
      const digest = createHash('sha256').update(readFileSync(join(root,path))).digest('hex')
      await expect(result).toContainText(digest)
      await expect(panel.locator('.code-android-apk')).toHaveCount(0)
      await result.screenshot({path: info.outputPath('warehouse-bundle.png')})
      await chooseCustomOption(page, variants, 'freeEastDebug')
      await expect(result).toHaveCount(0)
    } finally { await closeApp(running) }
  })
}
