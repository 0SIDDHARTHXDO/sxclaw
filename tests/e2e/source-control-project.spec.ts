import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('initialize, edit a changed file, compare, stage and commit using the IDE', async ({}, info) => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-git-project-'))
  await writeFile(join(root, 'main.py'), 'print(1)\n')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.locator('[data-tool="git"]').click()
    const panel = page.locator('.code-git-panel')
    await panel.getByRole('button', { name: 'Initialize repository' }).click()
    const file = panel.locator('.code-git-row').filter({ hasText: 'main.py' })
    await file.getByRole('button', { name: 'main.py', exact: true }).click()
    await expect(page.locator('.code-git-diff-overlay')).toHaveCount(0)
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('# edited from source control')
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(join(root, 'main.py'), 'utf8')).toContain('edited from source control')
    await file.getByRole('button', { name: 'Diff', exact: true }).click()
    await page.getByRole('button', { name: 'Edit file', exact: true }).click()
    await expect(page.locator('.code-git-diff-overlay')).toHaveCount(0)
    await file.getByRole('button', { name: 'Stage', exact: true }).click()
    await panel.getByText('Commit author', { exact: true }).click()
    await panel.getByLabel('Name', { exact: true }).fill('SXCLAW Test')
    await panel.getByLabel('Email', { exact: true }).fill('qa@example.test')
    await panel.locator('.code-git-commit-input').first().fill('Verify editor and Git')
    await panel.getByRole('button', { name: 'Commit', exact: true }).click()
    const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true }).trim()
    await expect.poll(() => {try {return git('log', '-1', '--format=%s|%an|%ae')} catch {return ''} }).toBe('Verify editor and Git|SXCLAW Test|qa@example.test')
    expect(git('show', 'HEAD:main.py')).toContain('edited from source control')
    expect(git('status', '--porcelain')).toBe('')
    const accounts = await page.evaluate(() => window.desktopApi.codegit.githubAccounts())
    expect(accounts.ok).toBe(true)
    if (!accounts.ok) throw new Error(accounts.error.message)
    const expectedAccounts = execFileSync('git', ['credential-manager', 'github', 'list', '--no-ui'], { encoding: 'utf8', windowsHide: true })
      .split(/\r?\n/u).map(line => line.trim()).filter(Boolean)
    expect(accounts.data).toEqual(expectedAccounts)
    const accountPanel = panel.getByRole('region', { name: 'GitHub account' })
    await expect(accountPanel).toContainText(expectedAccounts.join(', ') || 'No connected account')
    await expect(accountPanel.getByRole('button', { name: expectedAccounts.length ? 'Add account' : 'Connect GitHub' })).toBeEnabled()
    await page.screenshot({path: info.outputPath('source-control.png')})
  } finally {
    await closeApp(running)
    await rm(root, {recursive:true, force:true, maxRetries:20, retryDelay:100})
  }
})
