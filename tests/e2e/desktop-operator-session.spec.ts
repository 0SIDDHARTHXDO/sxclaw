import { pickDropdown } from './custom-select'
import {handleOperatorProbe} from './operator-probe-fixture'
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
  let observedFocus = ''
  let sawSessionTools = false
  let sawCollectedSource = false
  let sawRecalledSource = false
  let sawControlMap = false
  let decoy: import('playwright').Page | undefined
  const focusProbe = process.env.SXCLAW_QA_FOCUS_SWITCH === '1' ? new PowerShellDesktopHost() : undefined
  let restored = false
  let diverted = false
  let interruptedWait = false
  const otherTitle = 'SXCLAW second test window ' + process.pid
  let controlStatus = 'No response to discovery'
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
      if (focusProbe && decoy) {
        await new Promise(resolve => setTimeout(resolve, 650))
        const second = (await focusProbe.listWindows()).find(win => win.title.includes(otherTitle))
        if (second) {
          await focusProbe.focusWindow(otherTitle, second).catch(() => null)
          interruptedWait = (await focusProbe.listWindows())[0]?.hwnd === second.hwnd
        }
      }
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
    if(await handleOperatorProbe(request,res)) return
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
    if (exerciseTyping && focusProbe) {
      const front = (await focusProbe.listWindows())[0]
      const messageCount = await browserPage.locator('li').count()
      const source = String(previousTool?.content ?? '')
      const checks = ['changed', 'denied', 'unavailable', 'interrupted', 'stale', 'not visible', 'failed', 'verified', 'not found', 'no match', 'until_any', 'element_id', 'blocked', 'time limit', 'window title']
      const foreground = front?.title.includes(await browserPage.title()) ? 'target' : front?.title.includes(otherTitle) ? 'decoy'
        : front?.exe.toLowerCase() === 'chrome.exe' ? 'external Chrome' : front?.exe.toLowerCase() === 'sxclaw.exe' ? 'client' : 'other app'
      console.log('Local fixture after', turns, foreground, 'input', await browserPage.evaluate(() => document.activeElement?.tagName === 'INPUT'), 'messages', messageCount, checks.filter(key => source.toLowerCase().includes(key)).join('/'))
    }
    const focusFailed = turns === 2 && /not visible in the current primary|Windows kept another window|requested window is still minimized/iu.test(String(previousTool?.content))
    if (focusFailed && focusRetries < 2) focusRetries++
    else turns++
    if (turns === 3) {
      const observation = request.messages.filter((entry: {content: unknown}) => Array.isArray(entry.content)).at(-1)
      observedFocus = await browserPage.evaluate(() => document.hasFocus() ? 'Fixture focused.' : 'No fixture focus.')
      actedFrame = observation?.content.find((part: {type:string}) => part.type === 'image_url')?.image_url?.url ?? ''
    }
    let name = 'task_complete'
    let args: Record<string, unknown> = { summary: 'Verified the test browser.', reasoning: 'The requested result was observed.' }
    if (turns === 1) {
      name = 'need_user'
      args = { question: 'Which test browser should I focus?\n```choose\nUse the local test browser\nUse another window\n```', reasoning: 'Ask for the target.' }
    } else if (exerciseTyping && focusProbe && (turns === 3 || turns === 4)) {
      // Restoring the browser does not guarantee the input kept keyboard
      // focus. Locate and click it through the actual operator, then require
      // both document and input focus before the typing turn below.
      if (turns === 3) {
        name = 'wait'
        args = {ms:8000,until_control:'Test entry',stable_ms:350,reasoning:'Locate the local draft field.',
          expected_state:{summary:'Draft field available',predicates:[{kind:'window_title',target:title}]}}
      } else {
        const id = /Use element_id "(\d+)"/u.exec(String(previousTool?.content))?.[1]
        name = 'element_click'
        args = {element_id:id ?? '',reasoning:'Focus the reviewed draft field.',
          expected_state:{summary:'Local draft selected',predicates:[{kind:'window_title',target:title}]}}
      }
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
      name = 'wait'
      args = { ms:12000, until_control:'Send message to Demo Contact', stable_ms:400, reasoning:'Wait for Chrome accessibility after restoring a minimized window.',expected_state:{summary:'Send control is ready', predicates:[]} }
    } else if (!exerciseTyping && turns === 6) {
      if (focusProbe) {
        // A separate browsing context opens a second native window. Interrupt a
        // read after the previous observation, without targeting a real profile.
        decoy = await browser.newPage()
        await decoy.setContent('<title>' + otherTitle + '</title><input autofocus>')
        await decoy.bringToFront()
        // Playwright can emulate document focus. Check the native foreground HWND instead.
        const windows = await focusProbe.listWindows()
        const other = windows.find(win => win.title.includes(otherTitle))
        if (other && windows.some(win => win.title.includes(title) && win.hwnd !== other.hwnd)) {
          if (windows[0]?.hwnd !== other.hwnd) await focusProbe.focusWindow(otherTitle, other)
          diverted = (await focusProbe.listWindows())[0]?.hwnd === other.hwnd
        }
      }
      name = 'read_text'
      args = { mode: 'controls', query: 'Demo Contact', reasoning: 'Discover a visible action by label.', expected_state: { summary: 'Controls listed', predicates: [{kind:'window_title',target:title}] } }
    } else if (!exerciseTyping && turns === 7) {
      if (focusProbe) restored = (await focusProbe.listWindows())[0]?.title.includes(title) === true
      const labels = String(previousTool?.content)
      controlStatus = 'button=' + labels.includes('Button') + ', match=' + labels.includes('Send message to Demo Contact') + ', enabled=' + labels.includes('enabled') + ', unavailable=' + labels.includes('unavailable') + ', empty=' + labels.includes('No matching visible')
      sawControlMap = labels.includes('Button') && labels.includes('Send message to Demo Contact') && labels.includes('enabled')
      if (!sawControlMap) {
        // Keep raw foreground text and control labels out of failure reports.
        const focused = await browserPage.evaluate(() => document.hasFocus())
        const outcomes = (request.messages as Array<{role: string, content: unknown}>)
          .filter(message => message.role === 'tool').slice(-2)
          .map(message => {
            const content = String(message.content)
            if (/focus|changed window|foreground|target changed/i.test(content)) return 'window changed'
            if (/time limit|timed? out|timeout|expired/i.test(content)) return 'timed out'
            if (/permission|not allowed|blocked|declined/i.test(content)) return 'not permitted'
            if (/control labels|use element_id/i.test(content)) return 'controls returned'
            return 'unclassified'
          })
        controlStatus += ', fixture still focused=' + focused + ', last checks=' + outcomes.join(' / ')
      }
    } else if (exerciseTyping && turns === 4) {
      args = { summary: 'Premature completion', reasoning: 'Tests rejection after a failed action.' }
    } else if (exerciseTyping && turns === 5 && await browserPage.evaluate(() => document.hasFocus() && document.activeElement?.tagName === 'INPUT')) {
      name = 'type'
      args = { text: typedText, reasoning: 'Fill the local test input.', expected_state: { summary: 'Form updated', predicates: [{ kind: 'window_title', target: typedText }] } }
    }
    if (exerciseTyping && (turns === 6 || turns === 10)) {
      name = 'wait'
      args = {until_control:'Send message to Demo Contact',ms:10000,stable_ms:350,reasoning:'Check the recipient on the stable Send control.',expected_state:{summary:'Find send control',predicates:[]}}
    } else if (exerciseTyping && (turns === 7 || turns === 11)) {
      const result = request.messages.filter((m:{role:string})=>m.role==='tool').at(-1)
      const id = /Use element_id "(\d+)"/u.exec(String(result?.content))?.[1]
      name = 'element_click'
      args = {element_id:id ?? '',reasoning:'Send the authorized text once.',expected_state:{summary:'Message delivered',predicates:[{kind:'window_title',target:turns===7?'Sent 1':'Sent 3'}]}}
    } else if (exerciseTyping && turns === 8) {
      name = 'wait'
      waitStartedAt = Date.now()
      notifyWaitStarted()
      args = {ms:12000,until_any:['reschedule for Friday','confirms Tuesday'],stable_ms:400,fail_on_text:['Delivery failed'],reasoning:'Wait for the local contact.',expected_state:{summary:'Read the reply',predicates:[]}}
    } else if (exerciseTyping && turns === 9) {
      const tool = request.messages.filter((m:{role:string})=>m.role==='tool').at(-1)
      sawReply = String(tool?.content).includes(receivedReply) && String(tool?.content).includes('Matched until_any option 2')
      if (sawReply) {
        name = 'type'
        args = {text:followUp,reasoning:'Answer the observed reply.',expected_state:{summary:'Draft reply',predicates:[{kind:'focus_is',target:'chrome'}]}}
      }
    }
    if (!exerciseTyping && turns > 7 || exerciseTyping && turns > 12) {
      const previous = String(previousTool?.content)
      name = 'task_failed'
      args = { reason: 'Test steps exhausted. ' + controlStatus + ' focus=' + observedFocus + ' verification=' + /Tier|evidence/i.test(previous) }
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
    const draft = page.locator('.op-composer textarea')
    await page.getByRole('button',{name:'Computer Use',exact:true}).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByRole('button', { name:'Auto', exact:true }).click()
    await expect(panel.getByRole('button', {name:'Auto',exact:true})).toHaveAttribute('aria-pressed','true')
    await panel.getByRole('button', {name:'Selected apps',exact:true}).click()
    await panel.getByText('More settings',{exact:true}).click()
    await panel.getByText('Limits & instructions',{exact:true}).click()
    await pickDropdown(panel.getByLabel('Session time limit'), '90')
    await page.locator('.op-toolbar').getByRole('button', {name:'Model', exact:true}).click()
    await page.getByRole('option').filter({hasText:'fixture-vision'}).first().click()
    await expect(page.locator('.op-toolbar .ap-select-value')).toContainText('fixture-vision')
    await panel.getByRole('checkbox', { name: 'Chrome', exact: true }).check()
    await draft.fill('Use my browser and focus the local test page')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.op-live').getByText(/min left/)).toBeVisible()
    await expect(page.locator('.computer-chat-status')).toContainText('Which test browser', { timeout: 45000 })
    await page.getByRole('button',{name:'Show screen'}).click()
    await expect(page.locator('.op-live img')).toBeVisible()
    await expect.poll(async()=>{
      const overlay = running.app.windows().find(window => window.url().startsWith('data:text/html') && window.url().includes('SXCLAW'))
      return overlay ? await overlay.locator('svg').getAttribute('aria-label') : null
    }).toBe('SXCLAW')
    await page.getByRole('button', { name: 'Use the local test browser', exact: true }).click()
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
    const initialStatus = page.locator('.computer-chat-status')
    await expect(initialStatus).toContainText(/Verified the test browser\.|Task incomplete|Task stopped/, { timeout: 120000 })
    await expect(initialStatus, controlStatus).toContainText('Verified the test browser.')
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
    expect(colored, 'Fixture blue pixels after focus. ' + observedFocus + ' Collected=' + sawCollectedSource + ' Recalled=' + sawRecalledSource).toBeGreaterThan(50)
    expect(sawCollectedSource && sawRecalledSource).toBe(true)
    expect(sawControlMap,controlStatus).toBe(true)
    if (focusProbe) {
      expect(diverted, 'Second Chrome window took focus').toBe(true)
      expect(restored, 'Original window regained focus').toBe(true)
    }
    expect(turns).toBe(7)
    turns = 0
    focusRetries = 0
    exerciseTyping = true
    await draft.fill('Use my browser to send the message to the local test contact, read the response and reply once.')
    await panel.getByText('More settings', {exact:true}).click()
    await panel.getByText('Limits & instructions', {exact:true}).click()
    await pickDropdown(panel.getByLabel('Approvals'), '1')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.op-live').getByText(/min left/)).toBeVisible()
    await expect(page.locator('.computer-chat-status')).toContainText('Which test browser', { timeout: 45000 })
    await draft.fill('Use the local test browser again')
    await draft.press('Enter')
    const finalText = 'The contact replied: ' + receivedReply + '. I sent: ' + followUp
    const status = page.locator('.computer-chat-status')
    // This fixture models the user replying to a request for help. Never
    // approve an unexpected review or retry an uncertain send automatically.
    await expect.poll(async () => {
      const state = await status.innerText()
      if (/The contact replied:|Task incomplete|Task stopped/.test(state)) return 'finished'
      const review = page.locator('.approval-description:visible').first()
      if (await review.isVisible()) {
        const description = await review.innerText()
        if (description.includes('Approve focus_window for this step?') && description.includes(title)) {
          await retryApproval.locator('.approval-actions .primary-button').click()
          return 'refocusing'
        }
        throw new Error('Unexpected review at local turn ' + turns + ': ' + description.split('\n')[0]?.slice(0, 110))
      }
      return 'Turn ' + turns + ', fixture messages ' + await browserPage.locator('li').count() + ', ' + state.slice(0,40)
    }, {timeout: 90000, intervals: [500,1000]}).toBe('finished')
    expect(await status.innerText(), 'Local turn ' + turns + ', fixture messages ' + await browserPage.locator('li').count()).toContain(finalText)
    expect(sawReply).toBe(true)
    expect(waitStartedAt).toBeGreaterThan(0)
    expect(replyDeliveredAt - waitStartedAt).toBeGreaterThanOrEqual(1500)
    await expect(browserPage.locator('li')).toHaveText([typedText, receivedReply, followUp])
    expect(turns).toBe(12)
    if (decoy) {
      expect(interruptedWait, 'Other Chrome window was in front during the wait').toBe(true)
      await expect(decoy.locator('input')).toHaveValue('')
    }
    console.log('Local Chrome workflow verified', { diverted, restored, interruptedWait, replyDelayMs: replyDeliveredAt - waitStartedAt, messages: 3, turns })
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
    await focusProbe?.dispose()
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
    await expect.poll(async () => {
      const top = (await host.listWindows())[0]
      const from = await host.windowFromPoint(start)
      const to = await host.windowFromPoint(end)
      return [top, from, to].every(hit => hit?.hwnd === target.hwnd && hit.pid === target.pid)
    }, {timeout:5000}).toBe(true)
    await expect(host.drag(start, end, 450, {from:target, to:windows[0]!})).rejects.toThrow(/drag target/)
    await host.drag(start, end, 450, {from:target, to:target})
    // Sending the last Windows input event can finish before Chrome paints it.
    // Re-read pixels only. Never repeat a drag, even on a slow test machine.
    const readPixels = () => Promise.all(editors.map(browser => browser.contexts()[0]!.pages()[0]!.evaluate(() => {
      const canvas = document.querySelector('canvas')!
      return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.filter((v,i) => i % 4 === 3 && v > 0).length
    })))
    await expect.poll(async () => Math.max(...await readPixels()), {timeout:5000}).toBeGreaterThan(50)
    const pixelCounts = await readPixels()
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
    const goal = 'Compare both tabs and cite your sources'
    expect(sources.citationProblem(goal, 'Complete [1]')).toContain('1 of 2')
    expect(sources.citationProblem(goal, 'Complete [1] [9]')).toContain('Unknown')
    expect(sources.citationProblem(goal, values[0] + ' [1] ' + values[1] + ' [2]')).toBeNull()
  } finally {
    await browser.close()
    await host.dispose()
  }
})

