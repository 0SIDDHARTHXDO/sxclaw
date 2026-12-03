/**
 * E4 + E8 end-to-end, fully offline: a SIGNED catalog is served over loopback, the
 * app verifies it against the pinned public key, shows the Available tab, the user
 * presses Install, the real consent dialog (shell-level host) asks for runtime.install
 * approval, and the job runs the WHOLE pipeline — download, SHA-256 against the
 * pinned publisher hash, extract, register, probe — finishing `ready`.
 *
 * The fixture artifact embeds THIS machine's node binary, so the probe that follows
 * the install really executes and reports a parsed version.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

const projectRoot = resolve(import.meta.dirname, '../..')

test('E4/E8: signed catalog → pinned-key verification → consent → install reaches ready', async () => {
  test.setTimeout(420_000)
  const outDir = mkdtempSync(join(tmpdir(), 'sxclaw-catalog-e2e-'))
  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-profile-e2e-'))
  const server = createServer(async (req, res) => {
    const name = (req.url ?? '/').replace(/^\//, '').split('?')[0] ?? ''
    const filePath = join(outDir, name)
    try {
      const body = await readFile(filePath)
      res.writeHead(200, { 'content-length': String(body.length) })
      res.end(body)
    } catch {
      res.writeHead(404)
      res.end()
    }
  })
  const port = await new Promise<number>((resolvePort) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolvePort(address === null || typeof address === 'string' ? 0 : address.port)
    })
  })

  try {
    // 1. Publish a SIGNED catalog (fixture artifact embeds the real node binary).
    execFileSync(process.execPath, [
      join(projectRoot, 'scripts', 'catalog-publish.mjs'),
      '--fixture',
      '--fixture-node', process.execPath,
      '--url', `http://127.0.0.1:${port}/catalog.json`,
      '--out', outDir
    ], { stdio: 'ignore', timeout: 120_000 })

    // 2. The app's release config: the publisher's public key, written into the
    //    isolated profile BEFORE launch (the loader reads userData/catalog-config.json).
    await mkdir(profile, { recursive: true })
    const config = JSON.parse(await readFile(join(outDir, 'sxclaw-catalog-config.json'), 'utf8'))
    await writeFile(join(profile, 'catalog-config.json'), JSON.stringify(config))

    const running = await launchApp({ profile })
    const { page } = running
    try {
      await enterApp(page)
      await page.getByRole('tab', { name: 'Settings', exact: true }).click()
      await page.getByRole('tab', { name: 'Environment', exact: true }).click()
      await page.getByRole('tab', { name: 'Available', exact: true }).click()

      // 3. Fetch + verify against the pinned key, then activate.
      await page.getByRole('button', { name: 'Check for updates', exact: true }).click()
      const catalogRow = page.locator('.env-panel table tbody tr').filter({ hasText: 'Node.js fixture' })
      await expect(catalogRow).toBeVisible({ timeout: 60_000 })
      await expect(page.getByText(/Catalog v1 verified against the pinned key/)).toBeVisible({ timeout: 30_000 })

      // 4. Install → the shell-level consent dialog appears (runtime.install).
      await catalogRow.getByRole('button', { name: 'Install', exact: true }).click()
      const dialog = page.locator('.approval-dialog')
      await expect(dialog).toBeVisible({ timeout: 30_000 })
      await expect(dialog).toContainText('runtime.install')
      await dialog.getByRole('button', { name: 'Approve', exact: true }).click()

      // 5. The real pipeline runs; the job row reaches ready (bytes are real).
      const jobRow = page.locator('.env-install-jobs li', { hasText: 'node' }).first()
      await expect(jobRow).toContainText('ready', { timeout: 300_000 })

      // 6. Evidence on disk: the executable exists in the isolated store. The main
      // process owns the store root; ask it for where the artifact landed instead of
      // assuming the profile layout (Electron may append an app-name segment).
      const diagnostic = await page.evaluate(async () => {
        // Re-compose first: getState returns the cached snapshot, which predates the
        // install; refresh re-reads the persisted toolchains the job registered.
        const refreshed = await window.desktopApi.env.refresh()
        const jobs = await window.desktopApi.env.installJobs()
        return {
          refreshOk: refreshed.ok,
          refreshError: refreshed.ok ? null : refreshed.error,
          storePaths: refreshed.ok
            ? refreshed.data.toolchains.filter((toolchain) => toolchain.source === 'store').map((toolchain) => toolchain.path)
            : [],
          allSources: refreshed.ok ? refreshed.data.toolchains.map((toolchain) => `${toolchain.tool}:${toolchain.source}:${toolchain.health}`) : [],
          jobs: jobs.ok ? jobs.data.map((job) => `${job.target}:${job.state}:${job.failureClass ?? ''}`) : []
        }
      })
      console.log('DIAG', JSON.stringify(diagnostic))
      const storeTree = diagnostic.storePaths
      expect(storeTree.length).toBeGreaterThan(0)
      const executable = process.platform === 'win32' ? 'node.exe' : 'node'
      expect(storeTree.some((path) => path.endsWith(executable))).toBe(true)
      expect(existsSync(storeTree[0]!)).toBe(true)
      void join; void readdirSync
    } finally {
      await closeApp(running, false)
    }
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    await rm(outDir, { recursive: true, force: true })
    await rm(profile, { recursive: true, force: true })
  }
})
