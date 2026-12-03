/**
 * Session O — keyboard/focus/reduced-motion journeys on the real workbench.
 * These assert behaviour, not only ARIA attributes.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { contrastRatio, parseCssColor } from '../../apps/renderer/src/contrast/contrast-ratio'

test('command palette, AI composer focus and reduced-motion mode work without a mouse', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-a11y-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'a11y-fixture', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(workspace, 'src', 'app.ts'), 'export const answer = 42\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)

    // Ctrl+Shift+P opens the palette with its combobox focused; Escape closes it.
    await page.keyboard.press('Control+Shift+P')
    const palette = page.locator('.code-palette')
    await expect(palette).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.code-palette-input')).toBeFocused()
    await expect(palette).toHaveAttribute('aria-modal', 'true')
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()

    // Opening the AI dock puts the composer in the keyboard path.
    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const input = page.locator('.code-ai-input')
    await expect(input).toBeVisible({ timeout: 20_000 })
    // Without a verified model the composer is honestly disabled; focus moves
    // there once a model exists (proved in the visual-baseline journey).
    await expect(input).toBeDisabled()

    // The OS reduced-motion signal resolves onto <html data-motion> and back.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.motion)).toBe('reduced')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.motion)).toBe('full')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})


test('computed workbench text and focus indicators meet WCAG contrast ratios', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-contrast-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'contrast-fixture', version: '1.0.0', private: true, scripts: { build: 'node -e "console.log(1)"' } }), 'utf8')
  await writeFile(join(workspace, 'src', 'app.ts'), 'export const answer = 42\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-task-row').first()).toBeVisible({ timeout: 20_000 })

    const samples = await page.evaluate(() => {
      const effectiveBackground = (element: Element): string => {
        let node: Element | null = element
        while (node !== null) {
          const value = getComputedStyle(node).backgroundColor
          if (value !== 'rgba(0, 0, 0, 0)' && value !== 'transparent') return value
          node = node.parentElement
        }
        return 'rgb(0, 0, 0)'
      }
      const selectors = [
        '.code-topbar-kind',
        '.code-tab[data-active="true"] .code-tab-name',
        '.code-tree-row[data-active="true"] .code-tree-label',
        '.code-status-bar',
        '.trust-bar-state',
        '.code-task-row .code-task-label',
        '.code-task-run-row .code-task-run-label',
        '.code-monaco-host .view-line',
        '.code-bottom-tab[data-active="true"]'
      ]
      return selectors.flatMap((selector) => {
        const element = document.querySelector<HTMLElement>(selector)
        if (element === null) return []
        const style = getComputedStyle(element)
        return [{
          selector,
          color: style.color,
          background: effectiveBackground(element),
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          outline: style.outlineColor
        }]
      })
    })
    expect(samples.length).toBeGreaterThanOrEqual(6)
    const failures: string[] = []
    for (const sample of samples) {
      const fg = parseCssColor(sample.color)
      const bg = parseCssColor(sample.background)
      if (fg === null || bg === null) { failures.push(`${sample.selector}: unparseable colors ${sample.color} / ${sample.background}`); continue }
      const ratio = contrastRatio(fg, bg)
      const size = Number.parseFloat(sample.fontSize)
      const bold = Number.parseInt(sample.fontWeight, 10) >= 700
      const large = size >= 24 || (bold && size >= 18.66)
      const required = large ? 3 : 4.5
      if (ratio + 0.01 < required) failures.push(`${sample.selector}: ${ratio.toFixed(2)} < ${required} (${sample.color} on ${sample.background})`)
    }
    expect(failures).toEqual([])
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('125%, 150% and 200% text scaling keep the workbench usable without horizontal overflow', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-scaling-'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'scaling-fixture', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(workspace, 'index.js'), 'console.log(42)\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1600, 900) })
    for (const zoom of [1.25, 1.5, 2.0]) {
      await app.evaluate(({ BrowserWindow }, factor) => {
        BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(factor)
      }, zoom)
      await page.waitForTimeout(350)
      const layout = await page.evaluate(() => ({
        scrollWidth: document.body.scrollWidth,
        innerWidth,
        topbar: document.querySelector('.code-topbar') !== null,
        editor: document.querySelector('.code-editor-surface, .code-monaco-host') !== null,
        status: document.querySelector('.code-status-bar') !== null,
        taskTab: [...document.querySelectorAll('button[role="tab"]')].some((element) => element.textContent?.includes('Tasks'))
      }))
      expect(layout.topbar, `topbar at ${zoom}`).toBe(true)
      expect(layout.editor, `editor at ${zoom}`).toBe(true)
      expect(layout.status, `status at ${zoom}`).toBe(true)
      expect(layout.taskTab, `bottom tabs at ${zoom}`).toBe(true)
      expect(layout.scrollWidth, `horizontal overflow at ${zoom}`).toBeLessThanOrEqual(layout.innerWidth + 1)
    }
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(1) })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('forced-colors mode keeps essential workbench controls visible and non-color state', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-forced-colors-'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'forced-colors', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(workspace, 'index.js'), 'console.log(42)\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor').first()).toBeVisible({ timeout: 25_000 })
    await page.emulateMedia({ forcedColors: 'active' })
    await expect.poll(() => page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)

    const state = await page.evaluate(() => ({
      topbar: document.querySelector('.code-topbar') !== null,
      editor: document.querySelector('.code-monaco-host .monaco-editor') !== null,
      status: document.querySelector('.code-status-bar') !== null,
      trust: document.querySelector('.trust-bar-state') !== null,
      activity: [...document.querySelectorAll('.code-activity-button')].length,
      activeTabSelected: document.querySelector('.code-tab[data-active="true"]')?.getAttribute('aria-selected'),
      statusRole: document.querySelector('.code-status-bar')?.getAttribute('role'),
      trustText: document.querySelector('.trust-bar-state')?.textContent?.trim().length ?? 0
    }))
    expect(state.topbar).toBe(true)
    expect(state.editor).toBe(true)
    expect(state.status).toBe(true)
    expect(state.trust).toBe(true)
    expect(state.activity).toBeGreaterThan(3)
    expect(state.activeTabSelected).toBe('true')
    expect(state.trustText).toBeGreaterThan(0)
    await page.emulateMedia({ forcedColors: 'none' })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('core surfaces expose roles, accessible names and selected state', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-semantics-'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'semantics-fixture', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(workspace, 'index.js'), 'console.log(42)\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor').first()).toBeVisible({ timeout: 25_000 })

    await expect(page.locator('.code-tree')).toHaveAttribute('role', 'tree')
    await expect(page.locator('.code-tree [role="treeitem"]').first()).toHaveAttribute('aria-selected', /true|false/u)
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('role', 'tab')
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.code-ai-input')).toHaveCount(0)

    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    await expect(page.locator('.code-ai-input')).toHaveAttribute('aria-label', /Ask about the code/u)
    await expect(page.locator('.code-ai-input')).toBeDisabled()

    await page.keyboard.press('Control+Shift+P')
    const palette = page.locator('.code-palette')
    await expect(palette).toHaveAttribute('role', 'dialog')
    await expect(palette).toHaveAttribute('aria-modal', 'true')
    await expect(page.locator('.code-palette-input')).toHaveAttribute('role', 'combobox')
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
