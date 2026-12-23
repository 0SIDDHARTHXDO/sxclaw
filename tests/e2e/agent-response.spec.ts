/**
 * Agent response workspace, driven through the REAL chat UI against a deterministic
 * local provider (Milestone 35.5).
 *
 * There is no credential in this environment, so this does NOT prove anything about a
 * hosted provider. What it does prove is the whole local chain: composer → chat IPC →
 * provider adapter → HTTP + SSE streaming → message state → markdown/code rendering →
 * stop. The model is a scripted OpenAI-compatible server in this process, configured
 * through the app's own provider API (`kind: 'local'`, which the contract allows to
 * point at 127.0.0.1).
 */
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, openFolder, launchApp } from './harness'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chooseCustomOption } from './custom-select'

/** A reply that exercises headings, a list, a fenced block and a table. */
const RICH_REPLY = [
  '## Done',
  '',
  'I added the retry helper and wired the queue:',
  '',
  '- `src/retry.ts` — new helper',
  '- `src/queue.ts` — uses it',
  '',
  '```ts',
  'export const retry = <T>(run: () => Promise<T>): Promise<T> => run()',
  '```',
  '',
  '| Check | Result |',
  '| --- | --- |',
  '| typecheck | 0 |'
].join('\n')

const sseChunk = (content: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

/**
 * Scripted OpenAI-compatible server. The requested `model` selects the behaviour:
 * `fixture-ok` streams RICH_REPLY, `fixture-slow` drips a long reply so Stop can be
 * pressed mid-flight, `fixture-error` answers 500.
 */
async function startFixtureProvider(streamReadingTest?: (response: ServerResponse) => void): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer((request, response) => {
    // Model verification reads GET /v1/models; answer it for every fixture model.
    if ((request.method ?? 'GET') === 'GET' && (request.url ?? '').includes('/models')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({
        data: ['fixture-ok', 'fixture-slow', 'fixture-error'].map((id) => ({
          id,
          name: id,
          context_window: 8_192,
          capabilities: ['streaming', 'tools']
        }))
      }))
      return
    }
    let body = ''
    request.on('data', (chunk) => { body += chunk.toString('utf8') })
    request.on('end', () => {
      let model = ''
      let lastMessage = ''
      try {
        const parsed = JSON.parse(body) as {
          readonly model?: unknown
          readonly messages?: readonly { readonly content?: unknown }[]
        }
        model = String(parsed.model ?? '')
        const last = parsed.messages?.[parsed.messages.length - 1]
        lastMessage = typeof last?.content === 'string' ? last.content : ''
      } catch {
        model = ''
        lastMessage = ''
      }
      if (model === 'fixture-error') {
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'scripted failure', type: 'server_error' } }))
        return
      }
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      })
      if (body.includes('Preview the running dashboard') && body.includes('"tools"')) {
        const history = JSON.parse(body).messages as {role:string}[]
        if (history.some(row => row.role === 'tool')) response.end(sseChunk('Dashboard check complete.') + 'data: [DONE]\n\n')
        else {
          const args = {taskId:'npm:dev', path:'/dashboard', layout:true, showPreview:true, expect:[{kind:'title_contains',value:'Inventory dashboard'}]}
          const call = {index:0,id:'preview-task',type:'function',function:{name:'browser_verify',arguments:JSON.stringify(args)}}
          response.end('data: ' + JSON.stringify({choices:[{delta:{tool_calls:[call]}}]}) + '\n\ndata: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n')
        }
        return
      }
      if (body.includes('Demonstrate editing the local website') && body.includes('"tools"')) {
        const history = JSON.parse(body).messages as {role: string}[]
        const index = history.filter(row => row.role === 'tool').length
        if (index < 2) {
          const name = index === 0 ? 'propose_patch' : 'show_project_preview'
          const args = index === 0 ? JSON.stringify({ops:[{op:'CREATE_FILE', path:'theme.css', content:'body { color: green; }\n'}]}) : '{}'
          const start = args.indexOf('green') + 2
          const toolDelta = (delta: unknown) => 'data: ' + JSON.stringify({choices:[{delta:{tool_calls:[delta]}}]}) + '\n\n'
          response.write(toolDelta({index:0,id:'call_' + index,type:'function',function:{name,arguments:args.slice(0,start)}}))
          setTimeout(() => {
            response.write(toolDelta({index:0,function:{arguments:args.slice(start)}}))
            response.end('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n')
          }, index === 0 ? 2500 : 30)
        } else response.end(sseChunk('Website changes ready for review.') + 'data: [DONE]\n\n')
        return
      }
      if (streamReadingTest && lastMessage.includes('Stream the reading test')) {
        streamReadingTest(response)
        return
      }
      if (model === 'fixture-slow' && lastMessage.includes('Stream something long')) {
        const separator = lastMessage.includes('calculator') ? '\n\n' : ' '
        const words = Array.from({ length: 40 }, (_, index) => `part${index}${separator}`)
        let sent = 0
        const timer = setInterval(() => {
          if (sent >= words.length || response.destroyed) {
            clearInterval(timer)
            if (!response.destroyed) response.end('data: [DONE]\n\n')
            return
          }
          response.write(sseChunk(words[sent] ?? ''))
          sent += 1
        }, 180)
        // Watch the RESPONSE: the request stream closes as soon as the body is
        // consumed, which would cancel the stream before the first chunk.
        response.on('close', () => clearInterval(timer))
        return
      }
      // fixture-ok (and any other prompt): the whole reply in a few deltas, then the terminator.
      const parts = RICH_REPLY.match(/[\s\S]{1,40}/gu) ?? []
      for (const part of parts) response.write(sseChunk(part))
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const port = (server.address() as AddressInfo).port
  return { server, baseUrl: `http://127.0.0.1:${port}/v1` }
}


