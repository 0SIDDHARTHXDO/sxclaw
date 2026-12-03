/**
 * Capability-driven workspace profile (Ultimate Adaptive IDE, Phase C).
 *
 * Pure projection of the REAL project descriptors/languages that `codefs.detectProjects`
 * returns. It never asserts a toolchain is installed: it only decides which IDE tools are
 * relevant to what is actually in the folder. Unknown/empty workspaces use the
 * general editor tools; mobile tools appear only after detecting a mobile project.
 */

import type { CodeProjectDescriptor, CodeProjectKind } from '@openassist/shared-contracts'

export const ACTIVITY_TABS = ['explorer', 'search', 'git', 'debug', 'android', 'designer', 'extensions', 'languages'] as const
export type ActivityTab = (typeof ACTIVITY_TABS)[number]

export const BOTTOM_TABS = ['terminal', 'problems', 'tasks', 'tests', 'build', 'output'] as const
export type BottomTab = (typeof BOTTOM_TABS)[number]

export type ToolOverride = 'auto' | 'show' | 'hide'
export type ToolOverrides = Partial<Record<string, ToolOverride>>

export interface WorkspaceProfile {
  readonly projectCount: number
  readonly primaryKind: CodeProjectKind | null
  readonly kinds: readonly CodeProjectKind[]
  readonly languages: readonly string[]
  readonly hasAndroid: boolean
  readonly hasFlutter: boolean
  readonly hasDotnet: boolean
  readonly hasNative: boolean
  readonly hasWeb: boolean
  readonly hasNode: boolean
  readonly hasPython: boolean
  /** OR across projects: at least one project can build/run/test/debug. */
  readonly capabilities: { readonly build: boolean; readonly run: boolean; readonly test: boolean; readonly debug: boolean }
  /** Activity tabs relevant to this workspace (before user overrides). */
  readonly activity: readonly ActivityTab[]
  /** Bottom tabs relevant to this workspace. */
  readonly bottom: readonly BottomTab[]
}

const KINDS_ANDROID: readonly CodeProjectKind[] = ['android']
const KINDS_FLUTTER: readonly CodeProjectKind[] = ['flutter']
const KINDS_DOTNET: readonly CodeProjectKind[] = ['csharp']
const KINDS_NATIVE: readonly CodeProjectKind[] = ['c', 'cpp']
const KINDS_WEB: readonly CodeProjectKind[] = ['web']
const KINDS_NODE: readonly CodeProjectKind[] = ['node']
const KINDS_PYTHON: readonly CodeProjectKind[] = ['python']

const hasKind = (kinds: readonly CodeProjectKind[], candidates: readonly CodeProjectKind[]): boolean =>
  candidates.some((candidate) => kinds.includes(candidate))

/** Product surfaces belong to a workspace family, even with old persisted overrides. */
export function supportsVsCodeExtensions(profile: WorkspaceProfile | null): boolean {
  const kind = profile?.primaryKind
  return kind !== 'android' && kind !== 'flutter' && kind !== 'csharp' && kind !== 'cpp' && kind !== 'c'
}

export function activityAllowed(profile: WorkspaceProfile | null, tab: ActivityTab): boolean {
  if (tab === 'extensions') return supportsVsCodeExtensions(profile)
  if (tab === 'android') return profile?.hasAndroid === true || profile?.hasFlutter === true
  return true
}

/** Preferred editor language per project kind, used only for the context chip. */
const PREFERRED_LANGUAGE: Readonly<Record<CodeProjectKind, readonly string[]>> = {
  node: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
  python: ['python'],
  csharp: ['csharp'],
  java: ['java'],
  android: ['kotlin', 'java'],
  flutter: ['dart'],
  dart: ['dart'],
  cpp: ['cpp'],
  c: ['c'],
  go: ['go'],
  rust: ['rust'],
  php: ['php'],
  ruby: ['ruby'],
  web: ['html', 'css', 'javascript']
}

export function primaryLanguage(profile: WorkspaceProfile): string | null {
  if (profile.primaryKind === null) return null
  const preferred = PREFERRED_LANGUAGE[profile.primaryKind]
  return preferred.find((language) => profile.languages.includes(language)) ?? preferred[0] ?? null
}

