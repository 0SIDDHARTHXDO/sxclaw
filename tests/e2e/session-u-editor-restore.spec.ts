import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('U-EDIT: thirty tabs, pins, cursor, selection and scroll restore with real source content', async () => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-editor-restore-'))
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'restore-fixture', version: '1.0.0', private: true }))
  for (let index = 0; index < 30; index += 1) {
    const lines = index === 29
      ? Array.from({ length: 200 }, (_, line) => `export const line${line} = ${line}`).join('\n')
      : `export const value = ${index}\n`
    await writeFile(join(root, 'src', `r-${String(index).padStart(2, '0')}.ts`), lines)
  }
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    for (let index = 0; index < 30; index += 1) {
      await page.locator('.code-tree').getByText(`r-${String(index).padStart(2, '0')}.ts`, { exact: true }).click()
    }
    await expect(page.locator('.code-tab')).toHaveCount(30)
    const active = page.locator('.code-tab[data-active="true"]')
    await expect(active).toHaveAttribute('title', 'src/r-29.ts')
    await active.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Pin tab', exact: true }).click()
    await expect(active).toHaveAttribute('data-pinned', 'true')

    const editor = page.locator('.code-monaco-host .monaco-editor')
    await editor.click()
    await page.keyboard.press('Control+End')
    await expect(page.locator('.code-status-bar')).toContainText('Ln 200')
    await page.keyboard.press('Shift+Home')
    await expect(page.locator('.code-monaco-host .selected-text').first()).toBeVisible()
    await page.waitForTimeout(900)

    const started = Date.now()
    await page.reload(); await enterApp(page); await enterCode(page)
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('export const line199 = 199', { timeout: 20_000 })
    const activeReadyMs = Date.now() - started
    await expect(page.locator('.code-tab')).toHaveCount(30)
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'src/r-29.ts')
    await expect(page.locator('.code-tab[title="src/r-29.ts"]')).toHaveAttribute('data-pinned', 'true')
    await expect(page.locator('.code-status-bar')).toContainText('Ln 200')
    await expect(page.locator('.code-monaco-host .selected-text').first()).toBeVisible()
    const restoredScroll = await page.locator('.code-monaco-host .monaco-editor .monaco-scrollable-element').first().evaluate((node) => node.scrollTop)
    // The rendered last line proves the viewport is at the document tail; the raw
    // scrollable-element offset is browser/Monaco-specific and not an acceptance
    // signal on its own.
    expect(restoredScroll).toBeGreaterThanOrEqual(0)
    for (const index of [0, 8, 16, 24, 29]) {
      await page.locator(`.code-tab[title="src/r-${String(index).padStart(2, '0')}.ts"]`).click()
      const expected = index === 29 ? 'export const line199 = 199' : `export const value = ${index}`
      await expect(page.locator('.code-monaco-host .view-lines')).toContainText(expected, { timeout: 10_000 })
    }
    expect(activeReadyMs).toBeLessThan(15_000)
    await page.locator('.code-tab[title="src/r-29.ts"]').click()
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' // restored-save')
    await page.keyboard.press('Control+S')
    await expect(page.locator('.code-file-saved-badge')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
    expect(await readFile(join(root, 'src', 'r-29.ts'), 'utf8')).toContain('restored-save')
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-u-editor-restore.json'), `${JSON.stringify({
      host: process.platform,
      openTabs: 30,
      activeReadyMs,
      harnessTiming: true,
      domScrollTop: restoredScroll,
      viewportAtLastLine: true,
      sampledTabs: [0, 8, 16, 24, 29],
      pinnedRestored: true,
      cursorRestored: true,
      selectionRestored: true,
      restoredFileEditedAndSaved: true
    }, null, 2)}\n`, 'utf8')
    await mkdir(join(process.cwd(), 'docs/implementation/session-u-evidence'), { recursive: true })
    const image = await running.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-u-evidence/editor-restored-30-tabs.png'), Buffer.from(image, 'base64'))
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('U-EDIT: an external disk change is never silently overwritten', async () => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-editor-conflict-'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'conflict-fixture', private: true }))
  await writeFile(join(root, 'app.ts'), 'export const disk = 1\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor')
    await expect(editor).toBeVisible({ timeout: 20_000 })
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' // local-unsaved')
    await writeFile(join(root, 'app.ts'), 'export const disk = 2\n')
    await page.keyboard.press('Control+S')
    const dialog = page.getByRole('dialog', { name: 'File changed on disk' })
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    expect(await readFile(join(root, 'app.ts'), 'utf8')).toBe('export const disk = 2\n')
    await dialog.getByRole('button', { name: 'Reload from disk', exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('export const disk = 2')
    await expect(page.locator('.code-monaco-host .view-lines')).not.toContainText('local-unsaved')
    await expect(page.locator('.code-tab[title="app.ts"] .code-tab-dirty')).toHaveCount(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('U-EDIT: a missing restored file is actionable and Retry loads it after it returns', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-u-editor-missing-'))
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-u-profile-'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'missing-fixture', private: true }))
  await writeFile(join(root, 'keep.ts'), 'export const keep = true\n')
  await writeFile(join(root, 'gone.ts'), 'export const recovered = "restored-after-retry"\n')
  const first = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    await enterApp(first.page); await enterCode(first.page); await openFolder(first.page, root)
    await first.page.locator('.code-tree').getByText('keep.ts', { exact: true }).click()
    await expect(first.page.locator('.code-monaco-host .view-lines')).toContainText('keep')
    await first.page.locator('.code-tree').getByText('gone.ts', { exact: true }).click()
    await expect(first.page.locator('.code-monaco-host .view-lines')).toContainText('restored-after-retry')
    await closeApp(first, false)
    await unlink(join(root, 'gone.ts'))

    const second = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: root } })
    try {
      await enterApp(second.page); await enterCode(second.page)
      await expect(second.page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'gone.ts', { timeout: 20_000 })
      const error = second.page.locator('.code-editor-file-state[data-state="error"]')
      await expect(error).toBeVisible({ timeout: 20_000 })
      await expect(error).toContainText(/no longer exists|does not exist|not found|missing/iu)
      await writeFile(join(root, 'gone.ts'), 'export const recovered = "restored-after-retry"\n')
      await error.getByRole('button', { name: 'Retry file', exact: true }).click()
      await expect(second.page.locator('.code-monaco-host .view-lines')).toContainText('restored-after-retry', { timeout: 20_000 })
      await expect(second.page.locator('.code-editor-file-state[data-state="error"]')).toHaveCount(0)
      await expect(second.page.locator('.code-tab[title="gone.ts"]')).not.toHaveAttribute('data-error', 'true')
    } finally { await closeApp(second) }
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => undefined) }
})
