import { describe, expect, it, vi } from 'vitest'
import { AnthropicAdapter } from './anthropic'
import { GoogleGeminiAdapter } from './google-gemini'
import { describeAdapterError } from './errors'
import { OpenAICompatibleAdapter } from './openai-compatible'
import { parseSse } from './sse'
import { collect, jsonResponse, sseResponse } from './test-helpers'
import type { ChatRequest, StreamEvent } from './types'

const request: ChatRequest = { model: 'custom-model', messages: [{ role: 'user', content: 'Hello' }] }
const secret = 'sk-response-must-not-echo-this'
const wire = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
function fixture(responses: Array<Response | (() => Response)>, baseUrl = 'https://example.invalid') {
  let index = 0
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const value = responses[index++]
    if (!value) throw new Error('Unexpected duplicate request')
    return typeof value === 'function' ? value() : value
  })
  return { fetch, adapter: new OpenAICompatibleAdapter({ provider: 'custom', baseUrl, apiKey: secret, fetch }) }
}

describe('OpenAI protocol fixtures', () => {
  it('accepts role-only, null content/usage, known extras and usage after finish before DONE', async () => {
    const { adapter, fetch } = fixture([sseResponse([
      ': keep-alive\r\n\r\n',
      wire({ id: 'x', choices: [{ index: 0, delta: { role: 'assistant', content: null }, logprobs: null, finish_reason: null }], usage: null }),
      wire({ choices: [{ delta: { content: 'Hello', reasoning_content: 'not answer text' } }], usage: null }),
      wire({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      wire({ choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }),
      wire({ choices: [], usage: null }),
      'data: [DONE]'
    ])])
    expect(await collect(adapter.streamChat(request))).toEqual([
      { type: 'text_delta', text: 'Hello' }, { type: 'finish', reason: 'stop' },
      { type: 'usage', inputTokens: 4, outputTokens: 2, totalTokens: 6 }
    ])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('supports a complete non-SSE JSON tool response with null content', async () => {
    const { adapter, fetch } = fixture([jsonResponse({ choices: [{ message: {
      role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'lookup', arguments: '{}' } }]
    }, finish_reason: 'tool_calls' }], usage: null })])
    expect(await collect(adapter.streamChat(request))).toEqual([
      { type: 'tool_call_delta', index: 0, id: 'a', name: 'lookup', argumentsDelta: '{}' },
      { type: 'finish', reason: 'tool_calls' }
    ])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('supports compatible JSON text even if finish_reason was omitted', async () => {
    const { adapter } = fixture([jsonResponse({ choices: [{ message: { content: 'Complete' } }] })])
    expect(await collect(adapter.streamChat(request))).toEqual([{ type: 'text_delta', text: 'Complete' }, { type: 'finish', reason: 'done' }])
  })

  it.each([
    [{ error: { message: secret } }, 'HTTP_ERROR'],
    [{ choices: [] }, 'INVALID_RESPONSE'],
    [{ choices: [], usage: { prompt_tokens: 1 } }, 'INVALID_RESPONSE'],
    [{ choices: [{ message: {} }] }, 'INVALID_RESPONSE'],
    [{ choices: [{ message: { content: 'looks-valid' } }], usage: { prompt_tokens: -1 } }, 'INVALID_RESPONSE'],
    [{ choices: [{ message: { content: 'first' } }, { message: null }] }, 'INVALID_RESPONSE']
  ])('rejects JSON %j without output or replay', async (payload, code) => {
    const { adapter, fetch } = fixture([jsonResponse(payload)])
    const emitted: StreamEvent[] = []
    const error = await (async () => { for await (const event of adapter.streamChat(request)) emitted.push(event) })().catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code })
    expect(emitted).toEqual([])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(error)).not.toContain(secret)
    expect(describeAdapterError(error)).not.toContain(secret)
  })

  it.each([
    wire({ error: { message: secret } }),
    'data: {broken\n\n',
    wire({ choices: [{ delta: { content: 42 } }] }),
    wire({ choices: [{ delta: { tool_calls: [{ index: 'bad', id: 'x' }] } }] })
  ])('preserves previously emitted text and never replays after an invalid stream event', async (invalid) => {
    const { adapter, fetch } = fixture([sseResponse([wire({ choices: [{ delta: { content: 'partial' } }] }), invalid])])
    const emitted: StreamEvent[] = []
    const error = await (async () => { for await (const event of adapter.streamChat(request)) emitted.push(event) })().catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: invalid.includes('"error"') ? 'HTTP_ERROR' : 'MALFORMED_STREAM' })
    expect(emitted).toEqual([{ type: 'text_delta', text: 'partial' }])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(error)).not.toContain(secret)
  })

  it.each([
    ['https://missing-route.invalid', () => new Response(secret, { status: 404 })],
    ['https://html-route.invalid', () => new Response(`<html>${secret}</html>`, { headers: { 'content-type': 'text/html' } })]
  ] as const)('falls back to same-origin /v1 only before any output at %s', async (base, first) => {
    const { adapter, fetch } = fixture([first, jsonResponse({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] })], base)
    expect(await collect(adapter.streamChat(request))).toEqual([{ type: 'text_delta', text: 'ok' }, { type: 'finish', reason: 'stop' }])
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([`${base}/chat/completions`, `${base}/v1/chat/completions`])
    expect(fetch.mock.calls.every((call) => call[1]?.redirect === 'error')).toBe(true)
  })

  it('never falls back on a body read failure and hides the raw network error', async () => {
    const response = new Response('', { headers: { 'content-type': 'application/json' } })
    vi.spyOn(response, 'text').mockRejectedValue(new Error(secret))
    const { adapter, fetch } = fixture([response])
    const error = await collect(adapter.streamChat(request)).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: 'NETWORK_ERROR' })
    expect(String(error)).not.toContain(secret)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('disposes terminal HTTP errors without reading or echoing their body', async () => {
    const response = new Response(secret, { status: 401 })
    const cancel = vi.spyOn(response.body!, 'cancel')
    const { adapter, fetch } = fixture([response])
    await expect(collect(adapter.streamChat(request))).rejects.toMatchObject({ code: 'AUTHENTICATION_ERROR', status: 401 })
    expect(cancel).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('cancels a pending reader promptly and does not consume already-buffered post-abort events', async () => {
    const cancel = vi.fn()
    const response = new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(wire({ choices: [{ delta: { content: 'first' } }] }))) }, cancel }))
    Object.defineProperty(response, 'headers', { value: new Headers({ 'content-type': 'text/event-stream' }) })
    const { adapter } = fixture([response])
    const controller = new AbortController()
    const iterator = adapter.streamChat({ ...request, signal: controller.signal })
    expect((await iterator.next()).value).toEqual({ type: 'text_delta', text: 'first' })
    const next = iterator.next()
    controller.abort()
    await expect(next).rejects.toMatchObject({ code: 'ABORTED' })
    expect(cancel).toHaveBeenCalledOnce()

    const packed = fixture([sseResponse([wire({ choices: [{ delta: { content: 'one' } }] }) + wire({ choices: [{ delta: { content: 'two' } }] }) + 'data: [DONE]\n\n'])])
    const stop = new AbortController()
    const seen: StreamEvent[] = []
    await expect((async () => {
      for await (const event of packed.adapter.streamChat({ ...request, signal: stop.signal })) { seen.push(event); stop.abort() }
    })()).rejects.toMatchObject({ code: 'ABORTED' })
    expect(seen).toEqual([{ type: 'text_delta', text: 'one' }])
  })

  it('parses CRLF boundaries split between network chunks exactly once', async () => {
    const events = []
    for await (const event of parseSse(sseResponse(['data: first\r', '\n\r', '\ndata: second\r', '\n\r', '\n']))) events.push(event)
    expect(events).toEqual([{ data: 'first' }, { data: 'second' }])
  })
})

