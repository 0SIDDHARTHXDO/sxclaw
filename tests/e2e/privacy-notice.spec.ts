import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp } from './harness'

test('privacy notice reads offline from sign-in and About with keyboard dismissal', async ({}, info) => {
  const running = await launchApp()
  const { page } = running
  try {
    const open = async () => {
      const button = page.getByRole('button', { name: 'Privacy policy', exact: true })
      await button.click({ timeout: 45_000 })
      const dialog = page.getByRole('dialog', { name: 'Privacy policy' })
      await expect(dialog).toBeVisible()
      await expect(dialog.locator('section')).toHaveCount(7)
      await expect(dialog).toContainText('Computer Use')
      await expect(dialog).toContainText('Privacy requests')
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
      await dialog.locator('article').focus()
      await page.keyboard.press('End')
      await expect.poll(() => dialog.locator('article').evaluate(e => e.scrollTop + e.clientHeight >= e.scrollHeight - 2)).toBe(true)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(button).toBeFocused()
    }
    await open()
    await enterApp(page)
    const side = page.locator('.right-panel')
    const about = side.getByRole('tab', { name: 'About', exact: true })
    if (!(await about.isVisible())) await side.locator('button').first().click()
    await about.click()
    const founder = side.getByRole('region', { name: 'Founder & Developer' })
    await expect(founder.getByRole('heading', {name: 'Siddharth'})).toBeVisible()
    await expect(founder.locator('blockquote')).toContainText('your code')
    await expect(side.getByRole('button',{ name: /Check for updates/i })).toBeEnabled()
    await expect(side.locator('.sx-about-brand small')).toContainText(/v\d+\.\d+\.\d+/)
    expect(await founder.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({path: info.outputPath('about.png')})
    await open()
  } finally { await closeApp(running) }
})
