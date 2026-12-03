import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('native window destruction releases its registry without touching destroyed WebContents', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-disposal-'))
  try {
    await enterApp(running.page)
    const primaryId = await running.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.id)
    const opened = await running.page.evaluate(path => window.desktopApi.window.openNew({ path }), workspace)
    expect(opened.ok).toBe(true)
    await running.app.evaluate(({ BrowserWindow }, primaryId) => {
      BrowserWindow.getAllWindows().find(window => window.id !== primaryId)!.destroy()
    }, primaryId)
    await expect.poll(() => running.page.evaluate(async () => {
      const state = await window.desktopApi.window.getState()
      return state.ok ? state.data.windows.length : -1
    })).toBe(1)
    expect(await running.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
    await closeApp(running, false)
    const log = await readFile(join(running.profile, 'logs', 'main.jsonl'), 'utf8')
    expect(log).not.toContain('Object has been destroyed')
    expect(log).not.toContain('uncaught_exception')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
