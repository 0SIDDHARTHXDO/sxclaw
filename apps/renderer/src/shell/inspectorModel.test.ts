import { describe, expect, it } from 'vitest'
import {
  INSPECTOR_TABS,
  inspectorTabs,
  hasTab,
  resolveActiveTab,
  clampInspectorWidth,
  snapInspectorWidth,
  inspectorWidthKey,
  resolveInspectorWidth,
  matchesInspectorToggle,
  INSPECTOR_DEFAULT_WIDTH,
  type InspectorSelectionKind,
} from './inspectorModel'

const KINDS: InspectorSelectionKind[] = ['nothing', 'task', 'live-run', 'step', 'file', 'skill', 'model']

describe('inspector tab sets (§4.7)', () => {
  it('matches the selection → tabs table verbatim', () => {
    expect(inspectorTabs('nothing').map((t) => t.label)).toEqual(['Context', 'Workspace'])
    expect(inspectorTabs('task').map((t) => t.label)).toEqual(['Overview', 'Outputs', 'Files', 'Messages', 'Log'])
    expect(inspectorTabs('live-run').map((t) => t.label)).toEqual(['Now', 'Approvals', 'Context', 'Messages', 'Log'])
    expect(inspectorTabs('step').map((t) => t.label)).toEqual(['Detail', 'Input', 'Result', 'Screenshot', 'Raw'])
    expect(inspectorTabs('file').map((t) => t.label)).toEqual(['Preview', 'Details', 'Used by'])
    expect(inspectorTabs('skill').map((t) => t.label)).toEqual(['About', 'Permissions', 'Settings', 'Usage'])
    expect(inspectorTabs('model').map((t) => t.label)).toEqual(['Details', 'Capabilities', 'Usage'])
  })
  it('gives every kind at least one tab with unique ids', () => {
    for (const k of KINDS) {
      const tabs = INSPECTOR_TABS[k]
      expect(tabs.length).toBeGreaterThan(0)
      expect(new Set(tabs.map((t) => t.id)).size).toBe(tabs.length)
    }
  })
})

describe('active tab resolution across selection change (T24)', () => {
  it('keeps the requested tab when it exists in the new kind', () => {
    expect(resolveActiveTab('task', 'files')).toBe('files')
    expect(resolveActiveTab('live-run', 'log')).toBe('log')
  })
  it('falls back to the first tab when the requested one is absent', () => {
    expect(resolveActiveTab('file', 'files')).toBe('preview')
    expect(resolveActiveTab('model', undefined)).toBe('details')
    expect(resolveActiveTab('nothing', 'now')).toBe('context')
  })
  it('hasTab reports membership', () => {
    expect(hasTab('task', 'outputs')).toBe(true)
    expect(hasTab('task', 'now')).toBe(false)
  })
})

describe('inspector width clamp + snap (§4.7)', () => {
  it('clamps to 300–560', () => {
    expect(clampInspectorWidth(200)).toBe(300)
    expect(clampInspectorWidth(700)).toBe(560)
    expect(clampInspectorWidth(400)).toBe(400)
  })
  it('snaps to 320/360/440 within the pull radius, else leaves the value', () => {
    expect(snapInspectorWidth(322)).toBe(320)
    expect(snapInspectorWidth(358)).toBe(360)
    expect(snapInspectorWidth(444)).toBe(440)
    expect(snapInspectorWidth(400)).toBe(400)
  })
})

describe('per-screen width persistence (§4.7)', () => {
  it('keys width by screen type', () => {
    expect(inspectorWidthKey('tasks')).toBe('inspector.width.tasks')
    expect(inspectorWidthKey('models')).toBe('inspector.width.models')
  })
  it('uses the saved width when present, else the responsive fallback (both clamped)', () => {
    expect(resolveInspectorWidth({ tasks: 440 }, 'tasks', INSPECTOR_DEFAULT_WIDTH)).toBe(440)
    expect(resolveInspectorWidth({}, 'tasks', 400)).toBe(400)
    expect(resolveInspectorWidth({ tasks: 9999 }, 'tasks', 360)).toBe(560)
  })
})

describe('toggle chord (§4.7)', () => {
  it('matches Ctrl+Alt+I and Cmd+Alt+I', () => {
    expect(matchesInspectorToggle({ key: 'i', ctrlKey: true, altKey: true, metaKey: false })).toBe(true)
    expect(matchesInspectorToggle({ key: 'I', ctrlKey: false, altKey: true, metaKey: true })).toBe(true)
  })
  it('rejects other chords', () => {
    expect(matchesInspectorToggle({ key: 'i', ctrlKey: true, altKey: false, metaKey: false })).toBe(false)
    expect(matchesInspectorToggle({ key: 'k', ctrlKey: true, altKey: true, metaKey: false })).toBe(false)
  })
})
