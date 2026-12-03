/** Session P — single-file Monaco input-to-render latency (no 30-tab load). */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('single-file Monaco input appears promptly', async ({}, info) => {
  test.setTimeout(180_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-typing-'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'typing-fixture', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(root, 'app.ts'), Array.from({ length: 80 }, (_, index) => `export const value${index} = ${index}`).join('\n') + '\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor')
    const input = editor.getByRole('textbox')
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    // Rendered fixture content proves the active model is ready, not just its container.
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'app.ts')
    await expect(editor.locator('.view-lines')).toContainText('export const value0 = 0')
    await editor.click()
    await expect(input).toBeFocused()
    await expect(input).toBeEditable()
    const marker = 'SXQZ'
    type KeyTiming = { key: string; start: number; rendered: number | null }
    await page.evaluate(marker => {
      const lines = document.querySelector('.code-monaco-host .view-lines')
      if (!lines) throw new Error('Code lines are missing')
      const keys: KeyTiming[] = []
      Object.assign(window, { sxTypingSamples: keys })
      const onKey = (event: KeyboardEvent) => {
        if (event.key === marker[keys.length]) keys.push({ key: event.key, start: performance.now(), rendered: null })
      }
      document.addEventListener('keydown', onKey, true)
      const observer = new MutationObserver(() => {
        const text = lines.textContent ?? ''
        const now = performance.now()
        for (const [index, sample] of keys.entries()) {
          if (sample.rendered === null && text.includes(marker.slice(0, index + 1))) sample.rendered = now
        }
        if (keys.length === marker.length && keys.every(sample => sample.rendered !== null)) {
          document.removeEventListener('keydown', onKey, true)
          observer.disconnect()
        }
      })
      observer.observe(lines, { subtree: true, childList: true, characterData: true })
    }, marker)
    const started = Date.now()
    await page.keyboard.type(marker)
    const harnessMs = Date.now() - started
    const samples = await page.waitForFunction(length => {
      const keys = (window as typeof window & { sxTypingSamples: KeyTiming[] }).sxTypingSamples
      if (keys.length === length && keys.every(sample => sample.rendered !== null)) return keys
    }, marker.length, { timeout: 2_000 }).then(handle => handle.jsonValue())
    if (!samples) throw new Error('Timing samples are missing')
    const keyLatencyMs = samples.map(sample => Number((sample.rendered! - sample.start).toFixed(2)))
    const timing = {
      host: process.platform, fileLines: 80, harnessMs, keyLatencyMs,
      productMs: Math.max(...keyLatencyMs),
      burstMs: Number((samples[samples.length - 1]!.rendered! - samples[0]!.start).toFixed(2))
    }
    const evidence = JSON.stringify(timing, null, 2) + '\n'
    await info.attach('keyboard-timing', { body: evidence, contentType: 'application/json' })
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-p-typing.json'), evidence, 'utf8')
    expect(timing.productMs).toBeLessThan(1_000)
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true })
  }
})
