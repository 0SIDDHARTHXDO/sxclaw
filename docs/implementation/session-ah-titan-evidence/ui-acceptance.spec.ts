import { test, expect } from 'playwright/test'
import { launchApp, enterApp, closeApp } from '../../../tests/e2e/harness'

test('AH UI: scheduler exact-provider control and voice privacy remain reachable', async ({}, testInfo) => {
  const running = await launchApp()
  try {
    const page = running.page
    await enterApp(page)
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    await page.getByRole('button', { name: 'Schedules', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Scheduled tasks', exact: true })).toBeVisible()
    await page.locator('.schedule-add').click()
    const dialog = page.getByRole('dialog')
    await expect(page.locator('.schedule-modal-backdrop')).toHaveCSS('position', 'fixed')
    const bounds = await dialog.boundingBox()
    const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(bounds).not.toBeNull()
    expect(bounds!.height).toBeLessThanOrEqual(viewport.height - 40)
    await expect(dialog.getByLabel('Model', { exact: true })).toHaveRole('combobox')
    await expect(dialog.getByLabel('Model', { exact: true })).toContainText('Automatic only with one configured provider')
    await dialog.getByLabel('Name', { exact: true }).fill('AH UI draft')
    await dialog.getByRole('button', { name: 'Cron', exact: true }).click()
    await dialog.getByLabel('Cron expression', { exact: true }).fill('0 0 8 * * *')
    await dialog.getByRole('button', { name: 'Validate and preview', exact: true }).click()
    await expect(dialog.getByText('Next 5 runs', { exact: true })).toBeVisible()
    const scheduleShot = testInfo.outputPath('schedule-exact-provider.png')
    await page.screenshot({ path: scheduleShot })
    await testInfo.attach('Schedule model and cron preview', { path: scheduleShot, contentType: 'image/png' })
    await dialog.getByLabel('Model', { exact: true }).scrollIntoViewIfNeeded()
    await expect(dialog.getByRole('button', { name: 'Save task', exact: true })).toBeEnabled()
    const controlsShot = testInfo.outputPath('schedule-controls.png')
    await page.screenshot({ path: controlsShot })
    await testInfo.attach('Schedule accessible controls', { path: controlsShot, contentType: 'image/png' })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: 'Meeting Notes', exact: true }).click()
    await expect(page.getByText(/Browser dictation may send audio to its speech service/)).toBeVisible()
    const voiceShot = testInfo.outputPath('meeting-privacy.png')
    await page.screenshot({ path: voiceShot })
    await testInfo.attach('Meeting recording privacy', { path: voiceShot, contentType: 'image/png' })
  } finally {
    await closeApp(running)
  }
})