/**
 * Create the deterministic provider, then reload: the chat controller reads the
 * provider registry when it mounts, exactly as it does when the user adds one in
 * Settings and comes back. The provider itself is persisted by the app.
 */
async function configureProvider(page: import('playwright/test').Page, baseUrl: string, model: string, testKey?: string): Promise<void> {
  await enterApp(page)
  const created = await page.evaluate(async ({ url, selectedModel, key }) => {
    const api = window.desktopApi.providers
    const result = await api.create({
      kind: 'local',
      label: 'Deterministic fixture',
      ...(key ? {apiKey: key} : {}),
      baseUrl: url,
      defaultModel: selectedModel
    })
    if (!result.ok) return { ok: false, error: result.error }
    await api.update({ id: result.data.id, defaultModel: selectedModel, enabled: true })
    // The chat only offers a provider whose model has been VERIFIED. Run the real
    // verification against the fixture, then pin the default model.
    const verified = await api.verifyModel({ id: result.data.id, model: selectedModel })
    if (!verified.ok) return { ok: false, error: verified.error }
    await api.setDefaultModel({ id: result.data.id, model: selectedModel })
    return { ok: true, id: result.data.id }
  }, { url: baseUrl, selectedModel: model, key: testKey })
  if (!created.ok) throw new Error(`provider create failed: ${JSON.stringify(created.error)}`)
  await page.reload()
  await enterApp(page)
  // The composer now has a model; "Set up a model" is gone.
  await expect(page.locator('.composer textarea')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.composer-toolbar')).not.toContainText('Set up a model', { timeout: 30_000 })
}

test('packaged upgrade and rollback retain profile, chat, encrypted provider and Git project', async () => {
  test.skip(!process.env.SXCLAW_PREVIOUS_EXECUTABLE || !process.env.SXCLAW_PACKAGED_EXECUTABLE, 'Requires both Windows builds')
  test.setTimeout(1_200_000)
  const {server, baseUrl} = await startFixtureProvider()
  const key = randomUUID()
  let authenticated = 0
  server.on('request', request => {
    if (request.method === 'POST' && request.headers.authorization === 'Bearer ' + key) authenticated++
  })
  const project = await mkdtemp(join(tmpdir(), 'SXCLAW migration project '))
  const profile = await mkdtemp(join(tmpdir(), 'SXCLAW migration profile '))
  const git = (...args: string[]) => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8', windowsHide: true }).trim()
  const prompts = ['Before upgrade', 'After upgrade', 'After rollback']
  try {
    git('init', '-q')
    await writeFile(join(project, 'orders.js'), 'module.exports = 207 * 2\n')
    git('add', 'orders.js')
    git('-c','user.name=SXCLAW QA','-c','user.email=qa@example.invalid','-c','commit.gpgsign=false','commit','-qm','Initial fixture')
    const revision = git('rev-parse','HEAD')
    await writeFile(join(project, 'orders.js'), 'module.exports = 414\n')
    const diff = git('diff', '--', 'orders.js')
    expect(diff).toContain('+module.exports = 414')
    let baseline = ''
    for (const [index,prompt] of prompts.entries()) {
      const running = await launchApp({ profile, previousRelease: index !== 1 })
      const {page} = running
      try {
        const version = await running.app.evaluate(({app}) => app.getVersion())
        if (!index) baseline = version
        else if (index === 1) expect(version.localeCompare(baseline, 'en', {numeric:true})).toBeGreaterThan(0)
        else expect(version).toBe(baseline)
        console.log('Migration check', prompt, version)
        if (!index) await configureProvider(page, baseUrl, 'fixture-ok', key)
        else {
          await enterApp(page)
          // Restored projects can start directly in Code, under a trust prompt.
          await enterCode(page)
          await expect(page.locator('.code-workspace-path')).toHaveText(project,{timeout:30_000})
          await page.locator('.icon-rail').getByRole('button',{name:/^(Chat|AI Agent)$/i}).first().click()
          await expect(page.locator('.composer textarea')).toBeVisible({timeout:30_000})
        }
        const side = page.locator('.right-panel')
        if (!await side.getByRole('tab',{name:'Profile',exact:true}).isVisible()) await side.locator('button').first().click()
        await side.getByRole('tab',{name:'Profile',exact:true}).click()
        const panel = side.getByRole('tabpanel',{name:'Profile'})
        if (!index) {
          await panel.getByRole('button',{name:'Edit profile'}).click()
          await panel.getByLabel('Display name',{exact:true}).fill('Migration QA')
          await panel.getByRole('button',{name:'Save changes'}).click()
        }
        await expect(panel.locator('.profile-identity-copy strong')).toHaveText('Migration QA')
        if (index) {
          await page.locator('.agent-rail-item').filter({hasText:prompts[0]}).first().click()
          for (const prior of prompts.slice(0,index)) await expect(page.locator('.message-row[data-role="user"]').filter({hasText:prior})).toBeVisible()
        }
        const before = authenticated
        const box = page.locator('.composer textarea')
        await box.fill(prompt)
        await box.press('Enter')
        await expect(page.locator('.message-row[data-role="assistant"] .message-bubble h4').filter({hasText:'Done'})).toHaveCount(index+1,{timeout:45_000})
        expect(authenticated).toBeGreaterThan(before)
        await enterCode(page)
        if (!index) await openFolder(page,project)
        else await expect(page.locator('.code-workspace-path')).toHaveText(project,{timeout:30_000})
        expect(git('rev-parse','HEAD')).toBe(revision)
        expect(git('diff','--','orders.js')).toBe(diff)
        console.log(version, 'profile, chat, loopback authorization, workspace and uncommitted Git edit passed')
      } finally { await closeApp(running,false) }
    }
  } finally {
    server.closeAllConnections()
    server.close()
    for (const path of [project,profile]) await rm(path,{force:true,recursive:true,maxRetries:20,retryDelay:100})
  }
})

test('Talk answers a browser request in chat and Web Search keeps its own provider setup', async () => {
  const {server, baseUrl} = await startFixtureProvider()
  const running = await launchApp()
  try {
    const {page} = running
    await configureProvider(page, baseUrl, 'fixture-ok')
    const draft = page.locator('.composer textarea')
    const computer = page.getByRole('button',{name:'Computer Use',exact:true})
    await draft.fill('Open YouTube in my browser')
    await draft.press('Enter')
    await expect(page.locator('.message-row[data-role="assistant"] .message-bubble h4')).toHaveText('Done')
    await expect(computer).not.toHaveAttribute('aria-current','page')
    const mode = page.locator('.composer-preferences .mode-chip').first().getByRole('button')
    await mode.click()
    await page.getByRole('option',{name:'Web Search',exact:true}).click()
    await draft.fill('Find the documentation')
    await draft.press('Enter')
    await expect(page.getByText(/connect a search provider in Settings/i).first()).toBeVisible()
    await expect(draft).toHaveValue('Find the documentation')
    await expect(computer).not.toHaveAttribute('aria-current','page')
  } finally { await closeApp(running); server.close() }
})

test('a task streams a real reply through the local provider and renders it fully', async () => {
  test.setTimeout(240_000)
  const { server, baseUrl } = await startFixtureProvider()
  const running = await launchApp()
  const { page } = running
  try {
    await configureProvider(page, baseUrl, 'fixture-ok')
    await expect(page.locator('.composer textarea')).toBeVisible({ timeout: 20_000 })
    await page.locator('.composer textarea').fill('Add a retry helper and wire the queue.')
    await page.locator('.composer textarea').press('Enter')

    // The user's request is its own row.
    const userRow = page.locator('.message-row[data-role="user"]').first()
    await expect(userRow).toContainText('Add a retry helper', { timeout: 60_000 })

    // The assistant's reply arrives through the real stream and renders completely.
    const assistant = page.locator('.message-row[data-role="assistant"]').first()
    await expect(assistant.locator('.message-bubble h4')).toHaveText('Done', { timeout: 90_000 })
    await expect(assistant.locator('.message-bubble li')).toHaveCount(2)
    const code = assistant.locator('.code-block')
    await expect(code.locator('.code-lang')).toHaveText('ts')
    await expect(code).toContainText('export const retry')
    await expect(assistant.locator('table.md-table')).toBeVisible()
    await expect(assistant).not.toContainText('```')

    // The run is a real session: it appears in the agent rail with a title.
    await expect(page.locator('.agent-rail .agent-rail-item')).toHaveCount(1, { timeout: 30_000 })

    // Scrolled to the end, the reply must not sit under the floating composer. This
    // was a measured defect (78px of the last lines hidden) before the transcript
    // reserved the composer's real height. The measurement is polled because the
    // transcript settles asynchronously after a streamed reply (a fixed 300 ms wait
    // read a mid-scroll frame under full-suite load); the assertion is unchanged.
    await expect.poll(async () => page.evaluate(() => {
      const transcript = document.querySelector('.transcript')
      if (transcript !== null) transcript.scrollTop = transcript.scrollHeight
      const composer = document.querySelector('.composer-wrap')
      const bubbles = [...document.querySelectorAll('.message-row[data-role="assistant"] .message-bubble')]
      const last = bubbles[bubbles.length - 1]
      if (composer === null || last === undefined) return 0
      return Math.max(0, last.getBoundingClientRect().bottom - composer.getBoundingClientRect().top)
    }), { timeout: 15_000 }).toBe(0)

    // Run Ledger row: the "mode · status" line must be readable in the 360px panel, not
    // clipped to a fragment (it rendered 77px wide inside a 347px row before the fix).
    await page.locator('.right-panel [role="tab"]', { hasText: 'Runs' }).click()
    const subtitle = page.locator('.run-ledger-row-main small').first()
    await expect(subtitle).toBeVisible({ timeout: 30_000 })
    await expect(subtitle).toContainText('·')
    const fit = await subtitle.evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
      text: (element.textContent ?? '').trim()
    }))
    // Fully rendered at this width — no truncation, and the label is not a fragment.
    expect(fit.scroll).toBeLessThanOrEqual(fit.client + 1)
    expect(fit.text).toMatch(/^[a-z]+ · /i)
  } finally {
    await closeApp(running)
    server.close()
  }
})

