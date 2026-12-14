import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

for (const mode of ['afterDelay', 'onFocusChange'] as const) {
  test(`auto-save ${mode} saves the edited file across tab and split focus changes`, async () => {
    test.setTimeout(180_000)
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-autosave-'))
    await mkdir(join(workspace, '.vscode'))
    await writeFile(join(workspace, '.vscode', 'settings.json'), JSON.stringify({ 'files.autoSave': mode }))
    await writeFile(join(workspace, 'first.js'), '// first\n')
    await writeFile(join(workspace, 'second.js'), '// second\n')
    const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
    const { page } = running
    try {
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, workspace)
      const tree = page.locator('.code-tree')
      await tree.getByText('first.js', { exact: true }).click()
      const primary = page.locator('.code-monaco-host .monaco-editor').first()
      await expect(primary).toBeVisible({ timeout: 25_000 })
      await primary.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.type('// primary-autosaved')
      await tree.getByText('second.js', { exact: true }).click()
      await expect.poll(() => readFile(join(workspace, 'first.js'), 'utf8')).toContain('primary-autosaved')
      expect(await readFile(join(workspace, 'second.js'), 'utf8')).toBe('// second\n')

      await page.getByRole('button', { name: 'Split right', exact: true }).click()
      const secondary = page.locator('.code-split-pane .monaco-editor')
      await expect(secondary).toBeVisible()
      // The primary changes file; the split remains on second.js.
      await tree.getByText('first.js', { exact: true }).click()
      await secondary.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.type('// secondary-autosaved')
      await primary.click()
      await expect.poll(() => readFile(join(workspace, 'second.js'), 'utf8')).toContain('secondary-autosaved')
      expect(await readFile(join(workspace, 'first.js'), 'utf8')).not.toContain('secondary-autosaved')

      // Saving / watcher refresh must preserve the split cursor, not restore its old position.
      await secondary.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.type('-tail')
      await primary.click()
      await expect.poll(() => readFile(join(workspace, 'second.js'), 'utf8')).toContain('secondary-autosaved-tail')
      await page.screenshot({ path: test.info().outputPath(`split-${mode}.png`) })
    } finally {
      await closeApp(running)
      await rm(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    }
  })
}

