// Run manually from the repo root on an idle, unlocked Windows desktop.
// Opens an isolated Chrome profile and uses real UI Automation on a local page.
// No remote model, personal accounts, form submission or network requests.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

assert.equal(process.platform, 'win32')
const dir = await mkdtemp(join(tmpdir(), 'sxclaw-form-test-'))
const outfile = join(dir, 'operator.cjs')
let browser, host
try {
  const modules = ['windows-host', 'orchestrator', 'acl', 'lease', 'audit']
  await build({
    stdin: {
      contents: "export * from './apps/desktop/src/main/operator-demonstration'\n" + modules.map(name => "export * from './packages/computer-use/src/" + name + "'").join('\n'),
      resolveDir: process.cwd()
    },
    bundle: true, platform: 'node', outfile
  })
  const { markedControl, PowerShellDesktopHost, OperatorLoop, AppAccessControl, ActuationLease, AuditChain } =
    createRequire(import.meta.url)(outfile)
  host = new PowerShellDesktopHost()
  browser = await chromium.launch({
    channel: 'chrome', headless: false, args: ['--mute-audio', '--force-renderer-accessibility']
  })
  const page = await browser.newPage({ offline: true })
  const title = 'SXCLAW QA ' + Date.now()
  await page.setContent('<title>' + title + '</title>' +
    '<style>body{margin:30vh 25vw;font:18px system-ui}input,button{font:inherit;display:block;margin:12px}</style>' +
    '<label for="project">Project title</label><input id="project" disabled>' +
    '<button>Preview</button><script>window.clicks=0;document.querySelector("button").onclick=function(){' +
    'window.clicks++; setTimeout(()=>this.textContent="Completed",4000)}</script>')
  await page.bringToFront()
  await sleep(500)
  const win = (await host.listWindows()).find(w => w.visible && w.title.includes(title) && w.exe === 'chrome.exe')
  assert(win, 'Temporary Chrome window unavailable')
  await host.focusWindow(title, win)
  async function checkWindow() {
    const active = (await host.listWindows()).find(w => w.visible && !w.cloaked)
    assert(active?.hwnd === win.hwnd && active.pid === win.pid && active.title.includes(title), 'Lost test window')
  }

  await page.locator('button').focus()
  await sleep(300)
  await checkWindow()
  const label = await markedControl(host, ['chrome.exe'])
  assert.deepEqual(label, {exe:'chrome.exe',role:'button',name:'Preview'})
  assert.equal(await markedControl(host, ['notepad.exe']),undefined)
  console.log('PASS real focused button and out-of-scope rejection')
  const acl = new AppAccessControl([], ['chrome.exe'])
  acl.grant('chrome.exe', 'full', false)
  const lease = new ActuationLease()
  lease.acquire('qa')
  const steps = ['wait', 'fill_field', 'wait', 'element_click', 'task_complete']
  let turn = 0
  const adapter = {
    id: 'fixture', label: 'fixture', baseUrl: 'local', listModels: async () => [],
    async *streamChat(req) {
      await checkWindow()
      const name = steps[turn++]
      assert(name)
      const args = { reasoning: 'Test the local preview', expected_state: { summary: 'Read back', predicates: [] } }
      const result = String(req.messages.at(-2).content)
      if (name === 'wait') {
        if (turn === 1) {
          await page.evaluate(() => { setTimeout(() => { document.querySelector('input').disabled = false }, 1100) })
        } else assert.match(result, /Field filled and read back/)
        args.ms = 12000
        args.until_control = turn === 1 ? 'Project title' : 'Preview'
      } else if (name === 'fill_field' || name === 'element_click') {
        const hit = result.match(/element_id "(\d+)"/)
        assert(hit, 'Expected a verified element ID')
        args.element_id = hit[1]
        if (name === 'fill_field') args.text = 'Aurora'
        else {
          args.expected_state.predicates = [{ kind: 'element_enabled', target: 'Completed' }]
          args.expected_state.settleMs = 5000
        }
      } else {
        assert.match(result, /"Completed" enabled/)
        assert.equal(await page.locator('input').inputValue(), 'Aurora')
        assert.equal(await page.evaluate(() => window.clicks), 1)
        assert.equal(await page.locator('button').textContent(), 'Completed')
        args.summary = 'Verified local preview'
      }
      yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
      yield { type: 'finish', reason: 'stop' }
    }
  }
  const audit = new AuditChain()
  const append = audit.append.bind(audit)
  audit.append = (kind, id, data) => {
    if (kind === 'action' && !data.ok) console.error('Unverified action', data.name, data.note)
    return append(kind, id, data)
  }
  const result = await new OperatorLoop().run({
    sessionId: 'qa', task: 'Fill Project title with Aurora and preview locally', model: 'fixture', adapter,
    operatorCapabilities: { vision: false, actions: 'json' }, host, acl, sessionApps: ['chrome.exe'],
    audit, lease, autonomyLevel: 3, maxSteps: 6, maxDurationMs: 90000,
    signal: new AbortController().signal, physical: await page.evaluate(() => ({ width: screen.width, height: screen.height })),
    isPaused: () => false, onStatus: status => console.log(status.step, status.state, status.currentAction),
    askUser: async question => {
      await checkWindow()
      assert(question.includes('Project title') && question.includes('Aurora'))
      return 'continue'
    }
  })
  assert.equal(result.status, 'completed', result.error)
  console.log('PASS delayed form, readback and one verified preview click')

  async function getField() {
    await checkWindow()
    const field = (await host.findElements('project', win.hwnd)).find(e => e.automationId === 'project')
    assert(field)
    return field
  }
  const filled = await getField()
  await assert.rejects(host.fillField(filled.id, 'Overwrite', win.hwnd))
  assert.equal(await page.locator('input').inputValue(), 'Aurora')
  await page.locator('input').evaluate(el => { el.style.marginLeft = '60px' })
  await sleep(300)
  await assert.rejects(host.invokeElement(filled.id))
  const current = await getField()
  await page.locator('label').evaluate(el => { el.textContent = 'Other title' })
  await sleep(300)
  await assert.rejects(host.invokeElement(current.id))
  await page.locator('input').evaluate(el => { el.value = ''; el.type = 'password' })
  await sleep(400)
  const password = await getField()
  assert(password.isPassword)
  await assert.rejects(host.fillField(password.id, 'Refused', win.hwnd))
  assert.equal(await page.locator('input').inputValue(), '')
  console.log('PASS overwrite, moved control, renamed control and password protection')
} finally {
  await browser?.close()
  await host?.dispose()
  await rm(dir, { recursive: true, force: true })
}
