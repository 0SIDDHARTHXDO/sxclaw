/**
 * E14.1 E2E — "Run current file" through the real managed runner.
 *
 * The editor saves the active file and launches it with the composed environment;
 * the Task panel shows the actual stdout. No shell string is built by the renderer.
 */

import { expect, test } from 'playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('opens a loose C++ folder and runs the compiled program from the desktop toolbar', async () => {
  test.skip(process.env.SXCLAW_TEST_NATIVE !== '1', 'Requires GCC or Clang in the task environment')
  const downloadCompiler = process.env.SXCLAW_TEST_COMPILER_DOWNLOAD === '1'
  test.setTimeout(downloadCompiler ? 900_000 : 120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-cpp-folder-'))
  await writeFile(join(workspace, 'main.cpp'), '#include <iostream>\nint main(){std::cout << "folder-cpp-ok";}\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  try {
    const { page } = running
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page, workspace)
    await expect(page.locator('.code-ide')).toHaveAttribute('data-family', 'desktop')
    if (downloadCompiler) {
      const result = await page.evaluate(async workspacePath => {
        const api = window.desktopApi.projectSetup
        const result = await api.plan({ workspacePath })
        if (!result.ok) throw new Error(result.error.message)
        const entry = result.data.entries.find(item => item.language === 'cpp')
        if (!entry || entry.action !== 'download') throw new Error('Expected a compiler download')
        const planId = result.data.id
        const approved = await api.approve({ planId, approved: true, entryIds: [entry.id], acceptedLicenseIds: [] })
        if (!approved.ok) throw new Error(approved.error.message)
        for (;;) {
          const current = await api.status({ planId })
          if (!current.ok) throw new Error(current.error.message)
          if (current.data.state !== 'running') return current.data.entries.find(item => item.id === entry.id)
          await new Promise(resolve => setTimeout(resolve, 1000))
        }
      }, workspace)
      expect(result, result?.message ?? '').toMatchObject({ state: 'ready' })
    }
    await page.locator('.code-tree').getByText('main.cpp', { exact: true }).click()
    await page.getByRole('button', { name: 'Run project', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('folder-cpp-ok', { timeout: 60_000 })
    const build = await page.evaluate(() => window.desktopApi.codetasks.run({ taskId: 'compile-file:build' }))
    if (!build.ok) throw new Error(build.error.message)
    await expect.poll(async () => page.evaluate(async id => {
      const state = await window.desktopApi.codetasks.getState()
      return state.ok && state.data.runs.find(item => item.id === id)?.state
    }, build.data.id)).toBe('passed')
    const exe = join(workspace, process.platform === 'win32' ? 'main.cpp.exe' : 'main.cpp.out')
    expect(execFileSync(exe, [], { encoding: 'utf8', env: { SystemRoot: process.env.SystemRoot, PATH: '' } })).toBe('folder-cpp-ok')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('runs the active JavaScript file and streams its real output', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-run-file-'))
  await writeFile(join(workspace, 'hello.js'), 'console.log("run-file-ok")\n', 'utf8')
  await writeFile(join(workspace, 'notes.txt'), 'not runnable\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)

    // The task runner reads the SHELL workspace; pin it through the same E2E seam the
    // install journeys use (Playwright cannot drive the native folder dialog).
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })

    // Running workspace code is blocked until the user trusts the workspace; this
    // E2E crosses that real gate exactly as a person does.
    const trustToggle = page.locator('.trust-bar-state')
    await expect(trustToggle).toBeEnabled({ timeout: 15_000 })
    if ((await trustToggle.getAttribute('data-trust')) !== 'trusted') await trustToggle.click()
    await expect(trustToggle).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)

    await page.locator('.code-tree').getByText('hello.js', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'hello.js', { timeout: 25_000 })

    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('console.log("run-file-saved-editor")\n')
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('run-file-saved-editor', { timeout: 30_000 })
    expect(await readFile(join(workspace, 'hello.js'), 'utf8')).toContain('run-file-saved-editor')

    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('console.log("project-menu-saved-editor")\n')
    await page.locator('.code-project-menu-button').click()
    await page.locator('.code-project-menu').getByRole('menuitem', { name: /^Run · hello\.js/u }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('project-menu-saved-editor', { timeout: 30_000 })
    expect(await readFile(join(workspace, 'hello.js'), 'utf8')).toContain('project-menu-saved-editor')

    // A disk conflict must stop execution, not run the external or stale program.
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('// unsaved-conflict')
    await writeFile(join(workspace, 'hello.js'), 'console.log("must-not-run-conflicted-file")\n')
    const before = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? result.data.runs.map(run => run.id) : []
    })
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    const conflict = page.getByRole('dialog', { name: 'File changed on disk' })
    await expect(conflict).toBeVisible()
    await expect(page.locator('.code-run-error')).toContainText('conflict')
    const after = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? result.data.runs.map(run => run.id) : []
    })
    expect(after).toEqual(before)
    expect(await readFile(join(workspace, 'hello.js'), 'utf8')).toContain('must-not-run-conflicted-file')
    await conflict.getByRole('button', { name: 'Reload from disk', exact: true }).click()

    // Unsupported files are refused with a real reason, not a silent no-op.
    await page.locator('.code-tree').getByText('notes.txt', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'notes.txt', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    await expect(page.locator('.code-run-error')).toContainText('no single-file runner', { timeout: 15_000 })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})


test('detects the language from CONTENT when the extension is unknown', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-detect-'))
  // No extension, no shebang ambiguity issues: the editor must sniff this as Python.
  await writeFile(
    join(workspace, 'deploy_script'),
    ['import os', '', 'def run():', '    print("deploying")', '', 'run()', ''].join('\n'),
    'utf8'
  )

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
    await page.locator('.code-tree').getByText('deploy_script', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'deploy_script', { timeout: 25_000 })
    await expect(page.locator('.code-file-lang')).toHaveText('python', { timeout: 15_000 })
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true })
  }
})
test('runs a 128-class Java ledger from the editor', async () => {
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-java-ledger-'))
  const units = Array.from({length:128}, (_, n) => n)
  const source = [
    'class Ledger { public static void main(String[] args) {',
    'int sum = ' + units.map(n => 'Region' + n + '.balance()').join(' + ') + ';',
    'System.out.println("ledger-total=" + sum); }}',
    ...units.map(n => 'class Region' + n + ' { static int balance() {return ' + n + ';} }')
  ].join('\n')
  await writeFile(join(workspace,'Ledger.java'),source)
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  try {
    const {page} = running
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page,workspace)
    await expect(page.locator('.code-ide')).toHaveAttribute('data-family','general')
    await page.locator('.code-tree').getByText('Ledger.java',{exact:true}).click()
    await page.getByRole('button',{name:'Run current file',exact:true}).click()
    await expect(page.locator('.code-tasks-output')).toContainText('ledger-total=8128',{timeout:90_000})
  } finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:5})
  }
})
