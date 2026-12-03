import { expect, test } from 'playwright/test'

test('runtime setup suspends project consent without dismissing or approving it', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/tests/ui/setup-review.html?en&suspended')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Finish runtime setup' }).click()
  await expect(page.getByRole('dialog').locator('.trustflow-row')).toHaveCount(12)
  expect(await page.evaluate(() => (window as unknown as { setupCalls: unknown[] }).setupCalls)).toEqual([])
  await expect(page.getByRole('button', { name: 'Approve selected tools', exact: true })).toBeDisabled()
})

for (const language of ['en', 'hi']) {
  test(`setup review keeps actions visible and disclosures readable (${language})`, async ({ page }, testInfo) => {
    await page.addInitScript(() => sessionStorage.clear())
    for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080]]) {
      await page.setViewportSize({ width, height })
      await page.goto(`http://127.0.0.1:4173/tests/ui/setup-review.html?${language}`)
      const dialog = page.getByRole('dialog')
      await expect(dialog.locator('.trustflow-row')).toHaveCount(12)
      expect(await dialog.evaluate(element => element.parentElement?.parentElement === document.body)).toBe(true)
      const approve = dialog.getByRole('button', { name: 'Approve selected tools', exact: true })
      await expect(approve).toBeInViewport()
      await expect(approve).toBeDisabled()
      await expect(dialog.locator('input:checked')).toHaveCount(0)
      await dialog.locator('summary').first().click()
      await expect(dialog.locator('details').first()).toHaveAttribute('open', '')
      const geometry = await dialog.evaluate(element => {
        const content = element.querySelector('.trustflow-content')!
        return { overflow: element.scrollWidth - element.clientWidth, bodyOverflow: content.scrollWidth - content.clientWidth, scrolls: content.scrollHeight > content.clientHeight }
      })
      expect(geometry).toEqual({ overflow: 0, bodyOverflow: 0, scrolls: true })
      await dialog.locator('.trustflow-row input').first().check()
      await expect(approve).toBeDisabled()
      await dialog.locator('label.trustflow-note input').check()
      await expect(approve).toBeEnabled()
      await dialog.locator('.trustflow-content').evaluate(element => { element.scrollTop = element.scrollHeight })
      await expect(approve).toBeInViewport()
      await expect(dialog.getByRole('heading')).toBeInViewport()
      await page.screenshot({ path: testInfo.outputPath(`setup-${language}-${width}.png`) })
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  })
}
