import { describe, expect, it } from 'vitest'
import { LAYOUT_PRESET_IDS, LAYOUT_PRESETS, layoutPresetValues, initialWorkspaceLayout } from './layout-presets'
import { deriveWorkspaceProfile } from './workspace-profile'
import { codeUiStateSchema, type CodeProjectKind } from '@openassist/shared-contracts'

describe('layout presets', () => {
  it('starts each project family in relevant panels and keeps mixed projects general-purpose', () => {
    const profile = (...kinds: CodeProjectKind[]) => deriveWorkspaceProfile(kinds.map(kind => ({ kind, root: '', name: kind, manifests: [], buildSystems: [], capabilities: { build: true, run: true, test: true, debug: true } })), [])
    expect(initialWorkspaceLayout(profile('android')).sidebarTab).toBe('android')
    expect(initialWorkspaceLayout(profile('flutter')).sidebarTab).toBe('debug')
    expect(initialWorkspaceLayout(profile('cpp'))).toMatchObject({ bottomTab: 'build', sidebarSide: 'left', aiDockCollapsed: false })
    expect(initialWorkspaceLayout(profile('python')).sidebarSide).toBe('left')
    expect(initialWorkspaceLayout(profile('csharp')).bottomCollapsed).toBe(true)
    expect(initialWorkspaceLayout(profile('python')).sidebarTab).toBe('explorer')
    expect(initialWorkspaceLayout(profile('node', 'android')).sidebarTab).toBe('explorer')
  })
  it('restores old workspace records on the left and accepts the desktop preset', () => {
    const legacy = { sidebarTab: 'explorer', sidebarWidth: 272, sidebarCollapsed: false, openTabs: [], activeTab: null }
    expect(codeUiStateSchema.parse(legacy).sidebarSide).toBe('left')
    expect(codeUiStateSchema.parse({ ...legacy, sidebarSide: 'right', layoutPreset: 'desktop' })).toMatchObject({ sidebarSide: 'right', layoutPreset: 'desktop' })
    expect(codeUiStateSchema.safeParse({ ...legacy, sidebarSide: 'floating' }).success).toBe(false)
  })
  it('every preset is a complete, bounded, real panel combination', () => {
    for (const id of LAYOUT_PRESET_IDS) {
      const preset = layoutPresetValues(id)
      expect(LAYOUT_PRESETS[id]).toBe(preset)
      expect(preset.sidebarWidth).toBeGreaterThanOrEqual(180)
      expect(preset.sidebarWidth).toBeLessThanOrEqual(520)
      expect(preset.bottomHeight).toBeGreaterThanOrEqual(120)
      expect(preset.bottomHeight).toBeLessThanOrEqual(700)
      expect(preset.aiDockWidth).toBeGreaterThanOrEqual(260)
      expect(preset.aiDockWidth).toBeLessThanOrEqual(760)
      expect(['explorer', 'search', 'git', 'debug', 'android', 'extensions', 'languages']).toContain(preset.sidebarTab)
      expect(['terminal', 'problems', 'tasks', 'tests', 'build', 'output']).toContain(preset.bottomTab)
    }
  })

  it('presets match their workflow: review shows problems, android shows build, focus collapses panels', () => {
    expect(LAYOUT_PRESETS.review).toMatchObject({ sidebarTab: 'git', bottomCollapsed: false, bottomTab: 'problems' })
    expect(LAYOUT_PRESETS.android).toMatchObject({ sidebarTab: 'android', bottomCollapsed: false, bottomTab: 'build' })
    expect(LAYOUT_PRESETS.flutter).toMatchObject({ sidebarTab: 'debug', bottomTab: 'build' })
    expect(LAYOUT_PRESETS.focus).toMatchObject({ sidebarCollapsed: true, bottomCollapsed: true, aiDockCollapsed: true })
    expect(LAYOUT_PRESETS.default).toMatchObject({ sidebarTab: 'explorer', bottomCollapsed: true, aiDockCollapsed: true })
  })
})
