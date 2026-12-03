/**
 * Performance & Storage E2E — real metrics surface + cleanup scope proof.
 *
 * The panel must show measured process/storage numbers, and "clean up disposable
 * data" must delete ONLY the app's downloads/temp while keeping installed bytes.
 */

import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('shows real measurements and cleans only disposable data', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page, profile } = running
  const artifactsDir = join(profile, 'store', 'artifacts')
  const toolchainsDir = join(profile, 'store', 'toolchains')
  try {
    await enterApp(page)

    // Prepare evidence: one disposable download and one INSTALLED-looking file.
    await mkdir(join(artifactsDir, 'job-e2e'), { recursive: true })
    await writeFile(join(artifactsDir, 'job-e2e', 'archive.zip'), Buffer.alloc(8 * 1024, 7))
    await mkdir(toolchainsDir, { recursive: true })
    await writeFile(join(toolchainsDir, 'keep-me.bin'), Buffer.from('installed runtime data'))

    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Environment', exact: true }).click()
    await page.getByRole('tab', { name: 'Performance', exact: true }).click()

    const panel = page.locator('.env-perf')
    await expect(panel).toBeVisible({ timeout: 20_000 })
    await expect(panel).toContainText('Performance & storage')
    // Real memory measurement (formatBytes output, not a placeholder dash).
    await expect(panel.locator('.env-perf-card').first()).toContainText(/\d+(\.\d+)?\s?(B|KB|MB|GB)/)
    // Real areas: the managed toolchains row and the workspace row exist.
    await expect(panel).toContainText('Managed toolchains')
    await expect(panel).toContainText('Workspace')

    // Cleanup: the archive goes, the installed file stays.
    await panel.getByRole('button', { name: 'Clean up disposable data', exact: true }).click()
    await expect(panel.getByText(/Freed/)).toBeVisible({ timeout: 15_000 })
    expect(existsSync(join(artifactsDir, 'job-e2e', 'archive.zip'))).toBe(false)
    expect(existsSync(join(toolchainsDir, 'keep-me.bin'))).toBe(true)
  } finally {
    await closeApp(running, false)
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
})
