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
import { buildSelection, type BuildStartInput } from '@openassist/shared-contracts'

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
  (value === '.' ? '' : value ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '')

export function selectedBuildPlan(plan: BuildPlanNode[], selection: BuildStartInput['selection']): BuildPlanNode[] {
  if (!selection) return plan
  const ids = buildSelection(plan.map(node => ({id:node.id, references:node.dependencies})),
    selection.project, selection.includeDependents)
  const members = new Set(ids)
  const selected = plan.filter(node => members.has(node.id))
  if (!ids.length || ids.length !== selected.length || ids.length !== selection.expected.length ||
      ids.some((id, index) => id !== selection.expected[index])) {
    throw new Error('The project list changed. Refresh the build scope before trying again.')
  }
  if (!selected.some(node => node.id === selection.project && node.taskId !== null) &&
      !(selection.includeDependents && selected.some(node => node.taskId !== null))) {
    throw new Error('No managed build command for this selection. Review the project tasks or include dependents.')
  }
  return selected
}

/** The one build task a project kind exposes, if any (release variants included). */
const buildTaskFor = (kind: ProjectKind, candidates: readonly BuildTaskSummary[], configuration: BuildConfiguration): BuildTaskSummary | null => {
  const release = configuration === 'release'
  const find = (predicate: (task: BuildTaskSummary) => boolean): BuildTaskSummary | null =>
    candidates.find(predicate) ?? null
  if (kind === 'c' || kind === 'cpp' || kind === 'csharp') {
    const nativeBuild = find(task => task.id.startsWith('msbuild:') && task.id.endsWith(release ? ':Release' : ':Debug') &&
      !(kind === 'csharp' ? /\.vcxproj"/iu : /\.csproj"/iu).test(task.commandPreview))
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
  const counts = new Map<string, number>()
  for (const project of projects) {
    const path = normalizeCwd(project.root)
    counts.set(path, (counts.get(path) ?? 0) + 1)
  }
  for (const project of projects) {
    const path = normalizeCwd(project.root)
    descriptorById.set((path || '.') + (counts.get(path)! > 1 ? '#' + project.kind : ''), project)
  }
  const dependenciesById = new Map<string, string[]>()
  for (const edge of graph.edges) {
    if (edge.kind !== 'reference') continue
    const list = dependenciesById.get(edge.from) ?? []
    list.push(edge.to)
    dependenciesById.set(edge.from, list)
  }
  // Preserve task order within each project. Avoid rescanning the entire
  // workspace task list for every single node in large solutions.
  const byRoot = new Map<string, BuildTaskSummary[]>()
  for (const task of tasks) {
    const root = normalizeCwd(task.cwd)
    const group = byRoot.get(root) ?? []
    group.push(task)
    byRoot.set(root, group)
  }
  const nodes: BuildPlanNode[] = []
  for (const node of graph.nodes) {
    const descriptor = descriptorById.get(node.id)
    if (descriptor === undefined) continue
    const root = normalizeCwd(descriptor.root)
    const task = buildTaskFor(descriptor.kind, byRoot.get(root) ?? [], configuration)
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
