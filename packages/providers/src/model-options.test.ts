import { describe, expect, it, vi } from 'vitest'
import { modelReasoningCapabilitiesSchema, modelReasoningOptionsSchema } from '../../shared-contracts/src/model-options'
import { AnthropicAdapter } from './anthropic'
import { GoogleGeminiAdapter } from './google-gemini'
import { OpenAICompatibleAdapter } from './openai-compatible'
import { collect, jsonResponse, sseResponse } from './test-helpers'
import type { ChatRequest, ModelReasoningCapabilities } from './types'

const request: ChatRequest = { model: 'arbitrary-user-model-name', messages: [{ role: 'user', content: 'Hi' }] }
const caps = {
  openai: { protocol: 'openai', modes: ['effort', 'disabled'], efforts: ['low', 'high', 'xhigh'] },
  anthropic: { protocol: 'anthropic', modes: ['budget', 'adaptive', 'disabled'], efforts: ['low', 'high', 'max'] },
  gemini: { protocol: 'gemini', modes: ['budget', 'effort', 'disabled'], efforts: ['minimal', 'low', 'high'] }
} satisfies Record<string, ModelReasoningCapabilities>

function fixture(protocol: 'openai' | 'anthropic' | 'gemini') {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => sseResponse([
    protocol === 'anthropic' ? 'data: {"type":"message_stop"}\n\n' : 'data: [DONE]\n\n'
  ]))
  const config = { apiKey: 'test-not-a-live-key', fetch }
  const adapter = protocol === 'openai' ? new OpenAICompatibleAdapter({ ...config, provider: 'custom', baseUrl: 'https://example.invalid/v1' })
    : protocol === 'anthropic' ? new AnthropicAdapter(config) : new GoogleGeminiAdapter(config)
  return { adapter, fetch, body: () => JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as Record<string, any> }
}

