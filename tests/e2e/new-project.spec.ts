/**
 * New Project → Static website journey (Milestone 22.1).
 *
 * This drives the REAL flow end to end: the landing's "New project" button, the
 * actual dialog, the code-store action, the codefs IPC, CodeWorkspaceService and
 * its disk writes, then the workspace that main opens as a result. Only the OS
 * folder picker is pinned (OPENASSIST_E2E_PICK_FOLDER — a native dialog cannot
 * be driven by Playwright); every other step is production code.
 *
 * Asserted here, in order: the generated files exist on disk with the linked
 * stylesheet/script paths, src/main.js opens in the real Monaco editor with its
 * generated source, and re-creating a name that already holds content is
 * refused with visible copy while the existing files stay byte-identical.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, openFolder, launchApp } from './harness'

const PROJECT_FILES = ['index.html', 'styles.css', 'src/main.js', 'README.md', '.gitignore', '.editorconfig', '.sxclaw/project.json'] as const

for (const [template, entry, family] of [
  ['python', 'main.py', 'Languages & web'],
  ['cpp-cmake', 'src/main.cpp', 'C++ & .NET'],
  ['csharp-framework', 'Program.cs', 'C++ & .NET'],
  ['android-kotlin', 'app/build.gradle.kts', 'Android & Flutter'],
  ['flutter-app', 'lib/main.dart', 'Android & Flutter']
] as const) {
  test(`create ${template} opens its starting file and relevant workspace`, async () => {
    test.setTimeout(180_000)
    const parent = await mkdtemp(join(tmpdir(), 'sxclaw-workflow-ui-'))
    const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
    try {
      const { page } = running
      await enterApp(page); await enterCode(page)
      await page.getByRole('button', { name: /^New project/u }).click()
      const dialog = page.locator('.code-new-project')
      await dialog.getByRole('button', { name: family, exact: true }).click()
      await dialog.locator(`input[value="${template}"]`).check()
      await dialog.locator('#code-new-project-name').fill('sample')
      await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
      await expect(dialog).toBeHidden({ timeout: 60_000 })
      await enterCode(page)
      await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', entry, { timeout: 30_000 })
      expect(existsSync(join(parent, 'sample', entry))).toBe(true)
      if (template === 'android-kotlin') {
        await expect(page.locator('.code-android')).toBeVisible()
        await expect(page.locator('.code-editor-shell')).toContainText('kotlin')
      }
      if (template === 'cpp-cmake' || template === 'csharp-framework') {
        await expect(page.locator('.code-ide')).toHaveAttribute('data-sidebar-side', 'left')
        const side = await page.locator('.code-sidebar').boundingBox()
        const editor = await page.locator('.code-editor-shell').boundingBox()
        expect(side!.x + side!.width).toBeLessThanOrEqual(editor!.x + 1)
        await expect(page.getByRole('tab', { name: 'Build', exact: true })).toBeVisible()
      }
      const activity = page.locator('.code-activity-button[data-tool="extensions"]')
      if (template === 'python') await expect(activity).toBeVisible()
      else await expect(activity).toHaveCount(0)
      await expect(page.locator('.code-ide')).toHaveAttribute('data-family', template === 'python' ? 'general' : family === 'C++ & .NET' ? 'desktop' : 'mobile')
      await expect(page.locator('.code-preview-action')).toHaveCount(0)
      const contextTools = page.locator('.sx-project-context')
      await expect(contextTools).toBeVisible()
      await contextTools.click()
      if (family === 'Android & Flutter') await expect(page.locator('.code-android')).toBeVisible()
      expect(await running.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
      for (const theme of ['dark', 'light']) {
        if (await page.locator('html').getAttribute('data-theme') !== theme) {
          await page.getByRole('button', {name:'Toggle theme', exact:true}).click()
        }
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme)
        await expect(page.locator('.code-editor-shell')).toBeVisible()
        await page.screenshot({path: test.info().outputPath(template + '-' + theme + '.png')})
      }
    } finally {
      await closeApp(running)
      await rm(parent, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
    }
  })
}

test('New Project scaffold writes the static site, opens src/main.js, and refuses to clobber', async () => {
  test.setTimeout(180_000)
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-newproj-'))
  const projectName = 'static-site'
  const projectDir = join(parent, projectName)
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })

    // --- Create the project through the real dialog -------------------------
    await page.getByRole('button', { name: /^New project/u }).click()
    const dialog = page.locator('.code-new-project')
    await expect(dialog).toBeVisible()
    await dialog.locator('input[name="code-new-project-template"][value="web-static"]').check()
    await dialog.locator('#code-new-project-name').fill(projectName)
    await dialog.getByRole('button', { name: 'Create project', exact: true }).click()

    // The scaffold is opened as the workspace by the same service call.
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 30_000 })
    await enterCode(page)

    // --- Files really landed on disk ---------------------------------------
    for (const relative of PROJECT_FILES) {
      expect(existsSync(join(projectDir, ...relative.split('/'))), `${relative} exists`).toBe(true)
    }

    // --- Portable metadata validates and carries no machine paths ----------
    const metadata = JSON.parse(await readFile(join(projectDir, '.sxclaw', 'project.json'), 'utf8')) as {
      schemaVersion: number
      template: { id: string; version: number }
      project: { name: string }
    }
    expect(metadata).toEqual({
      schemaVersion: 1,
      template: { id: 'web-static', version: 1 },
      project: { name: projectName },
      providers: { build: null, run: null, debug: null }
    })
    expect(JSON.stringify(metadata)).not.toContain(projectDir)

    // --- The HTML points at the generated stylesheet and script ------------
    const html = await readFile(join(projectDir, 'index.html'), 'utf8')
    expect(html).toContain('href="./styles.css"')
    expect(html).toContain('src="./src/main.js"')
    expect(html).toContain('<title>static-site</title>')
    // The referenced files are the ones actually written (not dangling links).
    expect(existsSync(join(projectDir, 'styles.css'))).toBe(true)
    expect(existsSync(join(projectDir, 'src', 'main.js'))).toBe(true)

    // --- Open src/main.js in the real editor -------------------------------
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'src/main.js', {
      timeout: 25_000
    })
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    // The generated interaction is what the editor shows, not an empty buffer.
    const generated = await readFile(join(projectDir, 'src', 'main.js'), 'utf8')
    expect(generated).toContain('menu-button')
    expect(generated).toContain('addEventListener("click"')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('menu-button')

    // --- Collision: the same name must be refused, content untouched --------
    // Close the folder through the real control so the landing (the only place
    // the New Project dialog lives) is reachable again.
    await page.getByRole('button', { name: 'Close folder', exact: true }).click()
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })

    // A sentinel proves "not overwritten": if a write slipped through, this text
    // would be replaced by the template's stylesheet.
    const sentinel = '/* sentinel: user content must survive a refused scaffold */\n'
    await writeFile(join(projectDir, 'styles.css'), sentinel, 'utf8')
    const mainBefore = await readFile(join(projectDir, 'src', 'main.js'), 'utf8')

    await page.getByRole('button', { name: /^New project/u }).click()
    const again = page.locator('.code-new-project')
    await expect(again).toBeVisible()
    await again.locator('input[name="code-new-project-template"][value="web-static"]').check()
    await again.locator('#code-new-project-name').fill(projectName)
    await again.getByRole('button', { name: 'Create project', exact: true }).click()

    // The dialog stays open and reports the refusal instead of closing on success.
    await expect(again.locator('.code-dialog-error-card')).toBeVisible({ timeout: 20_000 })
    await expect(again.locator('.code-dialog-error-card .ap-error-why')).toContainText(/not empty/i)
    await expect(again).toBeVisible()
    expect(await readFile(join(projectDir, 'styles.css'), 'utf8')).toBe(sentinel)
    expect(await readFile(join(projectDir, 'src', 'main.js'), 'utf8')).toBe(mainBefore)
  } finally {
    await closeApp(running, false)
    await rm(parent, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('Windows Forms source layout previews direct controls and edits the caption in the editor', async ({}, info) => {
  const root = await mkdtemp(join(tmpdir(),'sxclaw-form-layout-'))
  const path = join(root,'MainForm.Designer.cs')
  await writeFile(path, [
    'partial class MainForm {',
    '  private void InitializeComponent() {',
    '    this.saveButton = new System.Windows.Forms.Button();',
    '    this.saveButton.Location = new System.Drawing.Point(10, 15);',
    '    this.saveButton.Size = new System.Drawing.Size(120, 30);',
    '    this.saveButton.Text = "Save draft";',
    '    this.Controls.Add(this.saveButton);',
    '  }',
    '}'
  ].join('\n'))
  const r = await launchApp()
  try {
    await enterApp(r.page); await enterCode(r.page)
    await openFolder(r.page,root)
    await r.page.locator('.code-tree').getByText('MainForm.Designer.cs',{exact:true}).click()
    await r.page.getByRole('button',{name:'Form layout',exact:true}).click()
    const design = r.page.getByRole('region',{name:'Windows Forms layout'})
    await design.getByRole('button',{name:'Save draft'}).click()
    await design.getByLabel('Control caption').fill('Save changes')
    await design.getByRole('button',{name:'Apply caption'}).click()
    await expect(design.getByRole('button',{name:'Save changes'})).toBeVisible()
    await r.page.locator('.code-save-button').click()
    await expect.poll(() => readFile(path,'utf8')).toContain('saveButton.Text = "Save changes"')
    await r.page.screenshot({path:info.outputPath('form-layout.png')})
  } finally { await closeApp(r); await rm(root,{recursive:true,force:true}) }
})
