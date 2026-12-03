import { expect, test } from 'playwright/test'

// Rendered token acceptance of the real shared controls in both supported themes.
test('custom selection popup inherits the parent light or OBSIDIAN dark theme', async ({ page }, testInfo) => {
  await page.goto('http://127.0.0.1:4173/tests/ui/select-menu.html')
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    await page.getByRole('button', { name: 'Numeric value', exact: true }).click()
    const surface = page.locator('[data-ap-dropdown-popup="true"]:not([aria-hidden="true"])')
    await expect(surface).toBeVisible()
    await expect(surface).toHaveAttribute('data-state', 'open')
    const style = await surface.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }))
    expect(style.background).toBe(theme === 'dark' ? 'rgb(43, 48, 55)' : 'rgb(255, 255, 255)')
    expect(style.color).toBe(theme === 'dark' ? 'rgb(232, 234, 237)' : 'rgb(36, 36, 36)')
    await page.screenshot({ path: testInfo.outputPath(`dropdown-${theme}.png`) })
    await page.keyboard.press('Escape')
    await expect(surface).toHaveCount(0)
  }
})
