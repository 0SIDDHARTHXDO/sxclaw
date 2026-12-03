import { test, expect } from 'playwright/test'
import { launchApp, enterApp, closeApp } from './harness'

test('AH UI: scheduler exact-provider control remains reachable', async ({}, testInfo) => {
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
    const model = dialog.getByRole('button', { name: 'Model', exact: true })
    await expect(model).toHaveAttribute('aria-haspopup', 'listbox')
    await model.click()
    const options = page.getByRole('listbox', { name: 'Model', exact: true })
    await options.getByRole('option', { name: 'Automatic only with one configured provider' }).click()
    await expect(options).toBeHidden()
    await expect(model).toContainText('Automatic only with one configured provider')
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
  } finally {
    await closeApp(running)
  }
})
