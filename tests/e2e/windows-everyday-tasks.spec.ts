import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from 'playwright/test'
import { PowerShellDesktopHost } from '../../packages/computer-use/src/windows-host'

test('Windows operator follows second subscription, downloads in the signed-in browser and attaches the verified file', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(150_000)
  const title = 'SXCLAW subscription fixture'
  const bytes = 'SXCLAW qualification attachment'
  const filename = 'session-note.txt'
  let sent = ''
  const server = createServer(async (req, res) => {
    const form = '<button onclick="document.getElementById(&quot;attachment&quot;).click()">Attach file</button><input type="file" id="attachment" aria-label="Selected file" hidden><button id="send">Send to Demo Contact</button><script>send.onclick=async()=>{const f=document.querySelector("input").files[0];if(f){await fetch("/received",{method:"POST",body:await f.text()});document.title="Delivered to Demo Contact"}}</script>'
    if (req.url === '/signed-in') {
      res.setHeader('Set-Cookie', 'fixture=approved; HttpOnly; SameSite=Strict; Path=/')
      res.end('<title>'+title+'</title><a href="/v1">First video</a> <a href="/v2">Second video</a>')
    } else if (req.url === '/v2') {
      res.end('<title>Second subscription video</title><h1>Second video</h1><a href="/download">Download session note</a>'+form)
    } else if (req.url === '/download' && req.headers.cookie?.includes('fixture=approved')) {
      res.setHeader('Content-Disposition', 'attachment; filename="'+filename+'"')
      res.end(bytes)
    } else if (req.url === '/received' && req.method === 'POST') {
      for await (const chunk of req) sent += chunk.toString()
      res.end('ok')
    } else { res.writeHead(404); res.end() }
  })
  server.listen(0,'127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing local port')
  const dir = await mkdtemp(join(tmpdir(),'sxclaw-download-test-'))
  const browser = await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']})
  const host = new PowerShellDesktopHost()
  try {
    const page = await browser.newPage()
    const cdp = await page.context().newCDPSession(page)
    const target = await cdp.send('Target.getTargetInfo')
    const { browserContextId } = target.targetInfo
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow', downloadPath: dir, ...(browserContextId ? { browserContextId } : {})
    })
    await page.goto('http://127.0.0.1:'+address.port+'/signed-in')
    await page.bringToFront()
    await page.locator('body').click({position:{x:5,y:40}})
    expect((await host.focusWindow(title)).ok).toBe(true)
    const win=(await host.listWindows())[0]!
    const clickControl = async (name:string, handle=win.hwnd, role?:string):Promise<void> => {
      let id = ''
      await expect.poll(async()=>{
        const matches = await host.findElements(name,handle)
        id=matches.find(e=>!e.offscreen && e.enabled && (!role || e.role.toLowerCase().endsWith(role)) && e.name.toLowerCase().includes(name.toLowerCase()))?.id ?? ''
        return !!id
      }).toBe(true)
      expect((await host.invokeElement(id)).ok).toBe(true)
    }
    await clickControl('Second video')
    await expect(page).toHaveTitle('Second subscription video')
    await clickControl('Download session note')
    await expect.poll(async()=>readFile(join(dir,filename),'utf8').catch(()=>null)).toBe(bytes)
    // A native file picker is opened from the live browser page.
    await cdp.send('Page.setInterceptFileChooserDialog', {enabled:false})
    await clickControl('Attach file')
    const browserCdp = await browser.newBrowserCDPSession()
    let dialog=win
    await expect.poll(async()=>{
      dialog=(await host.listWindows())[0]!
      const {processInfo} = await browserCdp.send('SystemInfo.getProcessInfo')
      return dialog.hwnd !== win.hwnd && dialog.className === '#32770' && dialog.exe.toLowerCase() === 'chrome.exe' &&
        processInfo.some(proc => proc.id === dialog.pid)
    }).toBe(true)
    await clickControl('File name',dialog.hwnd)
    await host.typeText(join(dir,filename),dialog.hwnd)
    await host.key('enter',dialog.hwnd)
    await expect.poll(()=>page.locator('input').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name)).toBe(filename)
    await clickControl('Send to Demo Contact')
    await expect.poll(()=>sent).toBe(bytes)
    await expect(page).toHaveTitle('Delivered to Demo Contact')
  } finally {
    await host.dispose()
    await browser.close()
    server.closeAllConnections()
    server.close()
    await rm(dir,{recursive:true,force:true})
  }
})
