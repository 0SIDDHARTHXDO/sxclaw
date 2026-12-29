/**
 * CloudPanel — cloud computers and pairing (Milestones 39–43, M1).
 *
 * Replaces the static "not available" card with the REAL local state machine: the
 * device identity (id + public-key fingerprint), the pairing code flow, revocation and
 * a connect control whose failure names the missing relay. Copy states the limit
 * rather than implying a remote computer exists.
 */

import { useCallback, useEffect, useState } from 'react'
import type { CloudPairingCode, CloudStatus } from '@openassist/shared-contracts'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { HostedAgents } from './HostedAgents'
import { buildErrorChrome } from '../errors/errorStrings'
import type { en } from '../locales/en'

type LocalizedText = Record<keyof typeof en, string>

export function CloudPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [status, setStatus] = useState<CloudStatus | null>(null)
  const [code, setCode] = useState<CloudPairingCode | null>(null)
  const [typedCode, setTypedCode] = useState('')
  const [peerLabel, setPeerLabel] = useState('')
  const [windows, setWindows] = useState(false)
  const [desktopOpened, setDesktopOpened] = useState(false)
  useEffect(() => { void window.desktopApi.app.getInfo().then(info => setWindows(info.ok && info.data.platform === 'win32')) }, [])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ code: string; message: string } | null>(null)
  const chrome = buildErrorChrome(text)

  const load = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.cloud.status()
    if (result.ok) setStatus(result.data)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (action: () => Promise<{ ok: boolean; data?: CloudStatus; error?: { code: string; message: string } }>): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const result = await action()
      if (result.ok && result.data !== undefined) setStatus(result.data)
      else if (!result.ok && result.error !== undefined) {
        setFailure(result.error)
        // A refused action can still have changed persisted state (connect records the
        // relay failure as `error`), so the chips are re-read rather than left stale.
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  const startPairing = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const result = await window.desktopApi.cloud.startPairing()
      if (result.ok) {
        setCode(result.data)
        await load()
      } else setFailure(result.error)
    } finally {
      setBusy(false)
    }
  }

  const pairing = status?.pairing
  const connection = status?.connection

  return (
    <div className="cloud-panel">
      <HostedAgents />
      <section className="cloud-card">
        <h3>{text.rdpTitle}</h3>
        <ol><li>{text.rdpStepOne}</li><li>{text.rdpStepTwo}</li><li>{text.rdpStepThree}</li></ol>
        {windows && <button className="code-primary-button" disabled={busy} onClick={async () => {
          setBusy(true)
          setFailure(null)
          setDesktopOpened(false)
          try {
            const result = await window.desktopApi.cloud.openDesktop()
            if (result.ok) setDesktopOpened(true)
            else setFailure(result.error)
          } catch { setFailure({ code: 'E-CLOUD-CLIENT', message: text.rdpLaunchError }) }
          finally { setBusy(false) }
        }}>{text.rdpLaunch}</button>}
        {desktopOpened && <p role="status">{text.rdpOpened}</p>}
      </section>
      <section className="cloud-card">
        <h3>{text.cloudIdentityTitle}</h3>
        {status?.identity == null ? (
          <p className="cloud-note">{text.cloudIdentityPending}</p>
        ) : (
          <dl className="cloud-facts">
            <div><dt>{text.cloudDeviceLabel}</dt><dd>{status.identity.label}</dd></div>
            <div><dt>{text.cloudDeviceId}</dt><dd className="cloud-mono">{status.identity.deviceId.slice(0, 13)}…</dd></div>
            <div><dt>{text.cloudFingerprint}</dt><dd className="cloud-mono" title={status.identity.publicKey}>{status.identity.fingerprint}</dd></div>
          </dl>
        )}
      </section>

      <section className="cloud-card">
        <h3>{text.cloudPairingTitle}</h3>
        <p className="cloud-note">{text.cloudLocalOnly}</p>
        <p>
          <span className="cloud-state" data-state={pairing?.state ?? 'unpaired'}>{pairing?.state ?? 'unpaired'}</span>
          {pairing?.peerLabel != null && <span className="cloud-peer"> · {pairing.peerLabel}</span>}
        </p>
        {code !== null && pairing?.state !== 'paired' && (
          <div className="cloud-code-block">
            <span className="cloud-code">{code.code}</span>
            <small>{text.cloudCodeExpires.replace('{time}', new Date(code.expiresAt).toLocaleTimeString())}</small>
          </div>
        )}
        {pairing?.state !== 'paired' && (
          <div className="cloud-actions">
            <button className="code-secondary-button" onClick={() => void startPairing()} disabled={busy}>
              {code === null ? text.cloudStartPairing : text.cloudNewCode}
            </button>
          </div>
        )}
        {pairing?.state !== 'paired' && code !== null && (
          <div className="cloud-confirm-row">
            <input
              className="code-inline-input"
              inputMode="numeric"
              maxLength={6}
              placeholder={text.cloudCodePlaceholder}
              value={typedCode}
              aria-label={text.cloudCodePlaceholder}
              onChange={(event) => setTypedCode(event.target.value.replace(/\D/gu, '').slice(0, 6))}
            />
            <input
              className="code-inline-input"
              maxLength={60}
              placeholder={text.cloudPeerPlaceholder}
              value={peerLabel}
              aria-label={text.cloudPeerPlaceholder}
              onChange={(event) => setPeerLabel(event.target.value)}
            />
            <button
              className="code-primary-button"
              disabled={busy || typedCode.length !== 6 || peerLabel.trim().length === 0}
              onClick={() => void run(async () => {
                const result = await window.desktopApi.cloud.confirmPairing({ code: typedCode, peerLabel: peerLabel.trim() })
                if (result.ok) {
                  setCode(null)
                  setTypedCode('')
                  return { ok: true, data: result.data }
                }
                return { ok: false, error: result.error }
              })}
            >
              {text.cloudConfirmPairing}
            </button>
          </div>
        )}
      </section>

      <section className="cloud-card">
        <h3>{text.cloudConnectionTitle}</h3>
        <p className="cloud-note">{text.cloudRelayMissing}</p>
        <p>
          <span className="cloud-state" data-state={connection?.state ?? 'offline'}>{connection?.state ?? 'offline'}</span>
        </p>
        {/* The failure card below carries the same sentence while it is on screen; after
            a reload it is gone, and the persisted reason is all the user has. */}
        {connection?.error != null && failure === null && <p className="cloud-note">{connection.error}</p>}
        <div className="cloud-actions">
          <button
            className="code-secondary-button"
            disabled={busy || pairing?.state !== 'paired'}
            onClick={() => void run(() => window.desktopApi.cloud.connect().then((result) => (result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error })))}
          >
            {text.cloudConnect}
          </button>
          <button className="code-text-button" disabled={busy} onClick={() => void run(() => window.desktopApi.cloud.disconnect().then((result) => (result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error })))}>
            {text.cloudDisconnect}
          </button>
          <button
            className="code-text-button"
            disabled={busy || (pairing?.state !== 'paired' && pairing?.state !== 'awaiting-peer')}
            onClick={() => void run(async () => {
              const result = await window.desktopApi.cloud.revoke()
              setCode(null)
              return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
            })}
          >
            {text.cloudRevoke}
          </button>
        </div>
      </section>

      {failure !== null && (
        <ErrorAnatomy
          key={`${failure.code}\u0000${failure.message}`}
          className="cloud-error"
          error={{ code: failure.code, what: text.cloudErrorTitle, why: failure.message }}
          chrome={chrome}
        />
      )}
    </div>
  )
}