test('Talk keeps the reading position during streaming and returns to the latest reply', async () => {
  test.setTimeout(180_000)
  // The test releases each SSE chunk only after observing the previous one in
  // Electron. There is no race against a scripted delay or the machine's speed.
  const paragraphs = (label: string, count: number): string =>
    Array.from({ length: count }, (_, i) => `${label} ${i + 1}\n\n`).join('')
  let stream: ServerResponse | undefined
  const { server, baseUrl } = await startFixtureProvider(response => {
    stream = response
    response.write(sseChunk(paragraphs('Opening paragraph', 120)))
  })
  const running = await launchApp()
  try {
    const { page } = running
    await configureProvider(page, baseUrl, 'fixture-slow')
    const draft = page.locator('.composer textarea')
    const transcript = page.locator('.chat-pane .transcript')
    const assistant = transcript.locator('.message-row[data-role="assistant"]')
    const follow = page.locator('.chat-pane .follow-toggle')
    const jump = page.getByRole('button', { name: 'Jump to latest', exact: true })
    const gap = () => transcript.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)
    const top = () => transcript.evaluate(node => node.scrollTop)
    await draft.fill('Stream the reading test')
    await draft.press('Enter')
    await expect(assistant).toContainText('Opening paragraph 120', { timeout: 45_000 })
    if (!stream) throw new Error('The fixture did not receive the reading test request')
    await expect.poll(top).toBeGreaterThan(300)
    await expect.poll(gap).toBeLessThanOrEqual(1)
    await expect(follow).toHaveAttribute('aria-pressed', 'true')

    // A small wheel gesture must pause immediately, even within the last 48px.
    await transcript.hover()
    await page.mouse.wheel(0, -24)
    await expect(follow).toHaveAttribute('aria-pressed', 'false')
    await transcript.press('Home')
    await expect.poll(top).toBe(0)
    const previousHeight = await transcript.evaluate(node => node.scrollHeight)
    stream.write(sseChunk(paragraphs('Middle paragraph', 20)))
    await expect(assistant).toContainText('Middle paragraph 20')
    await expect.poll(() => transcript.evaluate(node => node.scrollHeight)).toBeGreaterThan(previousHeight)
    await expect(transcript.locator('.message-row[data-role="user"]')).toBeInViewport()
    expect(await top()).toBe(0)

    await follow.click()
    await expect.poll(gap).toBeLessThanOrEqual(1)
    stream.write(sseChunk(paragraphs('Later paragraph', 20)))
    await expect(assistant).toContainText('Later paragraph 20')
    await expect.poll(gap).toBeLessThanOrEqual(1)
    const initialHeight = await transcript.evaluate(node => node.clientHeight)
    await draft.fill('Draft line\n'.repeat(10))
    await expect.poll(() => transcript.evaluate(node => node.clientHeight)).toBeLessThan(initialHeight)
    await expect.poll(gap).toBeLessThanOrEqual(1)
    await expect(draft).toBeInViewport()

    await follow.click()
    await expect(follow).toHaveAttribute('aria-pressed', 'false')
    const pausedTop = await top()
    stream.end(sseChunk(paragraphs('Final paragraph', 20)) + 'data: [DONE]\n\n')
    await expect(assistant).toContainText('Final paragraph 20')
    await expect(jump).toBeInViewport()
    expect(Math.abs(await top() - pausedTop)).toBeLessThanOrEqual(1)
    expect(await gap()).toBeGreaterThan(200)
    await jump.click()
    await expect(jump).toBeHidden()
    await expect.poll(gap).toBeLessThanOrEqual(1)
    await expect(assistant.getByText('Final paragraph 20', { exact: true })).toBeInViewport()

    // Returning from a fresh task opens the saved conversation at the latest reply.
    await transcript.press('Home')
    await expect.poll(top).toBe(0)
    await page.locator('.agent-rail-new').click()
    await expect(page.locator('.empty-chat')).toBeVisible()
    await page.locator('.agent-rail-item').first().click()
    await expect(assistant).toContainText('Final paragraph 20')
    await expect.poll(gap).toBeLessThanOrEqual(1)
    await expect(jump).toBeHidden()
  } finally {
    server.closeAllConnections()
    server.close()
    await closeApp(running)
  }
})

