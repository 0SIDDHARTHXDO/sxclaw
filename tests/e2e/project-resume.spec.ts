/**
 * Resumable project creation in the real app (PRD PRJ-006).
 *
 * This machine has no .NET SDK, so `csharp-console` creation fails through the REAL
 * `dotnet new` path after the journal row exists. The landing must then show the
 * unfinished attempt, and Resume must retry it and report the honest failure again
 * (never a fake success). On a machine WITH an SDK the creation succeeds, so the test
 * skips — the success/resume path is covered deterministically by the service tests.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp } from './harness'

test('an interrupted creation is listed and resumes honestly', async () => {
  test.setTimeout(180_000)
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-resume-'))
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)

    const created = await page.evaluate(async (parentDir: string) => {
      const api = window.desktopApi as unknown as {
        codefs: { createProject: (input: { name: string; template: string; parentDir: string }) => Promise<{ ok: boolean; error?: { code: string; message: string } }> }
      }
      return await api.codefs.createProject({ name: 'sdk-project', template: 'csharp-console', parentDir })
    }, parent)

    if (created.ok) {
      test.skip(true, 'This machine has a .NET SDK; there is no deterministic creation failure to resume.')
      return
    }

    // The failure is journaled, not swallowed.
    const pending = await page.evaluate(async () => {
      const api = window.desktopApi as unknown as { codefs: { pendingCreations: () => Promise<{ ok: boolean; data?: { creations: Array<{ projectName: string; stage: string }> }; error?: { message: string } }> } }
      return await api.codefs.pendingCreations()
    })
    expect(pending.ok).toBe(true)
    expect(pending.data?.creations.some((entry) => entry.projectName === 'sdk-project' && entry.stage === 'failed')).toBe(true)

    // Reload so the landing fetches the journal on mount (it is the creation dashboard).
    await page.reload()
    await enterApp(page)
    await enterCode(page)
    const section = page.locator('.code-creations')
    await expect(section).toBeVisible({ timeout: 20_000 })
    const row = section.locator('.code-creation-row', { hasText: 'sdk-project' })
    await expect(row).toBeVisible()
    await expect(row).toContainText('failed')
    await expect(row.locator('.code-creation-error')).not.toHaveText('')

    // Resume retries the real scaffold; without an SDK it fails again and says so.
    await row.getByRole('button', { name: 'Resume', exact: true }).click()
    await expect(section.locator('.code-creations-error')).toBeVisible({ timeout: 30_000 })
    await expect(section.locator('.code-creation-row', { hasText: 'sdk-project' })).toContainText('failed')

    // Forget stops tracking the attempt and never deletes the folder silently.
    const forget = section.locator('.code-creation-row', { hasText: 'sdk-project' }).getByRole('button', { name: 'Forget', exact: true })
    await forget.click()
    await expect(section).toHaveCount(0, { timeout: 15_000 })
  } finally {
    await closeApp(running)
    await rm(parent, { recursive: true, force: true })
  }
})
