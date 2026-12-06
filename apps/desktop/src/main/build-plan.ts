/**
 * Build plan derivation (Master PRD BLD-001/002).
 *
 * The project GRAPH defines dependencies; the managed TASK list defines what can actually
 * run. A node is included when the graph has a project and the task service produced a
 * build task for that project's kind and cwd. A project with no build step (Python, a
 * static site) is not a failure — it is recorded as `nothing-to-build` so a dependent
 * project can still proceed on honest information.
 */

import type { ProjectDescriptor, ProjectGraph, ProjectKind } from '@openassist/environment'

export type BuildConfiguration = 'debug' | 'release'

export interface BuildTaskSummary {
  readonly id: string
  readonly label: string
  readonly commandPreview: string
  readonly source: string
  readonly cwd?: string | undefined
}

export interface BuildPlanNode {
  readonly id: string
  readonly label: string
  readonly projectKind: ProjectKind
  readonly root: string
  /** Null when the kind has no build step in this build. */
  readonly taskId: string | null
  readonly commandPreview: string | null
  readonly dependencies: readonly string[]
  readonly note: 'nothing-to-build' | null
}

const normalizeCwd = (value: string | undefined): string =>
  (value ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '')

/** The one build task a project kind exposes, if any (release variants included). */
const buildTaskFor = (kind: ProjectKind, root: string, tasks: readonly BuildTaskSummary[], configuration: BuildConfiguration): BuildTaskSummary | null => {
  const candidates = tasks.filter((task) => normalizeCwd(task.cwd) === root)
  const release = configuration === 'release'
  const find = (predicate: (task: BuildTaskSummary) => boolean): BuildTaskSummary | null =>
    candidates.find(predicate) ?? null
  if (kind === 'c' || kind === 'cpp' || kind === 'csharp') {
    const nativeBuild = find(task => task.id.startsWith('msbuild:') && task.id.endsWith(release ? ':Release' : ':Debug'))
    if (nativeBuild) return nativeBuild
  }
  switch (kind) {
    case 'node':
      return find((task) => task.source === 'package.json' && task.commandPreview === (release ? 'npm run build:release' : 'npm run build'))
        ?? find((task) => task.source === 'package.json' && /^npm run build(\b|:)/u.test(task.commandPreview))
    case 'rust':
      return find((task) => task.source === 'cargo' && task.commandPreview === (release ? 'cargo build --release' : 'cargo build'))
    case 'go':
      return find((task) => task.source === 'go' && /^go build\b/u.test(task.commandPreview))
    case 'cpp':
    case 'c':
      return find((task) => task.source === 'cmake' && task.commandPreview === (release ? 'cmake --build build --config Release' : 'cmake --build build'))
        ?? find((task) => task.source === 'cmake' && /^cmake --build\b/u.test(task.commandPreview))
        ?? find(task => task.source === 'compiler')
        ?? find(task => task.source === 'makefile' && task.commandPreview === 'make all')
    case 'java':
      return find((task) => task.source === 'maven' && /^mvn (package|install)\b/u.test(task.commandPreview))
        ?? find((task) => task.source === 'gradle' && (release ? /\bassembleRelease$/u : /\bassembleDebug$|^gradlew(\.bat)? build$/u).test(task.commandPreview))
    case 'android':
      return find((task) => task.source === 'gradle' && (release ? /\bassembleRelease$/u : /\bassembleDebug$|\bbuild$/u).test(task.commandPreview))
    case 'flutter':
      return find((task) => task.source === 'flutter' && /^flutter build\b/u.test(task.commandPreview))
    case 'csharp':
      return find((task) => task.source === 'dotnet' && (release ? /^dotnet build .*--configuration Release/u.test(task.commandPreview) : /^dotnet build\b/u.test(task.commandPreview)))
        ?? find((task) => task.source === 'csc' && /csc build/u.test(task.commandPreview))
    default:
      return null
  }
}

/**
 * One plan node per graph node that can build; graph reference edges become dependencies.
 * `contains` edges are ownership, not build order, and are ignored here.
 */
export function planBuilds(
  projects: readonly ProjectDescriptor[],
  graph: ProjectGraph,
  tasks: readonly BuildTaskSummary[],
  configuration: BuildConfiguration
): BuildPlanNode[] {
  const descriptorById = new Map<string, ProjectDescriptor>()
  for (const project of projects) {
    descriptorById.set(project.root.length === 0 ? '.' : project.root, project)
  }
  const dependenciesById = new Map<string, string[]>()
  for (const node of graph.nodes) {
    dependenciesById.set(node.id, graph.edges
      .filter((edge) => edge.kind === 'reference' && edge.from === node.id)
      .map((edge) => edge.to))
  }
  const nodes: BuildPlanNode[] = []
  for (const node of graph.nodes) {
    const descriptor = descriptorById.get(node.id)
    if (descriptor === undefined) continue
    const root = node.id === '.' ? '' : node.id
    const task = buildTaskFor(descriptor.kind, root, tasks, configuration)
    const dependencies = (dependenciesById.get(node.id) ?? []).filter((id) => id !== node.id)
    nodes.push({
      id: node.id,
      label: node.name,
      projectKind: descriptor.kind,
      root,
      taskId: task?.id ?? null,
      commandPreview: task?.commandPreview ?? null,
      dependencies,
      note: task === null ? 'nothing-to-build' : null
    })
  }
  // Dependencies that point at projects outside the plan cannot be ordered: keep them so
  // the scheduler can report them as missing instead of silently dropping the edge.
  return nodes
}
