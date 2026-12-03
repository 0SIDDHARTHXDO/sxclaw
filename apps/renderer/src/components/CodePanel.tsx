import type { IdeDiagnostic, IdeLocation, IdeServer, IdeSession, IdeSymbol } from '@openassist/shared-contracts'
import { AlertTriangle, Ban, CheckCircle2, Info, Lightbulb, LoaderCircle, RefreshCw, SquareCode, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codePanelErrorToSx, type CodePanelOp } from './apertureErrorModel'

type LocalizedText = Record<keyof typeof en, string>

const severityIcon: Record<IdeDiagnostic['severity'], typeof Info> = {
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
  hint: Lightbulb
}

const LSP_KIND_LABELS: Record<number, string> = {
  1: 'File', 2: 'Module', 3: 'Namespace', 4: 'Package', 5: 'Class', 6: 'Method',
  7: 'Property', 8: 'Field', 9: 'Constructor', 10: 'Enum', 11: 'Interface',
  12: 'Function', 13: 'Variable', 14: 'Constant', 15: 'String', 16: 'Number',
  17: 'Boolean', 18: 'Array', 19: 'Object', 20: 'Key', 21: 'Null', 22: 'EnumMember',
  23: 'Struct', 24: 'Event', 25: 'Operator', 26: 'TypeParameter'
}

function sessionStateLabel(session: IdeSession, text: LocalizedText): string {
  if (session.state === 'ready') return text.ideSessionReady
  if (session.state === 'starting') return text.ideSessionStarting
  if (session.state === 'failed') return text.ideSessionFailed
  return text.ideSessionStopped
}

/**
 * Code intelligence panel.
 *
 * The whole surface is built around one distinction that the backend works
 * hard to preserve: a session that has not received diagnostics yet is not the
 * same as one reporting zero diagnostics. An empty error list on an unanalysed
 * file reads as "this code is fine", which would be a fabricated result, so
 * those two states are rendered with different text and different icons.
 */
