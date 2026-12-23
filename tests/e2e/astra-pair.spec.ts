import {expect,test} from 'playwright/test'
import {rm,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'
import {fixture} from '../../scripts/astra-bench/project.mjs'

test('compare language services on a copy with 320 importing files',async()=>{
  test.skip(!process.env.ASTRA_PAIRS,'Explicit benchmark run only')
  test.setTimeout(900_000)
  const infoFolder = process.env.ASTRA_MEASUREMENTS || '.local/astra-phase1'
  for(let index=1;index<=Number(process.env.ASTRA_PAIRS);index++){
    const root=await fixture()
    const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
    const {page}=running
    try {
      await enterApp(page)
      await page.evaluate(()=>window.desktopApi.workspace.choose())
      const trust=page.locator('.trust-bar-state')
      await expect(trust).toBeEnabled()
      if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
      await expect(trust).toHaveAttribute('data-trust','trusted')
      await enterCode(page)
      await openFolder(page,root)
      const open=async (name:string)=>{
        await page.locator('.code-tree').getByText(name,{exact:true}).click()
        const active=()=>page.evaluate(async n=>{
          const result=await window.desktopApi.ide.listSessions()
          return result.ok ? result.data.sessions.find(s=>s.filePath?.endsWith(n)&&s.state==='ready')?.id : undefined
        },name)
        await expect.poll(active,{timeout:60000}).toBeTruthy()
        return (await active())!
      }
      const probe=await open('probe.ts')
      const core=await open('core.ts')
      await open('probe.ts')
      const rows=await page.evaluate(async({probe,core})=>{
        const api=window.desktopApi.ide
        const pos={sessionId:probe,line:1,character:20}
        const rows=[]
        for(const mode of ['cold','warm']){
          const measure=async<T,>(fn:()=>Promise<T>)=>{
            const start=performance.now()
            const data=await fn()
            return [data, Math.round((performance.now()-start)*10)/10] as const
          }
          const [defs,definitionMs]=await measure(()=>api.definition(pos))
          const [refs,referencesMs]=await measure(()=>api.references(pos).catch(err=>({ok:false as const,error:{message:String(err)}})))
          const [rename,renameMs]=await measure(()=>api.prepareRename({sessionId:core,line:0,character:17,newName:'reprice'}))
          const [completion,completionMs]=await measure(()=>api.completion({sessionId:probe,line:2,character:20}))
          const [local,localMs]=await measure(()=>api.definition({sessionId:probe,line:2,character:16}))
          const [matches,filesMs]=await measure(()=>window.desktopApi.codefs.listDir({dir:'orders',showIgnored:false,treeOnly:true}))
          const hasDiagnostic=async()=>{
            const result=await api.listSessions()
            return result.ok && result.data.sessions.some(s=>s.id===probe && s.diagnostics.some(d=>d.line===3 && d.severity==='error'))
          }
          for(let i=0;i<300&&!await hasDiagnostic();i++)await new Promise(r=>setTimeout(r,100))
          rows.push({mode,localMs,filesMs,files:matches.ok?matches.data.entries.length:0,
            diagnostic:await hasDiagnostic(),local:local.ok && local.data.locations.some(l=>l.file==='probe.ts' && l.line===1),definitionMs,referencesMs,renameMs,completionMs,
            definition:defs.ok && defs.data.locations.some(d=>d.file?.endsWith('core.ts')),
            refs:refs.ok ? refs.data.locations.length : refs.error.message.slice(0,150),
            refFiles:refs.ok ? new Set(refs.data.locations.map(l=>l.uri)).size : 0,
            renamedFiles:rename.ok ? rename.data.files.length : rename.error.message.slice(0,150),
            edits:rename.ok ? rename.data.totalEdits : 0,
            completion:completion.ok && completion.data.items.some(i=>i.label==='toFixed')})
        }
        return rows
      },{probe,core})
      console.log(JSON.stringify(rows))
      await writeFile(resolve(infoFolder,'sx-'+index+'.json'),JSON.stringify({rows},null,2))
      for(const row of rows){
        expect(row.local).toBe(true)
        expect(row.files).toBe(320)
        expect(row.diagnostic).toBe(true)
        expect(row.definition).toBe(true)
        expect(row.completion).toBe(true)
        expect(row.refs).toBe(643)
        expect(row.refFiles).toBe(322)
        expect(row.renamedFiles).toBe(322)
        expect(row.edits).toBe(643)
      }
      if (process.env.SXCLAW_PANEL_CHECK === '1' && index === 1) {
        // Measure navigation first. Switching optional tools must keep the same
        // document and language session alive even on a cold chunk load.
        for (const [label, selector] of [
          ['Source Control', '.code-git-panel'],
          ['Run and Debug', '.code-debug-panel'],
          ['Languages', '.code-languages'],
          ['Extensions', '.code-extensions'],
          ['Explorer', '.code-tree']
        ] as const) {
          await page.locator('.code-activity-bar').getByRole('button',{name:label, exact:true}).click()
          await expect(page.locator('.code-sidebar ' + selector)).toBeVisible()
          expect(await page.evaluate(async id => {
            const current = await window.desktopApi.ide.listSessions()
            return current.ok && current.data.sessions.some(s => s.id === id && s.state === 'ready')
          },probe)).toBe(true)
          console.log('Panel retained the TypeScript session',label)
        }
      }
    }finally{
      await closeApp(running)
      await rm(root,{recursive:true,force:true,maxRetries:22,retryDelay:175})
    }
  }
})
