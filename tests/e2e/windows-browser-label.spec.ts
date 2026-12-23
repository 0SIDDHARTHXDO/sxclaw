import { chromium, expect, test } from 'playwright/test'
import { PowerShellDesktopHost } from '../../packages/computer-use/src/windows-host'

test('a single browser button stays addressable by its label after text entry', async () => {
  test.skip(process.platform !== 'win32')
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']})
  try {
    const page = await browser.newPage({offline:true})
    const title = 'SXCLAW local label check ' + Date.now()
    await page.setContent('<title>'+title+'</title><main><label>Test entry <input autofocus oninput="document.title=this.value"></label><button id="send">Send message to Demo Contact</button></main>')
    await page.bringToFront()
    await page.getByLabel('Test entry').click()
    const target = (await host.listWindows()).find(w=>w.title.includes(title) && w.exe==='chrome.exe')
    if (!target) throw Error('Missing test window')
    await host.focusWindow(title,target)
    const label='Send message to Demo Contact'
    for (const text of ['', 'SXCLAW browser input verified']) {
      if (text) await host.typeText(text,target.hwnd)
      expect(await page.evaluate(()=>document.hasFocus())).toBe(true)
      await expect(page.getByLabel('Test entry')).toHaveValue(text)
      for (const query of ['Send', 'Demo Contact', label, 'send']) {
        const matches = await host.findElements(query,target.hwnd)
        const buttons = matches.filter(e=>e.name===label && e.enabled && !e.offscreen && /Button$/iu.test(e.role))
        expect(buttons).toHaveLength(1)
      }
    }
  } finally {await host.dispose(); await browser.close()}
})
