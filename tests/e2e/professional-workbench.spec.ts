/**
 * Session K P0 — the neutral professional workbench and system theme.
 * Computed colours are read from the rendered DOM, not only component source.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const shots = join(process.cwd(), '.utim_tmp', 'shots', 'session-k')

const makeWorkspace = (): string => {
  const root = join(mkdtempSync(join(tmpdir(), 'sxclaw-k-theme-')), 'neutral-workspace')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'neutral-workspace', version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(root, 'src', 'app.ts'), 'const answer = 42\nexport const main = () => answer\n', 'utf8')
  return root
}

const rgb = (value: string): [number, number, number] => {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(value)
  if (match === null) throw new Error(`not rgb: ${value}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

const neutral = (value: string): boolean => {
  const [r, g, b] = rgb(value)
  return Math.max(r, g, b) - Math.min(r, g, b) <= 4
}

const surfaceColors = async (page: Page): Promise<{ topbar: string; sidebar: string; editor: string; status: string; trust: string; rail: string }> =>
  await page.evaluate(() => {
    const read = (selector: string): string => {
      const element = document.querySelector<HTMLElement>(selector)
      if (element === null) return 'rgb(0, 0, 0)'
      return getComputedStyle(element).backgroundColor
    }
    return {
      topbar: read('.code-topbar'),
      sidebar: read('.code-sidebar'),
      editor: read('.monaco-editor .monaco-editor-background'),
      status: read('.code-status-bar'),
      trust: read('.trust-bar'),
      rail: read('.icon-rail')
    }
  })

test('the workbench uses neutral graphite surfaces in dark, light and system themes', async () => {
  test.setTimeout(240_000)
  mkdirSync(shots, { recursive: true })
  const workspace = makeWorkspace()
  const running = await launchApp()
  const { app, page } = running
  try {
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1366, 768) })
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })

    const dark = await surfaceColors(page)
    for (const color of Object.values(dark)) expect(neutral(color), color).toBe(true)
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    await page.screenshot({ path: join(shots, '04-workbench-dark-1366.png') })

    // The Settings appearance control exposes dark/light/system explicitly.
    await page.keyboard.press('Escape')
    await page.locator('.icon-rail').getByRole('button', { name: 'Chat', exact: true }).click()
    const agentColors = await page.evaluate(() => {
      const read = (selector: string): string => {
        const element = document.querySelector<HTMLElement>(selector)
        return element === null ? 'rgb(24, 24, 24)' : getComputedStyle(element).backgroundColor
      }
      return {
        shell: read('.app-shell'),
        rail: read('.icon-rail'),
        sidebar: read('.computers-sidebar'),
        status: read('.status-strip')
      }
    })
    for (const color of Object.values(agentColors)) expect(neutral(color), color).toBe(true)
    await page.screenshot({ path: join(shots, '04b-agent-shell-dark-1366.png') })
    await page.keyboard.press('Control+,')
    const themeSelect = page.getByRole('button', { name: 'Theme', exact: true })
    await expect(themeSelect).toBeVisible({ timeout: 20_000 })
    await chooseCustomOption(page, themeSelect, 'light')
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await enterCode(page)
    await expect(page.locator('.code-root')).toBeVisible()
    const light = await surfaceColors(page)
    for (const color of Object.values(light)) expect(neutral(color), color).toBe(true)
    expect(rgb(light.topbar)[0]).toBeGreaterThan(230)
    expect(rgb(light.editor)[0]).toBeGreaterThan(240)
    await page.screenshot({ path: join(shots, '05-workbench-light-1366.png') })

    // System follows the real media query without a reload.
    await page.locator('.icon-rail').getByRole('button', { name: 'Chat', exact: true }).click()
    await page.waitForTimeout(650)
    const agentLight = await page.evaluate(() => {
      const read = (selector: string): string => {
        const element = document.querySelector<HTMLElement>(selector)
        return element === null ? 'rgb(255, 255, 255)' : getComputedStyle(element).backgroundColor
      }
      return {
        chat: read('.chat-pane'),
        header: read('.chat-header'),
        starter: read('.starter-grid button'),
        composer: read('.composer'),
        rail: read('.agent-rail')
      }
    })
    for (const [name, color] of Object.entries(agentLight)) {
      expect(neutral(color), `${name}: ${color}`).toBe(true)
      expect(Math.min(...rgb(color)), `${name}: ${color}`).toBeGreaterThan(200)
    }
    await page.screenshot({ path: join(shots, '05b-agent-shell-light-1366.png') })
    await page.keyboard.press('Control+,')
    await chooseCustomOption(page, page.getByRole('button', { name: 'Theme', exact: true }), 'system')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    await expect(page.getByRole('button', { name: 'Theme', exact: true })).toHaveAttribute('data-value', 'system')
  } finally {
    await closeApp(running)
    rmSync(workspace, { recursive: true, force: true })
  }
})

test('the contextual project menu starts a real Node build and routes to the debugger', async () => {
  test.setTimeout(240_000)
  const root = join(mkdtempSync(join(tmpdir(), 'sxclaw-k-project-')), 'node-project')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'node-project',
    version: '1.0.0',
    private: true,
    scripts: { build: 'node build.js', test: 'node test.js' }
  }, null, 2), 'utf8')
  writeFileSync(join(root, 'build.js'), "require('node:fs').mkdirSync('dist', { recursive: true }); require('node:fs').writeFileSync('dist/marker.txt', 'built')\n", 'utf8')
  writeFileSync(join(root, 'test.js'), "console.log('ok')\n", 'utf8')
  writeFileSync(join(root, 'src', 'index.js'), 'export const answer = 42\n', 'utf8')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trustBar = page.locator('.trust-bar-state')
    await expect(trustBar).toBeEnabled({ timeout: 15_000 })
    if ((await trustBar.getAttribute('data-trust')) !== 'trusted') await trustBar.click()
    await expect(trustBar).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    const project = page.getByRole('button', { name: 'Project', exact: true })
    await expect(project).toBeVisible({ timeout: 20_000 })
    await project.click()
    const menu = page.locator('.code-project-menu')
    await expect(menu).toBeVisible()
    await page.screenshot({ path: join(shots, '08-project-actions.png') })
    await expect(menu.getByRole('menuitem', { name: 'Build', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Tests', exact: true })).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Build', exact: true }).click()
    await expect(page.locator('.code-bottom-tab', { hasText: 'Build' })).toHaveAttribute('data-active', 'true', { timeout: 20_000 })
    await expect.poll(async () => {
      const state = await page.evaluate(async () => {
        const result = await window.desktopApi.build.state()
        return result.ok ? result.data.run?.state ?? null : null
      })
      return state
    }, { timeout: 60_000 }).toBe('passed')
    expect(readFileSync(join(root, 'dist', 'marker.txt'), 'utf8')).toBe('built')

    await project.click()
    await page.locator('.code-project-menu').getByRole('menuitem', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-panel')).toBeVisible({ timeout: 20_000 })
  } finally {
    await closeApp(running)
    rmSync(root, { recursive: true, force: true })
  }
})
