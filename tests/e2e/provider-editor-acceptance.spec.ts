import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('the Settings switch hides a saved endpoint and prevents discovery until re-enabled', async () => {
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    const saved = await page.evaluate(() => window.desktopApi.providers.create({
      kind: 'local', label: 'Switch fixture', baseUrl: 'http://127.0.0.1:1/v1', defaultModel: 'fixture-model'
    }))
    if (!saved.ok) throw new Error(saved.error.message)
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    const toggle = page.getByRole('switch', { name: 'Switch fixture', exact: true })
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(page.locator('.provider-row').filter({ has: toggle }).locator('.provider-model')).toHaveCount(0)
    const result = await page.evaluate(id => window.desktopApi.providers.discoverModels(id), saved.data.id)
    expect(result).toMatchObject({ ok: false, error: { code: 'E-PROVIDER-DISABLED' } })
    await toggle.click()
    await expect(toggle).toBeChecked()
    await expect(page.locator('.provider-row').filter({ has: toggle }).locator('.provider-model')).toBeVisible()
  } finally { await closeApp(running) }
})

test('account forms, provider setup and an editable JSON lightbulb in the packaged workspace', async ({}, info) => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-provider-editor-'))
  const file = join(root, 'config.json')
  await writeFile(file, '{\n        "enabled": true,\n}\n')
  // Hosted sign-in is disabled in offline E2E mode. Use the release entry point.
  const running = await launchApp({ env: { OPENASSIST_E2E: '0' } })
  const { page } = running
  try {
    await page.getByRole('tab', { name: 'Sign up', exact: true }).click()
    await expect(page.locator('.auth-form input[type=password]')).toHaveAttribute('autocomplete', 'new-password')
    await page.getByRole('button', { name: 'Create account', exact: true }).click()
    await expect(page.locator('.auth-form [role=alert]')).toBeVisible()
    const email = page.locator('.auth-form input[type=email]')
    const create = page.getByRole('button', { name: 'Create account', exact: true })
    await email.fill('test@temporary.example')
    await create.click()
    await expect(page.locator('.auth-form [role=alert]')).toContainText('@gmail.com')
    await email.fill('first.last@OUTLOOK.com')
    await create.click()
    await expect(page.locator('.auth-form [role=alert]')).toContainText('8 characters')
    await page.getByRole('tab', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('.auth-form input[type=password]')).toHaveAttribute('autocomplete', 'current-password')
    await expect(page.getByRole('button', { name: 'Sign in with email', exact: true })).toBeVisible()
    await enterApp(page)
    await page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true }).click()
    const dialog = page.locator('.model-setup-dialog')
    await expect(dialog.getByRole('heading', { name: 'Local and custom endpoints' })).toBeVisible()
    await dialog.screenshot({ path: info.outputPath('provider-library.png') })
    await dialog.getByRole('button', { name: 'Custom endpoint', exact: true }).click()
    const form = page.locator('.provider-connection')
    await form.getByText('Advanced reasoning compatibility', { exact: true }).click()
    await expect(form.getByLabel('Base URL', { exact: true })).toBeVisible()
    await expect(form.getByRole('button', { name: 'Save securely' })).toBeInViewport()
    await form.screenshot({ path: info.outputPath('provider-connection.png') })
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Close model setup' }).click()
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const closeSetup = page.locator('.trustflow-dialog').getByRole('button', { name: 'Close', exact: true })
    await page.addLocatorHandler(closeSetup, () => closeSetup.click())
    await page.locator('.code-tree').getByText('config.json', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    // A click on the text can land on a nested token or on a stale line
    // during workspace restore. Wait for the JSON model, then navigate to
    // the exact position using editor commands, independent of text metrics.
    const row = editor.locator('.view-line').filter({ hasText: 'enabled' })
    await expect(row).toBeVisible()
    const bulb = editor.locator('.lightBulbWidget:visible, [class*="codicon-gutter-lightbulb"]:visible').first()
    await expect(async () => {
      await row.click()
      await page.keyboard.press('Control+Home')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('End')
      await expect(bulb).toBeVisible({ timeout: 3000 })
    }).toPass({ timeout: 15000, intervals: [300] })
    await bulb.click()
    await expect(page.locator('.action-widget').getByText('Remove trailing comma', { exact: true })).toBeVisible()
    await page.keyboard.press('Enter')
    await page.locator('.code-save-button').click()
    await expect.poll(() => readFile(file, 'utf8')).toBe('{\n        "enabled": true\n}\n')
  } finally {
    // Normal startup uses native prompts. Release this test window even when an
    // assertion interrupts a dirty edit and no user is present to answer it.
    await running.app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
    }).catch(() => undefined)
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('custom gateways persist the selected protocol and use it for model checks', async ({}, info) => {
  test.setTimeout(200_000)
  const { createServer } = await import('node:http')
  const { once } = await import('node:events')
  const calls: string[] = []
  const server = createServer(async (req,res) => {
    const path = req.url ?? ''
    calls.push(path)
    let wire = ''
    for await (const chunk of req) wire += chunk
    const send = (data:unknown) => {
      res.writeHead(200, {'content-type':'application/json'})
      res.end(JSON.stringify(data))
    }
    if (path === '/v1/models') return send({data:[{id:'qa-model'}]})
    if (req.method !== 'POST' || !wire) {res.writeHead(404).end();return}
    const body = JSON.parse(wire)
    if (body.model !== 'qa-model') {res.writeHead(400).end();return}
    if (path === '/v1/messages' && req.headers['x-api-key'] === 'local-fixture' && body.messages) {
      return send({type:'message',stop_reason:'end_turn',content:[{type:'text',text:'OK'}]})
    }
    if (req.headers.authorization !== 'Bearer local-fixture') {res.writeHead(403).end();return}
    if (path === '/v1/responses' && body.input && !body.messages) {
      return send({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'OK'}]}]})
    }
    if (path === '/v1/chat/completions' && body.messages && !body.stream_options) {
      return send({choices:[{message:{content:'OK'},finish_reason:'stop'}]})
    }
    res.writeHead(400).end()
  })
  const running = await launchApp()
  const {page} = running
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const addr=server.address()
    if(!addr || typeof addr==='string') throw Error('Expected loopback address')
    const baseUrl='http://127.0.0.1:'+addr.port+'/v1'
    await enterApp(page)
    await page.getByRole('tab',{name:'Settings',exact:true}).click()
    for(const format of ['responses','messages','chat/completions']){
      await page.locator('.provider-choices button').filter({hasText:'Custom endpoint'}).first().click()
      const form = page.locator('.provider-connection')
      await form.locator('input[maxlength="80"]').fill('Test '+format)
      await form.locator('input[type=url]').fill(baseUrl)
      if(format!=='chat/completions'){
        await form.locator('label').filter({hasText:'API format'}).locator('button').first().click()
        await page.locator('[role=option][data-value="'+format+'"]').click()
      }
      await form.locator('input[type=password]').fill('local-fixture')
      await form.getByRole('button',{name:'Fetch models'}).click()
      await expect(form.getByText('Fetched models',{exact:true})).toBeVisible()
      await form.locator('form > label > input:not([type]):not([maxlength])').first().fill('qa-model')
      if(format==='responses')await form.screenshot({path:info.outputPath('custom-gateway.png')})
      await form.locator('button[type=submit]').click()
      await expect(form).toHaveCount(0)
      const row = page.locator('.provider-row').filter({hasText:'Test '+format})
      await row.getByRole('button',{name:'Test model capabilities'}).click()
      await expect(row.getByTestId('model-check-result')).toContainText('First text',{timeout:30000})
      expect(calls).toContain('/v1/'+format)
    }
    await info.attach('paths',{contentType:'application/json',body:JSON.stringify(calls)})
  } finally {
    await closeApp(running)
    server.closeAllConnections()
    server.close()
  }
})
