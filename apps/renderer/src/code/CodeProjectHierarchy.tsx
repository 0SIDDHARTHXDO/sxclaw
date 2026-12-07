import { copyText } from '../copy-text'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileCode2, FolderTree, Copy, Wrench, FolderOpen, Check } from 'lucide-react'
import { developmentPreferencesSchema, type ProjectHierarchy, type DevelopmentModel } from '@openassist/shared-contracts'
import { useCodeStore } from './code-store'
import { chooseAndroidSelection } from './android-selection'
import { chooseFlutterSelection } from './flutter-selection'
import { emptyProjectTreeState, loadProjectTreeState, saveProjectTreeState, setProjectTreeExpanded, projectTreeNodeId, matchingProjectNodes, type ProjectSearchNode, type ProjectTreeState } from './project-tree-state'

interface TreeNode extends ProjectSearchNode {
  readonly kind: 'solution' | 'project' | 'group' | 'target' | 'file'
  readonly path?: string
  readonly readOnly?: boolean
  readonly detail?: string
  readonly notes?: readonly string[]
  readonly target?: { model: DevelopmentModel; name: string }
  readonly androidModule?: { project: string; module: string }
  readonly flutterSelection?: { project: string; target: string | null }
  readonly children?: readonly TreeNode[]
  readonly defaultOpen?: boolean
}
const uniquePaths = (paths: readonly string[]): string[] => [...new Set(paths)].sort((a, b) => a.localeCompare(b))
function indexHierarchy(solutions: readonly ProjectHierarchy[], models: readonly DevelopmentModel[]): TreeNode[] {
  const fileNodes = (parent: string, paths: readonly string[]): TreeNode[] => uniquePaths(paths).map((path) => ({ id: projectTreeNodeId(parent, 'file', path), label: path, searchText: path.toLocaleLowerCase(), path, kind: 'file' }))
  const fileGroups = (parent: string, paths: readonly string[]): TreeNode[] => {
    const headers = paths.filter((path) => /\.(h|hh|hpp|hxx|inl)$/iu.test(path))
    const sources = paths.filter((path) => !headers.includes(path))
    return [{ label: 'Source & project files', paths: sources }, { label: 'Header files', paths: headers }].filter((group) => group.paths.length > 0).map((group) => {
      const id = projectTreeNodeId(parent, group.label)
      return { id, label: group.label, searchText: group.label.toLocaleLowerCase(), kind: 'group', defaultOpen: true, children: fileNodes(parent, group.paths) }
    })
  }
  const nodes: TreeNode[] = solutions.map((solution) => {
    const id = projectTreeNodeId('solution', solution.path)
    return { id, label: solution.name, kind: 'solution', path: solution.path, detail: solution.format, notes: solution.notes, searchText: `${solution.name} ${solution.path}`.toLocaleLowerCase(), defaultOpen: true,
      children: solution.projects.map((project) => {
        const projectId = projectTreeNodeId('solution', solution.path, 'project', project.path)
        const refsId = projectTreeNodeId(projectId, 'references')
        const packages = project.packages ?? []
        const frameworks = project.frameworkReferences ?? []
        const packagesId = projectTreeNodeId(projectId, 'packages')
        const frameworkRefsId = projectTreeNodeId(projectId, 'frameworks')
        return { id: projectId, kind: 'project', label: project.name, ...(project.exists ? { path: project.path } : {}), detail: `${project.kind}${project.testProject === true ? ' · test' : ''}${project.exists ? '' : ' · missing'} · ${project.frameworks.join(' / ')}${project.outputType ? ' · ' + project.outputType : ''}`, notes: project.notes, defaultOpen: true,
          searchText: `${project.name} ${project.path} ${project.frameworks.join(' ')} ${packages.join(' ')}`.toLocaleLowerCase(), children: [
            ...fileGroups(projectId, project.exists ? [project.path, ...project.sourceFiles] : []),
            ...(project.references.length === 0 ? [] : [{ id: refsId, label: `Project references (${project.references.length})`, searchText: 'project references', kind: 'group' as const, children: project.references.map((path) => ({ id: projectTreeNodeId(refsId, path), kind: 'group' as const, label: path, searchText: path.toLocaleLowerCase(), detail: 'Declared reference; build evaluation not performed' })) }]),
            ...(packages.length === 0 ? [] : [{ id: packagesId, label: `Package references (${packages.length})`, searchText: 'package references nuget', kind: 'group' as const, children: packages.map((entry) => ({ id: projectTreeNodeId(packagesId, entry), kind: 'group' as const, label: entry, searchText: entry.toLocaleLowerCase(), detail: 'Declared only; no feed or resolved package is queried' })) }]),
            ...(frameworks.length === 0 ? [] : [{ id: frameworkRefsId, label: `Framework references (${frameworks.length})`, searchText: 'framework references', kind: 'group' as const, children: frameworks.map((entry) => ({ id: projectTreeNodeId(frameworkRefsId, entry), kind: 'group' as const, label: entry, searchText: entry.toLocaleLowerCase(), detail: 'Declared FrameworkReference; not resolved' })) }])
          ] }
      }) }
  })
  for (const model of models) {
    if ((model.kind === 'flutter' || model.kind === 'dart') && model.flutterProject !== undefined) {
      const flutter = model.flutterProject
      const projectId = projectTreeNodeId('flutter', flutter.path, flutter.id)
      const group = (label: string, paths: readonly string[]): TreeNode[] => {
        if (!paths.length) return []
        const id = projectTreeNodeId(projectId, label)
        return [{ id, label, kind: 'group', searchText: `${label} ${paths.join(' ')}`.toLocaleLowerCase(), defaultOpen: false, children: fileNodes(id, paths) }]
      }
      const dartIn = (root: string): readonly string[] => flutter.dartFiles.filter((path) => path.startsWith(`${root}/`))
      nodes.push({
        id: projectId, kind: 'project', label: flutter.name,
        detail: `${flutter.kind.replace(/-/gu, ' ')} · ${flutter.state}`,
        searchText: `${flutter.name} ${flutter.path} ${flutter.kind} ${flutter.environment.dart ?? ''} ${flutter.environment.flutter ?? ''} ${flutter.dependencies.map((entry) => entry.name).join(' ')}`.toLocaleLowerCase(),
        notes: flutter.notes, defaultOpen: true,
        ...(flutter.kind === 'flutter-application' && (flutter.entryCandidates.includes('lib/main.dart') || flutter.entryCandidates.length > 0) ? { flutterSelection: { project: flutter.path, target: flutter.entryCandidates.includes('lib/main.dart') ? 'lib/main.dart' : flutter.entryCandidates[0] ?? null } } : {}),
        children: [
          ...group('Configuration files', [
            `${flutter.path === '' ? '' : `${flutter.path}/`}pubspec.yaml`,
            ...(flutter.lock.present ? [`${flutter.path === '' ? '' : `${flutter.path}/`}pubspec.lock`] : []),
            ...(flutter.packageConfig.present ? [`${flutter.path === '' ? '' : `${flutter.path}/`}.dart_tool/package_config.json`] : []),
            ...(flutter.analysisOptions.present ? [`${flutter.path === '' ? '' : `${flutter.path}/`}analysis_options.yaml`] : []),
            ...(flutter.metadata.present ? [`${flutter.path === '' ? '' : `${flutter.path}/`}.metadata`] : [])
          ]),
          ...group('Application entry points', flutter.entryCandidates),
          ...group('Dart source', dartIn('lib')),
          ...group('Tests', [...dartIn('test'), ...dartIn('integration_test')]),
          ...group('Declared assets', flutter.assets),
          ...group('Declared fonts', flutter.fonts),
          ...group('Platform directories', flutter.platforms),
          ...(flutter.dependencies.length === 0 ? [] : [{
            id: projectTreeNodeId(projectId, 'dependencies'), label: `Pub dependencies (${flutter.dependencies.length})`, kind: 'group' as const,
            searchText: `pub dependencies ${flutter.dependencies.map((entry) => `${entry.name} ${entry.source}`).join(' ')}`.toLocaleLowerCase(), defaultOpen: false,
            children: flutter.dependencies.map((dependency) => ({
              id: projectTreeNodeId(projectId, 'dependency', dependency.scope, dependency.name),
              kind: 'group' as const,
              label: `${dependency.name} · ${dependency.scope} · ${dependency.source}`,
              searchText: `${dependency.name} ${dependency.source} ${dependency.version ?? ''} ${dependency.path ?? ''}`.toLocaleLowerCase(),
              detail: dependency.source === 'sdk' ? 'SDK dependency; no package resolution was performed' : dependency.source === 'path' ? `Path declaration: ${dependency.path ?? 'unsafe path not exposed'}` : dependency.version === null ? 'Declared version not exposed/resolved' : `Declared ${dependency.version}; not resolved`
            }))
          }])
        ]
      })
      continue
    }
    if (model.kind === 'android' && model.androidProject !== undefined) {
      const android = model.androidProject
      const projectId = projectTreeNodeId('android', android.path, android.id)
      const group = (parent: string, label: string, paths: readonly string[], readOnly = false): TreeNode[] => {
        if (!paths.length) return []
        const id = projectTreeNodeId(parent, label)
        return [{ id, label, kind: 'group', searchText: label.toLocaleLowerCase(), defaultOpen: false, children: fileNodes(id, paths).map((node) => ({ ...node, readOnly })) }]
      }
      nodes.push({ id: projectId, kind: 'project', label: android.name, detail: 'Android · static metadata', searchText: `${android.name} ${android.path} android`.toLocaleLowerCase(), notes: android.notes, defaultOpen: true, children: [
        ...group(projectId, 'Gradle configuration', android.gradleFiles),
        ...android.modules.map((module): TreeNode => {
          const moduleId = projectTreeNodeId(projectId, 'module', module.id || module.gradlePath, module.path)
          return { id: moduleId, kind: 'project', label: module.gradlePath === ':' ? '(root module)' : module.gradlePath, detail: `${module.type} · ${module.namespace ?? 'namespace unresolved'}`, searchText: `${module.path} ${module.gradlePath} ${module.namespace ?? ''} ${module.applicationId ?? ''} ${module.type}`.toLocaleLowerCase(), defaultOpen: true,
            androidModule: { project: android.path, module: module.path },
            notes: [
              `Directory: ${module.path || '.'} (relative to ${android.path || 'workspace root'})`,
              `SDK: compile ${module.compileSdk ?? 'unresolved'} · min ${module.minSdk ?? 'unresolved'} · target ${module.targetSdk ?? 'unresolved'}`,
              `Application ID: ${module.applicationId ?? 'not declared'} · AGP: ${module.agpVersion ?? 'unresolved'}`,
              `Variants: ${module.variantState === 'static' ? `${module.variants.join(', ')} (static subset, not evaluated)` : 'unresolved; Gradle evaluation required'}`,
              ...module.notes
            ], children: [
              ...group(moduleId, 'Manifests', module.manifestFiles),
              ...group(moduleId, 'Gradle configuration', module.gradleFiles),
              ...module.sourceSets.map((sourceSet): TreeNode => {
                const id = projectTreeNodeId(moduleId, 'source-set', sourceSet.name, sourceSet.kind)
                const label = `${sourceSet.kind === 'unit-test' ? 'Unit tests' : sourceSet.kind === 'android-test' ? 'Instrumented tests' : sourceSet.kind === 'generated' ? 'Generated sources (read-only)' : sourceSet.kind === 'main' ? 'Main' : sourceSet.kind === 'unknown' ? 'Unresolved source set' : 'Variant source set'} · ${sourceSet.name}`
                return { id, label, kind: 'group', searchText: label.toLocaleLowerCase(), defaultOpen: sourceSet.kind === 'main', notes: [
                  ...sourceSet.javaRoots.map((root) => `Java root: ${root}`), ...sourceSet.kotlinRoots.map((root) => `Kotlin root: ${root}`),
                  ...sourceSet.resourceRoots.map((root) => `Resource root: ${root}`), ...sourceSet.assetRoots.map((root) => `Asset root: ${root}`),
                  ...(sourceSet.readOnly ? ['Generated output is navigation-only; edit its source generator, not this output.'] : [])
                ], children: [
                  ...group(id, 'Java source', sourceSet.sourceFiles.filter((path) => path.endsWith('.java')), sourceSet.readOnly),
                  ...group(id, 'Kotlin source', sourceSet.sourceFiles.filter((path) => /\.(?:kt|kts)$/u.test(path)), sourceSet.readOnly),
                  ...group(id, 'Resources', sourceSet.resourceFiles), ...group(id, 'Assets', sourceSet.assetFiles)
                ] }
              })
            ] }
        })
      ] })
      continue
    }
    if (model.kind !== 'cmake' && !(model.kind === 'dotnet' && (model.solutions?.length ?? 0) === 0)) continue
    const id = projectTreeNodeId('project', model.kind, model.project)
    const targetsId = projectTreeNodeId(id, 'targets')
    nodes.push({ id, kind: 'project', label: model.name, detail: `${model.kind === 'cmake' ? 'CMake' : '.NET'} · ${model.project || '(root)'}`, searchText: `${model.name} ${model.project}`.toLocaleLowerCase(), notes: model.notes, defaultOpen: true, children: [
      ...((model.targetDetails?.length ?? 0) === 0 ? [] : [{ id: targetsId, kind: 'group' as const, label: 'Targets', searchText: 'targets', defaultOpen: true, children: model.targetDetails!.map((target) => ({ id: projectTreeNodeId(id, 'target', target.id, target.configuration), kind: 'target' as const, label: target.name, detail: `${target.type} · ${target.configuration} · ${target.built ? 'Artifact exists' : 'Not built'}`, searchText: `${target.name} ${target.artifact ?? ''} ${target.type}`.toLocaleLowerCase(), notes: [...(target.artifact ? [target.artifact] : []), ...target.dependencies.map((dependency) => `Dependency: ${dependency}`)], target: { model, name: target.name } })) }]),
      ...fileGroups(id, [...model.files, ...(model.targetDetails ?? []).flatMap((target) => target.sources)])
    ] })
  }
  return nodes
}

