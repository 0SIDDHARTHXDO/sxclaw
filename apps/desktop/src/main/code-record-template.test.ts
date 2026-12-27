import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { parseRecordBrief } from '@openassist/shared-contracts'
import { projectTemplateFiles } from './code-project-templates'

it('rejects ambiguous or unbounded record definitions',()=>{
  for(const spec of ['A','A:','A: X, x','A: B\na: c','A: X: Y','a: <html>','A: '+ 'x'.repeat(41)]) expect(()=>parseRecordBrief(spec)).toThrow()
  expect(parseRecordBrief('कक्षा: नाम, अंक')).toHaveLength(1)
})

for(const [title,brief] of [['Campus','Pupils: Name, Group\nClubs: Club, Day'],['Warehouse','Stock: SKU, Bin, Count\nOrders: ID, Customer\nStaff: Name']] as const) {
  it('builds and tests '+title+' with persistence across process restarts',async()=>{
    const root=await mkdtemp(join(tmpdir(),'sx-records-'))
    try {
      for(const {path,content} of projectTemplateFiles('web-records',title,brief)){
        const dest=join(root,path)
        await mkdir(dirname(dest),{recursive:true})
        await writeFile(dest,content)
      }
      for(const args of [['--test','records.test.cjs'],['build.cjs']]) await promisify(execFile)(process.execPath,args,{cwd:root,windowsHide:true,timeout:15000})
      const fields=parseRecordBrief(brief)[0]!.fields
      const values=fields.map((_,i)=>'Fixture '+i)
      for(const phase of ['write','read']) {
        const child=spawn(process.execPath,['dist/server.cjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true})
        try {
          const [line]=await once(child.stdout,'data',{signal:AbortSignal.timeout(7000)})
          const origin=String(line).trim()
          expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
          if(phase==='write'){
            const write={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({values})}
            expect((await fetch(origin+'/api/0',{...write,headers:{...write.headers,Origin:'https://example.invalid'}})).status).toBe(403)
            if(process.env.SXCLAW_TEST_REAL_BROWSER==='1'){
              const {chromium}=await import('playwright')
              const browser=await chromium.launch({channel:'chrome'})
              try {
                const page=await browser.newPage({viewport:{width:390,height:780}})
                page.setDefaultTimeout(6000)
                await page.goto(origin)
                for(const [i,field] of fields.entries()) await page.getByLabel(field,{exact:true}).fill(values[i]!)
                await page.getByRole('button',{name:'Add record'}).click()
                await page.getByText('Record saved').waitFor()
                await page.getByText('Fixture 0',{exact:true}).waitFor()
                await page.getByLabel('Search records').fill('not in list')
                await page.getByText('No matches').waitFor()
                expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
                await page.reload()
                await page.getByText('Fixture 0',{exact:true}).waitFor()
              } finally {await browser.close()}
            }else expect((await fetch(origin+'/api/0',write)).status).toBe(201)
          }
          expect(await (await fetch(origin+'/api/0')).json()).toEqual([{id:1,revision:1,values}])
          expect(await (await fetch(origin+'/api/1')).json()).toEqual([])
        } finally {
          if(child.exitCode===null && child.signalCode===null) {
            const exit=once(child,'exit')
            child.kill()
            await exit
          }
        }
      }
    }finally{await rm(root,{recursive:true,force:true,maxRetries:4})}
  },45000)
}
