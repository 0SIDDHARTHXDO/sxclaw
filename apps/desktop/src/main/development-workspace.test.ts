import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { developmentCommand, developmentModels } from './development-workspace'
import { ToolchainSelections } from './toolchain-selections'
import { CodeTaskService } from './code-task-service'
import { readAndroidProject } from './android-project'
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
async function fixture(): Promise<string> { const root = await mkdtemp(join(tmpdir(), 'sxclaw-development-')); roots.push(root); return root }
test('reads .NET dependencies without evaluating MSBuild and never implicitly restores', async () => {
  const root = await fixture()
  await writeFile(join(root, 'app.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><ProjectReference Include="../lib/lib.csproj"/><PackageReference Include="Example" Version="1.2.3"/></ItemGroup></Project>')
  const model = (await developmentModels(root))[0]!
  expect(model.targets).toEqual(['net8.0'])
  expect(model.facts).toContainEqual({ label: 'Project reference', value: '../lib/lib.csproj' })
  expect(model.facts).toContainEqual({ label: 'Package reference', value: 'Example @ 1.2.3' })
  await expect(developmentCommand(root, { kind: 'dotnet', project: 'app.csproj', action: 'build', configuration: 'Debug' })).rejects.toMatchObject({ code: 'E-DOTNET-RESTORE-REQUIRED' })
  expect((await developmentCommand(root, { kind: 'dotnet', project: 'app.csproj', action: 'restore', configuration: 'Debug' })).argv).toEqual(['dotnet', 'restore', join(root, 'app.csproj')])
  await mkdir(join(root, 'obj'), { recursive: true })
  await writeFile(join(root, 'obj', 'project.assets.json'), '{}')
  const command = await developmentCommand(root, { kind: 'dotnet', project: 'app.csproj', action: 'build', configuration: 'Debug' })
  expect(command.argv).toContain('--no-restore')
  await expect(developmentCommand(root, { kind: 'dotnet', project: 'app.csproj', action: 'test', configuration: 'Debug' })).rejects.toMatchObject({ code: 'E-DOTNET-NOT-TEST' })
  await expect(developmentCommand(root, { kind: 'dotnet', project: 'app.csproj', action: 'run', configuration: 'Debug' })).rejects.toMatchObject({ code: 'E-DOTNET-NO-BUILD' })
})
test('nested Gradle modules use filesystem directories rather than literal colon names', async () => {
  const root = await fixture()
  await mkdir(join(root, 'feature', 'app'), { recursive: true })
  await writeFile(join(root, 'settings.gradle.kts'), 'rootProject.name = "nested"\ninclude(":feature:app")')
  await writeFile(join(root, 'feature/app/build.gradle.kts'), 'plugins { id("com.android.application") }\nandroid { namespace = "sample.app"; compileSdk = 35 }')
  expect(readAndroidProject(root, '')?.modules[0]?.path).toBe('feature/app')
})
test('single-config CMake cannot silently build a different requested configuration', async () => {
  const root = await fixture()
  await mkdir(join(root, 'build'))
  await writeFile(join(root, 'CMakeLists.txt'), 'project(Single)\nadd_executable(sample main.cpp)\n')
  await writeFile(join(root, 'build/CMakeCache.txt'), 'CMAKE_GENERATOR:INTERNAL=Ninja\nCMAKE_BUILD_TYPE:STRING=Debug\n')
  await expect(developmentCommand(root, { kind: 'cmake', project: '', action: 'build', configuration: 'Release' })).rejects.toMatchObject({ code: 'E-CMAKE-CONFIGURATION' })
  expect((await developmentCommand(root, { kind: 'cmake', project: '', action: 'build', configuration: 'Debug' })).argv).toContain('--build')
})
const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
test.skipIf(!existsSync(join(vs, 'VC/Tools/MSVC')))('configures builds and runs actual CMake C++ through the shared task runner', async () => {
  const root = await fixture()
  const map = new Map<string, unknown>()
  const selections = new ToolchainSelections({ get: (k, schema) => map.has(k) ? schema.parse(map.get(k)) : undefined, set: (k, v) => { map.set(k, v) } })
  await selections.select('msvc', 'workspace', root, vs)
  await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(RealNative LANGUAGES CXX)\nadd_executable(answer main.cpp)\n')
  await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint main(){ std::cout << "cmake-answer=42" << std::endl; }\n')
  const completed: Array<{ state: string; id: string }> = []
  const output: string[] = []
  const service = new CodeTaskService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted', getChildEnv: () => selections.compose(root, Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined))), onEvent: (e) => { if (e.type === 'run') completed.push(e.run); else if (e.type === 'output') output.push(e.chunk) } })
  try {
    for (const action of ['configure', 'build', 'run'] as const) {
      const command = await developmentCommand(root, { kind: 'cmake', project: '', action, configuration: 'Debug', ...(action === 'run' ? { target: 'answer' } : {}) })
      const run = await service.runDevelopmentCommand(command)
      await expect.poll(() => completed.find((entry) => entry.id === run.id && ['passed', 'failed'].includes(entry.state))?.state, { timeout: 60000 }).toBe('passed')
    }
    expect(output.join('')).toContain('cmake-answer=42')
  } finally { await service.shutdown() }
}, 120000)

test('keeps deep solution entries and an executable beyond the initial project page', async () => {
  const root = await fixture()
  const entries = Array.from({length:101}, (_,i) => 'Lib' + i + '/Lib.csproj')
  const app = 'Source/Apps/Regions/East/Orders/Checkout/Checkout.csproj'
  entries.push(app)
  for (const project of entries) {
    await mkdir(join(root,project,'..'), {recursive:true})
    const output = project === app ? '<OutputType>Exe</OutputType>' : ''
    await writeFile(join(root,project),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'+output+'<TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>')
  }
  await writeFile(join(root,'Orders.slnx'),'<Solution>'+entries.map(path => '<Project Path="'+path+'"/>').join('')+'</Solution>')
  const models = await developmentModels(root)
  expect(models).toHaveLength(entries.length)
  expect(models.find(item => item.project === app)?.facts).toContainEqual({label:'Output type',value:'Exe'})
}, 60000)
