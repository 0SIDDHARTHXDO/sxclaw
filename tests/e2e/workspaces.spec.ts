/**
 * Workspace separation (Milestone 34).
 *
 * The screenshot that motivated this milestone showed the IDE's project navigation
 * containing `New task`, `This device / Engine online`, `Reach me anywhere`,
 * `Skills`, `Cloud computers` and a pairing notice. This journey asserts the new
 * ownership: the IDE contains none of it, the Computer workspace owns the
 * automation surface, and every moved capability is still reachable and real.
 */
import { rm } from 'node:fs/promises'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

test('IDE, Agent and Computer are distinct workspaces and nothing was lost', async () => {
  test.setTimeout(180_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)

    // --- Agent: conversation rail + conversation-context panel ---------------
    await expect(page.locator('.agent-rail')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.agent-rail')).toContainText('Recent tasks')
    await expect(page.locator('.agent-rail')).toContainText('New task')
    // The panel is conversation context now: the automation tabs moved out.
    const panelTabs = page.locator('.right-panel [role="tab"]')
    const tabNames = await panelTabs.allInnerTexts()
    expect(tabNames.length).toBe(5)
    for (const expected of ['Runs', 'Memory', 'Tutorial', 'Profile', 'Settings']) {
      expect(tabNames.join('|')).toContain(expected)
    }
    for (const moved of ['Home', 'Skills', 'Channels', 'Schedules', 'Adapters']) {
      expect(tabNames.join('|')).not.toContain(moved)
    }

    // --- Computer: the automation surface ----------------------------------
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    const computer = page.locator('.computer-workspace')
    await expect(computer).toBeVisible({ timeout: 20_000 })
    await expect(computer.locator('.computer-engine')).toBeVisible()
    for (const section of ['Skills', 'Schedules', 'Adapters', 'Code intelligence', 'Debugger', 'Reach me anywhere', 'Cloud computers']) {
      await expect(computer.locator('.computer-nav')).toContainText(section)
    }
    // A moved capability really opens here (Skills panel, with its real content).
    await computer.locator('.computer-nav-item', { hasText: 'Skills' }).click()
    await expect(page.locator('.computer-stage')).not.toBeEmpty({ timeout: 20_000 })
    await expect(page.locator('.computer-stage')).toContainText(/skill/iu)
    // Cloud computers shows the real device identity and pairing state; connect
    // names the missing relay instead of faking a remote machine.
    await computer.locator('.computer-nav-item', { hasText: 'Cloud computers' }).click()
    await expect(page.locator('.cloud-panel')).toBeVisible()
    await expect(page.locator('.cloud-panel')).toContainText('Device identity')
    await expect(page.locator('.cloud-panel')).toContainText(/No cloud relay|no cloud relay/u)
    // The engine state lives here and only here.
    await expect(page.locator('.app-shell')).toContainText('Engine online')

    // --- Code: a software-development workspace ----------------------------
    await page.getByRole('button', { name: 'Code', exact: true }).click()
    await expect(page.locator('#stage-main.code-root')).toBeVisible({ timeout: 20_000 })
    // A project must be open for the IDE frame (activity bar, editor, panels) to mount.
    const workspace = await makeFixtureRepo()
    try {
      await openFolder(page, workspace)
      // None of the automation navigation is in the IDE.
      await expect(page.locator('.computers-sidebar')).toHaveCount(0)
      await expect(page.locator('.code-root')).not.toContainText('Engine online')
      await expect(page.locator('.code-root')).not.toContainText('Reach me anywhere')
      await expect(page.locator('.code-root')).not.toContainText('Cloud computers')
      await expect(page.locator('.code-root')).not.toContainText('New task')
    // The IDE's own navigation is present.
      await expect(page.locator('.code-activity-bar')).toBeVisible()
      // The IDE's own panels are intact.
      await expect(page.locator('.code-ide')).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Problems', exact: true })).toBeVisible()
    } finally {
      await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
    }
    // And the shell still reports the section it is in.
    await expect(page.locator('.status-strip')).toContainText('Code')

    // --- Round trip keeps state and ownership ------------------------------
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    await expect(page.locator('.computer-workspace')).toBeVisible()
    await expect(page.locator('.app-shell')).toContainText('Engine online')
    await page.locator('.icon-rail').getByRole('button', { name: /^Chat$/ }).click()
    await expect(page.locator('.agent-rail')).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('the navigator control collapses the workspace rail instead of a dead column', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await expect(page.locator('.agent-rail')).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Control+B')
    await expect(page.locator('.agent-rail')).toBeHidden({ timeout: 10_000 })
    await page.keyboard.press('Control+B')
    await expect(page.locator('.agent-rail')).toBeVisible({ timeout: 10_000 })
  } finally {
    await closeApp(running)
  }
})

test('the layout stays coherent at the minimum window size', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page, app } = running
  try {
    await enterApp(page)
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1104, 700)
    })
    await page.waitForTimeout(400)
    const layout = await page.evaluate(() => ({
      inner: window.innerWidth,
      shell: document.querySelector('.app-shell')?.getBoundingClientRect().width ?? 0,
      bodyScroll: document.body.scrollWidth > window.innerWidth,
      clipped: [...document.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width > 0 && (box.right > window.innerWidth + 1 || box.left < -1)
      }).map((button) => button.className)
    }))
    // The shell fits the content area exactly: no control may sit outside it.
    expect(layout.shell).toBeLessThanOrEqual(layout.inner + 1)
    expect(layout.bodyScroll).toBe(false)
    expect(layout.clipped).toEqual([])

    // Every workspace still renders at that size.
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    await expect(page.locator('.computer-workspace')).toBeVisible()
    await page.getByRole('button', { name: 'Code', exact: true }).click()
    await expect(page.locator('#stage-main.code-root')).toBeVisible()
    await page.locator('.icon-rail').getByRole('button', { name: /^Chat$/ }).click()
    await expect(page.locator('.agent-rail')).toBeVisible()
  } finally {
    await closeApp(running)
  }
})
