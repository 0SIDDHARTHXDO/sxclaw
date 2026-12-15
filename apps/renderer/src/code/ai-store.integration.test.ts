import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeChatEvent, CodeChatModel, CodeChatMessage } from '@openassist/shared-contracts'
import { useAIDockStore as store } from './ai-store'
import { useCodeStore } from './code-store'

const SESSION = '55555555-5555-4555-8555-555555555555'
const TURN = '44444444-4444-4444-8444-444444444444'
const model: CodeChatModel = { ref: 'provider/vendor/model', providerId: 'provider', modelId: 'vendor/model', providerLabel: 'Fixture', providerKind: 'custom', locality: 'remote', verified: false, capabilities: [], contextWindow: null, reasoningCapabilities: { protocol: 'openai', modes: ['effort'], efforts: ['low', 'high'] } }
const message = (id: string, role: 'user' | 'assistant' = 'user'): CodeChatMessage => ({ id, sessionId: SESSION, role, content: id, interrupted: false, modelRef: model.ref, createdAt: 1 })
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
const page = (items: unknown[] = [], nextCursor: unknown = null) => ({ ok: true, data: { items, nextCursor } })
const sent = () => ({ ok: true, data: { turnId: TURN, sessionId: SESSION, userMessage: message('user') } })
const api = { listModels: vi.fn(), listSessionsPage: vi.fn(), listMessagesPage: vi.fn(), createSession: vi.fn(), deleteSession: vi.fn(), send: vi.fn(), stop: vi.fn(), onEvent: vi.fn() }
let listener: (event: CodeChatEvent) => void = () => undefined
const contextApi = vi.fn()
beforeEach(() => {
  api.listModels.mockResolvedValue({ ok: true, data: { models: [model], defaultRef: model.ref } })
  api.listSessionsPage.mockResolvedValue(page())
  api.listMessagesPage.mockResolvedValue(page())
  api.send.mockResolvedValue(sent())
  api.onEvent.mockImplementation(fn => { listener = fn; return () => undefined })
  const local = new Map<string, string>()
  vi.stubGlobal('window', { desktopApi: { codechat: api, codeai: { context: contextApi } }, localStorage: { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value) } })
  store.setState({ hydrated: false, mode: 'chat', modelRef: model.ref, models: [model], profile: 'chat', reasoning: { mode: 'providerDefault' }, sessionId: null, turnId: null, sending: false, messages: [], sessions: [], sessionsCursor: null, sessionsLoading: false, sessionsQuery: '', messagesCursor: null, messagesLoading: false, context: [], review: null, error: null, messageErrors: {}, activities: [], streamingText: '', contextOptions: { openTabs: false, diagnostics: false, build: false, tests: false, project: false } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
describe('IDE chat direct submit and explicit context', () => {
  it('reattaching a file replaces its old snapshot before the provider request', async () => {
    store.getState().addContext({ type: 'file', label: 'main.ts', content: 'old' })
    store.getState().addContext({ type: 'file', label: 'main.ts', content: 'latest' })
    expect(await store.getState().send('review')).toBe(true)
    expect(api.send.mock.calls[0]?.[0].context).toEqual([{ type: 'file', label: 'main.ts', content: 'latest' }])
  })
  it('sends plain chat immediately without a workspace, discovery, context build or review gate', async () => {
    useCodeStore.setState({ workspace: null, activeTab: 'secret.ts', editorSelection: null, openTabs: ['secret.ts'] })
    expect(await store.getState().send('hello')).toBe(true)
    expect(contextApi).not.toHaveBeenCalled()
    expect(api.send).toHaveBeenCalledWith({ sessionId: null, modelRef: model.ref, message: 'hello', context: [], profile: 'chat', reasoning: { mode: 'providerDefault' } })
    expect(api.listModels).not.toHaveBeenCalled()
    expect(store.getState().review).toBeNull()
  })
  it('sends explicit chips verbatim and keeps them on IPC failure', async () => {
    const block = { type: 'file' as const, label: 'selected.ts', content: 'const selected = true' }
    store.getState().addContext(block)
    api.send.mockResolvedValueOnce({ ok: false, error: { code: 'E-TEST', message: 'offline' } })
    expect(await store.getState().send('explain')).toBe(false)
    expect(store.getState().context).toEqual([block])
    expect(api.send.mock.calls[0]?.[0].context).toEqual([block])
    expect(contextApi).not.toHaveBeenCalled()
  })
  it('constructs only opted-in context and never reads the active file or selection implicitly', async () => {
    useCodeStore.setState({ activeTab: 'private.ts', openTabs: ['a.ts', 'b.ts'], editorSelection: { path: 'private.ts', text: 'secret', startLine: 1, endLine: 1, lineCount: 1 } })
    store.getState().toggleContextOption('openTabs')
    contextApi.mockResolvedValueOnce({ ok: true, data: { items: [], dropped: [], totalChars: 0, estimatedTokens: 0, budgetTokens: 1000, conservative: true, fingerprint: 'a'.repeat(64) } })
    await store.getState().send('explain tabs')
    expect(contextApi.mock.calls[0]?.[0]).toMatchObject({ activeFile: null, selection: null, openTabs: ['a.ts', 'b.ts'], includeOpenTabs: true, includeProject: false, includeDiagnostics: false })
    expect(api.send).toHaveBeenCalledTimes(1)
    expect(store.getState().review).toBeNull()
  })
  it('suppresses duplicate sends while the first IPC is pending', async () => {
    const pending = deferred<ReturnType<typeof sent>>()
    api.send.mockReturnValueOnce(pending.promise)
    const first = store.getState().send('hello')
    expect(await store.getState().send('duplicate')).toBe(false)
    pending.resolve(sent()); await first
    expect(api.send).toHaveBeenCalledTimes(1)
  })
  it('cancelling optional review drops its late context result', async () => {
    const pending = deferred<unknown>()
    contextApi.mockReturnValueOnce(pending.promise)
    const review = store.getState().prepareSend('hello')
    store.getState().cancelSend()
    pending.resolve({ ok: true, data: { items: [], dropped: [], totalChars: 0, estimatedTokens: 0, budgetTokens: 1000, conservative: true, fingerprint: 'a'.repeat(64) } })
    await review
    expect(store.getState().review).toBeNull()
    expect(api.send).not.toHaveBeenCalled()
  })
  it('selects unverified configured models and keeps per-chat selection across refresh', async () => {
    const second = { ...model, ref: 'provider/second', modelId: 'second' }
    api.listModels.mockResolvedValue({ ok: true, data: { models: [model, second], defaultRef: model.ref } })
    await store.getState().refreshModels()
    store.getState().selectModel(second.ref)
    await store.getState().refreshModels()
    expect(store.getState().modelRef).toBe(second.ref)
  })
  it('routes all unified composer profiles to their execution engine', () => {
    for (const profile of ['plan', 'code', 'debug', 'chat'] as const) {
      store.getState().setProfile(profile)
      expect(store.getState()).toMatchObject({ profile, mode: profile === 'chat' ? 'chat' : 'agent' })
    }
  })
  it('remembers independent Chat and Agent models and reasoning across mode switches and reloads', async () => {
    const second = { ...model, ref: 'provider/agent-model', modelId: 'agent-model' }
    store.setState({ models: [model, second] })
    store.getState().setReasoning({ mode: 'effort', effort: 'low' })
    store.getState().setMode('agent')
    store.getState().selectModel(second.ref)
    store.getState().setReasoning({ mode: 'effort', effort: 'high' })
    store.getState().setProfile('plan')
    store.getState().setMode('chat')
    expect(store.getState()).toMatchObject({ modelRef: model.ref, profile: 'chat', reasoning: { mode: 'effort', effort: 'low' } })
    store.getState().setMode('agent')
    expect(store.getState()).toMatchObject({ modelRef: second.ref, profile: 'plan', reasoning: { mode: 'effort', effort: 'high' } })
    store.setState({ mode: 'chat', profile: 'chat', modelRef: model.ref, reasoning: { mode: 'providerDefault' } })
    await store.getState().openSession(SESSION)
    // Session options fall back without overwriting the mode-specific new-session defaults.
    store.getState().setMode('agent')
    expect(store.getState()).toMatchObject({ modelRef: second.ref, profile: 'plan', reasoning: { mode: 'effort', effort: 'high' } })
  })

  it('migrates the legacy Debug selection to Code when the agent dock reopens', () => {
    store.getState().setProfile('debug')
    store.getState().setMode('chat')
    store.getState().setMode('agent')
    expect(store.getState().profile).toBe('code')
  })

  it('passes supported reasoning and profile and falls back when capabilities disappear', async () => {
    store.getState().setProfile('plan')
    store.getState().setReasoning({ mode: 'effort', effort: 'high' })
    await store.getState().send('inspect')
    expect(api.send.mock.calls[0]?.[0]).toMatchObject({ profile: 'plan', reasoning: { mode: 'effort', effort: 'high' } })
    api.listModels.mockResolvedValue({ ok: true, data: { models: [{ ...model, reasoningCapabilities: undefined }], defaultRef: model.ref } })
    await store.getState().refreshModels()
    expect(store.getState().reasoning).toEqual({ mode: 'providerDefault' })
  })
})
describe('IDE paginated state and stream races', () => {
  it('ignores out-of-order model refreshes', async () => {
    const old = deferred<unknown>()
    api.listModels.mockReturnValueOnce(old.promise)
    const first = store.getState().refreshModels()
    await store.getState().refreshModels()
    old.resolve({ ok: true, data: { models: [], defaultRef: null } }); await first
    expect(store.getState().modelRef).toBe(model.ref)
  })
  it('ignores a previous session page that arrives after switching', async () => {
    const old = deferred<unknown>()
    api.listMessagesPage.mockReturnValueOnce(old.promise).mockResolvedValueOnce(page([message('new')]))
    const first = store.getState().openSession('old-session')
    await store.getState().openSession(SESSION)
    old.resolve(page([message('old')])); await first
    expect(store.getState().messages.map(item => item.id)).toEqual(['new'])
  })
  it('prepends older messages, deduplicates and retains loaded sessions on first-page refresh', async () => {
    const cursor = { createdAt: 1, rowId: 2, id: 'b' }
    store.setState({ sessionId: SESSION, messages: [message('b'), message('c')], messagesCursor: cursor })
    api.listMessagesPage.mockResolvedValueOnce(page([message('a'), message('b')]))
    await store.getState().loadMoreMessages()
    expect(api.listMessagesPage).toHaveBeenCalledWith({ sessionId: SESSION, limit: 50, cursor })
    expect(store.getState().messages.map(item => item.id)).toEqual(['a', 'b', 'c'])
    expect(store.getState().messagesCursor).toBeNull()
  })
  it('failed delete returns false and never hides the selected row', async () => {
    const session = { id: SESSION, title: 'Keep me', modelRef: model.ref, createdAt: 1, updatedAt: 1 }
    store.setState({ sessionId: SESSION, sessions: [session], messages: [message('keep')] })
    api.deleteSession.mockResolvedValueOnce({ ok: false, error: { code: 'E-DB', message: 'locked' } })
    expect(await store.getState().deleteSession(SESSION)).toBe(false)
    expect(store.getState().sessions).toEqual([session])
    expect(store.getState().messages).toHaveLength(1)
  })
  it('buffers early stream events and ignores events from unrelated turns', async () => {
    await store.getState().hydrate()
    api.send.mockImplementationOnce(async () => {
      listener({ type: 'delta', turnId: TURN, text: 'early' })
      return sent()
    })
    await store.getState().send('hello')
    expect(store.getState().streamingText).toBe('early')
    listener({ type: 'delta', turnId: 'other-turn', text: 'wrong' })
    listener({ type: 'done', turnId: 'other-turn', outcome: 'completed', errorMessage: null })
    expect(store.getState().streamingText).toBe('early')
    expect(store.getState().turnId).toBe(TURN)
    listener({ type: 'done', turnId: TURN, messageId: 'failed-answer', outcome: 'error', errorMessage: 'Endpoint rejected model' })
    expect(store.getState().messageErrors).toEqual({ 'failed-answer': 'Endpoint rejected model' })
    await store.getState().send('new turn')
    expect(store.getState().messageErrors).toEqual({ 'failed-answer': 'Endpoint rejected model' })
  })
})
