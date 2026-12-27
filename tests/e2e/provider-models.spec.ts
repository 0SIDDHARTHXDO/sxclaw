import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

test('independent numbered endpoints and model shortlists persist across the desktop app', async ({}, info) => {
  test.setTimeout(120_000)
  const server = createServer((request, response) => {
    if (!request.url?.endsWith('/models')) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: ['primary', 'vendor/shared', 'vendor/search-only'].map(id => ({ id, object: 'model' })) }))
  })
  let running = await launchApp()
  const root = await makeFixtureRepo()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected a loopback address')
    let page = running.page
    await enterApp(page)
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    for (const number of [1, 2]) {
      await page.locator('.provider-choices button').filter({ hasText: 'Custom endpoint' }).first().click()
      const form = page.locator('.provider-connection')
      await expect(form.locator('input[maxlength="80"]')).toHaveValue('Custom endpoint ' + number)
      await form.locator('input[type=url]').fill('http://127.0.0.1:' + address.port + '/api' + number + '/v1')
      await form.locator('input[type=password]').fill('local-test-key-' + number)
      await form.locator('form > label > input:not([type]):not([maxlength])').first().fill('primary')
      await form.locator('button[type=submit]').click()
      await expect(form).toHaveCount(0)
      const row = page.locator('.provider-row').filter({ hasText: 'Custom endpoint ' + number })
      await expect(row.locator('.provider-model-visibility summary')).toContainText('1 / 3')
    }
    const first = page.locator('.provider-row').filter({ hasText: 'Custom endpoint 1' })
    await first.locator('.provider-model-visibility summary').click()
    await first.getByRole('checkbox', { name: 'vendor/shared' }).click()
    await expect(first.getByRole('checkbox', { name: 'vendor/shared' })).toBeChecked()
    await expect(first.locator('.provider-model-visibility summary')).toContainText('2 / 3')
    await page.screenshot({ path: info.outputPath('settings.png') })
    const checkMenu = async (selector: string): Promise<void> => {
      await page.locator(selector + ' .ap-select-trigger').click({ timeout: 10_000 })
      const menu = page.locator('.ap-select-pop:not([aria-hidden="true"])')
      await expect(menu.getByRole('option')).toHaveCount(3)
      await expect(menu.getByRole('group', { name: 'Custom endpoint 1' }).getByRole('option')).toHaveCount(2)
      await expect(menu.getByRole('group', { name: 'Custom endpoint 2' }).getByRole('option')).toHaveCount(1)
      await menu.getByRole('combobox').fill('SHARED')
      await expect(menu.getByRole('option')).toHaveCount(2)
      await menu.getByRole('combobox').fill('vendor/search-only')
      await expect(menu.getByRole('option')).toHaveCount(2)
      await menu.getByRole('combobox').fill('   ')
      await expect(menu.getByRole('option')).toHaveCount(3)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(page.locator('.ap-select-pop')).toHaveCount(0)
    }
    await checkMenu('.chat-pane .model-menu-trigger')
    // One-off search choices route to their own provider and do not silently pin the model.
    const chatTrigger = page.locator('.chat-pane .model-menu-trigger .ap-select-trigger')
    await chatTrigger.click()
    const popup = page.locator('.ap-select-pop:not([aria-hidden="true"])')
    await popup.getByRole('combobox').fill('vendor/search-only')
    await popup.getByRole('group', { name: 'Custom endpoint 2' }).getByRole('option').click()
    await expect(chatTrigger).toContainText('Custom endpoint 2 · vendor/search-only')
    await expect(page.locator('.ap-select-pop')).toHaveCount(0)
    await checkMenu('.chat-pane .model-menu-trigger')
    const toggle = page.getByRole('switch', { name: 'Custom endpoint 2' })
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(chatTrigger).toContainText('Custom endpoint 1')
    await chatTrigger.click()
    await popup.getByRole('combobox').fill('shared')
    await expect(popup.getByRole('option')).toHaveCount(1)
    await expect(popup.getByRole('group', { name: 'Custom endpoint 2' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await toggle.click()
    await expect(toggle).toBeChecked()
    await closeApp(running, false)
    running = await launchApp({ profile: running.profile })
    page = running.page
    await enterApp(page)
    await checkMenu('.chat-pane .model-menu-trigger')
    await page.locator('.rail-items .rail-button').nth(1).click()
    await checkMenu('.operator-space .model-menu-trigger')
    await page.screenshot({ path: info.outputPath('operator.png') })
    await enterCode(page)
    await openFolder(page, root)
    if (!await page.locator('.code-ai-dock').isVisible()) await page.getByRole('button', { name: 'Toggle AI dock' }).click()
    await checkMenu('.code-ai-dock .code-ai-model')
    await page.screenshot({ path: info.outputPath('ide.png') })
  } finally {
    await closeApp(running)
    server.closeAllConnections()
    server.close()
    await rm(root, { recursive: true, force: true })
  }
})
