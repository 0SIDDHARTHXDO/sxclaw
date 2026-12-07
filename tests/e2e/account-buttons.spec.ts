import {expect,test, type Locator, type Page} from 'playwright/test'
import {closeApp, enterApp, launchApp} from './harness'

async function checkButton(page: Page, button: Locator) {
  await expect(button).toBeVisible()
  await page.mouse.move(0,0)
  const color = () => button.evaluate(node => getComputedStyle(node).backgroundColor)
  const idle = await color()
  await button.hover()
  await expect.poll(color).not.toBe(idle)
  const hover = await color()
  await page.mouse.down()
  try {
    await expect.poll(color).not.toBe(hover)
  } finally {
    await page.mouse.move(0,0)
    await page.mouse.up()
  }
}

test('account, update and remote controls show hover and pressed states', async () => {
  const app = await launchApp()
  try {
    const {page} = app
    await enterApp(page)
    await page.locator('.avatar-button').click()
    await checkButton(page, page.locator('.account-popover .setting-link').first())
    await page.keyboard.press('Escape')
    const side=page.locator('.right-panel')
    const about=side.getByRole('tab',{name:'About',exact:true})
    if (!(await about.isVisible())) await side.locator('button').first().click()
    await about.click()
    await checkButton(page,side.getByRole('button',{name:/Check for updates/i}))
    await page.getByRole('button',{name:'Computer',exact:true}).click()
    await page.locator('.computer-nav-item',{hasText:'Cloud computers'}).click()
    await checkButton(page,page.locator('.cloud-panel button:enabled').first())
  } finally { await closeApp(app) }
})