export function CodeProjectHierarchy(): React.JSX.Element | null {
  const workspace = useCodeStore((state) => state.workspace?.path ?? null)
  const [solutions, setSolutions] = useState<ProjectHierarchy[]>([])
  const [models, setModels] = useState<DevelopmentModel[]>([])
  const [view, setView] = useState<ProjectTreeState>(emptyProjectTreeState)
  const [filterExpanded, setFilterExpanded] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDetailsElement | null>(null)
  const stateRef = useRef(view)
  const storage = useMemo(() => { try { return window.localStorage } catch { return { getItem: () => null, setItem: () => undefined } } }, [])
  const rootRef = useRef(workspace); rootRef.current = workspace
  const savedFor = useRef<string | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestGeneration = useRef(0)
  const refreshGeneration = useRef(0)
  const restoreScroll = useRef(false)
  useEffect(() => {
    let cancelled = false
    const generation = ++requestGeneration.current
    refreshGeneration.current += 1
    const refreshAtStart = refreshGeneration.current
    setFilterExpanded({})
    setSolutions([]); setModels([]); setError(null); setLoadedFor(null)
    savedFor.current = workspace
    const next = workspace === null ? emptyProjectTreeState() : loadProjectTreeState(storage, workspace)
    stateRef.current = next; setView(next); restoreScroll.current = true
    if (workspace !== null) void Promise.all([window.desktopApi.env.projectHierarchy(), window.desktopApi.env.developmentModels()]).then(([hierarchy, projects]) => {
      if (cancelled || generation !== requestGeneration.current) return
      if (hierarchy.ok) setSolutions(hierarchy.data); else setError(hierarchy.error.message)
      if (projects.ok) { if (refreshGeneration.current === refreshAtStart) setModels(projects.data) } else setError(projects.error.message)
      setLoadedFor(workspace)
    }).catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Project hierarchy could not be read.') })
    const persist = (): void => { if (workspace !== null && savedFor.current === workspace) saveProjectTreeState(storage, workspace, stateRef.current) }
    window.addEventListener('pagehide', persist)
    return () => {
      cancelled = true
      window.removeEventListener('pagehide', persist)
      if (scrollTimer.current !== null) { clearTimeout(scrollTimer.current); scrollTimer.current = null }
      persist()
    }
  }, [workspace])
  useEffect(() => window.desktopApi.codetasks.onEvent((event) => {
    if (event.type !== 'run' || !event.run.taskId.startsWith('development:') || !['passed', 'failed', 'stopped'].includes(event.run.state)) return
    const origin = rootRef.current; const generation = ++refreshGeneration.current
    void window.desktopApi.env.developmentModels().then((result) => {
      if (generation === refreshGeneration.current && result.ok && origin === rootRef.current) setModels(result.data)
    }).catch(() => undefined)
  }), [])
  const nodes = useMemo(() => indexHierarchy(solutions, models), [solutions, models])
  const visible = useMemo(() => matchingProjectNodes(nodes, view.filter), [nodes, view.filter])
  useLayoutEffect(() => {
    if (loadedFor !== workspace || !restoreScroll.current || scrollRef.current === null) return
    scrollRef.current.scrollTop = view.scrollTop
    restoreScroll.current = false
  }, [loadedFor, workspace, view.open, nodes])
  const update = (next: ProjectTreeState): void => {
    stateRef.current = next; setView(next)
    if (workspace !== null && savedFor.current === workspace) saveProjectTreeState(storage, workspace, next)
  }
  const openFile = (path: string, id: string): void => {
    update({ ...stateRef.current, selected: id })
    void useCodeStore.getState().openFile(path)
  }
  const selectTarget = async (node: TreeNode): Promise<void> => {
    if (node.target === undefined) return
    const { model, name } = node.target; const origin = workspace
    const preferences = { ...developmentPreferencesSchema.parse(model.preferences ?? {}), target: name }
    try {
      const result = await window.desktopApi.env.saveDevelopmentPreferences({ kind: model.kind, project: model.project, preferences })
      if (rootRef.current !== origin) return
      if (result.ok) { setModels(result.data); update({ ...stateRef.current, selected: node.id }) }
      else setError(result.error.message)
    } catch (e) { if (rootRef.current === origin) setError(String(e)) }
  }
  let renderedFiles = 0
  const renderNode = (node: TreeNode): React.JSX.Element | null => {
    if (!visible.has(node.id)) return null
    if (node.kind === 'file') {
      if (++renderedFiles > 600) return null
      return <li key={node.id} className="code-project-file-row" data-node-id={node.id}>
        {node.readOnly ? <span className="code-project-file" title="Generated output; use Copy or Reveal. Editing is not offered from this tree."><FileCode2 size={12}/><span>{node.label} · generated</span></span> : <button className="code-project-file" aria-current={view.selected === node.id ? 'true' : undefined} onClick={() => openFile(node.path!, node.id)} title={node.path}><FileCode2 size={12}/><span>{node.label}</span></button>}
        <button className="code-icon-button" aria-label={`Copy path ${node.path}`} onClick={() => { void copyText(node.path!).catch(() => setError('The path could not be copied.')) }}><Copy size={11}/></button>
        <button className="code-icon-button" aria-label={`Reveal ${node.path}`} onClick={() => { void window.desktopApi.env.revealProjectFile({ path: node.path! }).then((result) => { if (!result.ok) setError(result.error.message) }).catch(() => setError('The file could not be revealed.')) }}><FolderOpen size={11}/></button>
      </li>
    }
    const filtering = view.filter.trim().length > 0
    const expanded = filtering ? filterExpanded[node.id] ?? true : view.expanded[node.id] ?? node.defaultOpen ?? false
    return <li key={node.id}><details className={node.kind === 'solution' ? 'code-project-solution' : 'code-project-node'} data-node-id={node.id} open={expanded}>
      <summary onClick={(event) => { event.preventDefault(); if (filtering) setFilterExpanded((previous) => ({ ...previous, [node.id]: !expanded })); const next = filtering ? stateRef.current : setProjectTreeExpanded(stateRef.current, node.id, !expanded); update({ ...next, selected: node.id }) }} aria-current={view.selected === node.id ? 'true' : undefined}>
        {expanded ? <ChevronDown size={12}/> : <ChevronRight size={12}/>}<span>{node.label}</span>{node.detail && <small>{node.detail}</small>}
      </summary>
      {expanded && <>
        {node.path && <button className="code-text-button" onClick={() => openFile(node.path!, node.id)}>{node.path}</button>}
        {node.androidModule && <button className="code-text-button" onClick={() => { if (workspace === null) return; chooseAndroidSelection(storage, workspace, node.androidModule!); update({ ...stateRef.current, selected: node.id }); useCodeStore.getState().setSidebarTab('android') }}><Wrench size={11}/>Select module in Android tools</button>}
        {node.flutterSelection && <button className="code-text-button" onClick={() => { if (workspace === null) return; chooseFlutterSelection(storage, workspace, node.flutterSelection!); update({ ...stateRef.current, selected: node.id }); useCodeStore.getState().setSidebarTab('android') }}><Wrench size={11}/>Select project in Flutter tools</button>}
        {node.target && <button className="code-text-button" aria-pressed={node.target.model.preferences?.target === node.target.name} onClick={() => { void selectTarget(node) }}>{node.target.model.preferences?.target === node.target.name ? <Check size={11}/> : null}Select active target</button>}
        {(node.notes?.length ?? 0) > 0 && <details className="code-project-notes" data-node-id={projectTreeNodeId(node.id, 'notes')} open={view.expanded[projectTreeNodeId(node.id, 'notes')] ?? false}>
          <summary onClick={(event) => { event.preventDefault(); const id = projectTreeNodeId(node.id, 'notes'); update(setProjectTreeExpanded(stateRef.current, id, !(stateRef.current.expanded[id] ?? false))) }}>Properties &amp; limitations</summary>
          {node.notes!.map((note, index) => <p key={index}>{note}</p>)}
        </details>}
        {node.children && <ul className="code-project-files">{node.children.map(renderNode)}</ul>}
      </>}
    </details></li>
  }
  if (nodes.length === 0 && error === null) return null
  return <details className="code-project-hierarchy" open={view.open} ref={scrollRef} onScroll={(event) => {
    if (loadedFor !== workspace || restoreScroll.current) return
    stateRef.current = { ...stateRef.current, scrollTop: event.currentTarget.scrollTop }
    if (scrollTimer.current !== null) clearTimeout(scrollTimer.current)
    const origin = workspace
    scrollTimer.current = setTimeout(() => { scrollTimer.current = null; if (origin !== null && origin === savedFor.current) saveProjectTreeState(storage, origin, stateRef.current) }, 100)
  }}>
    <summary onClick={(event) => { event.preventDefault(); update({ ...stateRef.current, open: !stateRef.current.open }) }}><FolderTree size={13}/>Projects &amp; solutions</summary>
    {view.open && <div className="code-project-hierarchy-body">
      <input aria-label="Search project files" placeholder="Search project files" value={view.filter} onFocus={() => { if (scrollRef.current !== null) scrollRef.current.scrollTop = 0 }} onChange={(event) => { setFilterExpanded({}); update({ ...stateRef.current, filter: event.target.value.slice(0, 256), scrollTop: 0 }); if (scrollRef.current) scrollRef.current.scrollTop = 0 }}/>
      {error !== null && <p role="alert">{error}</p>}
      <ul className="code-project-files">{nodes.map(renderNode)}</ul>
      {visible.size === 0 && <p role="status">No matching project files or targets.</p>}
      {renderedFiles > 600 && <p role="status">Showing the first 600 matching files. Refine the filter to find another file.</p>}
      <button className="code-text-button" onClick={() => useCodeStore.getState().setSidebarTab('languages')}><Wrench size={12}/>Open project build tools</button>
      <p className="code-project-scope-note">Declared project metadata; browsing does not run build scripts or restore packages.</p>
    </div>}
  </details>
}
