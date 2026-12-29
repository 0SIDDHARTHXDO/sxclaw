import { describe, expect, it, vi } from 'vitest'
import { AdapterError } from './errors'
import { OpenAICompatibleAdapter } from './openai-compatible'
import { collect, jsonResponse, sseResponse } from './test-helpers'

const key = 'sk-never-expose-this'

describe('OpenAICompatibleAdapter', () => {
  it('returns a transient error immediately when a backup is selected and keeps that preference local', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _options?: RequestInit) => new Response('', {status:429}))
    const adapter = new OpenAICompatibleAdapter({ provider:'openai', apiKey:key, fetch })
    await expect(collect(adapter.streamChat({model:'m', messages:[], preferBackup:true}))).rejects.toMatchObject({code:'RATE_LIMITED'})
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).not.toHaveProperty('preferBackup')
  })
  it('requests low-latency routing for the selected OpenRouter model', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => sseResponse(['data: [DONE]\n\n']))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openrouter', apiKey: key, fetch })
    await collect(adapter.streamChat({ model: 'selected:free', messages: [] }))
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({ model: 'selected:free', provider: { sort: 'latency' } })
  })
  it('reuses a working gateway route for subsequent chat requests', async () => {
    const urls: string[] = []
    const fetch = vi.fn(async (url: string | URL | Request) => {
      urls.push(String(url))
      return String(url).includes('/v1/') ? sseResponse(['data: [DONE]\n\n']) : new Response('', { status: 404 })
    })
    for (let turn = 0; turn < 2; turn++) {
      const adapter = new OpenAICompatibleAdapter({ provider: 'custom', baseUrl: 'https://routing-test.example', apiKey: key, fetch })
      await collect(adapter.streamChat({ model: 'selected', messages: [] }))
    }
    expect(urls.map(url => new URL(url).pathname)).toEqual(['/chat/completions', '/v1/chat/completions', '/v1/chat/completions'])
  })
  it('signals reasoning-only stream activity without exposing its payload as answer text', async () => {
    const onActivity = vi.fn()
    const fetch = vi.fn(async () => sseResponse([
      'data: {"choices":[{"delta":{"reasoning":"private reasoning"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"answer"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n'
    ]))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch })
    const events = await collect(adapter.streamChat({ model: 'm', messages: [], onActivity }))
    expect(onActivity).toHaveBeenCalledTimes(2)
    expect(onActivity.mock.calls).toEqual([[], []])
    expect(events).toEqual([{ type: 'text_delta', text: 'answer' }, { type: 'finish', reason: 'stop' }])
  })

  it.each([
    ['openai', 'https://api.openai.com/v1/models'],
    ['openrouter', 'https://openrouter.ai/api/v1/models'],
    ['groq', 'https://api.groq.com/openai/v1/models'],
    ['mistral', 'https://api.mistral.ai/v1/models'],
    ['deepseek', 'https://api.deepseek.com/v1/models']
  ] as const)('lists %s models using its standard URL', async (provider, expectedUrl) => {
    const fetch = vi.fn(async () => jsonResponse({ data: [{ id: 'model-1', owned_by: 'vendor' }] }))
    const adapter = new OpenAICompatibleAdapter({ provider, apiKey: key, fetch })
    await expect(adapter.listModels()).resolves.toEqual([{ id: 'model-1', name: 'model-1', ownedBy: 'vendor' }])
    expect(fetch).toHaveBeenCalledWith(expectedUrl, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${key}` })
    }))
  })

  it('constructs custom chat requests and normalizes text, tool, usage, and finish events', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => sseResponse([
      'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"search","arguments":"{\\"q\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"hi\\"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":3,"completion_tokens":4,"total_tokens":7}}\n\n',
      'data: [DONE]\n\n'
    ]))
    const adapter = new OpenAICompatibleAdapter({ provider: 'custom', baseUrl: 'https://llm.example/v1/', apiKey: key, fetch })
    const events = await collect(adapter.streamChat({
      model: 'chosen', messages: [{ role: 'user', content: 'Hi' }],
      tools: [{ name: 'search', inputSchema: { type: 'object' } }]
    }))

    expect(fetch).toHaveBeenCalledWith('https://llm.example/v1/chat/completions', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' })
    }))
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))
    expect(body).toMatchObject({ model: 'chosen', stream: true, tools: [{ type: 'function' }] })
    expect(events).toEqual([
      { type: 'text_delta', text: 'Hello ' },
      { type: 'tool_call_delta', index: 0, id: 'call_1', name: 'search', argumentsDelta: '{"q":' },
      { type: 'usage', inputTokens: 3, outputTokens: 4, totalTokens: 7 },
      { type: 'tool_call_delta', index: 0, argumentsDelta: '"hi"}' },
      { type: 'finish', reason: 'tool_calls' }
    ])
  })

  it('turns DONE into a finish event when no finish reason was sent', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: [DONE]\n\n']))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch })
    await expect(collect(adapter.streamChat({ model: 'm', messages: [] }))).resolves.toEqual([{ type: 'finish', reason: 'done' }])
  })

  it('uses at most three attempts for 429 and 5xx and honors Retry-After', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
    const sleep = vi.fn(async (_milliseconds: number, _signal?: AbortSignal) => undefined)
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch, sleep })
    await expect(adapter.listModels()).resolves.toEqual([])
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([2000, 500])
  })

  it('retries an empty catalog body within the same attempt budget', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('')).mockResolvedValueOnce(jsonResponse({ data: [{ id: 'custom' }] }))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch, sleep: async () => {} })
    expect(await adapter.listModels()).toEqual([{ id: 'custom', name: 'custom' }])
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not retry 401 and never exposes the key in errors', async () => {
    const fetch = vi.fn(async () => new Response(`invalid ${key}`, { status: 401 }))
    const sleep = vi.fn(async () => undefined)
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch, sleep })
    const error = await adapter.listModels().catch((value: unknown) => value)
    expect(error).toBeInstanceOf(AdapterError)
    expect(error).toMatchObject({ code: 'AUTHENTICATION_ERROR', status: 401 })
    expect(String(error)).not.toContain(key)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('supports a local OpenAI-compatible server with an optional API key', async () => {
    const fetchWithoutKey = vi.fn(async () => jsonResponse({ data: [{ id: 'local-model' }] }))
    const local = new OpenAICompatibleAdapter({
      provider: 'local',
      baseUrl: 'http://127.0.0.1:1234/v1',
      fetch: fetchWithoutKey
    })
    await expect(local.listModels()).resolves.toEqual([{ id: 'local-model', name: 'local-model' }])
    expect(fetchWithoutKey).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/v1/models',
      expect.objectContaining({ headers: { Accept: 'application/json' } })
    )

    const fetchWithKey = vi.fn(async () => jsonResponse({ data: [] }))
    const protectedLocal = new OpenAICompatibleAdapter({
      provider: 'local',
      baseUrl: 'http://localhost:8000/v1',
      apiKey: 'local-secret',
      fetch: fetchWithKey
    })
    await protectedLocal.listModels()
    expect(fetchWithKey).toHaveBeenCalledWith(
      'http://localhost:8000/v1/models',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer local-secret' }) })
    )
  })

  it('requires an explicit base URL for a local provider', () => {
    expect(() => new OpenAICompatibleAdapter({ provider: 'local' })).toThrowError(
      expect.objectContaining({ code: 'CONFIGURATION_ERROR' })
    )
  })

  it('supports Ollama without an API key or authorization header', async () => {
    const fetch = vi.fn(async () => jsonResponse({ data: [] }))
    const adapter = new OpenAICompatibleAdapter({ provider: 'ollama', fetch })
    await adapter.listModels()
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:11434/v1/models', expect.objectContaining({ headers: { Accept: 'application/json' } }))
  })

  it('throws a stable code for malformed events', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: not-json\n\n']))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch })
    await expect(collect(adapter.streamChat({ model: 'm', messages: [] }))).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
  })

  it('forwards abort signals and reports a stable aborted error', async () => {
    const controller = new AbortController()
    const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      controller.abort()
      expect(init?.signal?.aborted).toBe(true)
      throw new DOMException('request including secret details', 'AbortError')
    })
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch })
    await expect(adapter.listModels(controller.signal)).rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('rejects malformed model lists defensively', async () => {
    const fetch = vi.fn(async () => jsonResponse({ data: [{ name: 'missing-id' }] }))
    const adapter = new OpenAICompatibleAdapter({ provider: 'openai', apiKey: key, fetch })
    await expect(adapter.listModels()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})
