/**
 * Session P — product-path performance instrumentation.
 *
 * The Session O number (8 tab switches in 4.6 s) included Playwright's
 * actionability/dispatch. This measures INSIDE the renderer: a DOM click starts
 * the clock, and a MutationObserver stops it when the active tab/model changes.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const percentile = (values: readonly number[], p: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0
}
const stats = (values: readonly number[]): Record<string, number> => ({
  count: values.length,
  median: Number(percentile(values, 50).toFixed(2)),
  p95: Number(percentile(values, 95).toFixed(2)),
  max: Number(Math.max(...values).toFixed(2)),
  min: Number(Math.min(...values).toFixed(2))
})

test('measure cold file-open and warm tab-switch latency inside the renderer', async () => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-perf-instrumented-'))
  await mkdir(join(root, 'src'), { recursive: true })
  for (let index = 0; index < 30; index += 1) {
    await writeFile(join(root, 'src', `f-${String(index).padStart(2, '0')}.ts`), `export const value = ${index}\n`, 'utf8')
  }
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'p-instrumented', version: '1.0.0', private: true }), 'utf8')
  await writeFile(join(root, 'app.js'), 'const value = 1\nconsole.log(value)\n', 'utf8')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  const result: Record<string, unknown> = { host: process.platform }
  try {
    await enterApp(page)
    await enterCode(page)
    const openedAt = performance.now()
    await openFolder(page, root)
    result.openFolderIncludingTrustUiMs = Math.round(performance.now() - openedAt)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await expect(page.locator('.code-tree').getByText('f-00.ts', { exact: true })).toBeVisible({ timeout: 10_000 })

    const openByDom = async (path: string): Promise<number> => await page.evaluate(async (target) => {
      const baseName = target.split('/').at(-1) ?? ''
      const findRow = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.code-tree-row')]
        .find((element) => element.textContent?.includes(baseName))
      // Opening the previous file can briefly unmount the Explorer branch while
      // React commits; wait for the real row instead of sampling one instant.
      let row = findRow()
      for (let attempt = 0; row === undefined && attempt < 200; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
        row = findRow()
      }
      if (row === undefined) throw new Error(`tree row not found: ${target}`)
      const start = performance.now()
      return await new Promise<number>((resolve, reject) => {
        const strip = document.querySelector('.code-tabstrip')
        if (strip === null) { reject(new Error('tab strip missing')); return }
        const observer = new MutationObserver(() => {
          const active = document.querySelector<HTMLElement>('.code-tab[data-active="true"]')
          const base = target.split('/').at(-1)
          if (active !== null && (active.title === target || active.title.endsWith(target) || active.textContent?.trim() === base)) {
            observer.disconnect()
            resolve(performance.now() - start)
          }
        })
        observer.observe(strip, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-active'] })
        row.click()
        setTimeout(() => { observer.disconnect(); reject(new Error(`timeout opening ${target}`)) }, 10_000)
      })
    }, path)

    const cold: number[] = []
    for (let index = 0; index < 8; index += 1) {
      cold.push(await openByDom(`src/f-${String(index).padStart(2, '0')}.ts`))
    }
    // Open the rest to reach 30 real models.
    for (let index = 8; index < 30; index += 1) {
      await page.locator('.code-tree').getByText(`f-${String(index).padStart(2, '0')}.ts`, { exact: true }).click()
    }
    result.coldOpenMs = stats(cold)
    result.openTabs = await page.locator('.code-tab').count()

    const warmByDom = async (path: string): Promise<number> => await page.evaluate(async (target) => {
      const tab = document.querySelector<HTMLElement>(`.code-tab[title="${target}"]`)
      if (tab === null) throw new Error(`tab not found: ${target}`)
      const start = performance.now()
      return await new Promise<number>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (tab.getAttribute('data-active') === 'true') {
            observer.disconnect()
            resolve(performance.now() - start)
          }
        })
        observer.observe(tab, { attributes: true, attributeFilter: ['data-active'] })
        tab.click()
        setTimeout(() => { observer.disconnect(); reject(new Error(`timeout switching ${target}`)) }, 10_000)
      })
    }, path)

    const warm: number[] = []
    for (let index = 0; index < 10; index += 1) {
      const target = `src/f-${String(index).padStart(2, '0')}.ts`
      warm.push(await warmByDom(target))
      await page.waitForTimeout(30)
    }
    result.warmSwitchMs = stats(warm)
    // Let the language server settle after opening 30 models before measuring
    // steady-state typing; the first seconds are a distinct cold-LSP workload.
    await page.waitForTimeout(3_000)

    // Verify the active model through rendered content, then focus Monaco's real
    // text input before arming the measurement (no model or input injection).
    const editor = page.locator('.code-monaco-host .monaco-editor')
    const input = editor.getByRole('textbox')
    await expect(page.locator('.code-tab[data-active="true"]')).toHaveAttribute('title', 'src/f-09.ts')
    await expect(editor.locator('.view-lines')).toContainText('export const value = 9')
    await editor.click()
    await expect(input).toBeFocused()
    await expect(input).toBeEditable()

    // Typing: start at the first keydown, stop when the inserted marker is in
    // Monaco's rendered view lines (not merely when Playwright returns).
    await page.evaluate(() => {
      const marker = 'SXQZ'
      ;(window as unknown as { __typeStart: number; __typeLatency: number | null }).__typeStart = 0
      ;(window as unknown as { __typeStart: number; __typeLatency: number | null }).__typeLatency = null
      const editor = document.querySelector('.code-monaco-host')
      if (editor === null) return
      const done = (): void => {
        const state = window as unknown as { __typeStart: number; __typeLatency: number | null }
        if (state.__typeLatency !== null) return
        state.__typeLatency = performance.now() - state.__typeStart
      }
      const observer = new MutationObserver(() => {
        if (document.querySelector('.code-monaco-host .view-lines')?.textContent?.includes(marker) === true) {
          observer.disconnect()
          done()
        }
      })
      observer.observe(editor, { subtree: true, childList: true, characterData: true })
      const markStart = (): void => {
        const state = window as unknown as { __typeStart: number }
        if (state.__typeStart === 0) state.__typeStart = performance.now()
      }
      document.addEventListener('keydown', markStart, { capture: true, once: true })
      document.addEventListener('input', markStart, { capture: true, once: true })
      ;(window as unknown as { __typeMarker: string }).__typeMarker = marker
    })
    const harnessStart = Date.now()
    await page.keyboard.type('SXQZ')
    const harnessMs = Date.now() - harnessStart
    await page.waitForFunction(() => (window as unknown as { __typeLatency: number | null }).__typeLatency !== null, undefined, { timeout: 2_000 })
    const typing = await page.evaluate(() => {
      const state = window as unknown as { __typeStart: number; __typeLatency: number | null }
      return {
        start: state.__typeStart,
        latency: state.__typeLatency,
        inserted: document.querySelector('.code-monaco-host .view-lines')?.textContent?.includes('SXQZ') === true
      }
    })
    expect(typing.start).toBeGreaterThan(0)
    expect(typing.inserted).toBe(true)
    result.typing = { productMs: typing.latency === null ? null : Number(typing.latency.toFixed(2)), harnessMs }

    // Per-keystroke input-to-render samples (the batch above is not a per-key
    // latency). Each observation starts at the actual keydown and stops on the
    // first painted view-lines mutation containing the cumulative marker.
    await page.locator('.code-monaco-host .monaco-editor').click()
    await page.keyboard.press('Control+End')
    const perKey: number[] = []
    let expected = ''
    for (const char of ['J', '8', 'J', '0', 'K', '2', 'M', '5']) {
      expected += char
      await page.evaluate((marker) => {
        const state = window as unknown as { __keyStart: number; __keyLatency: number | null }
        state.__keyStart = 0
        state.__keyLatency = null
        const markStart = (): void => { if (state.__keyStart === 0) state.__keyStart = performance.now() }
        document.addEventListener('keydown', markStart, { capture: true, once: true })
        document.addEventListener('input', markStart, { capture: true, once: true })
        const editor = document.querySelector('.code-monaco-host')
        if (editor === null) return
        const observer = new MutationObserver(() => {
          if (document.querySelector('.code-monaco-host .view-lines')?.textContent?.includes(marker) === true && state.__keyLatency === null) {
            state.__keyLatency = performance.now() - state.__keyStart
            observer.disconnect()
          }
        })
        observer.observe(editor, { subtree: true, childList: true, characterData: true })
      }, expected)
      await page.keyboard.press(char)
      await page.waitForFunction(() => (window as unknown as { __keyLatency: number | null }).__keyLatency !== null, undefined, { timeout: 2_000 })
      const sample = await page.evaluate(() => {
        const state = window as unknown as { __keyStart: number; __keyLatency: number | null }
        return state.__keyLatency
      })
      if (sample !== null) perKey.push(Number(sample.toFixed(2)))
      await page.waitForTimeout(20)
    }
    result.perKeyTypingMs = stats(perKey)

    // A warmed batch (same editor, same 30 tabs) so the cold first-input batch
    // above is not mistaken for steady-state batch latency.
    await page.evaluate(() => {
      const marker = 'Q7Q8'
      const state = window as unknown as { __warmStart: number; __warmLatency: number | null }
      state.__warmStart = 0
      state.__warmLatency = null
      const markStart = (): void => { if (state.__warmStart === 0) state.__warmStart = performance.now() }
      document.addEventListener('keydown', markStart, { capture: true, once: true })
      document.addEventListener('input', markStart, { capture: true, once: true })
      const editor = document.querySelector('.code-monaco-host')
      if (editor === null) return
      const observer = new MutationObserver(() => {
        if (document.querySelector('.code-monaco-host .view-lines')?.textContent?.includes(marker) === true && state.__warmLatency === null) {
          state.__warmLatency = performance.now() - state.__warmStart
          observer.disconnect()
        }
      })
      observer.observe(editor, { subtree: true, childList: true, characterData: true })
    })
    const warmHarnessStart = Date.now()
    await page.keyboard.type('Q7Q8')
    const warmHarnessMs = Date.now() - warmHarnessStart
    await page.waitForFunction(() => (window as unknown as { __warmLatency: number | null }).__warmLatency !== null, undefined, { timeout: 2_000 })
    const warmLatency = await page.evaluate(() => {
      const state = window as unknown as { __warmLatency: number | null }
      return state.__warmLatency
    })
    result.warmBatchTyping = {
      productMs: warmLatency === null ? null : Number(warmLatency.toFixed(2)),
      harnessMs: warmHarnessMs
    }

    const main = await page.evaluate(async () => {
      const result = await window.desktopApi.codetasks.getState()
      return result.ok ? { tasks: result.data.tasks.length, runs: result.data.runs.length } : null
    })
    result.taskState = main
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-p-performance.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8')

    // Product-path bounds, not a universal latency target.
    expect((result.warmSwitchMs as ReturnType<typeof stats>).p95).toBeLessThan(1_000)
    expect((result.coldOpenMs as ReturnType<typeof stats>).p95).toBeLessThan(2_000)
    expect(typing.latency).not.toBeNull()
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true })
  }
})
