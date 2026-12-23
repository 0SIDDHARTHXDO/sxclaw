/** Real production UI + loopback provider, always a new disposable profile/workspace.
 * No verification probes, external endpoints, existing data changes or renderer mocks.
 * Written for the project harness; run only through the approved GUI test runner.
 */
import { createServer } from 'node:http'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

type Request = { model?: string; messages?: { role: string; content: unknown }[]; reasoning_effort?: string; tools?: unknown[] }

test('operator selection survives unrelated IPC settings updates and application restart', async () => {
  let running = await launchApp()
  try {
    await enterApp(running.page)
    const result = await running.page.evaluate(async () => {
      const api = window.desktopApi.computerUse
      const selected = await api.updateSettings({ operatorModel: 'fixture-provider/vendor/operator', autonomyLevel: 2, standingNote: 'Keep this instruction' })
      if (!selected.ok) throw new Error(selected.error.message)
      for (const patch of [{ enabled: true }, { enabled: false }, { maxSteps: 25 }]) {
        const updated = await api.updateSettings(patch)
        if (!updated.ok) throw new Error(updated.error.message)
      }
      return api.getStatus()
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data).toMatchObject({ operatorModel: 'fixture-provider/vendor/operator', autonomyLevel: 2, standingNote: 'Keep this instruction', enabled: false })
    const profile = running.profile
    await closeApp(running, false)
    running = await launchApp({ profile })
    await enterApp(running.page)
    const restored = await running.page.evaluate(() => window.desktopApi.computerUse.getStatus())
    expect(restored.ok).toBe(true)
    if (restored.ok) expect(restored.data).toMatchObject({ operatorModel: 'fixture-provider/vendor/operator', autonomyLevel: 2, standingNote: 'Keep this instruction', enabled: false })
  } finally { await closeApp(running) }
})

async function fixtureProvider() {
  const requests: Request[] = []
  let fetches = 0
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url?.endsWith('/models')) {
      fetches++
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'fixture-manual' }, { id: 'fixture/cached' }] }))
      return
    }
    if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
      response.writeHead(404); response.end(); return
    }
    let body = ''
    request.on('data', chunk => { body += String(chunk) })
    request.on('end', () => {
      const parsed = JSON.parse(body) as Request
      requests.push(parsed)
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `RELIABILITY_REPLY ${parsed.model ?? ''}` } }] })}\n\n`)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Fixture has no loopback address')
  return { requests, fetches: () => fetches, baseUrl: `http://127.0.0.1:${address.port}/v1`, close: () => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections() }) }
}

