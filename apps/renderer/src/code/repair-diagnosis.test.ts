import { expect, it } from 'vitest'
import type { CodeTask } from '@openassist/shared-contracts'
import { buildFailureAdvice, diagnoseRepair, restoreCandidates } from './repair-diagnosis'

it('distinguishes a missing library, a compiler SDK and a missing project source file', () => {
  expect(diagnoseRepair("Error: Cannot find module 'express'")?.kind).toBe('packages')
  expect(diagnoseRepair("Cannot find module './router'\ncode: 'MODULE_NOT_FOUND'")).toBeNull()
  expect(diagnoseRepair('MSB3644: The reference assemblies for .NETFramework v4.8 were not found')?.kind).toBe('tools')
  expect(diagnoseRepair("error CS1002: ; expected")).toBeNull()
  expect(diagnoseRepair('NETSDK1004: Assets file not found')?.kind).toBe('packages')
})
it('selects the same subproject restore and excludes a user shell task', () => {
  const make=(id:string,cwd:string,shell=false):CodeTask=>({id,cwd,shell,argv:['dotnet','restore'],label:'Restore',commandPreview:'dotnet restore',source:'dotnet'})
  const correct=make('dotnet:restore@app','app')
  expect(restoreCandidates([make('dotnet:restore',''),correct,make('dotnet:restore@app','app',true)],'app')).toEqual([correct])
})

it('matches actionable guidance to failed builds', () => {
  expect(buildFailureAdvice('fatal error LNK1168: cannot open app.exe for writing')).toContain('process holding')
  expect(buildFailureAdvice('ld: undefined reference to main')).toContain('startup project')
  expect(buildFailureAdvice('fatal error: JavaScript heap out of memory')).toContain('parallel workers')
  expect(buildFailureAdvice('error NU1301: unable to load the service index')).toContain('package source')
  expect(buildFailureAdvice('Build succeeded')).toBeUndefined()
})

it('distinguishes native dependency, export, architecture and marshalling failures',()=>{
  for(const [name,hint] of [['DllNotFound','DEPENDENTS'],['EntryPointNotFound','EXPORTS'],['BadImageFormat','HEADERS'],['MarshalDirective','struct layout']] as const){
    const log='System.'+name+'Exception: NativeTotals'
    expect(buildFailureAdvice(log)).toContain(hint)
    expect(diagnoseRepair(log)).toBeNull()
  }
})

it('scopes a publish repair to the exact project and keeps lock conflicts explicit', () => {
  const task = (id:string, verb:string, file:string):CodeTask => ({
    id, source:'dotnet', argv:['dotnet',verb,file], label:verb, commandPreview:verb
  })
  const publish = task('dotnet:publish:a','publish','./Orders/App.csproj')
  const restore = task('dotnet:focus-restore:a','restore',publish.argv[2]!)
  const other = task('nuget:restore:b','restore','./Billing/App.csproj')
  const directory = task('dotnet:restore','restore','.')
  expect(restoreCandidates([publish,other,directory,restore],'',publish.id)).toEqual([restore])
  expect(restoreCandidates([publish,other,directory],'',publish.id)).toEqual([])
  expect(buildFailureAdvice('error NU1004: locked restore failed')).toContain('packages.lock.json')
  expect(buildFailureAdvice('error NU1605: Detected package downgrade')).toContain('transitive')
})
