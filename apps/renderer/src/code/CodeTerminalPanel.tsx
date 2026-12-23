import { RemoteFiles } from './RemoteFiles'
import { NativeSelect } from "../primitives/Select"
/**
 * CodeTerminalPanel — the xterm.js surface over the main-process PTY pool
 * (PRDIDE FR-CODE-033…036).
 *
 *  - One xterm instance per session, kept MOUNTED across panel collapse so
 *    scrollback survives (only app restart drops it — sessions die with the
 *    app, which is the honest lifecycle).
 *  - Input writes flow renderer → codeterm.write → PTY; output arrives as
 *    pushed `data` events, never polled.
 *  - Reconnecting to an existing session after a remount shows a marker
 *    rather than pretending the scrollback survived.
 */

import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Terminal } from '@xterm/xterm'
import { ChevronDown, ChevronUp, Plus, RefreshCw, Search, Square, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { terminalTargetSchema, type TerminalTarget, type CodeTermSession, type CodeTermShell, type CodeTermShellId } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codeTerminalErrorToSx, type CodeTerminalOp } from './codeErrorModel'
import { useShellStore } from '../store'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { SXCLAW_EDITOR_FONT_STACK } from './monaco-setup'

type LocalizedText = Record<keyof typeof en, string>

const DARK_TERMINAL_THEME = {
  background: '#1C1F23',
  foreground: '#E8EAED',
  cursor: '#CCCCCC',
  cursorAccent: '#1C1F23',
  selectionBackground: '#3A4048',
  black: '#1C1F23',
  red: '#D9A4A4',
  green: '#A8BFA8',
  yellow: '#CDB89A',
  blue: '#A6B8C0',
  magenta: '#BDB0C2',
  cyan: '#8FB0B3',
  white: '#E6E6E6',
  brightBlack: '#6A6A6A',
  brightRed: '#E5B4B4',
  brightGreen: '#BDD0BD',
  brightYellow: '#D9C9AF',
  brightBlue: '#C2CDD2',
  brightMagenta: '#D2C8D6',
  brightCyan: '#AAC4C6',
  brightWhite: '#FFFFFF'
} as const

const LIGHT_TERMINAL_THEME = {
  background: '#FFFFFF',
  foreground: '#242424',
  cursor: '#333333',
  cursorAccent: '#FFFFFF',
  selectionBackground: '#DEDEDE',
  black: '#242424',
  red: '#9E5151',
  green: '#496B51',
  yellow: '#7A5A2A',
  blue: '#3F5D66',
  magenta: '#6D5473',
  cyan: '#3F6B6F',
  white: '#E6E6E6',
  brightBlack: '#666666',
  brightRed: '#B86666',
  brightGreen: '#5D7F65',
  brightYellow: '#8E6E3C',
  brightBlue: '#52727B',
  brightMagenta: '#806887',
  brightCyan: '#4F7E82',
  brightWhite: '#FFFFFF'
} as const

interface TermEntry {
  readonly term: Terminal
  readonly fit: FitAddon
  readonly search: SearchAddon
  readonly element: HTMLDivElement
  connected: boolean
}

