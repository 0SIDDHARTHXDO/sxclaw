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
import { dropdownValues, pickDropdown } from './custom-select'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, openFolder, launchApp } from './harness'

const PROJECT_FILES = ['index.html', 'styles.css', 'src/main.js', 'README.md', '.gitignore', '.editorconfig', '.sxclaw/project.json'] as const

for (const fair of [false,true]) test(fair ? 'District Science Fair opens from the New project wizard' :
  'Full-stack board opens from the New project wizard with development and delivery files', async ({}, info) => {
  test.setTimeout(150_000)
  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-fullstack-ui-'))
  const app = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  try {
    const {page} = app
    await enterApp(page)
    await enterCode(page)
    await page.getByRole('button', { name: /^New project/u }).click()
    const dialog = page.locator('.code-new-project')
    await dialog.getByRole('button',{ name:'Languages & web', exact:true }).click()
    await dialog.locator(fair ? 'input[value="web-fair"]' : 'input[value="web-fullstack"]').check()
    await dialog.locator('#code-new-project-name').fill('orbit')
    await page.screenshot({path:info.outputPath('choose-template.png')})
    await dialog.getByRole('button',{name:'Create project',exact:true}).click()
    await expect(dialog).toBeHidden({timeout:45_000})
    await enterCode(page)
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title','server.cjs',{timeout:30_000})
    for (const file of (fair ? ['server.cjs','public/index.html','schema.sql','check.cjs','store.cjs','build.cjs'] :
      ['server.cjs','public/index.html','schema.sql','test/board.test.cjs','.github/workflows/check.yml','compose.yaml','.sxclaw/rules.json'])) {
      expect(existsSync(join(parent,'orbit',file)),file).toBe(true)
    }
    await page.screenshot({path:info.outputPath('fullstack-workspace.png')})
  } finally {
    await closeApp(app)
    await rm(parent,{recursive:true,force:true,maxRetries:5})
  }
})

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
      await page.keyboard.press('Control+Shift+P')
      await page.locator('.code-palette-input').fill('install .vsix')
      const localInstaller = page.locator('.code-palette-option', { hasText: /install .vsix from device/i })
      if (template === 'python') await expect(localInstaller).toBeVisible()
      else await expect(localInstaller).toHaveCount(0)
      await page.keyboard.press('Escape')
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

