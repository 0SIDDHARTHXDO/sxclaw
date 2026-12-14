import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, rm, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('build a 102-project solution, isolate a compile error and rebuild incrementally', () => checkSolution(false))
test('focus build selects only application dependencies in a 102-project solution', () => checkSolution(true))

async function checkSolution(focused:boolean) {
  test.setTimeout(1200_000)
  const sdk = process.env.SXCLAW_TEST_WINFORMS_DOTNET
  test.skip(!sdk || !process.env.SXCLAW_TEST_LARGE_SOLUTION, 'Requires an isolated .NET 10 SDK')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-solution-'))
  const libs = Array.from({length:100}, (_,i) => 'Lib' + i)
  const required = focused ? libs.slice(0,3) : libs
  const names = ['Shared', ...libs, 'Totals']
  const code = (name: string) => join(root, name, 'Source.cs')
  const binary = (name: string) => join(root,name,'bin','Debug','net10.0',name+'.dll')
  const source = (i:number) => 'public class Lib'+i+' { public static int Value => Shared.Value + '+i+'; }'
  await writeFile(join(root,'Orders.slnx'), '<Solution>'+names.map(n => '<Project Path="'+n+'/'+n+'.csproj"/>').join('')+'</Solution>')
  await writeFile(join(root,'NuGet.Config'),'<configuration><packageSources><clear/></packageSources></configuration>')
  for (const name of names) {
    await mkdir(join(root,name))
    const refs = name === 'Totals' ? required : name === 'Shared' ? [] : ['Shared']
    await writeFile(join(root,name,name+'.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework>'+
      (name==='Totals' ? '<OutputType>Exe</OutputType>' : '')+'</PropertyGroup><ItemGroup>'+
      refs.map(n => '<ProjectReference Include="../'+n+'/'+n+'.csproj"/>').join('')+'</ItemGroup></Project>')
    await writeFile(code(name), name === 'Shared' ? 'public class Shared { public static int Value => 1; }'
      : name === 'Totals' ? 'System.Console.WriteLine('+required.map(n=>n+'.Value').join('+')+');' : source(libs.indexOf(name)))
  }
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root, MSBUILDDISABLENODEREUSE:'1',DOTNET_CLI_USE_MSBUILD_SERVER:'0',DOTNET_PROCESSOR_COUNT:'4'}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    const hierarchy = await page.evaluate(()=>window.desktopApi.env.projectHierarchy())
    if (!hierarchy.ok) throw Error(hierarchy.error.message)
    expect(hierarchy.data[0]?.projects.filter(p=>p.exists)).toHaveLength(102)
    const models = await page.evaluate(()=>window.desktopApi.env.developmentModels())
    if (!models.ok) throw Error(models.error.message)
    expect(models.data.filter(item=>item.kind==='dotnet')).toHaveLength(102)
    expect(models.data.some(item=>item.project==='Totals/Totals.csproj')).toBe(true)
    const catalog = await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if (!catalog.ok) throw Error(catalog.error.message)
    const task = async (taskId:string, expected='passed') => {
      const start = Date.now()
      const result = await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId,allowNetwork:taskId==='dotnet:restore'||taskId.startsWith('dotnet:focus-restore:')}),taskId)
      if(!result.ok) throw Error(result.error.message)
      await expect.poll(()=>page.evaluate(async ({id,expected})=>{
        const result = await window.desktopApi.codetasks.getState()
        if (!result.ok) throw Error(result.error.message)
        const run = result.data.runs.find(row=>row.id===id)
        if (run?.state==='failed' && expected !== 'failed') throw Error(JSON.stringify(run).slice(-1200))
        return run?.state
      },{id:result.data.id,expected}),{timeout:600000,intervals:[500,1000,2000]}).toBe(expected)
      console.log(taskId, expected, Date.now()-start, 'ms')
    }
    const checkTotal = async (value:string) => {
      const result = await promisify(execFile)(sdk!,[binary('Totals')],{windowsHide:true})
      expect(result.stdout.trim()).toBe(value)
    }
    if(focused) {
      const focus=catalog.data.tasks.find(t=>t.id.startsWith('dotnet:focus:'))
      expect(focus?.argv).toEqual(['dotnet','build','./Totals/Totals.csproj','--no-restore'])
      const restore=catalog.data.tasks.find(t=>t.argv[1]==='restore' && t.argv[2]==='./Totals/Totals.csproj')
      if(!restore) throw Error('Missing project restore for a solution executable')
      await task(restore.id)
      await task(focus!.id)
      await checkTotal('6')
      await expect(stat(binary('Lib99'))).rejects.toMatchObject({code:'ENOENT'})
      await writeFile(code('Lib2'),source(2).replace('+ 2','+ 5'))
      await task(focus!.id)
      await checkTotal('9')
      await expect(stat(binary('Lib99'))).rejects.toMatchObject({code:'ENOENT'})
      return
    }
    await task('dotnet:restore')
    await task('dotnet:build')
    await checkTotal('5050')
    expect(catalog.data.tasks.find(t=>t.id==='dotnet:run')?.argv).toContain('./Totals/Totals.csproj')
    await task('dotnet:run')
    const original = (await stat(binary('Lib0'))).mtimeMs
    await writeFile(code('Lib99'),'public class Lib99 { public static int Value => Missing.Value; }')
    await task('dotnet:build','failed')
    await writeFile(code('Lib99'),source(99).replace('+ 99','+ 100'))
    await task('dotnet:build')
    await checkTotal('5051')
    expect((await stat(binary('Lib0'))).mtimeMs).toBe(original)
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:250})
  }
}
