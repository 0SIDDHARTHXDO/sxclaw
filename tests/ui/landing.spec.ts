import { expect, test } from 'playwright/test'

test('entry exposes recovery failures without existing creations and supports retry', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/tests/ui/landing.html?failure')
  await expect(page.getByRole('alert')).toHaveText('Project recovery service unavailable')
  await page.locator('.code-creations button').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const width of [1440, 800, 480]) {
  test(`entry fits ${width}px with readable recent projects and working workflow selection`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`http://127.0.0.1:4173/tests/ui/landing.html${width === 480 ? '?hi' : ''}`)
    await expect(page.locator('.code-entry-goal')).toHaveCount(10)
    const android = page.locator('.code-entry-goal').nth(5)
    await android.click()
    await expect(android).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.code-entry-language')).toHaveCount(1)
    await android.focus()
    await expect(android).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const row = page.locator('.code-recent-row')
    await row.scrollIntoViewIfNeeded()
    const bounds = await row.boundingBox()
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    await page.locator('.code-entry').evaluate(el => { el.scrollTop = 0 })
    await page.screenshot({ path: info.outputPath('entry.png'), fullPage: true })
  })
}


test('interrupted creation actions recover after rejected IPC and serialize controls', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/tests/ui/landing.html?pending')
  const resume = page.getByRole('button', { name: 'Resume', exact: true })
  const forget = page.getByRole('button', { name: 'Forget', exact: true })
  await resume.click()
  await expect(forget).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveText('Resume service unavailable')
  await expect(resume).toBeEnabled()
  await forget.click()
  await expect(page.getByRole('alert')).toHaveText('Forget service unavailable')
  await expect(forget).toBeEnabled()
})
