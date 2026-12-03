/**
 * Languages & Toolchains panel model (master prompt phase 1/2).
 *
 * Pure mapping from detected project kinds to the tools the Environment service
 * actually tracks, plus a probe-backed status per tool. Nothing here invents state:
 * a tool with no candidate is `missing`, discovery-only is `unverified`, and only a
 * passing probe is healthy/outdated.
 */

import type { CodeProjectDescriptor, EnvToolId, EnvToolchain } from '@openassist/shared-contracts'

export const KIND_TOOLS: Readonly<Record<CodeProjectDescriptor['kind'], readonly EnvToolId[]>> = {
  node: ['node'],
  python: ['python'],
  csharp: ['dotnet'],
  java: ['jdk'],
  android: ['jdk'],
  flutter: ['jdk'],
  dart: [],
  cpp: ['c-compiler'],
  c: ['c-compiler'],
  go: ['go'],
  rust: ['rust'],
  php: ['php'],
  ruby: ['ruby'],
  web: []
}

/** Display names are proper nouns, identical in every locale. */
export const KIND_LABEL: Readonly<Record<CodeProjectDescriptor['kind'], string>> = {
  node: 'Node.js',
  python: 'Python',
  csharp: 'C#',
  java: 'Java',
  android: 'Android',
  flutter: 'Flutter',
  dart: 'Dart',
  cpp: 'C++',
  c: 'C',
  go: 'Go',
  rust: 'Rust',
  php: 'PHP',
  ruby: 'Ruby',
  web: 'Web'
}

const TOOL_RANK: Readonly<Record<string, number>> = {
  healthy: 6,
  outdated: 5,
  unverified: 4,
  misconfigured: 3,
  broken: 2,
  incompatible: 1,
  'permission-denied': 0
}

export interface ToolStatus {
  readonly tool: EnvToolId
  readonly health: EnvToolchain['health'] | 'missing'
  readonly version: string | null
  readonly healthy: boolean
}

/** One status per tool relevant to the detected kinds, in a stable order. */
export function toolStatuses(
  toolchains: readonly EnvToolchain[],
  projects: readonly Pick<CodeProjectDescriptor, 'kind'>[]
): readonly ToolStatus[] {
  const tools = new Set<EnvToolId>()
  for (const project of projects) {
    for (const tool of KIND_TOOLS[project.kind]) tools.add(tool)
  }
  const statuses: ToolStatus[] = []
  for (const tool of [...tools].sort()) {
    let best: EnvToolchain | null = null
    for (const candidate of toolchains) {
      if (candidate.tool !== tool) continue
      if (best === null || (TOOL_RANK[candidate.health] ?? -1) > (TOOL_RANK[best.health] ?? -1)) best = candidate
    }
    statuses.push({
      tool,
      health: best?.health ?? 'missing',
      version: best?.version ?? null,
      healthy: best?.health === 'healthy' || best?.health === 'outdated'
    })
  }
  return statuses
}

/** Capability chips in a fixed order; only TRUE capabilities are returned. */
export function capabilityChips(
  capabilities: CodeProjectDescriptor['capabilities']
): ReadonlyArray<'build' | 'run' | 'test' | 'debug'> {
  const chips: Array<'build' | 'run' | 'test' | 'debug'> = []
  if (capabilities.build) chips.push('build')
  if (capabilities.run) chips.push('run')
  if (capabilities.test) chips.push('test')
  if (capabilities.debug) chips.push('debug')
  return chips
}
