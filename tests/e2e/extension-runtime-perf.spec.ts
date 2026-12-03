/**
 * Session J — real measurements for extension activation, webview startup, bounded
 * output memory and process cleanup. Numbers are written as evidence; only bounded
 * behaviour (truncation / process release) is asserted.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'

const fixture = (name: string): string => resolve(process.cwd(), 'tests', 'fixtures', name)
const evidenceDir = join(process.cwd(), '.utim_tmp', 'perf')

interface Metric { readonly type: string; readonly name: string | null; readonly serviceName: string | null; readonly pid: number; readonly workingSetKb: number }

const metricsOf = async (app: ElectronApplication): Promise<Metric[]> =>
  await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().map((metric) => ({
    type: metric.type,
    name: metric.name ?? null,
    serviceName: metric.serviceName ?? null,
    pid: metric.pid,
    workingSetKb: metric.memory.workingSetSize
  })))

const makeWorkspace = (): string => {
  const root = join(mkdtempSync(join(tmpdir(), 'sxclaw-ext-perf-')), 'perf-workspace')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'README.md'), 'perf-readme\n', 'utf8')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'perf-workspace', version: '1.0.0', private: true }), 'utf8')
  return root
}

const trust = async (page: Page): Promise<void> => {
  const bar = page.locator('.trust-bar-state')
  await expect(bar).toBeEnabled({ timeout: 15_000 })
  if ((await bar.getAttribute('data-trust')) !== 'trusted') await bar.click()
  await expect(bar).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
}

test('extension activation, webview startup, output bounds and process cleanup are measured', async () => {
  test.setTimeout(300_000)
  mkdirSync(evidenceDir, { recursive: true })
  const project = makeWorkspace()
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ext-perf-vsix-'))
  const toolsVsix = buildFixtureVsixFrom(fixture('vsix-developer-tools'), join(parent, 'tools.vsix'))
  const webviewVsix = buildFixtureVsixFrom(fixture('vsix-webview'), join(parent, 'webview.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: `${toolsVsix};${webviewVsix}` } })
  const { app, page } = running
  const marks: Record<string, unknown> = {}
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, project)
    await trust(page)
    const baseline = await metricsOf(app)
    if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    const installStart = Date.now()
    await page.locator('.code-extensions-install-vsix').click()
    const tools = page.locator('.code-ext-card', { hasText: 'SXCLAW Developer Tools' }).first()
    await expect(tools).toBeVisible({ timeout: 40_000 })
    marks['installVsixMs'] = Date.now() - installStart
    await tools.getByRole('button', { name: 'Approve selected', exact: true }).click()
    await expect(tools.locator('.code-ext-permission-row[data-approved="false"]')).toHaveCount(0, { timeout: 30_000 })
    const button = page.locator('.code-activity-button[data-container-id="sxclawTools"]')
    await expect(button).toBeVisible({ timeout: 20_000 })
    const activateStart = Date.now()
    await button.click()
    await expect(page.locator('li[data-node-id="readme"] > .code-ext-tree-row')).toBeVisible({ timeout: 40_000 })
    marks['treeActivationMs'] = Date.now() - activateStart

    // Bounded output: 4,000 appended lines are capped by the host and the renderer.
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    await expect(tools.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 20_000 })
    const bulk = tools.locator('.code-ext-command', { hasText: 'sxclawTools.bulk' })
    const bulkStart = Date.now()
    await bulk.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(bulk.locator('.code-ext-command-result')).toHaveText('bulk-ok', { timeout: 40_000 })
    await expect(page.locator('.code-output-body')).toContainText('line 3999', { timeout: 30_000 })
    marks['bulkOutputMs'] = Date.now() - bulkStart
    const outputLength = await page.locator('.code-output-body').evaluate((element) => element.textContent?.length ?? 0)
    marks['outputChars'] = outputLength
    expect(outputLength).toBeLessThanOrEqual(300_000)
    await expect(page.locator('.code-output-body')).toContainText('[earlier output truncated]')

    // Webview startup is measured from the real click to the rendered fixture heading.
    await page.locator('.code-output-body').click()
    if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    await page.locator('.code-extensions-install-vsix').click()
    const web = page.locator('.code-ext-card', { hasText: 'SXCLAW Interactive Webview' }).first()
    await expect(web).toBeVisible({ timeout: 40_000 })
    await web.getByRole('button', { name: 'Approve selected', exact: true }).click()
    await expect(web.locator('.code-ext-permission-row[data-approved="false"]')).toHaveCount(0, { timeout: 30_000 })
    const webButton = page.locator('.code-activity-button[data-container-id="sxclawWebview"]')
    await expect(webButton).toBeVisible({ timeout: 20_000 })
    const webStart = Date.now()
    await webButton.click()
    const frame = page.frameLocator('iframe.code-ext-webview-frame')
    await expect(frame.locator('h1')).toHaveText('SXCLAW Interactive Webview', { timeout: 30_000 })
    marks['webviewStartupMs'] = Date.now() - webStart
    await page.waitForTimeout(500)
    const withHosts = await metricsOf(app)
    marks['metricsWithHosts'] = withHosts.length
    marks['metricsWithHostsDetail'] = withHosts

    // Stop both hosts; their utility processes and buffers are released.
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    for (const card of [tools, web]) {
      const stop = card.getByRole('button', { name: 'Stop', exact: true })
      if (await stop.isVisible().catch(() => false)) {
        await stop.click()
        await expect(card.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'stopped', { timeout: 20_000 })
      }
    }
    await expect(page.locator('.code-output')).toHaveCount(0, { timeout: 20_000 })
    await expect.poll(async () => (await metricsOf(app)).filter((metric) => metric.name?.startsWith('sxclaw-extension-host') === true).length, { timeout: 10_000 }).toBe(0)
    const afterStop = await metricsOf(app)
    marks['metricsAfterStop'] = afterStop.length
    marks['metricsAfterStopDetail'] = afterStop
    marks['workingSetBaselineKb'] = baseline.reduce((sum, metric) => sum + metric.workingSetKb, 0)
    marks['workingSetWithHostsKb'] = withHosts.reduce((sum, metric) => sum + metric.workingSetKb, 0)
    marks['workingSetAfterStopKb'] = afterStop.reduce((sum, metric) => sum + metric.workingSetKb, 0)
    writeFileSync(join(evidenceDir, 'session-j.json'), JSON.stringify(marks, null, 2), 'utf8')
    console.log('SESSION_J_PERF', JSON.stringify(marks))
    expect(Number(marks['webviewStartupMs'])).toBeLessThan(20_000)
    expect(afterStop.length).toBeLessThanOrEqual(withHosts.length)
  } finally {
    await closeApp(running)
    await rm(project, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
    await rm(parent, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
  }
})
