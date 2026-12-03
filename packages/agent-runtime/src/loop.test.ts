import { describe, expect, it, vi } from 'vitest'
import { AgentLoopRunner, type ToolCallOutcome, type ToolCallRequest } from './index'
import type { ChatRequest, ModelAdapter, StreamEvent } from '@openassist/providers'

interface ScriptedAdapter extends ModelAdapter {
  readonly requests: ChatRequest[]
}

const scriptAdapter = (turns: readonly (readonly StreamEvent[])[]): ScriptedAdapter => {
  const requests: ChatRequest[] = []
  let call = 0

  return {
    id: 'scripted',
    label: 'Scripted',
    baseUrl: 'http://127.0.0.1/v1',
    requests,
    listModels: async () => [],
    streamChat: function (request: ChatRequest): AsyncGenerator<StreamEvent> {
      requests.push(request)
      const events = turns[Math.min(call, turns.length - 1)] ?? []
      call += 1
      return (async function* () {
        for (const event of events) yield event
      })()
    }
  }
}

const toolCallTurn = (id: string, name: string, args: string): readonly StreamEvent[] => [
  { type: 'tool_call_delta', index: 0, id, name, argumentsDelta: args },
  { type: 'finish', reason: 'tool_calls' }
]

describe('AgentLoopRunner', () => {
  it('executes a requested tool and feeds the result back to the model', async () => {
    const adapter = scriptAdapter([
      toolCallTurn('call-1', 'read_file', '{"path":"notes.md"}'),
      [{ type: 'text_delta', text: 'The note says hello.' }, { type: 'finish', reason: 'stop' }]
    ])
    const executeTool = vi.fn(
      async (_call: ToolCallRequest, _signal: AbortSignal): Promise<ToolCallOutcome> => ({
        content: 'hello',
        isError: false
      })
    )

    const result = await new AgentLoopRunner(adapter, executeTool).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'What is in notes.md?' }]
    })

    expect(result).toMatchObject({
      status: 'completed',
      text: 'The note says hello.',
      iterations: 2,
      toolCallCount: 1,
      finishReason: 'stop'
    })
    expect(executeTool).toHaveBeenCalledTimes(1)
    expect(executeTool.mock.calls[0]?.[0]).toEqual({
      id: 'call-1',
      name: 'read_file',
      arguments: '{"path":"notes.md"}'
    })
    expect(adapter.requests[1]?.messages.slice(-2)).toEqual([
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call-1', name: 'read_file', arguments: '{"path":"notes.md"}' }]
      },
      { role: 'tool', content: 'hello', toolCallId: 'call-1' }
    ])
  })

  it('stops at the iteration ceiling instead of looping forever', async () => {
    const adapter = scriptAdapter([toolCallTurn('call-1', 'list_directory', '{}')])
    const result = await new AgentLoopRunner(adapter, async () => ({ content: 'ok', isError: false })).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Keep going' }],
      maxIterations: 2
    })

    expect(result).toMatchObject({
      status: 'completed',
      finishReason: 'max_iterations',
      iterations: 2,
      toolCallCount: 2
    })
  })

  it('fails when the model requests a tool but no tool runtime exists', async () => {
    const adapter = scriptAdapter([toolCallTurn('call-1', 'write_file', '{}')])
    const result = await new AgentLoopRunner(adapter).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Write something' }]
    })

    expect(result).toMatchObject({
      status: 'failed',
      error: { code: 'CONFIGURATION_ERROR' },
      toolCallCount: 0
    })
  })

  it('reports a throwing tool as an error result instead of crashing the run', async () => {
    const adapter = scriptAdapter([
      toolCallTurn('call-1', 'read_file', '{}'),
      [{ type: 'text_delta', text: 'I could not read it.' }, { type: 'finish', reason: 'stop' }]
    ])
    const result = await new AgentLoopRunner(adapter, async () => {
      throw new Error('disk on fire')
    }).run({ model: 'test-model', messages: [{ role: 'user', content: 'Read it' }] })

    expect(result.status).toBe('completed')
    expect(adapter.requests[1]?.messages.at(-1)).toEqual({
      role: 'tool',
      content: 'The tool failed to run.',
      toolCallId: 'call-1'
    })
  })

  it('stops executing further tools once the parent signal aborts', async () => {
    const adapter = scriptAdapter([
      [
        { type: 'tool_call_delta', index: 0, id: 'call-1', name: 'read_file', argumentsDelta: '{}' },
        { type: 'tool_call_delta', index: 1, id: 'call-2', name: 'read_file', argumentsDelta: '{}' },
        { type: 'finish', reason: 'tool_calls' }
      ]
    ])
    const controller = new AbortController()
    const executed: ToolCallRequest[] = []

    const result = await new AgentLoopRunner(adapter, async (call) => {
      executed.push(call)
      controller.abort()
      return { content: 'ok', isError: false }
    }).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Read both' }],
      signal: controller.signal
    })

    expect(result.status).toBe('aborted')
    expect(executed).toHaveLength(1)
  })

  it('runs independent tools together while ordered tools stay sequential', async () => {
    const adapter = scriptAdapter([
      [
        { type: 'tool_call_delta', index: 0, id: 'read-1', name: 'read_file', argumentsDelta: '{}' },
        { type: 'tool_call_delta', index: 1, id: 'read-2', name: 'read_file', argumentsDelta: '{}' },
        { type: 'tool_call_delta', index: 2, id: 'write-1', name: 'write_file', argumentsDelta: '{}' },
        { type: 'tool_call_delta', index: 3, id: 'write-2', name: 'write_file', argumentsDelta: '{}' },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'done' }, { type: 'finish', reason: 'stop' }]
    ])

    let active = 0
    let peakParallel = 0
    const order: string[] = []

    const result = await new AgentLoopRunner(
      adapter,
      async (call) => {
        active += 1
        peakParallel = Math.max(peakParallel, active)
        order.push(call.id)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active -= 1
        return { content: 'ok', isError: false }
      },
      { canRunConcurrently: (call) => call.name === 'read_file' }
    ).run({ model: 'test-model', messages: [{ role: 'user', content: 'go' }] })

    expect(result.status).toBe('completed')
    expect(peakParallel).toBe(2)
    expect(order).toEqual(['read-1', 'read-2', 'write-1', 'write-2'])
    expect(adapter.requests[1]?.messages.filter((message) => message.role === 'tool')).toHaveLength(4)
  })

  it('bounds oversized tool output before it reaches the model', async () => {
    const adapter = scriptAdapter([
      toolCallTurn('call-1', 'read_file', '{}'),
      [{ type: 'text_delta', text: 'read it' }, { type: 'finish', reason: 'stop' }]
    ])

    await new AgentLoopRunner(adapter, async () => ({ content: 'x'.repeat(80_000), isError: false })).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'read' }]
    })

    const toolMessage = adapter.requests[1]?.messages.at(-1)
    expect(typeof toolMessage?.content === 'string' && toolMessage.content.length).toBeLessThan(80_000)
    expect(String(toolMessage?.content)).toContain('[tool output truncated at 50000 characters]')
  })

  it('rejects an out-of-range iteration ceiling', async () => {
    const adapter = scriptAdapter([[{ type: 'finish', reason: 'stop' }]])
    const result = await new AgentLoopRunner(adapter).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hi' }],
      maxIterations: 99
    })

    expect(result).toMatchObject({ status: 'failed', error: { code: 'CONFIGURATION_ERROR' } })
  })

  it('retries one silent malformed turn instead of failing the whole run', async () => {
    // First attempt glitches before anything was streamed (the custom-gateway
    // quirk behind "The model returned an invalid event sequence"); the loop
    // takes one fresh attempt. Second attempt completes normally.
    const turns: readonly (readonly StreamEvent[])[] = [
      [],
      [{ type: 'text_delta', text: 'Recovered reply.' }, { type: 'finish', reason: 'stop' }]
    ]
    let calls = 0
    const adapter = scriptAdapter(turns)
    const original = adapter.streamChat.bind(adapter)
    adapter.streamChat = (request: ChatRequest) => {
      // A truly empty event sequence from the adapter surfaces as a stream that
      // ends before completion — the runner maps it to MALFORMED_STREAM.
      calls += 1
      return original(request)
    }
    const result = await new AgentLoopRunner(adapter).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hi' }]
    })
    expect(calls).toBe(2)
    expect(result).toMatchObject({ status: 'completed', text: 'Recovered reply.' })
  })

  it('does NOT retry a malformed turn once user-visible text was already streamed', async () => {
    // A retry after output would duplicate the transcript, so the honest result
    // stays a failure with the partial text preserved.
    const turns: readonly (readonly StreamEvent[])[] = [
      [{ type: 'text_delta', text: 'partial' }, { type: 'finish', reason: 'eof' }],
      [{ type: 'text_delta', text: 'duplicate!' }, { type: 'finish', reason: 'stop' }]
    ]
    let calls = 0
    const adapter = scriptAdapter(turns)
    const original = adapter.streamChat.bind(adapter)
    adapter.streamChat = (request: ChatRequest) => { calls += 1; return original(request) }
    const result = await new AgentLoopRunner(adapter).run({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hi' }]
    })
    expect(calls).toBe(1)
    expect(result).toMatchObject({ status: 'failed', error: { code: 'MALFORMED_STREAM' } })
    expect(result.text).toBe('partial')
  })
})

