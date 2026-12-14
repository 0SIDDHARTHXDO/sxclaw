import {readdir,readFile,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

// The fixture must be an explicitly prepared Debug build, never an arbitrary workspace.
test('LLDB JIT runs C# and native line breakpoints in one Debug output copy',async({},info)=>{
  const root=process.env.SXCLAW_JIT_PROJECT
  test.skip(!root || process.platform!=='win32','Requires the local Interop fixture with a local LLDB adapter and Mono.Cecil')
  const multi=process.env.SXCLAW_JIT_LIBRARIES==='1'
  const ledger=process.env.SXCLAW_JIT_LEDGER==='1'
  const sourceLine=ledger ? 11 : 7
  test.setTimeout(180000)
  const temporary=async()=>(await readdir(tmpdir())).filter(name=>name.startsWith('sxclaw-jit-'))
  const initial=await temporary()
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  const {page}=running
  try{
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    await enterCode(page)
    await openFolder(page,root!)
    const launched=await page.evaluate(sourceLine=>window.desktopApi.dap.launchDotnet({
      project:'Interop.csproj',configuration:'Debug',mixed:true,portableJit:true,build:false,stopOnEntry:false,args:[],
      breakpoints:[{path:'Program.cs',items:[
          ...(sourceLine===11?[{line:8,condition:'i < 0',logMessage:null}]:[]),
          {line:sourceLine,condition:sourceLine===11?'credits == 174999750000':null,logMessage:null}
        ]},
        {path:'Counter.cpp',items:[{line:2,condition:null,logMessage:null}]}]
    }),sourceLine)
    if(!launched.ok)throw Error(launched.error.message)
    const id=launched.data.id
    const inspect=()=>page.evaluate(async id=>{
      const list=await window.desktopApi.dap.listSessions()
      if(!list.ok)throw Error(list.error.message)
      return list.data.sessions.find(s=>s.id===id)
    },id)
    for(const [index,expected] of (ledger?['Demo.Main','Add','Demo.Main']:['Demo.Main','Add']).entries()){
      try{
        await expect.poll(async()=>{
          const session=await inspect()
          if(session?.error)throw Error(session.error)
          return session?.stackFrames[0]?.name
        },{timeout:35000}).toContain(expected)
      }catch(error){
        const s=await inspect()
        const diagnostic=JSON.stringify({expected,top:s?.stackFrames[0],error:s?.error,output:s?.output.slice(-6)})
        console.log(diagnostic)
        await info.attach('Stop diagnostics',{body:diagnostic,contentType:'application/json'})
        throw error
      }
      const snapshot=await inspect()
      expect(snapshot?.adapterId).toBe('lldb-dap')
      if(expected==='Demo.Main'){
        expect(snapshot?.stackFrames[0]?.sourcePath).toContain('Program.cs')
        expect(snapshot?.stackFrames[0]?.line).toBe(index===2?sourceLine+1:sourceLine)
        if(ledger){
          await info.attach('managed-'+index,{body:JSON.stringify(snapshot?.variables),contentType:'application/json'})
          expect(snapshot?.variables.some(v=>v.name==='credits' && v.value==='174999750000')).toBe(true)
          const watch=await page.evaluate(sessionId=>window.desktopApi.dap.evaluate({sessionId,expression:'credits - debits + 42',frameId:null}),id)
          if(!watch.ok)throw Error(watch.error.message)
          expect(watch.data.result).toBe('42')
          if(index===2)expect(snapshot?.variables.some(v=>v.name==='balance' && v.value==='42')).toBe(true)
        }
      }else{
        expect(snapshot?.stackFrames[0]?.sourcePath).toContain('Counter.cpp')
        expect(snapshot?.stackFrames[0]?.line).toBe(2)
        expect(snapshot?.stackFrames.some(f=>f.name==='Demo.Main' && f.sourcePath==='Program.cs' && f.line===sourceLine)).toBe(true)
      }
      await info.attach(expected,{body:JSON.stringify(snapshot?.stackFrames.slice(0,5)),contentType:'application/json'})
      if(expected==='Add'){
        const stepped=await page.evaluate(sessionId=>window.desktopApi.dap.control({sessionId,action:'step-over'}),id)
        if(!stepped.ok)throw Error(stepped.error.message)
        await expect.poll(async()=>(await inspect())?.stackFrames[0]?.line,{timeout:20000}).toBe(3)
        const vars=(await inspect())?.variables
        await info.attach('native-variables',{body:JSON.stringify(vars),contentType:'application/json'})
        expect(vars?.some(v=>v.name==='total' && v.value==='42')).toBeTruthy()
      }
      if(ledger && index===2){
        // Force the CLR helper to be unavailable only for our own disposable
        // session, after the native stack assertion and before Step Into.
        const fault=multi && process.env.SXCLAW_TEST_JIT_RECOVERY==='1'
        if(fault){
          const folders=(await temporary()).filter(name=>!initial.includes(name))
          expect(folders).toHaveLength(1)
          const map=await readFile(join(tmpdir(),folders[0]!,'map'),'utf8')
          expect(map.toLowerCase()).toContain(join(root!,'Rules','Audit.cs').toLowerCase())
          const reader=join(tmpdir(),folders[0]!,'reader','StackReader.dll')
          await rename(reader,reader+'.paused')
        }
        for(const action of ['step-in','step-out'] as const){
          const response=await page.evaluate(({id,action})=>window.desktopApi.dap.control({sessionId:id,action}),{id,action})
          if(!response.ok)throw Error(response.error.message)
          const target=action==='step-in'?(multi?'Rules/Audit.cs':'Audit.cs'):'Program.cs'
          await expect.poll(async()=>(await inspect())?.stackFrames[0]?.sourcePath,{timeout:22000}).toBe(target)
          const stopped=await inspect()
          await info.attach(action,{body:JSON.stringify(stopped?.stackFrames),contentType:'application/json'})
          if(action==='step-in'){
            if(fault)expect(stopped?.stackFrames[1]).toMatchObject({id:-2000,name:'Demo.Main',line:12,sourcePath:'Program.cs'})
            if(multi)expect(stopped?.stackFrames.some(f=>f.name==='Demo.Main'&&f.sourcePath==='Program.cs')).toBe(true)
            expect(stopped?.variables.some(v=>v.name==='input' && v.value==='42')).toBe(true)
            for(const line of [10,11,12]){
              const next=await page.evaluate(sessionId=>window.desktopApi.dap.control({sessionId,action:'step-over'}),id)
              if(!next.ok)throw Error(next.error.message)
              await expect.poll(async()=>(await inspect())?.stackFrames[0]?.line,{timeout:22000}).toBe(line)
            }
            const vars=(await inspect())?.variables
            await info.attach('field-values',{body:JSON.stringify(vars),contentType:'application/json'})
            expect(vars?.some(v=>v.name==='result.Net'&&v.value==='42')).toBe(true)
            expect(vars?.some(v=>v.name==='result.NeverRead')).toBe(false)
            const value=await page.evaluate(sessionId=>window.desktopApi.dap.evaluate({sessionId,frameId:null,expression:'result.Net + 8'}),id)
            expect(value.ok && value.data.result).toBe('50')
            expect(vars?.some(v=>v.name==='fees[2]')).toBe(false)
            const vector=await page.evaluate(sessionId=>window.desktopApi.dap.evaluate({sessionId,frameId:null,expression:'fees.Length + fees[0] + fees[1]'}),id)
            expect(vector.ok && vector.data.result).toBe('12')
            const combined=await page.evaluate(sessionId=>window.desktopApi.dap.evaluate({sessionId,frameId:null,expression:'result.Verified && (result.Net & 0xff) == 42 && (fees.Length < 3 || fees[2] > 0)'}),id)
            if(!combined.ok)throw Error(combined.error.message)
            expect(combined.data.result).toBe('true')
          }else expect(stopped?.stackFrames[0]?.line).toBe(13)
        }
      }
      const continued=await page.evaluate(({sessionId,step})=>window.desktopApi.dap.control({sessionId,action:step?'step-over':'continue'}),{sessionId:id,step:ledger && index===0})
      if(!continued.ok)throw Error(continued.error.message)
    }
    await expect.poll(async()=>(await inspect())?.output.map(row=>row.text).join(''),{timeout:15000}).toContain(ledger?'Transactions: 1000000, balance: 42':'42')
    await expect.poll(async()=>(await inspect())?.state,{timeout:15000}).toBe('exited')
  }finally{await closeApp(running)}
  await expect.poll(async()=>(await temporary()).filter(name=>!initial.includes(name))).toEqual([])
})
