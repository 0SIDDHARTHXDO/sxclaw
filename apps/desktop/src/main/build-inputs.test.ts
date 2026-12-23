import { afterEach, beforeEach, expect, test } from 'vitest'
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildInputsChanged } from './build-inputs'
import { resolveDotnetArtifacts } from './dotnet-debug'

let root: string
let built: number
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sxclaw-inputs-'))
  built = Date.now() + 10_000
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

async function file(path: string, content = '', delta = -5000) {
  const target = join(root, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content)
  const time = new Date(built + delta)
  await utimes(target, time, time)
}

test('checks the last native source even after 2,000 earlier sources', async () => {
  for (let batch = 0; batch < 2100; batch += 30) {
    await Promise.all(Array.from({ length: 30 }, (_, n) => writeFile(join(root, 'unit' + (batch + n) + '.cpp'), 'int x;')))
  }
  built = Date.now() + 10000
  expect(await buildInputsChanged(root, root, built)).toBe(false)
  const last = (await readdir(root)).at(-1)!
  await file(last, 'int changed;', 5000)
  expect(await buildInputsChanged(root, root, built)).toBe(true)
}, 30_000)

test.each(['src/a/b/c/d/e/f/g/h/net.cppm', 'CMakePresets.json', 'CMakeUserPresets.json', 'src/icon.rc'])(
  'notices a change to %s while ignoring generated CMake inputs', async name => {
    await file('build/CMakeFiles/generated.cpp', '', 10000)
    await file(name)
    expect(await buildInputsChanged(root, root, built)).toBe(false)
    await file(name, '', 5000)
    expect(await buildInputsChanged(root, root, built)).toBe(true)
  }
)

const project = (ref = '') => '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>' +
  '<TargetFramework>net8.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup>' +
  (ref ? '<ItemGroup><ProjectReference Include=\'' + ref + '\'/></ItemGroup>' : '') + '</Project>'

test('Run sees transitive changes, shared properties and missing runtimeconfig in a three-project app', async () => {
  await file('App/App.csproj', project('..\\Library\\Library.csproj'))
  await file('Library/Library.csproj', project('../Core/Core.csproj'))
  await file('Core/Core.csproj', project())
  await file('Core/Views/Index.xaml')
  await file('Core/obj/generated.cs', '', 9000)
  await file('App/bin/Debug/net8.0/App.dll', '', 0)
  const run = (requireRuntimeConfig = false) => resolveDotnetArtifacts({
    workspaceRoot: root, project: 'App/App.csproj', configuration: 'Debug', requireRuntimeConfig
  })
  expect(await run(true)).toMatchObject({ ok: false, code: 'E-DOTNET-NO-BUILD' })
  await file('App/bin/Debug/net8.0/App.runtimeconfig.json', '{}')
  expect(await run(true)).toMatchObject({ ok: true, artifact: { stale: false } })
  await file('Core/Views/Index.xaml', '<Grid/>', 5000)
  expect(await run()).toMatchObject({ ok: true, artifact: { stale: true } })
  await file('Core/Views/Index.xaml')
  await file('Directory.Build.props', '<Project/>', 5000)
  expect(await run()).toMatchObject({ ok: true, artifact: { stale: true } })
})

test.each(['../../Outside.csproj', '../Missing.csproj', '$(Path)/Unknown.csproj'])(
  'does not trust an output with an unresolved reference to %s', async ref => {
    await file('App/App.csproj', project(ref))
    expect(await buildInputsChanged(root, join(root, 'App'), built, join(root, 'App/App.csproj'))).toBe(true)
  }
)

test('rejects an out-of-workspace scan and a missing build time', async () => {
  expect(await buildInputsChanged(root, dirname(root), built)).toBe(true)
  expect(await buildInputsChanged(root, root, NaN)).toBe(true)
})
