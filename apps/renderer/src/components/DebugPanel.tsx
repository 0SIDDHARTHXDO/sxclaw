import type { DapSession, DapSessionState, IdeServer } from '@openassist/shared-contracts'
import { Bug, CircleDot, CornerDownRight, CornerUpLeft, LoaderCircle, Pause, Play, Plug, RefreshCw, StepForward } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { debugPanelErrorToSx, type DebugPanelOp } from './apertureErrorModel'
import { parseBreakpointText } from './parse-breakpoints'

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

/**
 * Debug panel.
 *
 * Empty lists here carry the same hazard as in the code panel and are handled
 * the same way: an empty call stack while the target is running means the
 * target has not stopped, not that it has no frames. The panel says which,
 * and only offers step/continue controls once the adapter has reported a
 * thread — a control that cannot work is disabled with the reason shown rather
 * than pressed and failed.
 */
export function DebugPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [servers, setServers] = useState<readonly IdeServer[]>([])
  const [sessions, setSessions] = useState<readonly DapSession[]>([])
  const [program, setProgram] = useState('')
  const [stopOnEntry, setStopOnEntry] = useState(false)
  const [breakpointText, setBreakpointText] = useState('')
  const [launching, setLaunching] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<OpError<DebugPanelOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : debugPanelErrorToSx(error, text)
  const breakpointsHintId = useId()

  const refresh = useCallback(async (): Promise<void> => {
    const [probe, list] = await Promise.all([
      window.desktopApi.ide.probeServers(),
      window.desktopApi.dap.listSessions()
    ])
    if (probe.ok) setServers(probe.data.servers.filter((server) => server.kind === 'dap'))
    if (list.ok) setSessions(list.data.sessions)
  }, [])

  useEffect(() => {
    void refresh()
    const off = window.desktopApi.dap.onEvent((event) => {
      if (event.type === 'dap') {
        setSessions((previous) => {
          const rest = previous.filter((candidate) => candidate.id !== event.session.id)
          return [...rest, event.session]
        })
      }
      if (event.type === 'servers') setServers(event.servers.servers.filter((server) => server.kind === 'dap'))
    })
    return off
  }, [refresh])

  const launch = async (): Promise<void> => {
    if (program.trim().length === 0) return
    setLaunching(true)
    setError(null)
    const adapterId = servers.find((server) => server.available)?.id ?? ''
    const result = await window.desktopApi.dap.launch({
      adapterId,
      program: program.trim(),
      args: [],
      stopOnEntry,
      breakpoints: parseBreakpointText(breakpointText)
    })
    if (result.ok) {
      setSessions((previous) => [...previous.filter((candidate) => candidate.id !== result.data.id), result.data])
    } else {
      setError(opError('launch', result.error))
    }
    setLaunching(false)
  }

  const control = async (session: DapSession, action: 'continue' | 'pause' | 'step-over' | 'step-in' | 'step-out' | 'disconnect'): Promise<void> => {
    setBusy(action)
    setError(null)
    const result = await window.desktopApi.dap.control({ sessionId: session.id, action })
    if (result.ok) {
      setSessions((previous) => [...previous.filter((candidate) => candidate.id !== result.data.id), result.data])
    } else {
      setError(opError('control', result.error))
    }
    setBusy(null)
  }

  const selectFrame = async (session: DapSession, frameId: number): Promise<void> => {
    setBusy(`frame:${frameId}`)
    const result = await window.desktopApi.dap.selectFrame({ sessionId: session.id, frameId, variablesReference: null })
    if (result.ok) {
      setSessions((previous) => [...previous.filter((candidate) => candidate.id !== result.data.id), result.data])
    }
    setBusy(null)
  }

  const anyAdapter = servers.some((server) => server.available)

  return <>
    <div className="panel-section-title">
      <div><small>{text.ideDebugEyebrow}</small><h2>{text.ideDebugTitle}</h2></div>
      <button className="icon-action" onClick={() => void refresh()} aria-label={text.ideRefresh} title={text.ideRefresh}><RefreshCw size={14} /></button>
    </div>
    <p className="panel-description">{text.ideDebugIntro}</p>

    {errorRecord !== null && (
      <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
    )}

    <section className="settings-groups">
      <span className="section-label">{text.ideDebugEyebrow}</span>
      {servers.length === 0 && <div className="skills-empty">{text.ideAdapterNone}</div>}
      {servers.map((server) => <div key={server.id} className="skill-manager-card" data-disabled={!server.available}>
        <header>
          <span className="skill-icon"><Bug size={17} /></span>
          <span>
            <strong>{server.label}</strong>
            <small>{server.languages.join(', ')}</small>
          </span>
          <span className="status-badge" data-online={server.available}>
            <i />{server.available ? text.ideInstalled : text.ideNotInstalled}
          </span>
        </header>
        {!server.available && <p className="panel-description">
          {text.ideInstallWith}: <code>{server.installHint}</code>
        </p>}
      </div>)}
    </section>

    <section className="settings-groups">
      <span className="section-label">{text.ideProgram}</span>
      <div className="setting-row">
        <input
          className="key-input"
          value={program}
          aria-label={text.ideProgram}
          placeholder={text.ideProgramHint}
          onChange={(event) => setProgram(event.target.value)}
          disabled={launching || !anyAdapter}
        />
      </div>
      <span className="section-label">{text.ideBreakpoints}</span>
      <p id={breakpointsHintId} className="panel-description">{text.ideBreakpointsHint}</p>
      <textarea
        className="key-input"
        rows={3}
        value={breakpointText}
        aria-label={text.ideBreakpoints}
        aria-describedby={breakpointsHintId}
        placeholder="scripts/build.ts:12"
        onChange={(event) => setBreakpointText(event.target.value)}
        disabled={launching || !anyAdapter}
      />
      <label className="toggle-row">
        <input type="checkbox" checked={stopOnEntry} onChange={(event) => setStopOnEntry(event.target.checked)} disabled={launching || !anyAdapter} />
        <span>{text.ideStopOnEntry}</span>
      </label>
      <button className="small-primary" onClick={() => void launch()} disabled={launching || program.trim().length === 0 || !anyAdapter}>
        {launching ? <><LoaderCircle size={13} className="spin" />{text.ideLaunching}</> : text.ideLaunch}
      </button>
    </section>

    {sessions.map((session) => {
      const active = ACTIVE_STATES.includes(session.state)
      const threadId = session.lastStop?.threadId ?? session.threads[0]?.id ?? null
      const canStep = active && threadId !== null && session.state !== 'running'

      return <section key={session.id} className="settings-groups">
        <header className="card-heading">
          <span>
            <strong>{session.program ?? session.adapterId}</strong>
            <small>{session.adapterId}</small>
          </span>
          <span className="status-badge" data-online={session.state === 'stopped' || session.state === 'running'}>
            <i />{stateLabel(session.state, text)}
          </span>
        </header>

        {session.error !== null && <div className="inline-error" role="alert">{session.error}</div>}

        <div className="skill-actions">
          <button className="secondary-button" onClick={() => void control(session, 'continue')} disabled={busy !== null || !canStep}>
            <Play size={12} />{text.ideResume}
          </button>
          <button className="secondary-button" onClick={() => void control(session, 'pause')} disabled={busy !== null || session.state !== 'running'}>
            <Pause size={12} />{text.idePause}
          </button>
          <button className="secondary-button" onClick={() => void control(session, 'step-over')} disabled={busy !== null || !canStep}>
            <StepForward size={12} />{text.ideStepOver}
          </button>
          <button className="secondary-button" onClick={() => void control(session, 'step-in')} disabled={busy !== null || !canStep}>
            <CornerDownRight size={12} />{text.ideStepInto}
          </button>
          <button className="secondary-button" onClick={() => void control(session, 'step-out')} disabled={busy !== null || !canStep}>
            <CornerUpLeft size={12} />{text.ideStepOut}
          </button>
          <button className="secondary-button" onClick={() => void control(session, 'disconnect')} disabled={busy !== null}>
            <Plug size={12} />{text.ideDisconnect}
          </button>
        </div>

        {session.lastStop !== null && <p className="panel-description">
          {text.ideLastStop}: {session.lastStop.reason}{session.lastStop.threadId === null ? '' : ` · thread ${session.lastStop.threadId}`}
        </p>}

        {session.breakpoints.length > 0 && <div className="skill-output">
          <strong>{text.ideBreakpoints}</strong>
          {session.breakpoints.map((breakpoint, index) => <div key={`bp:${breakpoint.id ?? index}`} className="allowlist-row">
            <CircleDot size={12} />
            <span>
              {text.ideLine} {breakpoint.line}
              {breakpoint.verified ? '' : ` — ${text.ideBreakpointsUnverified}`}
            </span>
          </div>)}
        </div>}

        <span className="section-label">{text.ideThreads}</span>
        {session.threads.length === 0
          ? <p className="panel-description">{active ? text.ideNoFrames : text.ideSessionStopped}</p>
          : <div className="skill-output">
            {session.threads.map((thread) => <div key={thread.id} className="allowlist-row">
              <span>{thread.name} (#{thread.id})</span>
            </div>)}
          </div>}

        <span className="section-label">{text.ideStack}</span>
        {session.stackFrames.length === 0
          ? <p className="panel-description">{text.ideNoFrames}</p>
          : <div className="skill-output">
            {session.stackFrames.map((frame) => <button
              key={frame.id}
              className="allowlist-row"
              onClick={() => void selectFrame(session, frame.id)}
              disabled={busy !== null}
            >
              <span>{frame.name} — {frame.sourcePath ?? 'unknown'}:{frame.line}:{frame.column}</span>
            </button>)}
          </div>}

        <span className="section-label">{text.ideVariables}</span>
        {session.variables.length === 0
          ? <p className="panel-description">{text.ideNoVariables}</p>
          : <div className="skill-output">
            {session.variables.map((variable, index) => <div key={`${variable.name}:${index}`} className="allowlist-row">
              <span>{variable.name} = {variable.value}</span>
            </div>)}
          </div>}
      </section>
    })}

    {!anyAdapter && <p className="security-note">{text.ideAdapterNone}</p>}
  </>
}
