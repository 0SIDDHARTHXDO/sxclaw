import { describe, expect, it } from 'vitest'
import type { CodeProjectDescriptor } from '@openassist/shared-contracts'
import {
  deriveWorkspaceProfile,
  defaultActivityTab,
  defaultBottomTab,
  parseToolOverrides,
  primaryLanguage,
  profileTokenSummary,
  visibleActivityTabs,
  supportsVsCodeExtensions
} from './workspace-profile'

const project = (
  kind: CodeProjectDescriptor['kind'],
  capabilities: Partial<CodeProjectDescriptor['capabilities']> = {},
  root = ''
): CodeProjectDescriptor => ({
  kind,
  root,
  name: root.length === 0 ? 'root' : root,
  manifests: [],
  buildSystems: [],
  capabilities: { build: false, run: false, test: false, debug: false, ...capabilities }
})

describe('deriveWorkspaceProfile', () => {
  it('makes VSIX tools available in mobile, native and mixed workspaces and honors visibility preferences', () => {
    const mobile = deriveWorkspaceProfile([project('android')], ['java'])
    expect(mobile.activity).toContain('extensions')
    for (const kind of ['android', 'flutter', 'csharp', 'cpp', 'c'] as const) {
      const profile = deriveWorkspaceProfile([project(kind)], [])
      expect(supportsVsCodeExtensions(profile)).toBe(true)
      expect(visibleActivityTabs(profile, { extensions: 'show' })).toContain('extensions')
      expect(visibleActivityTabs(profile, { extensions: 'hide' })).not.toContain('extensions')
    }
    const mixed = deriveWorkspaceProfile([project('android'), project('node')], ['java', 'typescript'])
    expect(mixed.activity).toEqual(expect.arrayContaining(['android', 'designer']))
    expect(mixed.activity).toContain('extensions')
    for (const kind of ['python', 'java', 'node', 'web', 'go', 'rust', 'ruby', 'php'] as const) {
      expect(deriveWorkspaceProfile([project(kind)], []).activity).toContain('extensions')
    }
  })
  it('keeps every tool for an empty/unknown workspace', () => {
    const profile = deriveWorkspaceProfile([], [])
    expect(profile.projectCount).toBe(0)
    expect(profile.primaryKind).toBeNull()
    expect(profile.activity).not.toContain('android')
    expect(profile.bottom).toEqual(['terminal', 'problems', 'tasks', 'tests', 'build', 'output'])
    expect(profile.capabilities).toEqual({ build: false, run: false, test: false, debug: false })
  })

  it('hides Android management for a Node workspace and keeps only relevant bottom tabs', () => {
    const profile = deriveWorkspaceProfile(
      [project('node', { build: true, run: true, test: true, debug: true })],
      ['typescript', 'javascript']
    )
    expect(profile.hasNode).toBe(true)
    expect(profile.hasAndroid).toBe(false)
    expect(profile.activity).not.toContain('android')
    expect(profile.activity).toEqual(['explorer', 'search', 'git', 'debug', 'designer', 'extensions', 'languages'])
    expect(profile.bottom).toEqual(['terminal', 'problems', 'tasks', 'tests', 'build', 'output'])
    expect(profile.capabilities).toEqual({ build: true, run: true, test: true, debug: true })
    expect(profileTokenSummary(profile)).toEqual({ kind: 'node', language: 'typescript', projects: 1 })
    expect(primaryLanguage(profile)).toBe('typescript')
    const jsOnly = deriveWorkspaceProfile([project('node')], ['javascript', 'css'])
    expect(primaryLanguage(jsOnly)).toBe('javascript')
  })

  it('shows Android for Android and Flutter workspaces and ORs capabilities across projects', () => {
    const android = deriveWorkspaceProfile([project('android', { build: true, run: true })], ['kotlin'])
    expect(android.activity).toContain('android')
    expect(android.bottom).toEqual(['terminal', 'problems', 'tasks', 'build', 'output'])

    const flutter = deriveWorkspaceProfile([project('flutter', { run: true, test: true })], ['dart'])
    expect(flutter.activity).toContain('android')
    expect(flutter.hasFlutter).toBe(true)
    expect(flutter.bottom).toEqual(['terminal', 'problems', 'tasks', 'tests', 'output'])

    const mixed = deriveWorkspaceProfile(
      [project('node', { build: true, test: true }, 'web'), project('csharp', { build: true, debug: true }, 'api')],
      ['typescript', 'csharp']
    )
    expect(mixed.projectCount).toBe(2)
    expect(mixed.primaryKind).toBe('node')
    expect(mixed.hasDotnet).toBe(true)
    expect(mixed.bottom).toEqual(['terminal', 'problems', 'tasks', 'tests', 'build', 'output'])
  })

  it('falls back from an irrelevant tab and honours explicit overrides', () => {
    const profile = deriveWorkspaceProfile([project('python', { run: true, test: true })], ['python'])
    expect(defaultActivityTab(profile, 'android')).toBe('explorer')
    expect(defaultActivityTab(profile, 'search')).toBe('search')
    expect(defaultBottomTab(profile, 'build')).toBe('terminal')
    expect(defaultBottomTab(profile, 'tests')).toBe('tests')
    expect(visibleActivityTabs(profile, {})).not.toContain('android')
    expect(visibleActivityTabs(profile, { android: 'show' })).not.toContain('android')
    expect(visibleActivityTabs(profile, { search: 'hide' })).not.toContain('search')
    expect(parseToolOverrides({ android: 'show', search: 'nonsense', git: 'hide' })).toEqual({ android: 'show', git: 'hide' })
    expect(parseToolOverrides(null)).toEqual({})
    expect(parseToolOverrides('bad')).toEqual({})
  })
})
