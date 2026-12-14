/**
 * Build DAG E2E (PRD BLD-001..004 / UX-07) — real npm processes, real dependency order.
 *
 * Workspace: packages/core builds first; packages/app depends on it and its build fails if
 * core's artifact is missing. The panel must show the real per-node states and captured
 * output. A second workspace has a dependency cycle: Build all must refuse and run nothing.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const workspaceWith = async (files: Record<string, string>, prefix: string): Promise<string> => {
  const workspace = await mkdtemp(join(tmpdir(), prefix))
  for (const [relative, content] of Object.entries(files)) {
    const absolute = join(workspace, ...relative.split('/'))
    await mkdir(join(absolute, '..'), { recursive: true })
    await writeFile(absolute, content, 'utf8')
  }
  return workspace
}

const trust = async (page: import('playwright').Page): Promise<void> => {
  await page.evaluate(async () => {
    await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
  })
  const bar = page.locator('.trust-bar-state')
  await expect(bar).toBeEnabled({ timeout: 15_000 })
  if ((await bar.getAttribute('data-trust')) !== 'trusted') await bar.click()
  await expect(bar).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
}

const openBuildTab = async (page: import('playwright').Page, workspace: string): Promise<void> => {
  await enterCode(page)
  await openFolder(page, workspace)
  await page.locator('.code-bottom-tab', { hasText: 'Build' }).click()
  await expect(page.locator('.code-build')).toBeVisible({ timeout: 20_000 })
}

test('builds dependencies first and shows real per-project output and state', async () => {
  test.setTimeout(240_000)
  const workspace = await workspaceWith({
    'packages/core/package.json': JSON.stringify({ name: '@acme/core', version: '1.0.0', scripts: { build: 'node build.js' } }),
    'packages/core/build.js': "require('node:fs').mkdirSync('dist', { recursive: true }); require('node:fs').writeFileSync('built.txt', 'CORE_OK'); require('node:fs').writeFileSync('dist/core-artifact.js', 'CORE'); console.log('core build ran')",
    'packages/app/package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', dependencies: { '@acme/core': '1.0.0' }, scripts: { build: 'node build.js' } }),
    'packages/app/build.js': [
      "const fs = require('node:fs')",
      "if (!fs.existsSync('../core/built.txt')) { console.error('CORE ARTIFACT MISSING'); process.exit(2) }",
      "fs.writeFileSync('built.txt', 'APP_OK')",
      "console.log('app build ran after core')",
      ''
    ].join('\n')
  }, 'sxclaw-build-e2e-')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await trust(page)
    await openBuildTab(page, workspace)

    await page.getByRole('button', { name: 'Build all', exact: true }).click()
    const panel = page.locator('.code-build')
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state', 'passed', { timeout: 120_000 })

    const cardAt = (root: string) =>
      panel.locator('.code-build-node', { has: page.locator('.code-build-root', { hasText: new RegExp(`^${root.replace('/', '\/')}$`, 'u') }) })
    const coreNode = cardAt('packages/core')
    const appNode = cardAt('packages/app')
    await expect(coreNode).toHaveAttribute('data-state', 'passed')
    await expect(appNode).toHaveAttribute('data-state', 'passed')
    // The artifact proves the order was real: app only builds after core wrote its file.
    expect(existsSync(join(workspace, 'packages', 'core', 'built.txt'))).toBe(true)
    expect(existsSync(join(workspace, 'packages', 'app', 'built.txt'))).toBe(true)

    // Captured stdout is available per node.
    await coreNode.getByRole('button', { name: 'Output', exact: true }).click()
    await expect(coreNode.locator('.code-build-output')).toContainText('core build ran')
    await appNode.getByRole('button', { name: 'Output', exact: true }).click()
    await expect(appNode.locator('.code-build-output')).toContainText('app build ran after core')

    // Artifact discovery uses declared roots only and reports the real file.
    await panel.getByRole('button', { name: 'Find artifacts', exact: true }).click()
    const artifactRoot = panel.locator('.code-build-artifact-list > li', { hasText: 'core' }).locator('.code-build-artifact-root', { hasText: 'dist' })
    await expect(artifactRoot).toHaveAttribute('data-state', 'discovered', { timeout: 20_000 })
    await expect(artifactRoot).toContainText('packages/core/dist/core-artifact.js')

    // Build history contains the completed run.
    await expect(panel.locator('.code-build-history')).toContainText('passed')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('refuses a dependency cycle and runs nothing instead of inventing an order', async () => {
  test.setTimeout(180_000)
  const workspace = await workspaceWith({
    'packages/x/package.json': JSON.stringify({ name: 'pkg-x', version: '1.0.0', dependencies: { 'pkg-y': '1.0.0' }, scripts: { build: "node -e \"require('fs').writeFileSync('ran.txt','X')\"" } }),
    'packages/y/package.json': JSON.stringify({ name: 'pkg-y', version: '1.0.0', dependencies: { 'pkg-x': '1.0.0' }, scripts: { build: "node -e \"require('fs').writeFileSync('ran.txt','Y')\"" } })
  }, 'sxclaw-build-cycle-')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await trust(page)
    await openBuildTab(page, workspace)
    await page.getByRole('button', { name: 'Build all', exact: true }).click()
    const panel = page.locator('.code-build')
    await expect(panel.locator('.code-build-error')).toContainText('Dependency cycle', { timeout: 60_000 })
    await expect(panel.locator('.code-build-node[data-state="blocked"]')).toHaveCount(2)
    // Nothing was executed: neither project wrote its marker file.
    expect(existsSync(join(workspace, 'packages', 'x', 'ran.txt'))).toBe(false)
    expect(existsSync(join(workspace, 'packages', 'y', 'ran.txt'))).toBe(false)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('repairs a missing declared package and repeats the failed build', async () => {
  test.setTimeout(180_000)
  const workspace = await workspaceWith({
    'package.json': JSON.stringify({name:'repair-project', version:'1.0.0', private:true, dependencies:{'qualification-lib':'file:vendor'},scripts:{build:'node build.cjs'}}),
    'vendor/package.json': JSON.stringify({name:'qualification-lib', version:'1.0.0', main:'index.cjs'}),
    'vendor/index.cjs': "module.exports = 'verified local package'",
    'build.cjs': "require('node:fs').writeFileSync('result.txt', require('qualification-lib'))"
  }, 'sxclaw-repair-')
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  try {
    const { page } = running
    await enterApp(page); await trust(page); await openBuildTab(page, workspace)
    const panel = page.locator('.code-build')
    await panel.getByRole('button',{name:'Build all',exact:true}).click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','failed',{timeout:90000})
    await panel.getByRole('button',{name:'Fix setup & retry'}).click()
    await panel.getByRole('button',{name:/Run npm .* and retry/}).click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','passed',{timeout:90000})
    expect(await readFile(join(workspace,'result.txt'),'utf8')).toBe('verified local package')
  } finally { await closeApp(running); await rm(workspace,{recursive:true,force:true}) }
})

test('installs the project SDK and repairs a missing NuGet assets file in a C# build', async () => {
  test.skip(process.env.SXCLAW_TEST_DOTNET_REPAIR !== '1','Downloads the pinned .NET SDK for this isolated workspace')
  test.setTimeout(720_000)
  const workspace = await workspaceWith({
    'App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>',
    'Program.cs': 'System.Console.WriteLine("SXCLAW repair verified");',
    'NuGet.Config': '<configuration><packageSources><clear/></packageSources></configuration>'
  }, 'sxclaw-csharp-repair-')
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  try {
    const {page}=running
    await enterApp(page); await trust(page); await openBuildTab(page,workspace)
    const sdk = await page.evaluate(async path=>{
      const api=window.desktopApi.projectSetup
      let result=await api.plan({workspacePath:path})
      if (!result.ok) throw Error(result.error.message)
      const sdk=result.data.entries.find(entry=>entry.language==='dotnet' && entry.action!=='manual')
      if (!sdk) throw Error('No compatible SDK plan for C# project')
      if (sdk.state==='ready') return sdk.label
      result=await api.approve({planId:result.data.id,approved:true,entryIds:[sdk.id],acceptedLicenseIds:sdk.licenses.map(license=>license.id)})
      while(result.ok && result.data.state==='running'){
        await new Promise(resolve=>setTimeout(resolve,750))
        result=await api.status({planId:result.data.id})
      }
      if (!result.ok) throw Error(result.error.message)
      const ready=result.data.entries.find(entry=>entry.id===sdk.id)
      if (ready?.state!=='ready') throw Error(ready?.message ?? 'SDK setup failed')
      return ready.label
    },workspace)
    expect(sdk).toMatch(/NET/i)
    const panel=page.locator('.code-build')
    await panel.getByRole('button',{name:'Build all',exact:true}).click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','failed',{timeout:80000})
    await panel.getByRole('button',{name:'Fix setup & retry'}).click()
    await panel.getByRole('button',{name:'Run dotnet restore and retry'}).click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','passed',{timeout:100000})
    expect(existsSync(join(workspace,'bin','Debug','net8.0','App.dll'))).toBe(true)
    const execution = await page.evaluate(async () => {
      const api = window.desktopApi.codetasks
      const result = await api.run({taskId:'dotnet:run'})
      if (!result.ok) throw Error(result.error.message)
      for (let attempt=0; attempt<120; attempt++) {
        const state = await api.getState()
        if (!state.ok) throw Error(state.error.message)
        const run = state.data.runs.find(item=>item.id===result.data.id)
        if (run && !['queued','running'].includes(run.state)) return {state:run.state,code:run.exitCode}
        await new Promise(resolve=>setTimeout(resolve,500))
      }
      throw Error('C# process did not exit')
    })
    expect(execution).toEqual({state:'passed',code:0})

  } finally {await closeApp(running);await rm(workspace,{recursive:true,force:true,maxRetries:3})}
})

test('detects native MSBuild, compiles a C++ desktop project and runs its executable', async () => {
  test.skip(process.env.SXCLAW_TEST_MSBUILD_REPAIR !== '1','Requires Visual Studio C++ Build Tools')
  test.setTimeout(180_000)
  const workspace=await workspaceWith({
    'Sample.vcxproj': '<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">' +
      '<ItemGroup Label="ProjectConfigurations"><ProjectConfiguration Include="Debug|Win32"><Configuration>Debug</Configuration><Platform>Win32</Platform></ProjectConfiguration></ItemGroup>' +
      '<PropertyGroup Label="Globals"><ProjectGuid>{65441370-9DA3-493F-839F-D650B34D53A8}</ProjectGuid><WindowsTargetPlatformVersion>10.0</WindowsTargetPlatformVersion></PropertyGroup>' +
      '<Import Project="$(VCTargetsPath)\\Microsoft.Cpp.Default.props"/><PropertyGroup Label="Configuration"><ConfigurationType>Application</ConfigurationType><PlatformToolset>v143</PlatformToolset></PropertyGroup>' +
      '<Import Project="$(VCTargetsPath)\\Microsoft.Cpp.props"/><ItemGroup><ClCompile Include="main.cpp"/></ItemGroup><Import Project="$(VCTargetsPath)\\Microsoft.Cpp.targets"/></Project>',
    'main.cpp':'#include <cstdio>\nint main(){ std::puts("native project ready"); return 0; }'
  },'sxclaw-native-project-')
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  try {
    await enterApp(running.page); await trust(running.page); await openBuildTab(running.page,workspace)
    const result=await running.page.evaluate(async()=>{
      const api=window.desktopApi.codetasks
      const list=await api.detect()
      if(!list.ok) throw Error(list.error.message)
      const build=list.data.tasks.find(task=>task.id.startsWith('msbuild:') && task.id.endsWith(':Debug'))
      const launch=list.data.tasks.find(task=>task.id.startsWith('msbuild:run:'))
      if(!build || !launch) throw Error('C++ project build or run task unavailable')
      for(const task of [build,launch]){
        const result=await api.run({taskId:task.id})
        if(!result.ok) throw Error(result.error.message)
        let run=result.data
        for(let i=0;i<160 && ['running','queued'].includes(run.state);i++){
          await new Promise(resolve=>setTimeout(resolve,500))
          const snapshot=await api.getState()
          if(!snapshot.ok) throw Error(snapshot.error.message)
          run=snapshot.data.runs.find(item=>item.id===run.id) ?? run
          if(run.state==='failed') throw Error(task.label+' '+JSON.stringify(snapshot.data.diagnostics))
        }
        if(run.state!=='passed') throw Error(task.label+' '+run.state)
      }
      return true
    })
    expect(result).toBe(true)
  } finally {await closeApp(running);await rm(workspace,{recursive:true,force:true,maxRetries:3})}
})


test('shows the remedy beside a failed build and lets the corrected project rebuild', async () => {
  const workspace = await workspaceWith({
    'package.json': JSON.stringify({name:'repair-example',private:true,scripts:{build:'node build.cjs'}}),
    'build.cjs': "console.error('error LNK1168: cannot open demo.exe for writing'); process.exit(1)"
  }, 'sxclaw-failure-advice-')
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  try {
    await enterApp(running.page)
    await trust(running.page)
    await openBuildTab(running.page,workspace)
    const panel = running.page.locator('.code-build')
    const build = panel.getByRole('button',{name:'Build all',exact:true})
    await build.click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','failed',{timeout:60000})
    await expect(panel.locator('.project-repair')).toContainText('process holding the output file')
    await writeFile(join(workspace,'build.cjs'),"require('node:fs').writeFileSync('result.txt','completed')")
    await build.click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state','passed',{timeout:60000})
    expect(await readFile(join(workspace,'result.txt'),'utf8')).toBe('completed')
  } finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:3})
  }
})

test('Cancel build stops an active npm build and resets the controls', async () => {
  const workspace = await workspaceWith({
    'package.json': JSON.stringify({ name: 'long-build', version: '1.0.0', scripts: { build: 'node build.js' } }),
    'build.js': "require('node:fs').writeFileSync('started.txt', String(process.pid)); setTimeout(() => {}, 90000)"
  }, 'sxclaw-cancel-e2e-')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await trust(page)
    await openBuildTab(page, workspace)
    const panel = page.locator('.code-build')
    const start = panel.getByRole('button', { name: 'Build all', exact: true })
    const cancel = panel.getByRole('button', { name: 'Cancel build', exact: true })
    await expect(cancel).toBeDisabled()
    await start.click()
    const marker = join(workspace, 'started.txt')
    await expect.poll(() => existsSync(marker), { timeout: 30000 }).toBe(true)
    const pid = Number(await readFile(marker, 'utf8'))
    expect(pid).toBeGreaterThan(0)
    await cancel.click()
    await expect(panel.locator('.code-build-summary')).toHaveAttribute('data-state', 'cancelled')
    await expect(cancel).toBeDisabled()
    await expect(start).toBeEnabled()
    await expect.poll(() => {
      try { process.kill(pid, 0); return 'running' }
      catch (err) { return (err as NodeJS.ErrnoException).code }
    }).toBe('ESRCH')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