export function CodePanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [servers, setServers] = useState<readonly IdeServer[]>([])
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(null)
  const [sessions, setSessions] = useState<readonly IdeSession[]>([])
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState(false)
  const [filePath, setFilePath] = useState('')
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<OpError<CodePanelOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : codePanelErrorToSx(error, text)

  const [line, setLine] = useState('1')
  const [character, setCharacter] = useState('1')
  const [hover, setHover] = useState<string | null>(null)
  const [hoverQueried, setHoverQueried] = useState(false)
  const [locations, setLocations] = useState<readonly IdeLocation[]>([])
  const [symbols, setSymbols] = useState<readonly IdeSymbol[]>([])
  const [busyQuery, setBusyQuery] = useState<string | null>(null)

  const refreshServers = useCallback(async (): Promise<void> => {
    setScanning(true)
    const result = await window.desktopApi.ide.probeServers()
    if (result.ok) {
      setServers(result.data.servers)
      setWorkspaceRoot(result.data.workspaceRoot)
      setError(null)
    } else {
      setError(opError('servers', result.error))
    }
    setScanning(false)
    setScanned(true)
  }, [])

  const refreshSessions = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.ide.listSessions()
    if (result.ok) setSessions(result.data.sessions)
  }, [])

  useEffect(() => {
    void refreshServers()
    void refreshSessions()
    // Main pushes a fresh session snapshot on every state change, so the panel
    // never has to poll and cannot drift from what the service actually holds.
    const off = window.desktopApi.ide.onEvent((event) => {
      if (event.type === 'servers') {
        setServers(event.servers.servers)
        setWorkspaceRoot(event.servers.workspaceRoot)
        return
      }
      if (event.type === 'lsp-invalidated') {
        setSessions((previous) => previous.filter((session) => !event.sessionIds.includes(session.id)))
        return
      }
      if (event.type === 'lsp') {
        setSessions((previous) => {
          const rest = previous.filter((candidate) => candidate.id !== event.session.id)
          return [...rest, event.session]
        })
      }
    })
    return off
  }, [refreshServers, refreshSessions])

  const openSession = async (): Promise<void> => {
    if (filePath.trim().length === 0) return
    setOpening(true)
    setError(null)
    const result = await window.desktopApi.ide.openSession({ serverId: null, filePath: filePath.trim() })
    if (result.ok) {
      setSessions((previous) => [...previous.filter((candidate) => candidate.id !== result.data.id), result.data])
      setFilePath('')
    } else {
      // A missing server is the common case, so the message (which carries the
      // install command) is shown verbatim rather than paraphrased.
      setError(opError('open', result.error))
    }
    setOpening(false)
  }

  const closeSession = async (sessionId: string): Promise<void> => {
    await window.desktopApi.ide.closeSession({ sessionId })
    setSessions((previous) => previous.filter((candidate) => candidate.id !== sessionId))
  }

  const position = (): { line: number; character: number } => ({
    // LSP positions are zero-based on the wire while editors show 1-based.
    line: Math.max(0, Number.parseInt(line, 10) - 1 || 0),
    character: Math.max(0, Number.parseInt(character, 10) - 1 || 0)
  })

  const runQuery = async (sessionId: string, kind: 'hover' | 'definition' | 'references' | 'symbols'): Promise<void> => {
    setBusyQuery(kind)
    setError(null)
    const at = position()
    const result = kind === 'symbols'
      ? await window.desktopApi.ide.symbols({ sessionId })
      : kind === 'hover'
        ? await window.desktopApi.ide.hover({ sessionId, ...at })
        : kind === 'definition'
          ? await window.desktopApi.ide.definition({ sessionId, ...at })
          : await window.desktopApi.ide.references({ sessionId, ...at })

    if (!result.ok) {
      setError(opError('query', result.error))
      setBusyQuery(null)
      return
    }
    if (kind === 'hover') {
      setHover(result.data.hover)
      setHoverQueried(true)
    }
    if (kind === 'symbols') setSymbols(result.data.symbols)
    if (kind === 'definition' || kind === 'references') setLocations(result.data.locations)
    setBusyQuery(null)
  }

  const lspServers = servers.filter((server) => server.kind === 'lsp')
  const anyInstalled = lspServers.some((server) => server.available)

  return <>
    <div className="panel-section-title">
      <div><small>{text.ideEyebrow}</small><h2>{text.ideTitle}</h2></div>
      <button className="icon-action" onClick={() => void refreshServers()} disabled={scanning} aria-label={text.ideRefresh} title={text.ideRefresh}>
        {scanning ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
      </button>
    </div>
    <p className="panel-description">{text.ideIntro}</p>

    {workspaceRoot === null && scanned && <div className="inline-error">{text.ideNoWorkspace}</div>}
    {errorRecord !== null && (
      <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
    )}

    <section className="settings-groups">
      <span className="section-label">{text.ideEyebrow}</span>
      <div className="skills-manager-list">
        {lspServers.map((server) => <div key={server.id} className="skill-manager-card" data-disabled={!server.available}>
          <header>
            <span className="skill-icon"><SquareCode size={17} /></span>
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
          {server.notes.map((note) => <p key={note} className="panel-description">{note}</p>)}
        </div>)}
      </div>
      {lspServers.length === 0 && scanned && <div className="skills-empty">{text.ideNoSessions}</div>}
    </section>

    <section className="settings-groups">
      <span className="section-label">{text.ideFilePath}</span>
      <div className="setting-row">
        <input
          className="key-input"
          value={filePath}
          aria-label={text.ideFilePath}
          placeholder={text.ideFilePathHint}
          onChange={(event) => setFilePath(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void openSession() }}
          disabled={opening || !anyInstalled}
        />
        <button
          className="small-primary"
          onClick={() => void openSession()}
          disabled={opening || filePath.trim().length === 0 || !anyInstalled}
        >
          {opening ? <><LoaderCircle size={13} className="spin" />{text.ideOpening}</> : text.ideOpen}
        </button>
      </div>
    </section>

    <section className="settings-groups">
      <span className="section-label">{text.ideSessions}</span>
      {sessions.length === 0 && <div className="skills-empty">{text.ideNoSessions}</div>}
      {sessions.map((session) => <div key={session.id} className="skill-manager-card">
        <header>
          <span className="skill-icon"><SquareCode size={17} /></span>
          <span>
            <strong>{session.filePath ?? session.languageId}</strong>
            <small>{session.serverId} · {session.languageId}</small>
          </span>
          <span className="status-badge" data-online={session.state === 'ready'}>
            <i />{sessionStateLabel(session, text)}
          </span>
        </header>

        {session.error !== null && <div className="inline-error" role="alert">{session.error}</div>}

        {/* Counters are shown so the panel's claims are checkable: if requests
            stays at 0, no query has actually reached the server. */}
        <p className="panel-description">
          {session.requestsSent} {text.ideRequests} · {session.openedDocuments} {text.ideDocuments}
        </p>

        {session.state === 'ready' && <>
          <div className="setting-row">
            <input className="key-input" style={{ maxWidth: 76 }} value={line} onChange={(event) => setLine(event.target.value)} aria-label={text.ideLine} />
            <input className="key-input" style={{ maxWidth: 76 }} value={character} onChange={(event) => setCharacter(event.target.value)} aria-label={text.ideCharacter} />
          </div>
          <div className="skill-actions">
            <button className="secondary-button" onClick={() => void runQuery(session.id, 'hover')} disabled={busyQuery !== null}>{text.ideHoverAt}</button>
            <button className="secondary-button" onClick={() => void runQuery(session.id, 'definition')} disabled={busyQuery !== null}>{text.ideDefinitionAt}</button>
            <button className="secondary-button" onClick={() => void runQuery(session.id, 'references')} disabled={busyQuery !== null}>{text.ideReferencesAt}</button>
            <button className="secondary-button" onClick={() => void runQuery(session.id, 'symbols')} disabled={busyQuery !== null}>{text.ideShowSymbols}</button>
            <button className="secondary-button" onClick={() => void closeSession(session.id)}>{text.ideClose}</button>
          </div>
        </>}

        {/* The honest-diagnostics rule, made visible. */}
        {session.state === 'ready' && !session.diagnosticsReceived && <p className="panel-description">
          <LoaderCircle size={12} className="spin" /> {text.ideAwaitingDiagnostics}
        </p>}

        {session.diagnosticsReceived && session.diagnostics.length === 0 && <p className="panel-description">
          <CheckCircle2 size={12} /> {text.ideNoDiagnostics}
        </p>}

        {session.diagnostics.length > 0 && <div className="skill-output">
          <strong>{session.diagnostics.length} {text.ideDiagnostics}</strong>
          {session.diagnostics.map((diagnostic, index) => {
            const Icon = severityIcon[diagnostic.severity]
            return <div key={`${diagnostic.uri}:${diagnostic.line}:${diagnostic.character}:${index}`} className="allowlist-row">
              <Icon size={12} />
              <span>{diagnostic.file ?? diagnostic.uri}:{diagnostic.line + 1}:{diagnostic.character + 1} — {diagnostic.message}</span>
            </div>
          })}
        </div>}
      </div>)}
    </section>

    {hoverQueried && <section className="settings-groups">
      <span className="section-label">{text.ideHoverResult}</span>
      <div className="skill-output">{hover ?? text.ideNoHover}</div>
    </section>}

    {locations.length > 0 && <section className="settings-groups">
      <span className="section-label">{text.ideLocations}</span>
      <div className="skill-output">
        {locations.map((location, index) => <div key={`${location.uri}:${location.line}:${index}`} className="allowlist-row">
          <span>{location.file ?? location.uri}:{location.line + 1}:{location.character + 1}</span>
        </div>)}
      </div>
    </section>}

    {symbols.length > 0 && <section className="settings-groups">
      <span className="section-label">{text.ideSymbols}</span>
      <div className="skill-output">
        {symbols.map((symbol, index) => <div key={`${symbol.name}:${symbol.line}:${index}`} className="allowlist-row">
          <span>{LSP_KIND_LABELS[symbol.kind] ?? 'Symbol'} · {symbol.name} — {text.ideLine} {symbol.line + 1}</span>
        </div>)}
      </div>
    </section>}

    {!anyInstalled && scanned && <p className="security-note">
      <Ban size={12} /> {text.ideNotInstalled}
    </p>}
  </>
}
