import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { test, expect } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('last build is withdrawn when a transitive .NET library changes', async () => {
  const sdk = process.env.SXCLAW_COMPARE_DOTNET
  test.skip(!sdk, 'Requires a .NET 10 SDK')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-linked-build-'))
  const app = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = app
  const run = promisify(execFile)
  const opts = { cwd: root, timeout: 100000, windowsHide: true, encoding: 'utf8' as const }
  const price = join(root, 'Prices', 'Price.cs')
  async function lastBuild() {
    return page.evaluate(async () => {
      const catalog = await window.desktopApi.codetasks.detect()
      if (!catalog.ok) throw Error(catalog.error.message)
      return catalog.data.tasks.filter(t => t.id.startsWith('dotnet:built:')).map(t => t.id)
    })
  }
  try {
    const names = ['Prices', 'Totals', 'Invoice']
    for (const [i, name] of names.entries()) {
      await mkdir(join(root, name))
      const dependency = names[i - 1]
      const link = i ? '<ItemGroup><ProjectReference Include="../' + dependency + '/' + dependency + '.csproj" /></ItemGroup>' : ''
      const output = name === 'Invoice' ? '<OutputType>Exe</OutputType>' : ''
      await writeFile(join(root, name, name + '.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>' +
        '<TargetFramework>net10.0</TargetFramework>' + output + '</PropertyGroup>' + link + '</Project>')
    }
    await writeFile(join(root, 'NuGet.Config'), '<configuration><packageSources><clear/></packageSources></configuration>')
    await writeFile(join(root, 'Suite.slnx'), '<Solution>' + names.map(n => '<Project Path="' + n + '/' + n + '.csproj"/>').join('') + '</Solution>')
    await writeFile(price, 'public static class Price { public const int Value = 24; }')
    await writeFile(join(root, 'Totals', 'Total.cs'), 'public static class Total { public const int Value = 42 * Price.Value; }')
    await writeFile(join(root, 'Invoice', 'Program.cs'), 'System.Console.WriteLine(Total.Value);')
    const dll = join(root, 'Invoice/bin/Debug/net10.0/Invoice.dll')
    await run(sdk!, ['build', 'Suite.slnx'], opts)
    expect((await run(sdk!, [dll], opts)).stdout.trim()).toBe('1008')
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    expect(await lastBuild()).toHaveLength(1)
    await writeFile(price, 'public static class Price { public const int Value = 25; }')
    expect(await lastBuild()).toEqual([])
    const id = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.run({ taskId: 'dotnet:build', allowNetwork: true })
      if (!result.ok) throw Error(result.error.message)
      return result.data.id
    })
    await expect.poll(() => page.evaluate(async id => {
      const state = await window.desktopApi.codetasks.getState()
      if (!state.ok) throw Error(state.error.message)
      const task = state.data.runs.find(row => row.id === id)
      if (task?.state === 'failed') throw Error('Solution rebuild failed')
      return task?.state
    }, id), { timeout: 120000 }).toBe('passed')
    expect(await lastBuild()).toHaveLength(1)
    expect((await run(sdk!, [dll], opts)).stdout.trim()).toBe('1050')
  } finally {
    await closeApp(app)
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  }
})