test('Stop ends a streaming reply and the UI reports it as stopped', async () => {
  test.setTimeout(180_000)
  const { server, baseUrl } = await startFixtureProvider()
  const running = await launchApp()
  const { page } = running
  try {
    await configureProvider(page, baseUrl, 'fixture-slow')
    await page.locator('.composer textarea').fill('Stream something long.')
    await page.locator('.composer textarea').press('Enter')

    // Streaming is real: partial text appears before the reply is complete.
    const assistant = page.locator('.message-row[data-role="assistant"]').first()
    await expect(assistant).toContainText('part0', { timeout: 90_000 })
    await expect(assistant).not.toContainText('part39')

    // THE reply stop: the composer's Stop button (aria-label "Stop"). The rc43
    // quiet top bar removed the header Stop, and the voice row's "Stop speaking
    // now" would otherwise win a loose /stop/i match.
    const stop = page.getByRole('button', { name: 'Stop', exact: true }).first()
    await expect(stop).toBeVisible({ timeout: 30_000 })
    await stop.click()

    // The turn ends as stopped, not as a completed reply.
    await expect(page.locator('.message-status.warn')).toContainText(/stopped/i, { timeout: 30_000 })
  } finally {
    await closeApp(running)
    server.close()
  }
})


test('IDE Code chat reattaches after reload and retains the finished conversation', async ({}, info) => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-calc-history-'))
  const fixture = await startFixtureProvider()
  const running = await launchApp()
  try {
    const page = running.page
    await writeFile(join(root, 'main.cpp'), 'int main(){return 0;}')
    await configureProvider(page, fixture.baseUrl, 'fixture-slow')
    await enterCode(page)
    await openFolder(page, root)
    const dock = page.locator('.code-ai-dock')
    const showDock = async () => { if (!await dock.isVisible()) await page.getByRole('button', {name:'Toggle AI dock'}).click() }
    await showDock()
    const mode = dock.getByRole('button', {name:'Mode',exact:true})
    if (await mode.getAttribute('data-value') !== 'code') await chooseCustomOption(page, mode, 'code')
    const agent = page.locator('.code-agent-panel')
    await agent.locator('textarea').fill('Stream something long about this calculator')
    await agent.locator('.code-agent-run').click()
    await expect(agent.locator('.code-agent-stream')).toContainText('part0')
    await expect(agent).not.toContainText('No completed response was saved')
    await page.reload()
    const offline = page.getByRole('button', {name:/continue offline/i})
    await expect(offline.or(page.locator('.app-shell')).first()).toBeVisible({timeout:45_000})
    if (await offline.isVisible()) await enterApp(page)
    await enterCode(page)
    await showDock()
    await expect(agent.locator('.code-agent-history')).toContainText('part39', {timeout:45_000})
    await expect(agent.getByRole('button',{name:'Agent conversation',exact:true})).toBeVisible()
    const transcript = agent.getByRole('region', {name:'Conversation', exact:true})
    await transcript.focus()
    await transcript.press('Home')
    await expect.poll(() => transcript.evaluate(node => node.scrollTop)).toBe(0)
    await transcript.press('End')
    await expect.poll(() => transcript.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
    await expect(agent.locator('textarea')).toBeInViewport()
    await page.screenshot({path: info.outputPath('restored-conversation.png')})
    await agent.getByRole('button',{name:'New',exact:true}).click()
    const history = agent.getByRole('button',{name:'Agent conversation',exact:true})
    await history.click()
    await page.getByRole('option',{name:/Stream something long/}).click()
    await expect(agent.locator('.code-agent-history')).toContainText('part39')
  } finally {
    await closeApp(running)
    fixture.server.closeAllConnections()
    await new Promise<void>(done => fixture.server.close(() => done()))
    await rm(root, {recursive:true,force:true})
  }
})

