import {it,expect} from 'vitest'
import {createHash} from 'node:crypto'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {prepareJit,projectModules} from './portable-jit'

const root=process.env.SXCLAW_JIT_PROJECT
const real=it.runIf(process.platform==='win32' && process.arch==='x64' && !!root)
const hash=async(path:string)=>createHash('sha256').update(await readFile(path)).digest('hex')

it('requires a managed entry assembly',async()=>{
  await expect(prepareJit('wrong.exe',[],()=>{})).rejects.toThrow('Windows x64')
})

real('preserves Debug output and handles repeated reads of one stop',async()=>{
  const program=join(root!,'bin','Debug','net10.0','Interop.dll')
  const file=join(root!,'Program.cs')
  const before=await hash(program)
  const session=await prepareJit(program,[{path:file,items:[{line:11},{line:9999}]}],()=>{})
  const dir=dirname(dirname(session.exe))
  try{
    expect(await hash(join(dirname(session.exe),'Interop.dll'))).not.toBe(before)
    expect(session.bind(file,[{line:11},{line:9999}]).map(b=>b.verified)).toEqual([true,false])
    const rows=(await readFile(join(dir,'map'),'utf8')).split(/\r?\n/)
    const index=rows.findIndex(s=>s.includes('|11|Demo.Main|1|credits|debits|balance'))
    expect(index).toBeGreaterThanOrEqual(0)
    const marker=join(dir,'stop-42')
    await writeFile(marker,index+'|199|177|22')
    const [one,two]=await Promise.all([session.stopped(42),session.stopped(42)])
    expect(one).toEqual(two)
    expect(one?.variables[2]?.value).toBe('22')
    session.resetStop()
    expect(await session.stopped(42)).toBeUndefined()
    session.resetStop()
    await writeFile(marker,index+'|199|177|22|'+file+'|11')
    const atCall=await session.stopped(42)
    expect(atCall?.caller).toMatchObject({name:'Demo.Main',line:11,sourcePath:file})
    expect(atCall?.variables).toHaveLength(3)
    session.resetStop()
    await writeFile(marker,index+'|199|177|22|'+join(root!,'Unmapped.cs')+'|11')
    const unknown=await session.stopped(42)
    expect(unknown?.caller).toBeUndefined()
    expect(unknown?.variables).toHaveLength(3)
    await session.resume(42,true)
    expect(await readFile(join(dir,'stop-step-42'),'utf8')).toBe('1')
    await session.resume(42,false)
    await expect(stat(join(dir,'stop-step-42'))).rejects.toMatchObject({code:'ENOENT'})
  }finally{
    await session.cleanup()
  }
  expect(await hash(program)).toEqual(before)
  await expect(stat(dir)).rejects.toMatchObject({code:'ENOENT'})
},60000)

real('rejects unsupported C# breakpoints and stale workspaces before launch',async()=>{
  const program=join(root!,'bin','Debug','net10.0','Interop.dll')
  const path=join(root!,'Program.cs')
  await expect(prepareJit(program,[{path,items:[{line:11,condition:'false'}]}],()=>{})).rejects.toThrow('plain line')
  await expect(prepareJit(program,[{path,items:[{line:11,condition:'Run() == 5'}]}],()=>{})).rejects.toThrow('signed integer')
  await expect(prepareJit(program,[],()=>{throw Error('Workspace changed')})).rejects.toThrow('Workspace changed')
})

it('limits mixed debugging to direct project assets in the active runtime',()=>{
  const asset={runtime:{'Demo.dll':{},'Billing.Core.dll':{},'../outside.dll':{},'nested/sub.dll':{},'Other.exe':{}}}
  expect(projectModules({runtimeTarget:{name:'win'},targets:{win:{demo:asset,third:{runtime:{'ThirdParty.dll':{}}}}},
    libraries:{demo:{type:'project'},third:{type:'package'}}},'Demo.dll')).toEqual(['Billing.Core.dll'])
  expect(projectModules({},'anything.dll')).toEqual([])
})
