import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { launchApp, enterApp, enterCode, openFolder, closeApp } from './harness'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
test('R-ENV: native installation picker validates MSVC, project UI builds/runs real C++ and persists selection', async () => {
  test.setTimeout(180000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'MSVC x64 Build Tools are absent; real C++ acceptance requires an installed compiler.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-r-cmake-'))
  const other = await mkdtemp(join(tmpdir(), 'sxclaw-r-other-'))
  await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(RNative LANGUAGES CXX)\nadd_executable(answer main.cpp)\n')
  await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint main(){std::cout << "ui-native-answer=42" << std::endl; return 0;}\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    // Trusting a CMake workspace raises the dependency disclosure once its
    // readiness computes. Defer it through the real Close control (writes the
    // session receipt), so the rest of this journey is not blocked.
    const setupDialog = page.locator('.trustflow-dialog')
    await setupDialog.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined)
    if (await setupDialog.isVisible().catch(() => false)) {
      await setupDialog.getByRole('button', { name: 'Close', exact: true }).click()
      await page.locator('.trustflow-backdrop').waitFor({ state: 'hidden', timeout: 10_000 })
    }
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-languages')).toBeVisible()
    await page.locator('.code-readiness-actions').getByRole('button', { name: /Environment/ }).first().click()
    // Environment opens on its default tab; existing installations live on Runtimes.
    await page.getByRole('tab', { name: /Runtimes/i }).click()
    await expect(page.locator('.toolchain-selections')).toBeVisible({ timeout: 30000 })
    // The Runtimes panel hosts one Toolchain control; NativeSelect renders a button
    // plus hidden inputs sharing the label, so target the trigger button directly.
    const typeTrigger = page.locator('button[aria-label="Toolchain type"]')
    await chooseCustomOption(page, typeTrigger, 'msvc')
    await chooseCustomOption(page, page.locator('button[aria-label="Toolchain scope"]'), 'workspace')
    await page.getByRole('button', { name: 'Select existing installation', exact: true }).click()
    await expect(page.locator('.toolchain-selection-status')).toContainText('Installation validated', { timeout: 15000 })
    await expect(page.locator('.toolchain-selection-status')).toContainText('19.44')
    await mkdir(join(process.cwd(), 'docs/implementation/session-r-evidence'), { recursive: true })
    const selectionImage = await running.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-r-evidence/toolchain-selection.png'), Buffer.from(selectionImage, 'base64'))
    const selected = await page.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(selected.ok).toBe(true)
    await page.reload(); await enterApp(page)
    const persisted = await page.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(persisted.ok && persisted.data.entries.some((row) => row.role === 'msvc' && row.source === 'workspace')).toBe(true)
    await page.keyboard.press('Escape')
    // Close the settings overlay if it survived reload, then reach the actual project tools.
    const settingsClose = page.locator('.settings-close, .app-settings-close')
    if (await settingsClose.first().isVisible().catch(() => false)) await settingsClose.first().click()
    await page.getByRole('button', { name: 'Code', exact: true }).click()
    // The CMake readiness computes after the section mounts and raises the
    // dependency disclosure. Dismiss it through the real Close control — Close
    // defers the entries and writes the session receipt, so it stays dismissed.
    const raisedDialog = page.locator('.trustflow-dialog')
    // The disclosure raises asynchronously once CMake readiness computes — wait for
    // it, then defer through the real Close control (writes the session receipt).
    await raisedDialog.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined)
    if (await raisedDialog.isVisible().catch(() => false)) {
      await raisedDialog.getByRole('button', { name: 'Close', exact: true }).click()
      await page.locator('.trustflow-backdrop').waitFor({ state: 'hidden', timeout: 10_000 })
    }
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    if (!await page.locator('.code-languages').isVisible()) await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    const project = page.locator('.development-project[data-kind="cmake"]')
    await expect(project).toContainText('RNative')
    for (const [button, label] of [['Configure', 'Configure RNative'], ['Build', 'build RNative'], ['Run', 'Run RNative']] as const) {
      await project.getByRole('button', { name: button, exact: true }).click()
      await expect(page.locator('.code-task-run-row').filter({ hasText: label }).first()).toHaveAttribute('data-state', 'passed', { timeout: 60000 })
    }
    await expect(project.locator('dl')).toContainText('Multi-config')
    await expect(page.locator('.status-env')).toContainText('19.44')
    await page.locator('.code-task-run-row').filter({ hasText: 'Run RNative' }).first().click()
    await expect(page.locator('.code-tasks-output')).toContainText('ui-native-answer=42')
    const buildImage = await running.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-r-evidence/native-build-run.png'), Buffer.from(buildImage, 'base64'))
    await openFolder(page, other)
    const unrelated = await page.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(unrelated.ok && unrelated.data.entries.find((row) => row.role === 'msvc')?.source).toBe('auto')
    await openFolder(page, root)
    const reset = await page.evaluate(() => window.desktopApi.env.resetToolchain({ role: 'msvc', scope: 'workspace' }))
    expect(reset.ok && reset.data.entries.find((row) => row.role === 'msvc')?.source).toBe('auto')
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10 }); await rm(other, { recursive: true, force: true, maxRetries: 10 }) }
})

test('R-ENV: an invalid existing installation leaves configuration unchanged', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-r-invalid-'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: root } })
  try {
    await enterApp(running.page); await enterCode(running.page); await openFolder(running.page, root)
    const result = await running.page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'dotnet', scope: 'workspace' }))
    expect(result.ok).toBe(false)
    const state = await running.page.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(state.ok && state.data.entries.every((row) => row.source === 'auto')).toBe(true)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10 }) }
})
