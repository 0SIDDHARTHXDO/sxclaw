/**
 * Environment snapshot ordering. The startup ensure/load are backgrounded; a user
 * Re-check can finish before them. A late older result must never blank or replace
 * the newer workspace snapshot.
 */
import { afterEach, expect, test, vi } from 'vitest'

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

const snapshot = (workspaceRoot: string | null, note: string): unknown => ({
  profile: null,
  toolchains: [],
  summary: { total: 0, healthy: 0, outdated: 0, broken: 0, unverified: 0, noRuntime: 0, wrongVersion: 0 },
  plan: workspaceRoot === null ? null : { workspaceRoot },
  planId: null,
  requirements: [],
  defaults: [],
  notes: [note]
})

afterEach(() => { vi.unstubAllGlobals() })

test('a late startup ensure cannot overwrite a newer workspace refresh', async () => {
  const ensured = deferred<unknown>()
  const refreshed = deferred<unknown>()
  const fakeWindow = {
    desktopApi: {
      env: {
        ensure: vi.fn(() => ensured.promise),
        getState: vi.fn(async () => ({ ok: true, data: snapshot(null, 'loaded') })),
        refresh: vi.fn(() => refreshed.promise),
        compose: vi.fn(async () => ({ ok: true, data: snapshot(null, 'composed') })),
        onEvent: vi.fn(() => () => undefined)
      }
    }
  }
  vi.stubGlobal('window', fakeWindow)
  vi.resetModules()
  const { useEnvironmentStore } = await import('./environmentStore')
  useEnvironmentStore.setState({ snapshot: null, loadState: 'idle', busy: false })

  const ensure = useEnvironmentStore.getState().ensure()
  const refresh = useEnvironmentStore.getState().refresh()
  refreshed.resolve({ ok: true, data: snapshot('C:/workspace', 'fresh-workspace') })
  await refresh
  expect(useEnvironmentStore.getState().snapshot?.notes).toEqual(['fresh-workspace'])

  ensured.resolve({ ok: true, data: snapshot(null, 'late-global') })
  await ensure
  expect(useEnvironmentStore.getState().snapshot?.notes).toEqual(['fresh-workspace'])
  expect(useEnvironmentStore.getState().busy).toBe(false)
})

test('a global event cannot blank a workspace snapshot, while a same-workspace event applies', async () => {
  const events: { listener: ((event: unknown) => void) | null } = { listener: null }
  const fakeWindow = {
    desktopApi: {
      env: {
        ensure: vi.fn(async () => ({ ok: true, data: snapshot(null, 'idle') })),
        getState: vi.fn(async () => ({ ok: true, data: snapshot(null, 'idle') })),
        refresh: vi.fn(async () => ({ ok: true, data: snapshot('C:/workspace', 'initial') })),
        compose: vi.fn(async () => ({ ok: true, data: snapshot('C:/workspace', 'initial') })),
        onEvent: vi.fn((next: (event: unknown) => void) => { events.listener = next; return () => undefined })
      }
    }
  }
  vi.stubGlobal('window', fakeWindow)
  vi.resetModules()
  const { useEnvironmentStore } = await import('./environmentStore')
  useEnvironmentStore.setState({ snapshot: snapshot('C:/workspace', 'initial') as never, loadState: 'ready', busy: false })
  useEnvironmentStore.getState().subscribe()
  expect(events.listener).not.toBeNull()

  events.listener?.({ type: 'state', state: snapshot(null, 'late-global') })
  expect(useEnvironmentStore.getState().snapshot?.notes).toEqual(['initial'])

  events.listener?.({ type: 'state', state: snapshot('C:/other', 'other-workspace') })
  expect(useEnvironmentStore.getState().snapshot?.notes).toEqual(['initial'])

  events.listener?.({ type: 'state', state: snapshot('C:/workspace', 'updated') })
  expect(useEnvironmentStore.getState().snapshot?.notes).toEqual(['updated'])
})
