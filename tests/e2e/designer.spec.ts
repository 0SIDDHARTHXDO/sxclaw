/**
 * Session I — a real HTML/CSS designer round trip.
 *
 * The project is served by the real per-window preview server, the iframe is
 * sandboxed and script-free, the component tree is parsed from source spans, and
 * every inspector change becomes a reviewed source edit that is written only on
 * Save. The Monaco editor remains mounted beneath the designer overlay.
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, declineWorkspaceSetup, enterApp, enterCode, launchApp, openFolder } from './harness'

const HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Designer fixture</title>
  <link rel="stylesheet" href="./styles.css" />
  <script src="./app.js"></script>
</head>
<body>
  <main id="app" class="shell">
    <h1 id="title">Hello</h1>
    <p id="intro">Designer fixture</p>
    <button id="go" class="btn" onclick="alert('source only')">Go</button>
  </main>
</body>
</html>
`
const CSS = `body { font-family: system-ui, sans-serif; }\n.shell { padding: 24px; }\n.btn { border: 0; padding: 8px 12px; }\n`
const JS = `document.getElementById('go')?.addEventListener('click', () => { window.__ran = true })\n`

const shotsDirectory = join(process.cwd(), '.utim_tmp', 'shots', 'session-i')

const enterSecondWindow = async (page: import('playwright/test').Page): Promise<void> => {
  if (await page.locator('.app-shell').isVisible().catch(() => false)) return
  await enterApp(page)
}

const makeSite = async (): Promise<string> => {
  const root = join(await mkdtemp(join(tmpdir(), 'sxclaw-designer-')), 'designer-site')
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'index.html'), HTML, 'utf8')
  await writeFile(join(root, 'styles.css'), CSS, 'utf8')
  await writeFile(join(root, 'app.js'), JS, 'utf8')
  return root
}

const openDesigner = async (page: import('playwright/test').Page): Promise<void> => {
  await declineWorkspaceSetup(page)
  if (!(await page.locator('.code-designer-panel').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Designer', exact: true }).click()
  }
  await expect(page.locator('.code-designer-panel')).toBeVisible()
  await page.locator('[data-document-path="index.html"]').click()
  await expect(page.locator('.code-designer')).toBeVisible({ timeout: 30_000 })
}

test('HTML designer: real tree, visual selection, text/style edits, undo/redo and source save', async () => {
  test.setTimeout(240_000)
  const workspace = await makeSite()
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await expect(page.locator('.code-activity-bar')).toHaveAttribute('data-workspace-kind', 'web', { timeout: 30_000 })
    await mkdir(shotsDirectory, { recursive: true })
    await openDesigner(page)
    await page.screenshot({ path: join(shotsDirectory, '01-designer-open.png') })

    const frame = page.frameLocator('.code-designer-frame')
    await expect(frame.locator('#title')).toHaveText('Hello', { timeout: 30_000 })
    // The project's script is NOT in the designer preview.
    expect(await frame.locator('body').evaluate(() => (window as unknown as { __ran?: boolean }).__ran ?? false)).toBe(false)

    // Source-derived hierarchy.
    await expect(page.locator('[data-component-tag="main"]')).toBeVisible()
    await expect(page.locator('[data-component-tag="h1"]')).toBeVisible()
    await expect(page.locator('[data-component-tag="button"]')).toBeVisible()

    // Supported toolbox insertion → real source → undo.
    await page.locator('[data-component-tag="main"]').click()
    await page.getByRole('button', { name: 'Insert', exact: true }).click()
    await expect(page.locator('[data-component-tag="h2"]')).toBeVisible({ timeout: 20_000 })
    await expect(frame.getByRole('heading', { level: 2 })).toHaveText('Heading', { timeout: 20_000 })
    await page.locator('button[title="Undo designer change"]').click()
    await expect(page.locator('[data-component-tag="h2"]')).toHaveCount(0, { timeout: 20_000 })

    // Text edit → preview reload → dirty state.
    await page.locator('[data-component-tag="h1"]').click()
    await page.locator('.code-designer-text textarea').fill('Welcome')
    await page.getByRole('button', { name: 'Apply text' }).click()
    await expect(page.locator('.code-designer-dirty')).toBeVisible()
    await expect(frame.locator('#title')).toHaveText('Welcome', { timeout: 20_000 })

    // Inline style through the inspector → computed style in the isolated frame.
    await page.locator('[data-component-tag="button"]').click()
    const background = page.locator('[data-property="style:background-color"] input')
    await background.fill('rgb(12, 34, 56)')
    await background.press('Enter')
    await expect.poll(async () => await frame.locator('#go').evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(12, 34, 56)')

    // Visual selection from the preview drives the tree/inspector.
    await frame.locator('#go').click()
    await expect(page.locator('.code-designer-tree-row[data-active="true"]')).toContainText('button#go')
    await page.screenshot({ path: join(shotsDirectory, '02-designer-edited.png') })

    // Undo/redo a designer transaction.
    await page.locator('button[title="Undo designer change"]').click()
    await expect(page.locator('.code-designer-dirty')).toBeVisible()
    // Redo restores the style edit; then apply a second undo-ready edit only if needed.
    await page.locator('button[title="Redo designer change"]').click()

    // Split/source views are real read-only source views; design returns to canvas.
    await page.locator('.code-designer-modes [data-mode="source"]').click()
    await expect(page.locator('.code-designer-source pre')).toContainText('<h1 id="title">Welcome</h1>')
    await expect(page.locator('.code-designer-canvas')).toHaveCount(0)
    await page.locator('.code-designer-modes [data-mode="split"]').click()
    await expect(page.locator('.code-designer-canvas')).toBeVisible()
    await expect(page.locator('.code-designer-source pre')).toBeVisible()
    await page.locator('.code-designer-modes [data-mode="design"]').click()

    // Viewport and zoom controls change the real frame geometry.
    await page.locator('button[title="Viewport: Mobile"]').click()
    await expect(page.locator('.code-designer-canvas')).toHaveAttribute('data-viewport', 'mobile')
    await page.locator('button[title="Zoom in"]').click()
    await expect(page.locator('.code-designer-zoom')).toHaveText('110%')

    // Save writes the genuine source file and clears the dirty state.
    await page.locator('[data-command="designer-save"]').click()
    await expect(page.locator('.code-designer-dirty')).toHaveCount(0, { timeout: 20_000 })
    const saved = await readFile(join(workspace, 'index.html'), 'utf8')
    expect(saved).toContain('<h1 id="title">Welcome</h1>')
    expect(saved).toContain('<button id="go" class="btn" onclick="alert(\'source only\')" style="background-color: rgb(12, 34, 56);">Go</button>')
    expect(saved).toContain('<script src="./app.js"></script>')
    await page.screenshot({ path: join(shotsDirectory, '03-designer-saved.png') })

    // Reopen the designer: source state survives.
    await page.locator('button[title="Close designer document"]').click()
    await page.locator('[data-document-path="index.html"]').click()
    await expect(page.locator('.code-designer')).toBeVisible({ timeout: 20_000 })
    await page.locator('[data-component-tag="h1"]').click()
    await expect(page.locator('.code-designer-text textarea')).toHaveValue('Welcome')
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('designer save refuses an external edit and a dirty Monaco buffer', async () => {
  test.setTimeout(240_000)
  const workspace = await makeSite()
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await openDesigner(page)
    await page.locator('[data-component-tag="h1"]').click()
    await page.locator('.code-designer-text textarea').fill('Designer version')
    await page.getByRole('button', { name: 'Apply text' }).click()

    // External edit after the designer opened: save must refuse and preserve it.
    await writeFile(join(workspace, 'index.html'), HTML.replace('Designer fixture', 'Externally edited'), 'utf8')
    await page.locator('[data-command="designer-save"]').click()
    await expect(page.locator('.code-designer-message')).toContainText('E-DESIGNER-CONFLICT')
    expect(await readFile(join(workspace, 'index.html'), 'utf8')).toContain('Externally edited')

    // Dirty editor buffer for the same file is also a hard refusal.
    await page.locator('[data-command="designer-discard"]').click()
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('index.html', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(0).click()
    await page.keyboard.type('<!-- unsaved -->')
    await expect(page.locator('.code-file-dirty-badge')).toBeVisible()
    await openDesigner(page)
    await page.locator('[data-component-tag="h1"]').click()
    await page.locator('.code-designer-text textarea').fill('Another designer edit')
    await page.getByRole('button', { name: 'Apply text' }).click()
    await page.locator('[data-command="designer-save"]').click()
    await expect(page.locator('.code-designer-message')).toContainText('E-DESIGNER-DIRTY')
    expect(await readFile(join(workspace, 'index.html'), 'utf8')).toContain('Externally edited')
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('malformed HTML is preserved and enters read-only designer mode', async () => {
  test.setTimeout(180_000)
  const workspace = await makeSite()
  await writeFile(join(workspace, 'broken.html'), '<div><span>unclosed</div>', 'utf8')
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await declineWorkspaceSetup(page)
    await page.getByRole('button', { name: 'Designer', exact: true }).click()
    await expect(page.locator('[data-document-path="broken.html"]')).toBeVisible({ timeout: 30_000 })
    await page.locator('[data-document-path="broken.html"]').click()
    await expect(page.locator('.code-designer')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.code-designer-readonly')).toBeVisible()
    await expect(page.locator('.code-designer-diagnostics')).toContainText('Expected </span>')
    await expect(page.locator('[data-command="designer-save"]')).toBeDisabled()
    expect(await readFile(join(workspace, 'broken.html'), 'utf8')).toBe('<div><span>unclosed</div>')
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('two windows design independent documents on their own preview servers', async () => {
  test.setTimeout(300_000)
  const siteA = await makeSite()
  const siteB = await makeSite()
  const alpha = HTML.replace('<h1 id="title">Hello</h1>', '<h1 id="title">Alpha</h1>')
  const beta = HTML.replace('<h1 id="title">Hello</h1>', '<h1 id="title">Beta</h1>')
  await writeFile(join(siteA, 'index.html'), alpha, 'utf8')
  await writeFile(join(siteB, 'index.html'), beta, 'utf8')
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, siteA)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), siteB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)

    await openDesigner(page)
    await openDesigner(second)
    const frameA = page.frameLocator('.code-designer-frame')
    const frameB = second.frameLocator('.code-designer-frame')
    await expect(frameA.locator('#title')).toHaveText('Alpha', { timeout: 30_000 })
    await expect(frameB.locator('#title')).toHaveText('Beta', { timeout: 30_000 })
    expect(await page.locator('.code-designer-frame').getAttribute('src')).not.toBe(await second.locator('.code-designer-frame').getAttribute('src'))

    await page.locator('[data-component-tag="h1"]').click()
    await page.locator('.code-designer-text textarea').fill('Alpha edited')
    await page.getByRole('button', { name: 'Apply text' }).click()
    await expect(frameA.locator('#title')).toHaveText('Alpha edited', { timeout: 20_000 })
    await expect(frameB.locator('#title')).toHaveText('Beta')

    await page.locator('[data-command="designer-save"]').click()
    await expect(page.locator('.code-designer-dirty')).toHaveCount(0, { timeout: 20_000 })
    expect(await readFile(join(siteA, 'index.html'), 'utf8')).toContain('Alpha edited')
    expect(await readFile(join(siteB, 'index.html'), 'utf8')).toContain('Beta')

    // Closing A's IDE window stops only A's preview server and designer session.
    await page.evaluate(() => { document.title = 'DESIGNER_A' })
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes('DESIGNER_A'))?.close()
    })
    await expect(second.locator('.code-designer')).toBeVisible({ timeout: 20_000 })
    await expect(frameB.locator('#title')).toHaveText('Beta', { timeout: 20_000 })
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(siteA, { recursive: true, force: true }).catch(() => undefined)
    await rm(siteB, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('native window close Save All persists dirty designer source', async () => {
  test.setTimeout(240_000)
  const workspace = await makeSite()
  const choiceFile = join(await mkdtemp(join(tmpdir(), 'sxclaw-designer-choice-')), 'choice.txt')
  await writeFile(choiceFile, 'save', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_CLOSE_CHOICE_FILE: choiceFile } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await openDesigner(page)
    await page.locator('[data-component-tag="h1"]').click()
    await page.locator('.code-designer-text textarea').fill('Saved by close guard')
    await page.getByRole('button', { name: 'Apply text' }).click()
    await expect(page.locator('.code-designer-dirty')).toBeVisible()
    await page.evaluate(() => { document.title = 'DESIGNER_CLOSE' })
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes('DESIGNER_CLOSE'))?.close()
    })
    await expect.poll(async () => await readFile(join(workspace, 'index.html'), 'utf8'), { timeout: 30_000 })
      .toContain('Saved by close guard')
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
