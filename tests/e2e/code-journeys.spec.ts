/**
 * CODE section end-to-end journeys (PRDIDE §3.3 / §13.3).
 *
 * These are the credential-free, deterministic journeys — they drive the real
 * built app offline (OPENASSIST_E2E=1) with no provider, no network, no model.
 * Model-driven journeys (J2/J3/J4/J5 agent turns, J6 agent-approval, J7
 * commit-message, J10 stop) cannot run credential-free and are covered by unit
 * + integration and the nightly real-model smoke, not faked here (see §13.3 /
 * FINAL_REPORT.txt).
 */

import { expect, test } from 'playwright/test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, closeApp, enterApp, enterCode, openFolder, makeFixtureRepo } from './harness'

test.describe('CODE journeys — offline & deterministic', () => {
  test('J1/J8: open a folder, edit a file, save, and the change lands on disk (offline)', async () => {
    const repo = await makeFixtureRepo()
    const running = await launchApp()
    const { page } = running
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, repo)

      // The tree renders the real fixture.
      const tree = page.locator('.code-tree')
      await expect(tree.getByText('README.md', { exact: true })).toBeVisible()
      await expect(tree.getByText('package.json', { exact: true })).toBeVisible()

      // Navigate into src/ and open index.js.
      await tree.getByText('src', { exact: true }).click()
      const indexRow = tree.getByText('index.js', { exact: true })
      await expect(indexRow).toBeVisible({ timeout: 10_000 })
      await indexRow.click()

      // Monaco loads lazily with the file's real content. The active path moved into the
      // real breadcrumb trail; the file crumb title retains the full workspace-relative path.
      await expect(page.locator('.code-crumb[data-file="true"]'))
        .toHaveAttribute('title', 'src/index.js', { timeout: 25_000 })
      await expect(page.locator('.code-monaco-host')).toContainText('42', { timeout: 25_000 })

      // A real edit: select all, replace the line.
      await page.locator('.code-monaco-host .monaco-editor').click()
      await page.keyboard.press('Control+A')
      await page.keyboard.type('export const answer = 43')

      // Dirty is shown, then Save clears it.
      await expect(page.locator('.code-file-dirty-badge')).toBeVisible()
      await page.locator('.code-save-button').click()
      await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0, { timeout: 10_000 })

      // The edit is genuinely persisted through codefs, not just in the UI.
      const onDisk = await readFile(join(repo, 'src', 'index.js'), 'utf8')
      expect(onDisk).toContain('answer = 43')
      expect(onDisk).not.toContain('answer = 42')
    } finally {
      await closeApp(running)
      await rm(repo, { recursive: true, force: true })
    }
  })

  test('J9: reopening the same profile restores the workspace and its open tab', async () => {
    const repo = await makeFixtureRepo()
    const profile = await mkdtemp(join(tmpdir(), 'sxclaw-e2e-resume-'))

    // Session 1 — open the folder, open a tab, let the layout persist.
    const first = await launchApp({ profile })
    try {
      await enterApp(first.page)
      await enterCode(first.page)
      await openFolder(first.page, repo)
      await first.page.locator('.code-tree').getByText('README.md', { exact: true }).click()
      await expect(first.page.locator('.code-tab-name', { hasText: 'README.md' })).toBeVisible()
      await first.page.waitForTimeout(900) // debounced setUiState (200ms) + IPC round-trip
    } finally {
      await closeApp(first, false) // keep the profile on disk
    }

    // Session 2 — same profile: the workspace and tab come back with no folder pick.
    const second = await launchApp({ profile })
    try {
      await enterApp(second.page)
      await enterCode(second.page)
      await expect(second.page.locator('.code-ide')).toBeVisible({ timeout: 25_000 })
      await expect(second.page.locator('.code-tree').getByText('README.md', { exact: true }))
        .toBeVisible({ timeout: 25_000 })
      await expect(second.page.locator('.code-tab-name', { hasText: 'README.md' }))
        .toBeVisible({ timeout: 25_000 })
    } finally {
      await closeApp(second, true) // remove now
      await rm(repo, { recursive: true, force: true })
    }
  })

  test('§13.5 / FR-CODE-069: force-push is a locked, non-toggleable guarantee', async () => {
    const repo = await makeFixtureRepo()
    const running = await launchApp()
    const { page } = running
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, repo)

      await page.getByRole('button', { name: 'Code settings' }).click()
      const dialog = page.getByRole('dialog', { name: 'Code settings' })
      await expect(dialog).toBeVisible()
      await dialog.getByRole('tab', { name: 'Git' }).click()

      const lock = dialog.locator('.code-settings-row-locked input[type="checkbox"]')
      await expect(lock).toBeChecked()
      await expect(lock).toBeDisabled()
    } finally {
      await closeApp(running)
      await rm(repo, { recursive: true, force: true })
    }
  })
})
