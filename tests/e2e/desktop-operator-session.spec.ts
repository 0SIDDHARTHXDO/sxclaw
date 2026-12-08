import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from 'playwright/test'
import { PowerShellDesktopHost } from '../../packages/computer-use/src/windows-host'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('desktop operator receives frames, asks a question and focuses a test browser with permission', async () => {
  test.setTimeout(300_000)
  let catalogs = 0
  let turns = 0
  let focusRetries = 0
  let sawFrame = false
  let actedFrame = ''
  let sawSessionTools = false
  let sawCollectedSource = false
  let sawRecalledSource = false
  let sawAnswer = false
  let exerciseTyping = false
  const typedText = 'SXCLAW browser input verified'
  const receivedReply = 'Local contact confirms Tuesday at ten'
  const followUp = 'Tuesday works for me'
  let sawReply = false
  let waitStartedAt = 0
  let replyDeliveredAt = 0
  let notifyWaitStarted!: () => void
  const waitStarted = new Promise<void>(resolve => { notifyWaitStarted = resolve })
  const title = 'SXCLAW local browser qualification ' + process.pid
  const server = createServer(async (req, res) => {
    if (req.url === '/reply') {
      await waitStarted
      if (res.destroyed) return
      await new Promise(resolve => setTimeout(resolve, 1800))
      replyDeliveredAt = Date.now()
      res.end(receivedReply)
      return
    }
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html')
      res.end(`<title>${title}</title><body style="background:rgb(25,133,207)"><main>
        <label>Test entry <input autofocus oninput="if(!document.querySelector('li'))document.title=this.value"></label>
        <button id="send">Send message to Demo Contact</button><ol aria-label="Conversation"></ol></main><script>
        const field=document.querySelector('input'), list=document.querySelector('ol');
        function add(text){const item=document.createElement('li');item.textContent=text;list.append(item)}
        function sendMessage(){if(!field.value)return;
          add(field.value);field.value='';document.title='Sent '+list.children.length;
          if(list.children.length===1)fetch('/reply').then(response=>response.text()).then(add)
          field.focus()
        }
        document.querySelector('#send').onclick=sendMessage
        field.addEventListener('keydown',e=>{if(e.key==='Enter')sendMessage()})
        </script></body>`)
      return
    }
    res.setHeader('Content-Type', 'application/json')
    if (req.url?.endsWith('/models')) {
      catalogs++
      if (catalogs === 1) { res.writeHead(503); res.end(); return }
      if (catalogs === 2) { res.end(); return }
      res.end(JSON.stringify({ data: [{ id: 'fixture-vision', capabilities: ['vision', 'tools'] }] })); return
    }
    if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) { res.writeHead(404); res.end(); return }
    let body = ''
    for await (const chunk of req) body += chunk.toString()
    const request = JSON.parse(body)
    const probeContent = request.messages.at(-1)?.content
    if (Array.isArray(probeContent) && probeContent.some((part:{type:string})=>part.type === 'image_url') && !request.tools) {
      const { PNG } = await import('pngjs')
      const pixels = PNG.sync.read(Buffer.from(probeContent.find((part:{type:string})=>part.type==='image_url').image_url.url.split(',')[1],'base64'))
      const glyphs = ['111101101101111','010110010010111','111001111100111','111001111001111','101101111001001','111100111001111','111100111101111','111001001001001','111101111101111','111101111001111']
      let answer=''
      for(let digit=0;digit<4;digit++) {
        let glyph=''
        for(let y=0;y<5;y++) for(let x=0;x<3;x++) {
          glyph += pixels.data[4*((18+12*y)*pixels.width+18+(digit*4+x)*12)]! < 100 ? '1':'0'
        }
        answer+=glyphs.indexOf(glyph)
      }
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:answer},finish_reason:'stop'}]})); return
    }
    if (request.tools?.some((tool:{function:{name:string}})=>tool.function.name==='report_probe')) {
      res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'probe',type:'function',function:{name:'report_probe',arguments:'{}'}}]},finish_reason:'tool_calls'}]}));return
    }
    if (!request.tools?.some((tool: { function: { name: string } }) => tool.function.name === 'need_user')) {
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Which test?\n```choose\nUnit tests\nIntegration tests\n```' }, finish_reason: 'stop' }] })); return
    }
    if (turns === 0) {
      const prompt = request.messages.find((message: { role: string }) => message.role === 'system')?.content
      sawSessionTools = typeof prompt === 'string' && prompt.includes('90 minutes') &&
        prompt.includes('Available tools for this session:') && prompt.includes('open_application')
    }
    sawFrame ||= body.includes('data:image/png;base64,')
    sawAnswer ||= body.includes('Use the local test browser')
    const previousTool = request.messages.filter((entry: {role:string}) => entry.role === 'tool').at(-1)
    const focusFailed = turns === 2 && /not visible in the current primary|Windows kept another window|requested window is still minimized/iu.test(String(previousTool?.content))
    if (focusFailed && focusRetries < 2) focusRetries++
    else turns++
    if (turns === 3) {
      const observation = request.messages.filter((entry: {content: unknown}) => Array.isArray(entry.content)).at(-1)
      actedFrame = observation?.content.find((part: {type:string}) => part.type === 'image_url')?.image_url?.url ?? ''
    }
    let name = 'task_complete'
    let args: Record<string, unknown> = { summary: 'Verified the test browser.', reasoning: 'The requested result was observed.' }
    if (turns === 1) {
      name = 'need_user'
      args = { question: 'Which test browser should I focus?\n```choose\nUse the local test browser\nUse another window\n```', reasoning: 'Ask for the target.' }
    } else if (turns === 2 || (exerciseTyping && turns === 3)) {
      const target = turns === 2 ? title : 'SXCLAW nonexistent qualification window'
      name = 'focus_window'
      args = { title_substring: target, reasoning: 'Focus the requested browser.', expected_state: { summary: 'Test page exists', predicates: [{ kind: 'window_title', target }] } }
    } else if (!exerciseTyping && turns === 3) {
      name = 'research_capture'
      args = { reasoning: 'Collect the visible browser source.', expected_state: { summary: 'Source visible', predicates: [{kind:'window_title',target:title}] } }
    } else if (!exerciseTyping && turns === 4) {
      sawCollectedSource = String(previousTool?.content).includes('Source [1]') && String(previousTool?.content).includes('Send message to Demo Contact')
      name = 'research_review'
      args = { source_id: 1, reasoning: 'Retrieve the collected source.', expected_state: { summary: 'Review original', predicates: [] } }
    } else if (!exerciseTyping && turns === 5) {
      sawRecalledSource = String(previousTool?.content).includes('Source [1]') && String(previousTool?.content).includes('Send message to Demo Contact')
    } else if (exerciseTyping && turns === 4) {
      args = { summary: 'Premature completion', reasoning: 'Tests rejection after a failed action.' }
    } else if (exerciseTyping && turns === 5 && await browserPage.evaluate(() => document.hasFocus() && document.activeElement?.tagName === 'INPUT')) {
      name = 'type'
      args = { text: typedText, reasoning: 'Fill the local test input.', expected_state: { summary: 'Form updated', predicates: [{ kind: 'window_title', target: typedText }] } }
    }
    if (exerciseTyping && (turns === 6 || turns === 10)) {
      name = 'find_element'
      args = {description:'Send message to Demo Contact',reasoning:'Check the recipient on the Send control.',expected_state:{summary:'Find send control',predicates:[]}}
    } else if (exerciseTyping && (turns === 7 || turns === 11)) {
      const result = request.messages.filter((m:{role:string})=>m.role==='tool').at(-1)
      const id = /Found \[(\d+)\]/u.exec(String(result?.content))?.[1]
      name = 'element_click'
      args = {element_id:id ?? '',reasoning:'Send the authorized text once.',expected_state:{summary:'Message delivered',predicates:[{kind:'window_title',target:turns===7?'Sent 1':'Sent 3'}]}}
    } else if (exerciseTyping && turns === 8) {
      name = 'wait'
      waitStartedAt = Date.now()
      notifyWaitStarted()
      args = {ms:12000,until_text:'confirms Tuesday',reasoning:'Wait for the local contact.',expected_state:{summary:'Read the reply',predicates:[]}}
    } else if (exerciseTyping && turns === 9) {
      const tool = request.messages.filter((m:{role:string})=>m.role==='tool').at(-1)
      sawReply = String(tool?.content).includes(receivedReply)
      if (sawReply) {
        name = 'type'
        args = {text:followUp,reasoning:'Answer the observed reply.',expected_state:{summary:'Draft reply',predicates:[{kind:'focus_is',target:'chrome'}]}}
      }
    }
    if (exerciseTyping && turns === 12 && sawReply) args = {summary:'The contact replied: ' + receivedReply + '. I sent: ' + followUp,reasoning:'The received message and the sent follow-up were verified.'}
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', tool_calls: [{ type: 'function', id: 'step' + turns, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Local server did not start')
  const origin = 'http://127.0.0.1:' + address.port
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force-renderer-accessibility'] })
  const browserPage = await browser.newPage()
  await browserPage.goto(origin + '/fixture')
  await browserPage.getByLabel('Test entry').click()
  const running = await launchApp()
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-choice-test-'))
  try {
    const { page } = running
    await enterApp(page)
    await page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true }).click()
    const library = page.locator('.model-setup-dialog')
    await library.getByRole('button', { name: 'Local API', exact: true }).click()
    const form = page.locator('.provider-connection')
    await form.getByLabel('Display name', { exact: true }).fill('Qualification')
    await form.getByLabel('Base URL', { exact: true }).fill(origin + '/v1')
    await form.getByLabel(/Default model/).fill('fixture-vision')
    await form.getByRole('button', { name: 'Save securely' }).click()
    await expect.poll(() => catalogs).toBe(3)
    const provider = await page.evaluate(async () => {
      const result = await window.desktopApi.providers.list()
      if (!result.ok) throw new Error(result.error.message)
      return result.data.find(item => item.label === 'Qualification')?.id
    })
    expect(provider).toBeTruthy()
    await library.getByRole('button', { name: 'Close model setup' }).click()
    const draft = page.locator('.chat-pane textarea').last()
    await page.getByRole('button',{name:'Computer Use',exact:true}).click()
    await page.getByRole('button',{name:'Operator settings'}).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByLabel('Session time limit').selectOption('90')
    await panel.getByLabel('Screen operator').selectOption(provider + '/fixture-vision')
    await panel.getByRole('button', {name:'Test model capabilities'}).click()
    await expect(panel.getByTestId('model-check-result')).toContainText('Screen reading · Verified')
    await expect(panel.getByTestId('model-check-result')).toContainText('Tool calling · Verified')
    await panel.getByRole('checkbox', { name: 'Chrome', exact: true }).check()
    await draft.fill('Use my browser and focus the local test page')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(panel.getByText(/min elapsed.*min left/)).toBeVisible()
    await expect(page.locator('.computer-chat-status')).toContainText('Which test browser', { timeout: 45000 })
    await expect(panel.getByRole('img')).toBeVisible()
    await expect.poll(async()=>{
      const overlay = running.app.windows().find(window => window.url().startsWith('data:text/html'))
      return overlay ? await overlay.locator('strong').textContent() : null
    }).toBe('SXCLAW')
    await panel.getByRole('button', { name: 'Use the local test browser', exact: true }).click()
    await expect(draft).toHaveValue('Use the local test browser')
    // Minimize the exact fixture window using Win32. Chromium's reported windowState
    // can lag the native window placement while another app owns keyboard focus.
    const minimizeFixture = [
      "Add-Type -Namespace Fixture -Name Window -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern bool ShowWindow(System.IntPtr h, int n); [System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern bool IsIconic(System.IntPtr h);'",
      "$fixture = @(Get-Process chrome | Where-Object { $_.MainWindowTitle -eq '" + title + " - Google Chrome' })",
      "if ($fixture.Count -ne 1) {throw 'Expected exactly one local fixture window'}",
      "$window = $fixture[0].MainWindowHandle",
      "[void][Fixture.Window]::ShowWindow($window, 6)",
      "if (-not [Fixture.Window]::IsIconic($window)) {throw 'Fixture window failed to minimize'}"
    ].join('; ')
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', minimizeFixture], {windowsHide:true})
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    const retryApproval = page.getByRole('dialog').filter({has: page.locator('.approval-description').filter({hasText:'Approve focus_window for this step?'}).filter({hasText:title})})
    await page.addLocatorHandler(retryApproval, async modal => {
      await modal.locator('.approval-actions .primary-button').click()
    }, {times:2})
    await expect(page.locator('.computer-chat-status')).toContainText('Verified the test browser.', { timeout: 120000 })
    expect(sawFrame && sawAnswer && sawSessionTools).toBe(true)
    const colored = await page.evaluate(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 64; canvas.height = 40
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0, 64, 40)
      const data = ctx.getImageData(0,0,64,40).data
      let count = 0
      for (let i=0; i<data.length; i+=4) if (Math.abs(data[i]! - 25)<7 && Math.abs(data[i+1]! - 133)<7 && Math.abs(data[i+2]! - 207)<7) count++
      return count
    }, actedFrame)
    expect(colored).toBeGreaterThan(50)
    expect(sawCollectedSource && sawRecalledSource).toBe(true)
    expect(turns).toBe(5)
    turns = 0
    focusRetries = 0
    exerciseTyping = true
    await draft.fill('Use my browser to send the message to the local test contact, read the response and reply once.')
    await page.getByRole('button',{name:'Operator settings'}).click()
    await panel.getByLabel('Approvals').selectOption('1')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(panel.getByText(/min elapsed.*min left/)).toBeVisible()
    await expect(page.locator('.computer-chat-status')).toContainText('Which test browser', { timeout: 45000 })
    await draft.fill('Use the local test browser again')
    await draft.press('Enter')
    await expect(page.locator('.computer-chat-status')).toContainText('The contact replied: ' + receivedReply + '. I sent: ' + followUp, { timeout: 120000 })
    expect(sawReply).toBe(true)
    expect(waitStartedAt).toBeGreaterThan(0)
    expect(replyDeliveredAt - waitStartedAt).toBeGreaterThanOrEqual(1500)
    await expect(browserPage.locator('li')).toHaveText([typedText, receivedReply, followUp])
    expect(turns).toBe(12)
    await writeFile(join(workspace, 'sample.py'), 'print("hello")\n')
    await enterCode(page)
    await openFolder(page, workspace)
    if (!(await page.locator('.code-ai-dock').isVisible())) await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const input = page.locator('.code-ai-composer textarea').first()
    await input.fill('Ask me which tests to write')
    await input.press('Enter')
    const choices = page.locator('.code-ai-transcript .choice-picker')
    await choices.getByRole('button', { name: 'Unit tests', exact: true }).click()
    await expect(input).toHaveValue('Unit tests')
    await choices.getByRole('button', { name: /Other/i }).click()
    await expect(input).toBeFocused()
  } finally {
    await closeApp(running)
    await browser.close()
    server.closeAllConnections()
    server.close()
    await rm(workspace,{ recursive: true, force: true })
  }
})


