/**
 * OpenAI-compatible adapter against a REAL local HTTP server (Milestone 3).
 *
 * These tests exercise the production adapter — request construction, auth headers,
 * SSE framing/parsing, usage, finish reasons, error mapping, retries, cancellation —
 * over a real socket to a scripted server. Nothing is stubbed inside the adapter: the
 * server is the only test double, and it is deterministic.
 *
 * They do NOT prove a hosted provider works; they prove the client half of the
 * pipeline against the same HTTP/SSE contract a hosted endpoint speaks.
 */

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { AdapterError, describeAdapterError } from './errors'
import { OpenAICompatibleAdapter } from './openai-compatible'
import type { ChatRequest, StreamEvent } from './types'

interface Recorded {
  readonly method: string
  readonly url: string
  readonly authorization: string | undefined
  readonly contentType: string | undefined
  readonly body: unknown
}

interface ScriptedServer {
  readonly server: Server
  readonly baseUrl: string
  readonly requests: Recorded[]
}

type Handler = (request: { readonly url: string; readonly body: unknown }, response: import('node:http').ServerResponse, recorded: Recorded) => void

async function startServer(handler: Handler): Promise<ScriptedServer> {
  const requests: Recorded[] = []
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk.toString('utf8') })
    request.on('end', () => {
      let body: unknown = null
      try {
        body = raw.length > 0 ? JSON.parse(raw) : null
      } catch {
        body = raw
      }
      const recorded: Recorded = {
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        authorization: request.headers.authorization,
        contentType: typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : undefined,
        body
      }
      requests.push(recorded)
      handler({ url: recorded.url, body }, response, recorded)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const port = (server.address() as AddressInfo).port
  return { server, baseUrl: `http://127.0.0.1:${port}/v1`, requests }
}

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function withServer(handler: Handler): Promise<ScriptedServer> {
  const scripted = await startServer(handler)
  servers.push(scripted.server)
  return scripted
}

const adapterFor = (baseUrl: string, apiKey: string | undefined = 'sk-test-dummy'): OpenAICompatibleAdapter =>
  new OpenAICompatibleAdapter({ provider: 'custom', baseUrl, ...(apiKey === undefined ? {} : { apiKey }), label: 'Fixture' })

const collect = async (adapter: OpenAICompatibleAdapter, request: ChatRequest): Promise<StreamEvent[]> => {
  const events: StreamEvent[] = []
  for await (const event of adapter.streamChat(request)) events.push(event)
  return events
}

const chatRequest = (model = 'fixture-model', text = 'Hello'): ChatRequest => ({
  model,
  messages: [{ role: 'user', content: text }]
})

const sse = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`
const chunk = (content: string): unknown => ({ choices: [{ delta: { content } }] })

describe('OpenAICompatibleAdapter over a real HTTP server', () => {
  it('verifies a connection by listing models with a Bearer key', async () => {
    const { baseUrl, requests } = await withServer((request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'fixture-model', name: 'Fixture Model' }] }))
    })
    const models = await adapterFor(baseUrl).listModels()
    expect(models).toEqual([{ id: 'fixture-model', name: 'Fixture Model' }])
    expect(requests[0]?.url).toBe('/v1/models')
    expect(requests[0]?.authorization).toBe('Bearer sk-test-dummy')
  })

  it('streams multiple chunks, preserves unicode and multiline text, and reports usage', async () => {
    const { baseUrl, requests } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(sse(chunk('Hello ')))
      response.write(sse(chunk('wörld 🌍\nsecond line\n')))
      response.write(sse({ choices: [{ delta: {}, finish_reason: 'stop' }] }))
      response.write(sse({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }))
      response.end('data: [DONE]\n\n')
    })
    const events = await collect(adapterFor(baseUrl), chatRequest())
    const text = events.flatMap((event) => (event.type === 'text_delta' ? [event.text] : [])).join('')
    expect(text).toBe('Hello wörld 🌍\nsecond line\n')
    expect(events).toContainEqual({ type: 'usage', inputTokens: 7, outputTokens: 3, totalTokens: 10 })
    expect(events.filter((event) => event.type === 'finish')).toHaveLength(1)

    // Request construction: model, streaming flag, the user message, JSON content type.
    const body = requests[0]?.body as { model?: string; stream?: boolean; messages?: unknown[] }
    expect(requests[0]?.method).toBe('POST')
    expect(requests[0]?.url).toBe('/v1/chat/completions')
    expect(requests[0]?.contentType).toBe('application/json')
    expect(body.model).toBe('fixture-model')
    expect(body.stream).toBe(true)
    expect(body.messages).toHaveLength(1)
  })

  it('propagates the selected model on every request', async () => {
    const { baseUrl, requests } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`${sse(chunk('ok'))}data: [DONE]\n\n`)
    })
    await collect(adapterFor(baseUrl), chatRequest('other-model'))
    expect((requests[0]?.body as { model?: string }).model).toBe('other-model')
  })

  it('maps 401/403 to an authentication error and 429 to rate limited', async () => {
    const unauthorized = await withServer((_request, response) => {
      response.writeHead(401, { 'content-type': 'application/json' })
      response.end('{"error":"bad key sk-test-dummy"}')
    })
    await expect(adapterFor(unauthorized.baseUrl).listModels()).rejects.toMatchObject({
      code: 'AUTHENTICATION_ERROR',
      status: 401
    })
    // The message must never quote the body (which here echoes the key).
    const error = await adapterFor(unauthorized.baseUrl).listModels().catch((caught: unknown) => caught)
    expect(describeAdapterError(error)).toBe('The provider rejected the API key.')
    expect(describeAdapterError(error)).not.toContain('sk-test-dummy')

    const limited = await withServer((_request, response) => {
      response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' })
      response.end('{}')
    })
    await expect(adapterFor(limited.baseUrl).listModels()).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('reports 400/404/500 with their status preserved', async () => {
    for (const status of [400, 404, 500] as const) {
      const scripted = await withServer((_request, response) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end('{"error":"nope"}')
      })
      await expect(adapterFor(scripted.baseUrl).listModels()).rejects.toMatchObject({
        code: 'HTTP_ERROR',
        status
      })
    }
    // 500 is retried by the transport; the last error still carries the status.
    expect(describeAdapterError(new AdapterError('HTTP_ERROR', 'x', 404))).toContain('404')
    expect(describeAdapterError(new AdapterError('HTTP_ERROR', 'x', 500))).toContain('500')
  })

  it('retries a retryable status and succeeds on the next attempt', async () => {
    let calls = 0
    const { baseUrl, requests } = await withServer((_request, response) => {
      calls += 1
      if (calls === 1) {
        response.writeHead(503, { 'content-type': 'application/json', 'retry-after': '0' })
        response.end('{}')
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`${sse(chunk('recovered'))}data: [DONE]\n\n`)
    })
    const events = await collect(adapterFor(baseUrl), chatRequest())
    expect(events.flatMap((event) => (event.type === 'text_delta' ? [event.text] : [])).join('')).toBe('recovered')
    expect(requests).toHaveLength(2)
  })

  it('maps a malformed stream event and an empty stream truthfully', async () => {
    const malformed = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: {"choices": "not-an-array"}\n\n')
    })
    await expect(collect(adapterFor(malformed.baseUrl), chatRequest())).rejects.toMatchObject({
      code: 'MALFORMED_STREAM'
    })

    const empty = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: [DONE]\n\n')
    })
    const events = await collect(adapterFor(empty.baseUrl), chatRequest())
    expect(events).toEqual([{ type: 'finish', reason: 'done' }])
  })

  it('fails a truncated stream without inventing EOF completion and retains emitted text', async () => {
    const { baseUrl } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(sse(chunk('partial')))
    })
    const received: StreamEvent[] = []
    await expect((async () => {
      for await (const event of adapterFor(baseUrl).streamChat(chatRequest())) received.push(event)
    })()).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
    expect(received).toEqual([{ type: 'text_delta', text: 'partial' }])
  })

  it('aggregates streamed tool_calls that omit index — the gateway quirk that broke agent turns', async () => {
    // Real-world custom gateways send one tool-call delta per chunk WITHOUT the
    // index field. The adapter must fall back to position, not refuse the turn.
    const { baseUrl } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(sse({ choices: [{ delta: { role: 'assistant', content: 'Checking the workspace.' } }] }))
      response.write(sse({ choices: [{ delta: { tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'list_dir', arguments: '{"dir":' } }] } }] }))
      response.write(sse({ choices: [{ delta: { tool_calls: [{ function: { arguments: '"."}' } }] } }] }))
      response.write(sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }))
      response.end('data: [DONE]' + String.fromCharCode(10) + String.fromCharCode(10))
    })
    const events = await collect(adapterFor(baseUrl), { model: 'fixture-model', messages: [{ role: 'user', content: 'list' }] })
    const deltas = events.filter((event) => event.type === 'tool_call_delta')
    expect(deltas.length).toBeGreaterThanOrEqual(2)
    expect(deltas.every((event) => event.type === 'tool_call_delta' && event.index === 0)).toBe(true)
    expect(events.at(-1)).toMatchObject({ type: 'finish', reason: 'tool_calls' })
  })

  it('reports a socket interruption after partial output without replaying the request', async () => {
    const { baseUrl, requests } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(sse(chunk('partial before reset')))
      response.once('close', () => clearTimeout(timer))
      const timer = setTimeout(() => response.destroy(), 50)
    })
    const received: StreamEvent[] = []
    await expect((async () => {
      for await (const event of adapterFor(baseUrl).streamChat(chatRequest())) received.push(event)
    })()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(received).toEqual([{ type: 'text_delta', text: 'partial before reset' }])
    expect(requests).toHaveLength(1)
  })

  it('aborts a live stream on the signal and reports ABORTED', async () => {
    const { baseUrl } = await withServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(sse(chunk('first')))
      // Never end: the client must cancel.
      setTimeout(() => { response.write(sse(chunk('late'))) }, 5_000).unref?.()
    })
    const controller = new AbortController()
    const adapter = adapterFor(baseUrl)
    const received: string[] = []
    await expect((async () => {
      for await (const event of adapter.streamChat({ ...chatRequest(), signal: controller.signal })) {
        if (event.type === 'text_delta') received.push(event.text)
        if (received.length === 1) controller.abort()
      }
    })()).rejects.toMatchObject({ code: 'ABORTED' })
    expect(received).toEqual(['first'])
  })

  it('maps an unreachable endpoint to a network error', async () => {
    const adapter = adapterFor('http://127.0.0.1:1/v1')
    await expect(adapter.listModels()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(describeAdapterError(new AdapterError('NETWORK_ERROR', 'x'))).toContain('could not be reached')
  })

  it('never puts the key in an error message it produces', () => {
    for (const code of ['AUTHENTICATION_ERROR', 'RATE_LIMITED', 'NETWORK_ERROR', 'MALFORMED_STREAM', 'HTTP_ERROR'] as const) {
      const message = describeAdapterError(new AdapterError(code, 'raw detail sk-test-dummy', 500))
      expect(message).not.toContain('sk-test-dummy')
      expect(message).not.toContain('raw detail')
    }
  })
})
