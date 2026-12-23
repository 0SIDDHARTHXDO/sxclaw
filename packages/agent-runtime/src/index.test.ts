import { AdapterError } from '@openassist/providers'
import type { ChatRequest, ModelAdapter, StreamEvent } from '@openassist/providers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_RUN_TIMEOUT_MS, runSingleTurnChat } from './index'

function mockAdapter(stream: (request: ChatRequest) => AsyncIterable<StreamEvent>): ModelAdapter {
  return {
    id: 'mock',
    label: 'Mock',
    baseUrl: 'https://provider.invalid',
    listModels: vi.fn(async () => []),
    streamChat: vi.fn(stream)
  }
}

async function* events(...items: StreamEvent[]): AsyncIterable<StreamEvent> {
  yield* items
}

const input = { model: 'test-model', messages: [{ role: 'user' as const, content: 'Hello' }] }

afterEach(() => {
  vi.useRealTimers()
})

describe('runSingleTurnChat', () => {
  it('keeps reasoning-only provider activity alive, but still stops a silent stream', async () => {
    vi.useFakeTimers()
    const activity = vi.fn()
    const adapter = mockAdapter(async function* (request) {
      for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setTimeout(resolve, 80))
        request.onActivity?.()
      }
      yield { type: 'text_delta', text: 'finished' } as const
      yield { type: 'finish', reason: 'stop' } as const
    })
    const pending = runSingleTurnChat(adapter, { ...input, idleTimeoutMs: 100, timeoutMs: 1000 }, { onActivity: activity })
    await vi.advanceTimersByTimeAsync(400)
    expect(await pending).toMatchObject({ status: 'completed', text: 'finished' })
    expect(activity).toHaveBeenCalledTimes(6)
    expect(vi.getTimerCount()).toBe(0)

    const silent = mockAdapter(async function* () { await new Promise(() => {}); yield { type: 'finish', reason: 'stop' } as const })
    const stalled = runSingleTurnChat(silent, { ...input, idleTimeoutMs: 100, timeoutMs: 1000 })
    await vi.advanceTimersByTimeAsync(101)
    expect(await stalled).toMatchObject({ status: 'aborted', abortReason: 'adapter' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('aggregates streaming text and emits ordered callbacks', async () => {
    const seen: string[] = []
    const adapter = mockAdapter(() => events(
      { type: 'text_delta', text: 'Hel' },
      { type: 'text_delta', text: 'lo' },
      { type: 'finish', reason: 'stop' }
    ))

    const result = await runSingleTurnChat(adapter, input, {
      onEvent: (event) => seen.push(`event:${event.type}`),
      onTextDelta: (event) => seen.push(`text:${event.text}`),
      onFinish: (event) => seen.push(`finish:${event.reason}`)
    })

    expect(result).toEqual({
      status: 'completed',
      text: 'Hello',
      toolCalls: [],
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      finishReason: 'stop'
    })
    expect(seen).toEqual([
      'event:text_delta', 'text:Hel',
      'event:text_delta', 'text:lo',
      'event:finish', 'finish:stop'
    ])
    expect(adapter.streamChat).toHaveBeenCalledWith(expect.objectContaining({
      model: 'test-model', messages: input.messages, signal: expect.any(AbortSignal)
    }))
  })

  it('aggregates split tool arguments by index without executing tools', async () => {
    const toolDeltas: StreamEvent[] = []
    const adapter = mockAdapter(() => events(
      { type: 'tool_call_delta', index: 1, id: 'b', name: 'write' },
      { type: 'tool_call_delta', index: 0, id: 'a', name: 'read', argumentsDelta: '{"pa' },
      { type: 'tool_call_delta', index: 0, argumentsDelta: 'th":"x"}' },
      { type: 'tool_call_delta', index: 1, argumentsDelta: '{"value":1}' },
      { type: 'finish', reason: 'tool_calls' }
    ))

    const result = await runSingleTurnChat(adapter, {
      ...input,
      tools: [{ name: 'read', inputSchema: { type: 'object' } }]
    }, { onToolCallDelta: (event) => toolDeltas.push(event) })

    expect(result.toolCalls).toEqual([
      { index: 0, id: 'a', name: 'read', arguments: '{"path":"x"}' },
      { index: 1, id: 'b', name: 'write', arguments: '{"value":1}' }
    ])
    expect(toolDeltas).toHaveLength(4)
  })

  it('merges partial usage and honors an explicit total', async () => {
    const usageEvents: StreamEvent[] = []
    const adapter = mockAdapter(() => events(
      { type: 'usage', inputTokens: 5 },
      { type: 'usage', outputTokens: 8 },
      { type: 'usage', totalTokens: 20 },
      { type: 'finish', reason: 'stop' }
    ))

    const result = await runSingleTurnChat(adapter, input, {
      onUsage: (event) => usageEvents.push(event)
    })

    expect(result.usage).toEqual({ inputTokens: 5, outputTokens: 8, totalTokens: 20 })
    expect(usageEvents).toHaveLength(3)
  })

  it('derives total usage from separately streamed counts', async () => {
    const adapter = mockAdapter(() => events(
      { type: 'usage', inputTokens: 5 },
      { type: 'usage', outputTokens: 8 },
      { type: 'finish', reason: 'stop' }
    ))

    await expect(runSingleTurnChat(adapter, input)).resolves.toMatchObject({
      usage: { inputTokens: 5, outputTokens: 8, totalTokens: 13 }
    })
  })

  it('aborts promptly through a parent signal and preserves partial output', async () => {
    const controller = new AbortController()
    let suppliedSignal: AbortSignal | undefined
    const adapter = mockAdapter((request) => {
      suppliedSignal = request.signal
      return (async function* () {
        yield { type: 'text_delta', text: 'partial' }
        await new Promise<never>(() => undefined)
      })()
    })

    const observed: string[] = []
    const pending = runSingleTurnChat(adapter, { ...input, signal: controller.signal }, { onTextDelta: (event) => observed.push(event.text) })
    await vi.waitFor(() => expect(observed).toEqual(['partial']))
    controller.abort()

    await expect(pending).resolves.toMatchObject({
      status: 'aborted', abortReason: 'parent', text: 'partial'
    })
    expect(suppliedSignal?.aborted).toBe(true)
  })

  it('times out promptly and enforces the timeout cap', async () => {
    vi.useFakeTimers()
    const adapter = mockAdapter(() => (async function* () {
      await new Promise<never>(() => undefined)
    })())

    const pending = runSingleTurnChat(adapter, { ...input, timeoutMs: 25 })
    await vi.advanceTimersByTimeAsync(25)
    await expect(pending).resolves.toMatchObject({ status: 'aborted', abortReason: 'timeout' })

    await expect(runSingleTurnChat(adapter, { ...input, timeoutMs: MAX_RUN_TIMEOUT_MS + 1 })).resolves.toMatchObject({
      status: 'failed', error: { code: 'CONFIGURATION_ERROR' }
    })
  })

  it('explains a credit refusal without revealing the provider body or losing partial output', async () => {
    const adapter = mockAdapter(() => (async function* () {
      yield { type: 'text_delta', text: 'partial' }
      throw new AdapterError('HTTP_ERROR', 'private account details', 402)
    })())
    const result = await runSingleTurnChat(adapter, input)
    expect(result).toMatchObject({
      status: 'failed', text: 'partial',
      error: { code: 'PROVIDER_ERROR', message: expect.stringMatching(/HTTP 402.*billing.*another model/) }
    })
    expect(JSON.stringify(result)).not.toContain('private account details')
  })

  it('normalizes adapter aborts and does not expose provider errors', async () => {
    const aborted = mockAdapter(() => (async function* () {
      throw new AdapterError('ABORTED', 'secret provider abort details')
    })())
    await expect(runSingleTurnChat(aborted, input)).resolves.toMatchObject({
      status: 'aborted', abortReason: 'adapter'
    })

    const failed = mockAdapter(() => (async function* () {
      yield { type: 'text_delta', text: 'kept' }
      throw new AdapterError('HTTP_ERROR', 'secret upstream body', 503)
    })())
    const result = await runSingleTurnChat(failed, input)
    expect(result).toMatchObject({
      status: 'failed', text: 'kept', error: { code: 'PROVIDER_ERROR', message: 'The model request failed' }
    })
    expect(JSON.stringify(result)).not.toContain('secret')
    expect(JSON.stringify(result)).not.toContain('503')
  })

  it.each([
    ['missing finish', [{ type: 'text_delta', text: 'partial' }]],
    ['event after finish', [{ type: 'finish', reason: 'stop' }, { type: 'text_delta', text: 'late' }]],
    ['conflicting tool identity', [
      { type: 'tool_call_delta', index: 0, id: 'one', name: 'read' },
      { type: 'tool_call_delta', index: 0, id: 'two' },
      { type: 'finish', reason: 'tool_calls' }
    ]],
    ['incomplete tool call', [
      { type: 'tool_call_delta', index: 0, argumentsDelta: '{}' },
      { type: 'finish', reason: 'tool_calls' }
    ]]
  ])('fails malformed streams precisely: %s', async (_name, streamItems) => {
    const adapter = mockAdapter(() => events(...streamItems as StreamEvent[]))
    const result = await runSingleTurnChat(adapter, input)
    expect(result).toMatchObject({ status: 'failed', error: { code: 'MALFORMED_STREAM' } })
    expect(result.text).toBe(_name === 'missing finish' ? 'partial' : '')
  })

  it('rejects output after finish while retaining earlier text', async () => {
    const adapter = mockAdapter(() => events(
      { type: 'text_delta', text: 'done text' },
      { type: 'finish', reason: 'stop' },
      { type: 'text_delta', text: 'late noise' },
      { type: 'finish', reason: 'stop' }
    ))
    const result = await runSingleTurnChat(adapter, input)
    expect(result).toMatchObject({ status: 'failed', error: { code: 'MALFORMED_STREAM' } })
    expect(result.text).toBe('done text')
  })

  it('preserves text, tool, and usage output when a malformed event follows', async () => {
    const adapter = mockAdapter(() => events(
      { type: 'text_delta', text: 'partial' },
      { type: 'tool_call_delta', index: 0, id: 'call-1', name: 'read', argumentsDelta: '{' },
      { type: 'usage', inputTokens: 3 },
      { type: 'usage', inputTokens: -1 } as StreamEvent
    ))

    const result = await runSingleTurnChat(adapter, input)
    expect(result).toMatchObject({
      status: 'failed',
      error: { code: 'MALFORMED_STREAM' },
      text: 'partial',
      toolCalls: [{ index: 0, id: 'call-1', name: 'read', arguments: '{' }],
      usage: { inputTokens: 3, outputTokens: 0, totalTokens: 3 }
    })
  })
})
