import { pickDropdown } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

/**
 * AH — the Computer Use surface through the real app IPC: explicit user-initiated
 * screen preview (shown locally only), live guidance admission, and honest
 * refusal paths. No desktop actuation happens in this suite.
 */
test('AH-CU-01: preview, guidance and refusal paths through real IPC', async () => {
  test.setTimeout(180_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)

    // Disabled by default: preview is refused with the named code, no capture.
    const disabled = await page.evaluate(() => window.desktopApi.computerUse.previewScreen())
    expect(disabled).toMatchObject({ ok: false, error: { code: 'E-CU-001' } })

    // Guidance without a session is refused honestly.
    const orphan = await page.evaluate(() => window.desktopApi.computerUse.guide({ text: 'no session yet' }))
    expect(orphan).toMatchObject({ ok: false, error: { code: 'E-CU-INVALID' } })

    // The user enables Computer Use in Settings; preview then captures ONE local
    // frame (the test machine's own screen, displayed to the test only, never
    // written to disk) and view() reflects it.
    const enabled = await page.evaluate(() => window.desktopApi.computerUse.updateSettings({ enabled: true }))
    expect(enabled.ok).toBe(true)
    const preview = await page.evaluate(() => window.desktopApi.computerUse.previewScreen())
    expect(preview.ok).toBe(true)
    if (preview.ok) {
      expect(preview.data.pngBase64).not.toBeNull()
      expect(preview.data.width).toBeGreaterThan(0)
      expect(preview.data.height).toBeGreaterThan(0)
    }
    const view = await page.evaluate(() => window.desktopApi.computerUse.getView())
    expect(view.ok && view.data.width).toBe((preview as { ok: true; data: { width: number } }).data.width)

    // The UI exposes the preview control in the Computer settings panel.
    await page.locator('.right-panel [role="tab"]', { hasText: 'Settings' }).click()
    await page.locator('.settings-groups').getByRole('button',{name:'Computer Use',exact:true}).click()
    await expect(page.getByRole('button', { name: /Preview my screen|Capturing…/ })).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('dedicated workspace requests desktop consent and verifies a real Notepad window', async () => {
  test.setTimeout(300_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const draft = page.locator('.op-composer textarea')
    await page.getByRole('button', {name:'Computer Use',exact:true}).click()
    await draft.fill('Open Notepad')
    await draft.press('Enter')
    await expect(page.locator('.chat-pane')).toHaveCount(0)
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await expect(draft).toHaveValue('Open Notepad')
    await draft.fill('Mere PC pe Notepad open krdo please')
    await draft.press('Enter')
    const approvedAt = Date.now()
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('Notepad is open', { timeout: 40_000 })
    console.log('Notepad consent through verified visible window in ms', Date.now() - approvedAt)
    await expect(draft).toHaveValue('')
    await expect(page.getByRole('button', {name:'All apps', exact:true})).toHaveAttribute('aria-pressed','true')
  } finally {
    await closeApp(running)
  }
})

test('opens installed PowerPoint through the approved native application path', async () => {
  test.skip(!process.env.SXCLAW_TEST_POWERPOINT, 'Requires an installed copy of Microsoft PowerPoint')
  test.setTimeout(90_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const draft = page.locator('.op-composer textarea')
    await page.getByRole('button', {name:'Computer Use',exact:true}).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByRole('button', {name:'Selected apps',exact:true}).click()
    await panel.getByRole('checkbox', { name: 'PowerPoint', exact: true }).check()
    await panel.getByRole('button', {name:'Close',exact:true}).click()
    await draft.fill('Open PowerPoint')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('PowerPoint is open', { timeout: 45_000 })
  } finally { await closeApp(running) }
})

test('desktop words keep Talk selected until the user clicks Computer Use', async () => {
  const running = await launchApp()
  try {
    const {page} = running
    await enterApp(page)
    const talk = page.locator('.chat-pane textarea').last()
    const draft = page.locator('.op-composer textarea')
    const task = 'open youtube in my browser in a new tab'
    await talk.fill(task)
    await talk.press('Enter')
    const toggle = page.getByRole('button',{name:'Computer Use',exact:true})
    await expect(toggle).not.toHaveAttribute('aria-current','page')
    await expect(page.getByRole('region', {name:'Desktop task'})).toHaveCount(0)
    const mode = page.locator('.composer-preferences .mode-chip').first().getByRole('button')
    await mode.click()
    await page.getByRole('option',{name:'Web Search',exact:true}).click()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-current','page')
    await expect(draft).toHaveValue('')
    await page.getByRole('button', { name: 'Selected apps', exact:true }).click()
    await draft.fill(task)
    await draft.press('Enter')
    await expect(page.locator('.computer-chat-status')).toContainText(/operator model/i)
    await expect(page.locator('.computer-chat-status')).toContainText('allow your browser')
    await expect(page.locator('.composer-recent')).toHaveCount(0)
    const panel = page.getByRole('region', {name:'Desktop task'})
    await expect(panel).toBeVisible()
    await panel.getByRole('checkbox',{name:'Chrome',exact:true}).check()
    await panel.getByText('More settings', { exact: true }).click()
    await panel.getByRole('checkbox',{name:/Save progress on this PC/}).check()
    const background = panel.getByRole('checkbox',{name:/Work in the background/})
    await background.check()
    await expect(page.locator('.op-toolbar .op-setup')).toBeVisible()
    await expect(page.locator('.op-welcome')).toContainText('Background')
    await expect(page.locator('.op-welcome')).toContainText('without sharing your screen')
    await expect(panel.getByRole('checkbox',{name:'Chrome',exact:true})).toHaveCount(0)
    await background.uncheck()
    await expect(panel.getByRole('checkbox',{name:'Chrome',exact:true})).toBeChecked()
    await panel.locator('summary').filter({hasText:'Teach a workflow'}).click()
    await expect(panel.getByRole('button',{name:'Teach workflow'})).toBeVisible()
    await expect(panel.getByRole('checkbox',{name:/Save progress on this PC/})).toBeChecked()
    await panel.getByText('Limits & instructions',{exact:true}).click()
    await pickDropdown(panel.getByLabel('Action limit'), '80')
    await expect(panel.getByLabel('Action limit')).toHaveAttribute('data-value', '80')
    await expect(draft).toHaveValue(task)
    await expect(page.locator('.op-toolbar .op-setup')).toBeVisible()
    await expect(page.locator('.op-composer')).toBeVisible()
    await panel.getByRole('button',{name:'Close',exact:true}).click()
    await page.locator('.rail-items button').first().click()
    await expect(mode).toContainText('Web Search')
    await page.reload()
    await enterApp(page)
    await expect(toggle).not.toHaveAttribute('aria-current','page')
  } finally { await closeApp(running) }
})

test('teaching shortcuts register only during the approved task and release on Stop', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  try {
    const {page,app} = running
    await enterApp(page)
    const registered = async () => app.evaluate(({globalShortcut}) =>
      [8,6,2].map(n=>[n,n+1].every(k=>globalShortcut.isRegistered('Control+Shift+F'+k))).some(Boolean))
    expect(await registered()).toBe(false)
    await page.getByRole('button',{name:'Computer Use',exact:true}).click()
    const panel = page.getByRole('region',{name:'Desktop task'})
    await panel.getByRole('button', {name:'Selected apps',exact:true}).click()
    await panel.getByText('More settings', {exact:true}).click()
    await panel.locator('summary').filter({hasText:'Teach a workflow'}).click()
    await panel.getByRole('button',{name:'Teach workflow'}).click()
    const draft = page.locator('.op-composer textarea')
    await expect(draft).toHaveValue('Teach workflow')
    await draft.press('Enter')
    await expect(page.locator('.approval-actions .primary-button')).toBeVisible()
    expect(await registered()).toBe(false)
    await page.locator('.approval-actions .primary-button').click()
    await expect.poll(async () => {
      const status=await page.evaluate(()=>window.desktopApi.computerUse.getStatus())
      if (status.ok && status.data.state==='idle') throw new Error(status.data.taskReport ?? 'Session closed')
      return registered()
    },{timeout:20000}).toBe(true)
    await page.evaluate(()=>window.desktopApi.computerUse.control({action:'stop'}))
    await expect.poll(registered).toBe(false)
  } finally { await closeApp(running) }
})

test('teach one Chrome label with Windows hotkeys and forget it after app restart', async () => {
  test.skip(process.env.SXCLAW_TEACH_QA !== '1' || process.platform !== 'win32')
  test.setTimeout(160000)
  const { chromium } = await import('playwright')
  const { execFileSync } = await import('node:child_process')
  const { PowerShellDesktopHost } = await import('../../packages/computer-use/src/windows-host')
  const host = new PowerShellDesktopHost()
  let running = await launchApp()
  const browser = await chromium.launch({channel:'chrome',headless:false,args:['--mute-audio','--force-renderer-accessibility']})
  try {
    const page = running.page
    await enterApp(page)
    await page.getByRole('button',{name:'Computer Use',exact:true}).click()
    const panel = page.getByRole('region',{name:'Desktop task'})
    await panel.getByRole('button', {name:'Selected apps',exact:true}).click()
    await panel.getByRole('checkbox',{name:'Chrome',exact:true}).check()
    await panel.getByRole('button',{name:'Close',exact:true}).click()
    const box = page.locator('.op-composer textarea')
    await box.fill('Teach workflow')
    await box.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    const pair=()=>running.app.evaluate(({globalShortcut})=>[8,6,2].find(n =>
      [n,n+1].every(k=>globalShortcut.isRegistered('Control+Shift+F'+k))) ?? 0)
    await expect.poll(pair).toBeGreaterThan(0)
    const first = await pair()
    const title = 'SXCLAW Local Demo ' + Date.now()
    const fixture = await browser.newPage({offline:true})
    await fixture.setContent('<title>'+title+'</title><button style="margin:30vh 25vw">Preview report</button>')
    await fixture.bringToFront()
    await fixture.locator('button').focus()
    await fixture.waitForTimeout(500)
    const chromeWindow = (await host.listWindows()).find(w=>w.exe==='chrome.exe' && w.title.includes(title) && w.visible)
    if (!chromeWindow) throw Error('Temporary browser was not found')
    await host.focusWindow(title,chromeWindow)
    await fixture.locator('button').focus()
    const press = async (n:number) => {
      expect(await pair()).toBe(first)
      const target=await host.focusedElement()
      expect(target?.name === "Preview report", "Expected the local fixture button to have focus").toBe(true)
      expect(target?.pid).toBe(chromeWindow.pid)
      expect(chromeWindow.elevated, 'The test requires non-elevated Chrome').toBe(false)
      expect(target).toMatchObject({exe:'chrome.exe', enabled:true, isPassword:false, offscreen:false})
      expect(await host.isWorkstationLocked()).toBe(false)
      const { markedControl } = await import('../../apps/desktop/src/main/operator-demonstration')
      const markResult=await markedControl(host,["chrome.exe"])
      expect(markResult).toEqual({exe:"chrome.exe", role:"button", name:"Preview report"})
      const hwnd=Number(chromeWindow.hwnd)
      if (!Number.isSafeInteger(hwnd) || hwnd<=0 || ![2,3,6,7,8,9].includes(n)) throw Error('Unsafe QA target')
      const cmd = "Add-Type -AssemblyName System.Windows.Forms;Add-Type -Name Check -Namespace QA -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"user32.dll\")]public static extern System.IntPtr GetForegroundWindow();';" +
        'if([QA.Check]::GetForegroundWindow().ToInt64() -ne '+ hwnd + '){exit 2};' +
        "[System.Windows.Forms.SendKeys]::SendWait('^+{F" + n + "}')"
      execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:10000})
    }
    await press(first)
    await expect.poll(()=>page.evaluate(async()=>{
      const r=await window.desktopApi.computerUse.getStatus()
      if (!r.ok) return { error: r.error.code }
      return r.data.step === 1 ? 1 : {step:r.data.step, state:r.data.state, action:r.data.currentAction, summary:r.data.summary}
    }),{timeout:12000}).toBe(1)
    await press(first+1)
    await expect(page.getByText(/chrome\.exe · button · Preview report/).first()).toBeVisible()
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('Saved 1')
    await expect.poll(pair).toBe(0)
    const profile=running.profile
    await closeApp(running,false)
    running=await launchApp({profile})
    const next=running.page
    await enterApp(next)
    await next.getByRole('button',{name:'Computer Use',exact:true}).click()
    const draft=next.locator('.op-composer textarea')
    await draft.fill('Forget workflow')
    await draft.press('Enter')
    await next.locator('.approval-actions .primary-button').click()
    await expect(next.getByText(/Delete the saved workflow/).first()).toBeVisible()
    await next.locator('.approval-actions .primary-button').click()
    await expect(next.locator('.computer-chat-status')).toContainText('Saved workflow cleared')
  } finally {
    await host.dispose()
    await browser.close()
    await closeApp(running)
  }
})
