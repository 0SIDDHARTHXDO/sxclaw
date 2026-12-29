import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ProjectClient } from './code-project-client'
import { ProjectLens } from './code-project-lens'
import { affectedProjects, projectOwner } from './code-project-impact'

const signal = new AbortController().signal
async function inRepository(files:Record<string,string>, run:(root:string)=>Promise<void>) {
  const root=await mkdtemp(join(tmpdir(),'sx-impact-'))
  try {
    for (const [file,source] of Object.entries(files)) {
      await mkdir(dirname(join(root,file)),{recursive:true})
      await writeFile(join(root,file),source)
    }
    await run(root)
  } finally { await rm(root,{recursive:true,force:true,maxRetries:5}) }
}

describe('Cross-project verification',()=>{
  it.runIf(process.env.SXCLAW_DOTNET_IMPACT === '1')('detects a breaking shared change and verifies repaired C# consumers with the compiled worker',async()=>{
    const worker = join(process.cwd(),'out/main/code-project-worker.js')
    const files:Record<string,string> = {
      'NuGet.Config':'<configuration><packageSources><clear/></packageSources></configuration>',
      'Core/Rate.cs':'public static class Rate { public static int Cents => 19; }',
      'Billing/Total.cs':'public static class Total { public static int Due => 4 * Rate.Cents; }',
      'Register/Program.cs':'System.Console.WriteLine(Total.Due);',
      'Unrelated/Invalid.cs':'this project must stay outside the build'
    }
    for (let i=0;i<150;i++) files['Core/Item'+i+'.cs']='public record Item'+i+'(int Amount);'
    await inRepository(files,async root=>{
      const dotnet = (...args:string[]) => promisify(execFile)('dotnet',args,{
        cwd:root,windowsHide:true,timeout:90_000,env:{...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',
          DOTNET_NOLOGO:'1',DOTNET_CLI_HOME:join(root,'.dotnet'),NUGET_PACKAGES:join(root,'.nuget')}
      })
      const major = Number((await dotnet('--version')).stdout.split('.')[0])
      expect(major).toBeGreaterThanOrEqual(8)
      const folders=['Core','Billing','Register','Unrelated']
      for (const [i,name] of folders.entries()) {
        const dep = i===1 || i===2 ? folders[i-1] : null
        await writeFile(join(root,name,name+'.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'+
          '<TargetFramework>net'+major+'.0</TargetFramework>'+(name==='Register'?'<OutputType>Exe</OutputType>':'')+
          '</PropertyGroup>'+(dep?'<ItemGroup><ProjectReference Include="../'+dep+'/'+dep+'.csproj" /></ItemGroup>':'')+'</Project>')
      }
      const client = new ProjectClient(root,'qa',worker)
      try {
        const affected = async () => (await client.query('',undefined,true,signal,{paths:['Core/Rate.cs'],folders})).impact
        const build = () => dotnet('build','Register/Register.csproj','--no-restore','--nologo')
        const run = async () => (await dotnet('Register/bin/Debug/net'+major+'.0/Register.dll')).stdout.trim()
        expect((await affected())?.projects).toEqual(['Core','Billing','Register'])
        await dotnet('restore','Register/Register.csproj','--configfile','NuGet.Config')
        await build()
        expect(await run()).toBe('76')
        await writeFile(join(root,'Core','Rate.cs'),'public static class Rate { public static int Value => 21; }')
        expect((await affected())?.projects).toEqual(['Core','Billing','Register'])
        await expect(build()).rejects.toMatchObject({stdout:expect.stringContaining('CS0117')})
        await writeFile(join(root,'Billing','Total.cs'),'public static class Total { public static int Due => 4 * Rate.Value; }')
        await build()
        expect(await run()).toBe('84')
      } finally { client.close() }
    })
  },240_000)

  it('follows literal C++ and C# project references and rechecks removed links once',async()=>{
    const files = {
      'Native/Engine.vcxproj':'<Project/>',
      'Bridge/Bridge.csproj':'<Project><ItemGroup><ProjectReference Include="..\\Native\\Engine.vcxproj" /></ItemGroup></Project>',
      'Desktop/Desktop.csproj':'<Project><ItemGroup><ProjectReference Include="../Bridge/Bridge.csproj" /></ItemGroup></Project>',
      'Unrelated/Unrelated.csproj':'<Project><!--<ProjectReference Include="../Native/Engine.vcxproj"/>--><ProjectReference Include="../Bridge/Missing.csproj" /></Project>',
      'Ignored/Example.csproj':'<Project><ProjectReference Include="../Native/Engine.vcxproj" /></Project>',
      '.gitignore':'Ignored/Example.csproj\n'
    }
    await inRepository(files,async root=>{
      const client = new ProjectClient(root,'test')
      try {
        const request = {paths:['Native/src/engine.cpp'],folders:['Native','Bridge','Desktop','Unrelated','Ignored']}
        const check = async () => (await client.query('',undefined,true,signal,request)).impact?.projects
        expect(await check()).toEqual(['Native','Bridge','Desktop'])
        await writeFile(join(root,'Bridge','Bridge.csproj'),'<Project/>')
        expect(await check()).toEqual(['Native','Bridge','Desktop'])
        expect(await check()).toEqual(['Native'])
      } finally { client.close() }
    })
  })
  it('locates both entry points even when the package is beyond the default preview',async()=>{
    await inRepository({
      'package.json':'{"workspaces":["packages/*"]}',
      'packages/tools/package.json':'{"name":"tools","exports":{"import":"./index.mjs","require":"./index.cjs"}}',
      'packages/tools/index.mjs':'export const m=1','packages/tools/index.cjs':'module.exports=2',
      'app.js':'import "tools"; require("tools");' + Array.from({length:20},(_,i)=>'import "./mod'+i+'.js"').join(';'),
      ...Object.fromEntries(Array.from({length:20},(_,i)=>['mod'+i+'.js','export default 1']))
    },async root=>{
      const lens=new ProjectLens(root)
      await lens.refresh(signal)
      const exact = lens.query('tools','app.js').matches[0]!
      expect(exact.related).toHaveLength(6)
      expect(exact.workspaceImports).toEqual([
        {specifier:'tools',path:'packages/tools/index.mjs',mode:'esm'},
        {specifier:'tools',path:'packages/tools/index.cjs',mode:'cjs'}
      ])
      expect(exact.related.slice(0,2).map(entry=>entry.path)).toEqual(exact.workspaceImports?.map(row=>row.path))
    })
  })
  it('traces workspace package exports, conditional modes, subpaths, re-exports and dynamic literal imports',async()=>{
    await inRepository({
      'package.json':JSON.stringify({workspaces:{packages:['apps/*','packages/*','!packages/legacy']}}),
      'packages/core/package.json':JSON.stringify({name:'@team/core',exports:{
        '.':{import:'./src/index.js',require:'./cjs/index.cjs'},
        './internal':null, './*':'./src/*.ts', './bad':'./../legacy/hack.ts'
      }}),
      'packages/legacy/package.json':JSON.stringify({name:'@team/core',main:'./hack.ts'}),
      'packages/legacy/hack.ts':'export const n = 1',
      'packages/core/src/index.ts':'export * from "./price.js"',
      'packages/core/src/price.ts':'export const price = 215',
      'packages/core/src/internal.ts':'export const local = false',
      'packages/core/cjs/index.cjs':'module.exports = 1',
      'apps/web/page.ts':'import {price} from "@team/core"; export const cost = price',
      'apps/web/page.test.ts':'import "./page"',
      'apps/bot/bot.cjs':'const price = require("@team/core")',
      'apps/admin/index.ts':'export const loader = () => import("@team/core/price")',
      'apps/other/other.ts':'// require("@team/core")\nconst s = "import(\\\"@team/core\\\")"; import "@team/core/internal"; import "@team/core/bad"; import("@" + name)',
    },async root=>{
      const lens = new ProjectLens(root)
      const stats = await lens.refresh(signal)
      expect(stats.skipped).toBe(0)
      expect(lens.query('','apps/other/other.ts').matches[0]?.related).toEqual([])
      expect(lens.query('','apps/bot/bot.cjs').matches[0]?.related).toEqual([{path:'packages/core/cjs/index.cjs',via:'import'}])
      expect(lens.query('','packages/core/src/price.ts').matches[0]?.tests).toEqual([{path:'apps/web/page.test.ts',depth:3}])
      const request = {paths:['packages/core/src/price.ts'],folders:['apps/web','packages/core','apps/admin','apps/bot','apps/other']}
      expect(lens.impact(request).projects).toEqual(['packages/core','apps/admin','apps/web'])
      expect(lens.impact({...request,paths:['packages/core/package.json']}).projects).toEqual(
        ['packages/core','apps/admin','apps/bot','apps/web'])
      await writeFile(join(root,'packages/core/package.json'), JSON.stringify({name:'@team/core',main:'cjs/index.cjs'}))
      expect((await lens.refresh(signal)).parsed).toBe(0)
      expect(lens.impact(request).projects).toEqual(['packages/core'])
      expect(lens.query('','apps/web/page.ts').matches[0]?.related?.[0]?.path).toBe('packages/core/cjs/index.cjs')
    })
  })

  it('declines ambiguous packages and does not invent an import for an external package',async()=>{
    await inRepository({
      'package.json':JSON.stringify({workspaces:['packages/*']}),
      'packages/a/package.json':'{"name":"data"}','packages/a/index.js':'export default 1',
      'packages/b/package.json':'{"name":"data"}','packages/b/index.js':'export default 2',
      'app.js':'import "data"; import "missing"; import "private-pkg"',
      'data.js':'export default 3','missing.js':'export default 4',
      'packages/c/package.json':'{"name":"private-pkg"}','packages/c/index.js':'export default 5',
      '.gitignore':'packages/c/package.json\n'
    },async root=>{
      const lens=new ProjectLens(root)
      await lens.refresh(signal)
      expect(lens.query('','app.js').matches[0]?.related).toEqual([])
    })
  })

  it('retains deleted-file consumers for the current check and drops them on the next refresh',async()=>{
    await inRepository({
      'core/rates.py':'def rate(): return 1',
      'backend/service.py':'from core.rates import rate',
      'frontend/test_cost.py':'from backend.service import load_cost',
      'docs/examples.py':'# from core.rates import rate'
    },async root=>{
      const client = new ProjectClient(root,'owner')
      try {
        const impact = {paths:['core/rates.py'],folders:['core','backend','frontend','docs']}
        await client.query('rate',undefined,true,signal)
        await unlink(join(root,'core','rates.py'))
        const old = await client.query('',undefined,true,signal,impact)
        expect(old.impact?.projects).toEqual(['core','backend','frontend'])
        const latest = await client.query('',undefined,true,signal,impact)
        expect(latest.impact?.projects).toEqual(['core'])
      } finally { client.close() }
    })
  })

  it('preserves task cwd, prefers the nearest folder and orders edited dependencies first',()=>{
    const folders=['.', 'packages','packages\\store','apps/web']
    const paths=['apps/web/a.js','packages/store/s.js']
    expect(projectOwner(folders)('packages\\store\\s.js')).toBe('packages\\store')
    expect(projectOwner(folders)('packages/storefront/s.js')).toBe('packages')
    const edges=new Map([['packages/store/s.js',[
      {path:'apps/web/a.js',via:'import'},{path:'tools.js',via:'possible alias'},
      {path:'packages/index.ts',via:'route /api/price'}
    ]]])
    expect(affectedProjects({paths,folders},edges)).toEqual({projects:['packages\\store','apps/web'],partial:false,visited:2})
    edges.set('apps/web/a.js',[{path:'packages/store/s.js',via:'import'}])
    expect(affectedProjects({paths,folders},edges).projects).toEqual(['apps/web','packages\\store'])
  })

  it('flags capped impact without treating thousands of links as thousands of scripts',()=>{
    const edges=new Map([['lib/id.ts',Array.from({length:2000},(_,i)=>({path:'ui/component'+i+'.ts',via:'import'}))]])
    expect(affectedProjects({paths:['lib/id.ts'],folders:['lib','ui']},edges)).toEqual({projects:['lib','ui'],partial:true,visited:2001})
  })
})
