import { developmentPreferencesSchema, type CodeTaskRun, type DevelopmentModel } from '@openassist/shared-contracts'
import { saveAllWindow } from '../window-close-bridge'
import { useCodeStore } from './code-store'
import { useDebugStore } from './debug-store'

let launching = false

function owningProject(models: DevelopmentModel[], file: string | null): DevelopmentModel {
  const explicit = models.find(model => model.project === file)
  if (explicit) return explicit
  const runnable = models.filter(model => model.kind !== 'dotnet' ||
    (!model.testProject && model.facts.some(fact => fact.label === 'Output type' && /^(win)?exe$/i.test(fact.value))))
  const owners = runnable.filter(model => file && (model.files.includes(file) ||
    model.targetDetails?.some(target => target.sources.includes(file))))
  if (owners.length === 1) return owners[0]!
  const solution = runnable.filter(model => file && model.solutions?.includes(file))
  if (solution.length === 1) return solution[0]!
  if (runnable.length === 1) return runnable[0]!
  if (models.length && !runnable.length) throw new Error('Only library or test projects were found. Use Build or Test in Project tools, or open the folder containing the startup application.')
  throw new Error(models.length ? 'Open the project file or a source file belonging to one project, or run the project directly from Languages → Project tools.' : 'No CMake or .NET project was detected in this folder.')
}

async function waitForTask(run: CodeTaskRun, verifyWorkspace: () => void): Promise<void> {
  let current = run
  let detail = ''
  while (current.state === 'running' || current.state === 'queued') {
    await new Promise(resolve => setTimeout(resolve, 350))
    verifyWorkspace()
    const state = await window.desktopApi.codetasks.getState()
    if (!state.ok) throw new Error(state.error.message)
    const next = state.data.runs.find(item => item.id === run.id)
    if (!next) throw new Error('The build task is no longer available. See Tasks for its output.')
    current = next
    detail = state.data.diagnostics.filter(item=>item.taskId === run.taskId).map(item=>item.message).slice(0, 3).join('\n')
  }
  if (current.state !== 'passed') throw new Error(`${current.label} ended with ${current.state}. ${current.missingTool ? "Missing compiler or runtime: " + current.missingTool : detail} See Tasks for compiler output.`)
}

export async function launchDesktop(action: 'run' | 'debug', file: string | null): Promise<void> {
  const state = useCodeStore.getState()
  const revision = state.workspaceRevision
  const root = state.workspace
  if (!root || launching) return
  const verifyWorkspace = () => {
    if (useCodeStore.getState().workspaceRevision !== revision) throw new Error('Workspace changed during launch.')
  }
  launching = true
  state.setRunFileError(null)
  try {
    const saved = await saveAllWindow()
    verifyWorkspace()
    if (saved.failed.length || Object.values(useCodeStore.getState().dirty).some(Boolean)) throw new Error('Resolve unsaved or conflicting changes before launching the project.')
    if (action === 'run') {
      const detected = await window.desktopApi.codetasks.detect()
      verifyWorkspace()
      if (!detected.ok) throw new Error(detected.error.message)
      const projects = detected.data.tasks.filter(task => task.id.startsWith('msbuild:run:'))
      const candidates = projects.filter(task => {
        const manifest = (task.argv[1] ?? '').replace(/^\.\//u, '')
        const path = task.cwd ? task.cwd + '/' + manifest : manifest
        return !file || path === file || (task.cwd ? file.startsWith(task.cwd + '/') : !file.includes('/'))
      })
      const exact = candidates.find(task => file === (task.cwd ? task.cwd + '/' : '') + task.argv[1]?.slice(2))
      const project = exact ?? (candidates.length === 1 ? candidates[0] : undefined)
      if (!project && candidates.length > 1) throw new Error('Open the .csproj or .vcxproj of the application you want to run.')
      if (project) {
        state.setBottomTab('tasks')
        const built = await window.desktopApi.codetasks.run({ taskId: project.id.replace('msbuild:run:', 'msbuild:') + ':Debug' })
        if (!built.ok) throw new Error(built.error.message)
        await waitForTask(built.data, verifyWorkspace)
        verifyWorkspace()
        const launched = await window.desktopApi.codetasks.run({ taskId: project.id })
        if (!launched.ok) throw new Error(launched.error.message)
        state.requestTasksRefresh()
        return
      }
    }
    const catalog = await window.desktopApi.env.developmentModels()
    verifyWorkspace()
    if (!catalog.ok) throw new Error(catalog.error.message)
    const nativeFile = file !== null && /\.(?:c|cc|cpp|cxx)$/iu.test(file)
    const kind = file && /\.(?:cs|csproj|slnx?)$/iu.test(file) ? 'dotnet' :
      nativeFile ? 'cmake' : state.profile?.primaryKind === 'csharp' ? 'dotnet' : 'cmake'
    const models = catalog.data.filter(item => item.kind === kind)
    if (!models.length && nativeFile && file && action === 'run') {
      state.setBottomTab('tasks')
      const result = await window.desktopApi.codetasks.runFile({ path: file })
      verifyWorkspace()
      if (!result.ok) throw new Error(result.error.message)
      state.requestTasksRefresh()
      if (result.data.state === 'failed') state.setBottomTab('problems')
      return
    }
    const model = owningProject(models, file)
    const prefs = developmentPreferencesSchema.parse(model.preferences ?? {})
    const input = { kind: model.kind, project: model.project, configuration: prefs.configuration, generator: prefs.generator, kit: prefs.kit, ...(prefs.target && { target: prefs.target }), configurePreset: prefs.configurePreset, buildPreset: prefs.buildPreset, testPreset: prefs.testPreset }
    const step = async (operation: 'configure' | 'restore' | 'build' | 'run') => {
      verifyWorkspace()
      const result = await window.desktopApi.env.developmentAction({ ...input, action: operation })
      if (!result.ok) throw new Error(result.error.message)
      if (operation !== 'run') await waitForTask(result.data, verifyWorkspace)
    }
    state.setBottomTab('tasks')
    if (kind === 'cmake') await step('configure')
    else if (model.facts.some(fact => fact.label === 'Package restore' && fact.value.startsWith('Restore required'))) {
      // The native restore handler asks the user before contacting project package sources.
      await step('restore')
    }
    verifyWorkspace()
    if (action === 'debug') {
      state.setSidebarTab('debug')
      const debug = useDebugStore.getState()
      if (kind === 'dotnet') await debug.launchDotnet({ project: model.project, configuration: prefs.configuration, build: true, stopOnEntry: false })
      else await debug.launchNative({ project: model.project, executable: null, target: prefs.target || null, configuration: prefs.configuration, generator: prefs.generator, build: true, stopOnEntry: false })
    } else {
      await step('build')
      await step('run')
    }
  } catch (cause) {
    if (useCodeStore.getState().workspaceRevision === revision) state.setRunFileError(cause instanceof Error ? cause.message : String(cause), () => { verifyWorkspace(); return launchDesktop(action, file) })
  } finally {
    launching = false
  }
}
