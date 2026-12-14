import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { test, expect } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsix } from './vsix-fixture'

test('wrong file type and damaged VSIX leave Extensions usable for a valid retry', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-retry-vsix-'))
  const source = join(workspace, 'index.js')
  const broken = join(workspace, 'incomplete.vsix')
  await writeFile(source, 'export const value = 42\n')
  await writeFile(broken, 'incomplete archive')
  const valid = buildFixtureVsix(join(workspace, 'valid.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: [source, broken, valid].join(';') } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    const install = page.locator('.code-extensions-install-vsix')
    const error = page.locator('.code-ext-error')
    await install.click()
    await expect(error).toContainText('.vsix file extension')
    await install.click()
    await expect(install).toBeEnabled()
    await expect(error).toBeVisible()
    await expect(error).not.toContainText('.vsix file extension')
    await expect(page.locator('.code-ext-card')).toHaveCount(0)
    await install.click()
    await expect(page.locator('.code-ext-install-status')).toContainText('fixture-explorer')
    await expect(error).toHaveCount(0)
    await expect(page.locator('.code-ext-card')).toHaveCount(1)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 4 })
  }
})

test('Windows file picker installs a local package from Marketplace and cancels from the palette', async () => {
  test.setTimeout(180_000)
  test.skip(process.platform !== 'win32', 'Uses the Windows file chooser')
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-local-vsix-'))
  const archive = buildFixtureVsix(join(workspace, 'Test extension.VSIX'))
  await writeFile(join(workspace, 'index.js'), 'export const value = 42\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: '' } })
  const { page, app } = running
  const ownerPid = await app.evaluate(() => process.pid)
  const choose = (path?: string) => promisify(execFile)('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'windows-vsix-picker.ps1'),
    '-OwnerProcessId', String(ownerPid), ...(path ? ['-PackagePath', path] : [])
  ], { windowsHide: true, timeout: 45_000 })
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    await page.locator('.code-open-marketplace').click()
    await Promise.all([choose(archive), page.getByRole('dialog').getByRole('button', { name: /install .vsix from device/i }).click()])
    await expect(page.locator('.code-ext-install-status')).toContainText('fixture-explorer')
    const card = page.locator('.code-ext-card', { hasText: 'SXCLAW Fixture Explorer' })
    await expect(card).toHaveCount(1)
    await page.keyboard.press('Control+Shift+P')
    await page.locator('.code-palette-input').fill('install .vsix')
    await Promise.all([choose(), page.locator('.code-palette-option', { hasText: /install .vsix from device/i }).click()])
    await expect(page.locator('.code-extensions-install-vsix')).toBeEnabled()
    await expect(card).toHaveCount(1)
    await expect(page.locator('.code-ext-install-status, .code-ext-error')).toHaveCount(0)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 4 })
  }
})
