import { afterEach, describe, expect, it, vi } from 'vitest'
import { androidProjectSchema } from '@openassist/shared-contracts'
import {
  ANDROID_SELECTION_EVENT, androidSelectionStorageKey, chooseAndroidSelection,
  coalesceAndroidRefresh, createAndroidMetadataRefresh, createAndroidPanelScope, emptyAndroidSelection,
  loadAndroidSelection, reconcileAndroidSelection, saveAndroidSelection, selectedAndroidDevice
} from './android-selection'

const store = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
}
const project = (path = '') => androidProjectSchema.parse({ path, name: 'Example', wrapper: { present: true, version: '8.9' }, modules: ['app', 'library'].map((name) => ({
  path: name, applicationId: name === 'app' ? 'org.example.app' : null, namespace: 'org.example',
  minSdk: 24, compileSdk: 35, targetSdk: 35, kotlin: true, variants: ['debug', 'release'], launcherActivity: null
})) })
const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}
afterEach(() => { vi.unstubAllGlobals() })

describe('Android selection persistence', () => {
  it('restores project/module/variant/device after remount/restart without crossing workspaces', () => {
    const storage = store()
    const selection = { project: 'nested/project', module: 'app', variant: 'release', serial: 'device-A' }
    expect(saveAndroidSelection(storage, 'C:\\work\\A', selection)).toBe(true)
    expect(loadAndroidSelection(storage, 'C:/work/A')).toEqual(selection)
    expect(loadAndroidSelection(storage, 'C:/work/B')).toEqual(emptyAndroidSelection())
    expect(JSON.parse(storage.getItem(androidSelectionStorageKey('C:/work/A'))!)).toEqual(selection)
  })
  it('preserves root paths, and separates identities containing separators', () => {
    const storage = store()
    saveAndroidSelection(storage, '/work/A', { project: '', module: '', variant: 'debug', serial: null })
    expect(loadAndroidSelection(storage, '/work/A').project).toBe('')
    expect(androidSelectionStorageKey('/a:b')).not.toBe(androidSelectionStorageKey('/a/b'))
  })
  it('fails closed for corrupt, oversized or non-view data and inaccessible storage', () => {
    const storage = store()
    for (const raw of ['{bad', 'x'.repeat(4097), JSON.stringify({ serial: 42 }), JSON.stringify({ ...emptyAndroidSelection(), apk: 'old.apk' }), JSON.stringify({ variant: 'x'.repeat(81) })]) {
      storage.setItem(androidSelectionStorageKey('/a'), raw)
      expect(loadAndroidSelection(storage, '/a')).toEqual(emptyAndroidSelection())
    }
    const unavailable = { getItem: () => { throw new Error('disabled') }, setItem: () => { throw new Error('quota') } }
    expect(loadAndroidSelection(unavailable, '/a')).toEqual(emptyAndroidSelection())
    expect(saveAndroidSelection(unavailable, '/a', emptyAndroidSelection())).toBe(false)
    expect(loadAndroidSelection(null, '/a')).toEqual(emptyAndroidSelection())
    expect(saveAndroidSelection(null, '/a', emptyAndroidSelection())).toBe(false)
  })
  it('Explorer persists then notifies same-window listeners and clears only a changed module variant', () => {
    const storage = store()
    const dispatchEvent = vi.fn((event: CustomEvent) => {
      expect(loadAndroidSelection(storage, '/a')).toEqual(event.detail.selection)
      return true
    })
    vi.stubGlobal('window', { dispatchEvent })
    saveAndroidSelection(storage, '/a', { project: '', module: 'app', variant: 'release', serial: 'my-device' })
    expect(chooseAndroidSelection(storage, '/a', { project: '', module: 'app' }).variant).toBe('release')
    expect(chooseAndroidSelection(storage, '/a', { project: '', module: 'library' })).toEqual({ project: '', module: 'library', variant: null, serial: 'my-device' })
    expect(dispatchEvent).toHaveBeenCalledTimes(2)
    expect(dispatchEvent.mock.calls[1]![0].type).toBe(ANDROID_SELECTION_EVENT)
    expect(dispatchEvent.mock.calls[1]![0].detail.workspace).toBe('/a')
  })
  it('selects safe initial defaults but never silently replaces disappeared choices', () => {
    const initial = reconcileAndroidSelection(emptyAndroidSelection(), [project()])
    expect(initial).toEqual({ project: '', module: 'app', variant: 'debug', serial: null })
    const retained = { project: 'removed', module: 'old', variant: 'flavoredRelease', serial: 'offline-device' }
    expect(reconcileAndroidSelection(retained, [project()])).toEqual(retained)
    expect(reconcileAndroidSelection({ ...initial, module: 'removed' }, [project()]).module).toBe('removed')
    expect(reconcileAndroidSelection({ ...initial, variant: 'deleted' }, [project()]).variant).toBe('deleted')
    expect(reconcileAndroidSelection(initial, [])).toEqual(initial)
  })
  it('does not infer an executable variant from unresolved candidates', () => {
    const summary = project()
    summary.modules[0]!.variants = []
    summary.modules[0]!.variantCandidates = ['freeDebug', 'paidRelease']
    expect(reconcileAndroidSelection(emptyAndroidSelection(), [summary]).variant).toBeNull()
  })
  it('requires exactly the selected online serial, never falls back to another device', () => {
    const device = (serial: string, state: 'device' | 'offline' | 'unauthorized') => ({ serial, state, model: null, product: null, device: null, transportId: null })
    const devices = [device('other', 'device'), device('mine', 'offline'), device('untrusted', 'unauthorized')]
    expect(selectedAndroidDevice(devices, 'mine')).toBeNull()
    expect(selectedAndroidDevice(devices, 'missing')).toBeNull()
    expect(selectedAndroidDevice(devices, 'untrusted')).toBeNull()
    expect(selectedAndroidDevice(devices, null)).toBeNull()
    expect(selectedAndroidDevice(devices, 'other')?.serial).toBe('other')
  })
})

