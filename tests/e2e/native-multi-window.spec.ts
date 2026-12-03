import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'

test('S-WIN: closing an actual native build window leaves another window Node debugger running', async () => {
  test.setTimeout(180000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real MSVC needed for the native half of this journey.')
  const nativeRoot = await mkdtemp(join(tmpdir(), 'sxclaw-s-native-window-'))
  const nodeRoot = await mkdtemp(join(tmpdir(), 'sxclaw-s-node-window-'))
  await writeFile(join(nativeRoot, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(NativeWindow LANGUAGES CXX)\nadd_executable(native main.cpp)\n')
  await writeFile(join(nativeRoot, 'main.cpp'), 'int main(){return 0;}\n')
  await writeFile(join(nodeRoot, 'package.json'), JSON.stringify({ name: 'node-window', private: true }))
  await writeFile(join(nodeRoot, 'app.js'), 'setInterval(() => {}, 1000)\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: nativeRoot, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  try {
    const page = running.page
    await enterApp(page); await enterCode(page); await openFolder(page, nativeRoot)
    if (await page.locator('.trust-bar-state').getAttribute('data-trust') !== 'trusted') await page.locator('.trust-bar-state').click()
    expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
    const next = running.app.waitForEvent('window')
    await page.evaluate((path) => window.desktopApi.window.openNew({ path }), nodeRoot)
    const nodePage = await next; await nodePage.waitForLoadState('domcontentloaded')
    if (!await nodePage.locator('.app-shell').isVisible()) await enterApp(nodePage)
    await enterCode(nodePage)
    if (await nodePage.locator('.trust-bar-state').getAttribute('data-trust') !== 'trusted') await nodePage.locator('.trust-bar-state').click()
    const debug = await nodePage.evaluate(() => window.desktopApi.dap.launch({ adapterId: 'node-inspector', program: 'app.js', args: [], stopOnEntry: false, breakpoints: [] }))
    expect(debug.ok).toBe(true)
    for (const action of ['configure', 'build'] as const) {
      const result = await page.evaluate((action) => window.desktopApi.env.developmentAction({ kind: 'cmake', project: '', action, configuration: 'Debug', generator: 'Ninja' }), action)
      expect(result.ok).toBe(true)
      if (!result.ok) throw new Error(result.error.message)
      await expect.poll(async () => {
        const state = await page.evaluate(() => window.desktopApi.codetasks.getState())
        return state.ok ? state.data.runs.find((r) => r.id === result.data.id)?.state : 'error'
      }, { timeout: 60000 }).toBe('passed')
    }
    const selectedB = await nodePage.evaluate(() => window.desktopApi.env.toolchainSelections())
    expect(selectedB.ok && selectedB.data.entries.find((e) => e.role === 'msvc')?.source).toBe('auto')
    await page.close()
    const still = await nodePage.evaluate(() => window.desktopApi.dap.listSessions())
    expect(still.ok && still.data.sessions.find((s) => debug.ok && s.id === debug.data.id)?.state).toBe('running')
    if (debug.ok) await nodePage.evaluate((sessionId) => window.desktopApi.dap.control({ sessionId, action: 'disconnect' }), debug.data.id)
  } finally { await closeApp(running); await rm(nativeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); await rm(nodeRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
