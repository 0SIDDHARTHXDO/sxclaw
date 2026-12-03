/**
 * Languages & Toolchains panel E2E — real detection from real manifests.
 */

import { expect, test } from 'playwright/test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('detects the project type and shows probe-backed toolchain state', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-languages-'))
  await writeFile(
    join(workspace, 'package.json'),
    JSON.stringify({ name: 'lang-fixture', version: '1.0.0', private: true }, null, 2),
    'utf8'
  )
  await writeFile(join(workspace, 'index.js'), 'console.log(42)\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    await enterCode(page)
    await openFolder(page, workspace)

    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-languages')).toBeVisible()
    // The detected card names the real project type and manifest.
    const card = page.locator('.code-language-card', { hasText: 'Node.js' })
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(card).toContainText('package.json')
    await expect(card.locator('.code-cap', { hasText: 'Build' })).toBeVisible()
    // A toolchain row exists for Node — its state is whatever the probe actually said.
    await expect(page.locator('.code-languages-tool-list li')).not.toHaveCount(0)
    await expect(page.locator('.code-languages-tool-list')).toContainText('Node')
    // Readiness is a separate, per-language projection of the real probes.
    const readiness = page.locator('.code-readiness-card[data-kind="node"]')
    await expect(readiness).toBeVisible({ timeout: 20_000 })
    await expect(readiness).toContainText('Node.js')
    await expect(readiness.locator('.code-readiness-component-name').first()).toHaveText('Node.js')
    await expect(readiness).toHaveAttribute('data-level', /ready|partial/u)
    // SDK manager honesty: with no signed catalog configured there are NO install
    // buttons, and the card says exactly why (the verified pipeline stays dormant).
    await expect(page.getByText(/No signed catalog configured/)).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.code-sdk-install')).toHaveCount(0)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test("shows the workspace project graph and a project's declared dependency", async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-graph-e2e-'))
  await mkdir(join(workspace, 'packages', 'core', 'src'), { recursive: true })
  await mkdir(join(workspace, 'packages', 'app', 'src'), { recursive: true })
  await writeFile(join(workspace, 'packages', 'core', 'package.json'), JSON.stringify({ name: '@acme/core', version: '1.0.0' }), 'utf8')
  await writeFile(join(workspace, 'packages', 'core', 'src', 'index.js'), 'export const core = 1\n', 'utf8')
  await writeFile(
    join(workspace, 'packages', 'app', 'package.json'),
    JSON.stringify({ name: '@acme/app', version: '1.0.0', dependencies: { '@acme/core': '1.0.0' }, scripts: { start: 'node src/index.js' } }),
    'utf8'
  )
  await writeFile(join(workspace, 'packages', 'app', 'src', 'index.js'), 'console.log("app")\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-languages')).toBeVisible()

    await expect(page.locator('.code-graph')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.code-graph-stat')).toContainText('2 projects')
    await expect(page.locator('.code-graph-stat')).toContainText('1 references')
    await expect(page.locator('.code-graph-warning')).toHaveCount(0)

    const cardAt = (root: string) =>
      page.locator('.code-language-card', { has: page.locator('.code-language-root', { hasText: new RegExp(`^${root.replace(/\//gu, '\/')}$`, 'u') }) })
    const appCard = cardAt('packages/app')
    await expect(appCard).toContainText('Depends on')
    await expect(appCard).toContainText('packages/core')
    await expect(appCard.locator('.code-graph-chip')).toHaveText('Startup')
    // The library has no declared dependency of its own.
    await expect(cardAt('packages/core').locator('.code-graph-refs')).toHaveCount(0)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('C# readiness distinguishes a .NET runtime from an SDK and names the missing debugger', async () => {
  test.setTimeout(150_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-csharp-readiness-'))
  await writeFile(join(workspace, 'app.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>\n', 'utf8')
  await writeFile(join(workspace, 'Program.cs'), 'internal static class Program { private static void Main() { } }\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.locator('.code-languages')).toBeVisible()
    const card = page.locator('.code-readiness-card[data-kind="csharp"]')
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card).toContainText('.NET SDK')
    await expect(card).toContainText('NetCoreDbg debugger')

    const status = await page.evaluate(async () => {
      const result = await window.desktopApi.dap.dotnetStatus()
      return result.ok ? { sdk: result.data.sdkVersions, runtimes: result.data.runtimes.length, adapter: result.data.adapterAvailable } : null
    })
    expect(status).not.toBeNull()
    if (status !== null && status.sdk.length === 0) {
      // A runtime is not an SDK: the card must not claim ready.
      await expect(card).toHaveAttribute('data-level', status.runtimes > 0 ? 'partial' : 'blocked')
      await expect(card.locator('li[data-state="missing"], li[data-state="partial"]').first()).toBeVisible()
    }
    if (status !== null && !status.adapter) {
      await expect(card).toContainText('Missing')
    }
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('shows the honest empty state for a folder with no project markers', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-languages-empty-'))
  await writeFile(join(workspace, 'README.md'), '# notes only\n', 'utf8')

  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await expect(page.getByText('No project detected', { exact: true })).toBeVisible({ timeout: 15_000 })
    expect(await readFile(join(workspace, 'README.md'), 'utf8')).toContain('notes')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