describe('Android startup metadata refresh', () => {
  it('publishes metadata despite startup source invalidation, preserves Explorer choice and retries once', async () => {
    const scope = createAndroidPanelScope(() => true)
    scope.activate()
    const first = deferred(); const second = deferred()
    const firstSettled = deferred()
    const projects = [project()]
    let selection = { project: '', module: 'app', variant: 'debug', serial: 'my-device' }
    let visibleProjects: typeof projects = []
    let sourceStale = false
    const probe = vi.fn().mockImplementationOnce(async () => { await first.promise; return projects })
      .mockImplementationOnce(async () => { await second.promise; return projects })
    const publish = vi.fn((result: typeof projects, fresh: boolean) => {
      visibleProjects = result
      selection = reconcileAndroidSelection(selection, result) as typeof selection
      sourceStale = !fresh
    })
    const refresh = createAndroidMetadataRefresh(scope, {
      probe, start: () => { sourceStale = true }, publish, fail: vi.fn(), settled: firstSettled.resolve
    })
    const previousArtifact = scope.capture('build')
    const pending = refresh()
    // Explorer selects a different module before the long status request returns.
    selection = { ...selection, module: 'library', variant: 'release' }
    scope.invalidate('source'); scope.invalidate('build')
    first.resolve()
    await firstSettled.promise
    expect(visibleProjects).toEqual(projects)
    expect(publish).toHaveBeenNthCalledWith(1, projects, false)
    expect(sourceStale).toBe(true)
    expect(previousArtifact()).toBe(false)
    expect(selection).toEqual({ project: '', module: 'library', variant: 'release', serial: 'my-device' })
    expect(probe).toHaveBeenCalledTimes(2)
    second.resolve()
    await pending
    expect(publish).toHaveBeenNthCalledWith(2, projects, true)
    expect(sourceStale).toBe(false)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('caps continual watcher invalidations and pending refresh calls to two attempts per batch', async () => {
    const scope = createAndroidPanelScope(() => true)
    scope.activate()
    const gates = [deferred(), deferred(), deferred()]
    const firstSettled = deferred()
    let attempt = 0
    const probe = vi.fn(async () => {
      const index = attempt++
      await gates[index]!.promise
      return index
    })
    const publish = vi.fn()
    const refresh = createAndroidMetadataRefresh(scope, { probe, start: vi.fn(), publish, fail: vi.fn(), settled: firstSettled.resolve })
    const pending = refresh()
    for (let index = 0; index < 100; index += 1) { scope.invalidate('source'); expect(refresh()).toBe(pending) }
    gates[0]!.resolve()
    await firstSettled.promise
    expect(probe).toHaveBeenCalledTimes(2)
    for (let index = 0; index < 100; index += 1) { scope.invalidate('source'); expect(refresh()).toBe(pending) }
    gates[1]!.resolve()
    await pending
    expect(probe).toHaveBeenCalledTimes(2)
    expect(publish.mock.calls).toEqual([[0, false], [1, false]])
    // Later watcher activity does not start polling; an explicit Refresh can recover.
    scope.invalidate('source')
    expect(probe).toHaveBeenCalledTimes(2)
    const manual = refresh()
    gates[2]!.resolve()
    await manual
    expect(probe).toHaveBeenCalledTimes(3)
    expect(publish).toHaveBeenLastCalledWith(2, true)
  })

  it('runs a single probe without changes and reports failures even if sources changed', async () => {
    const scope = createAndroidPanelScope(() => true)
    scope.activate()
    const publish = vi.fn(); const fail = vi.fn(); const settled = vi.fn()
    const error = new Error('toolchain inspection failed')
    const probe = vi.fn().mockResolvedValueOnce('initial').mockImplementationOnce(async () => {
      scope.invalidate('source')
      throw error
    }).mockResolvedValueOnce('recovered')
    const refresh = createAndroidMetadataRefresh(scope, { probe, start: vi.fn(), publish, fail, settled })
    await refresh()
    expect(probe).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenLastCalledWith('initial', true)
    await refresh()
    expect(fail).toHaveBeenCalledWith(error)
    expect(publish).toHaveBeenLastCalledWith('recovered', true)
    expect(probe).toHaveBeenCalledTimes(3)
    expect(settled).toHaveBeenCalledTimes(3)
  })

  it('never publishes old-workspace metadata/errors and cancels its pending follow-up', async () => {
    for (const reject of [false, true]) {
      const scope = createAndroidPanelScope(() => true)
      scope.activate()
      const gate = deferred()
      const probe = vi.fn(async () => { await gate.promise; if (reject) throw new Error('old workspace'); return 'old metadata' })
      const publish = vi.fn(); const fail = vi.fn(); const settled = vi.fn()
      const refresh = createAndroidMetadataRefresh(scope, { probe, start: vi.fn(), publish, fail, settled })
      const pending = refresh()
      void refresh()
      scope.invalidate('source')
      scope.deactivate()
      gate.resolve()
      await pending
      expect(probe).toHaveBeenCalledTimes(1)
      expect(publish).not.toHaveBeenCalled()
      expect(fail).not.toHaveBeenCalled()
      expect(settled).not.toHaveBeenCalled()
    }
  })
})

describe('Android mounted generation and refresh limits', () => {
  it('rejects late success/error after unmount, remount, or workspace switch away and back', async () => {
    let workspace = 'A'
    const scope = createAndroidPanelScope(() => workspace === 'A')
    scope.activate()
    const alive = scope.capture()
    expect(alive()).toBe(true)
    workspace = 'B'
    expect(alive()).toBe(false)
    scope.deactivate()
    workspace = 'A'
    scope.activate()
    expect(alive()).toBe(false)
    expect(scope.capture()()).toBe(true)
  })
  it('invalidates build/install/launch continuations immediately on module or source revision', async () => {
    const scope = createAndroidPanelScope(() => true)
    scope.activate()
    const gate = deferred()
    const publish = vi.fn()
    const stillSelected = scope.capture('build', 'device')
    const pending = gate.promise.then(() => { if (stillSelected()) publish('old.apk') })
    scope.invalidate('build')
    gate.resolve()
    await pending
    expect(publish).not.toHaveBeenCalled()
    expect(scope.capture('build')()).toBe(true)
    const selectedDevice = scope.capture('device')
    scope.invalidate('device')
    expect(selectedDevice()).toBe(false)
  })
  it('invalidates prior readiness and artifacts even when selection returns to the same values', () => {
    const scope = createAndroidPanelScope(() => true)
    scope.activate()
    const oldReadiness = scope.capture('readiness')
    const oldArtifact = scope.capture('build')
    for (const _module of ['library', 'app']) {
      scope.invalidate('build')
      scope.invalidate('readiness')
    }
    expect(oldReadiness()).toBe(false)
    expect(oldArtifact()).toBe(false)
    const unrelated = scope.capture('build')
    scope.invalidate('device')
    expect(unrelated()).toBe(true)
    const beforeBatchedWorkspaceSwitch = scope.capture()
    scope.activate()
    scope.activate()
    expect(beforeBatchedWorkspaceSwitch()).toBe(false)
  })
  it('coalesces bursts to one active and one pending probe', async () => {
    const first = deferred(); const second = deferred()
    const probe = vi.fn().mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise)
    const refresh = coalesceAndroidRefresh(probe, () => true)
    const result = refresh()
    for (let index = 0; index < 100; index += 1) expect(refresh()).toBe(result)
    expect(probe).toHaveBeenCalledTimes(1)
    first.resolve()
    await Promise.resolve()
    expect(probe).toHaveBeenCalledTimes(2)
    second.resolve()
    await result
    expect(probe).toHaveBeenCalledTimes(2)
  })
  it('does not issue a queued old-workspace probe after disposal and recovers from rejection', async () => {
    const first = deferred()
    let active = true
    const probe = vi.fn(() => first.promise)
    const refresh = coalesceAndroidRefresh(probe, () => active)
    const pending = refresh(); void refresh()
    active = false; first.resolve(); await pending
    await refresh()
    expect(probe).toHaveBeenCalledTimes(1)
    const failures = vi.fn().mockRejectedValueOnce(new Error('probe failed')).mockResolvedValue(undefined)
    const retry = coalesceAndroidRefresh(failures, () => true)
    await expect(retry()).rejects.toThrow('probe failed')
    await retry()
    expect(failures).toHaveBeenCalledTimes(2)
  })
})
