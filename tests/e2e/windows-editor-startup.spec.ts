import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('packaged editor accepts and saves edits on a fresh profile and two restarts', async ({}, info) => {
  test.skip(!process.env.SXCLAW_PACKAGED_EXECUTABLE, 'Packaged Windows startup qualification')
  test.setTimeout(360_000)
  const root = await mkdtemp(join(tmpdir(), 'sx-editor-start-'))
  const file = join(root, 'startup.js')
  await writeFile(file, 'export const ready = true\n')
  const samples = []
  let profile: string | undefined
  for (let round = 1; round <= 3; round++) {
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    const running = await launchApp({ ...(profile ? { profile } : {}), env: { OPENASSIST_E2E_WORKSPACE: root } })
    profile = running.profile
    const { page } = running
    try {
      const windowMs = elapsed()
      await enterApp(page)
      const shellMs = elapsed()
      await enterCode(page)
      if (!(await page.locator('.code-ide').isVisible())) await openFolder(page, root)
      await expect(page.locator('.code-workspace-path')).toHaveText(root)
      const trust = page.locator('.trust-bar-state')
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      await expect(trust).toHaveAttribute('data-trust', 'trusted')
      await page.locator('.code-tree').getByText('startup.js', { exact: true }).click()
      const editor = page.locator('.code-monaco-host .monaco-editor')
      await expect(editor.locator('.view-lines')).toContainText('export const ready')
      if (round > 1) await expect(editor.locator('.view-lines')).toContainText('round' + (round - 1))
      await editor.click()
      await expect(editor.getByRole('textbox')).toBeFocused()
      await page.keyboard.press('Control+Home')
      await page.keyboard.insertText('// round' + round + '\n')
      await expect(editor.locator('.view-lines')).toContainText('round' + round)
      const editMs = elapsed()
      await page.keyboard.press('Control+s')
      await expect.poll(() => readFile(file, 'utf8')).toContain('round' + round)
      samples.push({ round, windowMs, shellMs, editMs, savedMs: elapsed() })
    } finally {
      await closeApp(running, round === 3)
    }
  }
  await info.attach('editor-startup.json', { body: JSON.stringify(samples), contentType: 'application/json' })
  console.log(JSON.stringify({ samples }))
})
