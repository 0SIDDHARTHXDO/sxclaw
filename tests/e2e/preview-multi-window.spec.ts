/**
 * Session I — preview ownership is per native project window.
 *
 * Two real IDE windows preview two real projects on independent loopback ports.
 * Closing one preview window or its owning IDE window must not interrupt the
 * other project's preview.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, openSitePreview } from './harness'

const makeSite = async (name: string): Promise<string> => {
  const root = join(await mkdtemp(join(tmpdir(), `sxclaw-preview-${name}-`)), name)
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'index.html'), `<!doctype html><html><head><title>${name}</title></head><body><h1 id="title">${name}</h1></body></html>`, 'utf8')
  return root
}

const enterSecondWindow = async (page: Page): Promise<void> => {
  if (await page.locator('.app-shell').isVisible().catch(() => false)) return
  await enterApp(page)
}

const reachable = async (url: string): Promise<boolean> =>
  await fetch(url).then((response) => response.ok).catch(() => false)

test('reloading and closing the embedded website preserves the editor and releases its server', async () => {
  test.setTimeout(180_000)
  const project = await makeSite('preview-crash')
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, project)
    const preview = await openSitePreview(page)
    const url = preview.url()
    expect(await reachable(url)).toBe(true)

    await page.getByRole('button',{name:'Reload',exact:true}).click()
    await expect(page.frameLocator('iframe[title="Project website"]').locator('#title')).toHaveText('preview-crash')
    expect(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
    await page.getByRole('button',{name:'Close preview'}).click()
    await expect.poll(() => reachable(url), { timeout: 20_000 }).toBe(false)
    await expect(page.locator('.app-shell')).toBeVisible()
    const state = await page.evaluate(async () => await (window as unknown as {
      desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: unknown[] } }> } }
    }).desktopApi.window.getState())
    expect(state.data?.windows.length).toBe(1)
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(project, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('two project windows preview simultaneously; closing one preview never stops the other', async () => {
  test.setTimeout(240_000)
  const projectA = await makeSite('preview-a')
  const projectB = await makeSite('preview-b')
  const running = await launchApp()
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    const secondPromise = app.waitForEvent('window')
    await page.evaluate(async (path) => await (window as unknown as {
      desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
    }).desktopApi.window.openNew({ path }), projectB)
    const second = await secondPromise
    await second.waitForLoadState('domcontentloaded')
    await enterSecondWindow(second)
    await enterCode(second)

    const previewA = await openSitePreview(page)
    const previewB = await openSitePreview(second)
    const urlA = previewA.url()
    const urlB = previewB.url()
    expect(urlA).not.toBe(urlB)
    await expect(previewA.locator('#title')).toHaveText('preview-a')
    await expect(previewB.locator('#title')).toHaveText('preview-b')
    expect(await reachable(urlA)).toBe(true)
    expect(await reachable(urlB)).toBe(true)

    // Closing A's preview window releases only A's server.
    await page.getByRole('button',{name:'Close preview'}).click()
    await expect.poll(() => reachable(urlA), { timeout: 15_000 }).toBe(false)
    expect(await reachable(urlB)).toBe(true)
    await expect(previewB.locator('#title')).toHaveText('preview-b')

    // Reopen A, then close A's IDE window (discard test seam) — B survives.
    const previewA2 = await openSitePreview(page)
    const urlA2 = previewA2.url()
    await page.evaluate(() => { document.title = 'IDE_A' })
    await app.evaluate(({ BrowserWindow }, title) => {
      BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes(title))?.close()
    }, 'IDE_A')
    await expect.poll(async () => await second.evaluate(async () => {
      const state = await (window as unknown as {
        desktopApi: { window: { getState: () => Promise<{ ok: boolean; data?: { windows: unknown[] } }> } }
      }).desktopApi.window.getState()
      return state.data?.windows.length ?? -1
    }), { timeout: 20_000 }).toBe(1)
    await expect.poll(() => reachable(urlA2), { timeout: 20_000 }).toBe(false)
    expect(await reachable(urlB)).toBe(true)
    await expect(previewB.locator('#title')).toHaveText('preview-b')
  } finally {
    await closeApp(running).catch(() => undefined)
    await rm(projectA, { recursive: true, force: true }).catch(() => undefined)
    await rm(projectB, { recursive: true, force: true }).catch(() => undefined)
  }
})
