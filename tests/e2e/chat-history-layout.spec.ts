import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('long conversation history scrolls without covering the composer or footer', async ({}, info) => {
  test.setTimeout(180_000)
  let running = await launchApp()
  try {
    await enterApp(running.page)
    const profile = running.profile
    await closeApp(running, false)
    const db = new DatabaseSync(join(profile, 'db', 'app.db'))
    const insert = db.prepare('INSERT INTO sessions(id,title,created_at,updated_at) VALUES(?,?,?,?)')
    for (let index = 0; index < 80; index++) insert.run(randomUUID(), `Layout history ${index}`, Date.now() + index, Date.now() + index)
    db.close()
    running = await launchApp({ profile })
    const { page, app } = running
    await enterApp(page)
    const resize = async (width:number, height:number):Promise<void> => {
      await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.unmaximize())
      await expect.poll(() => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.isMaximized())).toBe(false)
      await app.evaluate(({BrowserWindow}, size) => BrowserWindow.getAllWindows()[0]!.setSize(size[0]!,size[1]!),[width,height])
      await expect.poll(() => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.getSize())).toEqual([width,height])
    }
    await resize(1440,900)
    await app.evaluate(({BrowserWindow}) => {
      const window = BrowserWindow.getAllWindows()[0]!
      window.webContents.setZoomFactor(0.91287094)
    })
    await expect(page.locator('.agent-rail .history-window-row').first()).toBeVisible()
    const fit = () => page.evaluate(() => {
      const composer = document.querySelector('.composer-wrap')!.getBoundingClientRect()
      const footer = document.querySelector('.status-strip')!.getBoundingClientRect()
      const history = document.querySelector('.agent-rail .history-viewport')!
      return { fits: composer.bottom <= footer.top && composer.top >= 0, scrollable: history.scrollHeight > history.clientHeight }
    })
    await expect.poll(fit).toEqual({ fits: true, scrollable: true })
    const history = page.locator('.agent-rail .history-viewport')
    await history.hover(); await page.mouse.wheel(0, 600)
    await expect.poll(() => history.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    await page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true }).click()
    await expect(page.locator('.model-setup-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.model-setup-dialog')).toBeHidden()
    await page.keyboard.press('Control+b')
    await expect(page.locator('.agent-rail')).toBeHidden()
    await expect.poll(() => page.evaluate(() => {
      const pane = document.querySelector('.chat-pane')!.getBoundingClientRect()
      const workspace = document.querySelector('.agent-workspace')!.getBoundingClientRect()
      return Math.abs(pane.left - workspace.left) < 1 && Math.abs(pane.width - workspace.width) < 1
    })).toBe(true)
    await page.keyboard.press('Control+b')
    await expect.poll(fit).toEqual({ fits: true, scrollable: true })
    const input = page.locator('.composer textarea')
    await input.fill(Array.from({length:100}, (_, index) => `Long draft line ${index}: keep the conversation readable.`).join('\n'))
    await expect.poll(() => input.evaluate(element => element.scrollHeight > element.clientHeight && getComputedStyle(element).overflowY === 'auto')).toBe(true)
    await input.press('Control+Home')
    await expect.poll(() => input.evaluate((element: HTMLTextAreaElement) => element.selectionStart === 0 && element.scrollTop < 10)).toBe(true)
    await input.hover(); await page.mouse.wheel(0, 350)
    await expect.poll(() => input.evaluate(element => element.scrollTop)).toBeGreaterThan(100)
    await expect.poll(() => page.evaluate(() => {
      const content = document.querySelector('.empty-chat, .transcript')!.getBoundingClientRect()
      const composer = document.querySelector('.composer-wrap')!.getBoundingClientRect()
      return content.bottom <= composer.top && content.height > 150
    })).toBe(true)
    await resize(1104,700)
    await expect.poll(fit).toEqual({ fits: true, scrollable: true })
    await info.attach('layout', { body: JSON.stringify(await fit()), contentType: 'application/json' })
    await page.screenshot({ path: info.outputPath('history-composer-visible.png') })
  } finally { await closeApp(running) }
})
