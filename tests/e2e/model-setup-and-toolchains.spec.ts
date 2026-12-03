/**
 * E2E — the two dead ends a fresh install used to hit.
 *
 * 1. "Set up a model" was a <span> in the composer (a click that did nothing) and
 *    the status card only flipped a right-panel tab that could be collapsed. Both
 *    now raise ONE dialog with the real provider registration form.
 * 2. The Languages surface called renderer APIs that did not exist in the typed
 *    bridge, so the section could not even be compiled against the contract. It
 *    now lists every ecosystem with a real probe state.
 *
 * No provider is actually created here: the journey proves the form is reachable
 * and closes cleanly, which is exactly what was broken.
 */

import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, makeFixtureRepo } from './harness'

test('the composer raises the one provider-setup dialog instead of a dead click', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)

    const chip = page.locator('.composer-toolbar').getByRole('button', { name: 'Set up a model', exact: true })
    await expect(chip).toBeVisible({ timeout: 20_000 })
    await chip.click()

    const dialog = page.locator('.model-setup-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Set up a model' })).toBeVisible()
    // The real registration form is inside it — every provider kind is offered.
    const providerGrid = dialog.locator('.provider-grid')
    await expect(providerGrid.getByRole('button', { name: /OpenAI/ })).toBeVisible()
    await expect(providerGrid.getByRole('button', { name: /Local API|Ollama/ }).first()).toBeVisible()

    // Opening one provider shows the actual connecting form (not a placeholder).
    await providerGrid.getByRole('button', { name: /OpenAI/ }).click()
    await expect(page.locator('#provider-dialog-title')).toBeVisible()
    await expect(page.locator('.provider-dialog input[type="password"]')).toBeVisible()

    // Cancel the form, then close the setup dialog: both leave the shell usable.
    await page.locator('.provider-dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.locator('.provider-dialog')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Close model setup' }).click()
    await expect(page.locator('.model-setup-dialog')).toHaveCount(0)
    await expect(page.locator('.composer-toolbar')).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('Settings › Environment opens on Languages with real probe states', async () => {
  test.setTimeout(120_000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })

    // Settings is the right panel's last tab; Environment is the second sub-tab.
    await page.locator('.panel-tabs').getByRole('tab', { name: 'Settings' }).click()
    await page.getByRole('tab', { name: 'Environment', exact: true }).click()

    // The Languages tab is the DEFAULT section now, and it renders rows.
    const languagesTab = page.getByRole('tab', { name: 'Languages', exact: true })
    await expect(languagesTab).toHaveAttribute('aria-selected', 'true')
    const panel = page.locator('#env-tabpanel-languages')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.lang-card').first()).toBeVisible({ timeout: 30_000 })
    await expect(panel).toContainText('languages are ready on this PC.')
    // A row's state is the probe's own answer, never an optimistic label.
    await expect(panel.locator('.lang-card[data-state]').first()).toBeVisible()
    // The "install what a new project needs" switch is a real persisted setting.
    await expect(panel.locator('.lang-auto input[type="checkbox"]')).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('a run-file refusal offers the toolchain surface in the editor', async () => {
  test.setTimeout(120_000)
  const workspace = await makeFixtureRepo()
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

    // The fixture's README has no runner: the refusal is the dead end users hit.
    await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'README.md', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()

    // First refusal is the trust gate, and the editor now offers the way through it
    // instead of only naming it.
    const error = page.locator('.code-run-error')
    await expect(error).toContainText('trusted', { timeout: 15_000 })
    await error.getByRole('button', { name: 'Trust workspace' }).click()
    await expect(page.locator('.trust-bar-state')).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    const setup = page.locator('.trustflow-dialog')
    await expect(setup.getByRole('heading', { name: 'Project setup', exact: true })).toBeVisible()
    await setup.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(setup).toBeHidden()

    // With trust granted the real refusal is the missing runner — and it offers the
    // toolchain surface instead of telling the user to go find it.
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(error).toContainText('no single-file runner', { timeout: 15_000 })
    await error.getByRole('button', { name: 'Install toolchain' }).click()
    await expect(page.locator('.code-languages')).toBeVisible({ timeout: 15_000 })
  } finally {
    await closeApp(running)
  }
})
