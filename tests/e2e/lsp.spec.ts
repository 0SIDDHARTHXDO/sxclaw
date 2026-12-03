/**
 * REAL language-server UI journey (Milestone 23).
 *
 * The actual application, production IdeService, a real `typescript-language-server`
 * process, the real IPC, Monaco and the Problems panel:
 *
 *   trusted workspace → open src/app.ts → the server handshakes and publishes a
 *   real tsserver diagnostic → Problems shows it with its source → clicking it
 *   reveals the position → the file is fixed IN THE EDITOR → the debounced
 *   didChange makes the server retract the diagnostic.
 *
 * Provisioning (once):
 *   mkdir %TEMP%\sxclaw-lsp-real
 *   npm install --prefix %TEMP%\sxclaw-lsp-real typescript-language-server@5 typescript@5.9.3 --no-save
 * Override with SXCLAW_E2E_LSP_FIXTURE. A missing fixture SKIPS with that command.
 */
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const provisioned = process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real')
const serverShim = join(
  provisioned,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server'
)

test('real TypeScript server: diagnostic in Problems, navigate, fix in the editor clears it', async () => {
  test.skip(!existsSync(serverShim), `LSP fixture not provisioned (${provisioned}); run npm install typescript-language-server@5 typescript@5.9.3 there`)
  test.setTimeout(240_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-lsp-ws-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'lsp-ui', private: true }), 'utf8')
  await writeFile(join(workspace, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }), 'utf8')
  await writeFile(join(workspace, 'src', 'app.ts'), 'const count: number = "not a number"\nconsole.log(count)\n', 'utf8')
  await writeFile(join(workspace, 'src', 'other.ts'), 'export const other = true\n', 'utf8')
  // The server resolves from the workspace's own node_modules/.bin.
  await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })

    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    const row = page.locator('.code-problems-row', { hasText: 'not assignable' }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await expect(row).toHaveAttribute('data-severity', 'error')
    await expect(row).toContainText('app.ts')

    // Navigating the diagnostic lands the cursor on the reported position.
    await row.locator('.code-problems-open').click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'src/app.ts')
    await expect(page.locator('.code-status-bar')).toContainText('Ln 1, Col 7')

    // Fix it in the editor. The debounced didChange must make the real server
    // re-analyse and retract the diagnostic — this is the synchronization proof.
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await page.locator('.code-tree').getByText('other.ts', { exact: true }).click()
    await page.locator('.code-split-pane .monaco-editor').click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('const count: number = 42\nexport { count }\n')
    await expect(page.locator('.code-problems-row', { hasText: 'not assignable' })).toHaveCount(0, {
      timeout: 60_000
    })
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('switching workspaces starts a fresh session instead of reusing a disposed one', async () => {
  test.skip(!existsSync(serverShim), `LSP fixture not provisioned (${provisioned}); run npm install typescript-language-server@5 typescript@5.9.3 there`)
  test.setTimeout(240_000)

  const makeProject = async (label: string, file: string, body: string): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), `sxclaw-lsp-${label}-`))
    await mkdir(join(dir, 'src'), { recursive: true })
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: label, private: true }), 'utf8')
    await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }), 'utf8')
    await writeFile(join(dir, 'src', file), body, 'utf8')
    await cp(join(provisioned, 'node_modules'), join(dir, 'node_modules'), { recursive: true })
    return dir
  }

  const first = await makeProject('switch-a', 'alpha.ts', 'const a: number = "bad a"\nconsole.log(a)\n')
  const second = await makeProject('switch-b', 'beta.ts', 'const b: boolean = "bad b"\nconsole.log(b)\n')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: first } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, first)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('alpha.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    // tsserver names the TYPE, not the literal, so the file label is the discriminator.
    await expect(page.locator('.code-problems-row', { hasText: 'alpha.ts' })).toHaveCount(1, { timeout: 60_000 })

    // Switch workspaces through the real control, then open the other project.
    await page.getByRole('button', { name: 'Close folder', exact: true }).click()
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })
    await openFolder(page, second)
    // Trust is per workspace: the new folder starts untrusted, and the trust gate
    // correctly refuses to launch a server until the user trusts it.
    await expect(trust).toHaveAttribute('data-trust', 'untrusted', { timeout: 15_000 })
    await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('beta.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    // A fresh session in the NEW workspace publishes its own error, and the old
    // workspace's diagnostic is gone rather than carried over.
    await expect(page.locator('.code-problems-row', { hasText: 'beta.ts' })).toHaveCount(1, { timeout: 60_000 })
    await expect(page.locator('.code-problems-row', { hasText: 'alpha.ts' })).toHaveCount(0)
  } finally {
    await closeApp(running, false)
    await rm(first, { recursive: true, force: true }).catch(() => undefined)
    await rm(second, { recursive: true, force: true }).catch(() => undefined)
  }
})
