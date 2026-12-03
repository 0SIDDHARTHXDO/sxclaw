import { describe, expect, it, vi } from 'vitest'
import { AnthropicAdapter } from './anthropic'
import { collect, jsonResponse, sseResponse } from './test-helpers'

const apiKey = 'anthropic-secret'

describe('AnthropicAdapter', () => {
  it('uses native model and Messages endpoints with Anthropic headers', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'claude-1', display_name: 'Claude' }] }))
      .mockResolvedValueOnce(sseResponse(['event: message_stop\ndata: {"type":"message_stop"}\n\n']))
    const adapter = new AnthropicAdapter({ apiKey, baseUrl: 'https://anthropic.example/v1/', fetch })
    await expect(adapter.listModels()).resolves.toEqual([{ id: 'claude-1', name: 'Claude' }])
    await collect(adapter.streamChat({ model: 'claude-1', messages: [{ role: 'system', content: 'Safe' }, { role: 'user', content: 'Hi' }] }))
    expect(fetch.mock.calls[0]?.[0]).toBe('https://anthropic.example/v1/models')
    expect(fetch.mock.calls[1]?.[0]).toBe('https://anthropic.example/v1/messages')
    expect(fetch.mock.calls[1]?.[1]?.headers).toMatchObject({ 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' })
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({ system: 'Safe', stream: true, max_tokens: 4096 })
  })

  it('normalizes native text, tool JSON deltas, usage, and finish', async () => {
    const fetch = vi.fn(async () => sseResponse([
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":5}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tool_1","name":"read"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a\\"}"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":8}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    ]))
    const adapter = new AnthropicAdapter({ apiKey, fetch })
    await expect(collect(adapter.streamChat({ model: 'claude', messages: [] }))).resolves.toEqual([
      { type: 'usage', inputTokens: 5 },
      { type: 'tool_call_delta', index: 1, id: 'tool_1', name: 'read' },
      { type: 'text_delta', text: 'Hello' },
      { type: 'tool_call_delta', index: 1, argumentsDelta: '{"path":"a"}' },
      { type: 'usage', outputTokens: 8 },
      { type: 'finish', reason: 'tool_use' }
    ])
  })

  it('rejects malformed native events with a stable code', async () => {
    const fetch = vi.fn(async () => sseResponse(['data: {"type":"content_block_delta","index":"bad","delta":{}}\n\n']))
    const adapter = new AnthropicAdapter({ apiKey, fetch })
    await expect(collect(adapter.streamChat({ model: 'claude', messages: [] }))).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
  })
})