export function CodeTerminalPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const theme = useShellStore((state) => state.theme)
  const workspace = useCodeStore((state) => state.workspace)
  // Terminal font size + scrollback are LIVE from the code settings (FR-CODE-068);
  // the default shell is read at creation time inside createTerminal.
  const termFontSize = useCodeSettings((state) => state.settings.terminal.fontSize)
  const termScrollback = useCodeSettings((state) => state.settings.terminal.scrollback)

  const [shells, setShells] = useState<readonly CodeTermShell[]>([])
  const [defaultShellId, setDefaultShellId] = useState<CodeTermShellId | null>(null)
  const [sessions, setSessions] = useState<readonly CodeTermSession[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<OpError<CodeTerminalOp> | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeTerminalErrorToSx(error, text)),
    [error, text]
  )

  const termsRef = useRef(new Map<string, TermEntry>())
  const hostRef = useRef<HTMLDivElement | null>(null)
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions

  const upsertSession = useCallback((session: CodeTermSession): void => {
    setSessions((previous) => {
      const index = previous.findIndex((entry) => entry.id === session.id)
      // The exit event can arrive after the user has already closed the tab.
      // Only a live session can introduce a new tab.
      if (index === -1) return session.state === 'running' ? [...previous, session] : previous
      const next = [...previous]
      next[index] = session
      return next
    })
  }, [])

  const attachTerminal = useCallback((session: CodeTermSession, shellTheme: 'dark' | 'light'): void => {
    if (termsRef.current.has(session.id)) return
    const element = document.createElement('div')
    element.className = 'code-term-instance'
    element.dataset.sessionId = session.id
    const term = new Terminal({
      fontFamily: SXCLAW_EDITOR_FONT_STACK,
      fontSize: useCodeSettings.getState().settings.terminal.fontSize,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: useCodeSettings.getState().settings.terminal.scrollback,
      allowProposedApi: false,
      theme: shellTheme === 'light' ? LIGHT_TERMINAL_THEME : DARK_TERMINAL_THEME
    })
    const fit = new FitAddon()
    const search = new SearchAddon()
    term.loadAddon(fit)
    term.loadAddon(search)
    term.open(element)
    const entry: TermEntry = { term, fit, search, element, connected: false }
    termsRef.current.set(session.id, entry)
    term.onData((data) => {
      void window.desktopApi.codeterm.write({ sessionId: session.id, data }).catch(() => undefined)
    })
    term.onResize(({ cols, rows }) => {
      void window.desktopApi.codeterm.resize({ sessionId: session.id, cols, rows }).catch(() => undefined)
    })
    if (session.state === 'exited') {
      term.writeln(`\r\n[process exited — code ${session.exitCode ?? 'unknown'}]`)
    }
    entry.connected = true
  }, [])

  const [connect, setConnect] = useState(false)
  const [protocol, setProtocol] = useState<TerminalTarget['kind']>('ssh')
  const [destination, setDestination] = useState('')
  const [port, setPort] = useState('')
  const [linuxHost,setLinuxHost] = useState('')
  const container=protocol==='docker'||protocol==='podman'
  const distribution=container ? linuxHost.trim() : ''
  const validHost=!distribution||/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/u.test(distribution)
  const [forward, setForward] = useState(false)
  const [chooseKey, setChooseKey] = useState(false)
  const [localPort,setLocalPort] = useState('8080')
  const [remotePort,setRemotePort] = useState('3000')
  const network = protocol === 'ssh' || protocol === 'sftp'
  const endpoint = terminalTargetSchema.safeParse({kind:protocol, target:destination.trim(),
    ...(distribution ? {distribution} : {}),
    ...(network && chooseKey ? {chooseKey:true} : {}),
    ...(network && port ? {port:Number(port)} : {}),
    ...(forward && protocol === 'ssh' ? {forward:{local:Number(localPort),remote:Number(remotePort)}} : {})})
  const createTerminal = useCallback(async (shellId?: CodeTermShellId, remote?: TerminalTarget, devContainer:false|true|{distribution:string}=false): Promise<void> => {
    setCreating(true)
    setError(null)
    try {
      const host = hostRef.current
      const fitRows = Math.max(6, Math.floor((host?.clientHeight ?? 260) / 16))
      const fitCols = Math.max(40, Math.floor((host?.clientWidth ?? 600) / 8))
      // No explicit pick → fall back to the user's default shell (FR-CODE-068);
      // if that is null too, main resolves the platform default.
      const configuredDefault = useCodeSettings.getState().settings.terminal.defaultShellId
      const effectiveShellId = shellId ?? (configuredDefault as CodeTermShellId | null) ?? undefined
      const result = await window.desktopApi.codeterm.create({
        ...(remote ? {remote} : {}),
        ...(devContainer ? {devContainer} : {}),
        ...(effectiveShellId === undefined ? {} : { shellId: effectiveShellId }),
        cwd: '',
        cols: fitCols,
        rows: fitRows
      })
      if (!result.ok) {
        setError(opError('create', result.error))
        return
      }
      attachTerminal(result.data, useShellStore.getState().theme)
      if (remote || devContainer) setConnect(false)
      upsertSession(result.data)
      setActiveId(result.data.id)
    } finally {
      setCreating(false)
    }
  }, [attachTerminal, upsertSession])


  // Initial state + live event wiring.
  useEffect(() => {
    let cancelled = false
    void window.desktopApi.codeterm.getState().then((result) => {
      if (cancelled) return
      if (!result.ok) {
        setError(opError('load', result.error))
        return
      }
      setShells(result.data.shells)
      setDefaultShellId(result.data.defaultShellId)
      setSessions(result.data.sessions)
      // Reconnect live sessions: scrollback lives in main and is NOT replayed,
      // so the reconnected terminal says so instead of faking history.
      const shellTheme = useShellStore.getState().theme
      for (const session of result.data.sessions) {
        attachTerminal(session, shellTheme)
        termsRef.current.get(session.id)?.term.writeln(`\r\n[${text.codeTermReconnected}]`)
      }
      if (result.data.sessions.length > 0) {
        setActiveId((current) => current ?? result.data.sessions.at(-1)?.id ?? null)
      }
    })
    const unsubscribe = window.desktopApi.codeterm.onEvent((event) => {
      if (event.type === 'data') {
        termsRef.current.get(event.sessionId)?.term.write(event.chunk)
        return
      }
      if (event.type === 'exit') {
        termsRef.current.get(event.sessionId)?.term.writeln(
          `\r\n[${text.codeTermExited} ${event.exitCode ?? 'unknown'}]`
        )
        setSessions((previous) =>
          previous.map((entry) =>
            entry.id === event.sessionId ? { ...entry, state: 'exited', exitCode: event.exitCode } : entry
          )
        )
        return
      }
      if (event.type === 'session') {
        upsertSession(event.session)
        if (event.session.state === 'running' && !termsRef.current.has(event.session.id)) {
          attachTerminal(event.session, useShellStore.getState().theme)
        }
      }
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Theme changes retheme every terminal.
  useEffect(() => {
    const shellTheme = theme === 'light' ? LIGHT_TERMINAL_THEME : DARK_TERMINAL_THEME
    for (const entry of termsRef.current.values()) {
      entry.term.options.theme = shellTheme
    }
  }, [theme])

  // Font size / scrollback edits apply LIVE to every open terminal (FR-CODE-068),
  // then re-fit so the visible grid matches the new metrics immediately.
  useEffect(() => {
    for (const entry of termsRef.current.values()) {
      entry.term.options.fontSize = termFontSize
      entry.term.options.scrollback = termScrollback
    }
    if (activeId !== null) termsRef.current.get(activeId)?.fit.fit()
  }, [termFontSize, termScrollback, activeId])

  // Active session visibility + fit on resize/activation.
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    for (const [sessionId, entry] of termsRef.current.entries()) {
      if (sessionId === activeId) {
        if (entry.element.parentElement !== host) host.appendChild(entry.element)
        entry.element.style.display = ''
      } else if (entry.element.parentElement === host) {
        entry.element.style.display = 'none'
      }
    }
    const active = activeId === null ? undefined : termsRef.current.get(activeId)
    if (active !== undefined) {
      active.fit.fit()
      active.term.focus()
    }
  }, [activeId, sessions])

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    const observer = new ResizeObserver(() => {
      const active = useCodeStore.getState()
      void active // panel resizes are handled through activation; fit below
      if (activeId !== null) termsRef.current.get(activeId)?.fit.fit()
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [activeId])

  // Ctrl+F inside the terminal toggles the find box.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && activeId !== null) {
        const inTerminal = (event.target as HTMLElement | null)?.closest('.code-term-instance') !== null
        if (inTerminal) {
          event.preventDefault()
          setFindOpen((current) => !current)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeId])

  const killSession = useCallback(async (sessionId: string): Promise<void> => {
    await window.desktopApi.codeterm.kill({ sessionId }).catch(() => undefined)
    const entry = termsRef.current.get(sessionId)
    if (entry !== undefined) {
      entry.term.dispose()
      entry.element.remove()
      termsRef.current.delete(sessionId)
    }
    setSessions((previous) => previous.filter((session) => session.id !== sessionId))
    setActiveId((current) => {
      if (current !== sessionId) return current
      return sessionsRef.current.find((session) => session.id !== sessionId)?.id ?? null
    })
  }, [])

  const restartSession = useCallback(async (sessionId: string): Promise<void> => {
    const result = await window.desktopApi.codeterm.restart({ sessionId })
    if (!result.ok) {
      setError(opError('restart', result.error))
      return
    }
    const entry = termsRef.current.get(sessionId)
    if (entry !== undefined) {
      entry.term.dispose()
      entry.element.remove()
      termsRef.current.delete(sessionId)
    }
    setSessions((previous) => [...previous.filter((session) => session.id !== sessionId), result.data])
    attachTerminal(result.data, useShellStore.getState().theme)
    setActiveId(result.data.id)
  }, [attachTerminal])

  const clearActive = useCallback((): void => {
    if (activeId === null) return
    termsRef.current.get(activeId)?.term.clear()
  }, [activeId])

  const runFind = useCallback((direction: 'next' | 'previous'): void => {
    if (activeId === null || findQuery.length === 0) return
    const entry = termsRef.current.get(activeId)
    if (entry === undefined) return
    if (direction === 'next') entry.search.findNext(findQuery)
    else entry.search.findPrevious(findQuery)
  }, [activeId, findQuery])


  const activeSession = activeId === null ? undefined : sessions.find((entry) => entry.id === activeId)

  if (workspace === null) return <div className="code-term-host" ref={hostRef} />

  return (
    <div className="code-terminal-panel">
      <div className="code-term-toolbar">
        <div className="code-term-tabs" role="tablist" aria-label={text.codeTermSessions}>
          {sessions.map((session) => (
            <button
              key={session.id}
              className="code-term-tab"
              role="tab"
              aria-selected={session.id === activeId}
              data-active={session.id === activeId}
              data-exited={session.state === 'exited'}
              onClick={() => setActiveId(session.id)}
              title={`${session.title} — ${session.cwd === '' ? workspace.name : session.cwd}`}
              {...(session.state === 'exited' ? { 'aria-label': `${session.title} — ${text.codeTermExitedTab}` } : {})}
            >
              {session.state === 'exited' && <span className="code-term-exited-dot" aria-hidden="true" />}
              <span className="code-term-tab-title">{session.title}</span>
            </button>
          ))}
        </div>
        <div className="code-term-toolbar-actions">
          <button type="button" className="code-text-button" aria-expanded={connect}
            onClick={() => setConnect(!connect)}>Remote</button>
          <NativeSelect
            className="code-term-shell-select"
            value={defaultShellId ?? ''}
            aria-label={text.codeTermDefaultShell}
            onChange={(event) => {
              const shellId = event.target.value as CodeTermShellId
              void createTerminal(shellId)
            }}
            disabled={creating}
          >
            <option value="" disabled>
              {creating ? text.codeTermStarting : text.codeTermNewWith}
            </option>
            {shells.map((shell) => (
              <option key={shell.id} value={shell.id} disabled={!shell.available} title={shell.note ?? undefined}>
                {shell.label}
              </option>
            ))}
          </NativeSelect>
          {sessions.map(session=>session.remote && session.remote.kind!=='sftp' && session.state==='running' && session.createdBy==='user' &&
            <div key={session.id} hidden={session.id!==activeId}>
              <RemoteFiles kind={session.remote.kind} sessionId={session.id} target={session.remote.target}/>
            </div>)}
          <button
            className="code-icon-button"
            onClick={() => void createTerminal()}
            disabled={creating}
            title={text.codeTermNew}
            aria-label={text.codeTermNew}
          >
            <Plus size={14} />
          </button>
          <button
            className="code-icon-button"
            disabled={activeId === null}
            onClick={() => setFindOpen((current) => !current)}
            title={text.codeTermFind}
            aria-label={text.codeTermFind}
            aria-pressed={findOpen}
          >
            <Search size={13} />
          </button>
          <button
            className="code-icon-button"
            disabled={activeId === null}
            onClick={clearActive}
            title={text.codeTermClear}
            aria-label={text.codeTermClear}
          >
            <Square size={12} />
          </button>
          <button
            className="code-icon-button"
            disabled={activeSession === undefined}
            onClick={() => activeSession !== undefined && void restartSession(activeSession.id)}
            title={text.codeTermRestart}
            aria-label={text.codeTermRestart}
          >
            <RefreshCw size={13} />
          </button>
          <button
            className="code-icon-button code-term-kill"
            disabled={activeSession === undefined}
            onClick={() => activeSession !== undefined && void killSession(activeSession.id)}
            title={text.codeTermKill}
            aria-label={text.codeTermKill}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      {connect && <form className="sx-remote" aria-label="Remote terminal" onSubmit={event => {
        event.preventDefault()
        if (!creating && endpoint.success) void createTerminal(undefined, endpoint.data)
      }}>
        <NativeSelect aria-label="Connection type" value={protocol} onChange={event => {
          setProtocol(event.target.value as TerminalTarget['kind'])
          setDestination(''); setPort(''); setForward(false)
        }}>
          <option value="ssh">SSH</option><option value="sftp">SFTP</option>
          <option value="wsl">WSL</option><option value="docker">Docker</option><option value="podman">Podman</option>
        </NativeSelect>
        {container && <input aria-label="WSL distribution" placeholder="WSL distro (optional)" maxLength={96}
          title="Leave empty for the Windows CLI. Enter your distribution name to run the engine inside WSL."
          value={linuxHost} onChange={event=>setLinuxHost(event.target.value)} />}
        <input aria-label="Remote target" placeholder={network ? (forward || chooseKey ? 'user@host' : 'user@host or SSH alias') : protocol==='wsl' ? 'Installed distribution, e.g. Ubuntu' : 'Running container name'} maxLength={96}
          value={destination} onChange={event => setDestination(event.target.value)} />
        {network && <input type="number" min={1} max={65535} aria-label="Port" placeholder="Port" value={port} onChange={event => setPort(event.target.value)} />}
        <button className="code-primary-button" type="submit" disabled={creating || !endpoint.success}>Connect</button>
        {protocol==='docker' && <button type="button" className="code-text-button" disabled={creating||!validHost}
          title="Build from this project's devcontainer.json using the Dev Container CLI"
          onClick={()=>void createTerminal(undefined,undefined,distribution?{distribution}:true)}>{creating?'Connecting…':'Start from devcontainer.json'}</button>}
        {network && <label className="sx-tunnel"><input type="checkbox" checked={chooseKey} onChange={event=>setChooseKey(event.target.checked)}/> Choose SSH key</label>}
        {protocol === 'ssh' && <label className="sx-tunnel"><input type="checkbox" checked={forward} onChange={e=>setForward(e.target.checked)}/> Forward app port</label>}
        {protocol === 'ssh' && forward && <div className="sx-tunnel">
          <label>Remote port <input type="number" min={1} max={65535} value={remotePort} onChange={e=>setRemotePort(e.target.value)}/></label>
          <label>Local port <input type="number" min={1024} max={65535} value={localPort} onChange={e=>setLocalPort(e.target.value)}/></label>
          <span>Use the real host name. SSH configuration aliases are off for tunnels. Open http://127.0.0.1:{localPort} after connecting. Closing this terminal ends the tunnel.</span>
        </div>}
        <span>{protocol==='wsl' ? 'Starts the selected Linux distribution in its home directory. Use Remote files to edit, search and debug inside WSL. Python 3 is required.' : network && chooseKey ?
          'Connect to a direct host and choose a private key on this PC. For a passphrase-protected key, unlock it in your SSH agent first. Verify the server fingerprint.' :
          network ? protocol === 'sftp' ? 'Use get and put to transfer files between this project and the remote host. Verify the host fingerprint first.' :
          'Verify the host fingerprint before signing in. For Remote files and debugging, use a direct host with key authentication.' :
          !validHost ? 'Check the WSL distribution name.' :
          'Use the container name or ID. For an engine installed in Linux, enter its WSL distribution. Remote files requires Python 3 in the container.'}</span>
      </form>}
      {findOpen && activeId !== null && (
        <div className="code-term-find">
          <input
            className="code-search-input"
            value={findQuery}
            placeholder={text.codeTermFind}
            aria-label={text.codeTermFind}
            autoFocus
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') runFind(event.shiftKey ? 'previous' : 'next')
              if (event.key === 'Escape') setFindOpen(false)
            }}
          />
          <button className="code-mini-toggle" onClick={() => runFind('previous')} aria-label={text.codeTermFindPrev}>
            <ChevronUp size={12} />
          </button>
          <button className="code-mini-toggle" onClick={() => runFind('next')} aria-label={text.codeTermFindNext}>
            <ChevronDown size={12} />
          </button>
          <button className="code-icon-button" onClick={() => setFindOpen(false)} aria-label={text.codeClose}>
            <ChevronDown size={12} style={{ transform: 'rotate(0deg)' }} />
          </button>
        </div>
      )}
      <div className="code-term-host" ref={hostRef} aria-label={text.codeTerminal}>
        {sessions.length === 0 && (
          <div className="code-term-empty">
            <p className="code-term-empty-title">{text.codeTermEmptyTitle}</p>
            <p className="code-term-empty-body">{text.codeTermEmptyBody}</p>
            <button className="code-primary-button" disabled={creating} onClick={() => void createTerminal()}>
              <Plus size={14} />
              <span>{creating ? text.codeTermStarting : text.codeTermNew}</span>
            </button>
          </div>
        )}
        {errorRecord !== null && (
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            className="code-tree-error code-term-error"
            error={errorRecord}
            chrome={errorChrome}
          />
        )}
      </div>
    </div>
  )
}
