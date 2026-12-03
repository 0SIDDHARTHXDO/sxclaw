import * as React from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronRight, Download, Loader2, RefreshCw, Square } from 'lucide-react'
import type { CodeProjectDescriptor, LanguageId, LanguageToolchain, LanguageToolchainListData } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { useCodeStore } from '../code/code-store'
import { scopeLanguages, type ProjectKind } from '../code/project-toolchains'

/**
 * The Languages surface.
 *
 * This is the table that answers "what do I need to run this language?" without
 * making the user read a docs page. Every row is a real detection (a version
 * probe answered, or it did not) and every missing row can be installed from
 * here, with the installer's own output on screen while it runs.
 *
 * The rule the UI keeps: nothing says "installed" until the tool answers a
 * version probe afterwards. A row that is downloading shows the real phase and
 * the last lines winget printed, never a fabricated percentage.
 */

type LocalizedText = Record<keyof typeof en, string>

interface LanguageToolchainsPanelProps {
  readonly text: LocalizedText
}

/**
 * The project's own toolchain scope. A C# folder must not offer PHP or Rust as
 * "what this project needs": the rows here answer that question, so the scope is
 * read from the same detection the IDE uses, and the full catalogue stays one
 * explicit click away.
 */
const useProjectKinds = (): { kinds: ProjectKind[]; hasWorkspace: boolean; projectName: string | null } => {
  const workspacePath = useCodeStore((state) => state.workspace?.path ?? null)
  const workspaceName = useCodeStore((state) => state.workspace?.name ?? null)
  const [kinds, setKinds] = React.useState<ProjectKind[]>([])
  React.useEffect(() => {
    let alive = true
    setKinds([])
    if (workspacePath === null) return
    void (async () => {
      try {
        const result = await window.desktopApi.codefs.detectProjects()
        if (!alive || !result.ok) return
        const detected: CodeProjectDescriptor[] = result.data.projects
        setKinds([...new Set(detected.map((project) => project.kind))])
      } catch {
        // Detection is an optimisation for the view; an unreadable folder simply
        // shows the full catalogue rather than an empty panel.
      }
    })()
    return () => { alive = false }
  }, [workspacePath])
  return { kinds, hasWorkspace: workspacePath !== null, projectName: workspaceName }
}

interface PanelState {
  readonly data: LanguageToolchainListData | null
  readonly busy: boolean
  readonly error: string | null
  readonly pending: LanguageId | null
}

const toneFor = (state: LanguageToolchain['state']): 'success' | 'warning' | 'danger' | 'info' | 'muted' => {
  if (state === 'ready') return 'success'
  if (state === 'installing') return 'info'
  if (state === 'failed') return 'danger'
  if (state === 'unsupported') return 'muted'
  return 'warning'
}

const glyphFor = (state: LanguageToolchain['state']): string => {
  if (state === 'ready') return '✓'
  if (state === 'installing') return '↓'
  if (state === 'failed') return '!'
  return '○'
}

