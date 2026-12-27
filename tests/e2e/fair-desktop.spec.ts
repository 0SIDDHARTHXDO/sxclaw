import { chromium, expect, test } from 'playwright/test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { fairFiles } from '../../apps/desktop/src/main/code-fair-template'
import { PowerShellDesktopHost } from '../../packages/computer-use/src/windows-host'

test('local science fair keeps a delayed submission in the approved browser window', async ({},info) => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(90_000)
  const folder = await mkdtemp(join(tmpdir(),'sxclaw-fair-window-'))
  const host = new PowerShellDesktopHost()
  try {
    for (const {path,content} of fairFiles('school-fair')) {
      await mkdir(dirname(join(folder,path)), {recursive:true})
      await writeFile(join(folder,path),content)
    }
    const server = spawn(process.execPath,['server.cjs'],{cwd:folder,windowsHide:true,env:{...process.env,PORT:'0'}})
    try {
      const [line] = await once(server.stdout,'data',{signal:AbortSignal.timeout(15_000)})
      const url=String(line).trim()
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
      const browser=await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']})
      try {
        const page=await browser.newPage({viewport:null})
        let posts=0
        await page.route('**/*', async route => {
          if (!route.request().url().startsWith(url+'/')) return route.abort()
          if (route.request().method()==='POST') {
            posts++
            await new Promise(resolve=>setTimeout(resolve,850))
          }
          await route.continue()
        })
        await page.goto(url)
        const title='SXCLAW school test '+process.pid
        await page.evaluate(t=>{document.title=t},title)
        await page.bringToFront()
        const owners=(await host.listWindows()).filter(w=>w.title.includes(title))
        expect(owners).toHaveLength(1)
        const owner=owners[0]!
        // Only retry acquiring our disposable test window. A foreground change after
        // any command is a failure. Never replay a click on a new target.
        await expect.poll(async () => {
          await page.bringToFront()
          const current = (await host.listWindows()).find(w=>w.hwnd===owner.hwnd && w.pid===owner.pid && w.title.includes(title))
          if(!current) return false
          try { return (await host.focusWindow(title,owner)).ok }
          catch(error) {
            if (String(error).includes('Windows kept another window in focus')) return false
            throw error
          }
        },{timeout:10_000,intervals:[600,1200,1800]}).toBe(true)
        const click=async (label:string)=>{
          const button=async()=> (await host.findElements(label,owner.hwnd)).find(item=>item.role.toLowerCase().includes('button') && item.name===label)
          await expect.poll(button,{timeout:8000}).toBeDefined()
          const current=await button()
          expect(current).toBeDefined()
          expect((await host.invokeElement(current!.id)).ok).toBe(true)
        }
        await click('Run 4 school requests')
        await expect(page.locator('#verified')).toBeVisible()
        await expect(page.locator('#waiting')).toHaveText('3')
        await click('View report')
        const report=JSON.parse(await page.locator('#receipt').inputValue())
        expect(report.schools).toHaveLength(4)
        expect(posts).toBe(4)
        const db=new DatabaseSync(join(folder,'fair.db'),{readOnly:true})
        try {
          expect(db.prepare('SELECT count(*) AS total, sum(confirmed) AS confirmed FROM registrations').get())
            .toMatchObject({total:4,confirmed:1})
        } finally {db.close()}
        await page.screenshot({path:info.outputPath('desktop-report.png')})
      } finally {await browser.close()}
    } finally {
      if (server.exitCode === null) {
        const end=once(server,'close')
        server.kill()
        await end
      }
    }
  } finally {
    await host.dispose()
    await rm(folder,{recursive:true,force:true,maxRetries:5})
  }
})