test('selects one of two same-title Chrome windows and draws a stroke in its editor', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(90_000)
  const title = 'SXCLAW drawing test ' + process.pid
  const host = new PowerShellDesktopHost()
  const editors: import('playwright').Browser[] = []
  try {
    for (let i = 0; i < 2; i++) {
      const browser = await chromium.launch({ channel: 'chrome', headless: false })
      editors.push(browser)
      const page = await browser.newPage()
      await page.setContent(`<title>${title}</title><style>*{margin:0}canvas{display:block}</style><canvas></canvas>
        <script>
          const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d')
          canvas.width=innerWidth; canvas.height=innerHeight
          canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(e.offsetX,e.offsetY)}
          canvas.onpointermove=e=>{if(e.buttons===1){ctx.lineTo(e.offsetX,e.offsetY);ctx.stroke()}}
        </script>`)
    }
    const windows = (await host.listWindows()).filter(win => win.title.includes(title))
    expect(windows).toHaveLength(2)
    const target = windows[1]!
    expect((await host.focusWindow(title, target)).ok).toBe(true)
    const focused = (await host.listWindows())[0]!
    expect([focused.hwnd, focused.pid]).toEqual([target.hwnd, target.pid])
    const rect = focused.captureRect ?? focused.rect
    const start = {x: Math.round(rect.x + rect.width * .4), y: Math.round(rect.y + rect.height * .55)}
    const end = {...start, x: start.x + 120}
    expect((await host.windowFromPoint(start))?.pid).toBe(target.pid)
    expect((await host.windowFromPoint(end))?.pid).toBe(target.pid)
    await host.drag(start, end, 450)
    const pixelCounts = await Promise.all(editors.map(browser => browser.contexts()[0]!.pages()[0]!.evaluate(() => {
      const canvas = document.querySelector('canvas')!
      return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.filter((v,i) => i % 4 === 3 && v > 0).length
    })))
    expect(pixelCounts.filter(count => count > 50)).toHaveLength(1)
    expect(pixelCounts).toContain(0)
  } finally {
    await host.dispose()
    await Promise.all(editors.map(browser => browser.close()))
  }
})

