import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { parseDotnetProjectMetadata } from './dotnet-project'
import { readSolutionModels } from './solution-model'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const csproj = (body: string, sdk = 'Microsoft.NET.Sdk') => `<Project Sdk="${sdk}">${body}</Project>`

describe('static .NET project metadata', () => {
  test('reads literal package/framework references and multi-target frameworks', () => {
    const { metadata, notes } = parseDotnetProjectMetadata(csproj(`
      <PropertyGroup><TargetFrameworks>net8.0;net9.0</TargetFrameworks><OutputType>Exe</OutputType></PropertyGroup>
      <ItemGroup>
        <PackageReference Include="Example.Core" Version="1.2.3"/>
        <PackageReference Include="Central.Package"/>
        <FrameworkReference Include="Microsoft.AspNetCore.App"/>
        <ProjectReference Include="../Lib/Lib.csproj"/>
      </ItemGroup>
    `))
    expect(metadata.targetFrameworks).toEqual(['net8.0', 'net9.0'])
    expect(metadata.projectSdk).toBe('Microsoft.NET.Sdk')
    expect(metadata.outputType).toBe('Exe')
    expect(metadata.packageReferences).toEqual([
      { id: 'Example.Core', version: '1.2.3' },
      { id: 'Central.Package', version: null }
    ])
    expect(metadata.frameworkReferences).toEqual(['Microsoft.AspNetCore.App'])
    expect(metadata.projectReferences).toEqual(['../Lib/Lib.csproj'])
    expect(metadata.isTestProject).toBe(false)
    expect(notes.join(' ')).toMatch(/managed centrally/u)
  })

  test('recognizes declared test projects by property or known test packages', () => {
    expect(parseDotnetProjectMetadata(csproj('<PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup>')).metadata.isTestProject).toBe(true)
    expect(parseDotnetProjectMetadata(csproj('<ItemGroup><PackageReference Include="xunit" Version="2.9.2"/><PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.12.0"/></ItemGroup>')).metadata.isTestProject).toBe(true)
    expect(parseDotnetProjectMetadata(csproj('<ItemGroup><PackageReference Include="Newtonsoft.Json" Version="13.0.3"/></ItemGroup>')).metadata.isTestProject).toBe(false)
  })

  test('marks Web SDK/framework projects and refuses nonliteral package identities', () => {
    const web = parseDotnetProjectMetadata(csproj('', 'Microsoft.NET.Sdk.Web'))
    expect(web.metadata.isWebProject).toBe(true)
    const expression = parseDotnetProjectMetadata(csproj('<ItemGroup><PackageReference Include="$(PkgName)" Version="1.0.0"/></ItemGroup>'))
    expect(expression.metadata.packageReferences).toEqual([])
    expect(expression.notes.join(' ')).toMatch(/nonliteral|invalid/iu)
  })
})

describe('solution identity and metadata', () => {
  test('exposes a solution-scoped id, test marker and declared packages without executing anything', () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-w-project-'))
    roots.push(root)
    mkdirSync(join(root, 'tests'), { recursive: true })
    writeFileSync(join(root, 'Workspace.sln'), [
      'Microsoft Visual Studio Solution File, Format Version 12.00',
      'Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Tests", "tests/Tests.csproj", "{00000000-0000-0000-0000-000000000001}"',
      'EndProject',
      'Global',
      'EndGlobal',
      ''
    ].join('\n'))
    writeFileSync(join(root, 'tests', 'Tests.csproj'), csproj('<PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="xunit" Version="2.9.2"/></ItemGroup>'))
    writeFileSync(join(root, 'tests', 'Tests.cs'), 'public class Tests {}')
    const model = readSolutionModels(root)[0]!
    expect(model.projects[0]).toMatchObject({
      id: 'Workspace.sln#tests/Tests.csproj',
      path: 'tests/Tests.csproj',
      testProject: true,
      packages: ['xunit 2.9.2'],
      projectSdk: 'Microsoft.NET.Sdk'
    })
  })
})