test('Code chat streams a tool edit into the editor, shows file counts and opens the website preview', async ({}, info) => {
  test.setTimeout(210_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-agent-website-'))
  const fixture = await startFixtureProvider()
  const running = await launchApp()
  try {
    await writeFile(join(root,'index.html'), '<!doctype html><title>Website fixture</title><h1>Project website</h1>')
    const {page} = running
    await configureProvider(page, fixture.baseUrl, 'fixture-ok')
    await enterCode(page)
    await openFolder(page, root)
    await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
    const dock = page.locator('.code-ai-dock')
    if (!await dock.isVisible()) await page.getByRole('button',{name:'Toggle AI dock'}).click()
    const mode = dock.getByRole('button',{name:'Mode',exact:true})
    if (await mode.getAttribute('data-value') !== 'code') await chooseCustomOption(page,mode,'code')
    const access = dock.getByRole('button',{name:'Permission',exact:true})
    await chooseCustomOption(page,access,'execute')
    const panel = dock.locator('.code-agent-panel')
    await panel.locator('textarea').fill('Demonstrate editing the local website')
    await panel.locator('.code-agent-run').click()
    await expect(page.locator('.sx-new-buffer[data-streaming=true]')).toContainText('body', {timeout:30_000})
    await expect(panel.locator('.code-agent-history')).toContainText('Website changes ready for review.',{timeout:60_000})
    await expect(panel.getByLabel('Proposed file changes')).toContainText('theme.css')
    await expect(page.frameLocator('iframe[title="Project website"]').getByRole('heading')).toHaveText('Project website')
    await expect(page.locator('.code-editor-shell .monaco-editor').first()).toBeVisible()
    await page.screenshot({path:info.outputPath('chat-edit-and-preview.png')})
  } finally {
    await closeApp(running)
    fixture.server.closeAllConnections()
    await new Promise<void>(done => fixture.server.close(() => done()))
    await rm(root,{recursive:true,force:true})
  }
})

test('Verify edits waits for editor acceptance, then runs a reviewed project test', async ({}, info) => {
  test.setTimeout(210_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-agent-website-'))
  const fixture = await startFixtureProvider()
  const running = await launchApp()
  try {
    await writeFile(join(root,'index.html'), '<!doctype html><title>Website fixture</title><h1>Project website</h1>')
    await writeFile(join(root,'package.json'), JSON.stringify({private:true,name:'reviewed-project',scripts:{test:'node verify.cjs'}}))
    await writeFile(join(root,'verify.cjs'), "const fs=require('node:fs');require('node:assert').match(fs.readFileSync('theme.css','utf8'),/green/);fs.writeFileSync('checked.txt','passed')")
    const {page} = running
    await configureProvider(page, fixture.baseUrl, 'fixture-ok')
    await enterCode(page)
    await openFolder(page, root)
    await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
    const dock = page.locator('.code-ai-dock')
    if (!await dock.isVisible()) await page.getByRole('button',{name:'Toggle AI dock'}).click()
    const mode = dock.getByRole('button',{name:'Mode',exact:true})
    if (await mode.getAttribute('data-value') !== 'code') await chooseCustomOption(page,mode,'code')
    const access = dock.getByRole('button',{name:'Permission',exact:true})
    await chooseCustomOption(page,access,'execute')
    const panel = dock.locator('.code-agent-panel')
    const { readFile } = await import('node:fs/promises')
    await panel.getByRole('checkbox',{name:'Verify edits'}).check()
    await panel.locator('textarea').fill('Demonstrate editing the local website')
    await panel.locator('.code-agent-run').click()
    const accept = page.locator('.sx-new-file').getByRole('button',{name:'Accept file'})
    await expect(accept).toBeVisible({timeout:45_000})
    await expect(readFile(join(root,'theme.css'))).rejects.toMatchObject({code:'ENOENT'})
    await page.screenshot({path:info.outputPath('awaiting-review.png')})
    await accept.click()
    const dialog = page.getByRole('dialog').filter({has:page.getByRole('heading',{name:/Run project task:/})})
    await expect(dialog).toBeVisible({timeout:40_000})
    await expect(readFile(join(root,'checked.txt'))).rejects.toMatchObject({code:'ENOENT'})
    await dialog.locator('.approval-actions button').last().click()
    await expect.poll(()=>readFile(join(root,'checked.txt'),'utf8').catch(()=>''),{timeout:45_000}).toBe('passed')
    await expect(panel.locator('.code-agent-history')).toContainText('Website changes ready for review.', {timeout:45_000})
  } finally {
    await closeApp(running)
    fixture.server.closeAllConnections()
    await new Promise<void>(done => fixture.server.close(() => done()))
    await rm(root,{recursive:true,force:true})
  }
})

test('Code agent checks a live dev server, presents the requested route and stops it on close', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(),'sxclaw-live-demo-'))
  const fixture = await startFixtureProvider()
  const instance = await launchApp()
  try {
    const {page} = instance
    await writeFile(join(root,'package.json'), JSON.stringify({name:'inventory-demo',private:true,scripts:{dev:'node server.cjs'}}))
    await writeFile(join(root,'server.cjs'), [
      'const http = require("node:http");',
      'const app = http.createServer((req,res) => {res.setHeader("Content-Type","text/html");res.end(req.url === "/dashboard" ? "<title>Loading</title><h1>Inventory</h1><script>document.title=\'Inventory dashboard\'</script>" : "<title>Home</title>")});',
      'app.listen(0,"127.0.0.1",() => console.log("Local: http://localhost:" + app.address().port));'
    ].join('\n'))
    await configureProvider(page,fixture.baseUrl,'fixture-ok')
    await enterCode(page); await openFolder(page,root)
    await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
    const dock = page.locator('.code-ai-dock')
    if (!await dock.isVisible()) await page.getByRole('button',{name:'Toggle AI dock'}).click()
    const mode = dock.getByRole('button',{name:'Mode',exact:true})
    if (await mode.getAttribute('data-value') !== 'code') await chooseCustomOption(page,mode,'code')
    await chooseCustomOption(page,dock.getByRole('button',{name:'Permission',exact:true}),'execute')
    const panel = dock.locator('.code-agent-panel')
    await expect(panel.getByRole('checkbox',{name:'Verify edits'})).not.toBeChecked()
    await panel.locator('textarea').fill('Preview the running dashboard')
    await panel.locator('.code-agent-run').click()
    for (const title of [/Run project task:/, /Verify page in browser/]) {
      const dialog = page.getByRole('dialog').filter({has:page.getByRole('heading',{name:title})})
      await expect(dialog).toBeVisible({timeout:75_000})
      await dialog.locator('.approval-actions button').last().click()
    }
    const frame = page.frameLocator('iframe[title="Project website"]')
    await expect(frame.getByRole('heading')).toHaveText('Inventory',{timeout:75_000})
    const url = await page.locator('iframe[title="Project website"]').getAttribute('src')
    expect(url).toMatch(/\/dashboard$/)
    expect((await fetch(url!)).status).toBe(200)
    await page.getByRole('button',{name:'Check layout',exact:true}).click()
    await expect(panel.locator('textarea')).toHaveValue(/dashboard.*layout true.*1440 px/, {timeout:15_000})
    await page.getByRole('button',{name:'Close preview',exact:true}).click()
    await expect.poll(async () => {try {await fetch(url!);return true} catch {return false}},{timeout:30_000}).toBe(false)
  } finally {
    await closeApp(instance)
    fixture.server.closeAllConnections()
    await new Promise<void>(done => fixture.server.close(() => done()))
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})

