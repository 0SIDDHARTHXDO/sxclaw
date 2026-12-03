import { expect, test } from 'playwright/test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('split lint uses unsaved text and discards diagnostics after typing and workspace changes', async () => {
  test.skip(process.platform !== 'win32', 'Windows npm shim fixture')
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-lint-split-'))
  const other = await mkdtemp(join(tmpdir(), 'sxclaw-lint-next-'))
  await mkdir(join(workspace, 'node_modules/.bin'), { recursive: true })
  await mkdir(join(workspace, 'node_modules/fixture-lint'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), '{"name":"lint-split","private":true}')
  await writeFile(join(workspace, 'primary.js'), 'const untouched = true\n')
  await writeFile(join(workspace, 'secondary.js'), 'const saved = true\n')
  await writeFile(join(other, 'secondary.js'), 'const anotherProject = true\n')
  // Controlled external CLI, using the production npm shim, stdin, JSON parser and IPC.
  // This tests document lifecycle, not ESLint's own rules.
  await writeFile(join(workspace, 'node_modules/fixture-lint/cli.cjs'), [
    "const fs = require('node:fs'); const path = require('node:path'); let input = '';",
    "process.stdin.on('data', chunk => input += chunk);",
    "process.stdin.on('end', () => { fs.writeFileSync('lint-started', input);",
    "const timer = setInterval(() => { if (!fs.existsSync('lint-release')) return; clearInterval(timer);",
    "const file = process.argv[process.argv.indexOf('--stdin-filename') + 1];",
    "process.stdout.write(JSON.stringify([{ filePath: path.resolve(file), messages: [{line:1,column:1,severity:2,ruleId:'fixture',message:input.includes('obsolete') ? 'obsolete-result' : 'current-unsaved-result'}] }])); fs.writeFileSync('lint-finished', 'yes'); }, 30); });"
  ].join('\n'))
  await writeFile(join(workspace, 'node_modules/.bin/eslint.cmd'), '@echo off\r\n"node" "%dp0%\\..\\fixture-lint\\cli.cjs" %*\r\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await page.locator('.code-tree').getByText('secondary.js', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await page.locator('.code-tree').getByText('primary.js', { exact: true }).click()
    const pane = page.locator('.code-split-pane')
    const editor = pane.locator('.monaco-editor')
    await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.type('const obsolete = true\n')
    await pane.locator('.code-lint-button').click()
    await expect.poll(() => existsSync(join(workspace, 'lint-started'))).toBe(true)
    await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.type('const latestUnsaved = true\n')
    await writeFile(join(workspace, 'lint-release'), 'yes')
    await expect.poll(() => existsSync(join(workspace, 'lint-finished'))).toBe(true)
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    await pane.locator('.code-lint-button').click()
    const current = page.locator('.code-problems-row', { hasText: 'current-unsaved-result' })
    await expect(current).toHaveCount(1)
    await expect(current).toContainText('secondary.js')
    await expect(page.locator('.code-problems-row', { hasText: 'obsolete-result' })).toHaveCount(0)
    expect(await readFile(join(workspace, 'lint-started'), 'utf8')).toContain('latestUnsaved')
    expect(await readFile(join(workspace, 'secondary.js'), 'utf8')).toBe('const saved = true\n')
    expect(await readFile(join(workspace, 'primary.js'), 'utf8')).toBe('const untouched = true\n')
    await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type('// another edit')
    await expect(current).toHaveCount(0)
    await pane.locator('.code-lint-button').click()
    await expect(current).toHaveCount(1)
    await page.screenshot({ path: test.info().outputPath('split-lint.png') })
    await editor.click(); await page.keyboard.press('Control+S')
    await expect.poll(() => readFile(join(workspace, 'secondary.js'), 'utf8')).toContain('another edit')
    await pane.getByRole('button', { name: 'Close split', exact: true }).click()
    await page.locator('.code-tab[title="primary.js"] .code-tab-close').click()
    await page.locator('.code-tab[title="secondary.js"] .code-tab-close').click()
    await expect(current).toHaveCount(0)
    await page.locator('.code-tree').getByText('secondary.js', { exact: true }).click()
    await page.locator('.code-editor-body[data-group="primary"] .code-lint-button').click()
    await expect(current).toHaveCount(1)
    await page.getByRole('button', { name: 'Close folder', exact: true }).click()
    await expect(page.locator('.code-landing')).toBeVisible()
    await openFolder(page, other)
    await page.locator('.code-tree').getByText('secondary.js', { exact: true }).click()
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    await expect(page.locator('.code-problems-row', { hasText: 'current-unsaved-result' })).toHaveCount(0)
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    await rm(other, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