test('Run current file uses the focused split and saves its actual buffer', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-split-run-'))
  await writeFile(join(workspace, 'primary.js'), 'console.log("wrong-primary-run")\n')
  await writeFile(join(workspace, 'secondary.js'), 'console.log("old-secondary-run")\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await page.locator('.code-tree').getByText('secondary.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await page.locator('.code-tree').getByText('primary.js', { exact: true }).click()
    await page.locator('.code-split-pane .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('console.log("saved-focused-split")\n')
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('saved-focused-split', { timeout: 30_000 })
    expect(await readFile(join(workspace, 'secondary.js'), 'utf8')).toContain('saved-focused-split')
    await expect(page.locator('.code-tasks-output')).not.toContainText('wrong-primary-run')

    if (!(await page.locator('.code-ai-dock').isVisible())) {
      await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    }
    const secondary = page.locator('.code-split-pane .monaco-editor')
    await page.getByText('Attach context', {exact:true}).click()
    const selection = page.getByRole('button', { name: '@selection', exact: true })
    await secondary.click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')
    await expect(selection).toBeEnabled()
    await selection.click()
    await expect(page.locator('.code-ai-chip[title="secondary.js (1 lines)"]')).toBeVisible()
    await secondary.click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('ArrowRight')
    await expect(selection).toBeDisabled()
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveCount(1)
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'secondary.js:1')

    await secondary.click()
    await page.keyboard.press('Control+Shift+P')
    await page.locator('.code-palette-input').fill('Close Active Tab')
    await page.locator('.code-palette-input').press('Enter')
    await expect(page.locator('.code-split-pane')).toHaveCount(0)
    await expect(page.locator('.code-tab[title="primary.js"]')).toBeVisible()
    await expect(page.locator('.code-tab[title="secondary.js"]')).toBeVisible()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('syntax colours, typed waves, split focus, and a reserved-character filename survive both themes', async ({}, info) => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-editor-colour-'))
  const fixtures = {
    'sample#one.py': 'def label(count=42):\n    return "ripple"  # count items\n',
    'CMakeLists.txt': 'project(Water)\nset(LEVEL 42)\nmessage("water") # note\n',
    'Makefile': 'VALUE := 42\nall: result\n\techo "$(VALUE)"\nNEXT := 27 # note\n',
    'screen.dart': 'class Screen { final int depth = 42; final String name = "Water"; }\n',
    'Activity.kt': 'class Activity { val depth = 42; val name = "Water" }\n',
    'Panel.cs': 'class Panel { int depth = 42; string name = "Water"; }\n',
    'app.csproj': '<Project Sdk="Microsoft.NET.Sdk"><!-- note --></Project>\n'
  }
  for (const [name, source] of Object.entries(fixtures)) await writeFile(join(workspace, name), source)
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    const tree = page.locator('.code-tree')
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    const rendered = editor.locator('.view-lines .view-line span[class*="mtk"]')
    const tokenColors = () => rendered.evaluateAll(nodes =>
      [...new Set(nodes.filter(node => node.textContent?.trim()).map(node => getComputedStyle(node).color))])
    for (const theme of ['dark','light']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.getByRole('button',{name:'Toggle theme',exact:true}).click()
      for (const name of Object.keys(fixtures)) {
        await tree.getByText(name,{exact:true}).click()
        await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', name)
        await expect.poll(async () => (await tokenColors()).length, {message:name + ' in ' + theme}).toBeGreaterThanOrEqual(3)
      }
      await tree.getByText('sample#one.py',{exact:true}).click()
      const keyword = rendered.filter({hasText:/^def$/}).first()
      await expect(keyword).toHaveCSS('color', theme === 'dark' ? 'rgb(196, 170, 255)' : 'rgb(102, 57, 157)')
      await page.screenshot({path:info.outputPath('syntax-' + theme + '.png')})
    }
    await page.getByRole('button',{name:'Split right',exact:true}).click()
    const secondary = page.locator('.code-split-pane')
    const input = secondary.locator('.monaco-editor')
    await input.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('# moving water')
    const motion = await secondary.locator('.sx-current-wave').evaluate(async element => {
      const animation = element.getAnimations()[0]
      if (!animation) throw new Error('Typing did not start the editor wave')
      await animation.ready
      const start = getComputedStyle(element).transform
      // Sample painted frames. A timer can fire before the compositor starts on a busy host.
      const deadline = performance.now() + 800
      do {
        await new Promise(resolve => requestAnimationFrame(resolve))
      } while (performance.now() < deadline &&
        (getComputedStyle(element).transform === start || Number(animation.currentTime) < 100))
      return {start, end:getComputedStyle(element).transform, animations:element.getAnimations().length}
    })
    const ribbon = secondary.locator('.sx-editor-current')
    const origin = () => ribbon.evaluate(node => node.style.getPropertyValue('--sx-wave-origin'))
    const firstOrigin = await origin()
    expect(firstOrigin).toMatch(/%$/)
    await page.keyboard.type('!')
    await expect.poll(() => secondary.locator('.sx-caret-wake').evaluate(el => el.getAnimations().length)).toBe(1)
    await expect.poll(origin).not.toBe(firstOrigin)
    await page.keyboard.press('Backspace')
    expect(motion.animations).toBe(1)
    expect(motion.start).not.toBe(motion.end)
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(join(workspace,'sample#one.py'),'utf8')).toContain('# moving water')
    await expect(secondary.locator('.code-editor-surface')).not.toHaveAttribute('data-editing','true')
    await page.emulateMedia({reducedMotion:'reduce'})
    await expect(page.locator('html')).toHaveAttribute('data-motion','reduced')
    await page.keyboard.type(' quietly')
    expect(await secondary.locator('.sx-current-wave').evaluate(el => el.getAnimations().length)).toBe(0)
    await expect(secondary.locator('.sx-caret-wake')).toBeHidden()
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(join(workspace,'sample#one.py'),'utf8')).toContain('moving water quietly')
  } finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:8})
  }
})

test('nested EditorConfig indentation is applied in both editor groups', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(),'sxclaw-indentation-'))
  await mkdir(join(workspace,'src'))
  await writeFile(join(workspace,'.editorconfig'),'root = true\n[*]\nindent_style = space\nindent_size = 2\n')
  await writeFile(join(workspace,'src/.editorconfig'),'[*.js]\nindent_size = 6\n')
  await writeFile(join(workspace,'main.js'),'// root\n')
  await writeFile(join(workspace,'src/nested.js'),'// nested\n')
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    const tree = page.locator('.code-tree')
    await tree.getByText('main.js',{exact:true}).click()
    const primary = page.locator('.code-monaco-host .monaco-editor').first()
    await primary.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Tab')
    await page.keyboard.type('// root style')
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(join(workspace,'main.js'),'utf8')).toContain('\n  // root style')
    if (!await tree.getByText('nested.js',{exact:true}).isVisible()) await tree.getByText('src',{exact:true}).click()
    await tree.getByText('nested.js',{exact:true}).click()
    await page.getByRole('button',{name:'Split right',exact:true}).click()
    const secondary = page.locator('.code-split-pane .monaco-editor')
    await secondary.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Tab')
    await page.keyboard.type('// nested style')
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(join(workspace,'src/nested.js'),'utf8')).toContain('\n      // nested style')
  } finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:8})
  }
})
