import { describe, expect, it, vi } from 'vitest'
import { GoogleGeminiAdapter } from './google-gemini'
import { collect, jsonResponse, sseResponse } from './test-helpers'

const apiKey = 'google-secret'

describe('GoogleGeminiAdapter', () => {
  it('lists models and puts the key in a header rather than the URL', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => jsonResponse({ models: [{ name: 'models/gemini-flash', displayName: 'Gemini Flash', inputTokenLimit: 1000, supportedGenerationMethods: ['generateContent'] }] }))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    await expect(adapter.listModels()).resolves.toEqual([{ id: 'gemini-flash', name: 'Gemini Flash', contextWindow: 1000, capabilities: ['generateContent'] }])
    expect(fetch).toHaveBeenCalledWith('https://generativelanguage.googleapis.com/v1beta/models', expect.objectContaining({
      headers: expect.objectContaining({ 'x-goog-api-key': apiKey })
    }))
    expect(String(fetch.mock.calls[0]?.[0])).not.toContain(apiKey)
  })

  it('constructs native streaming URLs and normalizes text, tools, usage, and finish', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => sseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"Hi"},{"functionCall":{"name":"lookup","args":{"id":1}}}]}}],"usageMetadata":{"promptTokenCount":2,"candidatesTokenCount":3,"totalTokenCount":5}}\n\n',
      'data: {"candidates":[{"finishReason":"STOP"}]}\n\n',
      'data: [DONE]\n\n'
    ]))
    const adapter = new GoogleGeminiAdapter({ apiKey, baseUrl: 'https://google.example/v1beta/', fetch })
    const events = await collect(adapter.streamChat({
      model: 'models/gemini flash', messages: [{ role: 'system', content: 'Helpful' }, { role: 'user', content: 'Hi' }],
      tools: [{ name: 'lookup', inputSchema: { type: 'object' } }], maxTokens: 20
    }))
    expect(fetch.mock.calls[0]?.[0]).toBe('https://google.example/v1beta/models/gemini%20flash:streamGenerateContent?alt=sse')
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' })
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      systemInstruction: { parts: [{ text: 'Helpful' }] }, generationConfig: { maxOutputTokens: 20 },
      tools: [{ functionDeclarations: [{ name: 'lookup' }] }]
    })
    expect(events).toEqual([
      { type: 'usage', inputTokens: 2, outputTokens: 3, totalTokens: 5 },
      { type: 'text_delta', text: 'Hi' },
      { type: 'tool_call_delta', index: 1, id: 'call_0_1', name: 'lookup', argumentsDelta: '{"id":1}' },
      { type: 'finish', reason: 'stop' }
    ])
  })

  it('correlates parallel tool results by call identity, not response order or call ID as name', async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => sseResponse(['data: [DONE]\n\n']))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    await collect(adapter.streamChat({ model: 'gemini', messages: [
      { role: 'assistant', content: '', toolCalls: [
        { id: 'opaque-a', name: 'read_file', arguments: '{"path":"a"}' },
        { id: 'opaque-b', name: 'list_files', arguments: '{}' }
      ] },
      { role: 'tool', toolCallId: 'opaque-b', content: 'files' },
      { role: 'tool', toolCallId: 'opaque-a', content: 'contents' }
    ] }))
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))
    expect(body.contents[1].parts).toEqual([{ functionResponse: { name: 'list_files', response: { result: 'files' } } }])
    expect(body.contents[2].parts).toEqual([{ functionResponse: { name: 'read_file', response: { result: 'contents' } } }])
  })

  it('fails before dispatch for unmatched or duplicate tool results', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: [DONE]\n\n']))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    await expect(collect(adapter.streamChat({ model: 'gemini', messages: [{ role: 'tool', toolCallId: 'unknown', content: 'result' }] }))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    await expect(collect(adapter.streamChat({ model: 'gemini', messages: [
      { role: 'assistant', content: '', toolCalls: [{ id: 'call', name: 'read_file', arguments: '{}' }] },
      { role: 'tool', toolCallId: 'call', content: 'first' },
      { role: 'tool', toolCallId: 'call', content: 'duplicate' }
    ] }))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('preserves opaque function-call metadata through the real shared Agent loop', async () => {
    const { AgentLoopRunner } = await import('@openassist/agent-runtime')
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => sseResponse(fetch.mock.calls.length === 1
      ? ['data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"lookup","id":"provider-call","args":{}},"thoughtSignature":"opaque-signed-bytes=="}]},"finishReason":"STOP"}]}\n\n']
      : ['data: {"candidates":[{"content":{"parts":[{"text":"Done"}]},"finishReason":"STOP"}]}\n\n']))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    const runner = new AgentLoopRunner(adapter, async () => ({ content: 'tool-result', isError: false }))
    const result = await runner.run({ model: 'exact-model', messages: [{ role: 'user', content: 'look up' }], tools: [{ name: 'lookup', inputSchema: { type: 'object' } }] })
    expect(result.status).toBe('completed')
    const body = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))
    expect(body.contents[1].parts).toContainEqual({ functionCall: { name: 'lookup', id: 'provider-call', args: {} }, thoughtSignature: 'opaque-signed-bytes==' })
    expect(body.contents[2].parts).toEqual([{ functionResponse: { name: 'lookup', id: 'provider-call', response: { result: 'tool-result' } } }])
  })

  it('normalizes DONE when Gemini omits a finish reason', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: [DONE]\n\n']))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    await expect(collect(adapter.streamChat({ model: 'gemini', messages: [] }))).resolves.toEqual([{ type: 'finish', reason: 'done' }])
  })

  it('rejects malformed candidates defensively', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: {"candidates":"bad"}\n\n']))
    const adapter = new GoogleGeminiAdapter({ apiKey, fetch })
    await expect(collect(adapter.streamChat({ model: 'gemini', messages: [] }))).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
  })
})