test('Windows Forms source layout edits a nested control caption and coordinates', async ({}, info) => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(),'sxclaw-form-layout-'))
  const path = join(root,'MainForm.Designer.cs')
  await writeFile(join(root, 'FormCheck.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0-windows</TargetFramework><UseWindowsForms>true</UseWindowsForms></PropertyGroup></Project>')
  await writeFile(join(root, 'MainForm.cs'), [
    'partial class MainForm : System.Windows.Forms.Form {',
    '  private System.Windows.Forms.Button saveButton;',
    '  private System.Windows.Forms.Panel panel;',
    '  [System.STAThread] static void Main() {',
    '    using var f = new MainForm(); f.InitializeComponent(); f.panel.Width += 40;',
    '    System.Console.WriteLine($"{f.saveButton.Parent == f.panel}|{f.saveButton.Text}|{f.saveButton.Left}|{f.saveButton.Width}|{f.saveButton.Height}");',
    '  }',
    '}'
  ].join('\n'))
  await writeFile(path, [
    'partial class MainForm {',
    '  private void InitializeComponent() {',
    '    this.saveButton = new System.Windows.Forms.Button();',
    '    this.saveButton.Location = new System.Drawing.Point(10, 15);',
    '    this.saveButton.Size = new System.Drawing.Size(120, 30);',
    '    this.saveButton.Text = "Save draft";',
    '    this.panel = new System.Windows.Forms.Panel();',
    '    this.panel.Location = new System.Drawing.Point(12, 24);',
    '    this.panel.Size = new System.Drawing.Size(260, 100);',
    '    this.panel.Controls.AddRange(new System.Windows.Forms.Control[] { this.saveButton });',
    '    this.Controls.Add(this.panel);',
    '  }',
    '}'
  ].join('\n'))
  const r = await launchApp()
  try {
    await enterApp(r.page); await enterCode(r.page)
    await openFolder(r.page,root)
    const trust = r.page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const closeSetup = r.page.locator('.trustflow-dialog').getByRole('button', {name: 'Close', exact: true})
    await r.page.addLocatorHandler(closeSetup, () => closeSetup.click())
    await r.page.locator('.code-tree').getByText('MainForm.Designer.cs',{exact:true}).click()
    await r.page.getByRole('button',{name:'Form layout',exact:true}).click()
    const design = r.page.getByRole('region',{name:'Windows Forms layout'})
    await design.getByRole('button',{name:'Save draft'}).click()
    await design.getByLabel('Anchor Right').check()
    await design.getByLabel('Control caption').fill('Save changes')
    await design.getByRole('button',{name:'Apply caption'}).click()
    await expect(design.getByRole('button',{name:'Save changes'})).toBeVisible()
    const action = design.getByRole('button',{name:'Save changes'})
    const drag = async (target: typeof action, dx:number,dy:number) => {
      const box=await target.boundingBox()
      if(!box) throw Error('Control must be visible')
      const x=box.x+box.width/2,y=box.y+box.height/2
      await r.page.mouse.move(x,y)
      await r.page.mouse.down()
      await r.page.mouse.move(x+dx,y+dy,{steps:5})
      await r.page.mouse.up()
    }
    await drag(action,12,0)
    await expect(design.getByLabel('Control x',{exact:true})).toHaveValue('22')
    await action.press('ArrowRight')
    await expect(design.getByLabel('Control x',{exact:true})).toHaveValue('23')
    await drag(action.locator('.sx-resize-corner'),16,8)
    await expect(design.getByLabel('Control width')).toHaveValue('136')
    await expect(design.getByLabel('Control height')).toHaveValue('38')
    await design.getByLabel('Control x',{exact:true}).fill('25')
    await design.getByRole('button',{name:'Apply layout'}).click()
    await r.page.locator('.code-save-button').click()
    await expect.poll(() => readFile(path,'utf8')).toContain('saveButton.Text = "Save changes"')
    await expect.poll(()=>readFile(path,'utf8')).toContain('Point(25, 15)')
    expect(await readFile(path,'utf8')).toContain('Size(136, 38)')
    if (process.env.SXCLAW_TEST_WINFORMS_DOTNET) {
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      const sdk=process.env.SXCLAW_TEST_WINFORMS_DOTNET
      const options={cwd:tmpdir(),timeout:90_000,windowsHide:true,
        env:{...process.env,MSBUILDDISABLENODEREUSE:'1',DOTNET_CLI_USE_MSBUILD_SERVER:'0',UseSharedCompilation:'false'}}
      await promisify(execFile)(sdk,['build',join(root,'FormCheck.csproj'),'--disable-build-servers'],options)
      const result=await promisify(execFile)(sdk,[join(root,'bin/Debug/net10.0-windows/FormCheck.dll')],options)
      expect(result.stdout.trim().split(/\r?\n/u).at(-1)).toBe('True|Save changes|25|176|38')
    }
    await r.page.screenshot({path:info.outputPath('form-layout.png')})
  } finally { await closeApp(r); await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:250}) }
})