describe('native provider protocol fixtures', () => {
  it('accepts Anthropic empty-object tool input at block stop and ignores known thinking extras', async () => {
    const fetch = vi.fn(async () => sseResponse([
      wire({ type: 'ping' }),
      wire({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
      wire({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'private' } }),
      wire({ type: 'content_block_stop', index: 0 }),
      wire({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'one', name: 'read', input: {} } }),
      wire({ type: 'content_block_stop', index: 1 }),
      wire({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: null }),
      wire({ type: 'message_stop' })
    ]))
    expect(await collect(new AnthropicAdapter({ apiKey: secret, fetch }).streamChat(request))).toEqual([
      { type: 'tool_call_delta', index: 1, id: 'one', name: 'read' },
      { type: 'tool_call_delta', index: 1, argumentsDelta: '{}' },
      { type: 'finish', reason: 'tool_use' }
    ])
  })

  it('allocates distinct Gemini tool identities when parts restart in subsequent chunks', async () => {
    const fetch = vi.fn(async () => sseResponse([
      wire({ candidates: [{ content: { parts: [{ text: 'private', thought: true }, { functionCall: { name: 'first', args: {} } }] } }] }),
      wire({ candidates: [{ content: { parts: [{ functionCall: { name: 'second', args: {}, id: 'provider-id' } }] }, finishReason: 'STOP' }] })
    ]))
    expect(await collect(new GoogleGeminiAdapter({ apiKey: secret, fetch }).streamChat(request))).toEqual([
      { type: 'tool_call_delta', index: 1, id: 'call_0_1', name: 'first', argumentsDelta: '{}' },
      { type: 'tool_call_delta', index: 2, id: 'provider-id', name: 'second', argumentsDelta: '{}', providerMetadata: { gemini: { functionCallId: 'provider-id' } } },
      { type: 'finish', reason: 'stop' }
    ])
  })

  it.each(['anthropic', 'gemini'] as const)('%s fails truncated streams without fabricating a finish', async (protocol) => {
    const payload = protocol === 'anthropic' ? { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } }
      : { candidates: [{ content: { parts: [{ text: 'partial' }] } }] }
    const fetch = vi.fn(async () => sseResponse([wire(payload)]))
    const adapter = protocol === 'anthropic' ? new AnthropicAdapter({ apiKey: secret, fetch }) : new GoogleGeminiAdapter({ apiKey: secret, fetch })
    const emitted: StreamEvent[] = []
    await expect((async () => { for await (const event of adapter.streamChat(request)) emitted.push(event) })()).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
    expect(emitted).toEqual([{ type: 'text_delta', text: 'partial' }])
  })
})
