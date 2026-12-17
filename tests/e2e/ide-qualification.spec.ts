import { test, expect } from 'playwright/test'
import { mkdtemp, mkdir, writeFile, rm, cp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, enterApp, closeApp, declineWorkspaceSetup } from './harness'

test('background solution indexing covers 3072 files, concurrent views and a refresh', async () => {
  test.setTimeout(180_000)
  const folder = await mkdtemp(join(tmpdir(), 'large-solution-'))
  try {
    await mkdir(join(folder,'Ledger'))
    await writeFile(join(folder,'Ledger.slnx'),'<Solution><Project Path="Ledger/Ledger.csproj"/></Solution>')
    await writeFile(join(folder,'Ledger/Ledger.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>')
    for (let i=0; i<3072; i+=64) {
      await Promise.all(Array.from({length:64},(_,j) => writeFile(join(folder,'Ledger','Row'+(i+j)+'.cs'),'public class Row'+(i+j)+' {}')))
    }
    const running = await launchApp({args:['--open-folder',folder]})
    try {
      const {page} = running
      await enterApp(page)
      await expect(page.locator('.code-ide')).toBeVisible()
      const scan = () => page.evaluate(async () => {
        const begin = performance.now()
        const calls = await Promise.all([window.desktopApi.env.projectHierarchy(),window.desktopApi.env.projectHierarchy()])
        return {ms: Math.round(performance.now()-begin), counts:calls.map(r=>r.ok ? r.data[0]?.projects[0]?.sourceFiles.length : r.error.message)}
      })
      const before = await scan()
      console.log('Concurrent hierarchy requests', before)
      expect(before.counts).toEqual([3072,3072])
      await writeFile(join(folder,'Ledger','Next.cs'),'public class Next {}')
      const after = await scan()
      console.log('Fresh scan after edit', after)
      expect(after.counts).toEqual([3073,3073])
    } finally { await closeApp(running) }
  } finally { await rm(folder,{recursive:true,force:true,maxRetries:5}) }
})

test('real TypeScript server returns overload hints and a local spelling repair',async () => {
  const server = process.env.SXCLAW_E2E_LSP_FIXTURE
  test.skip(!server)
  test.setTimeout(150_000)
  const folder = await mkdtemp(join(tmpdir(),'ts-quickfix-'))
  try {
    await cp(join(server!,'node_modules'),join(folder,'node_modules'),{recursive:true})
    const src = 'function total(first: number, second: number) {return first + second}\nconst sum = total(12, 8)\nconsole.log(summ)\n'
    await writeFile(join(folder,'main.ts'),src)
    await writeFile(join(folder,'tsconfig.json'),'{"compilerOptions":{"strict":true,"target":"ES2020"}}')
    await writeFile(join(folder,'package.json'),'{"name":"quick-fix-check","private":true}')
    const running = await launchApp({args:['--open-folder',folder]})
    try {
      const {page} = running
      await enterApp(page)
      await expect(page.locator('.code-ide')).toBeVisible()
      await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
      const opened = await page.evaluate(() => window.desktopApi.ide.openSession({filePath:'main.ts',serverId:'typescript-language-server'}))
      if (!opened.ok) throw Error(opened.error.message)
      const sessionId = opened.data.id
      try {
        const start = Date.now()
        const signature = await page.evaluate(sessionId => window.desktopApi.ide.signature({sessionId,line:1,character:22}),sessionId)
        if (!signature.ok) throw Error(signature.error.message)
        expect(JSON.stringify(signature.data)).toContain('second: number')
        console.log('First TypeScript signature returned in', Date.now() - start, 'ms')
        await expect.poll(async () => {
          const fixes = await page.evaluate(sessionId=>window.desktopApi.ide.fixes({sessionId,line:2,character:12}),sessionId)
          return JSON.stringify(fixes)
        },{timeout:20000}).toContain('"text":"sum"')
        expect(await readFile(join(folder,'main.ts'),'utf8')).toBe(src)
      } finally {
        const closed = await page.evaluate(sessionId => window.desktopApi.ide.closeSession({sessionId}), sessionId)
        if (!closed.ok) throw Error(closed.error.message)
      }
    } finally { await closeApp(running) }
  } finally {
    // Windows can retain handles briefly after the server exits, as with the Electron profile.
    await rm(folder,{recursive:true,force:true,maxRetries:20,retryDelay:100})
  }
})

test('assemble Kotlin project from packaged desktop API', async () => {
  test.setTimeout(600000)
  test.skip(!process.env.SXCLAW_TEST_KOTLIN_PROJECT)
  const folder=process.env.SXCLAW_TEST_KOTLIN_PROJECT!
  const running=await launchApp({args:['--open-folder',folder],env:{ANDROID_HOME:process.env.SXCLAW_TEST_SDK!,ANDROID_SDK_ROOT:process.env.SXCLAW_TEST_SDK!}})
  try {
    const {page}=running
    await enterApp(page)
    await expect(page.locator('.code-ide')).toHaveAttribute('data-family','mobile')
    await page.evaluate(() => window.desktopApi.workspace.trustSet({trust:'trusted'}))
    const prepared=await page.evaluate(async workspacePath=>{
      const api=window.desktopApi.projectSetup
      const plan=await api.plan({workspacePath})
      if(!plan.ok) return plan.error.message
      const tools=plan.data.entries.filter(e=>e.language==='java'||['gradle','gradle-wrapper','gradle-wrapper-files'].includes(e.tool))
      const approved=await api.approve({planId:plan.data.id,approved:true,entryIds:tools.map(e=>e.id),acceptedLicenseIds:tools.flatMap(e=>e.licenses.filter(l=>l.requiresAcceptance).map(l=>l.id))})
      if(!approved.ok)return approved.error.message
      for(;;){
        const s=await api.status({planId:plan.data.id})
        if(!s.ok)return s.error.message
        if(s.data.state!=='running')return s.data.entries.filter(e=>tools.some(t=>t.id===e.id)&&e.state!=='ready').map(e=>e.label+' '+e.message).join('; ')
        await new Promise(resolve=>setTimeout(resolve,1000))
      }
    },folder)
    expect(prepared).toBe('')
    const result=await page.evaluate(()=>window.desktopApi.codeandroid.build({project:'',module:'app',variant:'debug',action:'assemble'}))
    expect(result.ok,JSON.stringify(result).slice(-2000)).toBe(true)
    if(result.ok) expect(result.data.exitCode,JSON.stringify(result.data).slice(-3000)).toBe(0)
    if (result.ok) {
      console.log('APK contents', JSON.stringify(result.data.apk?.contents), result.data.output.slice(-450))
      expect(result.data.apk?.contents?.sections.some(s=>s.name==='DEX code')).toBe(true)
      const bundle=await page.evaluate(()=>window.desktopApi.codeandroid.build({project:'',module:'app',variant:'debug',action:'bundle'}))
      expect(bundle.ok && bundle.data.exitCode===0,JSON.stringify(bundle).slice(-1600)).toBe(true)
    }
  } finally {await closeApp(running)}
})

test('TypeScript refactor organizes imports and supports undo, redo and save', async () => {
  const folder=await mkdtemp(join(tmpdir(),'sxclaw-refactor-'))
  const path=join(folder,'main.ts')
  const original="import {z} from 'z';\nimport {a} from 'a';\nconsole.log(a)\n"
  try {
    await writeFile(path,original)
    await writeFile(join(folder,'package.json'),'{"private":true}')
    const running=await launchApp({args:['--open-folder',folder]})
    try {
      const {page}=running
      await enterApp(page)
      await expect(page.locator('.code-ide')).toBeVisible()
      await declineWorkspaceSetup(page)
      const trust = page.locator('.trust-bar-state')
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      await expect(trust).toHaveAttribute('data-trust', 'trusted')
      const closeSetup = page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
      await page.addLocatorHandler(closeSetup,()=>closeSetup.click())
      await page.locator('.code-tree').getByText('main.ts',{exact:true}).click()
      const editor=page.locator('.code-monaco-host .monaco-editor').first()
      const lines=editor.locator('.view-lines')
      await expect(lines).toContainText("'z'")
      await editor.click()
      await page.keyboard.press('Shift+Alt+o')
      await expect(lines).not.toContainText("'z'",{timeout:15000})
      await expect(lines).toContainText("'a'")
      await page.keyboard.press('Control+z')
      await expect(lines).toContainText("'z'")
      await page.keyboard.press('Control+y')
      await expect(lines).not.toContainText("'z'")
      await page.locator('.code-save-button').click()
      await expect.poll(()=>readFile(path,'utf8')).toMatch(/^import .*from 'a';\r?\nconsole.log\(a\)/)
    } finally { await closeApp(running) }
  } finally { await rm(folder,{recursive:true,force:true}) }
})