test('Windows control discovery separates disabled buttons and excludes edit values', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(60000)
  const title = 'SXCLAW discovery ' + process.pid
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force-renderer-accessibility'] })
  try {
    const page = await browser.newPage()
    await page.setContent(`<title>${title}</title>
      <input type="password" aria-label="Sample protected" value="fake-private">
      <input aria-label="Sample note" value="local-only">
      <button>Sample report</button><button disabled>Sample publish</button>
      <button hidden>Sample hidden</button>`)
    const window = (await host.listWindows()).find(w => w.title.includes(title))
    expect(window).toBeDefined()
    expect((await host.focusWindow(title, window!)).ok).toBe(true)
    await expect.poll(async () => {
      const found = await host.inspectControls('Sample', window!.hwnd)
      return found
    }, {timeout: 12000}).toEqual([
      {name:'Sample report',role:'Button',enabled:true},
      {name:'Sample publish',role:'Button',enabled:false}
    ])
    expect(await host.inspectControls('Sample report',window!.hwnd)).toEqual([
      {name:'Sample report',role:'Button',enabled:true}
    ])
    await expect(host.inspectControls('Sample', -1)).rejects.toThrow(/active window changed/i)
  } finally {
    await host.dispose()
    await browser.close()
  }
})

test('dispatch review waits for three live outcomes and holds an exception before summary', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(90000)
  const { pathToFileURL } = await import('node:url')
  const { AppAccessControl } = await import('../../packages/computer-use/src/acl')
  const { ActuationLease } = await import('../../packages/computer-use/src/lease')
  const { waitForDesktop } = await import('../../packages/computer-use/src/control-wait')
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force-renderer-accessibility'] })
  try {
    const page = await browser.newPage({viewport:null})
    await page.goto(pathToFileURL(join(process.cwd(), 'tests/fixtures/operator/dispatch-review.html')).href)
    const title = 'SXCLAW dispatch test ' + process.pid
    await page.evaluate(name => {document.title = name}, title)
    await page.bringToFront()
    const matches = (await host.listWindows()).filter(w => w.title.includes(title))
    expect(matches).toHaveLength(1)
    const target = matches[0]!
    expect((await host.focusWindow(title, target)).ok).toBe(true)
    const acl = new AppAccessControl([],['chrome.exe'])
    acl.grant('chrome.exe','full',false)
    const lease = new ActuationLease()
    const sessionId = 'local-dispatch'
    lease.acquire(sessionId)
    const session = {host, acl, lease, sessionId, maxDurationMs:75000,
      isPaused:()=>false, signal:AbortSignal.timeout(75000)}
    const wait = (args: Record<string, unknown>) => waitForDesktop(session,acl.applyToWindow(target),
      {ms:12000, stable_ms:350, ...args}, ms=>new Promise(resolve=>setTimeout(resolve,ms)),()=>{})
    const click = async (label: string) => {
      // UI Automation may publish a new accessible name before its enabled state.
      // Wait only for discovery. Each command below is invoked exactly once.
      await expect.poll(() => host.inspectControls(label,target.hwnd), { timeout: 5000 })
        .toEqual([{name:label,role:'Button',enabled:true}])
      const found = await wait({until_control:label})
      expect(found.control?.name,found.note).toBe(label)
      expect((await host.invokeElement(found.control!.id)).ok).toBe(true)
    }
    await click('Check A01')
    const stock = await wait({until_any:['Stock confirmed','Stock pending'],fail_on_text:['Stock missing']})
    expect(stock.ok,stock.ok ? '' : stock.note).toBe(true)
    expect(stock.note).toContain('Matched until_any option 1')
    await click('Check B02')
    const blocked = await wait({until_any:['Returns verified','Returns skipped'],fail_on_text:['Return mismatch']})
    expect(blocked.ok).toBe(false)
    expect(blocked.note).toContain('Error condition 1')
    await expect(page.getByRole('button',{name:'Create summary'})).toBeDisabled()
    await click('Set aside B02')
    const held = await wait({until_text:'Held for review',stable_ms:350})
    expect(held.ok,held.ok ? '' : held.note).toBe(true)
    await expect(page.getByRole('button',{name:'Check C03'})).toBeEnabled()
    await click('Check C03')
    const final = await wait({until_any:['Orders deferred','Orders verified'],fail_on_text:['Orders failed']})
    expect(final.note).toContain('Matched until_any option 2')
    await click('Create summary')
    await expect(page.locator('#result')).toHaveText('200 items cleared. 7 held for review. Reference DR-207.')
    await page.screenshot({path:test.info().outputPath('dispatch-review.png')})
  } finally {
    await host.dispose()
    await browser.close()
  }
})
