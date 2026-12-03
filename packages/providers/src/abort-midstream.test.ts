// Repro: abort mid-stream must yield partial text only — the rc43 Stop regression.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { OpenAICompatibleAdapter } from './openai-compatible'

const servers: Server[] = []
afterEach(() => { for (const server of servers.splice(0)) server.close() })

const sse = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`

describe('mid-stream abort through the real adapter (rc43 Stop regression)', () => {
  it('aborts the stream while a slow provider keeps dripping parts', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream', connection: 'keep-alive' })
      let sent = 0
      const timer = setInterval(() => {
        if (sent >= 40 || response.destroyed) { clearInterval(timer); if (!response.destroyed) response.end('data: [DONE]\n\n'); return }
        response.write(sse({ choices: [{ delta: { content: `part${String(sent)} ` } }] }))
        sent += 1
      }, 40)
      response.on('close', () => clearInterval(timer))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    servers.push(server)
    const port = (server.address() as AddressInfo).port
    const adapter = new OpenAICompatibleAdapter({ provider: 'custom', baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'sk-test', label: 'Fixture' })

    const controller = new AbortController()
    const collected: string[] = []
    const consume = (async () => {
      try {
        for await (const event of adapter.streamChat({
          model: 'fixture-slow',
          messages: [{ role: 'user', content: 'Stream something long.' }],
          signal: controller.signal
        })) {
          if (event.type === 'text_delta') collected.push(event.text)
        }
      } catch { /* aborted — the partial text stays collected */ }
    })()
    // Wait until the first part actually streamed, then Stop.
    await new Promise((resolve) => setTimeout(resolve, 220))
    controller.abort()
    await consume
    const text = collected.join('')
    expect(text).toContain('part0')
    expect(text).not.toContain('part39')
    expect(text.length).toBeLessThan(200)
  })
})
