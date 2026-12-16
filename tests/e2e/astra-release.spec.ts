import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'

const run = promisify(execFile)
test('offline NuGet lock validation, version change, rollback and Release publication', async ({}, info) => {
  test.skip(process.platform !== 'win32' || !process.env.SXCLAW_COMPARE_DOTNET, 'Requires the Windows .NET 10 targeting pack')
  const base = await mkdtemp(info.outputPath('release '))
  const root = join(base, 'Invoice Desk')
  const pkg = join(base, 'Charges')
  const feed = join(base, 'feed')
  const config = { windowsHide:true, timeout:90_000 }
  try {
    for (const folder of [root, pkg, feed]) await mkdir(folder)
    await writeFile(join(base, 'NuGet.Config'), '<configuration><packageSources><clear/><add key="local" value="./feed"/></packageSources></configuration>')
    const sdk = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><NuGetAudit>false</NuGetAudit>'
    const name = 'Astra.Charges.' + Date.now()
    await writeFile(join(pkg, 'Charges.csproj'), sdk + '<PackageId>' + name + '</PackageId></PropertyGroup></Project>')
    for (const version of [1, 2]) {
      await writeFile(join(pkg, 'Charge.cs'), 'public static class Charge { public static int Total => ' + version * 35 + '; }')
      await run(process.env.SXCLAW_COMPARE_DOTNET!, ['pack', '-o', feed, '-p:Version=' + version + '.0.0'], {...config,cwd:pkg})
    }
    const project = join(root, 'Invoice.csproj')
    const setVersion = (n: number) => writeFile(project, sdk +
      '<OutputType>Exe</OutputType><RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>' +
      '<RestorePackagesPath>../isolated-cache</RestorePackagesPath></PropertyGroup>' +
      '<ItemGroup><PackageReference Include="' + name + '" Version="[' + n + '.0.0]"/></ItemGroup></Project>')
    await setVersion(1)
    await writeFile(join(root, 'Program.cs'), 'System.Console.WriteLine(Charge.Total);')
    const app = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
    const {page} = app
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page,root)
      const trust = page.locator('.trust-bar-state')
      const denied = async (prefix:string) => page.evaluate(async prefix => {
        const api = window.desktopApi.codetasks
        const catalog = await api.detect()
        if (!catalog.ok) throw Error(catalog.error.message)
        const task = catalog.data.tasks.find(t => t.id.startsWith(prefix))
        if (!task) throw Error('Expected a task for ' + prefix)
        const result = await api.run({taskId:task.id, allowNetwork:false})
        if (result.ok) throw Error('Task ran before approval')
        return result.error
      }, prefix)
      await expect(trust).not.toHaveAttribute('data-trust','trusted')
      expect(await denied('dotnet:publish:')).toMatchObject({code:'E-TASK-UNTRUSTED-WORKSPACE'})
      await trust.click()
      await expect(trust).toHaveAttribute('data-trust','trusted')
      expect(await denied('nuget:restore:')).toMatchObject({code:'E-TASK-NETWORK-CONSENT'})
      expect(await readdir(root)).not.toContain('bin')
      expect(await readdir(root)).not.toContain('obj')
      const task = async (prefix: string, expected = 'passed') => {
        const result = await page.evaluate(async prefix => {
          const api = window.desktopApi.codetasks
          const catalog = await api.detect()
          if (!catalog.ok) throw Error(catalog.error.message)
          const chosen = catalog.data.tasks.filter(t => t.id.startsWith(prefix))
          if (chosen.length !== 1) throw Error('Expected exactly one task for ' + prefix)
          const t = chosen[0]!
          if (prefix === 'dotnet:publish:' && !t.argv.includes('--no-restore')) throw Error('Unexpected implicit restore')
          return api.run({ taskId:t.id, allowNetwork:t.network === true })
        },prefix)
        if (!result.ok) throw Error(result.error.message)
        const {id, taskId} = result.data
        await expect.poll(async () => {
          const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
          if (!state.ok) throw Error(state.error.message)
          const status = state.data.runs.find(t => t.id === id)?.state
          if (status === 'failed' && expected === 'passed') throw Error(JSON.stringify(state.data.diagnostics))
          return status
        }, {timeout:90_000}).toBe(expected)
        const after = await page.evaluate(() => window.desktopApi.codetasks.getState())
        if (!after.ok) throw Error(after.error.message)
        return after.data.diagnostics.filter(issue => issue.taskId === taskId)
      }
      const output = join(root, 'bin/SXCLAW-Publish')
      const published = new Map<string,string>()
      const publish = async (total: string) => {
        await task('dotnet:publish:')
        const next = (await readdir(output)).filter(name => !published.has(name))
        expect(next).toHaveLength(1)
        published.set(next[0]!, total)
        const exe = join(output, next[0]!, 'Invoice.exe')
        const hash = async (path: string) => createHash('sha256').update(await readFile(path)).digest('hex')
        expect(await hash(join(exe,'../Charges.dll'))).toBe(
          await hash(join(base,'isolated-cache',name.toLowerCase(),total === '35' ? '1.0.0' : '2.0.0','lib/net10.0/Charges.dll')))
        const result = await run(exe, [], {...config, cwd:root})
        expect(result.stdout.trim()).toBe(total)
        console.log('Published Invoice.exe returned',total)
      }
      const lock = join(root, 'packages.lock.json')
      await task('nuget:restore:')
      const original = await readFile(lock,'utf8')
      await task('nuget:locked:')
      await publish('35')
      await setVersion(2)
      const errors = await task('nuget:locked:', 'failed')
      expect(errors).toContainEqual(expect.objectContaining({
        path:'Invoice.csproj', severity:'error', message:expect.stringMatching(/NU1004: .*packages\.lock\.json/u)
      }))
      expect(await readFile(lock,'utf8')).toBe(original)
      await task('nuget:restore:')
      expect(await task('nuget:locked:')).toEqual([])
      await publish('70')
      await setVersion(1)
      await writeFile(lock,original)
      await task('nuget:locked:')
      await publish('35')
      for (const [folder, total] of published) {
        const result = await run(join(output,folder,'Invoice.exe'),[],{...config,cwd:root})
        expect(result.stdout.trim()).toBe(total)
      }
    } finally { await closeApp(app) }
  } finally { await rm(base,{recursive:true,force:true,maxRetries:15,retryDelay:200}) }
})