// §30.2 batch consent hook: the runner surfaces the whole step ONCE before any of its
// calls executes, so the host can group consecutive same-category approvals.
describe('beforeToolBatch hook', () => {
  it('is called once per step with every tool call, before any execution', async () => {
    const adapter = scriptAdapter([
      [
        { type: 'tool_call_delta', index: 0, id: 'call-a', name: 'move_to_trash', argumentsDelta: '{"path":"a"}' },
        { type: 'tool_call_delta', index: 1, id: 'call-b', name: 'move_to_trash', argumentsDelta: '{"path":"b"}' },
        { type: 'tool_call_delta', index: 2, id: 'call-c', name: 'move_to_trash', argumentsDelta: '{"path":"c"}' },
        { type: 'finish', reason: 'tool_calls' }
      ],
      [{ type: 'text_delta', text: 'done' }, { type: 'finish', reason: 'stop' }]
    ])
    const batches: string[][] = []
    const executed: string[] = []
    const executeTool = vi.fn(async (call: ToolCallRequest): Promise<ToolCallOutcome> => {
      executed.push(call.id)
      return { content: 'ok', isError: false }
    })

    const runner = new AgentLoopRunner(adapter, executeTool, {
      canRunConcurrently: () => false,
      beforeToolBatch: async (requests) => {
        // Nothing has executed yet when the hook runs.
        expect(executed).toHaveLength(0)
        batches.push(requests.map((request) => request.id))
      }
    })
    const result = await runner.run({ model: 'test-model', messages: [{ role: 'user', content: 'go' }] })

    expect(result.status).toBe('completed')
    expect(batches).toEqual([['call-a', 'call-b', 'call-c']])
    expect(executed).toEqual(['call-a', 'call-b', 'call-c'])
  })

  it('a throwing hook never stops the step: calls still execute and prompt individually', async () => {
    const adapter = scriptAdapter([
      toolCallTurn('call-1', 'read_file', '{"path":"notes.md"}'),
      [{ type: 'text_delta', text: 'ok' }, { type: 'finish', reason: 'stop' }]
    ])
    const executeTool = vi.fn(async (): Promise<ToolCallOutcome> => ({ content: 'hello', isError: false }))

    const result = await new AgentLoopRunner(adapter, executeTool, {
      beforeToolBatch: async () => {
        throw new Error('batch coordinator unavailable')
      }
    }).run({ model: 'test-model', messages: [{ role: 'user', content: 'go' }] })

    expect(result.status).toBe('completed')
    expect(executeTool).toHaveBeenCalledTimes(1)
  })
})
