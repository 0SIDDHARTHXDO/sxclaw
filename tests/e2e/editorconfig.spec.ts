/**
 * `.editorconfig` indentation in the real editor (Master PRD EDT-002).
 *
 * The workspace root carries a config whose base section is 2 spaces and whose `[*.py]`
 * section is 4. Pressing Tab in a Python file must indent by 4, while a TypeScript file in
 * the SAME workspace keeps 2 — which also proves the override is per file, not a global
 * settings mutation. The saved bytes are read back from disk.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('a root .editorconfig overrides indentation per file in the real editor', async () => {
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-editorconfig-'))
  await writeFile(
    join(workspace, '.editorconfig'),
    ['root = true', '', '[*]', 'charset = utf-8', 'indent_style = space', 'indent_size = 2', '', '[*.py]', 'indent_size = 4', ''].join('\n'),
    'utf8'
  )
  await writeFile(join(workspace, 'main.py'), 'def greet():\n    return 1\n\n', 'utf8')
  await writeFile(join(workspace, 'index.ts'), 'const answer = 42\n\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)

    const indentWithTab = async (file: string, typed: string): Promise<void> => {
      await page.locator('.code-tree').getByText(file, { exact: true }).click()
      await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', file, { timeout: 25_000 })
      await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
      await page.locator('.code-monaco-host .monaco-editor').click()
      // End of the (empty) last line, then a single Tab and a word.
      await page.keyboard.press('Control+End')
      await page.keyboard.press('Tab')
      await page.keyboard.type(typed)
      await page.keyboard.press('Control+S')
    }

    await indentWithTab('main.py', 'pass')
    await expect
      .poll(async () => await readFile(join(workspace, 'main.py'), 'utf8'), { timeout: 20_000 })
      .toContain('\n    pass')

    await indentWithTab('index.ts', 'build()')
    await expect
      .poll(async () => await readFile(join(workspace, 'index.ts'), 'utf8'), { timeout: 20_000 })
      .toContain('\n  build()')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
