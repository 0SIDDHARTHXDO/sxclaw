import { MAX_DESKTOP_PROJECTS } from '@openassist/shared-contracts'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { DevelopmentActionInput, DevelopmentModel, DevelopmentPreferences } from '@openassist/shared-contracts'
import { cmakeBuildDirectory, readCmakeFileModel, cmakeTargetArtifact, CmakeModelError, type CmakeFileModel } from './cmake-file-api'
import {
  CmakePresetError, planCmakePresetExecution, presetBuildCommand, presetConfigureCommand,
  presetTestCommand, readCmakePresets, selectedBuildPreset, selectedConfigurePreset, selectedTestPreset
} from './cmake-presets'
import { indexSolutions } from './solution-index'
import { readProjectSources } from './solution-model'
import { defaultDevelopmentPreferences } from './development-preferences'
import { discoverDotnetProjects, parseDotnetProject, resolveDotnetArtifacts } from './dotnet-debug'
import { parseDotnetProjectMetadata } from './dotnet-project'
import { readDotnetRestoreState, readGlobalJsonForProject } from './dotnet-sdk'
import { readNativeProjects, resolveNativeArtifact } from './native-debug'
import { discoverAndroidProjects, readAndroidProject, summarizeAndroidProject } from './android-project'
import { discoverFlutterProjects, readFlutterProject } from './flutter-project'

export class DevelopmentWorkspaceError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'DevelopmentWorkspaceError' }
}
export function confinedPath(root: string, path: string): string {
  const absolute = realpathSync(resolve(root, path)); const base = realpathSync(root)
  const rel = relative(base, absolute)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PATH', 'The project path is outside the owning workspace.')
  return absolute
}
const text = (root: string, path: string): string => {
  const file = confinedPath(root, path)
  if (!statSync(file).isFile() || statSync(file).size > 512 * 1024) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-MODEL', 'The project manifest is not a bounded text file.')
  return readFileSync(file, 'utf8')
}
const rel = (root: string, path: string): string => relative(root, path).replace(/\\/gu, '/')
const hasPresetSelection = (preferences: DevelopmentPreferences): boolean =>
  preferences.configurePreset !== '' || preferences.buildPreset !== '' || preferences.testPreset !== ''
