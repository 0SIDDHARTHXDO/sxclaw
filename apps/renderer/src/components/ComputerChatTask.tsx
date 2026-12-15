import { createPortal } from 'react-dom'
import { ModelCapabilityCheck } from './ModelCapabilityCheck'
import { parseChoices } from '../chat-choices'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import type { ComputerUseSnapshot } from '@openassist/shared-contracts'
import type { ModelChoice } from '../chat-options'
import './ComputerChatTask.css'

const apps = ['notepad.exe', 'msedge.exe', 'chrome.exe', 'firefox.exe', 'wordpad.exe', 'winword.exe', 'whatsapp.exe', 'powerpnt.exe', 'mspaint.exe', 'photoshop.exe', 'resolve.exe', 'brave.exe'] as const
const labels = ['Notepad', 'Edge', 'Chrome', 'Firefox', 'WordPad', 'Microsoft Word', 'WhatsApp', 'PowerPoint', 'Paint', 'Photoshop', 'DaVinci Resolve', 'Brave']
const activeStates = new Set(['consent', 'planning', 'running', 'paused', 'awaiting_user', 'recovering'])

export function ComputerChatTask({ open, commandRef, hasFiles, draft, models, modelRef, onModelChange, readOnly, onStarted, onClose, onDraft }: {
  open: boolean
  commandRef: Ref<{ send: () => void }>
  hasFiles: boolean
  draft: string
  models: readonly ModelChoice[]
  modelRef: string | null
  onModelChange: (id: string) => void
  readOnly: boolean
  onDraft: (task: string) => void
  onStarted: (task: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<ComputerUseSnapshot | null>(null)
  const operator = modelRef ?? ''
  const [keepProgress, setKeepProgress] = useState(false)
  const [background, setBackground] = useState(false)
  const [minutes, setMinutes] = useState(0)
  const [autonomy, setAutonomy] = useState(0)
  const [steps, setSteps] = useState(0)
  const [note, setNote] = useState('')
  const [appAccess, setAppAccess] = useState<'all' | 'ask'>('ask')
  const [allowed, setAllowed] = useState<string[]>(['notepad.exe'])
  const [extraApps, setExtraApps] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [frame, setFrame] = useState('')
  const [showFrame, setShowFrame] = useState(true)
  const [result, setResult] = useState('')
  const selectedModel = models.find(item => item.id === operator)
  const [now, setNow] = useState(Date.now)
  const question = snapshot?.state === 'awaiting_user' && snapshot.currentAction ? parseChoices(snapshot.currentAction) : null
  const busy = useRef(false)
  const active = activeStates.has(snapshot?.state ?? '')
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  useEffect(() => {
    let mounted = true
    let received = false
    const off = window.desktopApi.computerUse.onEvent(event => {
      if (event.type !== 'status') return
      received = true
      setSnapshot(event.snapshot)
      if (['completed', 'failed', 'aborted'].includes(event.snapshot.state))
        setResult(event.snapshot.error || event.snapshot.summary || event.snapshot.state)
    })
    void window.desktopApi.computerUse.getStatus().then(reply => {
      if (!mounted || !reply.ok) return
      if (!received) setSnapshot(reply.data)
      setAutonomy(reply.data.autonomyLevel)
      setNote(reply.data.standingNote)
      setAppAccess(reply.data.appAccessMode)
    }).catch(() => { if (mounted) setError('Could not read desktop permissions. Reopen this panel to retry.') })
    return () => { mounted = false; off() }
  }, [])
  useEffect(() => {
    setFrame('')
    if (snapshot?.backgroundOnly || !open || !active || !showFrame || !snapshot?.sessionId) return
    let stopped = false
    let timer: number | undefined
    const read = async (): Promise<void> => {
      try {
        const reply = await window.desktopApi.computerUse.getView()
        if (!stopped && reply.ok) setFrame(reply.data.pngBase64 ?? '')
      } finally {
        if (!stopped) timer = window.setTimeout(() => void read().catch(() => {}), 900)
      }
    }
    void read().catch(() => {})
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [open, active, snapshot?.sessionId, snapshot?.backgroundOnly, showFrame])
  const start = async (): Promise<void> => {
    if (busy.current || active) return
    if (readOnly) { setError('Select Ask every time in chat permissions before starting a desktop task.'); return }
    if (hasFiles) { setError('Remove file attachments before sending a Computer Use task.'); return }
    if (!snapshot) { setError('Desktop permissions are loading. Try Send again.'); return }
    if (!draft.trim() || draft.trim().length > 4000) { setError('Enter a task of 1 to 4,000 characters.'); return }
    const browser = /\b(chrome|edge|firefox|brave)\b/i.exec(draft)?.[1]?.toLowerCase()
    const requested = browser === 'edge' ? 'msedge.exe' : browser ? browser + '.exe' : null
    const browserTask = /\b(?:youtube|you tube|yt|browser|new tab)\b|यूट्यूब/iu.test(draft)
    if (!background && browserTask && (requested ? !allowed.includes(requested)
      : !allowed.some(exe => ['chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe'].includes(exe)))) {
      setError('Open Operator settings and allow ' + (requested ?? 'your browser') + ' for this task.' +
        (selectedModel ? '' : ' Choose an operator model for multi-step work.'))
      return
    }
    busy.current = true
    setPending(true); setError(''); setResult('')
    try {
      if (!snapshot.enabled || note !== snapshot.standingNote || appAccess !== snapshot.appAccessMode) {
        const enabled = await window.desktopApi.computerUse.updateSettings({ enabled: true, standingNote: note, appAccessMode: appAccess })
        if (!enabled.ok) { setError(enabled.error.message); return }
      }
      const reply = await window.desktopApi.computerUse.start({
        task: draft.trim(), ...(operator ? { operatorModel: operator } : {}),
        ...(minutes ? { maxDurationMs: minutes * 60_000 } : {}),
        autonomyLevel: autonomy, allowedApps: background ? [] : allowed, backgroundOnly: background, keepProgress, ...(steps ? { maxSteps: steps } : {})
      })
      if (reply.ok) onStarted(draft)
      else setError(reply.error.message)
    } catch { setError('The desktop service could not start this task. Try again.') }
    finally { busy.current = false; setPending(false) }
  }
  const send = (): void => {
    if (!active) { void start(); return }
    if (!draft.trim() || busy.current) return
    if (draft.trim().length > 2000) { setError('Use at most 2,000 characters for guidance.'); return }
    busy.current = true
    void window.desktopApi.computerUse.guide({text:draft.trim()}).then(reply => {
      if (reply.ok) onStarted(draft)
      else setError(reply.error.message)
    }).catch(() => setError('Could not send guidance.')).finally(() => { busy.current = false })
  }
  useImperativeHandle(commandRef, () => ({ send }))
  const control = async (action: 'stop' | 'pause' | 'resume'): Promise<void> => {
    try {
      const reply = await window.desktopApi.computerUse.control({ action })
      if (!reply.ok) setError(reply.error.message)
    } catch { setError('The desktop service could not receive the control.') }
  }
  const statusMessage = error || (active ? (question?.prose ?? snapshot?.currentAction ?? snapshot?.state) : pending ? 'Waiting for permission…' : result)
  const status = statusMessage?.includes('404')
    ? statusMessage + ' Open Operator settings and check that the provider offers the selected model at its configured URL.'
    : statusMessage
  return <>{status && <p className="computer-chat-status" role={error ? 'alert' : 'status'}>{status}</p>}
    {open && createPortal(<section className="computer-chat-task" aria-label="Desktop task">
    <header><strong>Computer Use</strong><span>{active ? snapshot?.state : 'Task permissions'}</span>
      <button type="button" onClick={onClose}>Close</button></header>
    {active ? <>
      <div role="status">{snapshot?.task} · {question?.prose ?? snapshot?.currentAction ?? 'Waiting for approval'}</div>
      {snapshot?.startedAt && snapshot.deadlineAt && <small>{snapshot.state === 'awaiting_user' ? 'Waiting for you' : snapshot.currentAction === 'wait' ? 'Waiting for a result' : 'Session'} · {Math.max(0,Math.floor((now-snapshot.startedAt)/60000))} min elapsed · {Math.max(0,Math.ceil((snapshot.deadlineAt-now)/60000))} min left</small>}
      {snapshot?.goal && snapshot.goal.total > 1 && <small>{snapshot.goal.completed} of {snapshot.goal.total} goals verified</small>}
      {snapshot?.lastVerifiedAction && <small>Last verified action · {snapshot.lastVerifiedAction}</small>}
      <div className="computer-task-actions">
        {!snapshot?.backgroundOnly && <button type="button" onClick={() => setShowFrame(value => !value)}>{showFrame ? 'Hide screen' : 'Show screen'}</button>}
        {snapshot?.sessionId && <button type="button" onClick={() => void control(snapshot.state === 'paused' ? 'resume' : 'pause')}>{snapshot.state === 'paused' ? 'Resume' : 'Pause'}</button>}
        <button type="button" onClick={() => void control('stop')}>Stop task</button>
      </div>
      {!snapshot?.backgroundOnly && showFrame && frame && <img src={'data:image/png;base64,' + frame} alt="Most recent screen observed by the operator" />}
      {question && <div className="computer-task-actions">{question.choices.map(choice =>
        <button key={choice} onClick={() => { onDraft(choice); onClose() }}>{choice}</button>)}</div>}
    </> : <>
      {result && <div role="status">{result}</div>}
      {snapshot?.taskReport && <details><summary>Task report</summary>
        <pre className="desktop-task-report">{snapshot.taskReport}</pre>
        <button type="button" onClick={() => {
          const url = URL.createObjectURL(new Blob([snapshot.taskReport ?? ''], {type: 'text/plain;charset=utf-8'}))
          const link = document.createElement('a')
          link.href = url
          link.download = 'SXCLAW-desktop-report.txt'
          link.click()
          window.setTimeout(() => URL.revokeObjectURL(url), 15000)
        }}>Save report</button>
      </details>}
      <p className="computer-chat-intro">Write your task in the chat box and press Send. Press F4 to stop.</p>
      {hasFiles && <p role="alert">Remove chat attachments and file references before starting a desktop task.</p>}
      <div className="operator-preferences">
      <label className="operator-background"><input type="checkbox" checked={background} onChange={event => setBackground(event.target.checked)} />
        <span><strong>Work in the background</strong><small>Read public pages, compare sources and edit selected media without sharing your screen or controlling your mouse.</small></span>
      </label>
      <label className="operator-background"><input type="checkbox" checked={keepProgress} onChange={event => setKeepProgress(event.target.checked)} />
        <span><strong>Save progress on this PC</strong><small>Resume within 7 days by sending the same task here with the same app permissions and this option on. You’ll review the last step first.</small></span>
      </label>
      {!background && <details><summary>Teach a workflow</summary>
        <p>Select the apps below. Send “Teach workflow” in chat. Focus a button or menu item, then press Ctrl+Shift and the mark key shown in the status bar (usually F8). Wait for the count to increase.</p>
        <p>Press Ctrl+Shift and the end key (usually F9) to review up to 20 labels. Saving replaces the workflow for this account and workspace. No typed values or screenshots are saved by this tool.</p>
        <div className="computer-task-actions">
          {['Teach workflow','Use my workflow to ','Forget workflow'].map(command => <button type="button" key={command} onClick={() => { onDraft(command); onClose() }}>{command.endsWith(' ') ? 'Use workflow' : command}</button>)}
        </div>
      </details>}
      {!background && <><details><summary>Check a signed-in account</summary>
        <p>Choose the browser you already use, then review the task. Complete any sign-in directly in the site.</p>
        {Object.entries({Gmail:'https://mail.google.com/', YouTube:'https://www.youtube.com/feed/subscriptions', WhatsApp:'https://web.whatsapp.com/'}).map(([service,url]) =>
          <button key={service} type="button" onClick={() => onDraft('Using my selected browser, open ' + url + ' and check whether ' + service + ' is signed in. Report only the sign-in state. Do not open private messages, send anything, or change my account.')}>{service}</button>)}
      </details>
      <p>Vision models receive screen snapshots. Text models use window titles and accessible controls. Choose the apps it may control for this task. Press F4 to stop. If a website requests a password or verification code, complete sign-in yourself and tell the operator when to continue.</p></>}
      <label>{background ? 'Worker model' : 'Screen operator'} <select value={operator} onChange={event => onModelChange(event.target.value)}>
        <option disabled value="">Choose an operator model</option>
        {models.map(model => <option key={model.id} value={model.id}>{model.label} · {model.model}</option>)}
      </select></label>
      {selectedModel && <ModelCapabilityCheck key={operator} id={selectedModel.providerId} model={selectedModel.model} saved={selectedModel.verification} />}
      {!background && <><div className="computer-task-actions">{[...apps, ...extraApps].map((app, i) => <label key={app}><input type="checkbox" checked={allowed.includes(app)} disabled={!allowed.includes(app) && allowed.length >= 16} onChange={event => { const checked = event.target.checked; setAllowed(current => checked ? [...current, app] : current.filter(id => id !== app)) }} />{labels[i] ?? app}</label>)}</div>
      <details><summary>Another desktop app</summary><form onSubmit={event => {
        event.preventDefault()
        const exe = extra.trim().toLowerCase()
        if (!/^[a-z0-9][a-z0-9 _.()-]*\.exe$/iu.test(exe) || exe.length > 100) { setError('Enter an executable name, for example paintdotnet.exe.'); return }
        if (!apps.some(app => app === exe) && !extraApps.includes(exe)) setExtraApps(current => [...current, exe])
        setAllowed(current => current.includes(exe) ? current : [...current, exe])
        setExtra(''); setError('')
      }}><input aria-label="Application executable name" placeholder="Application.exe" value={extra} onChange={event => setExtra(event.target.value)} /><button disabled={!extra.trim() || allowed.length >= 16}>Add app</button></form></details></>}
      <label>Session time limit <select value={minutes} onChange={event => setMinutes(Number(event.target.value))}>
        <option value={0}>Use saved limit</option>
        {[10, 30, 60, 90, 120].map(value => <option key={value} value={value}>{value} minutes</option>)}
      </select></label>
      <label>Approvals <select value={autonomy} onChange={event => setAutonomy(Number(event.target.value))}>
        {['Confirm every step', 'Confirm risky steps', 'Confirm launches and code', 'Confirm dangerous actions'].map((label,i) => <option key={label} value={i}>{label}</option>)}
      </select></label>
      {!background && <label>App access <select value={appAccess} onChange={event => setAppAccess(event.target.value === 'all' ? 'all' : 'ask')}>
        <option value="ask">Ask before opening an app</option><option value="all">Use any app on this PC</option>
      </select></label>}
      <label>Action limit <select value={steps} onChange={event => setSteps(Number(event.target.value))}>
        <option value={0}>Use saved limit</option>{[20,40,80,120,200].map(n => <option key={n} value={n}>{n} steps</option>)}
      </select></label>
      <label>Standing instructions<textarea rows={2} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></label>
      </div>
      {readOnly && <p>Switch back to chat and choose Ask every time in permissions to start a desktop task.</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>, document.body)}</>
}
