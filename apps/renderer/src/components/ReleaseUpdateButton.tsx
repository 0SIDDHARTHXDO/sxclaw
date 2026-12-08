import { ArrowDownToLine, ArrowUpCircle, CheckCheck, LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { UpdateCheckResult } from '@openassist/shared-contracts'
import type { en } from '../locales/en'

type State = Extract<UpdateCheckResult, { ok: true }>['data']

export function ReleaseUpdateButton({ text }: { text: Record<keyof typeof en, string> }) {
  const [state, setState] = useState<State>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let active = true
    const refresh = async (action: 'check' | 'status') => {
      try {
        const result = await window.desktopApi.app.checkUpdates(action)
        if (active && result.ok) setState(result.data)
      } catch { /* Offline startup and renderer teardown are both recoverable. */ }
    }
    const check = () => void refresh('check')
    const status = () => void refresh('status')
    check()
    const schedule = window.setInterval(check, 5 * 60_000)
    let lastFocusCheck = Date.now()
    const onFocus = () => {
      if (Date.now() - lastFocusCheck < 60_000) return
      lastFocusCheck = Date.now()
      check()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', check)
    window.addEventListener('sxclaw:update-checked', status)
    return () => {
      active = false
      window.clearInterval(schedule)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', check)
      window.removeEventListener('sxclaw:update-checked', status)
    }
  }, [])
  useEffect(() => {
    if (state?.phase !== 'downloading' && state?.phase !== 'ready') return
    let active = true
    const timer = window.setInterval(async () => {
      const result = await window.desktopApi.app.checkUpdates('status').catch(() => null)
      if (active && result?.ok) setState(result.data)
    }, state.phase === 'ready' ? 2500 : 500)
    return () => { active = false; clearInterval(timer) }
  }, [state?.phase])
  const announced = useRef('')
  useEffect(() => {
    if (state?.phase !== 'available' || announced.current === state.version) return
    announced.current = state.version
    if (sessionStorage.getItem('sxclaw-release-announced') === state.version) return
    sessionStorage.setItem('sxclaw-release-announced', state.version)
    panel.current?.showPopover?.()
  }, [state?.phase, state?.version])
  const mb = (bytes: number) => (bytes / 1_000_000).toLocaleString(undefined,{maximumFractionDigits:1}) + ' MB'
  if (!state?.phase || !['available','downloading','ready'].includes(state.phase)) return null
  const downloading = state.phase === 'downloading'
  const ready = state.phase === 'ready'
  const notes = (state.releaseNotes ?? '').split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !/^SXCLAW\s+v?\d+(?:\.\d+)+(?:\s+for Windows)?$/i.test(line))
    .map(line => line.replace(/^[•*-]\s+/, ''))
  const retry = actionError || state.percent === 0 || state.message.includes('could not')
  const request = async () => {
    if (busy || downloading) return
    setBusy(true)
    setActionError(false)
    try {
      const result = await window.desktopApi.app.checkUpdates(ready ? 'install' : 'download')
      if (result.ok) setState(result.data)
      else setActionError(true)
    } catch { setActionError(true) }
    finally { setBusy(false) }
  }
  return <>
    <button type="button" className="rail-button release-update-button" ref={button}
      aria-label={text.releaseUpdate + ' ' + state.version} title={text.releaseUpdate + ' · ' + state.version}
      onClick={() => {
        setName('')
        void window.desktopApi.profile.get().then(result => {
          if (result.ok && result.data.displayName !== 'You') setName(result.data.displayName)
        }).catch(() => {})
      }}
      popoverTarget="release-update-panel"><ArrowUpCircle size={19}/><small>{text.releaseBadge}</small></button>
    <div id="release-update-panel" ref={panel} popover="auto" className="release-update-panel"
      role="dialog" aria-labelledby="release-update-title">
      <header>
        <span className="release-symbol" aria-hidden="true">{ready ? <CheckCheck/> : <ArrowUpCircle/>}</span>
        <div className="release-heading"><span id="release-update-title">{text.releaseUpdate}</span><strong>SXCLAW {state.version}</strong></div>
        <button className="release-close" type="button" aria-label={text.ideClose} onClick={() => { panel.current?.hidePopover(); button.current?.focus() }}><X size={18}/></button>
      </header>
      {notes.length > 0 && <section className="release-notes" aria-label={text.releaseHighlights} tabIndex={0}>
        <h3>{text.releaseHighlights}</h3><ul>{notes.map((note,index)=><li key={index}>{note}</li>)}</ul>
      </section>}
      <footer>
        <div className="release-meta">
          <span role="status">{actionError ? text.releaseActionFailed : downloading ? text.releaseDownloading + ' ' + (state.percent ?? 0) + '%' : ready ? text.releaseReady : retry ? text.releaseRetry : (name ? name + ', ' : '') + text.releaseAvailable}</span>
          {!!state.total && !downloading && <small>{mb(state.total)}</small>}
        </div>
        {downloading && <><progress aria-label={text.releaseDownloading} max="100" value={state.percent ?? 0}/>
          <div className="update-transfer"><span>{mb(state.transferred ?? 0)} / {state.total ? mb(state.total) : '…'}</span><span>{mb(state.bytesPerSecond ?? 0)}/s</span></div></>}
        <button type="button" className="release-action" disabled={downloading || busy} aria-busy={downloading || busy} onClick={() => void request()}>
          {downloading || busy ? <LoaderCircle className="release-spinner" size={17}/> : ready ? <CheckCheck size={17}/> : <ArrowDownToLine size={17}/>}
          {downloading ? text.releaseDownloading : ready ? text.releaseInstall : text.releaseDownload}
        </button>
      </footer>
    </div>
  </>
}
