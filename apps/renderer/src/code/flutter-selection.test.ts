import { describe, expect, it, vi } from 'vitest'
import type { FlutterProjectSummary } from '@openassist/shared-contracts'
import {
  chooseFlutterSelection, emptyFlutterSelection, loadFlutterSelection, reconcileFlutterSelection,
  saveFlutterSelection
} from './flutter-selection'

const storage = (): { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void; calls: number } => {
  const map = new Map<string, string>()
  let calls = 0
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { calls += 1; map.set(key, value) }, get calls() { return calls } }
}
const project = (path: string, kind: FlutterProjectSummary['kind'] = 'flutter-application', entries = ['lib/main.dart']): FlutterProjectSummary => ({
  path, id: JSON.stringify(['flutter-project', path]), name: path || 'root', version: null, description: null,
  kind, state: 'static', environment: { dart: '>=3.0.0 <4.0.0', flutter: '>=3.24.0' },
  dependencies: [], lock: { present: true, parsed: true, packages: 1, dartSdk: null, flutterSdk: null, notes: [] },
  packageConfig: { present: true, parsed: true, version: 2, packages: 1, missingPackages: [], unavailableRoots: 0, notes: [] },
  assets: [], fonts: [], pluginPlatforms: [], platforms: ['android'], metadata: { present: true, parsed: true, projectType: 'app', platforms: ['android'], notes: [] },
  analysisOptions: { present: true, parsed: true, includes: [], notes: [] },
  sourceRoots: ['lib', 'test'], entryCandidates: entries, dartFiles: entries, notes: []
})
const workspace = 'C:/work/flutter'
describe('Flutter workspace selection', () => {
  it('persists only bounded non-secret choices and preserves target when the project is unchanged', () => {
    const store = storage()
    const first = chooseFlutterSelection(store, workspace, { project: 'app', target: 'lib/main.dart' })
    expect(first).toEqual({ project: 'app', target: 'lib/main.dart', deviceId: null })
    const second = chooseFlutterSelection(store, workspace, { project: 'app' })
    expect(second.target).toBe('lib/main.dart')
    expect(store.calls).toBe(2)
    expect(loadFlutterSelection(store, workspace)).toEqual(second)
  })
  it('clears the target when the project changes and never invents a device', () => {
    const store = storage()
    chooseFlutterSelection(store, workspace, { project: 'app', target: 'lib/main.dart' })
    const changed = chooseFlutterSelection(store, workspace, { project: 'other' })
    expect(changed).toEqual({ project: 'other', target: null, deviceId: null })
  })
  it('reconciles disappeared targets to declared entry candidates only', () => {
    const projects = [project('app', 'flutter-application', ['lib/other.dart'])]
    expect(reconcileFlutterSelection({ project: 'app', target: 'lib/main.dart', deviceId: 'emu' }, projects))
      .toEqual({ project: 'app', target: 'lib/other.dart', deviceId: 'emu' })
    expect(reconcileFlutterSelection(emptyFlutterSelection(), projects))
      .toEqual({ project: 'app', target: 'lib/other.dart', deviceId: null })
    expect(reconcileFlutterSelection(emptyFlutterSelection(), [project('pkg', 'dart-package', [])]).target).toBeNull()
  })
  it('ignores malformed or oversized persisted state and invalid selections', () => {
    const store = storage()
    store.setItem(`sxclaw.flutter-selection.v1:${workspace}`, 'not json')
    expect(loadFlutterSelection(store, workspace)).toEqual(emptyFlutterSelection())
    store.setItem(`sxclaw.flutter-selection.v1:${workspace}`, JSON.stringify({ project: { deep: true } }))
    expect(loadFlutterSelection(store, workspace)).toEqual(emptyFlutterSelection())
    expect(saveFlutterSelection(null, workspace, emptyFlutterSelection())).toBe(false)
  })
})
