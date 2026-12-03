import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, openSitePreview } from './harness'

test('warehouse project builds and reconciles inventory, previews it and saves an editor change', async ({}, info) => {
  test.setTimeout(300_000)
  const folder = await mkdtemp(join(tmpdir(), 'sxclaw-warehouse-'))
  try {
    await cp(resolve(import.meta.dirname, '../../examples/warehouse-audit'), folder, {
      recursive: true, filter: file => !['data', 'summary.json'].includes(basename(file))
    })
    const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: folder } })
    const { page } = running
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, folder)
      const trust = page.locator('.trust-bar-state')
      await expect(trust).toBeEnabled()
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      await expect(trust).toHaveAttribute('data-trust', 'trusted')
      await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
      for (const [task, output] of [
        ['build', '98304 unique movements'], ['test', 'receipts, transfers and shipments'],
        ['audit', 'SQL verified 256 depots, 98304 unique movements and 654208 units.']
      ]) {
        await page.getByRole('button', { name: 'Run: npm run ' + task, exact: true }).first().click()
        const row = page.locator('.code-task-run-row', { hasText: 'npm run ' + task }).first()
        await expect(row).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
        await row.click()
        await expect(page.locator('.code-tasks-output-pre')).toContainText(output)
      }
      const preview = await openSitePreview(page)
      await expect(preview.locator('tbody tr')).toHaveCount(256)
      await preview.getByRole('searchbox').fill('DEPOT-256')
      await expect(preview.locator('tbody tr')).toHaveCount(1)
      await expect(preview.locator('tbody tr')).toContainText('Depot-256')
      await running.page.locator('.sx-web-preview').screenshot({ path: info.outputPath('warehouse-preview.png') })
      await page.getByRole('button', { name: 'Close preview', exact: true }).click()
      await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
      const editor = page.locator('.code-monaco-host .monaco-editor').first()
      await editor.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.insertText('\nVerified depot balances.\n')
      await page.locator('.code-save-button').click()
      await expect.poll(() => readFile(join(folder, 'README.md'), 'utf8')).toContain('Verified depot balances.')
    } finally {
      await closeApp(running)
    }
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
