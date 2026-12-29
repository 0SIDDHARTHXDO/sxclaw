import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providerSchema, type ModelReasoningCapabilities } from '@openassist/shared-contracts'
import { announceComposerOptions, COMPOSER_OPTIONS_EVENT, configuredModels, DEFAULT_REASONING, mergeById, onComposerOptions, PROFILE_EXECUTION_MODE, readComposerOptions, saveComposerOptions, validReasoning, type ComposerOptionsEvent } from './chat-options'

const provider = (overrides: Record<string, unknown> = {}) => providerSchema.parse({ id: '11111111-1111-4111-8111-111111111111', kind: 'custom', label: 'Endpoint', enabled: true, configured: true, models: [], createdAt: 1, ...overrides })
afterEach(() => vi.unstubAllGlobals())
describe('composer models and reasoning', () => {
  it('enumerates default and cached models without verification and preserves slashes in identity', () => {
    const p = provider({ defaultModel: 'manual/model', models: [{ id: 'vendor/a', name: 'A' }, { id: 'vendor/b', name: 'B' }, { id: 'manual/model', name: 'Same default' }] })
    expect(configuredModels([p]).map(model => model.id)).toEqual(['manual/model', 'vendor/a', 'vendor/b'].map(id => `${p.id}/${id}`))
    expect(p.defaultModel).toBe('manual/model')
    expect(configuredModels([p]).map(model => model.visibleByDefault)).toEqual([true, false, false])
    const extra = { ...p, visibleModels: ['vendor/b'] }
    expect(configuredModels([extra]).map(model => model.visibleByDefault)).toEqual([true, false, true])
  })
  it('allows cache-only providers but excludes disabled or unconfigured ones', () => {
    expect(configuredModels([provider({ models: [{ id: 'a', name: 'A' }] })])).toHaveLength(1)
    expect(configuredModels([provider({ enabled: false, defaultModel: 'a' }), provider({ configured: false, defaultModel: 'b' })])).toEqual([])
    expect(configuredModels([provider()])).toEqual([])
  })
  it('uses exact model metadata ahead of provider override and never guesses a brand capability', () => {
    const override: ModelReasoningCapabilities = { protocol: 'openai', modes: ['effort'], efforts: ['low'] }
    const model: ModelReasoningCapabilities = { protocol: 'openai', modes: ['effort'], efforts: ['high'] }
    const rows = configuredModels([provider({ reasoningCapabilities: override, defaultModel: 'manual', models: [{ id: 'declared', name: 'Declared', reasoningCapabilities: model }] })])
    expect(rows[0]?.reasoningCapabilities).toEqual(override)
    expect(rows[1]?.reasoningCapabilities).toEqual(model)
    expect(configuredModels([provider({ defaultModel: 'gpt-thinking-pro' })])[0]?.reasoningCapabilities).toBeUndefined()
  })
  it('unknown models only permit provider default', () => {
    expect(validReasoning({ mode: 'effort', effort: 'high' })).toEqual(DEFAULT_REASONING)
    expect(validReasoning({ mode: 'disabled' })).toEqual(DEFAULT_REASONING)
  })
  it('rejects undeclared effort levels and out-of-range token budgets', () => {
    const caps: ModelReasoningCapabilities = { protocol: 'anthropic', modes: ['adaptive', 'budget'], efforts: ['low', 'high'], minBudgetTokens: 1024, maxBudgetTokens: 8192 }
    expect(validReasoning({ mode: 'adaptive', effort: 'max' }, caps)).toEqual(DEFAULT_REASONING)
    expect(validReasoning({ mode: 'adaptive', effort: 'high' }, caps)).toEqual({ mode: 'adaptive', effort: 'high' })
    for (const budgetTokens of [0, 1023, 8193, 1024.5]) expect(validReasoning({ mode: 'budget', budgetTokens }, caps)).toEqual(DEFAULT_REASONING)
    expect(validReasoning({ mode: 'budget', budgetTokens: 1024 }, caps)).toEqual({ mode: 'budget', budgetTokens: 1024 })
  })
  it('maps profiles to policy execution modes rather than permissive aliases', () => {
    expect(PROFILE_EXECUTION_MODE).toEqual({ chat: 'ask', web: 'plan', plan: 'plan', code: 'code', debug: 'debug', computer: 'agent', mcp: 'agent' })
  })
  it('persists per-session selection, handles corrupt/legacy options and never writes providers', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) } })
    const selected = { modelRef: 'p/vendor/model', profile: 'plan' as const, reasoning: { mode: 'effort' as const, effort: 'high' as const } }
    saveComposerOptions('chat', 'one', selected)
    expect(readComposerOptions('chat', 'one')).toEqual(selected)
    expect(readComposerOptions('chat', 'two').modelRef).toBeNull()
    storage.set('openassist:chat:composer:v1:one', '{broken')
    expect(readComposerOptions('chat', 'one').profile).toBe('chat')
    storage.set('openassist:chat:composer:v1:one', JSON.stringify({ profile: 'agent', reasoning: { mode: 'effort', effort: 'unlimited' } }))
    expect(readComposerOptions('chat', 'one')).toEqual({ modelRef: null, profile: 'chat', reasoning: DEFAULT_REASONING })
  })
  it('prepends older pages without duplicates or overwriting live message revisions', () => {
    expect(mergeById([{ id: 'a', text: 'old' }, { id: 'b', text: 'snapshot' }], [{ id: 'b', text: 'streamed' }, { id: 'c', text: 'new' }])).toEqual([{ id: 'a', text: 'old' }, { id: 'b', text: 'streamed' }, { id: 'c', text: 'new' }])
  })
})

