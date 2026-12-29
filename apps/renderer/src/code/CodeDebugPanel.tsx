import { ThreadInspector } from './ThreadInspector'
import { NativeSelect } from "../primitives/Select"
import type { DapSession, DapSessionState, FlutterProjectSummary, FlutterStatusData, NativeReadiness } from '@openassist/shared-contracts'
import { useEnvironmentStore } from '../environment/environmentStore'
import {
  CircleDot,
  CornerDownRight,
  CornerUpLeft,
  LoaderCircle,
  MessageSquareText,
  Pause,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  StepForward,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { debugErrorToSx } from './codeErrorModel'
import { breakpointCount, normalizePath } from './code-breakpoints'
import { useCodeStore } from './code-store'
import { useDebugStore } from './debug-store'
import { baseName } from './base-name'

type LocalizedText = Record<keyof typeof en, string>

const ACTIVE_STATES: readonly DapSessionState[] = ['starting', 'launching', 'running', 'stopped']

function stateLabel(state: DapSessionState, text: LocalizedText): string {
  switch (state) {
    case 'starting': return text.ideSessionStarting
    case 'launching': return text.ideLaunching
    case 'running': return text.ideResume
    case 'stopped': return text.ideSessionReady
    case 'exited': return text.ideSessionStopped
    case 'failed': return text.ideSessionFailed
    case 'disconnected': return text.ideDisconnect
  }
}

/** A frame source path is revealable only when it is inside the workspace (relative, non-empty). */
function workspaceRelative(sourcePath: string): string | null {
  const rel = normalizePath(sourcePath)
  if (rel.length === 0 || rel.startsWith('/') || /^[a-zA-Z]:/u.test(rel)) return null
  return rel
}

/**
 * CodeDebugPanel — the Debug view in the CODE section sidebar.
 *
 * Everything shown comes from a live adapter (RULE B): breakpoints, stack,
 * variables, console output and logpoint messages. Conditions and logpoints are
 * edited here and pushed to the RUNNING session, so the change reaches the real
 * debugger instead of only decorating the UI.
 */
export function CodeDebugPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const breakpoints = useDebugStore((s) => s.breakpoints)
  const sessions = useDebugStore((s) => s.sessions)
  const adapters = useDebugStore((s) => s.adapters)
  const launching = useDebugStore((s) => s.launching)
  const attaching = useDebugStore((s) => s.attaching)
  const busy = useDebugStore((s) => s.busy)
  const error = useDebugStore((s) => s.error)
  const selected = useDebugStore((s) => s.selectedBreakpoint)
  const watches = useDebugStore((s) => s.watches)
  const watchResults = useDebugStore((s) => s.watchResults)
  const consoleLines = useDebugStore((s) => s.consoleLines)
  const refresh = useDebugStore((s) => s.refresh)
  const launchDebug = useDebugStore((s) => s.launch)
  const launchConfigs = useDebugStore((s) => s.launchConfigs)
  const launchConfigLoading = useDebugStore((s) => s.launchConfigLoading)
  const launchConfigStarting = useDebugStore((s) => s.launchConfigStarting)
  const refreshLaunchConfigs = useDebugStore((s) => s.refreshLaunchConfigs)
  const launchFromConfig = useDebugStore((s) => s.launchFromConfig)
  const attachDebug = useDebugStore((s) => s.attach)
  const control = useDebugStore((s) => s.control)
  const selectFrame = useDebugStore((s) => s.selectFrame)
  const clearFileBreakpoints = useDebugStore((s) => s.clearFileBreakpoints)
  const selectBreakpoint = useDebugStore((s) => s.selectBreakpoint)
  const updateBreakpoint = useDebugStore((s) => s.updateBreakpoint)
  const addWatch = useDebugStore((s) => s.addWatch)
  const removeWatch = useDebugStore((s) => s.removeWatch)
  const evaluateConsole = useDebugStore((s) => s.evaluateConsole)
  const dotnetStatus = useDebugStore((s) => s.dotnetStatus)
  const dotnetLoading = useDebugStore((s) => s.dotnetLoading)
  const dotnetChecked = useDebugStore((s) => s.dotnetChecked)
  const dotnetLaunching = useDebugStore((s) => s.dotnetLaunching)
  const refreshDotnet = useDebugStore((s) => s.refreshDotnet)
  const launchDotnet = useDebugStore((s) => s.launchDotnet)
  const nativeStatus = useDebugStore((s) => s.nativeStatus)
  const nativeLoading = useDebugStore((s) => s.nativeLoading)
  const nativeChecked = useDebugStore((s) => s.nativeChecked)
  const nativeLaunching = useDebugStore((s) => s.nativeLaunching)
  const refreshNative = useDebugStore((s) => s.refreshNative)
  const launchNative = useDebugStore((s) => s.launchNative)
  const flutterLaunching = useDebugStore((s) => s.flutterLaunching)
  const launchFlutter = useDebugStore((s) => s.launchFlutter)
  const flutterCommand = useDebugStore((s) => s.flutterCommand)
  const dismissError = useDebugStore((s) => s.dismissError)
  // §31: the store keeps a locale-free op id + normalized cause; localize it here.
  const errorRecord = useMemo(() => (error === null ? null : debugErrorToSx(error, text)), [error, text])
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])

  const activeTab = useCodeStore((s) => s.activeTab)
  const requestReveal = useCodeStore((s) => s.requestReveal)

  const workspaceProfile = useCodeStore(state => state.profile)
  const projectDebugMode = workspaceProfile?.hasFlutter ? 'flutter' : workspaceProfile?.hasAndroid ? 'android' : workspaceProfile?.kinds.includes('java') ? 'jvm' : workspaceProfile?.hasDotnet ? 'dotnet' : workspaceProfile?.hasNative ? 'native' : 'launch'
  const [mode, setMode] = useState<'launch' | 'attach' | 'dotnet' | 'native' | 'flutter' | 'android' | 'jvm'>(projectDebugMode)
  useEffect(() => { setMode(projectDebugMode) }, [projectDebugMode])
  const [program, setProgram] = useState('')
  const [launchConfigName, setLaunchConfigName] = useState('')
  const [attachTarget, setAttachTarget] = useState('')
  const [stopOnEntry, setStopOnEntry] = useState(false)
  const [dotnetProject, setDotnetProject] = useState('')
  const [dotnetConfiguration, setDotnetConfiguration] = useState<'Debug' | 'Release'>('Debug')
  const [mixed,setMixed]=useState(false)
  const [mixedEngine,chooseMixed]=useState('jit')
  const aotEngine=mixedEngine==='aot'
  const [aotExe,chooseAotExe]=useState('')
  const useAot=mixed && aotEngine
  const suggestedAot=dotnetProject.replace(/([^/\\]+)\.csproj$/iu,'bin/SXCLAW-AOT/$1/$1.exe')
  const aotTarget=aotExe.trim() || suggestedAot
  useEffect(()=>chooseAotExe(''),[dotnetProject])
  const [argumentLines,setArgumentLines]=useState('')
  const dotnetArgs=argumentLines ? argumentLines.split(/\r?\n/u) : []
  const invalidArgs=dotnetArgs.length>64 || dotnetArgs.some(item=>item.length>500 || item.includes('\0'))
  const [dotnetBuild, setDotnetBuild] = useState(true)
  const [nativeKind, setNativeKind] = useState<'project' | 'executable'>('project')
  const [nativeProject, setNativeProject] = useState('')
  const [nativeExecutable, setNativeExecutable] = useState('')
  const [nativeTarget, setNativeTarget] = useState('')
  const [nativeBuild, setNativeBuild] = useState(true)
  const nativeRoot = useCodeStore((state) => state.workspace?.path ?? null)
  const [nativeReadiness, setNativeReadiness] = useState<NativeReadiness | null>(null)
  const [nativeReadinessNote, setNativeReadinessNote] = useState<string | null>(null)
  const [nativeRevision, setNativeRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    setNativeReadiness(null); setNativeReadinessNote(null)
    if (mode !== 'native' || nativeRoot === null) return
    const timer = setTimeout(() => {
      void window.desktopApi.env.nativeReadiness({ project: nativeKind === 'project' && nativeProject !== '.' ? nativeProject : '', ...(nativeKind === 'executable' && nativeExecutable.trim() ? { executable: nativeExecutable.trim() } : {}), ...(nativeTarget ? { target: nativeTarget } : {}) }).then((result) => {
        if (cancelled) return
        if (result.ok) setNativeReadiness(result.data); else setNativeReadinessNote(result.error.message)
      }).catch((error) => { if (!cancelled) setNativeReadinessNote(String(error)) })
    }, 200)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [mode, nativeRoot, nativeKind, nativeProject, nativeTarget, nativeExecutable, nativeStatus, nativeRevision])
  useEffect(() => window.desktopApi.codetasks.onEvent((event) => { if (event.type === 'run' && ['passed', 'failed', 'stopped'].includes(event.run.state)) setNativeRevision((value) => value + 1) }), [])
  useEffect(() => window.desktopApi.env.onEvent(() => setNativeRevision((value) => value + 1)), [])
  const [flutterStatus, setFlutterStatus] = useState<FlutterStatusData | null>(null)
  const [flutterProjects, setFlutterProjects] = useState<readonly FlutterProjectSummary[]>([])
  const [flutterProject, setFlutterProject] = useState('')
  const [flutterTarget, setFlutterTarget] = useState('')
  const [flutterDevice, setFlutterDevice] = useState('')
  const [flutterLoading, setFlutterLoading] = useState(false)
  const [flutterChecked, setFlutterChecked] = useState(false)
  const [flutterNote, setFlutterNote] = useState<string | null>(null)
  const [conditionDraft, setConditionDraft] = useState('')
  const [logDraft, setLogDraft] = useState('')
  const [watchDraft, setWatchDraft] = useState('')
  const [consoleDraft, setConsoleDraft] = useState('')
  /** Per-session selected frame (defaults to the top frame) for scope switching. */
  const [frameBySession, setFrameBySession] = useState<Record<string, number>>({})
  const frameFor = (session: DapSession): number =>
    session.stackFrames.find(frame => frame.id === frameBySession[session.id])?.id ?? session.stackFrames[0]?.id ?? 0

  const anyAdapter = adapters.some((server) => server.available)
  const bpFiles = Object.keys(breakpoints).sort((a, b) => a.localeCompare(b))
  const bpTotal = breakpointCount(breakpoints)
  const selectedEntry = selected === null
    ? null
    : (breakpoints[selected.path] ?? []).find((entry) => entry.line === selected.line) ?? null

  // Seed the editor when the user selects a different breakpoint.
  useEffect(() => {
    setConditionDraft(selectedEntry?.condition ?? '')
    setLogDraft(selectedEntry?.logMessage ?? '')
  }, [selected?.path, selected?.line, selectedEntry?.condition, selectedEntry?.logMessage])

  // `.vscode/launch.json` is read by MAIN; the config list is advisory, never invented.
  useEffect(() => {
    if (mode !== 'launch' || workspaceProfile?.hasAndroid || workspaceProfile?.kinds.includes('java') || launchConfigs !== null || launchConfigLoading) return
    void refreshLaunchConfigs()
  }, [mode, launchConfigs, launchConfigLoading, refreshLaunchConfigs])

  useEffect(() => {
    if (launchConfigName.length > 0) return
    const first = launchConfigs?.configs[0]
    if (first !== undefined) setLaunchConfigName(first.name)
  }, [launchConfigs, launchConfigName])

  // .NET readiness comes from REAL main-process probes the first time the mode is used.
  // `dotnetChecked` stops a failed probe from re-firing forever.
  useEffect(() => {
    if (mode !== 'dotnet' || dotnetChecked || dotnetLoading) return
    void refreshDotnet()
  }, [mode, dotnetChecked, dotnetLoading, refreshDotnet])

  // Preselect the only project so the common case is one click.
  useEffect(() => {
    if (dotnetProject.length > 0 || dotnetStatus === null) return
    if (dotnetStatus.projects.length === 1) setDotnetProject(dotnetStatus.projects[0]?.path ?? '')
  }, [dotnetStatus, dotnetProject])

  // Native readiness is probed once when the mode is first used.
  useEffect(() => {
    if (mode !== 'native' || nativeChecked || nativeLoading) return
    void refreshNative()
  }, [mode, nativeChecked, nativeLoading, refreshNative])

  useEffect(() => {
    if (mode !== 'native' || nativeProject.length > 0 || nativeStatus === null) return
    if (nativeStatus.projects.length === 1) {
      const only = nativeStatus.projects[0]
      setNativeProject(only === undefined ? '' : only.path === '' ? '.' : only.path)
    }
  }, [mode, nativeStatus, nativeProject])

  /**
   * Flutter readiness and projects are read from the real Flutter tool and the
   * workspace detector the first time the mode is used. The device list is
   * Flutter's own `devices --machine` output, so the exact serial used by
   * `flutter run -d` and the DAP adapter is the one shown here.
   */
  const loadFlutter = useCallback(async (): Promise<void> => {
    setFlutterLoading(true)
    setFlutterNote(null)
    try {
      const [status, models] = await Promise.all([
        window.desktopApi.codeandroid.flutterStatus(),
        window.desktopApi.env.developmentModels()
      ])
      if (!status.ok) {
        setFlutterStatus(null)
        setFlutterNote(status.error.message)
      } else {
        setFlutterStatus(status.data)
        if (!status.data.available) setFlutterNote(status.data.message)
        setFlutterDevice((current) => current.length > 0 && status.data.devices.some((device) => device.id === current && device.supported)
          ? current
          : status.data.devices.find((device) => device.supported)?.id ?? '')
      }
      if (models.ok) {
        const rows = models.data.flatMap((model) => model.flutterProject === undefined ? [] : [model.flutterProject])
        setFlutterProjects(rows)
        const first = rows.find((row) => row.kind === 'flutter-application') ?? rows[0]
        setFlutterProject((current) => current.length > 0 && rows.some((row) => (row.path || '.') === current) ? current : first === undefined ? '' : first.path || '.')
        setFlutterTarget((current) => current.length > 0 && rows.some((row) => row.entryCandidates.includes(current)) ? current : first?.entryCandidates[0] ?? '')
      }
    } catch (cause) {
      setFlutterNote(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setFlutterLoading(false)
      setFlutterChecked(true)
    }
  }, [])

  useEffect(() => {
    if (mode !== 'flutter' || flutterChecked || flutterLoading) return
    void loadFlutter()
  }, [mode, flutterChecked, flutterLoading, loadFlutter])

  const dotnetProjectStatus = dotnetStatus?.projects.find((project) => project.path === dotnetProject) ?? null
  const dotnetReady = dotnetStatus !== null && (mixed || dotnetStatus.adapterAvailable) &&
    (dotnetBuild ? dotnetProjectStatus?.buildReady === true : dotnetProjectStatus?.runReady === true)
  // The root project is represented by '.' in the select because '' means "none".
  const nativeProjectValue = nativeProject === '.' ? '' : nativeProject
  const nativeProjectEntry = nativeStatus?.projects.find((project) => project.path === nativeProjectValue) ?? null
  const nativeAdapter = nativeStatus?.adapters.find((adapter) => adapter.id === nativeStatus.recommendedAdapterId && adapter.dapSupported) ?? null
  const nativeConfigured = nativeProjectEntry?.configured === true
  const nativeTargetReady = nativeKind === 'executable'
    ? nativeExecutable.trim().length > 0
    : nativeProject.length > 0
  const logpointsUnsupported = mode === 'dotnet' || mode === 'native' || mode === 'flutter'

  // Follow execution: when the top stopped frame moves, open + reveal it.
  const lastRevealRef = useRef<string | null>(null)
  useEffect(() => {
    const stopped = sessions.find((session) => session.state === 'stopped')
    const frame = stopped?.stackFrames[0]
    if (stopped === undefined || frame === undefined || frame.sourcePath === null) return
    const rel = workspaceRelative(frame.sourcePath)
    if (rel === null) return
    const key = `${stopped.id}:${rel}:${frame.line}:${frame.column}`
    if (lastRevealRef.current === key) return
    lastRevealRef.current = key
    void requestReveal(rel, frame.line, frame.column)
  }, [sessions, requestReveal])

  const reveal = (sourcePath: string, line: number, column: number): void => {
    const rel = workspaceRelative(sourcePath)
    if (rel !== null) void requestReveal(rel, line, Math.max(1, column))
  }

  const launch = (): void => {
    const target = program.trim().length > 0 ? program : activeTab ?? ''
    void launchDebug(target, stopOnEntry)
  }

  const attach = (): void => {
    void attachDebug(attachTarget)
  }

  const primary = sessions.find((session) => session.state === 'stopped')
    ?? [...sessions].reverse().find((session) => ACTIVE_STATES.includes(session.state))
    ?? null

  return (
    <div className="code-debug-panel" data-active={sessions.length > 0 || undefined}>
      <div className="code-sidebar-header">
        <span className="code-sidebar-title">{text.codeDebug}</span>
        <div className="code-sidebar-header-actions">
          <button className="code-icon-button" onClick={() => { void refresh(); if (mode === 'dotnet') void refreshDotnet(); if (mode === 'native') void refreshNative(); if (mode === 'flutter') void loadFlutter() }} title={text.ideRefresh} aria-label={text.ideRefresh}>
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-error-card"
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={dismissError}
        />
      )}

      {!anyAdapter && <p className="panel-description code-debug-note">{text.ideAdapterNone}</p>}

      <div className="code-debug-mode" role="group" aria-label={text.codeDebugMode}>
        {workspaceProfile?.hasAndroid && <button type="button" className="code-text-button" data-active={mode === 'android'} onClick={() => setMode('android')}>Android</button>}
        {(!workspaceProfile?.projectCount || (workspaceProfile.kinds.includes('java') || workspaceProfile.hasAndroid)) && <button type="button" className="code-text-button" data-active={mode === 'jvm'} onClick={() => setMode('jvm')}>Java / Kotlin</button>}
        {(!workspaceProfile?.projectCount || !workspaceProfile.hasNative && !workspaceProfile.hasDotnet && !workspaceProfile.hasAndroid && !workspaceProfile.hasFlutter) && <button
          type="button"
          className="code-text-button"
          data-active={mode === 'launch'}
          onClick={() => setMode('launch')}
        >
          {text.codeDebugModeLaunch}
        </button>}
        {(!workspaceProfile?.projectCount || !workspaceProfile.hasNative && !workspaceProfile.hasDotnet && !workspaceProfile.hasAndroid && !workspaceProfile.hasFlutter) && <button
          type="button"
          className="code-text-button"
          data-active={mode === 'attach'}
          onClick={() => setMode('attach')}
        >
          {text.codeDebugModeAttach}
        </button>}
        {(!workspaceProfile?.projectCount || workspaceProfile.hasDotnet) && <button
          type="button"
          className="code-text-button"
          data-active={mode === 'dotnet'}
          onClick={() => setMode('dotnet')}
        >
          {text.codeDebugModeDotnet}
        </button>}
        {(!workspaceProfile?.projectCount || workspaceProfile.hasNative) && <button
          type="button"
          className="code-text-button"
          data-active={mode === 'native'}
          onClick={() => setMode('native')}
        >
          {text.codeDebugModeNative}
        </button>}
        {(!workspaceProfile?.projectCount || workspaceProfile.hasFlutter) && <button
          type="button"
          className="code-text-button"
          data-active={mode === 'flutter'}
          onClick={() => setMode('flutter')}
        >
          {text.codeDebugModeFlutter}
        </button>}
      </div>

      {mode === 'android' ? <section className="code-debug-launch"><p>Android debugging uses the selected device and an installed, verified debuggable APK. A VS Code launch.json is not required.</p><button type="button" className="code-primary-button" onClick={() => useCodeStore.getState().setSidebarTab('android')}>Choose Android app and device</button><p>Use “Debug installed app…” after build/install. The debugger below shows real JDI breakpoints, stack, locals and stepping.</p></section>
      : mode === 'jvm' ? <section className="code-debug-launch"><label className="section-label">Java source entry point<input className="code-inline-input" value={program} onChange={event => setProgram(event.target.value)} placeholder="src/Main.java" /></label><button type="button" className="code-primary-button" disabled={launching || !program.trim()} onClick={() => void launchDebug(program, false)}>Compile and debug Java</button><p>Uses the selected JDK with debug symbols and JDI. Kotlin/Android attach uses compiled project output, not a JavaScript debugger. Conditional breakpoints and evaluation are unavailable.</p></section>
      : mode === 'native' ? (
        <div className="code-debug-launch">
          <div
            className="code-debug-native-status"
            data-compiler={nativeStatus !== null && nativeStatus.compilers.length > 0}
            data-build={nativeStatus !== null && nativeStatus.buildSystems.length > 0}
            data-adapter={nativeAdapter !== null}
          >
            {nativeStatus === null ? (
              <span>{nativeLoading ? text.codeDebugNativeChecking : text.codeDebugNativeChecking}</span>
            ) : (
              <>
                <span>
                  {nativeStatus.compilers.length > 0
                    ? nativeStatus.compilers.map((compiler) => compiler.id).join(', ')
                    : text.codeDebugNativeNoCompilerShort}
                </span>
                <span>
                  {nativeStatus.buildSystems.length > 0
                    ? nativeStatus.buildSystems.map((system) => system.id).join(', ')
                    : text.codeDebugNativeNoBuildSystemShort}
                </span>
                <span>
                  {nativeAdapter === null
                    ? text.codeDebugNativeAdapterMissing
                    : `${nativeAdapter.label}${nativeAdapter.version === null ? '' : ` ${nativeAdapter.version}`}`}
                </span>
              </>
            )}
          </div>
          {nativeStatus !== null && nativeKind === 'project' && nativeStatus.compilers.length === 0 && (
            <p className="panel-description code-debug-note">{text.codeDebugNativeNoCompiler}</p>
          )}
          {nativeStatus !== null && nativeKind === 'project' && nativeBuild && !nativeStatus.buildSystems.some((system) => system.id === 'cmake') && (
            <p className="panel-description code-debug-note">{text.codeDebugNativeNoBuildSystem}</p>
          )}
          {nativeAdapter?.compatibilityNote !== undefined && <p className="panel-description code-debug-note">{nativeAdapter.compatibilityNote}</p>}
          {nativeStatus !== null && nativeAdapter === null && (
            <p className="panel-description code-debug-note">{text.codeDebugNativeAdapterMissingNote}</p>
          )}
          <label className="section-label" htmlFor="code-debug-native-kind">{text.codeDebugNativeKind}</label>
          <NativeSelect
            id="code-debug-native-kind"
            className="code-inline-input"
            value={nativeKind}
            onChange={(event) => setNativeKind(event.target.value === 'executable' ? 'executable' : 'project')}
            disabled={nativeLaunching}
          >
            <option value="project">{text.codeDebugNativeProject}</option>
            <option value="executable">{text.codeDebugNativeExecutable}</option>
          </NativeSelect>
          {nativeKind === 'project' ? (
            <>
              <label className="section-label" htmlFor="code-debug-native-project">{text.codeDebugNativeProject}</label>
              <NativeSelect
                id="code-debug-native-project"
                className="code-inline-input"
                value={nativeProject}
                onChange={(event) => { setNativeProject(event.target.value); setNativeTarget('') }}
                disabled={nativeLaunching}
              >
                <option value="">{text.codeDebugNativeChooseProject}</option>
                {(nativeStatus?.projects ?? []).map((project) => (
                  <option key={project.path === '' ? '.' : project.path} value={project.path === '' ? '.' : project.path}>
                    {project.path === '' ? '. (workspace root)' : project.path}{project.configured ? '' : ` — ${text.codeDebugNativeNotConfiguredShort}`}
                  </option>
                ))}
              </NativeSelect>
              {(nativeStatus?.projects.length ?? 0) === 0 && nativeStatus !== null && (
                <p className="panel-description code-debug-note">{text.codeDebugNativeNoProjects}</p>
              )}
              <label className="section-label" htmlFor="code-debug-native-target">{text.codeDebugNativeTarget}</label>
              <NativeSelect
                id="code-debug-native-target"
                className="code-inline-input"
                value={nativeTarget}
                onChange={(event) => setNativeTarget(event.target.value)}
                disabled={nativeLaunching}
              >
                <option value="">{text.codeDebugNativeAllTargets}</option>
                {(nativeProjectEntry?.targets ?? []).map((target) => (
                  <option key={target} value={target}>{target}</option>
                ))}
              </NativeSelect>
              <label className="toggle-row code-debug-toggle">
                <input type="checkbox" checked={nativeBuild} onChange={(event) => setNativeBuild(event.target.checked)} disabled={nativeLaunching} />
                <span>{text.codeDebugNativeBuildFirst}</span>
              </label>
              {nativeBuild && nativeProject.length > 0 && !nativeConfigured && (
                <p className="panel-description code-debug-note">{text.codeDebugNativeNotConfigured}</p>
              )}
            </>
          ) : (
            <>
              <label className="section-label" htmlFor="code-debug-native-executable">{text.codeDebugNativeExecutable}</label>
              <input
                id="code-debug-native-executable"
                className="code-inline-input"
                value={nativeExecutable}
                placeholder={text.codeDebugNativeExecutableHint}
                onChange={(event) => setNativeExecutable(event.target.value)}
                disabled={nativeLaunching}
              />
            </>
          )}
          <label className="toggle-row code-debug-toggle">
            <input type="checkbox" checked={stopOnEntry} onChange={(event) => setStopOnEntry(event.target.checked)} disabled={nativeLaunching} />
            <span>{text.ideStopOnEntry}</span>
          </label>
          <button
            id="code-debug-native-launch"
            className="code-primary-button"
            disabled={nativeLaunching || nativeReadiness?.canLaunch !== true || !nativeTargetReady}
            title={nativeReadiness?.reason ?? nativeReadinessNote ?? 'Checking native target and adapter'}
            onClick={() => void launchNative({
              project: nativeKind === 'project' ? (nativeProject === '.' ? '' : nativeProject) : null,
              executable: nativeKind === 'executable' ? nativeExecutable.trim() : null,
              target: nativeKind === 'project' && nativeTarget.length > 0 ? nativeTarget : null,
              build: nativeKind === 'project' ? nativeBuild : false,
              stopOnEntry
            })}
          >
            {nativeLaunching
              ? <><LoaderCircle size={13} className="spin" /> {text.codeDebugNativeLaunching}</>
              : <><Play size={13} /> {nativeKind === 'project' ? text.codeDebugNativeLaunch : text.codeDebugNativeLaunchExecutable}</>}
          </button>
          {nativeReadinessNote !== null && <p className="panel-description code-debug-note" role="status">{nativeReadinessNote}</p>}
          {nativeReadiness !== null && <div className="code-project-readiness" data-level={nativeReadiness.level}><strong>{nativeReadiness.level.replaceAll('-', ' ')}</strong><p>{nativeReadiness.reason}</p><p>{nativeReadiness.symbols === 'pdb' && nativeReadiness.symbolsMatch === true ? 'PDB identity matches. ' : ''}Native breakpoint, locals and stepping acceptance remains separate.</p><button className="code-text-button" onClick={() => useEnvironmentStore.getState().openEnvironment()}>Choose existing debugger</button></div>}
          <p className="panel-description code-debug-note">{text.codeDebugNativeNote}</p>
        </div>
      ) : mode === 'dotnet' ? (
        <div className="code-debug-launch">
          <div
            className="code-debug-dotnet-status"
            data-sdk={dotnetStatus !== null && dotnetStatus.sdkVersions.length > 0}
            data-adapter={dotnetStatus?.adapterAvailable === true}
          >
            {dotnetLoading && dotnetStatus === null
              ? <span>{text.codeDebugDotnetChecking}</span>
              : (
                <>
                  <span>
                    {dotnetStatus === null
                      ? text.codeDebugDotnetChecking
                      : dotnetStatus.sdkVersions.length > 0
                        ? `SDK ${dotnetStatus.sdkVersions[0]}`
                        : text.codeDebugDotnetNoSdkShort}
                  </span>
                  {dotnetStatus !== null && (
                    <span>
                      {dotnetStatus.adapterAvailable
                        ? text.codeDebugDotnetAdapterReady
                        : text.codeDebugDotnetAdapterMissing}
                    </span>
                  )}
                  {dotnetStatus !== null && dotnetStatus.runtimes[0] !== undefined && (
                    <span>{`Runtime ${dotnetStatus.runtimes[0].version}`}</span>
                  )}
                </>
              )}
          </div>
          {dotnetProjectStatus !== null && (
            <div className="code-debug-dotnet-project-status" data-sdk={dotnetProjectStatus.sdkState === 'sdk-ready'} data-adapter={dotnetStatus?.adapterAvailable === true}>
              <span>{dotnetProjectStatus.sdkState === 'sdk-ready' ? `SDK ${dotnetProjectStatus.selectedSdkVersion ?? '(resolved)'}` : dotnetProjectStatus.sdkState.replaceAll('-', ' ')}</span>
              {dotnetProjectStatus.selectedSdkVersion !== null && <span>{`Build ready · ${dotnetProjectStatus.selectedSdkVersion}`}</span>}
              {dotnetProjectStatus.globalJsonPath !== null && <span>{`global.json ${dotnetProjectStatus.globalJsonPath}${dotnetProjectStatus.requestedSdkVersion === null ? '' : ` → ${dotnetProjectStatus.requestedSdkVersion}`}`}</span>}
            </div>
          )}
          {dotnetProjectStatus !== null && <p className="panel-description code-debug-note">{dotnetProjectStatus.sdkReason}</p>}
          {!mixed && dotnetStatus !== null && !dotnetStatus.adapterAvailable && (
            <p className="panel-description code-debug-note">{dotnetStatus.adapterInstallHint}</p>
          )}
          {dotnetStatus !== null && dotnetStatus.sdkVersions.length === 0 && (
            <p className="panel-description code-debug-note">{text.codeDebugDotnetNoSdk}</p>
          )}
          <label className="section-label" htmlFor="code-debug-dotnet-project">{text.codeDebugDotnetProject}</label>
          <NativeSelect
            id="code-debug-dotnet-project"
            className="code-inline-input"
            value={dotnetProject}
            onChange={(event) => setDotnetProject(event.target.value)}
            disabled={dotnetLaunching}
          >
            <option value="">{text.codeDebugDotnetChooseProject}</option>
            {(dotnetStatus?.projects ?? []).map((project) => (
              <option key={project.path} value={project.path}>
                {project.path}{project.targetFrameworks.length > 0 ? ` (${project.targetFrameworks.join(', ')})` : ''}
              </option>
            ))}
          </NativeSelect>
          {(dotnetStatus?.projects.length ?? 0) === 0 && dotnetStatus !== null && (
            <p className="panel-description code-debug-note">{text.codeDebugDotnetNoProjects}</p>
          )}
          <label className="section-label" htmlFor="code-debug-dotnet-configuration">{text.codeDebugDotnetConfiguration}</label>
          <NativeSelect
            id="code-debug-dotnet-configuration"
            className="code-inline-input"
            value={dotnetConfiguration}
            onChange={(event) => setDotnetConfiguration(event.target.value === 'Release' ? 'Release' : 'Debug')}
            disabled={dotnetLaunching || (mixed && mixedEngine!=='jit')}
          >
            <option value="Debug">Debug</option>
            <option value="Release">Release</option>
          </NativeSelect>
          <label className="toggle-row code-debug-toggle">
            <input type="checkbox" checked={!useAot && dotnetBuild} onChange={(event) => setDotnetBuild(event.target.checked)} disabled={useAot || dotnetLaunching || nativeLaunching} />
            <span>{text.codeDebugDotnetBuildFirst}</span>
          </label>
          {navigator.platform.startsWith('Win') && <label className="toggle-row code-debug-toggle">
            <input type="checkbox" checked={mixed} disabled={dotnetLaunching} onChange={e=>{
              setMixed(e.target.checked)
              if(e.target.checked && mixedEngine!=='jit')setDotnetConfiguration('Debug')
            }}/>
            <span>Mixed C# + C++ debugging</span>
          </label>}
          {mixed && <label className="section-label">Mixed debugger
            <NativeSelect aria-label="Mixed debugger" value={mixedEngine} disabled={nativeLaunching||dotnetLaunching}
              onChange={e=>{
                chooseMixed(e.target.value)
                if(e.target.value!=='jit')setDotnetConfiguration('Debug')
              }}>
              <option value="jit">.NET JIT + C++ · LLDB</option>
              <option value="desktop">.NET + native · Visual Studio</option>
              <option value="aot">NativeAOT + C++ · LLDB</option>
            </NativeSelect>
          </label>}
          {useAot ? <>
            <p className="panel-description">Run Publish NativeAOT Debug in Tasks for a compatible console project. Keep the native DLL and PDBs beside the published EXE. Requires x64 build tools and lldb-dap. Republish after source changes.</p>
            <label className="section-label" htmlFor="aot-exe">Published executable</label>
            <input id="aot-exe" className="code-inline-input" placeholder={suggestedAot} value={aotExe}
              onChange={event=>chooseAotExe(event.target.value)} disabled={nativeLaunching}/>
          </> : mixed && mixedEngine==='jit' ? <p className="panel-description">Choose Debug or Release with matching portable PDBs. Set C# line breakpoints before launch. Conditions can compare a signed integer with a constant, e.g. count &gt;= 20. LLDB runs a temporary instrumented copy of your unsigned x64 app. Step into, over or out of synchronous C# methods. Step Over follows awaits across threads in C# async methods and streams with portable symbols, including supported optimized state machines. Some locals may be optimized away. Inspect up to eight async callers. Step Out targets the calling async flow for directly nested calls. Inspect captured numeric and Boolean values. Watches support integer arithmetic and comparisons. Step across the entry assembly and up to 64 unsigned project libraries with portable symbols on the same thread (4,096 probes per assembly). Requires lldb-dap and portable PDBs. Install the .NET 10 runtime for managed callers at native stops.</p> : mixed ? <p className="panel-description">Use line or conditional breakpoints in C# and C++. Watch locals, arguments and nested fields. Requires a .NET app host, symbols and Visual Studio 2022 or 2026 with both desktop workloads.</p> : (
          <label className="toggle-row code-debug-toggle">
            <input type="checkbox" checked={stopOnEntry} onChange={(event) => setStopOnEntry(event.target.checked)} disabled={dotnetLaunching} />
            <span>{text.ideStopOnEntry}</span>
          </label>
          )}
          <details className="sx-launch-args">
            <summary>Launch arguments{dotnetArgs.length ? ' · '+dotnetArgs.length : ''}</summary>
            <textarea aria-label="Launch arguments" rows={3} spellCheck={false}
              placeholder="One argument per line. Spaces stay together."
              disabled={dotnetLaunching} value={argumentLines} onChange={e=>setArgumentLines(e.target.value)} />
            {invalidArgs && <p role="alert">Use up to 64 arguments of at most 500 characters each.</p>}
          </details>
          <button
            className="code-primary-button"
            disabled={invalidArgs || dotnetLaunching || nativeLaunching || (useAot ? !/\.exe$/iu.test(aotTarget) : !dotnetReady || dotnetProject.length === 0)}
            onClick={() => useAot ? void launchNative({project:null,target:null,executable:aotTarget,adapterId:'lldb-dap',
              build:false,configuration:'Debug',args:dotnetArgs,stopOnEntry:false}) : void launchDotnet({
              project: dotnetProject,
              configuration: dotnetConfiguration,
              build: dotnetBuild,
              mixed, portableJit:mixed && mixedEngine==='jit', args:dotnetArgs, stopOnEntry:mixed ? false : stopOnEntry
            })}
          >
            {dotnetLaunching || nativeLaunching
              ? <><LoaderCircle size={13} className="spin" /> {text.codeDebugDotnetLaunching}</>
              : <><Play size={13} /> {useAot?'Debug published EXE':text.codeDebugDotnetLaunch}</>}
          </button>
          {!mixed && <p className="panel-description code-debug-note">{text.codeDebugDotnetNote}</p>}
        </div>
      ) : mode === 'flutter' ? (
        <div className="code-debug-launch">
          <p className="panel-description code-debug-note">{text.codeDebugFlutterNote}</p>
          <div
            className="code-debug-dotnet-status"
            data-sdk={flutterStatus?.available === true}
            data-adapter={flutterStatus?.available === true}
          >
            <span>
              {flutterStatus === null
                ? (flutterLoading ? text.codeDebugFlutterChecking : text.codeDebugFlutterChecking)
                : flutterStatus.available
                  ? `Flutter ${flutterStatus.version ?? ''}`.trim()
                  : text.codeDebugFlutterMissing}
            </span>
            <span>{flutterStatus === null ? '—' : `${flutterStatus.devices.length} ${text.codeDebugFlutterDevices}`}</span>
          </div>
          {flutterNote !== null && <p className="panel-description code-debug-note">{flutterNote}</p>}
          {flutterStatus !== null && flutterStatus.available && flutterProjects.length === 0 && (
            <p className="panel-description code-debug-note">{text.codeDebugFlutterNoProject}</p>
          )}
          <label className="section-label" htmlFor="code-debug-flutter-project">{text.codeDebugFlutterProject}</label>
          <NativeSelect
            id="code-debug-flutter-project"
            className="code-inline-input"
            value={flutterProject}
            onChange={(event) => setFlutterProject(event.target.value)}
            disabled={flutterLaunching}
          >
            <option value="">{text.codeDebugFlutterChooseProject}</option>
            {flutterProjects.map((project) => (
              <option key={project.path || '.'} value={project.path || '.'}>
                {project.name} · {project.path === '' ? 'workspace root' : project.path} · {project.kind.replace(/-/gu, ' ')}
              </option>
            ))}
          </NativeSelect>
          {(() => {
            const project = flutterProjects.find((entry) => (entry.path || '.') === flutterProject) ?? null
            const packageReady = project !== null && project.packageConfig.present && project.packageConfig.parsed && project.packageConfig.missingPackages.length === 0 && project.packageConfig.unavailableRoots === 0
            return <>
              <label className="section-label" htmlFor="code-debug-flutter-target">{text.codeDebugFlutterTarget}</label>
              <NativeSelect
                id="code-debug-flutter-target"
                className="code-inline-input"
                value={flutterTarget}
                onChange={(event) => setFlutterTarget(event.target.value)}
                disabled={flutterLaunching || project === null || project.entryCandidates.length === 0}
              >
                <option value="">{text.codeDebugFlutterTarget}</option>
                {(project?.entryCandidates ?? []).map((entry) => <option key={entry} value={entry}>{entry}</option>)}
              </NativeSelect>
              {project !== null && !packageReady && (
                <p className="panel-description code-debug-note" data-ready={false}>
                  Package configuration is missing or has unavailable roots. Resolve dependencies explicitly; SXCLAW will not start Pub.
                </p>
              )}
            </>
          })()}
          <label className="section-label" htmlFor="code-debug-flutter-device">{text.codeDebugFlutterDevice}</label>
          <NativeSelect
            id="code-debug-flutter-device"
            className="code-inline-input"
            value={flutterDevice}
            onChange={(event) => setFlutterDevice(event.target.value)}
            disabled={flutterLaunching}
          >
            <option value="">{text.codeDebugFlutterChooseDevice}</option>
            {(flutterStatus?.devices ?? []).filter((device) => device.supported).map((device) => (
              <option key={device.id} value={device.id}>
                {device.name} ({device.id}){device.emulator ? ' · emulator' : ' · physical'}
              </option>
            ))}
          </NativeSelect>
          {flutterStatus !== null && flutterStatus.available && flutterStatus.devices.length === 0 && (
            <p className="panel-description code-debug-note">{text.codeDebugFlutterNoDevices}</p>
          )}
          <button
            className="code-primary-button"
            disabled={(() => {
              const project = flutterProjects.find((entry) => (entry.path || '.') === flutterProject) ?? null
              const packageReady = project !== null && project.kind === 'flutter-application' && project.packageConfig.present && project.packageConfig.parsed
                && project.packageConfig.missingPackages.length === 0 && project.packageConfig.unavailableRoots === 0
              return flutterLaunching || flutterStatus?.available !== true || !packageReady
                || !project?.entryCandidates.includes(flutterTarget) || flutterDevice.length === 0
            })()}
            onClick={() => void launchFlutter({
              project: flutterProject === '.' ? '' : flutterProject,
              target: flutterTarget.trim(),
              deviceId: flutterDevice,
              // The official adapter always starts paused; it does not document a
              // stopOnEntry launch field, so no toggle is offered rather than one
              // that would silently do nothing.
              stopOnEntry: false
            })}
          >
            {flutterLaunching
              ? <><LoaderCircle size={13} className="spin" /> {text.codeDebugFlutterLaunching}</>
              : <><Play size={13} /> {text.codeDebugFlutterLaunch}</>}
          </button>
          <p className="panel-description code-debug-note">{text.codeDebugFlutterUnverified}</p>
        </div>
      ) : mode === 'launch' ? (
        <div className="code-debug-launch">
          {(launchConfigs?.configs.length ?? 0) > 0 && (
            <div className="code-debug-launch-config">
              <label className="section-label" htmlFor="code-debug-launch-config">{text.codeDebugLaunchJson}</label>
              <NativeSelect
                id="code-debug-launch-config"
                className="code-inline-input"
                value={launchConfigName}
                onChange={(event) => setLaunchConfigName(event.target.value)}
                disabled={launchConfigStarting !== null}
              >
                {(launchConfigs?.configs ?? []).map((config) => (
                  <option key={config.name} value={config.name}>
                    {config.name}
                    {config.request === 'attach' ? ' · attach' : ''}
                    {config.detail ? ` · ${config.detail}` : ''}
                    {config.preLaunchTask === null ? '' : ` · preLaunch: ${config.preLaunchTask}`}
                  </option>
                ))}
              </NativeSelect>
              <button
                type="button"
                className="code-primary-button"
                disabled={launchConfigStarting !== null || launchConfigName.length === 0}
                onClick={() => void launchFromConfig(launchConfigName)}
              >
                {launchConfigStarting !== null
                  ? <><LoaderCircle size={13} className="spin" /> {text.codeDebugLaunchJsonStarting}</>
                  : <><Play size={13} /> {text.codeDebugLaunchJsonRun}</>}
              </button>
              {launchConfigs !== null && launchConfigs.skipped.length > 0 && (
                <div className="code-debug-launch-skipped" role="status">
                  {launchConfigs.skipped.map((entry) => <p key={entry.name}>{entry.name}: {entry.reason}</p>)}
                </div>
              )}
            </div>
          )}
          <label className="section-label" htmlFor="code-debug-program">{text.ideProgram}</label>
          <input
            id="code-debug-program"
            className="code-inline-input"
            value={program}
            placeholder={activeTab ?? text.ideProgramHint}
            onChange={(event) => setProgram(event.target.value)}
            disabled={launching}
          />
          {activeTab !== null && (
            <button className="code-text-button code-debug-usefile" onClick={() => setProgram(activeTab)} disabled={launching}>
              {text.codeDebugUseActiveFile}
            </button>
          )}
          <label className="toggle-row code-debug-toggle">
            <input type="checkbox" checked={stopOnEntry} onChange={(event) => setStopOnEntry(event.target.checked)} disabled={launching} />
            <span>{text.ideStopOnEntry}</span>
          </label>
          <button className="code-primary-button" onClick={launch} disabled={launching || (program.trim().length === 0 && activeTab === null)}>
            {launching ? <><LoaderCircle size={13} className="spin" /> {text.ideLaunching}</> : <><Play size={13} /> {text.ideLaunch}</>}
          </button>
        </div>
      ) : (
        <div className="code-debug-launch">
          <label className="section-label" htmlFor="code-debug-attach">{text.codeDebugAttachTarget}</label>
          <input
            id="code-debug-attach"
            className="code-inline-input"
            value={attachTarget}
            placeholder={text.codeDebugAttachHint}
            onChange={(event) => setAttachTarget(event.target.value)}
            disabled={attaching}
          />
          <p className="panel-description code-debug-note">{text.codeDebugAttachNote}</p>
          <button className="code-primary-button" onClick={attach} disabled={attaching || attachTarget.trim().length === 0}>
            {attaching ? <><LoaderCircle size={13} className="spin" /> {text.codeDebugAttaching}</> : <><Plug size={13} /> {text.codeDebugAttach}</>}
          </button>
        </div>
      )}

      <div className="code-debug-breakpoints">
        <span className="section-label">{text.ideBreakpoints}{bpTotal > 0 ? ` (${bpTotal})` : ''}</span>
        {bpFiles.length === 0
          ? <p className="panel-description code-debug-note">{text.codeDebugNoBreakpoints}</p>
          : bpFiles.map((path) => (
            <div key={path} className="code-debug-bpfile">
              <div className="code-debug-bpfile-head">
                <span className="code-debug-bpfile-name" title={path}>{baseName(path)}</span>
                <button
                  className="code-icon-button"
                  onClick={() => clearFileBreakpoints(path)}
                  title={text.codeDebugClearBreakpoints}
                  aria-label={text.codeDebugClearBreakpoints}
                >
                  <Trash2 size={12} />
                </button>
              </div>
              {(breakpoints[path] ?? []).map((entry) => (
                <div key={entry.line} className="code-debug-bp-item">
                  <button
                    className="code-debug-bp-row"
                    data-selected={selected?.path === path && selected.line === entry.line}
                    onClick={() => { selectBreakpoint(path, entry.line); reveal(path, entry.line, 1) }}
                    title={`${path}:${entry.line}`}
                  >
                    <CircleDot size={11} className="code-debug-bp-dot" />
                    <span>{text.ideLine} {entry.line}</span>
                    {entry.condition !== null && <span className="code-debug-bp-badge" title={entry.condition}>{text.codeDebugConditionBadge}</span>}
                    {entry.logMessage !== null && <span className="code-debug-bp-badge code-debug-bp-log" title={entry.logMessage}>{text.codeDebugLogpointBadge}</span>}
                  </button>
                </div>
              ))}
            </div>
          ))}
        {selected !== null && selectedEntry !== null && (
          <div className="code-debug-bp-editor">
            <span className="section-label">{baseName(selected.path)}:{selected.line}</span>
            <label className="section-label" htmlFor="code-debug-condition">{text.codeDebugCondition}</label>
            <input
              id="code-debug-condition"
              className="code-inline-input"
              value={conditionDraft}
              placeholder={text.codeDebugConditionHint}
              onChange={(event) => setConditionDraft(event.target.value)}
            />
            <label className="section-label" htmlFor="code-debug-logpoint">{text.codeDebugLogpoint}</label>
            <input
              id="code-debug-logpoint"
              className="code-inline-input"
              value={logDraft}
              placeholder={logpointsUnsupported ? text.codeDebugLogpointUnsupported : text.codeDebugLogpointHint}
              onChange={(event) => setLogDraft(event.target.value)}
              disabled={logpointsUnsupported}
            />
            {logpointsUnsupported && <p className="panel-description code-debug-note">{text.codeDebugLogpointUnsupported}</p>}
            <div className="code-debug-bp-editor-actions">
              <button
                className="code-primary-button"
                onClick={() => { void updateBreakpoint(selected.path, selected.line, { condition: conditionDraft, logMessage: logDraft }) }}
              >
                {text.codeDebugApplyBreakpoint}
              </button>
              <button
                className="code-secondary-button"
                onClick={() => {
                  setConditionDraft('')
                  setLogDraft('')
                  void updateBreakpoint(selected.path, selected.line, { condition: null, logMessage: null })
                }}
              >
                {text.codeDebugClearDetails}
              </button>
            </div>
          </div>
        )}
      </div>

      {sessions.length === 0 && <p className="panel-description code-debug-note">{text.codeDebugNoSessions}</p>}

      {sessions.map((session) => {
        const active = ACTIVE_STATES.includes(session.state)
        const threadId = session.lastStop?.threadId ?? session.threads[0]?.id ?? null
        const canStep = active && threadId !== null && session.state !== 'running'
        const title = session.program === null ? session.endpoint ?? session.adapterId : baseName(session.program)
        return (
          <div key={session.id} className="code-debug-session" data-attached={session.attached} data-state={session.state}>
            <div className="code-debug-session-head">
              <span className="code-debug-session-name" title={session.program ?? session.endpoint ?? session.adapterId}>{title}</span>
              <span className="status-badge" data-online={session.state === 'stopped' || session.state === 'running'}><i />{stateLabel(session.state, text)}</span>
              {session.attached && <span className="code-debug-attached-chip">{text.codeDebugAttached}</span>}
            </div>
            <span className="code-debug-capabilities" data-conditional={session.capabilities.conditionalBreakpoints} data-logpoints={session.capabilities.logpoints} data-attach={session.capabilities.attach} data-restart={session.capabilities.restart} data-sourcemaps={session.capabilities.sourceMaps}>
              {[
                session.capabilities.conditionalBreakpoints ? text.codeDebugCapConditional : null,
                session.capabilities.logpoints ? text.codeDebugCapLogpoints : null,
                session.capabilities.sourceMaps ? null : text.codeDebugCapNoSourceMaps
              ].filter((label): label is string => label !== null).join(' · ')}
            </span>
            {session.endpoint !== null && <p className="panel-description code-debug-note">{text.codeDebugEndpoint}: {session.endpoint}</p>}
            {session.error !== null && <div className="inline-error">{session.error}</div>}
            {session.exitCode !== undefined && <div role="status" className={session.exitCode ? 'inline-error' : 'panel-description'}>
              Process exited with code {session.exitCode}.{session.exitCode !== 0 && ' Check stderr in the Debug Console and set a breakpoint at the failing line.'}
            </div>}

            <div className="code-debug-controls">
              <button className="code-icon-button" onClick={() => void control(session, 'continue')} disabled={busy !== null || !canStep} title={text.ideResume} aria-label={text.ideResume}><Play size={13} /></button>
              <button className="code-icon-button" onClick={() => void control(session, 'pause')} disabled={busy !== null || session.state !== 'running'} title={text.idePause} aria-label={text.idePause}><Pause size={13} /></button>
              <button className="code-icon-button" onClick={() => void control(session, 'step-over')} disabled={busy !== null || !canStep} title={text.ideStepOver} aria-label={text.ideStepOver}><StepForward size={13} /></button>
              <button className="code-icon-button" onClick={() => void control(session, 'step-in')} disabled={busy !== null || !canStep} title={text.ideStepInto} aria-label={text.ideStepInto}><CornerDownRight size={13} /></button>
              <button className="code-icon-button" onClick={() => void control(session, 'step-out')} disabled={busy !== null || !canStep} title={text.ideStepOut} aria-label={text.ideStepOut}><CornerUpLeft size={13} /></button>
              {session.adapterId !== 'flutter' && (
                <button className="code-icon-button" onClick={() => void control(session, 'restart')} disabled={busy !== null || !session.capabilities.restart} title={text.codeDebugRestart} aria-label={text.codeDebugRestart}><RotateCcw size={13} /></button>
              )}
              {session.adapterId === 'flutter' && (
                <>
                  <button
                    className="code-icon-button"
                    onClick={() => void flutterCommand(session, 'hotReload')}
                    disabled={busy !== null || !active}
                    title={text.codeDebugFlutterHotReload}
                    aria-label={text.codeDebugFlutterHotReload}
                  ><RefreshCw size={13} /></button>
                  <button
                    className="code-icon-button"
                    onClick={() => void flutterCommand(session, 'hotRestart')}
                    disabled={busy !== null || !active}
                    title={text.codeDebugFlutterHotRestart}
                    aria-label={text.codeDebugFlutterHotRestart}
                  ><RotateCcw size={13} /></button>
                </>
              )}
              <button className="code-icon-button" onClick={() => void control(session, 'disconnect')} disabled={busy !== null} title={text.ideDisconnect} aria-label={text.ideDisconnect}><Plug size={13} /></button>
            </div>

            {session.lastStop !== null && <p className="panel-description code-debug-note">{text.ideLastStop}: {session.lastStop.reason}{session.lastStop.threadId === null ? '' : ` · thread ${session.lastStop.threadId}`}</p>}

            <ThreadInspector session={session} frameId={frameFor(session)} onSelect={() => setFrameBySession(previous => {
              const next = {...previous}
              delete next[session.id]
              return next
            })}/>
            <span className="section-label">{text.ideStack}</span>
            {session.stackFrames.length === 0
              ? <p className="panel-description code-debug-note">{text.ideNoFrames}</p>
              : <div className="code-debug-list">
                {session.stackFrames.map((frame) => (
                  <button key={frame.id} className="code-debug-frame" onClick={() => { setFrameBySession((previous) => ({ ...previous, [session.id]: frame.id })); void selectFrame(session, frame.id); if (frame.sourcePath !== null) reveal(frame.sourcePath, frame.line, frame.column) }} disabled={busy !== null} title={`${frame.sourcePath ?? 'unknown'}:${frame.line}`}>
                    <span className="code-debug-frame-name">{frame.name}</span>
                    <span className="code-debug-frame-loc">{baseName(frame.sourcePath ?? 'unknown')}:{frame.line}</span>
                  </button>
                ))}
              </div>}

            <span className="section-label">{text.ideVariables}</span>
            {session.scopes.length > 1 && (
              <div className="code-debug-scopes" role="group" aria-label={text.ideVariables}>
                {session.scopes.map((scope) => (
                  <button
                    key={scope.variablesReference}
                    type="button"
                    className="code-text-button code-debug-scope"
                    onClick={() => void selectFrame(session, frameFor(session), scope.variablesReference)}
                    disabled={busy !== null}
                  >
                    {scope.name}
                  </button>
                ))}
              </div>
            )}
            {session.variables.length === 0
              ? <p className="panel-description code-debug-note">{text.ideNoVariables}</p>
              : <div className="code-debug-list">
                {session.variables.map((variable, index) => (
                  <div key={`${variable.name}:${index}`} className="code-debug-var">
                    <span className="code-debug-var-name">{variable.name}</span>
                    <span className="code-debug-var-value">{variable.value}</span>
                  </div>
                ))}
              </div>}

            <span className="section-label">{text.codeDebugOutput}</span>
            {session.output.length === 0
              ? <p className="panel-description code-debug-note">{text.codeDebugNoOutput}</p>
              : <div className="code-debug-output">
                {session.output.map((entry, index) => (
                  <div key={`${entry.category}:${index}`} className="code-debug-output-line" data-category={entry.category}>{entry.text}</div>
                ))}
              </div>}
          </div>
        )
      })}

      {sessions.length > 0 && (
        <div className="code-debug-console">
          <span className="section-label">{text.codeDebugConsole}</span>
          <div className="code-debug-console-list">
            {consoleLines.map((entry, index) => (
              <div key={`${entry.kind}:${index}`} className="code-debug-console-line" data-kind={entry.kind}>{entry.kind === 'input' ? `> ${entry.text}` : entry.text}</div>
            ))}
          </div>
          <div className="code-debug-console-input">
            <input
              id="code-debug-evaluate"
              className="code-inline-input"
              value={consoleDraft}
              placeholder={text.codeDebugConsoleHint}
              onChange={(event) => setConsoleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || consoleDraft.trim().length === 0) return
                const expression = consoleDraft
                setConsoleDraft('')
                void evaluateConsole(expression)
              }}
            />
            <button
              className="code-secondary-button"
              disabled={primary === null || consoleDraft.trim().length === 0}
              onClick={() => {
                const expression = consoleDraft
                setConsoleDraft('')
                void evaluateConsole(expression)
              }}
            >
              {text.codeDebugEvaluate}
            </button>
          </div>
        </div>
      )}

      <div className="code-debug-watches">
        <span className="section-label">{text.codeDebugWatches}{watches.length > 0 ? ` (${watches.length})` : ''}</span>
        <div className="code-debug-watch-input">
          <input
            id="code-debug-watch"
            className="code-inline-input"
            value={watchDraft}
            placeholder={text.codeDebugWatchHint}
            onChange={(event) => setWatchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || watchDraft.trim().length === 0) return
              addWatch(watchDraft)
              setWatchDraft('')
            }}
          />
          <button
            className="code-icon-button"
            title={text.codeDebugAddWatch}
            aria-label={text.codeDebugAddWatch}
            disabled={watchDraft.trim().length === 0}
            onClick={() => { addWatch(watchDraft); setWatchDraft('') }}
          >
            <Plus size={13} />
          </button>
        </div>
        {watches.length === 0
          ? <p className="panel-description code-debug-note">{text.codeDebugNoWatches}</p>
          : <div className="code-debug-list">
            {watches.map((expression) => {
              const result = watchResults.find((candidate) => candidate.expression === expression)
              return (
                <div key={expression} className="code-debug-var code-debug-watch">
                  <span className="code-debug-var-name">{expression}</span>
                  <span className="code-debug-var-value" data-error={result?.error != null}>
                    {result?.error ?? result?.value ?? '—'}
                  </span>
                  <button className="code-icon-button" title={text.codeDebugRemoveWatch} aria-label={text.codeDebugRemoveWatch} onClick={() => removeWatch(expression)}>
                    <X size={12} />
                  </button>
                </div>
              )
            })}
          </div>}
      </div>

      <div className="code-debug-hints">
        <MessageSquareText size={12} />
        <span>{logpointsUnsupported ? text.codeDebugLogpointUnsupported : text.codeDebugLogpointHint}</span>
      </div>
    </div>
  )
}
