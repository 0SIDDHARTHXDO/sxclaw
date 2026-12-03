/**
 * Settings surface (audit Phase 3.D).
 *
 * The settings panel (model/provider configuration, dialogs, Escape) is driven
 * through the real UI; the assertions are about ownership and real controls, not copy.
 */
import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('settings owns model configuration and its dialogs open and dismiss with Escape', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await page.locator('.right-panel [role="tab"]', { hasText: 'Settings' }).click()
    const panel = page.locator('.right-panel [role="tabpanel"]')
    await expect(panel).toBeVisible()

    // Application-level, not "local computer": the eyebrow was stale after the split.
    await expect(panel).toContainText(/application/i)
    await expect(panel).toContainText('Model providers')
    await expect(panel).toContainText('Web access')

    // A real add-provider control opens a real form, and Escape dismisses it.
    const addOpenAi = panel.getByRole('button', { name: /OpenAI/ })
    await addOpenAi.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog).toContainText(/key/i)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden({ timeout: 10_000 })
  } finally {
    await closeApp(running)
  }
})



test('all shell panels, keyboard navigation and account settings reach the visible workspace', async ({}, info) => {
  test.setTimeout(180_000)
  const running = await launchApp()
  const { page } = running
  const visited: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await enterApp(page)
    const rail = page.locator('.icon-rail')
    const details = page.locator('.right-panel')
    for (const tab of await details.getByRole('tab').all()) {
      const label = await tab.innerText()
      await tab.click()
      await expect(details.getByRole('tabpanel', { name: label })).toBeVisible()
      visited.push(label)
    }
    await page.keyboard.press('Control+j')
    await expect(details).toHaveAttribute('data-collapsed', 'true')
    await rail.getByRole('button', { name: 'Computer', exact: true }).click()
    const computer = page.locator('.computer-workspace')
    await expect(computer).toBeVisible()
    for (const item of await computer.locator('.computer-nav-item').all()) {
      const label = await item.innerText()
      await item.click()
      await expect(computer.getByRole('region', { name: label, exact: true })).toBeVisible()
      await expect(item).toHaveAttribute('aria-current', 'true')
      visited.push(label)
    }
    const skip = page.getByRole('button', { name: 'Skip to content' })
    await skip.focus()
    await page.keyboard.press('Enter')
    await expect(computer).toBeFocused()
    await page.keyboard.press('Control+,')
    await expect(details.getByRole('tabpanel', { name: 'Settings' })).toBeVisible()
    await page.keyboard.press('Control+k')
    const palette = page.locator('.code-palette')
    await palette.getByRole('combobox').fill('Schedule a new task')
    await palette.getByRole('option', { name: 'Task: Schedule a new task', exact: true }).click()
    await expect(page.locator('.computer-stage')).toHaveAttribute('aria-label', 'Schedules')
    await expect(page.locator('.schedule-modal-backdrop')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.schedule-modal-backdrop')).toBeHidden()
    await rail.getByRole('button', { name: 'Code', exact: true }).click()
    await rail.getByRole('button', { name: 'Local profile' }).click()
    await page.getByRole('dialog', { name: 'Local profile' }).getByRole('button', { name: /Open settings/i }).click()
    await expect(details.getByRole('tabpanel', { name: 'Settings' })).toBeVisible()
    expect(errors).toEqual([])
    await info.attach('panels-visited', { body: JSON.stringify(visited), contentType: 'application/json' })
  } finally {
    await closeApp(running)
  }
})


test('each project family opens its sidebar tools and bottom panels', async ({}, info) => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-panels-'))
  const projects = [
    { family: 'general', file: 'package.json', content: '{"name":"workspace-round","scripts":{"test":"node index.js"}}' },
    { family: 'desktop', file: 'CMakeLists.txt', content: 'cmake_minimum_required(VERSION 3.20)\nproject(round)\n' },
    { family: 'mobile', file: 'pubspec.yaml', content: 'name: round\nenvironment:\n  sdk: ^3.5.0\ndependencies:\n  flutter:\n    sdk: flutter\n' }
  ]
  const running = await launchApp()
  const { page } = running
  const visits: Record<string, string[]> = {}
  try {
    await enterApp(page)
    await enterCode(page)
    for (const project of projects) {
      const folder = join(root, project.family)
      await mkdir(folder)
      await writeFile(join(folder, project.file), project.content)
      await openFolder(page, folder)
      const ide = page.locator('.code-ide')
      const extensions = ide.locator('[data-tool="extensions"]')
      if (project.family === 'general') await expect(extensions).toBeVisible()
      else {
        await expect(ide).toHaveAttribute('data-family', project.family)
        await expect(extensions).toHaveCount(0)
      }
      const visited: string[] = []
      for (const item of await ide.locator('.code-activity-button[data-tool]').all()) {
        const label = (await item.getAttribute('aria-label'))!
        if (await item.getAttribute('aria-pressed') !== 'true') await item.click()
        await expect(item).toHaveAttribute('aria-pressed', 'true')
        await expect(ide.locator('.code-sidebar')).toHaveAttribute('aria-label', label)
        await expect(ide.locator('.code-sidebar')).toBeVisible()
        visited.push(label)
      }
      const bottom = ide.locator('.code-bottom-tabs')
      for (const item of await bottom.getByRole('tab').all()) {
        if (await item.getAttribute('aria-selected') !== 'true') await item.click()
        await expect(item).toHaveAttribute('aria-selected', 'true')
        await expect(ide.locator('.code-bottom-page[data-active="true"]')).toBeVisible()
        visited.push(await item.innerText())
      }
      visits[project.family] = visited
      expect(visited.length).toBeGreaterThan(4)
    }
    await info.attach('project-panels', { body: JSON.stringify(visits), contentType: 'application/json' })
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 6 })
  }
})


test('a background chat completion offers a return to Agent from Code', async () => {
  const running = await launchApp()
  try {
    const { page, app } = running
    await enterApp(page)
    await enterCode(page)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.focus())
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
    // Exercise the renderer's production subscription with a terminal event for a simulated turn.
    const event = { type: 'completed', turnId: randomUUID(), sessionId: randomUUID(),
      messageId: randomUUID(), status: 'completed', finishReason: 'stop', content: 'done' }
    await app.evaluate(({ BrowserWindow }, payload) => {
      BrowserWindow.getAllWindows()[0]!.webContents.send('chat:event', payload)
    }, event)
    const toast = page.locator('.toast').filter({ hasText: 'Task finished' })
    await toast.getByRole('button', { name: 'View' }).click()
    await expect(page.locator('.app-shell')).toHaveAttribute('data-section', 'agent')
    await expect(toast).toBeHidden()
  } finally {
    await closeApp(running)
  }
})