/** Derive the adaptive profile from detected project families. */
export function deriveWorkspaceProfile(
  projects: readonly CodeProjectDescriptor[],
  languages: readonly string[]
): WorkspaceProfile {
  const kinds = [...new Set(projects.map((project) => project.kind))]
  const capabilities = projects.reduce(
    (result, project) => ({
      build: result.build || project.capabilities.build,
      run: result.run || project.capabilities.run,
      test: result.test || project.capabilities.test,
      debug: result.debug || project.capabilities.debug
    }),
    { build: false, run: false, test: false, debug: false }
  )
  const hasAndroid = hasKind(kinds, KINDS_ANDROID)
  const hasFlutter = hasKind(kinds, KINDS_FLUTTER)
  const hasDotnet = hasKind(kinds, KINDS_DOTNET)
  const hasNative = hasKind(kinds, KINDS_NATIVE)
  const hasWeb = hasKind(kinds, KINDS_WEB)
  const hasNode = hasKind(kinds, KINDS_NODE)
  const hasPython = hasKind(kinds, KINDS_PYTHON)
  const known = projects.length > 0

  const primaryKind = kinds[0] ?? null
  const activity: ActivityTab[] = ACTIVITY_TABS.filter((tab) => {
    if (tab === 'extensions') return !['android', 'flutter', 'csharp', 'cpp', 'c'].includes(primaryKind ?? '')
    if (tab === 'android') return hasAndroid || hasFlutter
    if (tab === 'designer') return !known || hasWeb || hasNode
    return true
  })
  // Terminal + Problems always; Tasks is useful for any known project; Tests/Build only
  // when a project genuinely declares that capability.
  const bottom: BottomTab[] = BOTTOM_TABS.filter((tab) => {
    if (!known) return true
    if (tab === 'terminal' || tab === 'problems' || tab === 'output') return true
    if (tab === 'tasks') return capabilities.build || capabilities.run || capabilities.test
    if (tab === 'tests') return capabilities.test
    return capabilities.build
  })

  return {
    projectCount: projects.length,
    primaryKind: kinds[0] ?? null,
    kinds,
    languages: [...languages],
    hasAndroid,
    hasFlutter,
    hasDotnet,
    hasNative,
    hasWeb,
    hasNode,
    hasPython,
    capabilities,
    activity,
    bottom
  }
}

/** The default tab when the current one stops being relevant. */
export function defaultActivityTab(profile: WorkspaceProfile | null, current: ActivityTab): ActivityTab {
  if (profile === null) return current
  return profile.activity.includes(current) ? current : 'explorer'
}

export function defaultBottomTab(profile: WorkspaceProfile | null, current: BottomTab): BottomTab {
  if (profile === null) return current
  return profile.bottom.includes(current) ? current : 'terminal'
}

/** Parse persisted overrides without trusting stored JSON. */
export function parseToolOverrides(raw: unknown): ToolOverrides {
  if (typeof raw !== 'object' || raw === null) return {}
  const result: ToolOverrides = {}
  for (const [tab, value] of Object.entries(raw)) {
    if (!(ACTIVITY_TABS as readonly string[]).includes(tab) && !/^ext\.[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(tab)) continue
    if (value === 'auto' || value === 'show' || value === 'hide') result[tab] = value
  }
  return result
}

/** Visible activity tabs: auto relevance, plus explicit show/hide overrides. */
export function visibleActivityTabs(
  profile: WorkspaceProfile | null,
  overrides: ToolOverrides
): readonly ActivityTab[] {
  return ACTIVITY_TABS.filter((tab) => {
    if (!activityAllowed(profile, tab)) return false
    const override = overrides[tab] ?? 'auto'
    if (override === 'show') return true
    if (override === 'hide') return false
    return profile === null || profile.activity.includes(tab)
  })
}

/** A short, locale-free summary for the top bar (the UI maps tokens to copy). */
export function profileTokenSummary(profile: WorkspaceProfile | null): {
  readonly kind: CodeProjectKind | null
  readonly language: string | null
  readonly projects: number
} {
  if (profile === null) return { kind: null, language: null, projects: 0 }
  return { kind: profile.primaryKind, language: primaryLanguage(profile), projects: profile.projectCount }
}
