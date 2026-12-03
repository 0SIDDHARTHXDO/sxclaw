import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { chooseCustomOption } from './custom-select'

// Explicit disposable fixture, generated/restored with the real SDK beforehand.
// No Flutter, adapter, build, device or debug response is mocked.
test('Flutter desktop app: breakpoint, saved edit, hot reload and restart', async ({}, info) => {
  const workspace = process.env.SXCLAW_REAL_FLUTTER_PROJECT
  const device = process.env.SXCLAW_REAL_FLUTTER_DEVICE
  test.skip(!workspace || !device, 'Requires an explicitly selected disposable Flutter fixture and target.')
  test.setTimeout(480_000)
  const sourcePath = resolve(workspace!, 'lib/main.dart')
  const original = await readFile(sourcePath, 'utf8')
  expect(original).toContain('final counter = 7;')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace! } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => { await window.desktopApi.workspace.choose() })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page)
    await openFolder(page, workspace!)
    if (!await page.locator('.code-tree').isVisible()) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('lib', { exact: true }).click()
    await page.locator('.code-tree').getByText('main.dart', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor')
    await expect(editor).toBeVisible()
    await page.locator('.code-monaco-host .view-line').nth(4).click()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await page.getByRole('button', { name: 'Flutter', exact: true }).click()
    await expect(page.locator('.code-debug-dotnet-status')).toHaveAttribute('data-sdk', 'true', { timeout: 90_000 })
    await expect(page.locator('#code-debug-flutter-project')).toHaveAttribute('data-value', '.')
    await chooseCustomOption(page, page.locator('#code-debug-flutter-device'), device!)
    const launch = page.getByRole('button', { name: 'Launch Flutter debugger' })
    await expect(launch).toBeEnabled({ timeout: 90_000 })
    await launch.click()
    const session = page.locator('.code-debug-session').first()
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'lib/main.dart:5', { timeout: 240_000 })
    const counter = session.locator('.code-debug-var', { hasText: 'counter' }).locator('.code-debug-var-value')
    await expect(counter).toHaveText('7')
    await session.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'running')

    // Edit the existing assignment through Monaco, preserving the breakpoint.
    await page.locator('.code-monaco-host .view-line').nth(3).click()
    await page.keyboard.press('Control+Home')
    for (let line = 0; line < 3; line++) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.insertText('8')
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(sourcePath, 'utf8')).toContain('final counter = 8;')
    const reload = session.getByRole('button', { name: 'Hot reload', exact: true })
    await reload.click()
    await expect(session.locator('.code-debug-output')).toContainText(/Reloaded\s+\d+/u, { timeout: 120_000 })
    await expect(reload).toBeEnabled({ timeout: 120_000 })
    await session.getByRole('button', { name: 'Hot restart', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'stopped', { timeout: 120_000 })
    await expect(counter).toHaveText('8', { timeout: 120_000 })
    await expect(session.locator('.code-debug-frame').first()).toHaveAttribute('title', 'lib/main.dart:5')
    await page.screenshot({ path: info.outputPath('flutter-restarted-breakpoint.png') })
    await session.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(session).toHaveAttribute('data-state', 'disconnected', { timeout: 30_000 })
  } finally {
    await closeApp(running, false)
    await writeFile(sourcePath, original)
  }
})
