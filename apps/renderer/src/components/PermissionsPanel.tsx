import { useEffect, useRef, useState } from 'react'
import type { PermissionGrant, PermissionGrantScope } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { fill } from '../fill-template'
import { formatDateTime } from './format-datetime'
import { permissionsErrorToSx, type PermissionsOp } from './settingsErrorModel'

type Text = Record<keyof typeof en, string>

/**
 * Access panel (arreui §§34–35): the human-readable face of the durable grant
 * store. It lists every allowance the user chose to remember — each one lets the
 * agent repeat a single exact tool without re-prompting — and lets them revoke
 * one so the next identical action asks for approval again.
 *
 * Truth, not optimism: the list is only ever set from the main process's
 * acknowledged result (both on load and after a revoke), so what the panel shows
 * is exactly what the gateway will honour. The scope WORD is localized (a human
 * classification, RULE B), while the action category is shown as a machine-truth
 * `<code>` reach — the same honest display the approval card uses (law 9). No
 * animation; the list simply swaps to its new state (reduced-motion safe).
 */
export function PermissionsPanel({ text }: { text: Text }): React.JSX.Element {
  const [grants, setGrants] = useState<PermissionGrant[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState<OpError<PermissionsOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : permissionsErrorToSx(error, text)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const scopeLabel = (scope: PermissionGrantScope): string =>
    scope === 'global'
      ? text.permissionsScopeGlobal
      : scope === 'workspace'
        ? text.permissionsScopeWorkspace
        : text.permissionsScopeTask

  const load = async (): Promise<void> => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.desktopApi.permissions.listGrants()
      if (!result.ok) { setError(opError('load', result.error)); return }
      setGrants(result.data.grants)
    } catch { setError(opError('load', text.permissionsError)) }
    finally { lock.current = false; setBusy(false); setLoaded(true) }
  }

  const revoke = async (id: string): Promise<void> => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.desktopApi.permissions.revokeGrant({ id })
      if (!result.ok) { setError(opError('revoke', result.error)); return }
      // Reflect the acknowledged active set, never an optimistic local splice.
      setGrants(result.data.grants)
      setConfirming(null)
      setNotice(text.permissionsRevoked)
    } catch { setError(opError('revoke', text.permissionsError)) }
    finally { lock.current = false; setBusy(false) }
  }

  useEffect(() => { void load() }, [])

  return (
    <section className="permissions-panel" aria-labelledby="permissions-title">
      <h3 id="permissions-title">{text.permissionsTitle}</h3>
      <p className="permissions-description">{text.permissionsDescription}</p>

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          error={errorRecord}
          chrome={errorChrome}
        />
      )}
      {notice !== null && <p role="status">{notice}</p>}
      {busy && !loaded && <p role="status">{text.permissionsLoading}</p>}

      {loaded && grants.length === 0 && <p className="permissions-empty">{text.permissionsEmpty}</p>}

      {grants.length > 0 && (
        <ul className="permissions-list" aria-label={text.permissionsTitle}>
          {grants.map((grant) => (
            <li key={grant.id} className="permissions-grant">
              <div className="permissions-grant-head">
                <span className="permissions-grant-scope">{scopeLabel(grant.scope)}</span>
                <code className="permissions-grant-category" title={text.permissionsCategoryLabel}>{grant.category}</code>
              </div>
              <div className="permissions-grant-tool">
                <span className="permissions-grant-tool-label">{text.permissionsToolLabel}</span>
                <code className="permissions-grant-tool-key">{grant.toolKey}</code>
              </div>
              <small className="permissions-grant-when">
                {fill(text.permissionsGrantedAt, { when: formatDateTime(grant.createdAt) })}
                {' · '}
                {grant.expiresAt === null
                  ? text.permissionsExpiresNever
                  : fill(text.permissionsExpiresAt, { when: formatDateTime(grant.expiresAt) })}
              </small>

              {confirming === grant.id ? (
                <div className="permissions-grant-confirm" role="group" aria-label={text.permissionsRevoke}>
                  <p>{text.permissionsRevokeConfirm}</p>
                  <small>{text.permissionsRevokeConfirmHint}</small>
                  <div className="permissions-grant-actions">
                    <button type="button" className="secondary-button" disabled={busy} onClick={() => setConfirming(null)}>
                      {text.permissionsCancel}
                    </button>
                    <button type="button" className="primary-button approval-danger" disabled={busy} onClick={() => void revoke(grant.id)}>
                      {text.permissionsRevoke}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="permissions-grant-actions">
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { setConfirming(grant.id); setNotice(null) }}>
                    {text.permissionsRevoke}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="permissions-footer">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void load()}>
          {text.permissionsRefresh}
        </button>
      </div>
    </section>
  )
}
