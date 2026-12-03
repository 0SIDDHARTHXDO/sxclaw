/**
 * Session Q/U — 30-tab Monaco input latency while a real AI response streams.
 * The provider runs in its own child process so harness event-loop pressure
 * cannot stretch its 60 ms cadence; the chat path, event stream and editor are
 * production code.
 */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

interface ProviderStats {
  readonly verification: number
  readonly chat: number
  readonly models: string[]
  readonly paths: string[]
  readonly chunksWritten: number
  readonly firstChunkAt: number | null
  readonly lastChunkAt: number | null
}

const startProvider = async (): Promise<{ baseUrl: string; close: () => void; stats: () => Promise<ProviderStats> }> => {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'fixtures', 'streaming-provider.mjs')], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let stdout = ''
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString('utf8')).slice(-4_000) })
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`streaming provider did not start: ${stderr || stdout}`)), 10_000)
    child.once('error', (error) => { clearTimeout(timer); reject(error) })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`streaming provider exited (${code}): ${stderr || stdout}`)) })
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
      const line = stdout.split('\n')[0]
      if (line === undefined || line.trim().length === 0) return
      try {
        const parsed = JSON.parse(line) as { port?: unknown }
        if (typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0) {
          clearTimeout(timer)
          child.removeAllListeners('exit')
          resolve(parsed.port)
        }
      } catch { /* wait for the complete first line */ }
    })
  })
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    close: () => { try { child.kill() } catch { /* already gone */ } },
    stats: async () => {
      const response = await fetch(`http://127.0.0.1:${port}/stats`)
      const data = await response.json() as { requests: Array<{ verification: boolean; model: string | null; path: string }>; chunksWritten: number; firstChunkAt: number | null; lastChunkAt: number | null }
      return {
        verification: data.requests.filter((entry) => entry.verification).length,
        chat: data.requests.filter((entry) => !entry.verification).length,
        models: data.requests.map((entry) => entry.model ?? ''),
        paths: data.requests.map((entry) => entry.path),
        chunksWritten: data.chunksWritten,
        firstChunkAt: data.firstChunkAt,
        lastChunkAt: data.lastChunkAt
      }
    }
  }
}

