/**
 * IDE functional verification — the TERMINAL journey.
 *
 * A real PTY (node-pty in main) is opened from the IDE's Terminal tab, a command is
 * typed by keyboard into xterm, and its actual stdout is asserted in the buffer.
 * This is the "does the terminal really open and really execute" acceptance the IDE
 * section was missing.
 */

import { expect, test } from 'playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('opens a real terminal, executes a command, and shows its output', async () => {
  test.setTimeout(120_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-terminal-'))
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'term-fixture', version: '1.0.0', private: true }), 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } })
        .desktopApi.workspace.choose()
    })
    const trustToggle = page.locator('.trust-bar-state')
    await expect(trustToggle).toBeEnabled({ timeout: 15_000 })
    if ((await trustToggle.getAttribute('data-trust')) !== 'trusted') await trustToggle.click()
    await expect(trustToggle).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)

    // Open the Terminal tab (collapsed by default; the first click selects AND opens).
    await page.getByRole('tab', { name: 'Terminal', exact: true }).click()
    await expect(page.getByText('No terminals', { exact: true })).toBeVisible({ timeout: 15_000 })
    await page.locator('.code-term-empty').getByRole('button', { name: 'New terminal', exact: true }).click()

    // A real PTY session: the xterm surface appears with the shell prompt.
    const terminal = page.locator('.code-term-host .xterm')
    await expect(terminal).toBeVisible({ timeout: 30_000 })
    if (process.platform === 'win32') await expect(terminal).toContainText('>', { timeout: 30_000 })
    await terminal.click()
    await page.keyboard.type('node -p 1234*4567')
    await page.keyboard.press('Enter')

    // The calculated answer cannot be satisfied by the terminal echoing our input.
    await expect(terminal).toContainText('5635678', { timeout: 30_000 })

    // A second command proves the session is interactive, not a snapshot.
    await page.keyboard.type('node -p 1234+4567')
    await page.keyboard.press('Enter')
    await expect(terminal).toContainText('5801', { timeout: 30_000 })
    await page.locator('.code-term-kill').click()
    await expect(page.locator('.code-term-empty')).toBeVisible()
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
