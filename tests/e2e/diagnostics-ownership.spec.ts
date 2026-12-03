/**
 * Cross-feature diagnostics ownership (Milestone 26.1).
 *
 * The Problems panel is shared by two independent producers: the ESLint service
 * (on demand, per file) and a real language server (continuous, per open document).
 * This journey proves they coexist without overwriting each other:
 *
 *   app.ts (real tsserver error) + bad.js (real ESLint error) in ONE workspace
 *   → both rows visible, each labelled with its own source
 *   → fixing the TypeScript file removes only the TypeScript row
 *   → the ESLint row for the untouched file stays.
 *
 * Requires both fixtures:
 *   %TEMP%\sxclaw-eslint-real   (npm install eslint@9 --no-save)
 *   %TEMP%\sxclaw-lsp-real      (npm install typescript-language-server@5 typescript@5.9.3 --no-save)
 * Missing fixtures SKIP with the commands above.
 */
import { cp, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const eslintFixture = process.env.SXCLAW_E2E_ESLINT_FIXTURE ?? join(tmpdir(), 'sxclaw-eslint-real')
const lspFixture = process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real')
const eslintShim = join(eslintFixture, 'node_modules', '.bin', process.platform === 'win32' ? 'eslint.cmd' : 'eslint')
const lspShim = join(lspFixture, 'node_modules', '.bin', process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server')

test('ESLint and language-server diagnostics coexist in Problems and clear independently', async () => {
  test.skip(!existsSync(eslintShim), `ESLint fixture missing (${eslintFixture}); run: npm install eslint@9 --no-save there`)
  test.skip(!existsSync(lspShim), `LSP fixture missing (${lspFixture}); run: npm install typescript-language-server@5 typescript@5.9.3 --no-save there`)
  test.setTimeout(240_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-ownership-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'ownership', private: true }), 'utf8')
  await writeFile(join(workspace, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }), 'utf8')
  await writeFile(join(workspace, 'src', 'app.ts'), 'const count: number = "not a number"\nconsole.log(count)\n', 'utf8')
  await writeFile(join(workspace, 'src', 'bad.js'), 'const unused = 1\nalert("hi")\n', 'utf8')
  // Both dependency trees in one workspace: the two services resolve their own tools.
  await cp(join(eslintFixture, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })
  await cp(join(lspFixture, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })
  await cp(join(eslintFixture, 'eslint.config.mjs'), join(workspace, 'eslint.config.mjs'))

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

    // Open the TypeScript file first: the language server publishes its error.
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.getByRole('tab', { name: 'Problems', exact: true }).click()
    const tsRow = page.locator('.code-problems-row', { hasText: 'not assignable' }).first()
    await expect(tsRow).toBeVisible({ timeout: 60_000 })

    // Now lint the JavaScript file: a second, independent producer.
    await page.locator('.code-tree').getByText('bad.js', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.getByRole('button', { name: 'Lint file', exact: true }).click()
    const eslintRow = page.locator('.code-problems-row', { hasText: 'no-unused-vars' }).first()
    await expect(eslintRow).toBeVisible({ timeout: 60_000 })

    // Both producers own rows at the same time.
    await expect(page.locator('.code-problems-row', { hasText: 'not assignable' })).toHaveCount(1)
    await expect(page.locator('.code-problems-row', { hasText: 'no-unused-vars' })).toHaveCount(1)

    // Fix the TypeScript file: only ITS row disappears.
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('const count: number = 42\nexport { count }\n')
    await expect(page.locator('.code-problems-row', { hasText: 'not assignable' })).toHaveCount(0, { timeout: 60_000 })
    await expect(page.locator('.code-problems-row', { hasText: 'no-unused-vars' })).toHaveCount(1)
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
