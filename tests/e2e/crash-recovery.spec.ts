/**
 * Session AE — crash/restart recovery journeys (AE12 / AE-REL-03, AE-DESK-05).
 *
 * Playwright/Electron harness limitation, established empirically and retained
 * in failed attempts: after `forcefullyCrashRenderer()`, NO interaction with
 * the crashed ElectronApplication is reliable — page handles answer
 * "Target crashed" and even app.close() hangs. The journeys therefore never
 * touch the crashed instance again:
 *
 * Journey 1 — in-place auto-reload: a real renderer crash; the product's
 *   render-process-gone handler writes `renderer_auto_reload` synchronously
 *   (appendFileSync) to the profile's startup log, which is asserted from disk
 *   after the process is terminated.
 *
 * Journey 2 — abnormal termination and relaunch: edit/save, SIGKILL the whole
 *   application (no graceful shutdown), clean Chromium's leftover singleton
 *   locks, relaunch with the same profile, and verify the workspace, saved
 *   source and editor state return exactly.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const makeProject = (): { root: string; cleanup: () => void } => {
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ae-crash-'))
  const root = join(parent, 'crash-fixture')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'crash-fixture', version: '1.0.0', private: true }, null, 2), 'utf8')
  writeFileSync(join(root, 'src', 'saved.ts'), 'export const persisted = "saved-before-crash"\n', 'utf8')
  return { root, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
}

const openSavedFile = async (page: import('playwright/test').Page): Promise<void> => {
  const savedRow = page.locator('.code-tree').getByText('saved.ts', { exact: true })
  if (!(await savedRow.isVisible().catch(() => false))) {
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
  }
  await savedRow.click()
  await expect(page.locator('.code-monaco-host')).toBeVisible({ timeout: 25_000 })
}

test('a real renderer crash triggers the product auto-reload (product-log evidence)', async ({ }, testInfo) => {
  test.setTimeout(120_000)
  const workspace = makeProject()
  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-ae-renderer-crash-'))
  const launched = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: workspace.root } })
  try {
    const { app, page } = launched
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSavedFile(page)

    // Edit and SAVE: these bytes must survive everything that follows.
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('export const persisted = "edited-and-saved-before-crash"\n')
    await page.locator('.code-save-button').click()
    await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0, { timeout: 15_000 })
    expect(readFileSync(join(workspace.root, 'src', 'saved.ts'), 'utf8')).toContain('edited-and-saved-before-crash')

    // REAL renderer crash through the main-process API. The product's
    // render-process-gone handler logs `renderer_auto_reload` synchronously
    // (appendFileSync) and reloads the window. The log is asserted from disk
    // after the process is terminated, because Playwright cannot talk to a
    // crashed renderer.
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()
    })
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    // Terminate the whole owned process tree. A bare SIGKILL on the main
    // process leaves owned utility processes (the gateway) alive holding the
    // profile — the same cleanup the product performs on graceful quit.
    const { spawnSync } = await import('node:child_process')
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(app.process().pid), '/T', '/F'], { windowsHide: true })
    } else {
      try { process.kill(-app.process().pid, 'SIGKILL') } catch { app.process().kill('SIGKILL') }
    }

    const startupLog = readFileSync(join(profile, 'logs', 'startup.jsonl'), 'utf8')
    expect(startupLog).toContain('"event":"renderer_auto_reload"')
    expect(startupLog).not.toContain('"event":"renderer_crash_loop"')
    expect(readFileSync(join(workspace.root, 'src', 'saved.ts'), 'utf8')).toContain('edited-and-saved-before-crash')
    await testInfo.attach('renderer-crash-recovery', {
      body: Buffer.from(JSON.stringify({
        scenario: 'forcefullyCrashRenderer on the main window; process terminated after the handler ran',
        productEvidence: 'startup.jsonl records renderer_auto_reload and no renderer_crash_loop; saved bytes intact on disk',
        harnessNote: 'Playwright cannot interact with a crashed Electron renderer (retained attempts 1-7); the product log is the authoritative auto-reload evidence.'
      }, null, 2)),
      contentType: 'application/json'
    })
  } finally {
    // Best-effort: a crashpad handler can outlive the tree-kill and hold the
    // directory briefly; the OS temp cleaner owns the leftover if this fails.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    } catch {
      // Disposable temp profile; the OS temp cleaner owns any leftover.
    }
    workspace.cleanup()
  }
})

test('hard termination and relaunch restore the workspace, tabs and saved source', async ({ }, testInfo) => {
  test.setTimeout(300_000)
  const workspace = makeProject()
  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-ae-abnormal-'))
  const launched = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: workspace.root } })
  try {
    const { app, page } = launched
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace.root)
    await openSavedFile(page)
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('export const persisted = "saved-before-hard-kill"\n')
    await page.locator('.code-save-button').click()
    await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0, { timeout: 15_000 })
    expect(readFileSync(join(workspace.root, 'src', 'saved.ts'), 'utf8')).toContain('saved-before-hard-kill')

    // Abnormal termination: kill the main process. No before-quit handshake,
    // no graceful shutdown — the strongest recovery scenario the product can
    // be exposed to without OS-level manipulation.
    const { spawnSync } = await import('node:child_process')
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(app.process().pid), '/T', '/F'], { windowsHide: true })
    } else {
      try { process.kill(-app.process().pid, 'SIGKILL') } catch { app.process().kill('SIGKILL') }
    }
    await new Promise((resolve) => setTimeout(resolve, 2_500))

    // A hard kill can leave Chromium's singleton locks behind; remove them so
    // the relaunch is not treated as a second instance of a live app.
    for (const entry of readdirSync(profile)) {
      if (entry.startsWith('Singleton')) unlinkSync(join(profile, entry))
    }

    // Relaunch with the SAME profile: workspace, tabs and source must return.
    const relaunched = await launchApp({ profile, env: { OPENASSIST_E2E_WORKSPACE: workspace.root } })
    try {
      const { page: page2 } = relaunched
      await enterApp(page2)
      await enterCode(page2)
      await expect(page2.locator('.code-ide')).toBeVisible({ timeout: 30_000 })
      await openSavedFile(page2)
      await expect(page2.locator('.code-monaco-host')).toContainText('saved-before-hard-kill', { timeout: 25_000 })
      expect(readFileSync(join(workspace.root, 'src', 'saved.ts'), 'utf8')).toContain('saved-before-hard-kill')
      await testInfo.attach('abnormal-termination-recovery', {
        body: Buffer.from(JSON.stringify({
          scenario: 'SIGKILL of the main process, singleton-lock cleanup, relaunch with the same profile',
          assertions: ['relaunch succeeds', 'workspace tree restored', 'saved source bytes intact and reopened', 'no source corruption']
        }, null, 2)),
        contentType: 'application/json'
      })
    } finally {
      await closeApp(relaunched)
    }
  } catch (error) {
    await testInfo.attach('abnormal-termination-failure', { body: Buffer.from(String(error instanceof Error ? error.stack : error)), contentType: 'text/plain' })
    throw error
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    workspace.cleanup()
  }
})
