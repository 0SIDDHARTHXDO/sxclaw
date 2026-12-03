import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp, type RunningApp } from './harness'

/** Real UI/IPC/SQLite and native-save file writer. Only the native chooser is
 * automated; no provider execution or learned-memory behavior is simulated. */
test('Explicit memory: CRUD, toggles, JSON files and deleted state survive restart', async () => {
  let running: RunningApp | undefined
  let profile: string | undefined
  try {
    running = await launchApp()
    profile = running.profile
    const { page, app } = running
    await enterApp(page)
    await page.getByRole('tab', { name: 'Memory', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Explicit memory', exact: true })
    await expect(panel.getByLabel('Use stored memory', { exact: true })).toBeChecked()
    await panel.getByRole('textbox', { name: 'Memory note', exact: true }).fill('Durable user-authored memory fixture')
    await panel.getByRole('button', { name: 'Add note', exact: true }).click()
    const item = panel.getByRole('listitem').filter({ hasText: 'Durable user-authored memory fixture' })
    await expect(item).toBeVisible()
    // Controlled state follows the IPC acknowledgment, not an optimistic local
    // checkbox flip. Assert the committed state with Playwright's retrying expect.
    await item.getByRole('checkbox', { name: 'Include in future context', exact: true }).click()
    await expect(item.getByRole('checkbox')).not.toBeChecked()
    await item.getByRole('button', { name: 'Edit note', exact: true }).click()
    await panel.getByRole('textbox', { name: 'Memory note', exact: true }).fill('Edited explicit note')
    await panel.getByRole('button', { name: 'Save note', exact: true }).click()
    const edited = panel.getByRole('listitem').filter({ hasText: 'Edited explicit note' })
    await expect(edited.getByRole('checkbox')).not.toBeChecked()

    const exported = join(profile, 'memory-export.json')
    await app.evaluate(({ dialog }, path) => {
      Object.defineProperty(dialog, 'showSaveDialog', { configurable: true, value: async () => ({ canceled: false, filePath: path }) })
    }, exported)
    await panel.getByRole('button', { name: 'Export notes as JSON', exact: true }).click()
    await expect(panel.getByRole('status')).toHaveText(exported)
    expect(JSON.parse(await readFile(exported, 'utf8'))).toEqual({ version: 1, items: [{ text: 'Edited explicit note', enabled: false, scope: 'global' }] })

    await edited.getByRole('button', { name: 'Delete note', exact: true }).click()
    await edited.getByRole('button', { name: 'Confirm delete', exact: true }).click()
    await expect(edited).toHaveCount(0)
    await panel.getByRole('button', { name: 'Undo deletion (10 seconds)', exact: true }).click()
    await expect(edited).toBeVisible()
    await edited.getByRole('button', { name: 'Delete note', exact: true }).click()
    await edited.getByRole('button', { name: 'Confirm delete', exact: true }).click()
    await expect(edited).toHaveCount(0)

    await panel.getByLabel('Import notes from JSON', { exact: true }).setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, items: [{ text: 'Imported explicit fixture', scope: 'global', enabled: true }] })) })
    await panel.getByRole('button', { name: 'Import notes', exact: true }).click()
    await expect(panel.getByRole('listitem').filter({ hasText: 'Imported explicit fixture' })).toBeVisible()
    await panel.getByLabel('Use stored memory', { exact: true }).click()
    await expect(panel.getByLabel('Use stored memory', { exact: true })).not.toBeChecked()

    await closeApp(running, false)
    running = await launchApp({ profile })
    // Offline session/profile state may restore directly through the existing auth gate.
    await enterApp(running.page)
    await running.page.getByRole('tab', { name: 'Memory', exact: true }).click()
    const restored = running.page.getByRole('region', { name: 'Explicit memory', exact: true })
    await expect(restored.getByLabel('Use stored memory', { exact: true })).not.toBeChecked()
    await expect(restored.getByRole('listitem').filter({ hasText: 'Edited explicit note' })).toHaveCount(0)
    await expect(restored.getByRole('listitem').filter({ hasText: 'Imported explicit fixture' })).toBeVisible()
    await expect(restored.getByRole('button', { name: 'Undo deletion (10 seconds)', exact: true })).toHaveCount(0)
  } finally {
    if (running !== undefined) await closeApp(running, false)
    if (profile !== undefined) await rm(profile, { force: true, recursive: true })
  }
})
