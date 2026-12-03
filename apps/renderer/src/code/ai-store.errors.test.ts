import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { codeChatEventSchema, isSxError } from '@openassist/shared-contracts'
import { useAIDockStore as store } from './ai-store'

// §31 retrofit: every CODE AI-dock failure (an IPC failure, a failed turn reported by
// main, or the local "no model" condition) becomes a locale-free op id + normalized
// SxError — never a raw string, and never a hard-coded English sentence.

const TURN = '44444444-4444-4444-8444-444444444444'
const SESSION = '55555555-5555-4555-8555-555555555555'

const fail = (code: string, message: string) => ({ ok: false, error: { code, message } })

let listener: ((event: unknown) => void) | null = null
const api = {
  onEvent: vi.fn((fn: (event: unknown) => void) => { listener = fn; return () => undefined }),
  listModels: vi.fn(),
  listSessionsPage: vi.fn(),
  listMessagesPage: vi.fn(),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  send: vi.fn(),
  stop: vi.fn()
}

beforeEach(() => {
  store.setState({ error: null, modelRef: 'provider/model', sending: false, hydrated: false, context: [], contextOptions: { openTabs: false, diagnostics: false, build: false, tests: false, project: false }, sessionId: null, turnId: null, sessions: [], messages: [] })
  api.listModels.mockResolvedValue({ ok: true, data: { models: [], defaultRef: null } })
  api.listSessionsPage.mockResolvedValue({ ok: true, data: { items: [], nextCursor: null } })
  api.listMessagesPage.mockResolvedValue({ ok: true, data: { items: [], nextCursor: null } })
  vi.stubGlobal('window', { desktopApi: { codechat: api } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('ai-store §31 errors', () => {
  it('records a send IPC failure as op "send" with the backend cause kept verbatim', async () => {
    api.send.mockResolvedValueOnce(fail('E-CODECHAT-BUSY', 'A turn is already streaming.'))
    await store.getState().send('hello')
    const error = store.getState().error
    expect(error?.op).toBe('send')
    if (error === null || !('error' in error)) throw new Error('expected an OpError')
    expect(isSxError(error.error)).toBe(true)
    expect(error.error).toMatchObject({ code: 'E-CODECHAT-BUSY', why: 'A turn is already streaming.' })
  })

  it('refuses to send without a model as the locale-free "no-model" condition and calls no IPC', async () => {
    store.setState({ modelRef: null })
    await store.getState().send('hello')
    expect(store.getState().error).toEqual({ op: 'no-model' })
    expect(api.send).not.toHaveBeenCalled()
  })

  it('records list / create / delete / load failures under distinct ops', async () => {
    api.listModels.mockResolvedValueOnce(fail('E-PROVIDER', 'Vault is locked.'))
    await store.getState().refreshModels()
    expect(store.getState().error?.op).toBe('models')

    api.listSessionsPage.mockResolvedValueOnce(fail('E-DB', 'database is locked'))
    await store.getState().refreshSessions()
    expect(store.getState().error?.op).toBe('sessions')

    api.createSession.mockResolvedValueOnce(fail('E-DB', 'disk full'))
    await store.getState().newSession()
    expect(store.getState().error?.op).toBe('create')

    api.deleteSession.mockResolvedValueOnce(fail('E-NOT-FOUND', 'No such session.'))
    await store.getState().deleteSession(SESSION)
    expect(store.getState().error?.op).toBe('delete')

    api.listMessagesPage.mockResolvedValueOnce(fail('E-DB', 'row decode failed'))
    await store.getState().openSession(SESSION)
    expect(store.getState().error?.op).toBe('load')
  })

  it("normalizes a failed turn's errorMessage from main into op \"turn\"", async () => {
    await store.getState().hydrate()
    expect(listener).not.toBeNull()
    store.setState({ turnId: TURN, sessionId: SESSION })
    const event = codeChatEventSchema.parse({ type: 'done', turnId: TURN, outcome: 'error', errorMessage: 'Provider returned 429: rate limited' })
    listener?.(event)
    const error = store.getState().error
    expect(store.getState().turnId).toBeNull()
    expect(error?.op).toBe('turn')
    if (error === null || !('error' in error)) throw new Error('expected an OpError')
    expect(error.error.why).toBe('Provider returned 429: rate limited')
  })

  it('a completed or stopped turn records no error, and dismiss clears a recorded one', async () => {
    await store.getState().hydrate()
    store.setState({ turnId: TURN, sessionId: SESSION })
    listener?.(codeChatEventSchema.parse({ type: 'done', turnId: TURN, outcome: 'stopped', errorMessage: null }))
    expect(store.getState().error).toBeNull()

    store.setState({ error: { op: 'no-model' } })
    store.getState().dismissError()
    expect(store.getState().error).toBeNull()
  })
})
