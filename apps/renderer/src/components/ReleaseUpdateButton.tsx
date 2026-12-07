import { ArrowDownToLine, ArrowUpCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { UpdateCheckResult } from '@openassist/shared-contracts'
import type { en } from '../locales/en'

type State = Extract<UpdateCheckResult, { ok: true }>['data']

export function ReleaseUpdateButton({ text }: { text: Record<keyof typeof en, string> }) {
  const [state, setState] = useState<State>()
  const [name, setName] = useState('')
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
      <header><strong id="release-update-title">{text.releaseUpdate}</strong>
        <button type="button" aria-label={text.ideClose} onClick={() => { panel.current?.hidePopover(); button.current?.focus() }}><X size={16}/></button></header>
      <p>{name ? name + ', a new version is available.' : 'A new version is available.'} <b>SXCLAW {state.version}</b></p>
      {state.releaseNotes && <section className="release-notes"><strong>What’s new</strong><p>{state.releaseNotes}</p></section>}
      <p role="status">{downloading ? text.releaseDownloading + ' ' + (state.percent ?? 0) + '%' : ready ? text.releaseReady : state.percent === 0 || state.message.includes('could not') ? text.releaseRetry : text.releaseAvailable}</p>
      {state.total && !downloading ? <small>{mb(state.total)}</small> : null}
      {downloading && <div className="update-transfer"><span>{mb(state.transferred ?? 0)} / {state.total ? mb(state.total) : '…'}</span><span>{mb(state.bytesPerSecond ?? 0)}/s</span></div>}
      {downloading && <progress max="100" value={state.percent ?? 0}/>}
      <button type="button" className="release-action" disabled={downloading} onClick={async () => {
        const result = await window.desktopApi.app.checkUpdates(ready ? 'install' : 'download')
        if (result.ok) setState(result.data)
      }}><ArrowDownToLine size={15}/>{ready ? text.releaseInstall : text.releaseDownload}</button>
    </div>
  </>
}
