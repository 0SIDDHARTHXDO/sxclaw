import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const lib = 'source/logic/pricing'
const app = 'source/tools/invoice'
const libId = '{88B32B81-889D-40AB-914D-478D59140ED2}'
const appId = '{3AD15B16-B747-45E3-8105-2D566AB1673F}'

function project(library: boolean) {
  const ref = library ? '' :
    '<ProjectReference Include="..\\..\\logic\\pricing\\Pricing.vcxproj"><Project>' + libId + '</Project></ProjectReference>'
  return [
    '<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">',
    '<ItemGroup Label="ProjectConfigurations"><ProjectConfiguration Include="Debug|Win32">',
    '<Configuration>Debug</Configuration><Platform>Win32</Platform></ProjectConfiguration></ItemGroup>',
    '<PropertyGroup Label="Globals"><ProjectGuid>' + (library ? libId : appId) + '</ProjectGuid>',
    '<WindowsTargetPlatformVersion>10.0</WindowsTargetPlatformVersion></PropertyGroup>',
    '<Import Project="$(VCTargetsPath)\\Microsoft.Cpp.Default.props"/>',
    '<PropertyGroup Label="Configuration"><ConfigurationType>' + (library ? 'StaticLibrary' : 'Application') + '</ConfigurationType>',
    '<PlatformToolset>v143</PlatformToolset></PropertyGroup>',
    '<Import Project="$(VCTargetsPath)\\Microsoft.Cpp.props"/>',
    '<PropertyGroup><OutDir>$(ProjectDir)bin\\</OutDir><IntDir>$(ProjectDir)obj\\</IntDir></PropertyGroup>',
    '<ItemGroup><ClCompile Include="' + (library ? 'price.cpp' : 'main.cpp') + '"/>' + ref + '</ItemGroup>',
    '<Import Project="$(VCTargetsPath)\\Microsoft.Cpp.targets"/></Project>'
  ].join('\n')
}

test('nested native solution builds its library, navigates a compiler error and reruns the repaired EXE', async ({}, info) => {
  test.skip(process.env.SXCLAW_TEST_MSBUILD_REPAIR !== '1', 'Requires Windows Build Tools with v143 and Windows SDK')
  test.setTimeout(360_000)
  // MSB8029: the MSVC tracker ignores static library inputs under %TEMP%.
  const root = await mkdtemp(info.outputPath('astra invoice '))
  const price = join(root, lib, 'price.cpp')
  const receipt = join(root, app, 'invoice.txt')
  await mkdir(join(root, lib), {recursive:true})
  await mkdir(join(root, app), {recursive:true})
  await writeFile(join(root, 'Billing.slnx'), '<Solution><Project Path="' + lib + '/Pricing.vcxproj"/><Project Path="' + app + '/Invoice.vcxproj"/></Solution>')
  await writeFile(join(root, app, 'Invoice.vcxproj'), project(false))
  await writeFile(join(root, lib, 'Pricing.vcxproj'), project(true))
  await writeFile(price, 'int price(int qty) { return 125 * qty; }')
  await writeFile(join(root, app, 'main.cpp'), [
    '#include <fstream>',
    'int price(int);',
    'int main(){ std::ofstream out("invoice.txt"); out << price(80); return out ? 0 : 1; }'
  ].join('\n'))
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const catalog = await page.evaluate(() => window.desktopApi.codetasks.detect())
    if (!catalog.ok) throw Error(catalog.error.message)
    const launches = catalog.data.tasks.filter(t => t.id.startsWith('msbuild:run:'))
    expect(launches).toHaveLength(1)
    const launch = launches[0]!
    expect(launch.cwd).toBe(app)
    expect(launch.solutionPaths).toEqual(['Billing.slnx'])
    const build = launch.id.replace('msbuild:run:', 'msbuild:') + ':Debug'
    async function run(taskId: string, expected = 'passed') {
      const started = await page.evaluate(taskId => window.desktopApi.codetasks.run({taskId}), taskId)
      if (!started.ok) throw Error(started.error.message)
      const id = started.data.id
      await expect.poll(async () => {
        const snapshot = await page.evaluate(() => window.desktopApi.codetasks.getState())
        if (!snapshot.ok) throw Error(snapshot.error.message)
        const run = snapshot.data.runs.find(r => r.id === id)
        if (run?.state === 'failed' && expected === 'passed') throw Error(JSON.stringify(snapshot.data.diagnostics))
        return run?.state
      }, {timeout:90_000}).toBe(expected)
      const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
      if (!state.ok) throw Error(state.error.message)
      return state.data.diagnostics.filter(d => d.taskId === taskId)
    }
    await page.locator('.code-tree').getByText('Billing.slnx', {exact:true}).click()
    await page.getByRole('button', {name:'Run project', exact:true}).click()
    await expect.poll(() => readFile(receipt, 'utf8').catch(() => ''), {timeout:60_000}).toBe('10000')
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
      if (!state.ok) throw Error(state.error.message)
      return state.data.runs.find(r => r.taskId === launch.id)?.state
    }).toBe('passed')
    const object = join(root, app, 'obj/main.obj')
    const initial = (await stat(object)).mtimeMs
    await writeFile(price, 'int price(int qty) {\n  return missing_rate * qty;\n}')
    const problems = await run(build, 'failed')
    console.log('Expected compiler feedback', problems)
    expect(problems).toContainEqual(expect.objectContaining({
      path:lib + '/price.cpp', line:2, severity:'error', message:expect.stringContaining('C2065')
    }))
    await page.getByRole('tab', {name:'Problems', exact:true}).click()
    const diagnostic = page.locator('.code-problems-open').filter({hasText:'C2065'}).first()
    await expect(diagnostic).toContainText('price.cpp')
    await diagnostic.click()
    await expect(page.locator('.code-monaco-host .view-lines').first()).toContainText('missing_rate')
    await writeFile(price, 'int price(int qty) { return 135 * qty; }')
    expect((await run(build)).filter(d => d.severity === 'error')).toEqual([])
    await run(launch.id)
    expect(await readFile(receipt,'utf8')).toBe('10800')
    expect((await stat(object)).mtimeMs).toBe(initial)
    console.log('Verified 10000 -> C2065 -> 10800. Unchanged application object reused.')
  } finally {
    await closeApp(running)
    await rm(root, {recursive:true,force:true,maxRetries:15,retryDelay:200})
  }
})