test('WPF grid and stack preview follows source edits and the compiled Windows control tree', async ({}, info) => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-wpf-layout-'))
  const xaml = [
    '<UserControl x:Class="Forms.Dashboard" xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">',
    '  <UserControl.Resources>',
    '    <SolidColorBrush x:Key="ActionBrush" Color="#FF1A4C70"/>',
    '    <ControlTemplate x:Key="Caption" TargetType="Button"><Border Background="{TemplateBinding Background}"><TextBlock Text="{TemplateBinding Content}"/></Border></ControlTemplate>',
    '    <Style x:Key="BaseStyle" TargetType="Button">',
    '      <Setter Property="Background" Value="{StaticResource ActionBrush}"/>',
    '    </Style>',
    '    <Style x:Key="ActionStyle" TargetType="Button" BasedOn="{StaticResource BaseStyle}">',
    '      <Setter Property="Template" Value="{StaticResource Caption}"/>',
    '      <Setter Property="Padding" Value="6,3,8,4"/>',
    '      <Setter Property="Width" Value="99"/>',
    '    </Style>',
    '  </UserControl.Resources>',
    '  <Grid Width="320" Height="100">',
    '    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/></Grid.RowDefinitions>',
    '    <Grid.ColumnDefinitions><ColumnDefinition Width="80"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>',
    '    <TextBlock x:Name="OrderTitle" Text="{Binding Order.Title, FallbackValue=Orders}"/>',
    '    <StackPanel Grid.Column="1" Grid.Row="1" Orientation="Horizontal" x:Name="Actions">',
    '      <Button x:Name="SaveButton" Content="Save draft" Width="120" Height="30" Style="{StaticResource ActionStyle}"/>',
    '    </StackPanel>',
    '  </Grid>',
    '</UserControl>'
  ].join('\n')
  await writeFile(join(root, 'Dashboard.xaml'), xaml)
  await writeFile(join(root, 'Forms.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0-windows</TargetFramework><UseWPF>true</UseWPF></PropertyGroup></Project>')
  await writeFile(join(root, 'Dashboard.cs'), [
    'namespace Forms;',
    'public partial class Dashboard : System.Windows.Controls.UserControl {',
    '  [System.STAThread] public static void Main() {',
    '    var view = new Dashboard(); view.InitializeComponent();',
    '    view.DataContext = new { Order = new { Title = "Invoices" } };',
    '    view.Measure(new System.Windows.Size(320,100)); view.Arrange(new System.Windows.Rect(0,0,320,100)); view.UpdateLayout();',
    '    if (view.OrderTitle.Text != "Invoices" || ((System.Windows.Controls.TextBlock)((System.Windows.Controls.Border)System.Windows.Media.VisualTreeHelper.GetChild(view.SaveButton,0)).Child).Text != "Publish order") throw new System.Exception("Binding mismatch");',
    '    if (view.SaveButton.Background.ToString() != "#FF1A4C70" || view.SaveButton.Padding.Left != 6 || view.SaveButton.Padding.Top != 3 || view.SaveButton.Width != 120) throw new System.Exception("Style mismatch");',
    '    if (view.Actions.Children.Count != 2 || view.Actions.Children[1] is not System.Windows.Controls.CheckBox box || box.Name != "checkBox1") throw new System.Exception("Inserted control missing");',
    '    System.Console.WriteLine($"{view.SaveButton.Content}|{System.Windows.Controls.Grid.GetColumn(view.Actions)}|{view.Actions.Orientation}");',
    '  }',
    '}'
  ].join('\n'))
  const instance = await launchApp()
  try {
    const { page } = instance
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const closeSetup = page.locator('.trustflow-dialog').getByRole('button', { name: 'Close', exact: true })
    await page.addLocatorHandler(closeSetup, () => closeSetup.click())
    await page.locator('.code-tree').getByText('Dashboard.xaml', { exact: true }).click()
    await page.getByRole('button', { name: 'XAML layout', exact: true }).click()
    const preview = page.getByRole('region', { name: 'WPF layout' })
    const stack = preview.locator('[data-wpf-kind="StackPanel"]')
    await expect(stack).toHaveCSS('grid-column-start', '2')
    await expect(stack).toHaveCSS('flex-direction', 'row')
    const button = preview.locator('[data-wpf-kind="Button"]')
    await expect(preview.getByText('Orders', {exact:true})).toBeVisible()
    await preview.getByText('Design data', {exact:true}).click()
    await preview.getByLabel('Sample JSON').fill('{"Order":{"Title":"Invoices"}}')
    await expect(preview.getByText('Invoices', {exact:true})).toBeVisible()
    await preview.getByText('Design data', {exact:true}).click()
    await expect(button.locator('[data-wpf-kind="Border"]')).toHaveCSS('background-color', 'rgb(26, 76, 112)')
    await expect(button).toHaveText('Save draft')
    await expect(button).toHaveCSS('background-color', 'rgb(26, 76, 112)')
    await expect(button).toHaveCSS('padding', '3px 8px 4px 6px')
    await expect(button).toHaveCSS('width', '120px')
    const model = page.locator('.code-monaco-host .monaco-editor').first()
    await button.click()
    const inspector = preview.getByRole('form', { name: 'XAML properties' })
    await inspector.getByLabel('Content').fill('Draft & "review"')
    await inspector.getByLabel('Width').fill('-1')
    await expect(inspector.getByRole('button')).toBeDisabled()
    await inspector.getByLabel('Width').fill('165')
    await inspector.getByRole('button').click()
    await expect(button).toHaveText('Draft & "review"')
    await expect(button).toHaveCSS('width', '165px')
    await model.locator('.view-line').first().click()
    await page.keyboard.press('Control+z')
    await expect(button).toHaveCSS('width','120px')
    await expect(button).toHaveText('Save draft')
    await model.locator('.view-line').first().click()
    await page.keyboard.press('Control+g')
    const buttonLine = xaml.split('\n').findIndex(line => line.includes('Save draft'))
    const column = xaml.split('\n')[buttonLine]!.indexOf('Save draft') + 1
    await page.keyboard.type((buttonLine + 1) + ':' + column)
    await page.keyboard.press('Enter')
    for (const char of 'Save draft') await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.insertText('Publish order')
    await expect(button).toHaveText('Publish order')
    const tools=preview.locator('.sx-design-tools')
    await tools.locator('summary').click()
    await pickDropdown(tools.getByLabel('Container',{exact:true}), {label:'StackPanel · Actions'})
    await pickDropdown(tools.getByLabel('Control',{exact:true}), 'CheckBox')
    await tools.getByRole('button',{name:'Insert CheckBox'}).click()
    await expect(stack.locator('[data-wpf-kind="CheckBox"]')).toHaveCount(1)
    await page.locator('.code-save-button').click()
    await expect.poll(() => readFile(join(root, 'Dashboard.xaml'), 'utf8')).toContain('Content="Publish order"')
    if (process.env.SXCLAW_TEST_WINFORMS_DOTNET) {
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      for (const taskId of ['dotnet:restore', 'dotnet:build', 'dotnet:run']) {
        const runId = await page.evaluate(async taskId => {
          const tasks = window.desktopApi.codetasks
          const catalog = await tasks.detect()
          if (!catalog.ok) throw Error(catalog.error.message)
          if (!catalog.data.tasks.some(task => task.id === taskId)) throw Error('Missing WPF task ' + taskId)
          const result = await tasks.run({ taskId, allowNetwork: taskId === 'dotnet:restore' })
          if (!result.ok) throw Error(result.error.message)
          return result.data.id
        }, taskId)
        await expect.poll(() => page.evaluate(async id => {
          const result = await window.desktopApi.codetasks.getState()
          if (!result.ok) throw Error(result.error.message)
          const run = result.data.runs.find(row => row.id === id)
          if (run?.state === 'failed') throw Error(JSON.stringify(run).slice(-2000))
          return run?.state
        }, runId), { timeout: 90_000 }).toBe('passed')
      }
      const { stdout } = await promisify(execFile)(process.env.SXCLAW_TEST_WINFORMS_DOTNET, ['bin/Debug/net10.0-windows/Forms.dll'], { cwd: root, timeout: 90_000, windowsHide: true })
      expect(stdout.trim().split(/\r?\n/u).at(-1)).toBe('Publish order|1|Horizontal')
      if (process.env.SXCLAW_COMPARE_DEVENV) {
        const { mkdir, copyFile } = await import('node:fs/promises')
        const baseline = join(root, 'baseline')
        await mkdir(baseline)
        for (const name of ['Forms.csproj', 'Dashboard.cs', 'Dashboard.xaml']) {
          await copyFile(join(root, name), join(baseline, name))
        }
        await writeFile(join(baseline, 'Forms.slnx'), '<Solution><Project Path="Forms.csproj"/></Solution>')
        const run = promisify(execFile)
        const options = { cwd: baseline, windowsHide: true, timeout: 90_000, env: { ...process.env, MSBUILDDISABLENODEREUSE: '1', DOTNET_CLI_USE_MSBUILD_SERVER: '0', UseSharedCompilation: 'false' } }
        await run(process.env.SXCLAW_TEST_WINFORMS_DOTNET, ['restore', 'Forms.csproj'], options)
        // Visual Studio can leave build workers alive with the inherited working directory locked.
        await run(process.env.SXCLAW_COMPARE_DEVENV, [join(baseline, 'Forms.slnx'), '/Build', 'Debug', '/Out', join(baseline, 'vs-build.txt')], {
          ...options, cwd: tmpdir()
        })
        const baselineApp = await run(process.env.SXCLAW_TEST_WINFORMS_DOTNET, ['bin/Debug/net10.0-windows/Forms.dll'], options)
        expect(baselineApp.stdout.trim()).toBe('Publish order|1|Horizontal')
        await info.attach('Visual Studio WPF build', { path: join(baseline, 'vs-build.txt'), contentType: 'text/plain' })
      }
    }
  } finally {
    await closeApp(instance)
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
  }
})

