import { describe, expect, it, vi } from 'vitest'
import { AdapterError, OpenAICompatibleAdapter } from '@openassist/providers'
import type { ChatRequest, ModelAdapter, ModelReasoningCapabilities, StreamEvent } from '@openassist/providers'
import { AgentLoopRunner, runSingleTurnChat } from './index'

const input = { model: 'any-user-model', messages: [{ role: 'user' as const, content: 'Hi' }] }
const adapter = (items: readonly StreamEvent[]): ModelAdapter => ({
  id: 'fixture', label: 'Fixture', baseUrl: 'https://example.invalid', listModels: vi.fn(async () => []),
  streamChat: vi.fn(async function* () { yield* items })
})
const call: StreamEvent = { type: 'tool_call_delta', index: 0, id: 'one', name: 'read', argumentsDelta: '{}' }
const finish: StreamEvent = { type: 'finish', reason: 'tool_calls' }

describe('strict runtime completion', () => {
  it('allows usage after finish and preserves ordered callbacks exactly', async () => {
    const seen: string[] = []
    const result = await runSingleTurnChat(adapter([
      { type: 'text_delta', text: 'Answer' }, { type: 'finish', reason: 'stop' },
      { type: 'usage', inputTokens: 9, outputTokens: 5, totalTokens: 14 }
    ]), input, { onEvent: (event) => seen.push(event.type) })
    expect(result).toEqual({ status: 'completed', text: 'Answer', toolCalls: [], usage: { inputTokens: 9, outputTokens: 5, totalTokens: 14 }, finishReason: 'stop' })
    expect(seen).toEqual(['text_delta', 'finish', 'usage'])
  })

  it.each([
    ['tool EOF', [call]],
    ['synthetic EOF', [call, { type: 'finish', reason: 'eof' }]],
    ['truncated JSON', [{ ...call, argumentsDelta: '{' }, finish]],
    ['empty arguments', [{ ...call, argumentsDelta: '' }, finish]],
    ['null arguments', [{ ...call, argumentsDelta: 'null' }, finish]],
    ['array arguments', [{ ...call, argumentsDelta: '[]' }, finish]],
    ['changed id', [call, { type: 'tool_call_delta', index: 0, id: 'two' }, finish]],
    ['changed name', [call, { type: 'tool_call_delta', index: 0, name: 'write' }, finish]],
    ['duplicate id', [call, { ...call, index: 1 }, finish]],
    ['missing id', [{ type: 'tool_call_delta', index: 0, name: 'read', argumentsDelta: '{}' }, finish]],
    ['missing name', [{ type: 'tool_call_delta', index: 0, id: 'one', argumentsDelta: '{}' }, finish]],
    ['blank id', [{ ...call, id: ' ' }, finish]],
    ['blank name', [{ ...call, name: ' ' }, finish]],
    ['tool length finish', [call, { type: 'finish', reason: 'length' }]],
    ['tool content filter', [call, { type: 'finish', reason: 'content_filter' }]],
    ['missing calls', [finish]],
    ['unknown normalized event', [call, { type: 'mystery' }, finish]],
    ['malformed usage after finish', [call, finish, { type: 'usage', outputTokens: -1 }]],
    ['duplicate finish', [call, finish, finish]],
    ['tool after finish', [call, finish, { type: 'tool_call_delta', index: 1, id: 'two', name: 'write', argumentsDelta: '{}' }]]
  ])('never executes any tool on %s', async (_name, items) => {
    const execute = vi.fn(async () => ({ content: 'ok', isError: false }))
    const batch = vi.fn(async () => {})
    const result = await new AgentLoopRunner(adapter([{ type: 'text_delta', text: 'partial' }, ...items as StreamEvent[]]), execute, { beforeToolBatch: batch }).run(input)
    expect(result).toEqual({
      status: 'failed', text: 'partial', iterations: 1, toolCallCount: 0,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      error: { code: 'MALFORMED_STREAM', message: 'The model returned an invalid event sequence' }
    })
    expect(execute).not.toHaveBeenCalled()
    expect(batch).not.toHaveBeenCalled()
  })

  it('rejects undeclared tools explicitly without exposing arbitrary tool names', async () => {
    const execute = vi.fn(async () => ({ content: 'ok', isError: false }))
    const result = await new AgentLoopRunner(adapter([call, finish]), execute).run({ ...input, tools: [] })
    expect(result).toMatchObject({ status: 'failed', toolCallCount: 0, error: { code: 'CONFIGURATION_ERROR', message: 'The model requested a tool that is not available for this run' } })
    expect(execute).not.toHaveBeenCalled()
  })

  it('returns network failure with partial text and no raw key or tool execution', async () => {
    const provider = adapter([])
    provider.streamChat = async function* () {
      yield { type: 'text_delta', text: 'kept' }
      yield call
      throw new AdapterError('NETWORK_ERROR', 'sk-private-upstream-response')
    }
    const execute = vi.fn(async () => ({ content: 'ok', isError: false }))
    const result = await new AgentLoopRunner(provider, execute).run(input)
    expect(result).toMatchObject({ status: 'failed', text: 'kept', toolCallCount: 0, error: { code: 'NETWORK_ERROR' } })
    expect(JSON.stringify(result)).not.toContain('sk-private')
    expect(execute).not.toHaveBeenCalled()
  })

  it('pre-aborted requests never contact the model and do not leak an unhandled rejection', async () => {
    const controller = new AbortController()
    controller.abort()
    const provider = adapter([call, finish])
    expect(await runSingleTurnChat(provider, { ...input, signal: controller.signal })).toEqual({ status: 'aborted', abortReason: 'parent', text: '', toolCalls: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } })
    expect(provider.streamChat).not.toHaveBeenCalled()
  })

  it('cancellation during buffered finish never executes a completed-looking tool', async () => {
    const controller = new AbortController()
    const execute = vi.fn(async () => ({ content: 'ok', isError: false }))
    const result = await new AgentLoopRunner(adapter([{ type: 'text_delta', text: 'kept' }, call, finish]), execute).run({ ...input, signal: controller.signal }, {
      onToolCallDelta: () => controller.abort()
    })
    expect(result).toMatchObject({ status: 'aborted', text: 'kept', abortReason: 'parent', toolCallCount: 0 })
    expect(execute).not.toHaveBeenCalled()
  })

  it('passes reasoning and context bounds unchanged on every model step without verification', async () => {
    const requests: ChatRequest[] = []
    const provider = adapter([])
    provider.streamChat = async function* (request) {
      requests.push(request)
      if (requests.length === 1) { yield call; yield finish }
      else { yield { type: 'text_delta', text: 'done' }; yield { type: 'finish', reason: 'stop' } }
    }
    const reasoningCapabilities: ModelReasoningCapabilities = { protocol: 'openai', modes: ['effort'], efforts: ['high'] }
    const result = await new AgentLoopRunner(provider, async () => ({ content: 'tool output', isError: false })).run({
      ...input, reasoning: { mode: 'effort', effort: 'high' }, reasoningCapabilities, contextWindowTokens: 4096, maxTokens: 256
    })
    expect(result).toMatchObject({ status: 'completed', iterations: 2, toolCallCount: 1, text: 'done' })
    expect(requests).toHaveLength(2)
    for (const request of requests) expect(request).toMatchObject({ reasoning: { mode: 'effort', effort: 'high' }, reasoningCapabilities, contextWindowTokens: 4096, maxTokens: 256 })
    expect(provider.listModels).not.toHaveBeenCalled()
  })

  it('checks context again after tool output, without silently dropping history', async () => {
    const provider = adapter([call, finish])
    const result = await new AgentLoopRunner(provider, async () => ({ content: 'x'.repeat(2000), isError: false })).run({ ...input, contextWindowTokens: 1024, maxTokens: 256 })
    expect(result).toMatchObject({ status: 'failed', iterations: 2, toolCallCount: 1, error: { code: 'CONFIGURATION_ERROR' } })
    expect(provider.streamChat).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('integrates genuine OpenAI nulls, finish and usage tail (JSON=%s)', async (json) => {
    const completion = { choices: [{ message: { role: 'assistant', content: 'answer' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 } }
    const chunks = [
      { choices: [{ delta: { role: 'assistant', content: null }, finish_reason: null }], usage: null },
      { choices: [{ delta: { content: 'answer' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: completion.usage }
    ].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
    const fetch = vi.fn(async () => new Response(json ? JSON.stringify(completion) : chunks, { headers: { 'content-type': json ? 'application/json' : 'text/event-stream' } }))
    const provider = new OpenAICompatibleAdapter({ provider: 'custom', baseUrl: 'https://example.invalid', apiKey: 'test', fetch })
    expect(await runSingleTurnChat(provider, input)).toEqual({ status: 'completed', finishReason: 'stop', text: 'answer', toolCalls: [], usage: { inputTokens: 3, outputTokens: 1, totalTokens: 4 } })
    expect(fetch).toHaveBeenCalledOnce()
  })
})