describe('declared model reasoning', () => {
  it.each(['openai', 'anthropic', 'gemini'] as const)('%s defaults to upstream behavior without any declaration or verification', async (protocol) => {
    const { adapter, fetch, body } = fixture(protocol)
    await collect(adapter.streamChat({ ...request, reasoning: { mode: 'providerDefault' } }))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(body()).not.toHaveProperty('reasoning_effort')
    expect(body()).not.toHaveProperty('thinking')
    expect(body().generationConfig).toBeUndefined()
  })

  it.each(['openai', 'anthropic', 'gemini'] as const)('%s rejects undeclared explicit reasoning locally, independent of model names', async (protocol) => {
    const { adapter, fetch } = fixture(protocol)
    await expect(collect(adapter.streamChat({ ...request, model: 'gpt-claude-gemini-reasoner', reasoning: { mode: 'effort', effort: 'high' } }))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('maps OpenAI effort and uses exactly one completion token field, omitting sampling by default', async () => {
    const { adapter, body } = fixture('openai')
    await collect(adapter.streamChat({ ...request, reasoning: { mode: 'effort', effort: 'high' }, reasoningCapabilities: caps.openai, temperature: 0.8, maxTokens: 200 }))
    expect(body()).toMatchObject({ reasoning_effort: 'high', max_completion_tokens: 200 })
    expect(body()).not.toHaveProperty('max_tokens')
    expect(body()).not.toHaveProperty('temperature')
    expect(body()).not.toHaveProperty('thinking')
  })

  it('honors a declared legacy OpenAI-compatible limit and sampling override', async () => {
    const { adapter, body } = fixture('openai')
    await collect(adapter.streamChat({ ...request, reasoning: { mode: 'effort', effort: 'low' }, reasoningCapabilities: { ...caps.openai, outputTokenParameter: 'max_tokens', temperature: 'allowed' }, maxTokens: 42, temperature: 0.5 }))
    expect(body()).toMatchObject({ reasoning_effort: 'low', max_tokens: 42, temperature: 0.5 })
    expect(body()).not.toHaveProperty('max_completion_tokens')
  })

  it.each([
    [{ mode: 'budget', budgetTokens: 1024 }, { thinking: { type: 'enabled', budget_tokens: 1024 } }],
    [{ mode: 'adaptive', effort: 'high' }, { thinking: { type: 'adaptive' }, output_config: { effort: 'high' } }],
    [{ mode: 'adaptive' }, { thinking: { type: 'adaptive' } }],
    [{ mode: 'disabled' }, { thinking: { type: 'disabled' } }]
  ] as const)('maps exclusive Anthropic mode %j', async (reasoning, expected) => {
    const { adapter, body } = fixture('anthropic')
    await collect(adapter.streamChat({ ...request, reasoning, reasoningCapabilities: caps.anthropic, temperature: 0.2, maxTokens: 2048 }))
    expect(body()).toMatchObject(expected)
    if (reasoning.mode !== 'disabled') expect(body()).not.toHaveProperty('temperature')
    if (reasoning.mode !== 'adaptive') expect(body()).not.toHaveProperty('output_config')
    if (reasoning.mode !== 'budget') expect(body().thinking).not.toHaveProperty('budget_tokens')
  })

  it.each([
    [{ mode: 'budget', budgetTokens: 900 }, { thinkingBudget: 900 }],
    [{ mode: 'effort', effort: 'low' }, { thinkingLevel: 'low' }],
    [{ mode: 'disabled' }, { thinkingBudget: 0 }]
  ] as const)('maps exclusive Gemini mode %j', async (reasoning, expected) => {
    const { adapter, body } = fixture('gemini')
    await collect(adapter.streamChat({ ...request, reasoning, reasoningCapabilities: caps.gemini, maxTokens: 2000 }))
    expect(body().generationConfig).toEqual({ maxOutputTokens: 2000, thinkingConfig: expected })
  })

  it('maps OpenAI disabled only with a declaration', async () => {
    const { adapter, body } = fixture('openai')
    await collect(adapter.streamChat({ ...request, reasoning: { mode: 'disabled' }, reasoningCapabilities: caps.openai }))
    expect(body().reasoning_effort).toBe('none')
  })

  it.each([
    { reasoning: { mode: 'budget', budgetTokens: 100 } },
    { reasoning: { mode: 'budget', budgetTokens: 2048 }, maxTokens: 2048 },
    { reasoning: { mode: 'adaptive', effort: 'xhigh' } },
    { reasoning: { mode: 'effort', effort: 'high' } },
    { reasoning: { mode: 'budget', budgetTokens: 1500 }, reasoningCapabilities: { ...caps.anthropic, maxBudgetTokens: 1200 } }
  ] as const)('rejects invalid Anthropic combinations before requesting %j', async (options) => {
    const { adapter, fetch } = fixture('anthropic')
    await expect(collect(adapter.streamChat({ ...request, reasoningCapabilities: caps.anthropic, ...options } as ChatRequest))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects protocol mismatch and unsupported effort even if the model brand sounds compatible', async () => {
    const { adapter, fetch } = fixture('openai')
    for (const reasoningCapabilities of [caps.gemini, { ...caps.openai, efforts: ['low'] } satisfies ModelReasoningCapabilities]) {
      await expect(collect(adapter.streamChat({ ...request, reasoning: { mode: 'effort', effort: 'high' }, reasoningCapabilities }))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('validates mutually exclusive input schemas', () => {
    expect(modelReasoningOptionsSchema.safeParse({ mode: 'budget', budgetTokens: 1024, effort: 'high' }).success).toBe(false)
    expect(modelReasoningOptionsSchema.safeParse({ mode: 'providerDefault', budgetTokens: 1 }).success).toBe(false)
    expect(modelReasoningCapabilitiesSchema.safeParse({ protocol: 'openai', modes: ['budget'] }).success).toBe(false)
    expect(modelReasoningCapabilitiesSchema.safeParse({ protocol: 'gemini', modes: ['effort'], efforts: ['xhigh'] }).success).toBe(false)
    expect(modelReasoningCapabilitiesSchema.safeParse({ protocol: 'anthropic', modes: ['budget'], minBudgetTokens: 2000, maxBudgetTokens: 1000 }).success).toBe(false)
  })

  it('caps required Anthropic defaults to estimated remaining input/output context', async () => {
    const { adapter, body } = fixture('anthropic')
    await collect(adapter.streamChat({ ...request, contextWindowTokens: 512 }))
    expect(body().max_tokens).toBeGreaterThan(0)
    expect(body().max_tokens).toBeLessThan(512)
    expect(body().max_tokens).toBeLessThan(4096)
  })

  it.each(['openai', 'gemini'] as const)('%s bounds provider-default output to remaining declared context when maxTokens is absent', async (protocol) => {
    const { adapter, body } = fixture(protocol)
    await collect(adapter.streamChat({ ...request, contextWindowTokens: 512 }))
    const max = protocol === 'openai' ? body().max_tokens : body().generationConfig.maxOutputTokens
    expect(max).toBeGreaterThan(0)
    expect(max).toBeLessThan(512)
  })

  it('rejects estimated input plus requested output beyond a declared context before fetch', async () => {
    const { adapter, fetch } = fixture('openai')
    await expect(collect(adapter.streamChat({ ...request, maxTokens: 500, contextWindowTokens: 512 }))).rejects.toMatchObject({ code: 'CONFIGURATION_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('retains only valid explicit discovery metadata and never infers from model id', async () => {
    const fetch = vi.fn(async () => jsonResponse({ data: [
      { id: 'gpt-claude-gemini-reasoner' },
      { id: 'declared', reasoningCapabilities: caps.openai },
      { id: 'invalid', reasoningCapabilities: { protocol: 'openai', modes: ['adaptive'] } }
    ] }))
    const adapter = new OpenAICompatibleAdapter({ provider: 'custom', baseUrl: 'https://example.invalid/v1', apiKey: 'test', fetch })
    expect(await adapter.listModels()).toEqual([
      { id: 'gpt-claude-gemini-reasoner', name: 'gpt-claude-gemini-reasoner' },
      { id: 'declared', name: 'declared', reasoningCapabilities: caps.openai },
      { id: 'invalid', name: 'invalid' }
    ])
  })
})
