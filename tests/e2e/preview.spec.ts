/**
 * Static preview through the real UI (Milestone 29).
 *
 * The Preview action starts the real loopback server in main and opens the real
 * preview window (sandboxed, no node integration, navigation pinned to that
 * origin). The assertions are made on the rendered page: the document loaded, the
 * stylesheet applied, the module script ran and its DOM interaction works. Then a
 * raw HTTP request proves the same server refuses to leave the workspace, and
 * closing the window releases the port.
 */
import { pickDropdown } from './custom-select'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, declineWorkspaceSetup, enterApp, enterCode, launchApp, openFolder, openSitePreview } from './harness'

test('Preview renders a real Vite build instead of its root TypeScript source page', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-vite-preview-'))
  await mkdir(join(workspace, 'src'))
  await writeFile(join(workspace, 'index.html'), '<div id="app"></div><script type="module" src="/src/main.ts"></script>')
  await writeFile(join(workspace, 'src', 'main.ts'), 'import "./style.css"; const message: string = "Real Vite build rendered"; document.getElementById("app")!.textContent = message;')
  await writeFile(join(workspace, 'src', 'style.css'), '#app { color: rgb(23, 45, 67); }')
  // Pass the root explicitly; avoid making this disposable directory a native
  // compiler process cwd, which Windows can retain after process exit.
  await promisify(execFile)(process.execPath, [join(process.cwd(), 'node_modules/vite/bin/vite.js'), 'build', workspace], { cwd: process.cwd(), timeout: 60_000 })
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  try {
    await enterApp(running.page)
    await enterCode(running.page)
    await openFolder(running.page, workspace)
    const preview = await openSitePreview(running.page)
    await expect(preview.locator('#app')).toHaveText('Real Vite build rendered')
    await expect(preview.locator('#app')).toHaveCSS('color', 'rgb(23, 45, 67)')
    await running.page.locator('.sx-web-preview').screenshot({ path: test.info().outputPath('vite-built-preview.png') })
    await running.page.getByRole('button', {name:'Close preview'}).click()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('Preview serves the static site, runs its CSS/JS, and cannot leave the folder', async () => {
  test.setTimeout(180_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-preview-ui-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(
    join(workspace, 'index.html'),
    [
      '<!doctype html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="utf-8" />',
      '    <title>Preview fixture</title>',
      '    <link rel="stylesheet" href="./styles.css" />',
      '  </head>',
      '  <body>',
      '    <h1 id="title">Static preview</h1>',
      '    <a href="/guide?from=home" id="guide-link">Guide</a>',
      '    <button id="menu-button" type="button" aria-expanded="false" aria-controls="menu">Menu</button>',
      '    <nav id="menu" hidden><a href="#a">A</a></nav>',
      '    <script type="module" src="./src/main.js"></script>',
      '  </body>',
      '</html>'
    ].join('\n'),
    'utf8'
  )
  // A colour no stylesheet would produce by accident: proves the CSS was fetched.
  await writeFile(join(workspace, 'styles.css'), '#title { color: rgb(12, 34, 56); }', 'utf8')
  await mkdir(join(workspace, 'guide'))
  await writeFile(join(workspace, 'guide', 'index.html'), '<link rel="stylesheet" href="./guide.css"><h1 id="guide">Guide</h1><script src="./guide.js"></script>')
  await writeFile(join(workspace, 'guide', 'guide.css'), '#guide { color: rgb(45, 67, 89); }')
  await writeFile(join(workspace, 'guide', 'guide.js'), 'document.getElementById("guide").textContent = "Nested guide loaded"')
  await writeFile(
    join(workspace, 'src', 'main.js'),
    [
      'const button = document.getElementById("menu-button")',
      'const menu = document.getElementById("menu")',
      'button?.addEventListener("click", () => {',
      '  const open = menu?.hasAttribute("hidden") === true',
      '  if (open) menu?.removeAttribute("hidden")',
      '  else menu?.setAttribute("hidden", "")',
      '  button.setAttribute("aria-expanded", String(open))',
      '})'
    ].join('\n'),
    'utf8'
  )
  // A secret beside the served folder must stay unreachable.
  await writeFile(join(workspace, '..', `preview-secret-${workspace.split(/[\\/]/u).pop()}.txt`), 'TOP-SECRET', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page, app } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
    })
    await enterCode(page)
    await openFolder(page, workspace)

    // The action and the window it opens are both real.
    let preview = await openSitePreview(page)
    expect(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
    const port = Number(new URL(preview.url()).port)
    expect(port).toBeGreaterThan(0)
    const pane = running.page.getByRole('region', {name:'Web preview'})
    const viewport = pane.getByLabel('Preview viewport')
    await viewport.press('Enter')
    await expect(viewport).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('listbox', {name: 'Preview viewport'})).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(viewport).toBeFocused()
    await expect(viewport).toHaveAttribute('data-value', 'fit')
    await pickDropdown(viewport, '390')
    await expect.poll(() => preview.evaluate(() => innerWidth)).toBe(390)
    await pane.getByRole('button', {name:'Expand preview'}).click()
    await expect(pane).toHaveAttribute('data-expanded','true')
    await pane.getByLabel('Local preview path').fill('https://example.invalid')
    await pane.getByRole('button', {name:'Open local path'}).click()
    await expect(pane.getByRole('alert')).toBeVisible()
    await pane.getByLabel('Local preview path').fill('/')
    await pane.getByRole('button', {name:'Open local path'}).click()
    await expect(pane.getByRole('alert')).toHaveCount(0)
    await pickDropdown(pane.getByLabel('Preview viewport'), 'fit')
    await expect.poll(() => running.page.frames().find(frame => frame.name() === 'sxclaw-site-preview')?.url()).toBe(`http://127.0.0.1:${port}/`)
    preview = running.page.frames().find(frame => frame.name() === 'sxclaw-site-preview')!

    await preview.waitForLoadState('domcontentloaded')
    await expect(preview.locator('#title')).toHaveText('Static preview')
    // CSS resolved: the colour comes from the served stylesheet.
    await expect
      .poll(async () => await preview.evaluate(() => getComputedStyle(document.getElementById('title') as HTMLElement).color))
      .toBe('rgb(12, 34, 56)')
    // JS resolved: the module attached its handler and the DOM interaction works.
    await preview.locator('#menu-button').click()
    await expect(preview.locator('#menu-button')).toHaveAttribute('aria-expanded', 'true')
    await expect(preview.locator('#menu')).toBeVisible()
    await preview.locator('#guide-link').click()
    await expect.poll(() => preview.url()).toBe(`http://127.0.0.1:${port}/guide/?from=home`)
    await expect(preview.locator('#guide')).toHaveText('Nested guide loaded')
    await expect(preview.locator('#guide')).toHaveCSS('color', 'rgb(45, 67, 89)')

    // The same server, asked for a path outside the workspace, answers 404.
    const secret = `preview-secret-${workspace.split(/[\\/]/u).pop()}.txt`
    for (const path of ['/../' + secret, '/..%2f' + secret, '/' + secret]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`)
      expect(response.status, path).toBe(404)
      expect(await response.text()).not.toContain('TOP-SECRET')
    }

    // Closing the preview window releases the server.
    await running.page.getByRole('button', {name:'Close preview'}).click()
    await expect
      .poll(async () => await fetch(`http://127.0.0.1:${port}/`).then(() => 'open').catch(() => 'closed'), {
        timeout: 15_000
      })
      .toBe('closed')
  } finally {
    await closeApp(running, false)
    await rm(join(workspace, '..', `preview-secret-${workspace.split(/[\\/]/u).pop()}.txt`), { force: true }).catch(() => undefined)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('New Project static site previews immediately, and a workspace switch stops it', async () => {
  test.setTimeout(180_000)

  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-preview-create-'))
  const projectName = 'preview-site'
  const projectDir = join(parent, projectName)

  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  const { page, app } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })

    await page.getByRole('button', { name: /^New project/u }).click()
    const dialog = page.locator('.code-new-project')
    await expect(dialog).toBeVisible()
    await dialog.locator('input[name="code-new-project-template"][value="web-static"]').check()
    await dialog.locator('#code-new-project-name').fill(projectName)
    await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 30_000 })
    // A freshly created folder opens read-only and raises the trust disclosure, which
    // is modal over the toolbar. Decline it through the real control (previewing a
    // static site needs no project trust) instead of clicking through the backdrop.
    await declineWorkspaceSetup(page)

    // The freshly created template previews with no extra setup.
    const preview = await openSitePreview(page)
    expect(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
    const port = Number(new URL(preview.url()).port)
    await preview.waitForLoadState('domcontentloaded')
    await expect(preview.locator('#menu-button')).toHaveText('Menu')
    // The template's own stylesheet is served and applied.
    await expect
      .poll(async () => await preview.evaluate(() => getComputedStyle(document.body).fontFamily))
      .toContain('system-ui')

    // Switching workspaces closes the preview server it belonged to.
    await page.getByRole('button', { name: 'Close folder', exact: true }).click()
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    await expect
      .poll(async () => await fetch(`http://127.0.0.1:${port}/`).then(() => 'open').catch(() => 'closed'), {
        timeout: 15_000
      })
      .toBe('closed')
    await expect.poll(() => app.windows().filter((candidate) => !candidate.isClosed()).length, { timeout: 15_000 }).toBe(1)
  } finally {
    await closeApp(running, false)
    await rm(parent, { recursive: true, force: true }).catch(() => undefined)
    void projectDir
  }
})
