import type { en } from '../locales/en'
import { useEffect, useState } from 'react'
import { useActivity } from './activity-store'
import { isAgentActive, useAgentStore } from '../code/agent-store'

/**
 * The shell's always-visible trust surface (arreui §7 / PRD §4).
 *
 * Every value here comes from a live source: the selected workspace IPC query,
 * the shell activity event store, or the code-agent store. It deliberately
 * shows only the subset of trust facts that this shell can prove globally;
 * there are no guessed permission, model, or approval labels.
 */
type LocalizedText = Record<keyof typeof en, string>

export function TrustBar({ text }: { text: LocalizedText }): React.JSX.Element {
  const activeChatTurns = useActivity((state) => state.activeTurnIds)
  const codeTurnId = useAgentStore((state) => state.turnId)
  const codeTurnState = useAgentStore((state) => state.turnState)
  const codeAgentRunning = isAgentActive(codeTurnState)
  const [workspace, setWorkspace] = useState<{ name: string; path: string } | null>(null)
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false)
  const [workspaceTrust, setWorkspaceTrust] = useState<'untrusted' | 'trusted'>('untrusted')
  const [trustBusy, setTrustBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      void window.desktopApi.workspace.get().then((result) => {
        if (cancelled || !result.ok) return
        setWorkspace(result.data.workspace)
        setWorkspaceLoaded(true)
      })
      void window.desktopApi.workspace.trustGet().then((result) => {
        if (!cancelled && result.ok) setWorkspaceTrust(result.data.trust)
      })
    }
    load()
    // A workspace change happens OUTSIDE this component (chat chip, command palette);
    // the pushed change re-reads immediately instead of waiting for a focus the
    // window may never lose and regain.
    const unsubscribeChanged = window.desktopApi.workspace.onChanged(() => {
      if (!cancelled) load()
    })
    // An in-editor action (for example the run-error "Trust workspace" button) can
    // change trust without this component unmounting or the window losing focus.
    const onTrustChanged = (): void => { if (!cancelled) load() }
    window.addEventListener('openassist:workspace-trust-changed', onTrustChanged)
    window.addEventListener('focus', load)
    return () => {
      cancelled = true
      unsubscribeChanged()
      window.removeEventListener('openassist:workspace-trust-changed', onTrustChanged)
      window.removeEventListener('focus', load)
    }
  }, [])

  const activeCount = activeChatTurns.length + (codeAgentRunning && codeTurnId !== null ? 1 : 0)
  const running = activeCount > 0
  const toggleTrust = (): void => {
    if (workspace === null || trustBusy) return
    const next = workspaceTrust === 'trusted' ? 'untrusted' : 'trusted'
    setTrustBusy(true)
    void window.desktopApi.workspace.trustSet({ trust: next }).then((result) => {
      if (result.ok) setWorkspaceTrust(result.data.trust)
    }).finally(() => setTrustBusy(false))
  }

  return (
    // QUIET TOP BAR (rc43): the user asked for a plain black strip — the noisy
    // "WORKSPACE <name> · Idle · Trusted for writes" chips moved INTO the single
    // status pill, and the Command/Stop buttons only render while they can act.
    <header className="trust-bar" role="banner" aria-label={text.trustBarLabel}>
      <button type="button" className="trust-bar-state" data-running={running} data-trust={workspaceTrust} role="status" aria-live="polite" onClick={toggleTrust} disabled={workspace === null || trustBusy} title={workspaceTrust === 'trusted' ? text.trustWorkspaceTrustedHint : text.trustWorkspaceUntrustedHint}>

        <i aria-hidden="true" />
        <strong title={workspace?.path ?? undefined}>{workspaceLoaded ? (workspace?.name ?? text.trustNoWorkspace) : text.trustLoadingWorkspace}</strong>
        <span>{running ? text.trustRunning : text.trustIdle}</span>
        {activeCount > 0 && <small>{activeCount}</small>}
        <small>{workspaceTrust === 'trusted' ? text.trustWorkspaceTrusted : text.trustWorkspaceUntrusted}</small>
      </button>
      {!running && <div className="trust-bar-actions" aria-hidden="true" />}
    </header>
  )
}
