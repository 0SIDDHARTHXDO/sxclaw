import { NativeSelect } from "../primitives/Select"
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Play, RefreshCw, Wrench, Bug } from 'lucide-react'
import { cmakeGeneratorSchema, developmentPreferencesSchema, type DevelopmentModel, type DevelopmentActionInput, type DevelopmentPreferences, type NativeReadiness, type CppIntelligence, type CmakePresetCatalog, type CmakePresetSummary, type DapDotnetStatus } from '@openassist/shared-contracts'
import { useCodeStore } from './code-store'
import { useEnvironmentStore } from '../environment/environmentStore'
import { useDebugStore } from './debug-store'

const TITLES = { dotnet: '.NET projects', cmake: 'CMake targets', android: 'Android modules', flutter: 'Flutter workspace', dart: 'Dart packages' }
export function DevelopmentProjectsPanel(): React.JSX.Element | null {
  const root = useCodeStore((s) => s.workspace?.path ?? null)
  const currentRoot = useRef(root); currentRoot.current = root
  const [models, setModels] = useState<DevelopmentModel[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [native, setNative] = useState<Record<string, NativeReadiness>>({})
  const [cpp, setCpp] = useState<Record<string, CppIntelligence>>({})
  const [presets, setPresets] = useState<Record<string, CmakePresetCatalog>>({})
  const [presetBusy, setPresetBusy] = useState<string | null>(null)
  const [dotnetStatus, setDotnetStatus] = useState<DapDotnetStatus | null>(null)
  const [dotnetLoading, setDotnetLoading] = useState(false)
  const hasDotnet = models.some((model) => model.kind === 'dotnet')
  useEffect(() => {
    let cancelled = false
    for (const model of models.filter((entry) => entry.kind === 'cmake')) {
      void window.desktopApi.env.developmentPresets({ project: model.project }).then((result) => {
        if (cancelled) return
        if (result.ok) setPresets((previous) => ({ ...previous, [model.project]: result.data }))
        else setError(result.error.message)
      }).catch((error) => { if (!cancelled) setError(String(error)) })
    }
    return () => { cancelled = true }
  }, [models, root])
  const refreshPresets = async (model: DevelopmentModel): Promise<void> => {
    const origin = root
    setPresetBusy(model.project); setError(null)
    try {
      const result = await window.desktopApi.env.developmentPresets({ project: model.project, refresh: true })
      if (currentRoot.current !== origin) return
      if (result.ok) setPresets((previous) => ({ ...previous, [model.project]: result.data }))
      else setError(result.error.message)
    } catch (error) { if (currentRoot.current === origin) setError(error instanceof Error ? error.message : 'CMake presets could not be refreshed.') }
    finally { if (currentRoot.current === origin) setPresetBusy(null) }
  }
  useEffect(() => {
    let cancelled = false
    setNative({}); setCpp({})
    for (const model of models.filter((entry) => entry.kind === 'cmake')) {
      void Promise.all([window.desktopApi.env.nativeReadiness({ project: model.project, target: model.preferences?.target ?? '' }), window.desktopApi.env.cppIntelligence({ project: model.project })]).then(([readiness, intelligence]) => {
        if (cancelled) return
        if (readiness.ok) setNative((previous) => ({ ...previous, [model.project]: readiness.data }))
        if (intelligence.ok) setCpp((previous) => ({ ...previous, [model.project]: intelligence.data }))
        if (!readiness.ok) setError(readiness.error.message)
        if (!intelligence.ok) setError(intelligence.error.message)
      }).catch((error) => { if (!cancelled) setError(String(error)) })
    }
    return () => { cancelled = true }
  }, [models, root])
  useEffect(() => {
    let cancelled = false
    if (!hasDotnet || root === null) { setDotnetStatus(null); return }
    setDotnetLoading(true)
    void window.desktopApi.dap.dotnetStatus().then((result) => {
      if (cancelled) return
      if (result.ok) setDotnetStatus(result.data)
      else { setDotnetStatus(null); setError(result.error.message) }
    }).catch((error) => { if (!cancelled) setError(error instanceof Error ? error.message : 'The .NET toolchain could not be inspected.') })
      .finally(() => { if (!cancelled) setDotnetLoading(false) })
    return () => { cancelled = true }
  }, [hasDotnet, revision, root])
  useEffect(() => window.desktopApi.ide.onEvent((event) => { if (event.type === 'lsp-invalidated') setRevision((value) => value + 1) }), [])
  useEffect(() => window.desktopApi.env.onEvent(() => setRevision((value) => value + 1)), [])
  useEffect(() => {
    let cancelled = false
    setModels([]); setError(null)
    if (root !== null) void window.desktopApi.env.developmentModels().then((result) => {
      if (cancelled) return
      if (result.ok) setModels(result.data); else setError(result.error.message)
    }).catch((e) => { if (!cancelled) setError(String(e)) })
    return () => { cancelled = true }
  }, [root])
  useEffect(() => {
    let cancelled = false
    if (root !== null && revision > 0) void window.desktopApi.env.developmentModels().then((result) => {
      if (!cancelled && result.ok) setModels(result.data)
    }).catch((e) => { if (!cancelled) setError(String(e)) })
    return () => { cancelled = true }
  }, [root, revision])
  useEffect(() => window.desktopApi.codetasks.onEvent((event) => {
    if (event.type === 'run' && event.run.taskId.startsWith('development:') && ['passed', 'failed', 'stopped'].includes(event.run.state)) setRevision((value) => value + 1)
  }), [])
  const save = async (model: DevelopmentModel, patch: Partial<DevelopmentPreferences>): Promise<void> => {
    const origin = root
    setBusy(`${model.kind}:${model.project}`); setError(null)
    try {
      const preferences = { ...developmentPreferencesSchema.parse(model.preferences ?? {}), ...patch }
      const result = await window.desktopApi.env.saveDevelopmentPreferences({ kind: model.kind, project: model.project, preferences })
      if (currentRoot.current !== origin) return
      if (result.ok) setModels(result.data); else setError(result.error.message)
    } catch (e) { if (currentRoot.current === origin) setError(e instanceof Error ? e.message : 'Project configuration could not be saved.') }
    finally { if (currentRoot.current === origin) setBusy(null) }
  }
  const run = async (model: DevelopmentModel, action: DevelopmentActionInput['action']): Promise<void> => {
    const origin = root
    const preferences = developmentPreferencesSchema.parse(model.preferences ?? {})
    setBusy(`${model.kind}:${model.project}`); setError(null)
    try {
      const result = await window.desktopApi.env.developmentAction({ kind: model.kind, project: model.project, action, configuration: preferences.configuration, generator: preferences.generator, kit: preferences.kit, ...(preferences.target ? { target: preferences.target } : {}) })
      if (currentRoot.current !== origin) return
      if (!result.ok) setError(result.error.message)
      else useCodeStore.getState().setBottomTab('tasks')
    } catch (e) { if (currentRoot.current === origin) setError(e instanceof Error ? e.message : 'Project action failed.') }
    finally { if (currentRoot.current === origin) setBusy(null) }
  }
  const restorePackages = (model: DevelopmentModel): void => {
    const proceed = window.confirm(
      `Run dotnet restore for ${model.name}?\n\nThis may contact the NuGet sources configured for this project and is never started automatically by Build or Test.`
    )
    if (proceed) void run(model, 'restore')
  }
  const debug = async (model: DevelopmentModel): Promise<void> => {
    const preferences = developmentPreferencesSchema.parse(model.preferences ?? {})
    setError(null)
    useCodeStore.getState().setSidebarTab('debug')
    try {
      await useDebugStore.getState().launchNative({ project: model.project, executable: null, target: preferences.target || null, stopOnEntry: false, build: true, configuration: preferences.configuration, generator: preferences.generator })
    } catch (e) { setError(e instanceof Error ? e.message : 'Native debugger could not start.') }
  }
  if (models.length === 0 && error === null) return null
  return <section className="development-projects" aria-label="Language project tools">
    <header><strong>Project tools</strong><button className="code-icon-button" aria-label="Refresh project tools" onClick={() => setRevision((n) => n + 1)}><RefreshCw size={13}/></button></header>
    {error !== null && <p role="alert" className="code-languages-error">{error}</p>}
    {models.map((model) => {
      const key = `${model.kind}:${model.project}`
      const preferences = developmentPreferencesSchema.parse(model.preferences ?? {})
      const readiness = native[model.project]
      const intelligence = cpp[model.project]
      const dotnetProject = model.kind === 'dotnet' ? dotnetStatus?.projects.find((project) => project.path === model.project) ?? null : null
      const restoreRequired = model.kind === 'dotnet' && model.facts.some((fact) => fact.label === 'Package restore' && fact.value.startsWith('Restore required'))
      const dotnetBuildReady = model.kind !== 'dotnet' || dotnetProject?.buildReady === true
      const dotnetRunReady = model.kind !== 'dotnet' || dotnetProject?.runReady === true
      const dotnetTestReady = model.kind === 'dotnet' && model.testProject === true && dotnetBuildReady
      const presetCatalog = presets[model.project]
      const configurePreset = presetCatalog?.configure.find((preset) => preset.name === preferences.configurePreset) ?? null
      const buildPreset = presetCatalog?.build.find((preset) => preset.name === preferences.buildPreset) ?? null
      const testPreset = presetCatalog?.test.find((preset) => preset.name === preferences.testPreset) ?? null
      const chooseConfigurePreset = (name: string): void => {
        const summary: CmakePresetSummary | undefined = presetCatalog?.configure.find((preset) => preset.name === name)
        void save(model, { configurePreset: name, generator: name === '' ? preferences.generator : 'auto', ...(summary?.configuration === undefined || summary.configuration === null ? {} : { configuration: summary.configuration }) })
      }
      const chooseBuildPreset = (name: string): void => {
        const summary = presetCatalog?.build.find((preset) => preset.name === name)
        void save(model, { buildPreset: name, ...(name === '' || summary?.configurePreset === null || summary?.configurePreset === undefined ? {} : { configurePreset: summary.configurePreset }), ...(summary?.configuration === null || summary?.configuration === undefined ? {} : { configuration: summary.configuration }) })
      }
      const chooseTestPreset = (name: string): void => {
        const summary = presetCatalog?.test.find((preset) => preset.name === name)
        void save(model, { testPreset: name, ...(name === '' || summary?.configurePreset === null || summary?.configurePreset === undefined ? {} : { configurePreset: summary.configurePreset }), ...(summary?.configuration === null || summary?.configuration === undefined ? {} : { configuration: summary.configuration }) })
      }
      return <details key={key} className="development-project" open data-kind={model.kind} data-project={model.project}>
        <summary><ChevronDown size={12}/><span><strong>{model.name}</strong><small>{TITLES[model.kind]} · {model.project || '(root)'}</small></span></summary>
        <label>Build configuration<NativeSelect aria-label={`Build configuration for ${model.name}`} value={preferences.configuration} onChange={(e) => { void save(model, { configuration: e.target.value as 'Debug' | 'Release' }) }} disabled={busy !== null || configurePreset?.configuration != null} title={configurePreset?.configuration != null ? `Configuration comes from configure preset "${configurePreset.name}".` : undefined}><option>Debug</option><option>Release</option></NativeSelect></label>
        {model.kind === 'cmake' && <>
          <label>Generator<NativeSelect aria-label={`Generator for ${model.name}`} value={preferences.generator} onChange={(e) => { void save(model, { generator: e.target.value as DevelopmentPreferences['generator'] }) }} disabled={busy !== null || preferences.configurePreset !== ''} title={preferences.configurePreset === '' ? undefined : 'Generator is owned by the selected configure preset.'}>{cmakeGeneratorSchema.options.map((generator) => <option key={generator} value={generator}>{generator === 'auto' ? 'Automatic / existing' : generator}</option>)}</NativeSelect></label>
          <label>Compiler kit<NativeSelect aria-label={`Compiler kit for ${model.name}`} value={preferences.kit} onChange={(e) => { void save(model, { kit: e.target.value as DevelopmentPreferences['kit'] }) }} disabled={busy !== null}><option value="auto">Current Environment selection</option><option value="msvc">Selected MSVC x64</option><option value="clang">Selected Clang</option><option value="gcc">Selected GCC</option></NativeSelect></label>
          <section className="code-project-presets" aria-label={`CMake presets for ${model.name}`}>
            <header><strong>CMake presets</strong><button type="button" className="code-text-button" onClick={() => { void refreshPresets(model) }} disabled={presetBusy === model.project}>{presetBusy === model.project ? 'Refreshing…' : 'Refresh presets'}</button></header>
            {presetCatalog === undefined ? <p>Reading preset declarations…</p> : <>
              <label>Configure preset<NativeSelect aria-label={`Configure preset for ${model.name}`} value={preferences.configurePreset} onChange={(event) => chooseConfigurePreset(event.target.value)} disabled={busy !== null}><option value="">Explicit command workflow</option>{presetCatalog.configure.filter((preset) => !preset.hidden).map((preset) => <option key={preset.name} value={preset.name} disabled={!preset.supported} title={preset.notes.join(' ')}>{preset.displayName} ({preset.name})</option>)}</NativeSelect></label>
              <label>Build preset<NativeSelect aria-label={`Build preset for ${model.name}`} value={preferences.buildPreset} onChange={(event) => chooseBuildPreset(event.target.value)} disabled={busy !== null}><option value="">Explicit build</option>{presetCatalog.build.filter((preset) => !preset.hidden).map((preset) => <option key={preset.name} value={preset.name} disabled={!preset.supported} title={preset.notes.join(' ')}>{preset.displayName} ({preset.name})</option>)}</NativeSelect></label>
              <label>Test preset<NativeSelect aria-label={`Test preset for ${model.name}`} value={preferences.testPreset} onChange={(event) => chooseTestPreset(event.target.value)} disabled={busy !== null}><option value="">Explicit CTest</option>{presetCatalog.test.filter((preset) => !preset.hidden).map((preset) => <option key={preset.name} value={preset.name} disabled={!preset.supported} title={preset.notes.join(' ')}>{preset.displayName} ({preset.name})</option>)}</NativeSelect></label>
              {configurePreset !== null && <p className="code-project-preset-status">Configure preset generator: {configurePreset.generator ?? 'CMake default'} · configuration: {configurePreset.configuration ?? 'from command/build preset'}{model.buildDirectory !== undefined && model.buildDirectory !== '' ? ` · directory: ${model.buildDirectory}` : configurePreset.buildDirectory ? ` · declared directory: ${configurePreset.buildDirectory}` : ''}</p>}
              {buildPreset !== null && <p className="code-project-preset-status">Build preset targets: {buildPreset.targets.length === 0 ? 'preset default' : buildPreset.targets.join(', ')}</p>}
              {testPreset !== null && <p className="code-project-preset-status">Test preset uses configure preset {testPreset.configurePreset ?? '(not declared)'}.</p>}
              {presetCatalog.refreshError !== null && <p role="alert" className="code-languages-error">{presetCatalog.refreshError}</p>}
              <details><summary>Preset details and limitations</summary>
                {presetCatalog.files.length === 0 && <p>No CMakePresets.json or CMakeUserPresets.json was found. The explicit configure/build workflow is active.</p>}
                {presetCatalog.notes.map((note) => <p key={note}>{note}</p>)}
                {[configurePreset, buildPreset, testPreset].filter((preset): preset is CmakePresetSummary => preset !== null).flatMap((preset) => preset.notes.map((note) => <p key={`${preset.name}:${note}`}>{preset.name}: {note}</p>))}
                <p>This verified subset reads the two root preset files and refuses unsupported schema versions/fields, environment-dependent build paths and unresolvable inheritance. Configure, build and test commands are executed by the installed CMake/CTest CLI; SXCLAW does not reconstruct preset semantics.</p>
              </details>
            </>}
          </section>
        </>}
        <dl>{model.facts.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
        {model.targets.length > 0 && <label>Target<NativeSelect aria-label={`Target for ${model.name}`} value={preferences.target} disabled={busy !== null} onChange={(e) => { void save(model, { target: e.target.value }) }}><option value="">Default / all</option>{model.targets.map((target) => <option key={target}>{target}</option>)}</NativeSelect></label>}
        {(model.targetDetails ?? []).map((target) => <details className="development-target" key={target.id}><summary>{target.name} · {target.type}</summary><small>{target.configuration} · {target.built ? 'Artifact exists' : 'Not built'}</small>{target.artifact !== null && <code>{target.artifact}</code>}<div className="development-project-files">{target.sources.map((file) => <button key={file} className="code-text-button" onClick={() => { void useCodeStore.getState().openFile(file) }}>{file}</button>)}</div></details>)}
        <div className="development-project-files">{model.files.slice(0, 20).map((file) => <button key={file} className="code-text-button" onClick={() => { void useCodeStore.getState().openFile(file) }}>{file}</button>)}</div>
        {model.notes.map((note) => <p key={note}>{note}</p>)}
        {model.kind === 'cmake' && <section className="code-project-readiness" aria-label={`Native readiness for ${model.name}`} data-level={readiness?.level ?? 'checking'}>
          <strong>{readiness === undefined ? 'Checking native readiness…' : readiness.level.split('-').map((word) => word[0]?.toUpperCase() + word.slice(1)).join(' ')}</strong>
          <p>{readiness?.reason}</p>
          {readiness?.executable && <code>{readiness.executable}</code>}
          {readiness?.symbols === 'pdb' && <p>PDB {readiness.symbolsMatch === true ? 'identity matches' : readiness.symbolsMatch === false ? 'does not match' : 'not verified'}</p>}
          {intelligence && <><strong>C++ intelligence · {intelligence.state === 'not-installed' ? 'clangd not installed' : intelligence.state}</strong><p>Compilation database: {intelligence.databaseStatus} · {intelligence.entries} entries</p>{intelligence.databasePath && <code>{intelligence.databasePath}</code>}<p>Semantic completion and diagnostics remain unverified until tested with the real server.</p></>}
          <details><summary>Compatibility requirements</summary><p>A Debug executable, compatible architecture, matching symbols and a successful native DAP transport probe are required. Runtime verification needs a real source breakpoint, locals and stepping.</p>{readiness?.notes.map((note) => <p key={note}>{note}</p>)}{intelligence?.notes.map((note) => <p key={note}>{note}</p>)}</details>
        </section>}
        {model.kind === 'dotnet' && <section className="code-project-readiness" aria-label={`NET readiness for ${model.name}`} data-level={dotnetProject?.sdkState ?? (dotnetLoading ? 'checking' : 'unavailable')}>
          <strong>{dotnetProject === null ? (dotnetLoading ? 'Checking .NET SDK readiness…' : 'No .NET SDK resolution') : dotnetProject.sdkState.split('-').map((word) => word[0]?.toUpperCase() + word.slice(1)).join(' ')}</strong>
          <p>{dotnetProject?.sdkReason ?? dotnetStatus?.sdkReason ?? 'The .NET toolchain has not been resolved yet.'}</p>
          {dotnetProject?.globalJsonPath !== null && dotnetProject?.globalJsonPath !== undefined && <p>global.json: <code>{dotnetProject.globalJsonPath}</code>{dotnetProject.requestedSdkVersion !== null ? ` requests ${dotnetProject.requestedSdkVersion}` : ''}</p>}
          {dotnetProject?.selectedSdkVersion !== null && dotnetProject?.selectedSdkVersion !== undefined && <p>Selected SDK: <code>{dotnetProject.selectedSdkVersion}</code></p>}
          {dotnetStatus !== null && <p>Runtime: {dotnetStatus.runtimes.length === 0 ? 'none reported' : `${dotnetStatus.runtimes[0]?.name} ${dotnetStatus.runtimes[0]?.version}`} · Adapter: {dotnetStatus.adapterAvailable ? 'NetCoreDbg available' : 'NetCoreDbg not installed'}</p>}
          <p>Build ready: {dotnetProject?.buildReady === true ? 'yes (SDK resolved)' : 'no'} · Run ready: {dotnetProject?.runReady === true ? 'yes (runtime resolved)' : 'no'} · Test execution requires the SDK and a declared test project.</p>
          <details><summary>SDK resolution notes</summary><p>global.json is read from the project directory upward inside this workspace. Supported rollForward values are documented; unsupported values are refused instead of overridden. Detected build/test tasks use --no-restore, so they never start an implicit NuGet restore.</p>{dotnetStatus?.sdkNotes.map((note) => <p key={note}>{note}</p>)}</details>
        </section>}
        <div className="development-project-actions">
          {model.kind === 'dotnet' && <>
            <button onClick={() => { void run(model, 'build') }} disabled={busy !== null || !dotnetBuildReady} title={dotnetBuildReady ? 'Build with no implicit restore' : dotnetProject?.sdkReason ?? 'Resolving the .NET SDK'}>Build</button>
            <button onClick={() => { void run(model, 'run') }} disabled={busy !== null || !dotnetRunReady} title={dotnetRunReady ? 'Run the built assembly' : 'The .NET runtime or build output is unavailable'}><Play size={11}/> Run</button>
            <button onClick={() => { void run(model, 'test') }} disabled={busy !== null || !dotnetTestReady} title={model.testProject === true ? 'Run dotnet test with no implicit restore' : 'This project has no declared test-project metadata'}>{'Test'}</button>
            <button onClick={() => { void run(model, 'clean') }} disabled={busy !== null || !dotnetBuildReady}>Clean</button>
            {restoreRequired && <button onClick={() => restorePackages(model)} disabled={busy !== null || !dotnetBuildReady} title="Restore explicitly; may contact configured NuGet sources">Restore packages…</button>}
          </>}
          {model.kind === 'cmake' && <><button onClick={() => { void run(model, 'configure') }} disabled={busy !== null}>Configure</button>{(['build', 'run', 'test', 'clean'] as const).map((action) => <button key={action} onClick={() => { void run(model, action) }} disabled={busy !== null}>{action === 'run' && <Play size={11}/>} {action.charAt(0).toUpperCase() + action.slice(1)}</button>)}<button onClick={() => { void run(model, 'rebuild') }} disabled={busy !== null}>Rebuild</button><button onClick={() => { void debug(model) }} disabled={busy !== null || readiness?.canLaunch !== true} title={readiness?.reason ?? 'Checking the selected target and adapter'}><Bug size={11}/>Build and Debug</button><button onClick={() => useCodeStore.getState().setBottomTab('tasks')}>View CMake output</button></>}
          <button onClick={() => useEnvironmentStore.getState().openEnvironment()}><Wrench size={11}/>Toolchains</button>
        </div>
      </details>
    })}
  </section>
}
