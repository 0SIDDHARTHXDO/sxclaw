/**
 * Ultimate Adaptive IDE — Smart Entry, adaptive tools and named layouts.
 *
 * These journeys use the REAL production flows: the launcher opens the real New
 * Project dialog, the template writes real files, the adaptive rail is derived from
 * real project detection, and layout presets persist through the workspace UI state.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

test('Smart Entry maps a Flutter goal to the real Flutter template and writes a genuine scaffold', async () => {
  test.setTimeout(180_000)
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-adaptive-entry-'))
  const projectDir = join(parent, 'flutter-quick')
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('What would you like to do?')).toBeVisible()

    await page.locator('.code-entry-goal', { hasText: /^Flutter app/u }).click()
    await expect(page.getByRole('button', { name: 'Flutter (Dart)', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.locator('.code-entry-run').getByRole('button', { name: 'Create project' }).click()

    const dialog = page.locator('.code-new-project')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('input[name="code-new-project-template"][value="flutter-app"]')).toBeChecked()
    await expect(dialog.locator('#code-new-project-name')).toHaveValue('flutter-app')
    await dialog.locator('#code-new-project-name').fill('flutter-quick')
    await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 30_000 })

    for (const relative of ['pubspec.yaml', 'analysis_options.yaml', 'lib/main.dart', 'test/widget_test.dart', 'README.md', '.gitignore', '.editorconfig', '.sxclaw/project.json']) {
      expect(existsSync(join(projectDir, ...relative.split('/'))), `${relative} exists`).toBe(true)
    }
    const main = await readFile(join(projectDir, 'lib', 'main.dart'), 'utf8')
    expect(main).toContain("import 'package:flutter/material.dart';")
    expect(main).toContain('class SxclawApp')
    const pubspec = await readFile(join(projectDir, 'pubspec.yaml'), 'utf8')
    expect(pubspec).toContain('sdk: flutter')
  } finally {
    await closeApp(running)
    await rm(parent, { recursive: true, force: true })
  }
})

test('Work with AI leaves the IDE for the real Agent workspace', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-entry-goal', { hasText: /^Work with AI/u }).click()
    await page.locator('.code-entry-run').getByRole('button', { name: 'Open AI workspace' }).click()
    await expect(page.locator('.app-shell')).toHaveAttribute('data-section', 'agent', { timeout: 20_000 })
    await expect(page.locator('.composer textarea')).toBeVisible({ timeout: 30_000 })
  } finally {
    await closeApp(running)
  }
})

test('workspace tools keep Android out of Node and allow customizing relevant tools', async () => {
  test.setTimeout(180_000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)

    // Project detection is real: a Node fixture hides Android management.
    await expect(page.locator('.code-activity-bar')).toHaveAttribute('data-workspace-kind', 'node', { timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Android', exact: true })).toHaveCount(0)
    // The project kind's declared capabilities keep Tasks/Tests/Build available; the
    // adaptive rail still removes Android management.
    await expect(page.getByRole('tab', { name: 'Terminal', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Problems', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Tasks', exact: true })).toBeVisible()

    // Family-specific tools are not offered in the customization menu.
    await page.locator('.code-tools > summary').click()
    const tools = page.locator('.code-tools-popover')
    await expect(tools).toBeVisible()
    const androidRow = tools.locator('.code-tools-row', { hasText: 'Android' })
    await expect(androidRow).toHaveCount(0)
    const extensionsRow = tools.locator('.code-tools-row', { hasText: 'Extensions' })
    await extensionsRow.locator('input[type="checkbox"]').uncheck()
    await expect(page.locator('.code-activity-button[data-tool="extensions"]')).toHaveCount(0)
    await tools.getByRole('button', { name: 'Use adaptive defaults' }).click()
    await expect(page.getByRole('button', { name: 'Android', exact: true })).toHaveCount(0)
    await expect(page.locator('.code-activity-button[data-tool="extensions"]')).toBeVisible()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('named layouts change real panels and persist across a reload', async () => {
  test.setTimeout(180_000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)

    await page.locator('.code-layout-trigger').click()
    await page.getByRole('option', { name: 'Review', exact: true }).click()
    await expect(page.locator('.code-layout-trigger')).toContainText('Review')
    await expect(page.locator('.code-bottom-panel')).toHaveAttribute('data-collapsed', 'false')
    const activeTab = page.locator('.code-bottom-tabs [role="tab"][aria-selected="true"]')
    await expect(activeTab).toHaveText(/Problems/u)
    await expect(page.locator('.code-activity-button[aria-label="Source Control"]')).toHaveAttribute('aria-pressed', 'true')

    // Persisted per workspace through codefs UI state, not just React memory.
    await page.reload()
    const offline = page.getByRole('button', { name: /continue offline/i })
    if ((await offline.count()) > 0 && await offline.first().isVisible().catch(() => false)) await offline.first().click()
    await expect(page.locator('.app-shell')).toBeVisible({ timeout: 45_000 })
    await enterCode(page)
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.code-layout-trigger')).toContainText('Review', { timeout: 30_000 })
    await expect(page.locator('.code-bottom-panel')).toHaveAttribute('data-collapsed', 'false')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('desktop layout puts project tools on the right, resizes correctly and restores after reload', async () => {
  test.setTimeout(180_000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, workspace)
    await page.locator('.code-layout-trigger').click()
    await page.getByRole('option', { name: 'C++ / .NET', exact: true }).click()
    await expect(page.locator('.code-ide')).toHaveAttribute('data-sidebar-side', 'right')
    const separator = page.getByRole('separator', { name: 'Resize sidebar', exact: true })
    const initial = Number(await separator.getAttribute('aria-valuenow'))
    await separator.focus(); await page.keyboard.press('ArrowLeft')
    await expect(separator).toHaveAttribute('aria-valuenow', String(initial + 16))
    // Wait for the persisted IPC state, not an arbitrary debounce duration.
    await expect.poll(() => page.evaluate(async () => {
      const state = await window.desktopApi.codefs.getState()
      if (!state.ok) return null
      const recent = state.data.recents.find(entry => entry.rootPath === state.data.workspace?.path)
      if (!recent) return null
      const ui = await window.desktopApi.codefs.getUiState({ workspaceId: recent.id })
      return ui.ok ? { side: ui.data.state?.sidebarSide, width: ui.data.state?.sidebarWidth } : null
    })).toEqual({ side: 'right', width: initial + 16 })
    await page.screenshot({ path: 'docs/implementation/session-quality/rc53-desktop-workspace.png' })
    await page.reload(); await enterApp(page); await enterCode(page)
    await expect(page.locator('.code-ide')).toHaveAttribute('data-sidebar-side', 'right')
    await expect(page.getByRole('separator', { name: 'Resize sidebar', exact: true })).toHaveAttribute('aria-valuenow', String(initial + 16))
    await page.locator('.code-layout-trigger').click()
    await page.getByRole('option', { name: 'Coding', exact: true }).click()
    await expect(page.locator('.code-ide')).toHaveAttribute('data-sidebar-side', 'left')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  }
})

test('project library pins, safe switching and continue-recent work through the real app', async () => {
  test.setTimeout(240_000)
  const first = await makeFixtureRepo()
  const second = await makeFixtureRepo()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: first } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, first)
    // Open the second workspace through the native-free service path, then switch
    // back through the REAL project switcher.
    await page.evaluate(async (path) => { await window.desktopApi.codefs.openFolder({ path }) }, second)
    const trustReview = page.locator('.trustflow-dialog')
    await expect(trustReview.getByRole('button', { name: 'Keep read-only', exact: true })).toBeVisible()
    await trustReview.getByRole('button', { name: 'Keep read-only', exact: true }).click()
    await expect(trustReview).toBeHidden()
    await expect(page.locator('.code-workspace-name')).toContainText('sxclaw-fixture', { timeout: 20_000 })
    await page.locator('.code-project-switcher-summary').click()
    const popover = page.locator('.code-project-popover')
    await expect(popover).toBeVisible()
    const firstRow = popover.locator('.code-project-row').filter({ hasText: basename(first) }).first()
    await firstRow.click()
    await expect(page.locator('.code-workspace-path')).toHaveAttribute('title', first, { timeout: 20_000 })

    // Dirty guard: switching is refused before unsaved edits are resolved.
    await expect(page.locator('.code-tree')).toBeVisible({ timeout: 20_000 })
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' ')
    // With an unsaved tab, the switcher shows the reason and refuses the switch.
    await page.locator('.code-project-switcher-summary').click()
    await expect(page.locator('.code-project-popover')).toContainText('Save or close unsaved files')
    const blockedRow = page.locator('.code-project-row').filter({ hasText: basename(second) }).first()
    await expect(blockedRow).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.locator('.code-project-switcher-summary').click()
    await expect(page.locator('.code-project-popover')).toBeVisible()
    // After saving there is no dirty tab, so the second project is selectable.
    const secondRow = page.locator('.code-project-row').filter({ hasText: basename(second) }).first()
    await expect(secondRow).toBeEnabled()
    await secondRow.click()
    await expect(page.locator('.code-workspace-path')).toHaveAttribute('title', second, { timeout: 20_000 })

    // Pin the first project from the landing, reload, and continue it.
    await page.getByRole('button', { name: 'Close folder', exact: true }).click()
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    const firstRecent = page.locator('.code-recent-row').filter({ hasText: basename(first) }).first()
    await firstRecent.getByRole('button', { name: /^Pin project:/u }).click()
    await expect(firstRecent.getByRole('button', { name: /^Unpin project:/u })).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    const offline = page.getByRole('button', { name: /continue offline/i })
    if (await offline.count() > 0 && await offline.first().isVisible().catch(() => false)) await offline.first().click()
    await expect(page.locator('.app-shell')).toBeVisible({ timeout: 45_000 })
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    const pinnedRow = page.locator('.code-recent-row').filter({ hasText: basename(first) }).first()
    await expect(pinnedRow.getByRole('button', { name: /^Unpin project:/u })).toHaveAttribute('aria-pressed', 'true')
    await page.locator('.code-entry-goal', { hasText: /^Continue recent/u }).click()
    await page.locator('.code-entry-run').getByRole('button', { name: 'Open recent project' }).click()
    await expect(page.locator('.code-workspace-path')).toHaveAttribute('title', first, { timeout: 20_000 })
  } finally {
    await closeApp(running)
    await rm(first, { recursive: true, force: true })
    await rm(second, { recursive: true, force: true })
  }
})