const emptyCmakeModel = (source: string, note: string): CmakeFileModel => ({
  source, buildDirectory: '', generator: null, configurations: [], configured: false, compiler: null,
  targets: [], compileCommands: null, notes: [note]
})
export async function developmentModels(root: string, preferencesFor: (kind: DevelopmentModel['kind'], project: string) => DevelopmentPreferences = () => defaultDevelopmentPreferences()): Promise<DevelopmentModel[]> {
  const models: DevelopmentModel[] = []
  const solutions = await indexSolutions(root)
  // Solution members can be deeper than loose-project discovery. Share the
  // solution scan and prefer declared projects over unrelated folder entries.
  const members = solutions.flatMap(solution => solution.projects)
    .filter(entry => entry.exists && entry.kind === 'csharp' && /\.csproj$/iu.test(entry.path))
  const paths = new Set([...members.map(entry => entry.path), ...discoverDotnetProjects(root)])
  for (const project of paths) {
    if (models.length >= MAX_DESKTOP_PROJECTS) break
    let manifest: string
    try { manifest = text(root, project) }
    catch { continue } // One inaccessible manifest must not hide other projects.
    const xml = manifest.replace(/<!--[\s\S]*?-->/gu, '')
    const parsed = parseDotnetProjectMetadata(xml)
    const info = parsed.metadata
    const references = [...info.projectReferences]
    const packages = info.packageReferences.slice(0, 50).map((entry) => `${entry.id}${entry.version === null ? ' (version not declared locally)' : ` @ ${entry.version}`}`)
    const restore = readDotnetRestoreState(root, project, info.packageReferences.length)
    const globalJson = readGlobalJsonForProject(root, project)
    const facts = [
      { label: 'Target frameworks', value: info.targetFrameworks.join(', ') || 'Not statically declared' },
      { label: 'Output type', value: info.outputType ?? 'Library (SDK default)' },
      { label: 'Project SDK', value: info.projectSdk ?? 'Not declared' },
      { label: 'Test project', value: info.isTestProject ? 'Declared test project' : 'Not declared as a test project' },
      ...references.map((value) => ({ label: 'Project reference', value })),
      ...packages.map((value) => ({ label: 'Package reference', value })),
      ...info.frameworkReferences.map((value) => ({ label: 'Framework reference', value })),
      { label: 'Package restore', value: restore.assetsPresent ? `Assets exist (${restore.assetsPath ?? 'obj/project.assets.json'}); freshness not verified` : 'Restore required: obj/project.assets.json is absent' },
      { label: 'NuGet sources (workspace config)', value: restore.workspaceNugetConfig === null ? 'No project-local NuGet.config; configured user/global feeds were not read' : `${restore.localSourceCount} local · ${restore.remoteSourceCount} remote (values not exposed)` },
      ...(globalJson.globalJson === null ? [] : [{ label: 'global.json request', value: `${globalJson.globalJson.version} · rollForward ${globalJson.globalJson.rollForward} · ${globalJson.globalJson.allowPrerelease ? 'prerelease allowed' : 'stable only'} (${globalJson.globalJson.file})` }]),
      ...(globalJson.error === null ? [] : [{ label: 'global.json', value: `Invalid: ${globalJson.error}` }])
    ]
    const containingSolutions = solutions.filter((solution) => solution.projects.some((entry) => entry.path === project))
    const declared = containingSolutions.flatMap((solution) => solution.projects).find((entry) => entry.path === project)
    const sourceFiles = declared?.sourceFiles ?? readProjectSources(root, project)
    models.push({ kind: 'dotnet', project, name: info.assemblyName ?? basename(project, '.csproj'), facts: [...facts, ...containingSolutions.map((solution) => ({ label: 'Solution', value: solution.path }))].slice(0, 100), targets: [...info.targetFrameworks], files: [project, ...sourceFiles].slice(0, 200), solutions: containingSolutions.map((s) => s.path), references: (declared?.references ?? references).slice(0, 100), tools: ['dotnet', 'netcoredbg'], notes: ['Declared MSBuild metadata only; conditions/imports/Choose are not evaluated and package/framework versions are not resolved. No restore is started automatically.', ...parsed.notes, ...restore.notes, ...(globalJson.error === null ? [] : [`global.json could not be used: ${globalJson.error}`]), ...(declared?.notes ?? [])].slice(0, 32), ...(info.isTestProject ? { testProject: true } : {}) })
  }
  for (const project of await readNativeProjects(root)) {
    const preferences = preferencesFor('cmake', project.path)
    let model: CmakeFileModel
    const presetNotes: string[] = []
    let presetFacts: { label: string; value: string }[] = []
    if (hasPresetSelection(preferences)) {
      try {
        const catalog = readCmakePresets(root, project.path)
        const configure = selectedConfigurePreset(root, catalog, preferences)
        if (configure === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', 'A build/test preset does not resolve to a configure preset.')
        model = readCmakeFileModel(root, project.path, preferences, configure.buildDirectoryRel)
        presetFacts = [
          { label: 'Configure preset', value: `${configure.displayName} (${configure.name})` },
          { label: 'Preset generator', value: configure.generator ?? 'Not declared (CMake default)' },
          ...(preferences.buildPreset === '' ? [] : [{ label: 'Build preset', value: preferences.buildPreset }]),
          ...(preferences.testPreset === '' ? [] : [{ label: 'Test preset', value: preferences.testPreset }])
        ]
        presetNotes.push('Preset names and inheritance are validated by SXCLAW; configure/build/test commands are executed by the installed CMake/CTest CLI.')
        const build = selectedBuildPreset(root, catalog, preferences)
        if (build !== null && build.configurePreset !== configure.name) presetNotes.push(`Build preset "${build.name}" belongs to configure preset "${build.configurePreset ?? '(none)'}", not "${configure.name}".`)
        const test = selectedTestPreset(root, catalog, preferences)
        if (test !== null && test.configurePreset !== configure.name) presetNotes.push(`Test preset "${test.name}" belongs to configure preset "${test.configurePreset ?? '(none)'}", not "${configure.name}".`)
        presetNotes.push(...catalog.notes)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The selected preset could not be resolved.'
        model = emptyCmakeModel(rel(root, confinedPath(root, project.path || '.')), message)
        presetFacts = [{ label: 'Configure preset', value: preferences.configurePreset || preferences.buildPreset || preferences.testPreset }, { label: 'Preset status', value: 'Unavailable' }]
        presetNotes.push(`${message} Nothing was executed and no stale target/artifact is shown.`)
      }
    } else {
      model = readCmakeFileModel(root, project.path, preferences)
    }
    const configurations = model.configurations.join(';')
    models.push({ kind: 'cmake', project: project.path, name: project.name ?? basename(root), facts: [
      { label: 'Configured', value: model.configured ? 'Yes' : 'No' },
      { label: 'Generator', value: model.generator ?? 'Not configured (default generator on configure)' },
      { label: 'Configuration model', value: model.generator === null ? 'Not configured' : model.configurations.length > 1 ? `Multi-config: ${configurations}` : `Single-config: ${configurations || 'unspecified'}` },
      { label: 'Build directory', value: model.buildDirectory || 'Unavailable' },
      { label: 'Compiler', value: model.compiler ?? 'Not recorded in cache' },
      { label: 'Compile commands', value: model.compileCommands ?? 'Not generated by this generator/configuration' },
      ...presetFacts
    ], targets: model.targets.length > 0 ? model.targets.map((target) => target.name) : [...project.targets], files: [...new Set([join(project.path, 'CMakeLists.txt').replace(/\\/gu, '/'), ...model.targets.flatMap((target) => target.sources)])].slice(0, 200), tools: ['msvc', 'cmake', 'ninja', 'lldb-dap'], notes: [...model.notes, ...presetNotes, ...(model.targets.length > 0 ? ['Targets, sources and artifacts are read from the actual CMake codemodel-v2 reply.'] : ['Targets are statically declared add_executable entries until Configure produces a File API reply.'])].slice(0, 32), preferences, targetDetails: model.targets, ...(model.buildDirectory === '' ? {} : { buildDirectory: model.buildDirectory }) })
  }
  for (const projectPath of discoverAndroidProjects(root)) {
    const project = readAndroidProject(root, projectPath); if (project === null) continue
    models.push({ kind: 'android', androidProject: summarizeAndroidProject(project), project: projectPath, name: project.name, facts: [
      { label: 'Gradle wrapper', value: project.wrapper.present ? project.wrapper.version ?? 'Version not declared' : 'Missing' },
      ...project.modules.slice(0, 20).flatMap((module) => [
        { label: 'Module', value: module.path || '(root)' },
        { label: 'SDK / application', value: `compile ${module.model.compileSdk ?? '?'} · min ${module.model.minSdk ?? '?'} · target ${module.model.targetSdk ?? '?'} · ${module.model.applicationId ?? module.model.namespace ?? '?'}` }
      ])
    ], targets: project.modules.flatMap((module) => module.model.variants.map((v) => `${module.path}:${v}`)).slice(0, 100), files: project.modules.map((m) => join(projectPath, m.path, 'src/main/AndroidManifest.xml').replace(/\\/gu, '/')).slice(0, 100), tools: ['jdk', 'android-sdk'], notes: ['Static Gradle model only. Use Android tools for explicit module/variant/device selection; no Gradle script runs during discovery.'] })
  }
  for (const flutterPath of discoverFlutterProjects(root)) {
    const flutter = readFlutterProject(root, flutterPath)
    if (flutter === null) continue
    const isFlutter = flutter.kind.startsWith('flutter')
    const missing = flutter.packageConfig.missingPackages
    const prefix = flutter.path === '' ? '' : `${flutter.path}/`
    models.push({
      kind: isFlutter ? 'flutter' : 'dart',
      project: flutter.path,
      name: flutter.name,
      facts: [
        { label: 'Project type', value: flutter.kind.replace(/-/gu, ' ') },
        { label: 'Dart SDK constraint', value: flutter.environment.dart ?? 'Not statically declared' },
        ...(isFlutter ? [{ label: 'Flutter SDK constraint', value: flutter.environment.flutter ?? 'Not statically declared' }] : []),
        { label: 'Declared dependencies', value: `${flutter.dependencies.filter((entry) => entry.scope === 'regular').length} regular · ${flutter.dependencies.filter((entry) => entry.scope === 'dev').length} dev` },
        { label: 'pubspec.lock', value: flutter.lock.present ? `${flutter.lock.packages} locked package(s)${flutter.lock.parsed ? '' : ' (unparsed)'}; cache integrity not verified` : 'Missing; resolution has not been started' },
        { label: 'Package configuration', value: flutter.packageConfig.present ? `${flutter.packageConfig.packages} configured package(s); freshness not verified` : 'Missing: .dart_tool/package_config.json is absent' },
        ...(missing.length > 0 ? [{ label: 'Missing package config entries', value: missing.slice(0, 20).join(', ') }] : []),
        ...(flutter.packageConfig.unavailableRoots > 0 ? [{ label: 'Unavailable package roots', value: String(flutter.packageConfig.unavailableRoots) }] : []),
        ...(flutter.platforms.length > 0 ? [{ label: 'Platform directories', value: flutter.platforms.join(', ') }] : []),
        ...(flutter.sourceRoots.length > 0 ? [{ label: 'Source roots', value: flutter.sourceRoots.join(', ') }] : [])
      ],
      targets: isFlutter ? [...flutter.entryCandidates] : [],
      files: [`${prefix}pubspec.yaml`, ...(flutter.lock.present ? [`${prefix}pubspec.lock`] : []), ...(flutter.packageConfig.present ? [`${prefix}.dart_tool/package_config.json`] : []), ...(flutter.metadata.present ? [`${prefix}.metadata`] : []), ...(flutter.analysisOptions.present ? [`${prefix}analysis_options.yaml`] : []), ...flutter.entryCandidates, ...flutter.dartFiles.slice(0, 120)].slice(0, 200),
      tools: isFlutter ? ['flutter', 'jdk', 'android-sdk'] : [],
      notes: flutter.notes,
      flutterProject: flutter
    })
  }
  return models.slice(0, MAX_DESKTOP_PROJECTS).map((model) => ({ ...model, preferences: model.preferences ?? preferencesFor(model.kind, model.project) }))
}
export async function developmentCommand(root: string, input: DevelopmentActionInput, environment: Readonly<Record<string, string>> = {}): Promise<{ label: string; argv: string[]; cwd: string; buildDirectory?: string }> {
  const preferences = {
    ...defaultDevelopmentPreferences(),
    configuration: input.configuration,
    generator: input.generator ?? 'auto',
    target: input.target ?? '',
    kit: input.kit ?? 'auto',
    configurePreset: input.configurePreset ?? '',
    buildPreset: input.buildPreset ?? '',
    testPreset: input.testPreset ?? ''
  }
  const model = (await developmentModels(root, () => preferences)).find((m) => m.kind === input.kind && m.project === input.project)
  if (model === undefined) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'This project is not present in the owning workspace.')
  if (input.action !== 'configure' && input.target !== undefined && input.target !== '' && !model.targets.includes(input.target)) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-TARGET', 'The requested target is not declared by this project.')
  if (input.kind === 'dotnet') {
    const project = confinedPath(root, input.project); const cwd = dirname(project)
    if (input.action === 'run') {
      const info = parseDotnetProject(text(root, input.project))
      if (info.outputType?.toLowerCase() !== 'exe' && info.outputType?.toLowerCase() !== 'winexe') throw new DevelopmentWorkspaceError('E-DOTNET-LIBRARY', 'This project is a library, not a runnable application.')
      const artifact = await resolveDotnetArtifacts({ workspaceRoot: root, project: input.project, configuration: input.configuration, ...(input.target ? { framework: input.target } : {}) })
      if (!artifact.ok) throw new DevelopmentWorkspaceError(artifact.code, artifact.message)
      if (artifact.artifact.stale) throw new DevelopmentWorkspaceError('E-DOTNET-STALE', 'Source changed after the build; rebuild before running.')
      return { label: `Run ${model.name}`, argv: ['dotnet', confinedPath(root, artifact.artifact.dll)], cwd }
    }
    const metadata = parseDotnetProjectMetadata(text(root, input.project)).metadata
    const restore = readDotnetRestoreState(root, input.project, metadata.packageReferences.length)
    if (input.action === 'restore') {
      return { label: `Restore packages for ${model.name}`, argv: ['dotnet', 'restore', project], cwd }
    }
    if (!['build', 'test', 'clean'].includes(input.action)) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-ACTION', 'Choose Build, Test, Restore or Clean for a .NET project.')
    if (input.action !== 'clean' && !restore.assetsPresent) {
      throw new DevelopmentWorkspaceError('E-DOTNET-RESTORE-REQUIRED', 'This project has no obj/project.assets.json. Run Restore packages explicitly first; SXCLAW never starts an implicit NuGet restore or network access from Build/Test.')
    }
    if (input.action === 'test' && !metadata.isTestProject) {
      throw new DevelopmentWorkspaceError('E-DOTNET-NOT-TEST', 'This project has no declared test-project metadata (IsTestProject or a known test package). Use its normal build/run workflow; no test result is invented.')
    }
    return { label: `${input.action} ${model.name}`, argv: ['dotnet', input.action, project, '--configuration', input.configuration, ...(input.action === 'clean' ? [] : ['--no-restore']), ...(input.target ? ['--framework', input.target] : [])], cwd }
  }
  if (input.kind === 'cmake') {
    if (input.action === 'restore') throw new DevelopmentWorkspaceError('E-DEVELOPMENT-ACTION', 'Restore is a .NET project action; CMake configures dependencies through its own build system.')
    const name = model.name
    const cwd = confinedPath(root, input.project || '.')
    const catalog = readCmakePresets(root, input.project)
    const plan = planCmakePresetExecution(root, catalog, preferences, environment, input.action)
    if (plan !== null) {
      const configure = plan.configure
      if (input.action === 'configure') return { ...presetConfigureCommand(configure, name), cwd }
      const cmake = readCmakeFileModel(root, input.project, preferences, configure.buildDirectoryRel)
      if (!cmake.configured) throw new DevelopmentWorkspaceError('E-NATIVE-NOT-CONFIGURED', 'Configure this preset before building, running or testing it.')
      if (cmake.configurations.length === 1 && cmake.configurations[0] !== input.configuration) throw new DevelopmentWorkspaceError('E-CMAKE-CONFIGURATION', `This preset build directory uses ${cmake.configurations[0]}. Run Configure with ${input.configuration} before continuing.`)
      if (input.action === 'run') {
        if (cmake.targets.length === 0) throw new CmakeModelError('E-CMAKE-METADATA', 'Configure this preset to generate actual File API target artifacts before running. A different build directory is not searched.')
        const target = cmakeTargetArtifact(root, cmake, input.target ?? '')
        return { label: `Run ${name}`, argv: [target.executable], cwd }
      }
      if (input.action === 'test') {
        if (plan.test !== null) return { ...presetTestCommand(plan.test, name), cwd }
        return { label: `Test ${name}`, argv: ['ctest', '--test-dir', configure.buildDirectoryRel, '-C', input.configuration, '--output-on-failure', '--no-tests=error'], cwd, buildDirectory: configure.buildDirectoryRel }
      }
      if (input.action === 'build' || input.action === 'rebuild') {
        if (plan.build !== null) {
          if (plan.build.targets.length > 0 && input.target !== undefined && input.target !== '' && !plan.build.targets.includes(input.target)) throw new DevelopmentWorkspaceError('E-CMAKE-PRESET-TARGET', `Build preset "${plan.build.name}" declares targets ${plan.build.targets.join(', ')}; ${input.target} is not one of them. Change the preset or clear the target.`)
          return { ...presetBuildCommand(plan.build, name, input.action === 'rebuild'), cwd }
        }
        return { label: `${input.action} ${name}`, argv: ['cmake', '--build', configure.buildDirectoryRel, '--config', input.configuration, ...(input.action === 'rebuild' ? ['--clean-first'] : []), ...(input.target ? ['--target', input.target] : [])], cwd, buildDirectory: configure.buildDirectoryRel }
      }
      if (input.action === 'clean') return { label: `Clean ${name}`, argv: ['cmake', '--build', configure.buildDirectoryRel, '--target', 'clean'], cwd, buildDirectory: configure.buildDirectoryRel }
    }
    const cmake = readCmakeFileModel(root, input.project, preferences)
    const buildDirectory = cmakeBuildDirectory('', preferences)
    const compiler = environment.CXX ?? environment.CC
    if (cmake.compiler !== null && compiler !== undefined && resolve(cmake.compiler).toLowerCase() !== resolve(compiler).toLowerCase()) throw new DevelopmentWorkspaceError('E-CMAKE-KIT-CHANGED', 'This build directory was configured with a different compiler. Choose a separate generator/configuration build directory; the selected compiler will not be substituted.')
    if (cmake.generator !== null && preferences.generator !== 'auto' && cmake.generator !== preferences.generator) throw new DevelopmentWorkspaceError('E-CMAKE-GENERATOR', 'The selected generator does not match this build directory.')
    if (input.action === 'configure') {
      const argv = ['cmake', '-S', '.', '-B', buildDirectory]
      if (preferences.generator !== 'auto') argv.push('-G', preferences.generator)
      argv.push(`-DCMAKE_BUILD_TYPE=${input.configuration}`, '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON')
      if (environment.CC !== undefined) argv.push(`-DCMAKE_C_COMPILER=${environment.CC}`)
      if (environment.CXX !== undefined) argv.push(`-DCMAKE_CXX_COMPILER=${environment.CXX}`)
      if (preferences.generator === 'Visual Studio 17 2022' && environment.VSCMD_ARG_TGT_ARCH === 'x64') argv.push('-A', 'x64')
      return { label: `Configure ${name}`, argv, cwd, buildDirectory }
    }
    if (!cmake.configured) throw new DevelopmentWorkspaceError('E-NATIVE-NOT-CONFIGURED', 'Configure this project before building or running it.')
    if (cmake.configurations.length === 1 && cmake.configurations[0] !== input.configuration) throw new DevelopmentWorkspaceError('E-CMAKE-CONFIGURATION', `This single-config build directory uses ${cmake.configurations[0]}. Run Configure with ${input.configuration} before continuing.`)
    if (cmake.configurations.length === 0 && preferences.generator === 'Ninja') throw new DevelopmentWorkspaceError('E-CMAKE-CONFIGURATION', 'The Ninja build type is unspecified. Configure the selected build type first.')
    if (input.action === 'run') {
      if (cmake.targets.length > 0) {
        const target = cmakeTargetArtifact(root, cmake, input.target ?? '')
        return { label: `Run ${name}`, argv: [target.executable], cwd }
      }
      if (preferences.generator !== 'auto') throw new CmakeModelError('E-CMAKE-METADATA', 'Configure to generate actual target artifact metadata before running.')
      const artifact = await resolveNativeArtifact({ workspaceRoot: root, project: input.project, ...(input.target ? { target: input.target } : {}) })
      if (!artifact.ok) throw new DevelopmentWorkspaceError(artifact.code, artifact.message)
      if (artifact.artifact.stale) throw new DevelopmentWorkspaceError('E-NATIVE-STALE', 'Source changed after the build; rebuild before running.')
      return { label: `Run ${name}`, argv: [confinedPath(root, artifact.artifact.executable)], cwd }
    }
    if (input.action === 'test') return { label: `Test ${name}`, argv: ['ctest', '--test-dir', buildDirectory, '-C', input.configuration, '--output-on-failure', '--no-tests=error'], cwd }
    return { label: `${input.action} ${name}`, argv: ['cmake', '--build', buildDirectory, '--config', input.configuration, ...(input.action === 'rebuild' ? ['--clean-first'] : []), ...(input.action === 'clean' ? ['--target', 'clean'] : input.target ? ['--target', input.target] : [])], cwd }
  }
  throw new DevelopmentWorkspaceError('E-DEVELOPMENT-CONTEXT', `Use the ${input.kind === 'android' ? 'Android module/variant/device' : input.kind === 'flutter' ? 'Flutter device and debug' : 'Dart SDK/test'} controls for this operation.`)
}
