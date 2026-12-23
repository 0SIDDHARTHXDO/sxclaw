/**
 * Formatting E2E — the honest path on a machine without Prettier installed:
 * the action reaches the real formatter service and surfaces its install hint,
 * never a fake success and never a silent write.
 */
import { expect, test } from 'playwright/test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

for (const group of ['primary', 'secondary'] as const) {
test(`a delayed formatter in the ${group} editor preserves typing and remains undoable`, async () => {
  test.skip(process.platform !== 'win32', 'Windows npm shim fixture')
  test.setTimeout(180_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-format-race-'))
  await mkdir(join(workspace, 'node_modules/.bin'), { recursive: true })
  await mkdir(join(workspace, 'node_modules/fixture-format'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), '{"name":"format-race","private":true}')
  await writeFile(join(workspace, 'index.ts'), 'const x=1\n')
  await writeFile(join(workspace, 'other.ts'), 'export const untouched = true\n')
  // A controlled external process exercises real formatter IPC and delayed completion;
  // it is deliberately not presented as qualification of Prettier's formatting rules.
  await writeFile(join(workspace, 'node_modules/fixture-format/cli.cjs'), [
    "const fs = require('node:fs'); let input = '';",
    "process.stdin.on('data', chunk => input += chunk);",
    "process.stdin.on('end', () => { fs.writeFileSync('format-started', 'yes');",
    "const timer = setInterval(() => { if (!fs.existsSync('format-release')) return; clearInterval(timer); process.stdout.write(input.replace('const x=1', 'const x = 1;')); }, 30); });"
  ].join('\n'))
  await writeFile(join(workspace, 'node_modules/.bin/prettier.cmd'), '@echo off\r\n"node" "%dp0%\\..\\fixture-format\\cli.cjs" %*\r\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await page.locator('.code-tree').getByText('index.ts', { exact: true }).click()
    if (group === 'secondary') {
      await page.getByRole('button', { name: 'Split right', exact: true }).click()
      await page.locator('.code-tree').getByText('other.ts', { exact: true }).click()
    }
    const pane = page.locator(group === 'secondary' ? '.code-split-pane' : '.code-editor-body[data-group="primary"]')
    const editor = pane.locator('.monaco-editor')
    const lines = pane.locator('.view-lines')
    await expect(editor).toBeVisible({ timeout: 25_000 })
    await pane.getByRole('button', { name: 'Format document', exact: true }).click()
    await expect.poll(() => existsSync(join(workspace, 'format-started'))).toBe(true)
    await editor.click(); await page.keyboard.press('Control+End')
    await page.keyboard.type('// latest typing')
    await writeFile(join(workspace, 'format-release'), 'yes')
    await expect(page.locator('.code-run-error')).toContainText('document changed')
    await expect(lines).toContainText('latest typing')
    await editor.click(); await page.keyboard.press('Shift+Alt+F')
    await expect(lines).toContainText('const x = 1;')
    await expect(lines).toContainText('latest typing')
    await editor.click(); await page.keyboard.press('Control+Z')
    await expect(lines).toContainText('const x=1')
    await page.keyboard.press('Control+S')
    await expect.poll(() => readFile(join(workspace, 'index.ts'), 'utf8')).toContain('latest typing')
    expect(await readFile(join(workspace, 'other.ts'), 'utf8')).toBe('export const untouched = true\n')
    if (group === 'secondary') {
      await expect(page.locator('.code-editor-body[data-group="primary"] .view-lines')).toContainText('untouched')
      await page.screenshot({ path: test.info().outputPath('split-formatting.png') })
    }
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
}

test('Format Document reports a missing formatter honestly', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-format-'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'fmt', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(workspace, 'index.ts'), 'const   x=1\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('index.ts', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'index.ts', { timeout: 25_000 })
    // Format needs the Monaco host loaded (the action sends the live model).
    await expect(page.locator('.code-monaco-host .monaco-editor')).toBeVisible({ timeout: 25_000 })
    await page.getByRole('button', { name: 'Format document', exact: true }).click()
    // Either a real formatter formats it (a machine with Prettier) or the honest
    // missing-tool hint appears. Both are correct; a silent no-op is not.
    await expect(
      page.locator('.code-run-error').filter({ hasText: /Prettier was not found/ })
    ).toBeVisible({ timeout: 20_000 })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})


test('formatter preserves split UTF-8 characters and rejects oversized output without replacing the buffer', async () => {
  test.skip(process.platform !== 'win32', 'uses a Windows project-local formatter fixture')
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-format-integrity-'))
  const scripts = join(root, 'node_modules', 'fixture-format')
  await mkdir(scripts, { recursive: true })
  await mkdir(join(root, 'node_modules', '.bin'), { recursive: true })
  await writeFile(join(root, 'node_modules/.bin/prettier.cmd'), '@echo off\r\n"node" "%dp0%\\..\\fixture-format\\cli.cjs" %*\r\n')
  await writeFile(join(scripts, 'cli.cjs'), [
    "const fs = require('node:fs'); process.stdin.resume();",
    "process.stdin.on('end', () => {",
    "  if (fs.existsSync('large-output')) { process.stdout.write('x'.repeat(2000001)); return }",
    "  const text = Buffer.from('// 🌊 नमस्ते');",
    "  process.stdout.write(text.subarray(0, 5));",
    "  setTimeout(() => process.stdout.write(text.subarray(5)), 100);",
    "});"
  ].join('\n'))
  const file = join(root, 'index.ts')
  await writeFile(file, '// original')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    const { page } = running
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await page.locator('.code-tree').getByText('index.ts', { exact: true }).click()
    const pane = page.locator('.code-editor-body[data-group="primary"]')
    const format = pane.getByRole('button', { name: 'Format document', exact: true })
    await format.click()
    await expect(pane.locator('.view-lines')).toContainText('🌊 नमस्ते', {timeout: 35_000})
    await pane.locator('.monaco-editor').click()
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(file, 'utf8')).toBe('// 🌊 नमस्ते')
    await writeFile(join(root, 'large-output'), 'yes')
    await format.click()
    await expect(page.locator('.code-run-error')).toContainText('original text was preserved', {timeout: 35_000})
    await expect(pane.locator('.view-lines')).toContainText('🌊 नमस्ते')
    expect(await readFile(file, 'utf8')).toBe('// 🌊 नमस्ते')
  } finally {
    await closeApp(running)
    await rm(root, {recursive: true, force: true, maxRetries: 8})
  }
})

test('installs the optional Kotlin formatter and formats an unsaved buffer in the editor', async () => {
  test.skip(process.env.SXCLAW_TEST_KTFMT_INSTALL !== '1', 'Downloads the pinned Windows x64 formatter.')
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-kotlin-format-'))
  const file = join(root, 'Prices.kt')
  const source = 'package qa\nclass Prices{fun total(n:Int):Int{val gross=n * 2;return gross+1}}\n'
  await mkdir(join(root, 'app/src/main'), { recursive: true })
  await writeFile(join(root, 'app/src/main/AndroidManifest.xml'), '<manifest package="qa.prices"/>')
  await writeFile(join(root, 'settings.gradle.kts'), 'rootProject.name = "Prices"\ninclude(":app")\n')
  await writeFile(join(root, 'build.gradle.kts'), 'plugins { id("com.android.application") version "8.7.3" apply false }')
  await writeFile(file, source)
  const instance = await launchApp()
  try {
    const { page } = instance
    await enterApp(page)
    await enterCode(page)
    await page.evaluate(async path => window.desktopApi.codefs.openFolder({ path }), root)
    const dialog = page.locator('.trustflow-dialog')
    await dialog.getByRole('button', { name: 'Trust folder', exact: true }).click()
    const formatter = dialog.locator('.trustflow-row').filter({ hasText: 'Kotlin formatter (ktfmt)' })
    await expect(formatter).toContainText('optional')
    await formatter.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: 'Approve selected tools', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => page.evaluate(async workspacePath => {
      const result = await window.desktopApi.projectSetup.pending({ workspacePath })
      if (!result.ok) throw new Error(result.error.message)
      const dependency = result.data.dependencies.find(row => row.entry.tool === 'ktfmt')
      if (dependency?.entry.state === 'failed') throw new Error(dependency.entry.message ?? 'Kotlin formatter installation failed')
      return dependency?.status
    }, root), { timeout: 120_000 }).toBe('installed')
    await page.locator('.code-tree').getByText('Prices.kt', { exact: true }).click()
    const pane = page.locator('.code-editor-body[data-group="primary"]')
    const editor = pane.locator('.monaco-editor')
    await expect(editor.locator('.view-lines')).toContainText('class Prices')
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText('// unsaved')
    const proof = process.env.SXCLAW_KOTLIN_PROOF
    if (proof) expect(source + '// unsaved\n').toBe(await readFile(join(proof, 'original.kt'), 'utf8'))
    await pane.getByRole('button', { name: 'Format document', exact: true }).click()
    await expect(editor.locator('.view-lines')).toContainText('return gross + 1')
    expect(await readFile(file, 'utf8')).toBe(source)
    await editor.click()
    await page.keyboard.press('Control+s')
    const formatted = 'package qa\n\nclass Prices {\n    fun total(n: Int): Int {\n        val gross = n * 2\n        return gross + 1\n    }\n}\n// unsaved\n'
    await expect.poll(async () => (await readFile(file, 'utf8')).replace(/\r\n/g, '\n')).toBe(formatted)
    if (proof) await writeFile(join(proof, 'sxclaw', 'Prices.kt'), await readFile(file), {flag:'wx'})
  } finally {
    await closeApp(instance)
    await rm(root, { recursive: true, force: true, maxRetries: 8 })
  }
})

