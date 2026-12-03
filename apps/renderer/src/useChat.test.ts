import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent, Message, Provider } from '@openassist/shared-contracts'

// Small deterministic hook scheduler: no browser, user storage, network or runtime IPC.
// React owns rendering in production; these tests exercise the real hook callbacks/effects.
const hooks = vi.hoisted(() => {
  let cursor = 0
  const cells: unknown[] = []
  const effects: { run: () => void | (() => void); deps?: readonly unknown[]; cleanup?: (() => void) | undefined }[] = []
  const pending = new Set<number>()
  const changed = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => a === undefined || b === undefined || a.length !== b.length || a.some((value, i) => !Object.is(value, b[i]))
  return {
    begin: () => { cursor = 0 },
    reset: () => { for (const effect of effects) effect?.cleanup?.(); cells.length = 0; effects.length = 0; pending.clear(); cursor = 0 },
    flush: () => { for (const i of [...pending]) { pending.delete(i); const effect = effects[i]!; effect.cleanup?.(); effect.cleanup = effect.run() ?? undefined } },
    useState: <T,>(initial: T | (() => T)) => { const i = cursor++; if (!(i in cells)) cells[i] = typeof initial === 'function' ? (initial as () => T)() : initial; return [cells[i], (next: T | ((old: T) => T)) => { cells[i] = typeof next === 'function' ? (next as (old: T) => T)(cells[i] as T) : next }] },
    useRef: <T,>(initial: T) => { const i = cursor++; cells[i] ??= { current: initial }; return cells[i] },
    useCallback: <T,>(callback: T, deps?: readonly unknown[]) => { const i = cursor++; const prev = cells[i] as { callback: T; deps?: readonly unknown[] } | undefined; if (prev === undefined || changed(prev.deps, deps)) cells[i] = { callback, deps }; return (cells[i] as { callback: T }).callback },
    useEffect: (run: () => void | (() => void), deps?: readonly unknown[]) => { const i = cursor++; const prev = effects[i]; if (!prev || changed(prev.deps, deps)) { effects[i] = { run, ...(deps === undefined ? {} : { deps }), cleanup: prev?.cleanup }; pending.add(i) } }
  }
})
vi.mock('react', () => ({ useState: hooks.useState, useRef: hooks.useRef, useCallback: hooks.useCallback, useEffect: hooks.useEffect }))
import { useChat, type ChatController } from './useChat'

