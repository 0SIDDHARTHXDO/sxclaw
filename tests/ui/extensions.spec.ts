import { test, expect } from 'playwright/test'
for (const width of [180, 272, 520]) {
  test(`extensions fit a ${width}px sidebar with accessible actions`, async ({ page }, info) => {
    await page.setViewportSize({ width: 900, height: 900 })
    await page.goto(`http://127.0.0.1:4173/tests/ui/extensions.html?width=${width}${width === 180 ? '&hi' : ''}`)
    await expect(page.locator('.code-ext-card')).toBeVisible()
    for (const selector of ['.code-extensions', '.code-extensions-header', '.code-ext-card', '.code-ext-tier1']) {
      expect(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth + 1), selector).toBe(true)
    }
    const description = page.locator('.code-ext-permission-row span').first()
    expect((await description.boundingBox())!.width).toBeGreaterThan(80)
    const permissions = page.locator('.code-ext-permissions input')
    await expect(permissions).toHaveCount(4)
    await permissions.first().uncheck()
    await expect(permissions.first()).not.toBeChecked()
    const approve = page.locator('.code-ext-permission-actions button').first()
    await approve.click()
    await expect(page.locator('.code-ext-permission-row[data-approved="true"]')).toHaveCount(3)
    await page.locator('.code-extensions').evaluate(el => { el.scrollTop = 0 })
    await page.screenshot({ path: info.outputPath('extensions.png') })
  })
}
