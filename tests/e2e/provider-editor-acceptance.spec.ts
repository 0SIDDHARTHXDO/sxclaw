import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('account forms, provider setup and an editable JSON lightbulb in the packaged workspace', async ({}, info) => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-provider-editor-'))
  const file = join(root, 'config.json')
  await writeFile(file, '{\n        "enabled": true,\n}\n')
  // Hosted sign-in is disabled in offline E2E mode. Use the release entry point.
  const running = await launchApp({ env: { OPENASSIST_E2E: '0' } })
  const { page } = running
  try {
    await page.getByRole('tab', { name: 'Sign up', exact: true }).click()
    await expect(page.locator('.auth-form input[type=password]')).toHaveAttribute('autocomplete', 'new-password')
    await page.getByRole('button', { name: 'Create account', exact: true }).click()
    await expect(page.locator('.auth-form [role=alert]')).toBeVisible()
    await page.getByRole('tab', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('.auth-form input[type=password]')).toHaveAttribute('autocomplete', 'current-password')
    await expect(page.getByRole('button', { name: 'Sign in with email', exact: true })).toBeVisible()
    await enterApp(page)
    await page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true }).click()
    const dialog = page.locator('.model-setup-dialog')
    await expect(dialog.getByRole('heading', { name: 'Local and custom endpoints' })).toBeVisible()
    await dialog.screenshot({ path: info.outputPath('provider-library.png') })
    await dialog.getByRole('button', { name: 'Custom endpoint', exact: true }).click()
    const form = page.locator('.provider-connection')
    await form.getByText('Advanced reasoning compatibility', { exact: true }).click()
    await expect(form.getByLabel('Base URL', { exact: true })).toBeVisible()
    await expect(form.getByRole('button', { name: 'Save securely' })).toBeInViewport()
    await form.screenshot({ path: info.outputPath('provider-connection.png') })
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Close model setup' }).click()
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const closeSetup = page.locator('.trustflow-dialog').getByRole('button', { name: 'Close', exact: true })
    await page.addLocatorHandler(closeSetup, () => closeSetup.click())
    await page.locator('.code-tree').getByText('config.json', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.locator('.view-line').filter({ hasText: 'enabled' }).click()
    await page.keyboard.press('End')
    const bulb = editor.locator('.lightBulbWidget:visible, [class*="codicon-gutter-lightbulb"]:visible').first()
    await expect(bulb).toBeVisible({ timeout: 15_000 })
    await bulb.click()
    await expect(page.locator('.action-widget').getByText('Remove trailing comma', { exact: true })).toBeVisible()
    await page.keyboard.press('Enter')
    await page.locator('.code-save-button').click()
    await expect.poll(() => readFile(file, 'utf8')).toBe('{\n        "enabled": true\n}\n')
  } finally {
    // Normal startup uses native prompts. Release this test window even when an
    // assertion interrupts a dirty edit and no user is present to answer it.
    await running.app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
    }).catch(() => undefined)
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
