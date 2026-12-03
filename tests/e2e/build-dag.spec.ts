/**
 * Build DAG E2E (PRD BLD-001..004 / UX-07) — real npm processes, real dependency order.
 *
 * Workspace: packages/core builds first; packages/app depends on it and its build fails if
 * core's artifact is missing. The panel must show the real per-node states and captured
 * output. A second workspace has a dependency cycle: Build all must refuse and run nothing.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
