import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp } from './harness'

test('project setup stays scoped, asks trust first and does nothing on decline', async ({}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-setup-ui-'))
  await writeFile(join(root, 'settings.gradle.kts'), 'rootProject.name = "setup-test"\ninclude(":app")\n')
  await writeFile(join(root, 'build.gradle.kts'), 'plugins { id("com.android.application") version "8.7.3" apply false }\n')
  await mkdir(join(root, 'app/src/main'), { recursive: true })
  await writeFile(join(root, 'app/src/main/AndroidManifest.xml'), '<manifest package="test.setup"/>')
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await enterCode(page)
    await page.evaluate(async (path) => { await window.desktopApi.codefs.openFolder({ path }) }, root)
    const dialog = page.locator('.trustflow-dialog')
    await expect(dialog.getByRole('button', { name: 'Keep read-only', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Keep read-only', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Project setup', exact: true }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Trust folder', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: 'Project setup', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Approve selected tools', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Approve selected tools', exact: true })).toBeDisabled()
    await expect(dialog.locator('input[type="checkbox"]:checked')).toHaveCount(0)
    await expect(dialog).toContainText('JDK')
    await expect(dialog).toContainText('Gradle')
    await expect(dialog).toContainText('Android SDK command-line tools')
    await expect(dialog).not.toContainText('manual-python')
    await page.screenshot({ path: testInfo.outputPath('project-setup-review.png') })
    await dialog.getByRole('button', { name: 'Decline', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Review again / retry', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).toBeHidden()
    const pending = await page.evaluate(async path => window.desktopApi.projectSetup.pending({ workspacePath: path }), root)
    expect(pending.ok).toBe(true)
    if (pending.ok) expect(pending.data.dependencies.filter(row => row.status === 'deferred').length).toBeGreaterThan(0)
    await page.reload()
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.trustflow-dialog')).toBeHidden()
    const reopened = await page.evaluate(async path => window.desktopApi.projectSetup.pending({ workspacePath: path }), root)
    expect(reopened.ok && reopened.data.dependencies.some(row => row.status === 'deferred')).toBe(true)
    const result = await page.evaluate(async () => window.desktopApi.env.installJobs())
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.filter((job) => job.trigger !== 'setup')).toHaveLength(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true }) }
})
