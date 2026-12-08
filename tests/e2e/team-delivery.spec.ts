import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile, readFile, mkdtemp, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {PNG} from 'pngjs'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('a text-only operator delegates real media and writing workers from chat and verifies the delivery', async () => {
  test.setTimeout(180000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-team-chat-'))
  const source = join(root, 'poster.png')
  const image=new PNG({width:160,height:80})
  image.data.fill(255)
  await writeFile(source,PNG.sync.write(image))
  const job = [
    {
      id: 'poster',
      kind: 'photo',
      instruction: 'Resize the test photo',
      source: 'product',
      width: 80,
      height: 40
    },
    { id: 'mail', kind: 'draft', instruction: 'Write launch email copy' },
    { id: 'check', kind: 'review', instruction: 'Check the delivery evidence', after: ['poster', 'mail'] }
  ]
  let workers = 0,
    visionFrames = 0,
    calls = 0,
    receipt = ''
  const api = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url?.endsWith('/models')) {
      res.end(JSON.stringify({ data: [{ id: 'fixture-text' }] }))
      return
    }
    if (!req.url?.endsWith('/chat/completions')) {
      res.writeHead(404)
      res.end()
      return
    }
    let raw = ''
    for await (const chunk of req) raw += chunk.toString()
    const r = JSON.parse(raw)
    const content = r.messages.at(-1)?.content,
      system = r.messages[0]?.content
    const text = (value: string) =>
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: value }, finish_reason: 'stop' }]
        })
      )
    if (r.tools?.some((t: { function: { name: string } }) => t.function.name === 'report_probe')) {
      res.writeHead(400)
      res.end('{"error":"native tools unavailable"}')
      return
    }
    if (Array.isArray(content)) {
      visionFrames++
      res.writeHead(400)
      res.end('{"error":"images unavailable"}')
      return
    }
    if (typeof content === 'string' && content.includes('same values: ')) {
      text(content.slice(content.indexOf('{')))
      return
    }
    if (typeof system === 'string' && system.includes('worker. Produce a standalone')) {
      workers++
      text(
        system.includes('review worker')
          ? 'Photo dimensions and email draft checked.'
          : 'Product launch email for client review.'
      )
      return
    }
    if (typeof system === 'string' && system.includes('Return one JSON object')) {
      calls++
      const found = r.messages.find(
        (m: { content: unknown }) =>
          typeof m.content === 'string' && m.content.includes('"workers":') && m.content.includes('"folder":')
      )
      if (found) {
        receipt = found.content
        text(
          JSON.stringify({
            name: 'task_complete',
            arguments: {
              summary: 'Verified team delivery saved.',
              reasoning: 'Worker receipts are available.'
            }
          })
        )
      } else
        text(
          JSON.stringify({
            name: 'team_work',
            arguments: {
              operation: 'start',
              tasks: job,
              reasoning: 'Create the requested artifacts',
              expected_state: { summary: 'Delivered', predicates: [] }
            }
          })
        )
      return
    }
    text('OK')
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const address = api.address()
  if (typeof address === 'string' || !address) throw Error('No fixture port')
  const running = await launchApp()
  try {
    await running.app.evaluate(
      ({ dialog, app }, { root, source }) => {
        app.setPath('documents', root)
        Object.defineProperty(dialog, 'showOpenDialog', {
          configurable: true,
          value: async () => ({ canceled: false, filePaths: [source] })
        })
      },
      { root, source }
    )
    const page = running.page
    await enterApp(page)
    await page
      .locator('.composer-toolbar')
      .getByRole('button', { name: 'Set up a model', exact: true })
      .click()
    const library = page.locator('.model-setup-dialog')
    await library.getByRole('button', { name: 'Local API', exact: true }).click()
    const form = page.locator('.provider-connection')
    await form.getByLabel('Display name', { exact: true }).fill('Team test')
    await form.getByLabel('Base URL', { exact: true }).fill('http://127.0.0.1:' + address.port + '/v1')
    await form.getByLabel(/Default model/).fill('fixture-text')
    await form.getByRole('button', { name: 'Save securely' }).click()
    await library.getByRole('button', { name: 'Close model setup' }).click()
    await page.getByRole('button', { name: 'Computer Use', exact: true }).click()
    await page.getByRole('button', { name: 'Operator settings' }).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByLabel('Screen operator').selectOption({ label: 'Team test · fixture-text' })
    await panel.getByLabel('Approvals').selectOption('1')
    const draft = page.locator('.chat-pane textarea').last()
    await draft.fill(
      'Resize my selected poster to 80 by 40, write launch email copy and review both using a team.'
    )
    await draft.press('Enter')
    const confirm = page.locator('.approval-actions .primary-button')
    await confirm.click()
    await confirm.click()
    await expect(page.locator('.computer-chat-status')).toContainText('Verified team delivery saved', {
      timeout: 90000
    })
    expect(workers).toBe(2)
    expect(calls).toBe(2)
    expect(visionFrames).toBe(1)
    expect(receipt).toContain('80×40')
    const deliveries = join(root, 'SXCLAW', 'Deliveries'),
      dir = join(deliveries, (await readdir(deliveries))[0]!)
    const names = await readdir(dir)
    expect(await readFile(join(dir, names.find((n) => n.startsWith('mail-'))!), 'utf8')).toContain(
      'Product launch'
    )
    expect(await readFile(join(dir, names.find((n) => n.startsWith('check-'))!), 'utf8')).toContain('checked')
  } finally {
    await closeApp(running)
    api.closeAllConnections()
    api.close()
    await rm(root, { recursive: true, force: true })
  }
})
