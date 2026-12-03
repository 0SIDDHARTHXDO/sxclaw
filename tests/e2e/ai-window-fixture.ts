/**
 * Deterministic AI provider used by the multi-window acceptance.
 *
 * It is a real loopback HTTP/SSE server registered through the app's own BYOK
 * provider flow. Two project fixtures carry distinct markers so a proposal can
 * only be correct for the window whose context reached the model.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'playwright/test'

const sseChunk = (content: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

const proposal = (marker: string): string => {
  const files = [{
    path: 'src/app.ts',
    action: 'modify',
    content: `const answer = 42 // window-${marker}-fixed\nexport const main = () => answer\n`
  }]
  return ['```json', JSON.stringify({ summary: `Fix window ${marker}`, files }), '```'].join('\n')
}

const handle = (request: IncomingMessage, response: ServerResponse, requests: Array<{ lastUser: string }>): void => {
  if ((request.method ?? 'GET') === 'GET' && (request.url ?? '').includes('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({
      data: [{ id: 'fixture-window-ai', name: 'fixture-window-ai', context_window: 32_768, capabilities: ['streaming'] }]
    }))
    return
  }
  let body = ''
  request.on('data', (chunk) => { body += chunk.toString('utf8') })
  request.on('end', () => {
    let lastUser = ''
    try {
      const parsed = JSON.parse(body) as { messages?: Array<{ role?: unknown; content?: unknown }> }
      const last = Array.isArray(parsed.messages) ? parsed.messages.at(-1) : undefined
      lastUser = typeof last?.content === 'string' ? last.content : ''
    } catch {
      lastUser = ''
    }
    requests.push({ lastUser })
    const reply = lastUser.includes('WINDOW_A')
      ? proposal('A')
      : lastUser.includes('WINDOW_B')
        ? proposal('B')
        : 'NO WINDOW MARKER'
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    for (const part of reply.match(/[\s\S]{1,60}/gu) ?? []) response.write(sseChunk(part))
    response.end('data: [DONE]\n\n')
  })
}

export interface WindowAiProvider {
  readonly baseUrl: string
  readonly requests: Array<{ lastUser: string }>
  readonly close: () => void
}

export const startWindowAiProvider = (): Promise<WindowAiProvider> =>
  new Promise((resolve) => {
    const requests: Array<{ lastUser: string }> = []
    const server: Server = createServer((request, response) => handle(request, response, requests))
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('no loopback address')
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        requests,
        close: () => server.close()
      })
    })
  })

export const configureWindowAiProvider = async (page: Page, baseUrl: string): Promise<void> => {
  const created = await page.evaluate(async (url: string) => {
    const api = window.desktopApi.providers
    const result = await api.create({ kind: 'local', label: 'Window AI fixture', baseUrl: url, defaultModel: 'fixture-window-ai' })
    if (!result.ok) return { ok: false as const, error: result.error }
    await api.update({ id: result.data.id, defaultModel: 'fixture-window-ai', enabled: true })
    const verified = await api.verifyModel({ id: result.data.id, model: 'fixture-window-ai' })
    if (!verified.ok) return { ok: false as const, error: verified.error }
    await api.setDefaultModel({ id: result.data.id, model: 'fixture-window-ai' })
    return { ok: true as const }
  }, baseUrl)
  if (!created.ok) throw new Error(`provider setup failed: ${JSON.stringify(created.error)}`)
}

export interface WindowProject {
  readonly root: string
  readonly cleanup: () => void
}

export const makeWindowAiProject = (marker: 'A' | 'B'): WindowProject => {
  const parent = mkdtempSync(join(tmpdir(), `sxclaw-window-ai-${marker}-`))
  const root = join(parent, `project-${marker.toLowerCase()}`)
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: `project-${marker.toLowerCase()}`,
    version: '1.0.0',
    private: true
  }, null, 2), 'utf8')
  writeFileSync(
    join(root, 'src', 'app.ts'),
    `// WINDOW_${marker}\nconst answer = 41\nexport const main = () => answer\n`,
    'utf8'
  )
  return { root, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
}

export const openWindowSelection = async (page: Page): Promise<void> => {
  const appFile = page.locator('.code-tree').getByText('app.ts', { exact: true })
  if (!(await appFile.isVisible().catch(() => false))) {
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
  }
  await appFile.click()
  const editor = page.locator('.code-monaco-host .monaco-editor').first()
  await editor.waitFor({ state: 'visible', timeout: 25_000 })
  await page.locator('.code-monaco-host .view-line').nth(0).click()
  await page.keyboard.press('Shift+ArrowDown')
}
