/**
 * Real mounted Runs UI -> typed preload/IPC -> SQLite + checkpoint blob store.
 * Offline fixture evidence only: no provider, model, or agent execution claim.
 */
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp, type RunningApp } from './harness'
import {
  CHECKPOINT_RUN_ID, CHECKPOINT_TASK_TITLE, CHANGED_BYTES, createCheckpointFixture,
  EXTERNAL_BYTES, KEEP_BYTES, KEEP_PATH, ORIGINAL_BYTES, RESTORE_PATH
} from './checkpoint-fixture'

test('Runs checkpoint: external conflict preserves bytes, fresh selected review restores exactly', async ({}, testInfo) => {
  const fixture = await createCheckpointFixture()
  let running: RunningApp | undefined
  try {
    running = await launchApp({ profile: fixture.profile })
    const { page } = running
    await enterApp(page)
    // Existing typed production API establishes the workspace without a native
    // folder picker. No state injection; all subsequent review/revert is UI-driven.
    const opened = await page.evaluate((path) => window.desktopApi.codefs.openFolder({ path }), fixture.workspace)
    expect(opened.ok).toBe(true)

    // Navigate the real panel's roving tab strip by keyboard. The strip now opens on
    // Runs (device/engine tabs moved to the Computer workspace in M34), so the roving
    // step is Runs → Memory and the ledger assertions below use Runs itself.
    const runsTab = page.getByRole('tab', { name: 'Runs', exact: true })
    await runsTab.focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: 'Memory', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(runsTab).toBeFocused()
    await expect(runsTab).toHaveAttribute('aria-selected', 'true')
    const panel = page.getByRole('tabpanel', { name: 'Runs', exact: true })
    const run = panel.getByRole('option', { name: new RegExp(CHECKPOINT_TASK_TITLE.replace(/[()]/g, '\\$&')) })
    await expect(run).toContainText('Stopped')
    await run.focus()
    await page.keyboard.press('Enter')
    await expect(run).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByRole('heading', { name: CHECKPOINT_TASK_TITLE, exact: true })).toBeVisible()
    await expect(panel.getByRole('log', { name: 'Events' })).toContainText('checkpoint · created')
    await expect(panel.getByRole('region', { name: 'Checkpoints' })).toContainText(fixture.checkpointId)

    const review = panel.getByRole('button', { name: 'Review revert', exact: true })
    await review.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Review revert', exact: true })
    await expect(dialog).toBeVisible()
    const restore = dialog.getByRole('checkbox', { name: new RegExp(RESTORE_PATH) })
    const keep = dialog.getByRole('checkbox', { name: new RegExp(KEEP_PATH) })
    await expect(restore).toBeChecked()
    await expect(keep).toBeChecked()
    await expect(restore).toHaveAccessibleName(RESTORE_PATH)
    await expect(dialog).toContainText('Changed since checkpoint · current → restore')
    await expect(dialog).toContainText('Shell, network, package, and other external side effects cannot be reverted by a file checkpoint.')
    // Review is metadata-only; it must not expose original or current contents.
    await expect(dialog).not.toContainText('Original checkpoint bytes')
    await expect(dialog).not.toContainText('Changed after the snapshot')
    expect(await readFile(join(fixture.workspace, RESTORE_PATH))).toEqual(CHANGED_BYTES)

    // The same dialog node survives loading. Tab wraps within it and Escape
    // returns focus to the original opener, with the background inert.
    const confirm = dialog.getByRole('button', { name: 'Revert selected files', exact: true })
    await confirm.focus()
    await page.keyboard.press('Tab')
    await expect(restore).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(review).toBeFocused()
    await page.keyboard.press('Enter')
    // Reopening is async and the initial checkbox defaults appear before the new
    // review token arrives. Wait for that exact token, otherwise the external
    // change can be observed BY the review and correctly becomes the new baseline.
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('checkbox')).toHaveCount(2)
    await expect(confirm).toBeEnabled()
    await expect(restore).toBeChecked()

    // Mutate from outside Electron only AFTER the UI obtained its review token.
    await writeFile(join(fixture.workspace, RESTORE_PATH), EXTERNAL_BYTES)
    await confirm.focus()
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('alert')).toContainText(`The file changed after review: ${RESTORE_PATH}. Review the checkpoint again.`)
    await expect(dialog).toBeVisible()
    expect(await readFile(join(fixture.workspace, RESTORE_PATH))).toEqual(EXTERNAL_BYTES)
    expect(await readFile(join(fixture.workspace, KEEP_PATH))).toEqual(KEEP_BYTES)
    let detail = await page.evaluate((id) => window.desktopApi.runs.get({ id }), CHECKPOINT_RUN_ID)
    expect(detail.ok && detail.data.events.filter((event) => event.type === 'checkpoint.reverted')).toEqual([])

    // Close the stale review and deliberately obtain a fresh token, then select
    // only restore.txt. Selection changes invalidate the token and require an
    // explicit re-review. Unselected rows remain visible and can be selected again.
    await page.keyboard.press('Escape')
    await expect(review).toBeFocused()
    await page.keyboard.press('Enter')
    // Reopening is async (it re-requests the review token). Wait for the dialog to be back
    // before driving its checkboxes — otherwise a slow reopen intermittently loses the dialog.
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('checkbox')).toHaveCount(2)
    await expect(keep).toBeChecked()
    await keep.focus()
    await page.keyboard.press('Space')
    await expect(dialog.getByRole('checkbox')).toHaveCount(2)
    await expect(restore).toBeChecked()
    await expect(keep).not.toBeChecked()
    await expect(confirm).toBeDisabled()
    await restore.uncheck()
    await expect(dialog.getByRole('button', { name: 'Review selected files', exact: true })).toBeDisabled()
    await restore.check()
    await dialog.getByRole('button', { name: 'Review selected files', exact: true }).click()
    await expect(confirm).toBeEnabled()
    await confirm.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(panel.getByRole('status')).toHaveText('Selected files were restored from the checkpoint.')
    await expect(review).toBeFocused()
    expect(await readFile(join(fixture.workspace, RESTORE_PATH))).toEqual(ORIGINAL_BYTES)
    expect(await readFile(join(fixture.workspace, KEEP_PATH))).toEqual(KEEP_BYTES)
    await expect(panel.getByRole('log', { name: 'Events' })).toContainText('checkpoint · reverted')
    detail = await page.evaluate((id) => window.desktopApi.runs.get({ id }), CHECKPOINT_RUN_ID)
    expect(detail.ok).toBe(true)
    if (!detail.ok) throw new Error(detail.error.message)
    expect(detail.data.events.filter((event) => event.type === 'checkpoint.reverted')).toMatchObject([
      { payload: { checkpointId: fixture.checkpointId, fileCount: 1 } }
    ])
  } catch (error) {
    const startup = await readFile(join(fixture.profile, 'logs', 'startup.jsonl'), 'utf8').catch(() => '')
    await testInfo.attach('checkpoint-startup', { body: startup, contentType: 'application/jsonl' })
    throw error
  } finally {
    if (running !== undefined) await closeApp(running, false)
    await rm(fixture.root, { recursive: true, force: true })
  }
})
