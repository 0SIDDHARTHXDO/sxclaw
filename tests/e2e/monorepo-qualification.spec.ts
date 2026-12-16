/** Opt-in qualification against a real checkout; never deletes or edits it. */
import { expect, test } from 'playwright/test'
import { closeApp, declineWorkspaceSetup, enterApp, enterCode, launchApp, openFolder } from './harness'

test('real app monorepo opens in the IDE and completes its full workspace typecheck', async () => {
  test.setTimeout(360_000)
  const root = process.env.SXCLAW_QUALIFICATION_WORKSPACE
  test.skip(root === undefined, 'Set SXCLAW_QUALIFICATION_WORKSPACE to the prepared app checkout.')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root!)
    await declineWorkspaceSetup(page)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    // Trust-bar approval does not itself open dependency review. Exercise the
    // explicit Project setup control before waiting for that disclosure.
    await page.getByRole('button', { name: 'Project setup', exact: true }).click()
    await declineWorkspaceSetup(page)
    await page.locator('.code-tree').getByText('package.json', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines').first()).toContainText('openassist-desktop', { timeout: 30_000 })
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    const start = Date.now()
    const typecheck = page.locator('.code-task-row[data-task-id="npm:typecheck"]')
    const task = typecheck.getByRole('button', { name: 'Run: npm run typecheck', exact: true })
    await expect(task).toBeVisible({ timeout: 15_000 })
    console.log('Root task visible after', Date.now() - start, 'ms')
    await task.click()
    const run = page.locator('.code-task-run-row', { hasText: 'npm run typecheck' }).first()
    await expect(run).toHaveAttribute('data-state', 'passed', { timeout: 240_000 })
    await run.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText('@openassist/gateway', { timeout: 15_000 })
    await page.screenshot({ path: test.info().outputPath('monorepo-typecheck-passed.png'), timeout: 20_000 })
  } catch (error) {
    await page.screenshot({ path: test.info().outputPath('monorepo-failure.png'), timeout: 10_000 }).catch(() => undefined)
    const state = await page.evaluate(async () => ({
      workspace: document.querySelector('.code-workspace-path')?.textContent,
      dialogs: [...document.querySelectorAll('[role="dialog"], .trustflow-dialog')].map((element) => ({
        className: element.className, text: element.textContent?.slice(0, 1000), visible: element.getClientRects().length > 0
      })),
      trust: await window.desktopApi.workspace.trustGet(),
      receipts: Object.keys(sessionStorage).filter((key) => key.includes('dismissed')).map((key) => [key, sessionStorage.getItem(key)])
    })).catch((caught) => ({ unavailable: String(caught) }))
    await test.info().attach('workspace-state', { body: JSON.stringify(state, null, 2), contentType: 'application/json' })
    throw error
  } finally {
    await closeApp(running)
  }
})
