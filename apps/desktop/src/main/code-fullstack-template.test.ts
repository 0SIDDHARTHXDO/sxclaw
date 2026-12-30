import {it,expect} from 'vitest'
import {execFile,spawn} from 'node:child_process'
import {once} from 'node:events'
import {promisify} from 'node:util'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {projectTemplateFiles} from './code-project-templates'

it('builds the generated app twice, runs API tests and validates a real two-account browser journey',async () => {
  const root = await mkdtemp(join(tmpdir(),'sxclaw-board-'))
  try {
    const files = projectTemplateFiles('web-fullstack','Orbit Board')
    for (const file of files) {
      await mkdir(dirname(join(root,file.path)),{recursive:true})
      await writeFile(join(root,file.path),file.content)
    }
    const run = (args:string[]) => promisify(execFile)(process.execPath,args,{cwd:root,windowsHide:true,timeout:60_000})
    expect((await run(['--test','--test-reporter=tap','test/board.test.cjs'])).stdout).toContain('# pass 3')
    const first = await run(['build.cjs'])
    expect((await run(['build.cjs'])).stdout).toEqual(first.stdout)
    expect((await run(['smoke.cjs'])).stdout).toContain('Verified runtime files')
    const css = await readFile(join(root,'dist/public/style.css'))
    await writeFile(join(root,'dist/public/style.css'),'altered')
    await expect(run(['smoke.cjs'])).rejects.toThrow(/style.css changed after build/)
    await writeFile(join(root,'dist/public/style.css'),css)
    const client = await readFile(join(root,'public/app.js'))
    await writeFile(join(root,'public/app.js'),'function {')
    await expect(run(['build.cjs'])).rejects.toThrow()
    await writeFile(join(root,'public/app.js'),client)
    expect((await run(['smoke.cjs'])).stdout).toContain('Verified runtime files')
    for (const file of files.filter(f => f.path.startsWith('public/') || f.path === 'server.cjs')) {
      expect(await readFile(join(root,'dist',file.path),'utf8')).toEqual(file.content)
    }
    if (process.env.SXCLAW_TEST_REAL_BROWSER !== '1') return
    const {chromium} = await import('playwright')
    const browser = await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}))
    const child = spawn(process.execPath,['dist/server.cjs','--preview'],{cwd:root,windowsHide:true,
      env:{...process.env,BOARD_DB:join(root,'test.db'),BOARD_CONTAINER:'0',PORT:'0'}})
    try {
      const [line] = await once(child.stdout,'data',{signal:AbortSignal.timeout(12_000)})
      const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (!url) throw Error('Server did not announce its local port')
      const page = await browser.newPage()
      const errors:string[]=[]
      page.on('pageerror',error=>errors.push(error.message))
      page.setDefaultTimeout(6000)
      await page.goto(url)
      const click = (name:string) => page.getByRole('button',{name,exact:true}).click()
      const login = async (name:string,password:string,create=true) => {
        if (create) await click('Create a new account')
        await page.getByLabel('Username').fill(name)
        await page.getByLabel('Password').fill(password)
        await click(create?'Create account':'Sign in')
        await page.locator('#board').waitFor()
      }
      const checkLayout = async (view:string) => {
        for (const width of [390,768,1440]) {
          await page.setViewportSize({width,height:900})
          expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
          if (process.env.SXCLAW_CAPTURE_BOARD === '1') {
            const dir = join(process.cwd(),'.local','ide2qa','board')
            await mkdir(dir,{recursive:true})
            await page.screenshot({fullPage:true,path:join(dir,view+'-'+width+'.png')})
          }
        }
      }
      await page.locator('#account').waitFor()
      await checkLayout('login')
      const password = randomBytes(20).toString('hex')
      await login('editor',password)
      for (const label of ['Write the release notes','Review dashboard on mobile','Plan the next sprint']) {
        await page.getByLabel('Task title').fill(label)
        await click('Add task')
        await page.getByText(label,{exact:true}).waitFor()
      }
      await page.getByRole('button',{name:'Start'}).last().click()
      await click('Finish')
      await page.getByRole('button',{name:'Start'}).last().click()
      await page.getByText('In progress · 1').waitFor()
      await checkLayout('board')
      await click('Sign out')
      await login('reviewer',randomBytes(20).toString('hex'))
      expect(await page.locator('article').count()).toBe(0)
      await click('Sign out')
      await login('editor',password,false)
      expect(await page.locator('article').count()).toBe(3)
      await page.reload()
      await page.getByText('1 of 3 complete').waitFor()
      await page.getByRole('button',{name:'Edit',exact:true}).first().click()
      await page.getByLabel('Edit task title').fill('Review after rollout')
      await page.getByLabel('Edit task title').press('Enter')
      await page.getByText('Review after rollout',{exact:true}).waitFor()
      await page.reload()
      await page.getByText('Review after rollout',{exact:true}).waitFor()
      await page.getByRole('button',{name:'Delete'}).first().click()
      await click('Confirm delete')
      await page.getByText('1 of 2 complete').waitFor()
      await writeFile(join(root,'preview.html'),'<iframe sandbox="allow-scripts allow-same-origin" src="'+url.replace('127.0.0.1','localhost')+'"></iframe>')
      await page.goto(pathToFileURL(join(root,'preview.html')).href)
      const frame = page.frameLocator('iframe')
      await frame.getByRole('button',{name:'Create a new account'}).click()
      await frame.getByLabel('Username').fill('my_preview')
      await frame.getByLabel('Password').fill(randomBytes(20).toString('hex'))
      await frame.getByRole('button',{name:'Create account',exact:true}).click()
      await frame.getByLabel('Task title').fill('Check preview')
      await frame.getByRole('button',{name:'Add task'}).click()
      await frame.getByText('Check preview',{exact:true}).waitFor()
      await page.reload()
      await frame.getByText('Check preview',{exact:true}).waitFor()
      await frame.getByRole('button',{name:'Sign out'}).click()
      await frame.getByRole('button',{name:'Sign in',exact:true}).waitFor()
      expect(errors).toEqual([])
    } finally {
      child.kill()
      await browser.close()
    }
  } finally {await rm(root,{force:true,recursive:true,maxRetries:5})}
},120_000)
