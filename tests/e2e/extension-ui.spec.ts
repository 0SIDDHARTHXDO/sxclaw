/**
 * Session F acceptance — a REAL VSIX contributes a functioning sidebar experience.
 *
 * One journey covers the complete supported workflow through production code:
 * install the fixture archive → review declared permissions → discover the
 * contributed activity-bar icon → activate the extension by opening its view →
 * async tree roots/children → tree-item command → palette command → refresh →
 * keybinding → configuration → workspace switch → disable → re-enable → uninstall.
 *
 * No host or provider is mocked: the `.vsix` is extracted by the app's CRC-verified
 * reader, the manifest is validated, extension code runs in the disposable utility
 * process, and every row comes back through the tree IPC.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsix } from './vsix-fixture'
import { captureView, stabilize } from './visual-capture'

const shotsDirectory = join(process.cwd(), '.utim_tmp', 'shots', 'extension-session-f')

const makeWorkspace = (name: string): string => {
  const directory = join(mkdtempSync(join(tmpdir(), 'sxclaw-ext-ui-')), name)
  mkdirSync(join(directory, 'src'), { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(directory, 'src', 'index.js'), 'export const answer = 42\n', 'utf8')
  return directory
}

test('a VSIX contributes a real activity-bar view, tree, commands, configuration and keybinding', async () => {
  test.setTimeout(360_000)
  mkdirSync(shotsDirectory, { recursive: true })
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ext-ui-root-'))
  const workspaceAlpha = makeWorkspace('fixture-alpha-ws')
  const workspaceBeta = makeWorkspace('fixture-beta-ws')
  const vsixPath = buildFixtureVsix(join(parent, 'sxclaw.fixture-explorer-1.0.0.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: vsixPath } })
  const { app, page } = running

  const fixtureCard = page.locator('.code-ext-card', { hasText: 'SXCLAW Fixture Explorer' }).first()
  const activityButton = page.locator('.code-activity-button[data-container-id="sxclawFixture"]')
  const fixtureView = page.locator('.code-ext-views[data-container-id="sxclawFixture"]')
  const rootAlpha = () => page.locator('li[data-node-id="root-alpha"] > .code-ext-tree-row')
  const rootBeta = () => page.locator('li[data-node-id="root-beta"] > .code-ext-tree-row')
  const childOne = () => page.locator('li[data-node-id="root-alpha-child-1"] > .code-ext-tree-row')

  const openExtensions = async (): Promise<void> => {
    if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Extensions', exact: true }).click()
    }
    await expect(page.locator('.code-extensions')).toBeVisible()
  }

  const openFixtureView = async (): Promise<void> => {
    if (!(await fixtureView.isVisible().catch(() => false))) {
      await activityButton.click()
    }
    await expect(fixtureView).toBeVisible({ timeout: 30_000 })
  }

  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspaceAlpha)
    await openExtensions()

    // 1. Install the real archive through the Extensions header (only the native
    //    picker is pinned by an E2E seam; extraction/validation are production).
    await page.locator('.code-extensions-install-vsix').click()
    await expect(fixtureCard).toBeVisible({ timeout: 40_000 })
    await expect(fixtureCard).toHaveAttribute('data-enabled', 'true')
    await expect(fixtureCard.locator('.code-ext-compat')).toHaveAttribute('data-status', 'verified-compatible')
    await expect(fixtureCard.getByText('Views: 1', { exact: true })).toBeVisible()
    await expect(fixtureCard.getByText('Commands: 3', { exact: true })).toBeVisible()

    // 2. Review declared permissions. Nothing has run yet.
    const review = fixtureCard.locator('.code-ext-tier1')
    await expect(review).toHaveAttribute('data-host-state', 'stopped')
    const permissions = review.locator('.code-ext-permission-row')
    await expect(permissions).toHaveCount(4)
    for (const permission of ['commands', 'notifications', 'views', 'configuration']) {
      await expect(review.locator(`[data-permission="${permission}"] input`)).toBeChecked()
    }
    await review.getByRole('button', { name: 'Approve selected', exact: true }).click()
    for (const permission of ['commands', 'notifications', 'views', 'configuration']) {
      await expect(review.locator(`[data-permission="${permission}"]`)).toHaveAttribute('data-approved', 'true', { timeout: 20_000 })
    }
    await expect(review).toHaveAttribute('data-host-state', 'stopped')

    // 3. The contributed icon appears in the activity bar and is served from the
    //    package as a data URL (never an arbitrary URL or inline HTML).
    await expect(activityButton).toBeVisible({ timeout: 20_000 })
    const icon = activityButton.locator('img[data-icon-kind="asset"]')
    await expect(icon).toBeVisible()
    await expect(icon).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/u)
    await activityButton.click()
    await expect(fixtureView).toBeVisible({ timeout: 30_000 })
    await expect(fixtureView).toHaveAttribute('data-status', 'verified-compatible')
    await expect(fixtureView.locator('h3', { hasText: 'Sample Tree' })).toBeVisible()

    // 4. Opening the view activated the host; the real async provider supplies roots.
    await expect(rootAlpha()).toBeVisible({ timeout: 40_000 })
    await expect(rootAlpha()).toContainText('Node A (alpha)')
    await expect(rootAlpha().locator('.code-ext-tree-description')).toHaveText(`workspace ${basename(workspaceAlpha)}`)
    await expect(rootAlpha().locator('svg[data-icon-kind="theme"]')).toBeVisible()

    // 5. Expand: a second getChildren round-trip through the host.
    await rootAlpha().click()
    await expect(childOne()).toBeVisible({ timeout: 30_000 })
    await expect(childOne()).toContainText('Child 1 of Node A (alpha)')
    await expect(childOne().locator('img[data-icon-kind="asset"]')).toBeVisible()
    await page.screenshot({ path: join(shotsDirectory, '01-contributed-tree.png') })
    await stabilize(page)
    await captureView(app, page, '17-extension-tree.png', { view: 'Contributed extension tree', theme: 'dark', fixture: 'vsix-explorer', expected: ['activity icon', 'real tree roots/children'] })

    // 6. The tree item's command really runs in the extension host.
    await childOne().click()
    // Context menu command (same command, filtered by viewItem when-clause).
    await childOne().click({ button: 'right' })
    const itemMenu = page.locator('.code-ext-context-menu')
    await expect(itemMenu).toBeVisible()
    await expect(itemMenu.getByRole('menuitem', { name: 'Greet Node' })).toBeVisible()
    await itemMenu.getByRole('menuitem', { name: 'Greet Node' }).click()
    await expect(itemMenu).toHaveCount(0)

    await openExtensions()
    await expect(review).toHaveAttribute('data-host-state', 'running', { timeout: 20_000 })
    await expect(review.locator('.code-ext-host-views code')).toHaveText('sxclawFixture.tree')
    await expect(review.getByText('sxclawFixture.greet', { exact: true })).toBeVisible()
    await expect(review.locator('.code-ext-host-messages')).toContainText('info: Hello from Child 1 of Node A (alpha)', { timeout: 20_000 })

    // 7. The contributed command is discoverable in the palette and executes.
    await page.keyboard.press('Control+Shift+P')
    const palette = page.locator('.code-palette')
    await expect(palette).toBeVisible()
    await page.locator('.code-palette-input').fill('Say Hello')
    const option = page.locator('.code-palette-option', { hasText: 'Say Hello' })
    await expect(option).toBeVisible()
    await page.locator('.code-palette-input').press('Enter')
    await expect(palette).toHaveCount(0)
    await expect(review.locator('.code-ext-host-messages')).toContainText('info: Fixture palette command ran', { timeout: 20_000 })

    // 8. The contributed view/title refresh command updates the live provider.
    await openFixtureView()
    await expect(childOne()).toBeVisible({ timeout: 20_000 })
    await fixtureView.locator('[data-command="sxclawFixture.refresh"]').click()
    await expect(rootBeta().locator('.code-ext-tree-description')).toHaveText('refresh 1', { timeout: 30_000 })
    await expect(childOne().locator('.code-ext-tree-description')).toHaveText('refresh 1', { timeout: 20_000 })

    // 9. The contributed keybinding runs the same command while the view is active.
    await page.keyboard.press('Control+Alt+R')
    await expect(rootBeta().locator('.code-ext-tree-description')).toHaveText('refresh 2', { timeout: 30_000 })

    // 10. Package-declared settings change real host output. Scope defaults to the
    //     current workspace, so it is stored per project.
    await openExtensions()
    const showDetails = fixtureCard.locator('[data-config-key="fixture-explorer.showDetails"] input[type="checkbox"]')
    await expect(showDetails).toBeChecked()
    await showDetails.uncheck()
    const prefixRow = fixtureCard.locator('[data-config-key="fixture-explorer.prefix"]')
    await prefixRow.locator('input[type="text"]').fill('Item')
    await prefixRow.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(prefixRow.locator('code')).toHaveText('fixture-explorer.prefix')

    const alphaId = await page.evaluate(async () => {
      const response = await (window as unknown as {
        desktopApi: { codefs: { getState: () => Promise<{ ok: boolean; data?: { recents: Array<{ id: string; name: string }> } }> } }
      }).desktopApi.codefs.getState()
      return response.ok ? response.data?.recents.find((recent) => recent.name === 'fixture-alpha-ws')?.id ?? null : null
    })
    expect(alphaId).not.toBeNull()
    const storedConfiguration = await page.evaluate(async (workspaceId) => {
      const response = await (window as unknown as {
        desktopApi: { extensions: { getConfiguration: (input: { id: string; workspaceId: string }) => Promise<{ ok: boolean; data?: { workspace: Record<string, unknown> } }> } }
      }).desktopApi.extensions.getConfiguration({ id: 'sxclaw.fixture-explorer', workspaceId: workspaceId as string })
      return response.ok ? response.data ?? null : null
    }, alphaId)
    expect(storedConfiguration?.workspace['fixture-explorer.prefix']).toBe('Item')
    expect(storedConfiguration?.workspace['fixture-explorer.showDetails']).toBe(false)
    await page.screenshot({ path: join(shotsDirectory, '02-extension-configuration.png') })
    await stabilize(page)
    await captureView(app, page, '18-extension-configuration.png', { view: 'Extension configuration', theme: 'dark', fixture: 'vsix-explorer', expected: ['declared settings', 'real values'] })

    await openFixtureView()
    await expect(rootAlpha()).toContainText('Item A (alpha)', { timeout: 30_000 })
    await expect(fixtureView.locator('.code-ext-tree-description')).toHaveCount(0)

    // 11. Workspace switch: the host is restarted for the new root, and the other
    //     workspace's override does not leak into it.
    await openFolder(page, workspaceBeta)
    await expect(rootAlpha()).toContainText('Node A (alpha)', { timeout: 45_000 })
    await expect(rootAlpha().locator('.code-ext-tree-description')).toHaveText(`workspace ${basename(workspaceBeta)}`)
    await openFolder(page, workspaceAlpha)
    await expect(rootAlpha()).toContainText('Item A (alpha)', { timeout: 45_000 })
    await expect(fixtureView.locator('.code-ext-tree-description')).toHaveCount(0)

    // 12. Disable removes the contribution and view immediately; re-enable restores
    //     both and the workspace setting still applies.
    await openExtensions()
    await fixtureCard.getByRole('button', { name: 'Disable', exact: true }).click()
    await expect(fixtureCard).toHaveAttribute('data-enabled', 'false')
    await expect(activityButton).toHaveCount(0, { timeout: 20_000 })
    await fixtureCard.getByRole('button', { name: 'Enable', exact: true }).click()
    await expect(fixtureCard).toHaveAttribute('data-enabled', 'true')
    await expect(activityButton).toBeVisible({ timeout: 20_000 })
    await openFixtureView()
    await expect(rootAlpha()).toContainText('Item A (alpha)', { timeout: 40_000 })
    await page.screenshot({ path: join(shotsDirectory, '03-reeanabled-view.png') })

    // 13. Uninstall removes the row, the activity icon and the view.
    await openExtensions()
    await fixtureCard.getByRole('button', { name: 'Uninstall', exact: true }).click()
    await expect(page.getByText('No extensions installed', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(activityButton).toHaveCount(0)
    await expect(fixtureView).toHaveCount(0)
  } finally {
    await closeApp(running, false)
    rmSync(parent, { recursive: true, force: true })
    rmSync(workspaceAlpha, { recursive: true, force: true })
    rmSync(workspaceBeta, { recursive: true, force: true })
    rmSync(running.profile, { recursive: true, force: true })
  }
})
