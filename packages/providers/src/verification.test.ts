import { describe, expect, it } from 'vitest'
import { AdapterError } from './errors'
import { verifyModelGeneration } from './verification'
import type { ModelAdapter, StreamEvent } from './types'

type ProbeBehaviour = 'calls-tool' | 'ignores-tool' | 'errors-on-tool' | 'incomplete-tool'

const adapter = (events: readonly StreamEvent[], probe: ProbeBehaviour = 'ignores-tool'): ModelAdapter => ({
  id: 'test',
  label: 'Test',
  baseUrl: 'http://127.0.0.1:1234/v1',
  listModels: async () => [],
  streamChat: async function* (request) {
    if (request.tools !== undefined && request.tools.length > 0) {
      expect(request.messages).toEqual([{ role: 'user', content: 'Call the report_probe tool.' }])
      expect(request.maxTokens).toBe(256)
      if (probe === 'errors-on-tool') throw new AdapterError('INVALID_RESPONSE', 'tools unsupported')
      if (probe === 'calls-tool') yield { type: 'tool_call_delta', index: 0, id: 'probe-1', name: 'report_probe', argumentsDelta: '{}' }
      if (probe === 'incomplete-tool') yield { type: 'tool_call_delta', index: 0, name: 'report_probe' }
      yield { type: 'finish', reason: 'stop' }
      return
    }
    expect(request.model).toBe('test-model')
    expect(request.messages).toEqual([{ role: 'user', content: 'Reply with the single word OK.' }])
    expect(request.maxTokens).toBe(256)
    expect(request.temperature).toBe(0)
    for (const event of events) yield event
  }
})

describe('verifyModelGeneration', () => {
  it('allows reasoning headroom on the first probe without an extra generation request', async () => {
    const budgets: number[] = []
    const reasoning: ModelAdapter = {
      ...adapter([]),
      streamChat: async function* (request) {
        if (request.tools) { yield { type: 'finish', reason: 'stop' }; return }
        budgets.push(request.maxTokens!)
        if (request.maxTokens! < 13) { yield { type: 'finish', reason: 'length' }; return }
        yield { type: 'text_delta', text: 'OK' }
        yield { type: 'finish', reason: 'stop' }
      }
    }
    expect((await verifyModelGeneration(reasoning, 'test-model')).capabilities).toEqual(['generation', 'streaming'])
    expect(budgets).toEqual([256])
  })

  it('does not qualify reasoning-only output or make unbounded generation retries', async () => {
    const budgets: number[] = []
    const reasoning: ModelAdapter = {
      ...adapter([]),
      streamChat: async function* (request) {
        budgets.push(request.maxTokens!)
        yield { type: 'finish', reason: 'length' }
      }
    }
    await expect(verifyModelGeneration(reasoning, 'test-model')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    expect(budgets).toEqual([256])
  })

  it('verifies real text with a normal finish event', async () => {
    let now = 100
    const result = await verifyModelGeneration(
      adapter([{ type: 'text_delta', text: ' OK ' }, { type: 'finish', reason: 'stop' }]),
      'test-model',
      undefined,
      () => (now += 25)
    )
    expect(result.modelId).toBe('test-model')
    expect(result.latencyMs).toBe(25)
    expect(result.capabilities).toEqual(['generation', 'streaming'])
    expect(result.verifiedAt).toBeGreaterThan(0)
  })

  it('rejects synthetic EOF completion for a truncated stream', async () => {
    await expect(verifyModelGeneration(
      adapter([{ type: 'text_delta', text: 'OK' }, { type: 'finish', reason: 'eof' }]),
      'test-model'
    )).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('rejects an empty response even when the provider says it finished', async () => {
    await expect(verifyModelGeneration(
      adapter([{ type: 'finish', reason: 'stop' }]),
      'test-model'
    )).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('rejects a stream that never finished at all', async () => {
    await expect(verifyModelGeneration(
      adapter([{ type: 'text_delta', text: 'OK' }]),
      'test-model'
    )).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('adds the tools capability only when the probe actually yields a tool call', async () => {
    const withTools = await verifyModelGeneration(
      adapter([{ type: 'text_delta', text: 'OK' }, { type: 'finish', reason: 'stop' }], 'calls-tool'),
      'test-model'
    )
    expect(withTools.capabilities).toEqual(['generation', 'streaming', 'tools'])

    const ignoringTools = await verifyModelGeneration(
      adapter([{ type: 'text_delta', text: 'OK' }, { type: 'finish', reason: 'stop' }], 'ignores-tool'),
      'test-model'
    )
    expect(ignoringTools.capabilities).toEqual(['generation', 'streaming'])

    const erroringOnTools = await verifyModelGeneration(
      adapter([{ type: 'text_delta', text: 'OK' }, { type: 'finish', reason: 'stop' }], 'errors-on-tool'),
      'test-model'
    )
    expect(erroringOnTools.capabilities).toEqual(['generation', 'streaming'])
  })

  it('does not advertise tools for an incomplete probe call', async () => {
    const result = await verifyModelGeneration(adapter([{ type: 'text_delta', text: 'OK' }, { type: 'finish', reason: 'stop' }], 'incomplete-tool'), 'test-model')
    expect(result.capabilities).toEqual(['generation', 'streaming'])
  })

  it('preserves provider failures and forwards cancellation', async () => {
    const error = new AdapterError('AUTHENTICATION_ERROR', 'rejected')
    const failing: ModelAdapter = {
      ...adapter([]),
      streamChat: async function* () { throw error }
    }
    await expect(verifyModelGeneration(failing, 'test-model')).rejects.toBe(error)

    const controller = new AbortController()
    const signalAware: ModelAdapter = {
      ...adapter([]),
      streamChat: async function* (request) {
        expect(request.signal).toBe(controller.signal)
        controller.abort()
        throw new AdapterError('ABORTED', 'cancelled')
      }
    }
    await expect(verifyModelGeneration(signalAware, 'test-model', controller.signal)).rejects.toMatchObject({ code: 'ABORTED' })
  })
})

it('keeps tool success when an image response is incorrect or temporarily rate-limited', async () => {
  for (const limited of [true,false]) {
    const base=adapter([{type:'text_delta',text:'OK'},{type:'finish',reason:'stop'}],'calls-tool')
    const checked=await verifyModelGeneration({...base,streamChat:async function*(request) {
      if(Array.isArray(request.messages[0]?.content)) {
        if(limited) throw new AdapterError('RATE_LIMITED','Try again')
        yield {type:'text_delta',text:'0000'}
        yield {type:'finish',reason:'stop'}
      } else yield* base.streamChat(request)
    }},'test-model',undefined,Date.now,{answer:'1234',png:'fixture'})
    expect(checked.checks).toEqual({tools:'Verified',vision:limited?'RATE_LIMITED':'Not demonstrated'})
    expect(checked.capabilities).not.toContain('vision')
  }
})