test('profile a real .NET loop and open the collected thread samples',async ({},info)=>{
  const root=process.env.SXCLAW_QA_PROFILE_APP
  test.skip(!root,'Requires a compiled Orders.csproj Debug fixture with CalculateTotals() and dotnet-trace.')
  const before=new Set(await readdir(root!))
  const r=await launchApp()
  const page=r.page
  try {
    await enterApp(page); await enterCode(page); await openFolder(page,root!)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    const closeSetup = page.locator('.trustflow-dialog').getByRole('button', {name: 'Close', exact: true})
    await page.addLocatorHandler(closeSetup, () => closeSetup.click())
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if (!catalog.ok) throw Error(catalog.error.message)
    for(const prefix of ['dotnet:run','dotnet:built:','dotnet:trace:']){
      const taskId=catalog.data.tasks.find(t=>t.id.startsWith(prefix))?.id
      if(!taskId) throw Error('Missing '+prefix+' from '+catalog.data.tasks.map(t=>t.id).join(','))
      const start=Date.now()
      const result=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),taskId)
      if(!result.ok) throw Error(result.error.message)
      await expect.poll(()=>page.evaluate(async id=>{
        const state=await window.desktopApi.codetasks.getState()
        if(!state.ok) throw Error(state.error.message)
        const run=state.data.runs.find(t=>t.id===id)
        if(run?.state==='failed') throw Error(JSON.stringify(run).slice(-1000))
        return run?.state
      },result.data.id),{intervals:[200],timeout:60000}).toBe('passed')
      console.log(taskId,Date.now()-start,'ms')
    }
    const file=(await readdir(root!)).find(f=>!before.has(f)&&f.endsWith('.speedscope.json'))
    expect(file).toBeTruthy()
    await page.locator('.code-tree').getByText(file!,{exact:true}).click({timeout:12000})
    await page.getByRole('button',{name:'Thread profile',exact:true}).click()
    const viewer=page.getByRole('region',{name:'Thread samples'})
    await expect(viewer).toBeVisible()
    const threads=viewer.getByLabel('Thread',{exact:true})
    const threadCount = (await dropdownValues(threads)).length
    for(let i=0;i<threadCount;i++){
      await pickDropdown(threads, {index:i})
      if(await viewer.getByText(/CalculateTotals/u).count()) break
    }
    await viewer.getByLabel('Find method').fill('CalculateTotals')
    await expect(viewer.locator('tbody')).toContainText('CalculateTotals')
    await viewer.getByRole('button',{name:'Call tree'}).click()
    const chart=viewer.locator('.sx-profile-flame')
    await expect(chart.locator('button').first()).toBeVisible()
    await chart.locator('button').first().click()
    await expect(viewer.getByRole('navigation',{name:'Call path'}).locator('strong')).toBeVisible()
    await viewer.getByRole('button',{name:'All calls'}).click()
    await viewer.screenshot({path:info.outputPath('thread.png')})
    await viewer.getByRole('button',{name:'Methods'}).click()
    const comparison=viewer.getByLabel('Compare with thread')
    if((await dropdownValues(comparison)).length>1){
      await pickDropdown(comparison, {index:1})
      await expect(viewer.locator('thead')).toContainText('Δ pp')
    }
  }finally{await closeApp(r)}
})

