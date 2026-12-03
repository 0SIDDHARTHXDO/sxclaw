/**
 * Adaptive IDE screenshot audit (before/after evidence).
 * Usage: node scripts/ui-shots-adaptive.mjs <tag>
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, '.utim_tmp', 'shots')
const tag = process.argv[2] ?? 'adaptive-after'
await mkdir(outDir, { recursive: true })

const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-adaptive-ws-'))
await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'adaptive-fixture', version: '1.0.0', private: true, scripts: { build: 'node -e "console.log(1)"', test: 'node -e "console.log(1)"' } }), 'utf8')
await writeFile(join(workspace, 'index.js'), 'export const answer = 42\n', 'utf8')
await writeFile(join(workspace, 'README.md'), '# Adaptive fixture\n', 'utf8')

const profile = await mkdtemp(join(tmpdir(), 'sxclaw-adaptive-profile-'))
const app = await electron.launch({
  executablePath: join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
  args: [`--user-data-dir=${profile}`, root],
  env: { ...process.env, OPENASSIST_E2E: '1', OPENASSIST_E2E_WORKSPACE: workspace },
  timeout: 120_000
})
const page = await app.firstWindow({ timeout: 120_000 })
const shot = async (name) => {
  await page.waitForTimeout(450)
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window === undefined) return '0x0'
    const [width, height] = window.getContentSize()
    return `${width}x${height}`
  })
  await page.screenshot({ path: join(outDir, `${tag}-${name}.png`) })
  console.log(`shot ${tag}-${name}.png (${size})`)
}

try {
  const offline = page.getByRole('button', { name: /continue offline/i })
  const which = await Promise.race([
    offline.waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'gate').catch(() => 'none'),
    page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'shell').catch(() => 'none')
  ])
  if (which === 'gate') await offline.click({ timeout: 30_000 })
  await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 })
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.locator('.code-root').waitFor({ state: 'visible', timeout: 30_000 })
  await shot('01-smart-entry')
  await page.locator('.code-entry-goal', { hasText: /^Flutter app/u }).click()
  await shot('02-smart-entry-flutter')
  await page.locator('.code-entry-goal', { hasText: /^Create a project/u }).click()

  await page.evaluate(async (path) => { await window.desktopApi.codefs.openFolder({ path }) }, workspace)
  await page.locator('.code-ide').waitFor({ state: 'visible', timeout: 30_000 })
  await page.locator('.code-tree').getByText('index.js', { exact: true }).click()
  await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 30_000 })
  await shot('03-ide-adaptive')
  await page.locator('.code-project-switcher > summary').click()
  await shot('03b-project-library')
  await page.keyboard.press('Escape')
  await page.locator('.code-layout-menu > summary').click()
  await shot('04-layout-menu')
  await page.locator('.code-layout-popover').getByRole('button', { name: 'Review', exact: true }).click()
  await shot('05-layout-review')
  await page.locator('.code-tools > summary').click()
  await shot('06-tools-menu')
  await page.locator('.code-tools > summary').click()

  const themeButton = page.getByRole('button', { name: /theme/i }).first()
  if (await themeButton.count() > 0) {
    await themeButton.click()
    await shot('07-light-theme')
    await themeButton.click()
  }
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1104, 700) })
  await shot('08-min-window')
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(1440, 900) })
  console.log('adaptive shots complete')
} finally {
  await app.close().catch(() => undefined)
  await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
}
