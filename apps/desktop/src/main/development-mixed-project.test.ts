import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { developmentCommand, developmentModels } from './development-workspace'

test.skipIf(!process.env.SXCLAW_TEST_DOTNET_10)('builds and runs a web SDK executable with a library reference', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-app-and-library-'))
  try {
    await mkdir(join(root, 'Core'))
    await mkdir(join(root, 'App'))
    await writeFile(join(root, 'NuGet.Config'), '<configuration><packageSources><clear/></packageSources></configuration>')
    await writeFile(join(root, 'Core', 'Core.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>')
    await writeFile(join(root, 'Core', 'Greeting.cs'), 'public static class Greeting { public static string Text => "mixed-project-ok"; }')
    await writeFile(join(root, 'App', 'App.csproj'), '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><ProjectReference Include="../Core/Core.csproj"/></ItemGroup></Project>')
    await writeFile(join(root, 'App', 'Program.cs'), 'System.Console.WriteLine(Greeting.Text);')
    const models = await developmentModels(root)
    const app = models.find(model => model.project === 'App/App.csproj')
    expect(app?.facts).toContainEqual({ label: 'Output type', value: 'Exe' })
    expect(models).toHaveLength(2)
    let output = ''
    for (const action of ['restore', 'build', 'run'] as const) {
      const command = await developmentCommand(root, { kind:'dotnet', project:'App/App.csproj', action, configuration:'Debug' })
      output = execFileSync(process.env.SXCLAW_TEST_DOTNET_10!, command.argv.slice(1), {cwd:command.cwd, encoding:'utf8', timeout:90_000, env:{...process.env, MSBUILDDISABLENODEREUSE:'1', UseSharedCompilation:'false'}})
    }
    expect(output.trim()).toBe('mixed-project-ok')
    await expect(developmentCommand(root, {kind:'dotnet', project:'Core/Core.csproj', action:'run', configuration:'Debug'})).rejects.toMatchObject({code:'E-DOTNET-LIBRARY'})
  } finally { await rm(root, {recursive:true, force:true, maxRetries:10, retryDelay:150}) }
}, 150_000)