test('typing in 30 open tabs stays responsive during AI streaming', async () => {
  test.setTimeout(300_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-ai-typing-'))
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'ai-typing', version: '1.0.0', private: true }), 'utf8')
  for (let index = 0; index < 30; index += 1) {
    await writeFile(join(root, 'src', `t-${String(index).padStart(2, '0')}.ts`), `export const value = ${index}\n`, 'utf8')
  }
  const provider = await startProvider()
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    for (let index = 0; index < 30; index += 1) {
      await page.locator('.code-tree').getByText(`t-${String(index).padStart(2, '0')}.ts`, { exact: true }).click()
    }
    await expect(page.locator('.code-tab')).toHaveCount(30)

    const configured = await page.evaluate(async (url) => {
      const api = window.desktopApi.providers
      const created = await api.create({ kind: 'local', label: 'Stream fixture', baseUrl: url, defaultModel: 'stream-fixture' })
      if (!created.ok) return { stage: 'create', ok: false, code: created.error.code }
      const updated = await api.update({ id: created.data.id, defaultModel: 'stream-fixture', enabled: true })
      if (!updated.ok) return { stage: 'update', ok: false, code: updated.error.code }
      const verified = await api.verifyModel({ id: created.data.id, model: 'stream-fixture' })
      if (!verified.ok) return { stage: 'verify', ok: false, code: verified.error.code }
      const selected = await api.setDefaultModel({ id: created.data.id, model: 'stream-fixture' })
      if (!selected.ok) return { stage: 'select', ok: false, code: selected.error.code }
      return { stage: 'complete', ok: true }
    }, provider.baseUrl)
    expect(configured).toEqual({ stage: 'complete', ok: true })

    await page.getByRole('button', { name: 'Toggle AI dock', exact: true }).click()
    const input = page.locator('.code-ai-input')
    await expect(input).toBeVisible({ timeout: 20_000 })
    await input.fill('Stream while I type.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.locator('.code-ai-review')).toHaveCount(0)
    const streaming = page.locator('.code-ai-message[data-streaming="true"]')
    await expect(streaming).toBeVisible({ timeout: 30_000 })
    await expect(streaming).toContainText('chunk-1', { timeout: 30_000 })
    // The reply started from Send itself, not a second Run/approval click.
    await expect(page.locator('.code-ai-review')).toHaveCount(0)
    await expect(page.locator('select')).toHaveCount(0)

    await page.locator('.code-monaco-host .monaco-editor').first().click()
    await page.keyboard.press('Control+End')
    const samples: number[] = []
    let marker = ''
    for (const char of ['R', '5', 'R', '7', 'T']) {
      marker += char
      await page.evaluate((expected) => {
        const state = window as unknown as { __streamStart: number; __streamLatency: number | null }
        state.__streamStart = 0
        state.__streamLatency = null
        const markStart = (): void => { if (state.__streamStart === 0) state.__streamStart = performance.now() }
        document.addEventListener('keydown', markStart, { capture: true, once: true })
        document.addEventListener('input', markStart, { capture: true, once: true })
        const editor = document.querySelector('.code-monaco-host')
        if (editor === null) return
        const observer = new MutationObserver(() => {
          if (document.querySelector('.code-monaco-host .view-lines')?.textContent?.includes(expected) === true && state.__streamLatency === null) {
            state.__streamLatency = performance.now() - state.__streamStart
            observer.disconnect()
          }
        })
        observer.observe(editor, { subtree: true, childList: true, characterData: true })
      }, marker)
      await page.keyboard.press(char)
      await page.waitForFunction(() => (window as unknown as { __streamLatency: number | null }).__streamLatency !== null, undefined, { timeout: 2_000 })
      const latency = await page.evaluate(() => (window as unknown as { __streamLatency: number | null }).__streamLatency)
      if (latency !== null) samples.push(Number(latency.toFixed(2)))
      await page.waitForTimeout(30)
    }
    const sorted = [...samples].sort((a, b) => a - b)
    const median = sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)] ?? null
    const p95 = sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] ?? null
    const streamingActiveDuringTyping = (await streaming.count()) > 0
    await expect(page.locator('.code-ai-transcript')).toContainText('chunk-100', { timeout: 60_000 })
    await expect(page.locator('.code-ai-message[data-streaming="true"]')).toHaveCount(0, { timeout: 60_000 })
    const providerStats = await provider.stats()
    console.log('STREAM-COMPLETE', JSON.stringify({
      chunksWritten: providerStats.chunksWritten,
      providerElapsedMs: providerStats.firstChunkAt === null || providerStats.lastChunkAt === null ? null : providerStats.lastChunkAt - providerStats.firstChunkAt,
      verification: providerStats.verification,
      chat: providerStats.chat
    }))
    expect(providerStats.verification).toBeGreaterThanOrEqual(1)
    expect(providerStats.chat).toBeGreaterThanOrEqual(1)
    expect(providerStats.models.every((model) => model === 'stream-fixture')).toBe(true)
    expect(providerStats.paths.every((path) => path.startsWith('/v1/'))).toBe(true)
    expect(samples.length).toBeGreaterThanOrEqual(3)
    expect(p95 ?? 0).toBeLessThan(1_000)
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', 'session-q-ai-typing.json'), `${JSON.stringify({
      host: process.platform,
      openTabs: 30,
      perKeyMs: samples,
      medianMs: median,
      p95Ms: p95,
      streamingActiveDuringTyping,
      streamCompleted: true,
      verificationRequests: providerStats.verification,
      chatRequests: providerStats.chat,
      selectedModels: [...new Set(providerStats.models)],
      paths: [...new Set(providerStats.paths)]
    }, null, 2)}\n`, 'utf8')
  } finally {
    await closeApp(running)
    provider.close()
    await rm(root, { recursive: true, force: true })
  }
})