export function LanguageToolchainsPanel({ text }: LanguageToolchainsPanelProps): React.JSX.Element {
  const [state, setState] = React.useState<PanelState>({ data: null, busy: true, error: null, pending: null })
  const [showAll, setShowAll] = React.useState(false)
  const { kinds, hasWorkspace, projectName } = useProjectKinds()
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = React.useRef(true)

  const adopt = React.useCallback((data: LanguageToolchainListData): void => {
    setState((current) => ({ ...current, data, busy: false, error: null }))
  }, [])

  const load = React.useCallback(async (showBusy: boolean): Promise<void> => {
    if (showBusy) setState((current) => ({ ...current, busy: true }))
    try {
      const result = await window.desktopApi.env.languageToolchains()
      if (!alive.current) return
      if (!result.ok) {
        setState((current) => ({ ...current, busy: false, error: result.error.message }))
        return
      }
      adopt(result.data)
    } catch (caught) {
      if (!alive.current) return
      setState((current) => ({
        ...current,
        busy: false,
        error: caught instanceof Error ? caught.message : text.langLoadFailed
      }))
    }
  }, [adopt, text.langLoadFailed])

  React.useEffect(() => {
    alive.current = true
    void load(true)
    return () => {
      alive.current = false
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [load])

  // Poll while anything is installing: the main process owns the child process,
  // so its progress is the only truthful source and it must be read, not pushed.
  const anyInstalling = state.data?.languages.some((language) => language.state === 'installing') ?? false
  React.useEffect(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    if (!anyInstalling) return
    timer.current = setTimeout(() => { void load(false) }, 1200)
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [anyInstalling, load, state.data])

  const runInstall = async (id: LanguageId): Promise<void> => {
    setState((current) => ({ ...current, pending: id }))
    try {
      const result = await window.desktopApi.env.installLanguage({ id })
      if (!alive.current) return
      if (!result.ok) {
        setState((current) => ({ ...current, pending: null, error: result.error.message }))
        return
      }
      if (result.data.started === false && result.data.reason !== null) {
        setState((current) => ({ ...current, pending: null, error: result.data.reason }))
      } else {
        setState((current) => ({ ...current, pending: null }))
      }
      await load(false)
    } catch (caught) {
      if (!alive.current) return
      setState((current) => ({
        ...current,
        pending: null,
        error: caught instanceof Error ? caught.message : text.langInstallFailed
      }))
    }
  }

  const cancelInstall = async (id: LanguageId): Promise<void> => {
    setState((current) => ({ ...current, pending: id }))
    try {
      await window.desktopApi.env.cancelLanguageInstall({ id })
    } catch {
      // The row will show the failure on the next poll regardless.
    }
    if (!alive.current) return
    setState((current) => ({ ...current, pending: null }))
    await load(false)
  }

  const installMissing = async (): Promise<void> => {
    setState((current) => ({ ...current, busy: true }))
    try {
      const result = await window.desktopApi.env.installMissingLanguages()
      if (!alive.current) return
      if (!result.ok) setState((current) => ({ ...current, busy: false, error: result.error.message }))
      else if (result.data.started === false && result.data.reason !== null) {
        setState((current) => ({ ...current, busy: false }))
      }
      await load(false)
    } catch (caught) {
      if (!alive.current) return
      setState((current) => ({
        ...current,
        busy: false,
        error: caught instanceof Error ? caught.message : text.langInstallFailed
      }))
    }
  }

  const toggleAuto = async (): Promise<void> => {
    const enabled = !(state.data?.autoInstall ?? true)
    setState((current) => ({
      ...current,
      data: current.data === null ? null : { ...current.data, autoInstall: enabled }
    }))
    try {
      const result = await window.desktopApi.env.setLanguageAutoInstall({ enabled })
      if (!result.ok) await load(false)
    } catch {
      await load(false)
    }
  }

  const data = state.data
  const missing = data?.languages.filter((language) => language.state === 'missing' && language.packageId !== null) ?? []
  const ready = data?.languages.filter((language) => language.state === 'ready').length ?? 0
  const scoped = data === null
    ? null
    : scopeLanguages(data.languages, kinds, hasWorkspace)
  // Project scope is the default; the whole catalogue is one explicit click away so
  // installing a language this folder does not use is still possible, never implied.
  const visible = scoped === null
    ? []
    : !scoped.scoped || showAll
      ? [...scoped.needed, ...scoped.other]
      : scoped.needed
  const hiddenCount = scoped?.other.length ?? 0

  return (
    <div className="env-section lang-panel" role="tabpanel" id="env-tabpanel-languages" aria-labelledby="env-tab-languages">
      <section className="env-block" aria-labelledby="lang-summary-title">
        <header className="env-block-header">
          <div>
            <h3 id="lang-summary-title">{text.langTitle}</h3>
            <p>{text.langIntro}</p>
          </div>
          <div className="lang-actions">
            <button
              type="button"
              className="env-recheck"
              onClick={() => { void load(true) }}
              disabled={state.busy}
              aria-busy={state.busy}
            >
              <RefreshCw size={12} className={state.busy ? 'spin' : undefined} aria-hidden="true" />
              {state.busy ? text.langChecking : text.langRecheck}
            </button>
            <button
              type="button"
              className="lang-primary"
              onClick={() => { void installMissing() }}
              disabled={missing.length === 0 || state.busy}
            >
              <Download size={12} aria-hidden="true" />
              {missing.length === 0 ? text.langAllInstalled : text.langInstallAll.replace('{count}', String(missing.length))}
            </button>
          </div>
        </header>

        <label className="lang-auto">
          <input
            type="checkbox"
            checked={data?.autoInstall ?? true}
            onChange={() => { void toggleAuto() }}
          />
          <span>
            <strong>{text.langAutoInstall}</strong>
            <small>{text.langAutoInstallHint}</small>
          </span>
        </label>

        {scoped !== null && scoped.scoped && (
          <p className="lang-scope" data-scope={showAll ? 'all' : 'project'}>
            <strong>{text.langScopeProject.replace('{name}', projectName ?? text.langScopeThisFolder)}</strong>
            <span>{text.langScopeHint.replace('{count}', String(scoped.needed.length))}</span>
            <button type="button" className="code-text-button lang-scope-toggle" onClick={() => setShowAll((current) => !current)}>
              {showAll ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
              {showAll ? text.langScopeHideAll : text.langScopeShowAll.replace('{count}', String(hiddenCount))}
            </button>
          </p>
        )}

        {data !== null && (
          <p className="lang-count" role="status" aria-live="polite">
            {scoped !== null && scoped.scoped && !showAll
              ? text.langSummaryScoped
                .replace('{ready}', String(scoped.needed.filter((language) => language.state === 'ready').length))
                .replace('{total}', String(scoped.needed.length))
              : text.langSummary
                .replace('{ready}', String(ready))
                .replace('{total}', String(data.languages.length))}
          </p>
        )}

        {data !== null && data.note !== null && (
          <div className="lang-note">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{data.note}</span>
          </div>
        )}

        {state.error !== null && (
          <div className="lang-note lang-note--error" role="alert">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{state.error}</span>
          </div>
        )}
      </section>

      {data === null && state.busy && <p className="env-loading" role="status">{text.langChecking}</p>}

      {data !== null && (
        <ul className="lang-grid">
          {visible.map((language) => (
            <li key={language.id} className="lang-card" data-state={language.state}>
              <div className="lang-card-head">
                <div>
                  <span className="lang-name">{language.label}</span>
                  <span className="lang-purpose">{language.purpose}</span>
                </div>
                <span className="env-health" data-tone={toneFor(language.state)}>
                  <i aria-hidden="true">{glyphFor(language.state)}</i>
                  {stateLabel(language.state, text)}
                </span>
              </div>

              <dl className="lang-meta">
                <div>
                  <dt>{text.langVersionLabel}</dt>
                  <dd>{language.version ?? '—'}</dd>
                </div>
                <div>
                  <dt>{text.langFilesLabel}</dt>
                  <dd>{language.extensions.slice(0, 6).map((extension) => `.${extension}`).join(' ')}</dd>
                </div>
                <div>
                  <dt>{text.langInstallLabel}</dt>
                  <dd>
                    {language.installKind === 'winget'
                      ? text.langViaWinget.replace('{size}', language.sizeMb === null ? '—' : `~${language.sizeMb} MB`)
                      : text.langViaManual}
                  </dd>
                </div>
              </dl>

              {language.progress !== null && (
                <div className="lang-progress" data-phase={language.progress.phase}>
                  <div
                    className="lang-progress-bar"
                    role="progressbar"
                    aria-label={text.langProgressLabel.replace('{name}', language.label)}
                    aria-valuetext={progressLabel(language.progress.phase, text)}
                  >
                    <i />
                  </div>
                  <p className="lang-progress-phase">
                    <Loader2 size={11} className={language.progress.phase === 'failed' ? undefined : 'spin'} aria-hidden="true" />
                    {progressLabel(language.progress.phase, text)}
                  </p>
                  {language.progress.lines.length > 0 && (
                    <pre className="lang-log">{language.progress.lines.slice(-3).join('\n')}</pre>
                  )}
                  {language.progress.message !== null && (
                    <p className="lang-progress-message">{language.progress.message}</p>
                  )}
                </div>
              )}

              <div className="lang-card-actions">
                {language.state === 'ready' && (
                  <span className="lang-ready">
                    <Check size={12} aria-hidden="true" />
                    {text.langReadyHint}
                  </span>
                )}
                {language.state === 'missing' && language.packageId !== null && (
                  <button
                    type="button"
                    className="lang-primary"
                    onClick={() => { void runInstall(language.id) }}
                    disabled={state.pending !== null || data.installerAvailable === false}
                  >
                    <Download size={12} aria-hidden="true" />
                    {text.langInstall.replace('{name}', language.label)}
                  </button>
                )}
                {language.state === 'installing' && (
                  <button
                    type="button"
                    className="lang-secondary"
                    onClick={() => { void cancelInstall(language.id) }}
                    disabled={state.pending !== null}
                  >
                    <Square size={11} aria-hidden="true" />
                    {text.langCancel}
                  </button>
                )}
                {(language.state === 'missing' || language.state === 'failed') && (
                  <button
                    type="button"
                    className="lang-secondary"
                    onClick={() => { void window.desktopApi.env.openLanguageDownload({ id: language.id }) }}
                  >
                    <Download size={12} aria-hidden="true" />
                    {text.langDownloadPage}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function stateLabel(state: LanguageToolchain['state'], text: LocalizedText): string {
  if (state === 'ready') return text.langStateReady
  if (state === 'installing') return text.langStateInstalling
  if (state === 'failed') return text.langStateFailed
  if (state === 'unsupported') return text.langStateUnsupported
  return text.langStateMissing
}

function progressLabel(phase: NonNullable<LanguageToolchain['progress']>['phase'], text: LocalizedText): string {
  if (phase === 'starting') return text.langPhaseStarting
  if (phase === 'downloading') return text.langPhaseDownloading
  if (phase === 'done') return text.langPhaseDone
  if (phase === 'failed') return text.langPhaseFailed
  return text.langPhaseInstalling
}