test('Android layout edits an XML widget in Monaco and preserves nearby markup',async ({},info)=>{
  const root=await mkdtemp(join(tmpdir(),'sxclaw-xml-'))
  await mkdir(join(root,'res/layout'),{recursive:true})
  const path=join(root,'res/layout/orders.xml')
  const xml='<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:orientation="vertical" android:layout_width="match_parent" android:layout_height="match_parent">\n<!-- <Button/> -->\n<Button android:text="Save" android:layout_width="wrap_content" android:layout_height="wrap_content"/>\n</LinearLayout>'
  await writeFile(path,xml)
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
  const {page}=running
  try{
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    const tree=page.locator('.code-tree')
    for(const name of ['res','layout','orders.xml']) await tree.getByText(name,{exact:true}).click()
    await page.getByRole('button',{name:'Layout',exact:true}).click()
    const editor=page.getByRole('region',{name:'Android layout editor'})
    await editor.locator('[data-kind=Button]').click()
    await editor.getByLabel('Android text',{exact:true}).fill('Pay & finish')
    await editor.getByRole('button',{name:'Apply text',exact:true}).click()
    await expect(editor.locator('[data-kind=Button]')).toHaveText('Pay & finish')
    await editor.getByRole('button',{name:'Day'}).click()
    await editor.getByRole('button',{name:'Portrait'}).click()
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(path,'utf8')).toBe(xml.replace('Save','Pay &amp; finish'))
    await pickDropdown(editor.getByLabel('Design zoom'), '25')
    await pickDropdown(editor.getByLabel('Design device'), 'all')
    await pickDropdown(editor.getByLabel('Font scale'), '200')
    await editor.getByRole('button',{name:'RTL',exact:true}).click()
    const canvases=editor.locator('.sx-android-screen')
    await expect(canvases).toHaveCount(3)
    await expect(canvases.nth(2)).toHaveAttribute('dir','rtl')
    await expect(canvases.nth(1)).toHaveAttribute('data-night','true')
    await expect(canvases.nth(2)).toHaveCSS('width','1280px')
    await expect(canvases.nth(0).locator('[data-kind=Button]')).toHaveCSS('font-size','28px')
    await editor.getByLabel('Android paddingStart').fill('16dp')
    await editor.getByRole('button',{name:'Apply paddingStart',exact:true}).click()
    for(const button of await editor.locator('[data-kind=Button]').all()) {
      await expect(button).toHaveCSS('padding-right','16px')
      await expect(button).toHaveText('Pay & finish')
    }
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(path,'utf8')).toBe(xml.replace('Save','Pay &amp; finish').replace('wrap_content"/>','wrap_content" android:paddingStart="16dp"/>'))
    await editor.screenshot({path:info.outputPath('layout.png')})
  }finally{
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:8})
  }
})