const P = '11111111-1111-4111-8111-111111111111'
const S = '22222222-2222-4222-8222-222222222222'
const T = '33333333-3333-4333-8333-333333333333'
const msg = (id: string, role: 'user' | 'assistant' = 'user', status: Message['status'] = 'completed'): Message => ({ id, sessionId: S, role, content: '', status, tokensIn: null, tokensOut: null, createdAt: 1, parentId: null, branchIndex: 1, branchCount: 1 })
const provider: Provider = { id: P, kind: 'custom', label: 'Fixture', enabled: true, configured: true, defaultModel: 'default', models: [{ id: 'vendor/model', name: 'Second', reasoningCapabilities: { protocol: 'openai', modes: ['effort'], efforts: ['high'] } }], createdAt: 1 }
const page = (items: unknown[] = [], nextCursor: unknown = null) => ({ ok: true, data: { items, nextCursor } })
const success = () => ({ ok: true, data: { sessionId: S, turnId: T, userMessage: msg('user'), assistantMessage: msg('assistant', 'assistant', 'streaming') } })
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
const api = { listSessionsPage: vi.fn(), listMessagesPage: vi.fn(), send: vi.fn(), regenerate: vi.fn(), edit: vi.fn(), deleteSession: vi.fn(), archiveSession: vi.fn(), renameSession: vi.fn(), onEvent: vi.fn(), abort: vi.fn() }
let listener: (event: ChatEvent) => void = () => undefined
let chat: ChatController
const render = () => { hooks.begin(); chat = useChat({ needsProvider: 'needs provider', sendFailed: 'send failed', slashUnknown: 'unknown', missingConfig: 'missing', skillFinished: 'done', skillNoOutput: 'empty', exportedTo: 'exported' }); return chat }
const settle = async () => { await Promise.resolve(); await Promise.resolve(); render() }
beforeEach(async () => {
  const local = new Map<string, string>()
  api.listSessionsPage.mockResolvedValue(page())
  api.listMessagesPage.mockResolvedValue(page())
  api.send.mockResolvedValue(success())
  api.regenerate.mockResolvedValue(success())
  api.edit.mockResolvedValue(success())
  api.onEvent.mockImplementation(fn => { listener = fn; return () => undefined })
  vi.stubGlobal('window', { desktopApi: { chat: api, providers: { list: vi.fn().mockResolvedValue({ ok: true, data: [provider] }) }, workspace: { get: vi.fn().mockResolvedValue({ ok: true, data: { workspace: null } }) } }, localStorage: { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value) }, setInterval: vi.fn(), clearInterval: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })
  render(); hooks.flush(); await settle()
})
afterEach(() => { hooks.reset(); vi.unstubAllGlobals(); vi.clearAllMocks() })
describe('Chat hook integration', () => {
  it('sends the selected cached model with Chat/ask defaults, never the provider default', async () => {
    chat.selectProvider(`${P}/vendor/model`); render()
    chat.selectReasoning({ mode: 'effort', effort: 'high' }); render()
    await chat.send('hello')
    expect(api.send).toHaveBeenCalledWith(expect.objectContaining({ providerId: P, model: 'vendor/model', profile: 'chat', executionMode: 'ask', reasoning: { mode: 'effort', effort: 'high' } }))
    expect(provider.defaultModel).toBe('default')
  })
  it('threads profile/reasoning/permission into regenerate and edit', async () => {
    await chat.selectSession(S); render()
    chat.selectProvider(`${P}/vendor/model`); chat.selectProfile('plan'); chat.selectReasoning({ mode: 'effort', effort: 'high' }); render()
    await chat.regenerate('old-answer')
    expect(api.regenerate).toHaveBeenCalledWith(expect.objectContaining({ profile: 'plan', executionMode: 'plan', permissionMode: 'ask', reasoning: { mode: 'effort', effort: 'high' } }))
    listener({ type: 'completed', sessionId: S, turnId: T, messageId: 'assistant', status: 'completed', finishReason: 'stop', content: 'done' }); render()
    await chat.edit('old-user', 'changed')
    expect(api.edit).toHaveBeenCalledWith(expect.objectContaining({ content: 'changed', profile: 'plan', reasoning: { mode: 'effort', effort: 'high' } }))
  })
  it('keeps message-id error after completion and after a later send', async () => {
    await chat.send('hello'); render()
    listener({ type: 'error', sessionId: S, turnId: T, messageId: 'assistant', code: 'E-AUTH', message: 'Wrong key' })
    listener({ type: 'completed', sessionId: S, turnId: T, messageId: 'assistant', status: 'error', finishReason: 'error', content: '' }); render()
    expect(chat.messageErrors).toEqual({ assistant: 'Wrong key' })
    await chat.send('retry'); render()
    expect(chat.messageErrors.assistant).toBe('Wrong key')
  })
  it('replays events arriving before the start response and does not strand a completed turn', async () => {
    api.send.mockImplementationOnce(async () => {
      listener({ type: 'error', sessionId: S, turnId: T, messageId: 'assistant', code: 'E-MODEL', message: 'No model' })
      listener({ type: 'completed', sessionId: S, turnId: T, messageId: 'assistant', status: 'error', finishReason: 'error', content: '' })
      return success()
    })
    await chat.send('hello'); render()
    expect(chat.running).toBe(false)
    expect(chat.messages.find(item => item.id === 'assistant')?.status).toBe('error')
    expect(chat.messageErrors.assistant).toBe('No model')
  })
  it('does not let a stale selected-session response replace the current transcript', async () => {
    const pending = deferred<unknown>()
    api.listMessagesPage.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page([msg('new')]))
    const old = chat.selectSession('old')
    await chat.selectSession(S)
    pending.resolve(page([msg('old')])); await old; render()
    expect(chat.messages.map(item => item.id)).toEqual(['new'])
  })
  it('passes bounded older-message cursor and deduplicates page boundary', async () => {
    const cursor = { leafId: 'leaf', beforeId: 'b' }
    api.listMessagesPage.mockResolvedValueOnce(page([msg('b')], cursor)).mockResolvedValueOnce(page([msg('a'), msg('b')]))
    await chat.selectSession(S); render()
    await chat.loadMoreMessages(); render()
    expect(api.listMessagesPage).toHaveBeenLastCalledWith({ sessionId: S, limit: 50, cursor })
    expect(chat.messages.map(item => item.id)).toEqual(['a', 'b'])
  })
  it('mutation failures return false and keep rows/selection visible', async () => {
    api.listSessionsPage.mockResolvedValue(page([{ id: S, title: 'Keep', createdAt: 1, updatedAt: 1, archived: false, modelOverride: null, workspacePath: null }]))
    api.archiveSession.mockResolvedValue({ ok: false, error: { code: 'E-DB', message: 'locked' } })
    api.deleteSession.mockResolvedValue({ ok: false, error: { code: 'E-DB', message: 'locked' } })
    await chat.selectSession(S); render()
    expect(await chat.archiveSession(S)).toBe(false)
    expect(await chat.deleteSession(S)).toBe(false)
    render(); expect(chat.activeSessionId).toBe(S)
  })
  it('keeps streamed revisions when a branch reload snapshot returns late', async () => {
    await chat.selectSession(S); render()
    const pending = deferred<unknown>()
    api.listMessagesPage.mockReturnValueOnce(pending.promise)
    const run = chat.regenerate('old-answer')
    await Promise.resolve()
    listener({ type: 'text_delta', sessionId: S, turnId: T, messageId: 'assistant', text: 'latest' })
    pending.resolve(page([msg('user'), msg('assistant', 'assistant', 'streaming')]))
    await run; render()
    expect(chat.messages.find(item => item.id === 'assistant')?.content).toBe('latest')
  })
  it('reloads the active branch after a stale older-message cursor without merging branches', async () => {
    api.listMessagesPage.mockResolvedValueOnce(page([msg('old')], { leafId: 'old-leaf', beforeId: 'old' }))
    await chat.selectSession(S); render()
    api.listMessagesPage.mockResolvedValueOnce({ ok: false, error: { code: 'HISTORY_CURSOR_STALE', message: 'Branch changed' } }).mockResolvedValueOnce(page([msg('new-branch')]))
    await chat.loadMoreMessages(); render()
    expect(chat.messages.map(item => item.id)).toEqual(['new-branch'])
    expect(chat.messagesHasMore).toBe(false)
  })
  it('includes only explicitly supplied immutable references', async () => {
    const references = [{ id: 'selection', kind: 'selection' as const, name: 'a.ts', content: 'selected text' }]
    await chat.send('explain', undefined, undefined, references)
    expect(api.send.mock.calls[0]?.[0].references).toEqual(references)
  })
})