async function configureThroughUI(page: Page, baseUrl: string): Promise<void> {
  await page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true }).click()
  const setup = page.locator('.model-setup-dialog')
  await setup.locator('.provider-grid').getByRole('button', { name: 'Local API', exact: true }).click()
  const form = page.locator('.provider-dialog')
  await form.getByLabel('Display name', { exact: true }).fill('Reliability fixture')
  await form.getByLabel('Base URL', { exact: true }).fill(baseUrl)
  await form.getByLabel(/^Default model/).fill('fixture-manual')
  await form.getByRole('button', { name: 'Save securely', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(setup.locator('.provider-row')).toContainText('fixture-manual')
  // Saving the enabled provider already triggers discovery. Wait for its cache.
  await expect.poll(() => page.evaluate(async () => {
    const result = await window.desktopApi.providers.list()
    return result.ok && result.data.some(p => p.models.some(model => model.id === 'fixture/cached'))
  })).toBe(true)
  await expect(setup.locator('.provider-row .provider-test')).toBeEnabled()
  await setup.getByRole('button', { name: 'Close model setup', exact: true }).click()
  await expect(page.locator('.composer-toolbar').getByRole('button', { name: 'Model', exact: true })).toBeVisible()
}

async function choose(page: Page, triggerName: string, optionName: string | RegExp): Promise<void> {
  const trigger = page.getByRole('button', { name: triggerName, exact: true })
  await trigger.click()
  const list = page.getByRole('listbox', { name: triggerName, exact: true })
  await expect(list).toBeVisible()
  // The shared listbox composes an option's accessible name from its label, description and
  // badge, so match the meaningful parts rather than pinning one exact concatenation.
  await list.getByRole('option', { name: optionName, ...(typeof optionName === 'string' ? { exact: true } : {}) }).click()
  await expect(list).toHaveCount(0)
  await expect(trigger).toBeFocused()
}

test('custom model/profile/reasoning dropdowns select cached model and preserve it on remount without changing default', async () => {
  test.setTimeout(180_000)
  const fixture = await fixtureProvider()
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await configureThroughUI(page, fixture.baseUrl)
    expect(fixture.requests).toHaveLength(0) // save/fetch never generate or verify
    expect(fixture.fetches()).toBe(1)
    await expect(page.locator('select')).toHaveCount(0)
    await choose(page, 'Model', /fixture\/cached/u)
    await expect(page.getByRole('button', { name: 'Model', exact: true })).toContainText('fixture/cached')

    await expect(page.locator('.ap-select-list')).toHaveCount(0)
    await page.screenshot({animations:'disabled',path:test.info().outputPath('chat-select.png')})
    await page.locator('.rail-items').getByRole('button',{name:'Computer Use', exact:true}).click()
    await page.getByRole('button',{name:'Operator settings'}).click()
    await choose(page, 'Model', /fixture-manual/u)
    await expect(page.locator('.op-toolbar .ap-select-value')).toContainText('fixture-manual')
    await expect(page.locator('.ap-select-list')).toHaveCount(0)
    await page.screenshot({animations:'disabled',path:test.info().outputPath('operator-select.png')})
    await page.getByRole('button',{name:'Operator settings'}).click()
    await expect(page.getByRole('region',{name:'Desktop task'})).toBeVisible()
    await page.screenshot({animations:'disabled',path:test.info().outputPath('operator-with-model.png')})
    await page.locator('.rail-items').getByRole('button',{name:'Chat', exact:true}).click()
    await expect(page.locator('.composer-model .ap-select-value')).toContainText('fixture/cached')
    const mode = page.getByRole('button', { name: 'Execution mode', exact: true })
    await mode.click()
    const list = page.getByRole('listbox', { name: 'Execution mode', exact: true })
    await expect(list.getByRole('option', { name: 'Chat — talk only', exact: true })).toBeVisible()
    await expect(list.getByRole('option', { name: 'Plan — read-only tools', exact: true })).toBeVisible()
    await list.press('Escape')
    await expect(mode).toBeFocused()
    await expect(mode).toContainText('Chat — talk only')
    await page.getByRole('button', { name: 'Reasoning', exact: true }).click()
    const reasoning = page.getByRole('listbox', { name: 'Reasoning', exact: true })
    await expect(reasoning.getByRole('option')).toHaveCount(1)
    await expect(reasoning).toContainText('provider default')
    await reasoning.press('Escape')

    await page.locator('.composer textarea').fill('Plain chat reliability')
    await page.locator('.composer textarea').press('Enter')
    await expect(page.locator('.message-row[data-role="assistant"]').last()).toContainText('RELIABILITY_REPLY fixture/cached', { timeout: 45_000 })
    expect(fixture.requests).toHaveLength(1)
    expect(fixture.requests[0]?.model).toBe('fixture/cached')
    expect(fixture.requests[0]?.tools ?? []).toHaveLength(0)

    await enterCode(page)
    await page.locator('.icon-rail').getByRole('button', { name: 'Chat', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Model', exact: true })).toContainText('fixture/cached')
    // Read-only verification of the isolated profile, not data repair.
    const registry = await page.evaluate(() => window.desktopApi.providers.list())
    expect(registry.ok && registry.data.find(provider => provider.label === 'Reliability fixture')?.defaultModel).toBe('fixture-manual')
    expect(registry.ok && registry.data.find(provider => provider.label === 'Reliability fixture')?.verification).toBeUndefined()
  } finally { await closeApp(running); await fixture.close() }
})

test('ordinary IDE Enter sends directly; explicit file chip is removable and only selected context leaves the app', async () => {
  test.setTimeout(180_000)
  const fixture = await fixtureProvider()
  const workspace = await makeFixtureRepo()
  const marker = 'RELIABILITY_PRIVATE_ACTIVE_FILE_MARKER'
  await writeFile(join(workspace, 'README.md'), `# ${marker}\n`, 'utf8')
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await configureThroughUI(page, fixture.baseUrl)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'README.md')
    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const dock = page.locator('.code-ai-dock')
    await expect(dock.locator('.code-ai-input')).toBeEnabled()
    await expect(page.locator('select')).toHaveCount(0)
    await dock.locator('.code-ai-input').fill('Ordinary IDE chat')
    await dock.locator('.code-ai-input').press('Enter')
    await expect(dock.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('RELIABILITY_REPLY', { timeout: 45_000 })
    await expect(dock.locator('.code-ai-review')).toHaveCount(0)
    expect(fixture.requests).toHaveLength(1)
    expect(JSON.stringify(fixture.requests[0]?.messages)).not.toContain(marker)
    expect(JSON.stringify(fixture.requests[0]?.messages)).not.toContain('--- context:')

    await dock.getByText('Attach context', { exact: true }).click()
    await dock.getByRole('button', { name: '@file', exact: true }).click()
    await dock.getByRole('group', { name: 'Attach an open file' }).getByRole('button', { name: 'README.md', exact: true }).click()
    const chip = dock.locator('.code-ai-chip', { hasText: 'README.md' })
    await expect(chip).toBeVisible()
    await chip.locator('button').click()
    await expect(chip).toHaveCount(0)
    await dock.getByRole('button', { name: '@file', exact: true }).click()
    await dock.getByRole('group', { name: 'Attach an open file' }).getByRole('button', { name: 'README.md', exact: true }).click()
    await dock.locator('.code-ai-input').fill('Explain attached file')
    await dock.locator('.code-ai-input').press('Enter')
    await expect.poll(() => fixture.requests.length).toBe(2)
    await expect(dock.locator('.code-ai-message[data-role="assistant"]').last()).toContainText('RELIABILITY_REPLY', { timeout: 45_000 })
    expect(JSON.stringify(fixture.requests[1]?.messages)).toContain(marker)
    await expect(dock.locator('.code-ai-review')).toHaveCount(0)
    await expect(page.locator('select')).toHaveCount(0)
  } finally { await closeApp(running); await fixture.close(); await rm(workspace, { recursive: true, force: true }) }
})
