import { expect, test } from 'playwright/test'

test('installer distinguishes pending and failed status and serializes polls', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/tests/ui/installer-status.html')
  await expect(page.getByRole('status')).toHaveText('Reading download status…')
  // Hold the first response longer than two poll intervals.
  await page.waitForTimeout(1400)
  expect(await page.evaluate(() => (window as any).installerTest.calls())).toBe(1)
  await page.evaluate(() => (window as any).installerTest.settle())
  await expect(page.getByRole('alert')).toContainText('Status service unavailable')
  await expect(page.locator('.installer-empty')).toHaveCount(0)
})
