import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator } from 'playwright/test'
import { contrastRatio, parseCssColor } from '../../apps/renderer/src/contrast/contrast-ratio'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const palettes = {
  dark: { canvas: 'rgb(23, 25, 28)', workspace: 'rgb(28, 31, 35)', elevated: 'rgb(43, 48, 55)', input: 'rgb(28, 31, 35)', text: 'rgb(232, 234, 237)', primary: 'rgb(62, 62, 66)', panel: 'rgb(34, 38, 43)' },
  light: { canvas: 'rgb(244, 245, 247)', workspace: 'rgb(255, 255, 255)', panel: 'rgb(244, 245, 247)', elevated: 'rgb(255, 255, 255)', input: 'rgb(255, 255, 255)', text: 'rgb(36, 36, 36)', primary: 'rgb(58, 58, 58)' }
} as const

async function readable(locator: Locator, minimum = 4.5): Promise<void> {
  const sample = await locator.evaluate(element => {
    let node: Element | null = element
    let background = ''
    while (node !== null) {
      const candidate = getComputedStyle(node).backgroundColor
      if (candidate !== 'rgba(0, 0, 0, 0)' && candidate !== 'transparent') { background = candidate; break }
      node = node.parentElement
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')!
    const rgb = (value: string): string => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
      return `rgb(${red}, ${green}, ${blue})`
    }
    return { foreground: rgb(getComputedStyle(element).color), background: rgb(background) }
  })
  const foreground = parseCssColor(sample.foreground)
  const background = parseCssColor(sample.background)
  expect(foreground, JSON.stringify(sample)).not.toBeNull()
  expect(background, JSON.stringify(sample)).not.toBeNull()
  expect(contrastRatio(foreground!, background!), JSON.stringify(sample)).toBeGreaterThanOrEqual(minimum)
}

test('Cursor-neutral IDE colours reach the real shell, dialogs, portals and editor in both themes', async ({}, testInfo) => {
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-obsidian-'))
  await writeFile(join(workspace, 'index.js'), 'export const answer = 42\n', 'utf8')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const [theme, palette] of Object.entries(palettes)) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        await page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const panel = 'panel' in palette ? palette.panel : palette.workspace
      await expect(page.locator('.app-shell')).toHaveCSS('background-color', palette.canvas)
      await expect(page.locator('.app-shell')).toHaveCSS('color', palette.text)
      await expect(page.locator('.chat-pane')).toHaveCSS('background-color', palette.workspace)
      await expect(page.locator('.agent-rail')).toHaveCSS('background-color', panel)
      await expect(page.locator('.right-panel')).toHaveCSS('background-color', panel)
      await expect(page.locator('.composer')).toHaveCSS('background-color', palette.input)
      await expect(page.locator('.agent-rail-new')).toHaveCSS('background-color', palette.primary)
      await readable(page.locator('.agent-rail-new'))
      await readable(page.locator('.empty-chat h1'))

      // Exercise a portal opened by the actual composer, not only a mounted fixture.
      await page.getByRole('button', { name: 'Execution mode', exact: true }).click()
      const list = page.getByRole('listbox', { name: 'Execution mode', exact: true })
      await expect(list).toBeVisible()
      const popup = page.locator('[data-ap-dropdown-popup="true"]:not([aria-hidden="true"])')
      await expect(popup).toHaveCSS('background-color', palette.elevated)
      await expect(popup).toHaveCSS('color', palette.text)
      await readable(list.getByRole('option', { name: 'Chat — talk only', exact: true }))
      await page.screenshot({ path: testInfo.outputPath(`obsidian-${theme}-composer-menu.png`) })
      await list.press('Escape')
      await expect(list).toHaveCount(0)

      // A global dialog must inherit the same palette without hijacking startup.
      const downloads = page.locator('.status-strip').getByRole('button', { name: 'Downloads', exact: true })
      await expect(downloads).toBeVisible()
      expect(await downloads.evaluate(button => {
        const launcher = button.getBoundingClientRect()
        const footer = button.closest('footer')!.getBoundingClientRect()
        return launcher.top >= footer.top && launcher.bottom <= footer.bottom
      })).toBe(true)
      await downloads.click()
      const installer = page.getByRole('dialog', { name: 'Installer', exact: true })
      await expect(installer).toBeVisible()
      await expect(installer).toHaveCSS('color', palette.text)
      await readable(installer.getByRole('heading', { name: 'Installer', exact: true }))
      await page.keyboard.press('Escape')
      await expect(installer).toHaveCount(0)
    }

    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor').first()).toBeVisible({ timeout: 25_000 })
    for (const [theme, palette] of Object.entries(palettes)) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        await page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
      }
      await expect(page.locator('.code-monaco-host .monaco-editor').first()).toHaveCSS('background-color', palette.workspace)
      await page.keyboard.press('Control+Shift+P')
      const command = page.locator('.code-palette')
      await expect(command).toBeVisible()
      await expect(command).toHaveCSS('background-color', palette.elevated)
      await expect(page.locator('.code-palette-input')).toHaveCSS('color', palette.text)
      await page.screenshot({ path: testInfo.outputPath(`obsidian-${theme}-editor-palette.png`) })
      await page.keyboard.press('Escape')
      await expect(command).toBeHidden()
    }
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
