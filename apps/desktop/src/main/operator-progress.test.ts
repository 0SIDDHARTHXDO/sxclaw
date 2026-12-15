import { it, expect, vi } from 'vitest'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import type { DesktopHost } from '@openassist/computer-use'
import { OperatorProgress } from './operator-progress'
import { demonstrate, finishKey, markKey, markedControl } from './operator-demonstration'

const cipher = {
  isEncryptionAvailable:()=>true,
  encryptString:(text:string)=>Buffer.from(text),
  decryptString:(data:Buffer)=>data.toString()
}
const progress = {completed:1,total:2,step:4,verifiedBy:['calculate (A)'],lastAction:'type',pending:true}
const labels = [{exe:'paint.exe',role:'button',name:'Resize'}]
it('restores scoped receipts after restart without task text, and removes finished or expired receipts', async()=>{
  const dir = await mkdtemp(join(tmpdir(),'sxclaw-progress-'))
  const open = (owner='me',workspace='project',task='private brief',background=false,apps=['paint.exe'])=>
    new OperatorProgress(dir,cipher,owner,workspace,task,background,apps)
  try {
    await open().saveProgress(progress)
    const path = join(dir,(await readdir(dir))[0]!)
    const stored = await readFile(path,'utf8')
    expect(stored).not.toMatch(/private brief|paint.exe|project/)
    expect(await open().loadProgress()).toEqual(progress)
    for (const other of [open('them'),open('me','other'),open('me','project','new'),
      open('me','project','private brief',true),open('me','project','private brief',false,[])])
      expect(await other.loadProgress()).toBeUndefined()
    await open().saveWorkflow(labels)
    expect(await open('me','project','different').loadWorkflow()).toEqual(labels)
    expect(await open('them').loadWorkflow()).toBeUndefined()
    await open().forgetWorkflow()
    expect(await open().loadWorkflow()).toBeUndefined()
    await writeFile(path,stored.replace('calculate (A)','unverified'))
    await expect(open().loadProgress()).rejects.toThrow(/damaged/)
    await open().saveProgress({...progress,completed:2})
    expect(await open().loadProgress()).toBeUndefined()
    await open().saveProgress(progress)
    vi.spyOn(Date,'now').mockReturnValue(Date.now()+8*86400000)
    expect(await open().loadProgress()).toBeUndefined()
    expect(await readdir(dir)).toEqual([])
  } finally { vi.restoreAllMocks();await rm(dir,{recursive:true,force:true}) }
})

const control = {pid:7,exe:'paint.exe',role:'ControlType.Button',enabled:true,name:'Resize',value:'private'}
function fake(data:object = {}) {
  return {
    isWorkstationLocked: async()=>false,
    focusedElement: async()=>({...control,...data}),
    listWindows:async()=>[{...control,visible:true}]
  } as unknown as DesktopHost
}

it('captures only a deliberately marked, allowed label and releases hotkeys',async()=>{
  const bindings = new Map<string,()=>void>()
  const keys = {
    register:(key:string,fn:()=>void)=>{bindings.set(key,fn);return true},
    unregister:(key:string)=>{bindings.delete(key)}
  }
  const ctrl = new AbortController()
  const options = {signal:ctrl.signal,duration:1000,limit:5,paused:()=>false,keys,host:fake(),allowed:['paint.exe'],progress:()=>{}}
  const result = demonstrate(options)
  bindings.get(markKey)!()
  bindings.get(finishKey)!()
  expect(await result).toEqual(labels)
  expect(bindings.size).toBe(0)
  const stop = demonstrate(options)
  ctrl.abort()
  await expect(stop).rejects.toThrow(/stopped/)
  expect(bindings.size).toBe(0)
  const collision = demonstrate({...options, signal:new AbortController().signal,
    keys:{...keys,register:(key,fn)=>key!==finishKey && keys.register(key,fn)}})
  expect([...bindings.keys()]).toEqual(['Control+Shift+F6','Control+Shift+F7'])
  bindings.get('Control+Shift+F6')!()
  bindings.get('Control+Shift+F7')!()
  expect(await collision).toEqual(labels)
  const unavailable = demonstrate({...options,signal:new AbortController().signal,keys:{...keys,register:()=>false}})
  await expect(unavailable).rejects.toThrow(/Shortcut/)
  expect(bindings.size).toBe(0)
})
it('rejects passwords, editable text, out of scope applications, and sensitive or missing names',async()=>{
  for (const data of [{isPassword:true},{role:'Edit'},{exe:'other.exe'},{name:'OTP'},{name:'name@example.com'},
      {name:''},{enabled:false},{offscreen:true},{name:'123456'}])
    expect(await markedControl(fake(data),['paint.exe'])).toBeUndefined()
})