describe('composer option bridge (cross-surface agent sync)', () => {
  let storage: Map<string, string>
  let listeners: Array<(event: Event) => void>
  const dispatch = (detail: ComposerOptionsEvent): boolean => listeners.reduce((delivered, handler) => { handler(new CustomEvent(COMPOSER_OPTIONS_EVENT, { detail })); return true }, false)
  beforeEach(() => {
    storage = new Map(); listeners = []
    vi.stubGlobal('window', {
      localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value) } },
      addEventListener: (_type: string, handler: (event: Event) => void) => { listeners.push(handler) },
      removeEventListener: (_type: string, handler: (event: Event) => void) => { listeners = listeners.filter(item => item !== handler) },
      dispatchEvent: (event: Event) => dispatch((event as CustomEvent<ComposerOptionsEvent>).detail)
    })
  })
  it('persists a global surface that other surfaces read back, without touching their own keys', () => {
    // The stores write the shared surface from their persist effects (useChat/ai-store);
    // saveComposerOptions itself stays surface-exact.
    saveComposerOptions('global', null, { modelRef: 'p/m', profile: 'code', reasoning: DEFAULT_REASONING })
    expect(readComposerOptions('global', null)).toMatchObject({ modelRef: 'p/m', profile: 'code' })
    saveComposerOptions('chat', null, { modelRef: 'p/m', profile: 'code', reasoning: DEFAULT_REASONING })
    expect(readComposerOptions('code-agent', null)).toMatchObject({ modelRef: null, profile: 'chat' })
    expect(readComposerOptions('chat', null)).toMatchObject({ modelRef: 'p/m' })
  })
  it('announces user actions once, stops after unsubscribe and survives a missing dispatcher', () => {
    const seen: ComposerOptionsEvent[] = []
    const stop = onComposerOptions(event => seen.push(event))
    announceComposerOptions('chat', { modelRef: 'a/b', profile: 'plan', reasoning: DEFAULT_REASONING })
    announceComposerOptions('dock', { modelRef: 'c/d', profile: 'debug', reasoning: DEFAULT_REASONING })
    stop()
    announceComposerOptions('chat', { modelRef: 'late', profile: 'chat', reasoning: DEFAULT_REASONING })
    expect(seen.map(event => [event.source, event.options.modelRef])).toEqual([['chat', 'a/b'], ['dock', 'c/d']])
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: () => undefined } })
    expect(() => announceComposerOptions('chat', { modelRef: null, profile: 'chat', reasoning: DEFAULT_REASONING })).not.toThrow()
    expect(onComposerOptions(() => undefined)()).toBeUndefined()
  })
  it('a listener that applies and persists without re-announcing converges in one round trip', () => {
    const events: ComposerOptionsEvent[] = []
    onComposerOptions(({ source, options }) => {
      if (source === 'chat') { saveComposerOptions('code-agent', null, options); saveComposerOptions('global', null, options) }
    })
    onComposerOptions(event => events.push(event))
    announceComposerOptions('chat', { modelRef: 'x/y', profile: 'plan', reasoning: DEFAULT_REASONING })
    expect(events).toHaveLength(1)
    expect(readComposerOptions('code-agent', null)).toMatchObject({ modelRef: 'x/y', profile: 'plan' })
    expect(readComposerOptions('global', null)).toMatchObject({ profile: 'plan' })
  })
})
