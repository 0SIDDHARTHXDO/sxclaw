import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAgentStore as store } from './agent-store'

// §31 retrofit: every coding-agent failure (IPC or a failed turn reported by main)
// becomes a locale-free op id + normalized SxError — never a raw string.

const TURN = '22222222-2222-4222-8222-222222222222'
const SESSION = '33333333-3333-4333-8333-333333333333'

let listener: ((event: unknown) => void) | null = null
const api = {
  onEvent: vi.fn((fn: (event: unknown) => void) => { listener = fn; return () => undefined }),
  reconnect: vi.fn().mockResolvedValue({ok:true,data:{level:'propose', activeTurn:null}}),
  getPermission: vi.fn(),
  setPermission: vi.fn(),
  start: vi.fn(),
  listAudit: vi.fn()
}

beforeEach(() => {
  store.setState({ error: null, auditError: null, auditLoading: false, turnId: null, sessionId: null, turnState: null })
  api.getPermission.mockResolvedValue({ ok: true, data: { level: 'propose' } })
  api.listAudit.mockResolvedValue({ ok: true, data: { events: [], integrity: { ok: true, brokenAt: null } } })
  vi.stubGlobal('window', { desktopApi: { codeagent: api, codepatch: { list: vi.fn().mockResolvedValue({ ok: true, data: { patches: [] } }) } } })
})
afterEach(() => vi.unstubAllGlobals())

describe('agent-store §31 errors', () => {
  it('records a start failure as op "start" and marks the turn failed', async () => {
    api.start.mockResolvedValueOnce({ ok: false, error: { code: 'E-CODE-NO-WORKSPACE', message: 'Open a folder first.' } })
    await store.getState().start({ modelRef: 'm', message: 'hi', context: [] })
    const state = store.getState()
    expect(state.turnState).toBe('failed')
    expect(state.error?.op).toBe('start')
    expect(state.error?.error).toMatchObject({ code: 'E-CODE-NO-WORKSPACE', why: 'Open a folder first.' })
  })

  it('records a permission change failure as op "permission"', async () => {
    api.setPermission.mockResolvedValueOnce({ ok: false, error: { code: 'E-TRUST', message: 'Workspace is not trusted.' } })
    await store.getState().setPermission('execute')
    expect(store.getState().error?.op).toBe('permission')
  })

  it('records an audit load failure under auditError, leaving the turn error untouched', async () => {
    api.listAudit.mockResolvedValueOnce({ ok: false, error: { code: 'E-DB', message: 'audit table missing' } })
    await store.getState().loadAudit(SESSION)
    expect(store.getState().auditLoading).toBe(false)
    expect(store.getState().auditError?.op).toBe('audit')
    expect(store.getState().error).toBeNull()
  })

  it("normalizes a failed turn's errorMessage from main into op \"turn\"", async () => {
    await store.getState().hydrate()
    expect(listener).not.toBeNull()
    store.setState({ turnId: TURN, sessionId: SESSION })
    listener?.({ type: 'done', turnId: TURN, outcome: 'failed', summary: '', patchIds: [], errorMessage: 'Provider returned 429: rate limited' })
    const state = store.getState()
    expect(state.turnState).toBe('failed')
    expect(state.error?.op).toBe('turn')
    expect(state.error?.error.why).toBe('Provider returned 429: rate limited')
  })

  it('a completed turn without an errorMessage records no error', async () => {
    await store.getState().hydrate()
    store.setState({ turnId: TURN, sessionId: SESSION })
    listener?.({ type: 'done', turnId: TURN, outcome: 'completed', summary: 'ok', patchIds: [], errorMessage: null })
    expect(store.getState().error).toBeNull()
  })
})
