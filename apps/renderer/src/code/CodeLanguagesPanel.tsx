/**
 * Languages & Toolchains sidebar (master prompt phase 1).
 *
 * Two honest halves:
 *  1. What SXCLAW detected in the workspace and the probe-backed state of the
 *     toolchains those projects need.
 *  2. The SIGNED-CATALOG listing (the SDK & Toolchain Manager): entries with real
 *     metadata (size, platforms, verification, license), installed/system/available
 *     status computed from probed toolchains, an in-flight indicator from real install
 *     jobs, and an Install action that rides the existing consent + verified pipeline.
 * No catalog configured → no install buttons, and the card says so.
 */

import { OPEN_PROJECT_SETUP_EVENT } from './WorkspaceTrustFlow'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Download, FolderTree, Loader2, RefreshCw, ShieldCheck, Wrench } from 'lucide-react'
import type {
  AndroidToolchainStatus,
  CodeProjectDescriptor,
  CodeProjectGraph,
  DapDotnetStatus,
  DapNativeStatus,
  FlutterStatusData,
  IdeServer
} from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { formatBytes } from '../components/format-bytes'
import { healthLabel, toolName } from '../environment/environmentModel'
import { useEnvironmentStore } from '../environment/environmentStore'
import { useCodeStore } from './code-store'
import { KIND_LABEL, toolStatuses } from './language-tool'
import { languageCapabilities } from './language-capabilities'
import { DevelopmentProjectsPanel } from './DevelopmentProjectsPanel'
import { languageReadiness, type ReadinessState } from './toolchain-readiness'
import { entryInstalling, sdkEntryStatuses, type SdkEntryState, type SdkEntryStatus } from './sdk-catalog'

type LocalizedText = Record<keyof typeof en, string>

const CAPABILITY_KEY = {
  build: 'codeLanguagesCapBuild',
  run: 'codeLanguagesCapRun',
  test: 'codeLanguagesCapTest',
  debug: 'codeLanguagesCapDebug'
} as const

const CAP_KEY = {
  build: 'capBuild',
  run: 'capRun',
  test: 'capTest',
  debug: 'capDebug'
} as const

const CAP_STATE_KEY = {
  ready: 'capStateReady',
  'needs-toolchain': 'capStateNeedsToolchain',
  'needs-server': 'capStateNeedsServer',
  'not-supported': 'capStateNotSupported'
} as const

const READINESS_KEY: Record<ReadinessState, keyof typeof en> = {
  ready: 'codeReadinessReady',
  partial: 'codeReadinessPartial',
  missing: 'codeReadinessMissing',
  blocked: 'codeReadinessBlocked'
}

const FEATURE_KEY = {
  build: 'codeLanguagesCapBuild',
  run: 'codeLanguagesCapRun',
  test: 'codeLanguagesCapTest',
  debug: 'codeLanguagesCapDebug',
  lsp: 'capLsp'
} as const

const STATE_KEY: Record<SdkEntryState, keyof typeof en> = {
  installed: 'codeSdkInstalled',
  system: 'codeSdkSystem',
  available: 'codeSdkAvailable',
  'manual-only': 'codeSdkManual',
  unsupported: 'codeSdkUnsupported'
}

