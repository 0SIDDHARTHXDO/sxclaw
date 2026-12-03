import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { launchApp, enterApp, enterCode, openFolder, closeApp } from './harness'

const cmake = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
test('R-WIN: two native project windows keep toolchain selections and project actions isolated', async () => {
  test.setTimeout(120000)
  const a = await mkdtemp(join(tmpdir(), 'sxclaw-r-window-a-'))
  const b = await mkdtemp(join(tmpdir(), 'sxclaw-r-window-b-'))
  await writeFile(join(a, 'a.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>')
  await writeFile(join(b, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(B)\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: a, OPENASSIST_E2E_TOOLCHAIN_PATH: cmake } })
  try {
    await enterApp(running.page); await enterCode(running.page); await openFolder(running.page, a)
    const state = await running.page.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(state.ok && state.data.workspace).toBe(a)
    const bad = await running.page.evaluate(async () => {
      try { return await window.desktopApi.env.resetToolchain({ role: 'dotnet', scope: 'workspace', workspaceRoot: 'C:/other' } as never) }
      catch { return 'rejected' }
    })
    expect(bad).toBe('rejected')
    const models = await running.page.evaluate(() => window.desktopApi.env.developmentModels())
    expect(models.ok && models.data.map((m) => m.kind)).toEqual(['dotnet'])
    if (existsSync(cmake)) {
      const selected = await running.page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'cmake', scope: 'workspace' }))
      expect(selected.ok).toBe(true)
    }
    const opened = running.app.waitForEvent('window')
    await running.page.evaluate((path) => window.desktopApi.window.openNew({ path }), b)
    const second = await opened
    await second.waitForLoadState('domcontentloaded')
    if (!await second.locator('.app-shell').isVisible()) await enterApp(second)
    await enterCode(second)
    const secondState = await second.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(secondState.ok && secondState.data.workspace).toBe(b)
    expect(secondState.ok && secondState.data.entries.find((row) => row.role === 'cmake')?.source).toBe('auto')
    const secondModels = await second.evaluate(() => window.desktopApi.env.developmentModels())
    expect(secondModels.ok && secondModels.data.map((m) => m.kind)).toEqual(['cmake'])
    const foreign = await second.evaluate(() => window.desktopApi.env.developmentAction({ kind: 'dotnet', project: 'a.csproj', action: 'build', configuration: 'Debug' }))
    expect(foreign.ok).toBe(false)
    if (existsSync(cmake)) {
      const stillA = await running.page.evaluate(() => window.desktopApi.env.toolchainSelections())
      expect(stillA.ok && stillA.data.entries.find((row) => row.role === 'cmake')?.source).toBe('workspace')
    }
  } finally { await closeApp(running); await rm(a, { recursive: true, force: true, maxRetries: 10 }); await rm(b, { recursive: true, force: true, maxRetries: 10 }) }
})