test('collects and recalls two real Chrome tabs using Windows keyboard navigation', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(80000)
  const { ResearchSources } = await import('../../packages/computer-use/src/research-sources')
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({channel:'chrome', headless:false, args:['--force-renderer-accessibility']})
  try {
    const context = await browser.newContext()
    const titles = ['First reference ' + process.pid, 'Second reference ' + process.pid]
    const values = ['Inspect the sample before curing.', 'Cure the sample for seven minutes.']
    const pages = []
    for (let index = 0; index < titles.length; index++) {
      const page = await context.newPage()
      await page.setContent('<title>' + titles[index] + '</title><main><h1>' + titles[index] + '</h1><p>' + values[index] + '</p></main>')
      pages.push(page)
    }
    await pages[0]!.bringToFront()
    const first = (await host.listWindows()).find(win => win.title.includes(titles[0]!))!
    expect(first).toBeDefined()
    expect((await host.focusWindow(first.title, first)).ok).toBe(true)
    const sources = new ResearchSources()
    for (let i = 0; i < 2; i++) {
      await expect.poll(async () => (await host.listWindows())[0]?.title).toContain(titles[i]!)
      const text = await host.readText(undefined, first.hwnd)
      expect(text).toContain(values[i]!)
      sources.capture(titles[i]!, text)
      await host.key(i === 0 ? 'ctrl+tab' : 'ctrl+shift+tab', first.hwnd)
    }
    await expect.poll(async () => (await host.listWindows())[0]?.title).toContain(titles[0]!)
    expect(sources.review(2)).toContain(values[1]!)
    expect(sources.review(1)).toContain(values[0]!)
    expect(sources.report()).toContain(titles[1]!)
  } finally {
    await browser.close()
    await host.dispose()
  }
})
