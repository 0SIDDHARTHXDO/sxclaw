/**
 * Session W — real .NET readiness, global.json resolution, project metadata and
 * safe blocked execution. This host has a .NET runtime but no SDK, so the test
 * asserts ready-vs-blocked truthfully and never expects compilation.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const csproj = (body: string): string => `<Project Sdk="Microsoft.NET.Sdk">${body}</Project>\n`

async function project(root: string, sdkVersion: string): Promise<void> {
  await mkdir(join(root, 'src', 'App'), { recursive: true })
  await mkdir(join(root, 'tests', 'Tests'), { recursive: true })
  await writeFile(join(root, 'global.json'), JSON.stringify({ sdk: { version: sdkVersion, rollForward: 'latestFeature' } }))
  await writeFile(join(root, 'Workspace.sln'), [
    'Microsoft Visual Studio Solution File, Format Version 12.00',
    'Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "App", "src/App/App.csproj", "{00000000-0000-0000-0000-000000000001}"',
    'EndProject',
    'Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Tests", "tests/Tests/Tests.csproj", "{00000000-0000-0000-0000-000000000002}"',
    'EndProject',
    'Global',
    'EndGlobal',
    ''
  ].join('\n'))
  await writeFile(join(root, 'src', 'App', 'App.csproj'), csproj('<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net9.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Example.Core" Version="1.2.3"/><ProjectReference Include="../../tests/Tests/Tests.csproj"/></ItemGroup>'))
  await writeFile(join(root, 'src', 'App', 'Program.cs'), 'internal static class Program { private static void Main() { } }\n')
  await writeFile(join(root, 'tests', 'Tests', 'Tests.csproj'), csproj('<PropertyGroup><TargetFramework>net9.0</TargetFramework><IsTestProject>true</IsTestProject></PropertyGroup><ItemGroup><PackageReference Include="xunit" Version="2.9.2"/></ItemGroup>'))
  await writeFile(join(root, 'tests', 'Tests', 'Tests.cs'), 'public class Tests { }\n')
}

async function status(page: Page): Promise<{
  sdkState: string
  requested: string | null
  selected: string | null
  globalJson: string | null
  buildReady: boolean
  projects: { path: string; sdkState: string; buildReady: boolean; requestedSdkVersion: string | null; globalJsonPath: string | null }[]
} | null> {
  return await page.evaluate(async () => {
    const result = await window.desktopApi.dap.dotnetStatus()
    if (!result.ok) return null
    return {
      sdkState: result.data.sdkState,
      requested: result.data.requestedSdkVersion,
      selected: result.data.selectedSdkVersion,
      globalJson: result.data.globalJsonPath,
      buildReady: result.data.buildReady,
      projects: result.data.projects.map((project) => ({
        path: project.path,
        sdkState: project.sdkState,
        buildReady: project.buildReady,
        requestedSdkVersion: project.requestedSdkVersion,
        globalJsonPath: project.globalJsonPath
      }))
    }
  })
}

test('W-SDK/PROJ: runtime-only readiness, global.json, Solution Explorer metadata and refused build', async () => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-w-dotnet-ui-'))
  await project(root, '9.0.100')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page, app } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()

    const current = await status(page)
    expect(current).not.toBeNull()
    if (current === null) return
    expect(current.globalJson).toBe('global.json')
    expect(current.requested).toBe('9.0.100')
    const appProject = current.projects.find((project) => project.path === 'src/App/App.csproj')
    expect(appProject).toMatchObject({ globalJsonPath: 'global.json', requestedSdkVersion: '9.0.100', sdkState: current.sdkState })
    // This host may gain an SDK later; the assertion is truthful either way.
    expect(['runtime-only', 'sdk-ready']).toContain(current.sdkState)
    if (current.sdkState === 'runtime-only') {
      expect(current.buildReady).toBe(false)
      expect(appProject?.selectedSdkVersion ?? null).toBeNull()
    }

    const hierarchy = await page.evaluate(() => window.desktopApi.env.projectHierarchy())
    expect(hierarchy.ok).toBe(true)
    if (hierarchy.ok) {
      const solution = hierarchy.data[0]
      expect(solution?.projects.find((project) => project.path === 'src/App/App.csproj')).toMatchObject({
        id: 'Workspace.sln#src/App/App.csproj',
        projectSdk: 'Microsoft.NET.Sdk',
        packages: ['Example.Core 1.2.3']
      })
      expect(solution?.projects.find((project) => project.path === 'tests/Tests/Tests.csproj')?.testProject).toBe(true)
    }

    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    const projectTools = page.locator('.development-projects-disclosure')
    await projectTools.locator(':scope > summary').click()
    const appTools = page.locator('.development-project[data-kind="dotnet"][data-project="src/App/App.csproj"]')
    await expect(appTools).toBeVisible({ timeout: 20_000 })
    await expect(appTools).toContainText('global.json')
    await expect(appTools).toContainText('9.0.100')
    await expect(appTools.locator('.code-project-readiness')).toContainText(/runtime-only|SDK .* is selected|no SDK/iu, { timeout: 20_000 })
    const build = appTools.getByRole('button', { name: 'Build', exact: true })
    const run = appTools.getByRole('button', { name: 'Run', exact: true })
    const restore = appTools.getByRole('button', { name: /Restore packages/u })
    if (current.sdkState === 'runtime-only') {
      await expect(build).toBeDisabled()
      await expect(run).toBeEnabled() // runtime may be present; no compiled artifact is claimed by this state alone
      await expect(restore).toBeDisabled()
    }
    await appTools.locator('.code-project-readiness').scrollIntoViewIfNeeded()
    for (let index = 0; index < 12; index += 1) {
      const dismiss = page.locator('.code-notif-dismiss').first()
      if (await dismiss.count() === 0) break
      await dismiss.click().catch(() => undefined)
    }
    await mkdir(join(process.cwd(), 'docs/implementation/session-w-evidence'), { recursive: true })
    const readinessImage = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-w-evidence/dotnet-project-tools.png'), Buffer.from(readinessImage, 'base64'))

    const refused = await page.evaluate(() => window.desktopApi.env.developmentAction({ kind: 'dotnet', project: 'src/App/App.csproj', action: 'build', configuration: 'Debug' }))
    expect(refused.ok).toBe(false)
    if (!refused.ok && current.sdkState === 'runtime-only') expect(refused.error.code).toBe('E-DOTNET-SDK-STATE')
    const tasks = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok && tasks.data.runs.length).toBe(0)

    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    const tree = page.locator('.code-project-hierarchy')
    await expect(tree).toBeVisible({ timeout: 20_000 })
    await tree.locator(':scope > summary').click()
    await expect(tree).toContainText('Workspace')
    await expect(tree).toContainText('Package references (1)')
    const packageSummaries = tree.locator('summary', { hasText: 'Package references (1)' })
    await packageSummaries.first().click()
    await expect(tree).toContainText('Example.Core 1.2.3')
    await packageSummaries.nth(1).click()
    await expect(tree).toContainText('xunit 2.9.2')
    const testProjectHeader = tree.locator('summary', { hasText: 'Tests' }).first()
    await expect(testProjectHeader).toContainText('test', { timeout: 10_000 })
    await tree.evaluate((element) => { element.scrollTop = 0 })
    for (let index = 0; index < 12; index += 1) {
      const dismiss = page.locator('.code-notif-dismiss').first()
      if (await dismiss.count() === 0) break
      await dismiss.click().catch(() => undefined)
    }
    const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-w-evidence/dotnet-solution-explorer.png'), Buffer.from(image, 'base64'))
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('W-WIN: two windows resolve independent global.json SDK requests', async () => {
  test.setTimeout(120_000)
  const rootA = await mkdtemp(join(tmpdir(), 'sxclaw-w-dotnet-a-'))
  const rootB = await mkdtemp(join(tmpdir(), 'sxclaw-w-dotnet-b-'))
  await project(rootA, '9.0.100')
  await project(rootB, '8.0.400')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: rootA } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, rootA)
    const next = running.app.waitForEvent('window')
    await page.evaluate((path) => window.desktopApi.window.openNew({ path }), rootB)
    const pageB = await next
    await pageB.waitForLoadState('domcontentloaded')
    if (!await pageB.locator('.app-shell').isVisible()) await enterApp(pageB)
    await expect.poll(async () => (await status(page))?.requested).toBe('9.0.100')
    await expect.poll(async () => (await status(pageB))?.requested).toBe('8.0.400')
    const a = await status(page)
    const b = await status(pageB)
    expect(a?.globalJson).toBe('global.json')
    expect(b?.globalJson).toBe('global.json')
    expect(a?.requested).not.toBe(b?.requested)
  } finally {
    await closeApp(running)
    await rm(rootA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    await rm(rootB, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
