/**
 * Bounded `.vscode/settings.json` compatibility (Session L).
 *
 * The workspace file uses JSONC comments and a trailing comma. Its supported
 * editor settings must override the user defaults (and `.editorconfig`) for the
 * real Monaco model; the saved bytes prove the behavior, not just a badge.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('a supported .vscode/settings.json applies real editor behavior without executing project code', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-vscode-settings-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(
    join(workspace, '.editorconfig'),
    ['root = true', '', '[*]', 'indent_style = space', 'indent_size = 2', ''].join('\n'),
    'utf8'
  )
  await writeFile(
    join(workspace, '.vscode', 'settings.json'),
    [
      '{',
      '  // Workspace editor settings, not executable configuration.',
      '  "editor.tabSize": 4,',
      '  "editor.insertSpaces": true,',
      '  "editor.defaultFormatter": "esbenp.prettier-vscode",',
      '}'
    ].join('\n'),
    'utf8'
  )
  await writeFile(join(workspace, 'index.ts'), 'const answer = 42\n\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.ts', { exact: true }).click()
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Tab')
    await page.keyboard.type('build()')
    await page.keyboard.press('Control+S')
    await expect
      .poll(async () => await readFile(join(workspace, 'index.ts'), 'utf8'), { timeout: 20_000 })
      .toContain('\n    build()')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})

test('a real .vscode/tasks.json process task runs with cwd/env and reports unsupported entries', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-vscode-tasks-'))
  await mkdir(join(workspace, '.vscode'), { recursive: true })
  await writeFile(
    join(workspace, '.vscode', 'tasks.json'),
    [
      '{',
      '  "version": "2.0.0",',
      '  "tasks": [',
      '    {',
      '      "label": "Build fixture",',
      '      "type": "process",',
      '      "command": "node",',
      '      "args": ["${workspaceFolder}/build.js", "from-task"],',
      '      "options": { "env": { "FIXTURE_MODE": "env-ok" } }',
      '    },',
      '    { "label": "Shell reviewed", "type": "shell", "command": "echo no" },',
      '    { "label": "Variable refused", "type": "process", "command": "node", "args": ["${file}"] }',
      '  ]',
      '}'
    ].join('\n'),
    'utf8'
  )
  await writeFile(
    join(workspace, 'build.js'),
    "require('node:fs').mkdirSync('dist', { recursive: true }); require('node:fs').writeFileSync('dist/task-marker.txt', `${process.argv[2]}:${process.env.FIXTURE_MODE}`)\n",
    'utf8'
  )
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trustBar = page.locator('.trust-bar-state')
    await expect(trustBar).toBeEnabled({ timeout: 15_000 })
    if ((await trustBar.getAttribute('data-trust')) !== 'trusted') await trustBar.click()
    await expect(trustBar).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    const row = page.locator('.code-task-row', { hasText: '[tasks.json] Build fixture' })
    await expect(row).toBeVisible({ timeout: 30_000 })
    const shellRow = page.locator('.code-task-row', { hasText: '[tasks.json] Shell reviewed' })
    await expect(shellRow).toBeVisible({ timeout: 20_000 })
    await expect(shellRow.locator('.code-task-shell')).toBeVisible()
    await expect(page.locator('.code-task-notes')).toContainText('Variable ${file} is not supported', { timeout: 20_000 })
    await row.locator('.code-task-run').click()
    await expect.poll(async () => {
      const result = await page.evaluate(async () => await window.desktopApi.codetasks.getState())
      return result.ok ? result.data.runs[0]?.state ?? null : null
    }, { timeout: 60_000 }).toBe('passed')
    expect(await readFile(join(workspace, 'dist', 'task-marker.txt'), 'utf8')).toBe('from-task:env-ok')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
