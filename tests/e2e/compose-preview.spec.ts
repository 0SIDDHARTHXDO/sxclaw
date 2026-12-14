import { expect, test } from 'playwright/test'
import { readFile } from 'node:fs/promises'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('renders the debug Compose screenshot and preserves its reference', async ({}, info) => {
  const workspace = process.env.SXCLAW_QA_COMPOSE
  const reference = process.env.SXCLAW_QA_COMPOSE_REFERENCE
  test.skip(!workspace || !reference, 'Requires an offline Compose screenshot project and its baseline')
  test.setTimeout(420_000)
  const before = await readFile(reference!)
  const running = await launchApp({env: {OPENASSIST_E2E_WORKSPACE: workspace!}})
  const {page} = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page, workspace!)
    if (!await page.locator('.code-android').isVisible()) await page.getByRole('button',{name:'Android',exact:true}).click()
    const preview = page.locator('.sx-compose-preview')
    await preview.locator('summary').click({timeout:30000})
    const render = preview.getByRole('button',{name:'Render previews'})
    await expect(render).toBeEnabled({timeout:45000})
    await render.click()
    await expect(page.getByRole('button',{name:'Stop build'})).toBeVisible({timeout:15000})
    await expect(page.getByRole('button',{name:'Stop build'})).toHaveCount(0,{timeout:270000})
    const images = preview.locator('img')
    await expect(images).toHaveCount(2)
    await expect.poll(() => images.evaluateAll(rows => rows.every(el => (el as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await expect(page.locator('.code-android-build')).toContainText('validateDebugScreenshotTest')
    await expect(page.locator('.code-android-build')).toContainText('passed')
    await preview.getByRole('button',{name:'Actual size'}).click()
    await preview.getByRole('button',{name:'Compare images'}).click()
    const slider = preview.getByRole('slider',{name:'Reference coverage'})
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue('51')
    await expect(images.last()).toHaveCSS('clip-path','inset(0px 49% 0px 0px)')
    await preview.getByRole('button',{name:'Fit width'}).click()
    await preview.getByRole('button',{name:'Stack images'}).click()
    await preview.getByRole('button',{name:'Pixel difference'}).click()
    const diff=preview.locator('.sx-pixel-diff')
    await expect(diff.getByRole('status')).toContainText('0 changed pixels')
    await diff.getByRole('slider',{name:'Channel tolerance'}).press('ArrowRight')
    await expect(diff.getByRole('status')).toContainText('0 changed pixels')
    await diff.screenshot({path:info.outputPath('diff.png')})
    await preview.getByRole('button',{name:'Show images'}).click()
    expect((await readFile(reference!)).equals(before)).toBe(true)
    await preview.screenshot({path:info.outputPath('compose.png')})
  } catch (error) {
    console.log((await page.locator('.code-android').innerText()).slice(0,3000))
    throw error
  } finally {await closeApp(running)}
})
