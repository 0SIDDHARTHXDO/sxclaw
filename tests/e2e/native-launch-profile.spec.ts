import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('S-NDBG: native launch profiles never substitute Node and failed prebuild never launches old output', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-s-native-refusal-'))
  await mkdir(join(root, '.vscode'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'native-refusal', scripts: { fail: 'node -e "process.exit(7)"' } }))
  await writeFile(join(root, '.vscode/launch.json'), JSON.stringify({ version: '0.2.0', configurations: [
    { name: 'Native missing', type: 'lldb-dap', request: 'launch', program: '${workspaceFolder}/build/absent.exe' },
    { name: 'Fail before native', type: 'lldb-dap', request: 'launch', program: '${workspaceFolder}/build/absent.exe', preLaunchTask: 'npm:fail' }
  ] }))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    await enterApp(running.page); await enterCode(running.page); await openFolder(running.page, root)
    const trust = running.page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    const configs = await running.page.evaluate(() => window.desktopApi.dap.launchConfigs())
    expect(configs.ok && configs.data.configs.map((c) => c.language)).toEqual(['native', 'native'])
    const failed = await running.page.evaluate(() => window.desktopApi.dap.launchConfig({ name: 'Fail before native', breakpoints: [] }))
    expect(failed.ok).toBe(false)
    if (!failed.ok) expect(failed.error.code).toBe('E-DEBUG-PRELAUNCH')
    const missing = await running.page.evaluate(() => window.desktopApi.dap.launchConfig({ name: 'Native missing', breakpoints: [] }))
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error.code).toMatch(/^E-NATIVE-/)
    const sessions = await running.page.evaluate(() => window.desktopApi.dap.listSessions())
    expect(sessions.ok && sessions.data.sessions.length).toBe(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
