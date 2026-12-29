import {it, expect} from 'vitest'
import {execFile, spawn} from 'node:child_process'
import {once} from 'node:events'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdir, mkdtemp, writeFile, readFile, rm} from 'node:fs/promises'
import {projectTemplateFiles} from './code-project-templates'

it('builds a registration site, catches overbooking and verifies saved seats across viewport sizes', async () => {
  const root = await mkdtemp(join(tmpdir(),'sxclaw-fair-'))
  try {
    for (const file of projectTemplateFiles('web-fair','Science Fair')) {
      const path=join(root,file.path)
      await mkdir(dirname(path),{recursive:true})
      await writeFile(path,file.content)
    }
    const run = (...args:string[]) => promisify(execFile)(process.execPath,args,{cwd:root,windowsHide:true,timeout:45_000})
    const store=join(root,'store.cjs')
    const source=await readFile(store,'utf8')
    await writeFile(store,source.replace('.n < capacity','.n <= capacity'))
    try {
      await run('--test','--test-reporter=tap','check.cjs')
      throw Error('Expected the incorrect seat check to fail')
    } catch (e) { expect((e as {stdout?:string}).stdout).toContain('Overbooking detected') }
    await writeFile(store,source)
    await run('build.cjs')
    await run('--test','dist/check.cjs')
    if (process.env.SXCLAW_TEST_REAL_BROWSER!=='1') return
    const {chromium}=await import('playwright')
    const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}))
    const child=spawn(process.execPath,['dist/server.cjs','--preview'],{cwd:root,windowsHide:true,env:{...process.env,PORT:'0'}})
    try {
      const [first]=await once(child.stdout,'data',{signal:AbortSignal.timeout(12_000)})
      const page=await browser.newPage()
      page.setDefaultTimeout(8000)
      const errors:string[]=[]
      page.on('pageerror',e=>errors.push(e.message))
      await page.goto(String(first).trim().replace('127.0.0.1','localhost'))
      for (const [i,width] of [390,768,1440].entries()) {
        await page.setViewportSize({width,height:960})
        await page.selectOption('#capacity',String(i+1))
        await page.getByRole('button',{name:'New round'}).click()
        await page.locator('#race').click()
        await page.waitForFunction(()=>document.querySelectorAll('li').length===4)
        await page.locator('#race').click()
        await page.waitForSelector('#race:enabled')
        await page.reload()
        await page.waitForSelector('#entries li')
        expect(await page.locator('#entries li').count()).toBe(4)
        expect(await page.locator('#confirmed').textContent()).toBe(String(i+1))
        expect(await page.locator('#capacity').inputValue()).toBe(String(i+1))
        await page.locator('#save').click()
        expect(JSON.parse(await page.locator('#receipt').inputValue()).schools).toHaveLength(4)
        await page.locator('#save').click()
        expect(await page.locator('#waiting').textContent()).toBe(String(3-i))
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
        if (process.env.SXCLAW_FAIR_SHOTS) await page.screenshot({path:join(process.env.SXCLAW_FAIR_SHOTS,'fair-'+width+'.png'),fullPage:true})
      }
      // Match the editor's frame restrictions. Native form submission is intentionally disabled there.
      const url=page.url()
      const harness = join(root,'editor.html')
      await writeFile(harness,'<iframe sandbox="allow-scripts allow-same-origin" src="'+url+'"></iframe>')
      await page.goto(pathToFileURL(harness).href)
      const frame=page.frameLocator('iframe')
      await frame.locator('#capacity').selectOption('2')
      await frame.locator('#newRound').click()
      await frame.locator('#register:enabled').waitFor()
      expect(await frame.locator('#confirmed').textContent()).toBe('0')
      await frame.locator('#school').fill('Mars')
      await frame.locator('#school').press('Enter')
      await frame.locator('#register:enabled').waitFor()
      expect(await frame.locator('#confirmed').textContent()).toBe('1')
      await frame.locator('#school').fill('Venus')
      await frame.locator('#register').click()
      await frame.locator('#register:enabled').waitFor()
      expect(await frame.locator('#confirmed').textContent()).toBe('2')
      expect(errors).toEqual([])
    } finally { child.kill(); await browser.close() }
  } finally { await rm(root,{recursive:true,force:true,maxRetries:4}) }
},120_000)