export function CodeLanguagesPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const workspace = useCodeStore((state) => state.workspace)
  const toolchains = useEnvironmentStore((state) => state.snapshot?.toolchains)
  const environmentReady = toolchains !== undefined
  const envRefreshFor = useRef<string | null>(null)
  const refreshEnv = useEnvironmentStore((state) => state.refresh)
  const envBusy = useEnvironmentStore((state) => state.busy)
  const catalog = useEnvironmentStore((state) => state.catalog)
  const catalogBusy = useEnvironmentStore((state) => state.catalogBusy)
  const loadCatalogStatus = useEnvironmentStore((state) => state.loadCatalogStatus)
  const installToolchain = useEnvironmentStore((state) => state.installToolchain)
  const [projects, setProjects] = useState<readonly CodeProjectDescriptor[] | null>(null)
  const [languages, setLanguages] = useState<readonly string[]>([])
  const [graph, setGraph] = useState<CodeProjectGraph | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [servers, setServers] = useState<readonly IdeServer[]>([])
  const [dotnet, setDotnet] = useState<DapDotnetStatus | null>(null)
  const [native, setNative] = useState<DapNativeStatus | null>(null)
  const [android, setAndroid] = useState<{ environment: AndroidToolchainStatus } | null>(null)
  const [flutter, setFlutter] = useState<FlutterStatusData | null>(null)
  const [readinessLoading, setReadinessLoading] = useState(false)
  const [selectedNativeVersion, setSelectedNativeVersion] = useState<string | null>(null)
  const openEnvironment = useEnvironmentStore((state) => state.openEnvironment)
  const detectionGeneration = useRef(0)

  const detect = useCallback(async (): Promise<void> => {
    const generation = ++detectionGeneration.current
    const root = useCodeStore.getState().workspace?.path
    const current = (): boolean => generation === detectionGeneration.current && root === useCodeStore.getState().workspace?.path
    setLoading(true)
    try {
      const result = await window.desktopApi.codefs.detectProjects()
      if (!current()) return
      if (result.ok) {
        setProjects(result.data.projects)
        setLanguages(result.data.languages)
        setGraph(result.data.graph)
        setError(null)
      } else {
        setError(result.error.message)
      }
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      if (current()) setLoading(false)
    }
  }, [])

  // Setup completion refreshes project facts and the same composed environment.
  useEffect(() => {
    const changed = (): void => {
      envRefreshFor.current = null
      void detect()
      void refreshEnv()
    }
    window.addEventListener('openassist:project-setup-changed', changed)
    return () => window.removeEventListener('openassist:project-setup-changed', changed)
  }, [detect, refreshEnv])

  // Re-detect when the workspace changes; detection reads manifests only.
  useEffect(() => {
    setProjects(null)
    setLanguages([])
    setGraph(null)
    setError(null)
    if (workspace === null) {
      ++detectionGeneration.current
      setLoading(false)
      setProjects([])
      setLanguages([])
      setGraph(null)
      return
    }
    void detect()
    return () => { ++detectionGeneration.current }
  }, [workspace?.path, detect])

  // Readiness uses the real probes for the kinds actually present. A status call
  // that fails leaves its facts null, which the model reports as missing — never
  // as ready.
  useEffect(() => {
    if (workspace === null || projects === null) {
      setReadinessLoading(false)
      setServers([])
      setDotnet(null)
      setNative(null)
      setAndroid(null)
      setFlutter(null)
      return
    }
    const kinds = new Set(projects.map((project) => project.kind))
    let cancelled = false
    const load = async (): Promise<void> => {
      setReadinessLoading(true)
      setServers([])
      setDotnet(null)
      setNative(null)
      setAndroid(null)
      setFlutter(null)
      try {
        const serverResult = await window.desktopApi.ide.probeServers()
        if (!cancelled && serverResult.ok) setServers(serverResult.data.servers)
        if (kinds.has('csharp')) {
          const result = await window.desktopApi.dap.dotnetStatus()
          if (!cancelled && result.ok) setDotnet(result.data)
        } else if (!cancelled) setDotnet(null)
        if (kinds.has('c') || kinds.has('cpp')) {
          const result = await window.desktopApi.dap.nativeStatus()
          if (!cancelled && result.ok) setNative(result.data)
        } else if (!cancelled) setNative(null)
        if (kinds.has('android') || kinds.has('flutter')) {
          const result = await window.desktopApi.codeandroid.status()
          if (!cancelled && result.ok) setAndroid({ environment: result.data.environment })
          if (kinds.has('flutter')) {
            const flutterResult = await window.desktopApi.codeandroid.flutterStatus()
            if (!cancelled && flutterResult.ok) setFlutter(flutterResult.data)
          } else if (!cancelled) setFlutter(null)
        } else if (!cancelled) {
          setAndroid(null)
          setFlutter(null)
        }
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        if (!cancelled) setReadinessLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [projects, workspace?.path])

  // The catalog status is read once for the manager section (a status read).
  useEffect(() => {
    if (useEnvironmentStore.getState().catalog === null) void loadCatalogStatus()
  }, [loadCatalogStatus])

  useEffect(() => {
    let cancelled = false
    setSelectedNativeVersion(null)
    if ((projects ?? []).some((project) => project.kind === 'c' || project.kind === 'cpp')) {
      void window.desktopApi.env.toolchainSelections().then((result) => {
        if (cancelled || !result.ok) return
        const selected = result.data.entries.find((entry) => ['msvc', 'clang', 'gcc'].includes(entry.role) && entry.selection?.state === 'validated')?.selection
        setSelectedNativeVersion(selected?.version ?? null)
      }).catch(() => undefined)
    }
    return () => { cancelled = true }
  }, [projects, workspace?.path])
  const statuses = toolStatuses(toolchains ?? [], projects ?? []).map((status) => status.tool === 'c-compiler' && selectedNativeVersion !== null ? { ...status, health: 'healthy' as const, healthy: true, version: selectedNativeVersion } : status)
  const unhealthy = statuses.filter((status) => !status.healthy)
  // The app may not have probed the environment before the Languages panel is
  // opened. Probe once for this workspace when a required tool is absent; the
  // readiness card must not report "missing" from an unrun probe.
  useEffect(() => {
    if (workspace === null || projects === null) return
    const requiredMissing = toolStatuses(toolchains ?? [], projects).some((status) => status.health === 'missing')
    if ((!environmentReady || requiredMissing) && envRefreshFor.current !== workspace.path) {
      envRefreshFor.current = workspace.path
      void refreshEnv()
    }
  }, [workspace?.path, projects, environmentReady, toolchains, refreshEnv])

  const readinessInputs = {
    toolchains: toolchains ?? [],
    servers,
    android,
    flutter,
    dotnet,
    native
  }
  const readiness = [...new Set((projects ?? []).map((project) => project.kind))]
    .map((kind) => languageReadiness(kind, readinessInputs))
  const sdkEntriesAll: readonly SdkEntryStatus[] =
    catalog?.platform === undefined || catalog.platform === null
      ? []
      : sdkEntryStatuses(catalog.active, toolchains ?? [], catalog.platform)
  // Project scope: the SDK manager lists the runtimes THIS workspace needs. An
  // entry whose runtime the detected projects never use would be an offer to
  // install something useless here, so it stays out of the list (it is still in
  // Environment › Languages › "Show all languages" for deliberate installs).
  const projectTools = new Set(statuses.map((status) => status.tool))
  const sdkEntries: readonly SdkEntryStatus[] = sdkEntriesAll.filter((entry) => entry.tool !== null && projectTools.has(entry.tool))
  const jobs = catalog?.jobs ?? []

  const recheck = async (): Promise<void> => {
    await refreshEnv()
    await loadCatalogStatus()
    await detect()
  }

  const install = async (_status: SdkEntryStatus): Promise<void> => {
    // A catalog row is not a project/window/user-bound approval.
    window.dispatchEvent(new Event(OPEN_PROJECT_SETUP_EVENT))
  }

  return (
    <div className="code-languages">
      <header className="code-languages-header">
        <div>
          <small>{text.codeLanguages}</small>
          <h2>
            <FolderTree size={14} aria-hidden="true" /> {text.codeLanguagesDetected}
          </h2>
        </div>
        <button
          type="button"
          className="code-icon-button"
          onClick={() => void recheck()}
          disabled={loading || envBusy || catalogBusy || workspace === null}
          title={text.codeLanguagesCheck}
          aria-label={text.codeLanguagesCheck}
        >
          {loading || envBusy || catalogBusy ? <Loader2 size={14} className="setup-spin" /> : <RefreshCw size={14} />}
        </button>
      </header>

      <p className="code-languages-note">{text.codeLanguagesIntro}</p>
      <div className="code-readiness-actions">
        <button type="button" className="code-text-button" disabled={workspace === null} onClick={() => window.dispatchEvent(new Event(OPEN_PROJECT_SETUP_EVENT))}>
          <Wrench size={14} /> Project setup — review downloads and licences
        </button>
        <button type="button" className="code-text-button" onClick={openEnvironment}>
          {text.codeReadinessOpenEnvironment}
        </button>
      </div>

      {error !== null && (
        <p className="code-languages-error" role="alert">{error}</p>
      )}

      {graph !== null && graph.nodes.length > 0 && (
        <section className="code-graph" aria-label={text.codeGraphTitle}>
          <span className="code-graph-title">{text.codeGraphTitle}</span>
          <span className="code-graph-stat">
            {graph.nodes.length} {text.codeGraphProjects} · {graph.edges.filter((edge) => edge.kind === 'reference').length} {text.codeGraphReferences}
          </span>
          {graph.cycles.length > 0 && (
            <p className="code-graph-warning" role="alert">
              <strong>{text.codeGraphCycle}:</strong> {graph.cycles[0]?.join(' → ')}
            </p>
          )}
        </section>
      )}

      {projects !== null && (!environmentReady || envBusy) && (
        <p className="code-readiness-note" role="status">{text.codeReadinessChecking}</p>
      )}

      {projects !== null && environmentReady && !envBusy && readiness.length > 0 && (
        <section className="code-readiness" aria-label={text.codeReadinessTitle} aria-busy={readinessLoading}>
          <h3><Wrench size={12} aria-hidden="true" /> {text.codeReadinessTitle}</h3>
          {readiness.map((entry) => {
            const blocked = [...new Set(entry.components
              .filter((component) => component.state !== 'ready')
              .flatMap((component) => component.features))]
            const setupTarget = entry.components.find((component) => component.state !== 'ready' && component.helpUrl !== null)
            return (
              <article key={entry.kind} className="code-readiness-card" data-kind={entry.kind} data-level={entry.level}>
                <div className="code-readiness-head">
                  <strong>{entry.label}</strong>
                  <span className="code-readiness-level" data-level={entry.level}>{text[READINESS_KEY[entry.level]]}</span>
                </div>
                {entry.components.length === 0 ? (
                  <p className="code-readiness-note">{text.codeReadinessNoTools}</p>
                ) : (
                  <ul className="code-readiness-components">
                    {entry.components.map((component) => (
                      <li key={component.id} data-state={component.state}>
                        <span className="code-readiness-component-name">{component.label}</span>
                        <span className="code-readiness-component-state">
                          {component.state === 'ready'
                            ? component.version ?? text.codeReadinessReady
                            : text[READINESS_KEY[component.state]]}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {blocked.length > 0 && (
                  <p className="code-readiness-blocks">
                    {text.codeReadinessBlocks.replace('{features}', blocked.map((feature) => text[FEATURE_KEY[feature]]).join(' · '))}
                  </p>
                )}
                {setupTarget?.helpUrl !== null && setupTarget?.helpUrl !== undefined && (
                  <div className="code-readiness-actions">
                    <button
                      type="button"
                      className="code-text-button"
                      onClick={() => void window.desktopApi.app.openExternal(setupTarget.helpUrl as string)}
                    >
                      {text.codeReadinessOfficialSetup}
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </section>
      )}

      {projects === null ? (
        <div className="code-languages-empty" aria-busy="true">{text.codeLanguagesChecking}</div>
      ) : projects.length === 0 ? (
        <div className="code-languages-empty">
          <strong>{text.codeLanguagesNone}</strong>
          <p>{text.codeLanguagesNoneHint}</p>
        </div>
      ) : (
        <ul className="code-languages-list" aria-label={text.codeLanguagesDetected}>
          {projects.map((project) => (
            <li key={`${project.kind}@${project.root}`} className="code-language-card" data-kind={project.kind}>
              <div className="code-language-card-head">
                <strong>{KIND_LABEL[project.kind]}</strong>
                <span className="code-language-root">
                  {project.root.length === 0 ? text.codeLanguagesRoot : project.root}
                </span>
              </div>
              {graph !== null && (() => {
                const id = project.root.length === 0 ? '.' : project.root
                const node = graph.nodes.find((candidate) => candidate.id === id)
                const startup = graph.startups[0] === id
                if (node === undefined || (node.references.length === 0 && !startup)) return null
                return (
                  <div className="code-language-graph">
                    {startup && <span className="code-graph-chip" data-kind="startup">{text.codeGraphStartup}</span>}
                    {node.references.length > 0 && (
                      <span className="code-graph-refs">
                        {text.codeGraphDependsOn}: <code>{node.references.join(', ')}</code>
                      </span>
                    )}
                  </div>
                )
              })()}
              <div className="code-language-meta">
                {project.buildSystems.length > 0 && (
                  <span className="code-language-build">{project.buildSystems.join(' · ')}</span>
                )}
                {(() => {
                  const caps = languageCapabilities(project.kind, project.capabilities, toolchains ?? [], languageReadiness(project.kind, readinessInputs))
                  return (
                    <div className="code-language-caps">
                      <span className="code-cap" data-state="ready" title={text.capStateReady}>{text.capSyntax}</span>
                      <span
                        className="code-cap"
                        data-state={caps.lsp.state === 'none' ? 'not-supported' : 'needs-server'}
                        title={caps.lsp.state === 'none' ? text.capStateNotSupported : `${caps.lsp.servers.join(', ')} — ${text.capStateNeedsServer}`}
                      >
                        {text.capLsp}
                      </span>
                      {(['build', 'run', 'test', 'debug'] as const).map((capability) => (
                        <span
                          key={capability}
                          className="code-cap"
                          data-state={caps[capability]}
                          title={`${text[CAP_KEY[capability]]}: ${text[CAP_STATE_KEY[caps[capability]]]}`}
                        >
                          {text[CAP_KEY[capability]]}
                        </span>
                      ))}
                      <span className="code-cap" data-state={caps.format} title={`${text.capFormat}: ${text[CAP_STATE_KEY[caps.format]]}`}>
                        {text.capFormat}
                      </span>
                    </div>
                  )
                })()}
              </div>
              {project.manifests.length > 0 && (
                <p className="code-language-manifests">{project.manifests.join(', ')}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {projects !== null && projects.length > 0 && (
        <section className="code-languages-tools" aria-labelledby="code-languages-tools-title">
          <h3 id="code-languages-tools-title">
            <Wrench size={12} aria-hidden="true" /> {text.codeLanguagesToolchains}
          </h3>
          <ul className="code-languages-tool-list">
            {statuses.map((status) => (
              <li key={status.tool} data-health={status.health}>
                {status.healthy
                  ? <Check size={12} className="code-language-tool-ok" aria-hidden="true" />
                  : <AlertTriangle size={12} className="code-language-tool-attention" aria-hidden="true" />}
                <span className="code-language-tool-name">{toolName(status.tool, text)}</span>
                <span className="code-language-tool-state">
                  {status.healthy ? status.version ?? '—' : healthLabel(status.health, text)}
                </span>
              </li>
            ))}
          </ul>
          {unhealthy.length > 0 && (
            <p className="code-languages-note">{text.codeLanguagesEnvHint}</p>
          )}
          {languages.length > 0 && (
            <p className="code-language-langs">{languages.join(' · ')}</p>
          )}
        </section>
      )}

      {(projects ?? []).some((project) => ['csharp', 'c', 'cpp', 'android', 'flutter'].includes(project.kind)) && <details className="development-projects-disclosure"><summary>Language project tools</summary><DevelopmentProjectsPanel /></details>}
      <section className="code-languages-tools code-sdk-catalog" aria-labelledby="code-sdk-title">
        <h3 id="code-sdk-title">
          <ShieldCheck size={12} aria-hidden="true" /> {text.codeSdkCatalog}
        </h3>

        {catalog === null ? (
          <p className="code-languages-note">{text.codeLanguagesChecking}</p>
        ) : !catalog.configured ? (
          <p className="code-languages-note">{text.codeSdkNoCatalog}</p>
        ) : catalog.active === null ? (
          <p className="code-languages-note">{text.codeSdkNotVerified}</p>
        ) : sdkEntries.length === 0 ? (
          <p className="code-languages-note">{text.codeSdkEmpty}</p>
        ) : (
          <ul className="code-sdk-list" aria-label={text.codeSdkCatalog}>
            {sdkEntries.map((status) => {
              const entry = status.entry
              const installing = entryInstalling(entry.id, jobs)
              const installable = status.state === 'available' || status.state === 'system'
              return (
                <li key={entry.id} className="code-sdk-entry" data-state={status.state}>
                  <div className="code-sdk-entry-head">
                    <strong>{entry.label}</strong>
                    <span className="code-sdk-state">{text[STATE_KEY[status.state]]}</span>
                  </div>
                  <div className="code-sdk-meta">
                    <span>{entry.platforms.join(' · ')}</span>
                    {entry.sizeBytes === null ? null : <span>{formatBytes(entry.sizeBytes)}</span>}
                    <span>{entry.verify.type}</span>
                    {entry.license === null ? null : <span>{entry.license}</span>}
                  </div>
                  {status.managed !== null && (
                    <p className="code-sdk-note">
                      {status.managed.version === null ? entry.label : `${text.codeSdkVersion} ${status.managed.version}`}
                    </p>
                  )}
                  {status.managed === null && status.system !== null && (
                    <p className="code-sdk-note">
                      {status.system.version === null ? entry.label : `${text.codeSdkVersion} ${status.system.version}`}
                    </p>
                  )}
                  {installable && (
                    <button
                      type="button"
                      className="code-text-button code-sdk-install"
                      disabled={installing || catalogBusy}
                      onClick={() => void install(status)}
                    >
                      <Download size={12} aria-hidden="true" />
                      {installing ? text.codeSdkInstalling : status.state === 'system' ? text.codeSdkInstallManaged : text.codeSdkInstall}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <p className="code-languages-note">{text.codeSdkHint}</p>
      </section>
    </div>
  )
}
