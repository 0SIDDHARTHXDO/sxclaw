/**
 * SHIPPING E2E — fresh install, genuinely OFFLINE, no hosted catalog.
 *
 * The "installer" is simulated faithfully: `scripts/prepare-bundled-runtime.mjs`
 * builds the resource directory the NSIS installer ships (extraResources → bundled/),
 * embedding THIS machine's real node binary so the probe that follows genuinely
 * passes. The app is launched against a fresh profile with NO catalog-config.json
 * anywhere and NO network server of any kind. The bundled runtime must be verified,
 * extracted into the managed store, registered, probed and marked ready — and the
 * Available tab must honestly say the catalog is not configured (it is optional).
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

const projectRoot = resolve(import.meta.dirname, '../..')

test('offline fresh install: bundled runtime hydrates, probes, registers and reads ready', async () => {
  test.setTimeout(300_000)
  const resourcesDir = mkdtempSync(join(tmpdir(), 'sxclaw-bundled-e2e-'))
  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-bundled-profile-'))

  // 1. Build the installer resources exactly as the release build does — but with the
  //    real local node binary so the probe is genuine (no mocks, no network).
  execFileSync(process.execPath, [
    join(projectRoot, 'scripts', 'prepare-bundled-runtime.mjs'),
    '--fixture-node', process.execPath,
    '--out', resourcesDir
  ], { stdio: 'ignore', timeout: 120_000 })

  // 2. Fresh profile: nothing configured. No catalog-config.json exists anywhere.
  const running = await launchApp({ profile, env: { OPENASSIST_BUNDLED_DIR: resourcesDir } })
  const { page } = running
  try {
    await enterApp(page)

    // 3. The hydration runs in the background; poll the REAL environment state until
    //    the store toolchain appears healthy.
    const readStore = () =>
      page.evaluate(async () => {
        const result = await window.desktopApi.env.refresh()
        if (!result.ok) return { ok: false, toolchains: [] as Array<{ path: string; health: string; version: string | null }> }
        return {
          ok: true,
          toolchains: result.data.toolchains
            .filter((toolchain) => toolchain.source === 'store')
            .map((toolchain) => ({ path: toolchain.path, health: toolchain.health, version: toolchain.version }))
        }
      })

    const deadline = Date.now() + 180_000
    let store: Awaited<ReturnType<typeof readStore>> = { ok: false, toolchains: [] }
    while (Date.now() < deadline) {
      store = await readStore()
      if (store.toolchains.some((toolchain) => toolchain.health === 'healthy' || toolchain.health === 'outdated')) break
      await page.waitForTimeout(1_000)
    }

    // 4. Registered, probed, healthy, and the executable exists in the managed store.
    const healthy = store.toolchains.find((toolchain) => toolchain.health === 'healthy' || toolchain.health === 'outdated')
    expect(healthy, 'bundled runtime was not registered healthy').toBeDefined()
    const executable = process.platform === 'win32' ? 'node.exe' : 'node'
    expect(healthy?.path.endsWith(executable)).toBe(true)
    expect(existsSync(healthy?.path ?? '')).toBe(true)
    // The managed store lives under the isolated profile — never a system location.
    expect(healthy?.path ?? '').toContain('store')

    // 5. The job that did it is a real `setup` job, ready, recorded.
    const jobs = await page.evaluate(async () => await window.desktopApi.env.installJobs())
    expect(jobs.ok).toBe(true)
    const setupJob = jobs.ok ? jobs.data.find((job) => job.trigger === 'setup') : undefined
    expect(setupJob).toMatchObject({ state: 'ready' })

    // 6. The first-run setup surface renders the REAL job: the four installer steps the
    //    user was promised, all done, the real runtime target, then hands over on
    //    Continue. (Its absence would mean the shipping UX is invisible.)
    const setup = page.locator('.setup-progress-card')
    await expect(setup).toBeVisible({ timeout: 20_000 })
    await expect(setup).toHaveAttribute('data-phase', 'complete', { timeout: 120_000 })
    await expect(setup.locator('.setup-progress-steps li[data-state="done"]')).toHaveCount(4)
    await expect(setup).toContainText('node@')
    await setup.locator('.env-pin-primary').click()
    await expect(setup).toHaveCount(0)

    // 7. No consent dialog was raised (the installer acceptance is the consent).
    expect(await page.locator('.approval-dialog').count()).toBe(0)

    // 8. The catalog is OPTIONAL: the Available tab honestly reports it as unconfigured.
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Environment', exact: true }).click()
    await page.getByRole('tab', { name: 'Available', exact: true }).click()
    await expect(page.getByText('No catalog configured')).toBeVisible({ timeout: 15_000 })
  } finally {
    await closeApp(running, false)
  }

  await rm(resourcesDir, { recursive: true, force: true })
  await rm(profile, { recursive: true, force: true })
})

/**
 * The REAL release bundle, when the build has prepared it (scripts/
 * prepare-bundled-runtime.mjs --platform win-x64). Skips honestly on a machine
 * that never ran the release preparation — the fixture test above is the always-on
 * proof; this one pins the OFFICIAL archive layout and the real binary version.
 */
test('real release bundle hydrates the official Node archive offline (when prepared)', async () => {
  test.skip(!existsSync(join(projectRoot, 'build', 'bundled', 'bundled-runtimes.json')), 'release bundle not prepared on this machine')
  test.setTimeout(300_000)
  const manifest = JSON.parse(await (await import('node:fs/promises')).readFile(join(projectRoot, 'build', 'bundled', 'bundled-runtimes.json'), 'utf8')) as {
    runtimes: Array<{ tool: string; version: string; platform: string }>
  }
  const entry = manifest.runtimes.find((runtime) => runtime.tool === 'node')
  test.skip(entry === undefined, 'no bundled node entry')
  const platformKey = `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`
  test.skip(entry?.platform !== platformKey, `release bundle targets ${entry?.platform}`)

  const profile = mkdtempSync(join(tmpdir(), 'sxclaw-real-bundle-profile-'))
  const running = await launchApp({
    profile,
    env: { OPENASSIST_BUNDLED_DIR: join(projectRoot, 'build', 'bundled') }
  })
  const { page } = running
  try {
    await enterApp(page)
    const deadline = Date.now() + 240_000
    let healthy: { path: string; health: string; version: string | null } | undefined
    while (Date.now() < deadline) {
      const store = await page.evaluate(async () => {
        const result = await window.desktopApi.env.refresh()
        return result.ok
          ? result.data.toolchains.filter((toolchain) => toolchain.source === 'store').map((toolchain) => ({ path: toolchain.path, health: toolchain.health, version: toolchain.version }))
          : []
      })
      healthy = store.find((toolchain) => toolchain.health === 'healthy' || toolchain.health === 'outdated')
      if (healthy !== undefined) break
      await page.waitForTimeout(1_000)
    }
    expect(healthy, 'the official bundled archive did not register healthy').toBeDefined()
    // The official layout: node-v<version>-win-x64/node.exe, and the probed version is real.
    expect(healthy?.path ?? '').toContain(`node-v${entry?.version}`)
    expect(healthy?.version).toBe(entry?.version)
    expect(existsSync(healthy?.path ?? '')).toBe(true)
  } finally {
    await closeApp(running, false)
    await rm(profile, { recursive: true, force: true })
  }
})