test('formats a C++ document using the project style and preserves its executable output', async () => {
  test.skip(process.env.SXCLAW_TEST_CLANG_FORMAT !== '1', 'Requires clang-format and a C++ compiler.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-cpp-format-'))
  const file = join(root, 'main.cpp')
  const original = '#include <cstdio>\nint main(){std::puts("42");return 0;}\n'
  await writeFile(file, original)
  await writeFile(join(root, '.clang-format'), 'BasedOnStyle: LLVM\nIndentWidth: 4\nAllowShortFunctionsOnASingleLine: None\n')
  const instance = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    const { page } = instance
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const close = page.locator('.trustflow-dialog').getByRole('button', {name: 'Close', exact: true})
    await page.addLocatorHandler(close, () => close.click())
    await page.locator('.code-tree').getByText('main.cpp', {exact: true}).click()
    const pane = page.locator('.code-editor-body[data-group="primary"]')
    await pane.getByRole('button', {name: 'Format document', exact: true}).click()
    await expect(pane.locator('.view-line')).toHaveCount(6)
    expect(await readFile(file, 'utf8')).toBe(original)
    await pane.locator('.monaco-editor').click()
    await page.keyboard.press('Control+s')
    const expected = '#include <cstdio>\nint main() {\n    std::puts("42");\n    return 0;\n}\n'
    await expect.poll(async () => (await readFile(file, 'utf8')).replace(/\r\n/g, '\n')).toBe(expected)
    const { execFileSync } = await import('node:child_process')
    const executable = join(root, process.platform === 'win32' ? 'example.exe' : 'example')
    execFileSync(process.env.SXCLAW_TEST_CXX ?? 'g++', [file, '-o', executable], { timeout: 30_000 })
    expect(execFileSync(executable, { encoding: 'utf8', timeout: 10_000 }).trim()).toBe('42')
  } finally {
    await closeApp(instance)
    await rm(root, { recursive: true, force: true, maxRetries: 8 })
  }
})