test('Fix with AI prepares a failed task for Code without sending raw logs or losing a draft', async ({}, info) => {
  test.setTimeout(150_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-task-repair-'))
  const fixture = await startFixtureProvider()
  const running = await launchApp()
  try {
    const {page} = running
    await writeFile(join(root,'package.json'),JSON.stringify({private:true,name:'broken-project',scripts:{test:'node test.cjs'}}))
    await writeFile(join(root,'test.cjs'),"console.error('TS2304 Cannot find name private_log_marker');process.exit(1)")
    await configureProvider(page,fixture.baseUrl,'fixture-ok')
    await enterCode(page)
    await openFolder(page,root)
    await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
    const dock = page.locator('.code-ai-dock')
    if (!await dock.isVisible()) await page.getByRole('button',{name:'Toggle AI dock'}).click()
    const mode = dock.getByRole('button',{name:'Mode',exact:true})
    if (await mode.getAttribute('data-value') !== 'code') await chooseCustomOption(page,mode,'code')
    const input = dock.locator('.code-agent-panel textarea')
    await input.fill('Keep my draft')
    const tab = page.getByRole('tab',{name:'Tasks',exact:true})
    if (await page.locator('.code-bottom-panel').getAttribute('data-collapsed') === 'true' || await tab.getAttribute('aria-selected') !== 'true') await tab.click()
    await page.getByRole('button',{name:'Run: npm run test',exact:true}).first().click()
    const row = page.locator('.code-task-run-row',{hasText:'npm run test'}).first()
    await expect(row).toHaveAttribute('data-state','failed',{timeout:60_000})
    await row.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('private_log_marker',{timeout:15_000})
    await page.getByRole('button',{name:'Fix with AI',exact:true}).click()
    await expect(input).toHaveValue(/Keep my draft[\s\S]*npm:test[\s\S]*TS2304/)
    expect(await input.inputValue()).not.toContain('private_log_marker')
    await page.screenshot({path:info.outputPath('repair-draft.png')})
  } finally {
    await closeApp(running)
    fixture.server.closeAllConnections()
    await new Promise<void>(done=>fixture.server.close(()=>done()))
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})
