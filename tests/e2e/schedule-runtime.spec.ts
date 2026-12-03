import { createServer } from 'node:http'
import { test, expect } from 'playwright/test'
import { launchApp, enterApp, closeApp } from './harness'

async function provider(label: string) {
  const requests: { model?: string }[] = []
  const server = createServer((request, response) => {
    if (request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'shared-model' }] }))
      return
    }
    let body = ''
    request.on('data', chunk => { body += chunk.toString() })
    request.on('end', () => {
      requests.push(JSON.parse(body))
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `${label}-result` } }] })}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Fixture address missing')
  return { url: `http://127.0.0.1:${address.port}/v1`, requests, close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
}

test('AH-AUTO-01: cron task executes through gateway using the exact selected provider', async () => {
  const first = await provider('first')
  const second = await provider('selected')
  const running = await launchApp()
  try {
    await enterApp(running.page)
    const ids: string[] = []
    for (const [index, fixture] of [first, second].entries()) {
      const id = await running.page.evaluate(async ({ url, index }) => {
        const created = await window.desktopApi.providers.create({ kind: 'local', label: `Schedule fixture ${index}`, baseUrl: url, defaultModel: 'shared-model' })
        if (!created.ok) throw new Error(created.error.message)
        const enabled = await window.desktopApi.providers.update({ id: created.data.id, enabled: true, defaultModel: 'shared-model' })
        if (!enabled.ok) throw new Error(enabled.error.message)
        const verified = await window.desktopApi.providers.verifyModel({ id: created.data.id, model: 'shared-model' })
        if (!verified.ok) throw new Error(verified.error.message)
        return created.data.id
      }, { url: fixture.url, index })
      ids.push(id)
    }
    first.requests.length = 0
    second.requests.length = 0
    const created = await running.page.evaluate(model => window.desktopApi.schedules.create({
      name: 'AH exact-provider cron', kind: 'cron', cronExpression: '0 0 8 * * *', timezone: 'Asia/Kolkata',
      intervalMs: null, runAt: null, prompt: 'Return a brief fixture response.', model,
      deliveryKind: 'app', deliveryTarget: null, enabled: false, timeoutMs: 60000,
      retryCount: 0, overlapPolicy: 'skip', missedRunPolicy: 'skip'
    }), `${ids[1]}/shared-model`)
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(created.error.message)
    const started = await running.page.evaluate(id => window.desktopApi.schedules.runNow({ id }), created.data.id)
    expect(started.ok).toBe(true)
    await expect.poll(async () => {
      const runs = await running.page.evaluate(id => window.desktopApi.schedules.listRuns({ id }), created.data.id)
      return runs.ok ? runs.data[0]?.status : runs.error
    }).toBe('success')
    const runs = await running.page.evaluate(id => window.desktopApi.schedules.listRuns({ id }), created.data.id)
    expect(runs).toMatchObject({ ok: true, data: [{ outputSummary: 'selected-result' }] })
    expect(first.requests).toHaveLength(0)
    expect(second.requests).toHaveLength(1)
    expect(second.requests[0]?.model).toBe('shared-model')
    const removed = await running.page.evaluate(id => window.desktopApi.schedules.delete({ id }), created.data.id)
    expect(removed.ok).toBe(true)
  } finally {
    await closeApp(running)
    await first.close()
    await second.close()
  }
})
