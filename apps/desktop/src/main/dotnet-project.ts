/**
 * Bounded static .NET project metadata. This parser never evaluates MSBuild,
 * imports Directory.Build.props/targets, resolves SDKs, runs restore or claims a
 * complete evaluated project graph. It extends the debugger's small parser with
 * literal package/framework/test-project declarations for navigation and safety.
 */

import { parseDotnetProject, type DotnetProjectInfo } from './dotnet-declarations'

export interface DotnetPackageReference {
  readonly id: string
  readonly version: string | null
}

export interface DotnetProjectMetadata extends DotnetProjectInfo {
  readonly projectSdk: string | null
  readonly packageReferences: readonly DotnetPackageReference[]
  readonly projectReferences: readonly string[]
  readonly frameworkReferences: readonly string[]
  readonly isTestProject: boolean
  readonly isWebProject: boolean
}

export interface DotnetProjectMetadataResult {
  readonly metadata: DotnetProjectMetadata
  readonly notes: readonly string[]
}

const MAX_ITEMS = 256
const MAX_ATTRIBUTE = 1_024

const decode = (value: string): string =>
  value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&').trim()

const attrs = (text: string): Map<string, string> => {
  const attributes = new Map<string, string>()
  for (const match of text.matchAll(/([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
    const value = match[2] ?? match[3]
    if (match[1] !== undefined && value !== undefined && value.length <= MAX_ATTRIBUTE) attributes.set(match[1], decode(value))
  }
  return attributes
}

const literal = (value: string | undefined): string | null => {
  if (value === undefined || value.length === 0 || value.length > MAX_ATTRIBUTE) return null
  if (/[$@%]\(/u.test(value)) return null
  return value
}

const TEST_PACKAGES = new Set([
  'microsoft.net.test.sdk',
  'xunit',
  'xunit.v3',
  'xunit.runner.visualstudio',
  'nunit',
  'nunit3testadapter',
  'mstest.testadapter',
  'mstest.testframework',
  'microsoft.testplatform.testhost'
])

export function parseDotnetProjectMetadata(xml: string): DotnetProjectMetadataResult {
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/gu, '')
  const base = parseDotnetProject(withoutComments)
  const notes: string[] = []
  const rootTag = /<Project\b([^>]*)>/iu.exec(withoutComments)?.[1] ?? ''
  const rootAttrs = attrs(rootTag)
  const projectSdk = literal(rootAttrs.get('Sdk'))
  if (/[$@%]\(/u.test(rootAttrs.get('Sdk') ?? '')) notes.push('The Project Sdk expression is not evaluated.')
  if (/<Import\b/iu.test(withoutComments)) notes.push('MSBuild Import declarations are not followed or evaluated.')
  if (/<Choose\b/iu.test(withoutComments)) notes.push('MSBuild Choose/When/Otherwise is not evaluated; only literal declarations are shown.')
  if (/\bCondition\s*=/iu.test(withoutComments)) notes.push('MSBuild Condition attributes are not evaluated; a declared item may be inactive for the current build.')

  const packageReferences: DotnetPackageReference[] = []
  for (const match of withoutComments.matchAll(/<PackageReference\b([^>]*?)(?:\/>|>([\s\S]*?)<\/PackageReference>)/giu)) {
    if (packageReferences.length >= MAX_ITEMS) { notes.push('PackageReference limit reached; package list is partial.'); break }
    const attributes = attrs(match[1] ?? '')
    const id = literal(attributes.get('Include') ?? attributes.get('Update'))
    if (id === null || id.length > 200 || !/^[A-Za-z0-9_.-]+$/u.test(id)) {
      notes.push('A nonliteral or invalid PackageReference was omitted.')
      continue
    }
    const childVersion = /<Version>\s*([^<]+?)\s*<\/Version>/iu.exec(match[2] ?? '')?.[1]
    const version = literal(attributes.get('Version')) ?? (childVersion === undefined ? null : literal(decode(childVersion)))
    if (!packageReferences.some((entry) => entry.id.toLowerCase() === id.toLowerCase())) packageReferences.push({ id, version })
  }
  if (packageReferences.some((entry) => entry.version === null)) {
    notes.push('A package has no literal version in this project; it may be managed centrally. No feed or resolved version is inferred.')
  }

  const projectReferences: string[] = []
  for (const match of withoutComments.matchAll(/<ProjectReference\b([^>]*)>/giu)) {
    if (projectReferences.length >= MAX_ITEMS) { notes.push('ProjectReference limit reached; reference list is partial.'); break }
    const include = literal(attrs(match[1] ?? '').get('Include'))
    if (include === null) {
      notes.push('A nonliteral or invalid ProjectReference was omitted.')
    } else if (!projectReferences.includes(include)) projectReferences.push(include)
  }

  const frameworkReferences: string[] = []
  for (const match of withoutComments.matchAll(/<FrameworkReference\b([^>]*)>/giu)) {
    if (frameworkReferences.length >= 64) { notes.push('FrameworkReference limit reached; list is partial.'); break }
    const include = literal(attrs(match[1] ?? '').get('Include'))
    if (include !== null && !frameworkReferences.includes(include)) frameworkReferences.push(include)
  }

  const isTestProject = /<IsTestProject>\s*true\s*<\/IsTestProject>/iu.test(withoutComments) ||
    packageReferences.some((entry) => TEST_PACKAGES.has(entry.id.toLowerCase()))
  const isWebProject = projectSdk?.split(';').some((sdk) => sdk.trim().toLowerCase() === 'microsoft.net.sdk.web') === true ||
    frameworkReferences.some((entry) => entry.toLowerCase() === 'microsoft.aspnetcore.app')

  return {
    metadata: {
      ...base,
      projectSdk,
      packageReferences,
      projectReferences,
      frameworkReferences,
      isTestProject,
      isWebProject
    },
    notes
  }
}
