import { ArrowLeft, Circle, Square, Download, Expand, Shrink, Store, MousePointer2, Camera, LoaderCircle, Pause, Play, RotateCw, Smartphone, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AndroidInteractInput } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { AndroidProfilePanel } from './AndroidProfilePanel'
import { AndroidInspector } from './AndroidInspector'
import { PixelDiff } from './PixelDiff'
import { createDevicePreview, type DevicePreviewState } from './device-preview'

export function CodeDevicePreview({ serial, comparisonSerial, text, phone, packageHint, captureRequest = 0, label = text.androidDevicePreview }: {
  serial: string | null
  comparisonSerial?: string | undefined
  text: Record<keyof typeof en, string>
  captureRequest?: number
  label?: string
  phone?: string | undefined
  packageHint?: string
}): React.JSX.Element {
  const [state, setState] = useState<DevicePreviewState>({ serial: null, live: false, busy: false, visible: true, frame: null, error: null })
  const [baseline,pin]=useState<DevicePreviewState['frame']>(null)
  const [after,compare]=useState<DevicePreviewState['frame']>(null)
  const [rotation, setRotation] = useState(0)
  const [packageId, setPackageId] = useState('')
  const [component, setComponent] = useState('')
  const [interacting, setInteracting] = useState(false)
  const [controlling,setControlling]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const [armed, setArmed] = useState(false)
  const [notice, setNotice] = useState('')
  const session = useRef(0)
  const down = useRef<{x:number; y:number; id:number; stamp:number} | null>(null)
  const root = useRef<HTMLElement>(null)
  const controller = useRef<ReturnType<typeof createDevicePreview> | null>(null)
  function disarm() {
    setControlling(false)
    session.current++
    setInteracting(false)
    setArmed(false)
    down.current=null
  }
  useEffect(() => {
    const preview = createDevicePreview(async device => {
      const result = await window.desktopApi.codeandroid.screenshot({ serial: device })
      if (!result.ok) throw new Error(result.error.message)
      return result.data
    }, setState)
    controller.current = preview
    let intersecting = true
    const visibility = (): void => {
      const visible = document.visibilityState === 'visible' && intersecting
      if (!visible) disarm()
      preview.setVisible(visible)
    }
    const observer = new IntersectionObserver(entries => { intersecting = entries[0]?.isIntersecting ?? false; visibility() })
    if (root.current) observer.observe(root.current)
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', visibility); preview.dispose(); controller.current = null }
  }, [])
  useEffect(() => { controller.current?.select(serial); setRotation(0) }, [serial])
  useEffect(() => {
    if (captureRequest > 0) { root.current?.scrollIntoView({ block: 'nearest' }); void controller.current?.refresh() }
  }, [captureRequest])
  useEffect(() => {
    session.current++
    pin(null);compare(null)
    setPackageId(packageHint ?? '')
    setInteracting(false)
    setArmed(false)
    setNotice('')
    down.current = null
    return () => { session.current++ }
  },[serial,packageHint,phone])
  useEffect(()=>{
    setControlling(false)
    setExpanded(false)
    if (phone && serial) {
      root.current?.scrollIntoView({block:'nearest'})
      void controller.current?.refresh()
    }
  },[phone,serial])
  useEffect(()=>{
    if(!expanded || !phone || !root.current) return
    const panel = root.current
    panel.showPopover()
    function close(e:KeyboardEvent) { if(e.key==='Escape') setExpanded(false) }
    document.addEventListener('keydown',close)
    return ()=>{
      document.removeEventListener('keydown',close)
      if(panel.matches(':popover-open')) panel.hidePopover()
    }
  },[expanded,phone])
  async function interact(input: AndroidInteractInput) {
    if (interacting || !serial) return
    compare(null)
    const request = session.current
    const resume = state.live && (input.action === 'phone' || input.action === 'touch')
    controller.current?.setLive(false)
    if (input.action === 'inspect') {
      down.current = null
      controller.current?.clear()
    }
    setInteracting(true)
    setNotice('')
    try {
      const result = await window.desktopApi.codeandroid.interact(input)
      if (session.current !== request) return
      if (!result.ok) throw new Error(result.error.message)
      controller.current?.present(input.serial,result.data)
      setRotation(0)
      if (input.action !== 'inspect') setControlling(input.action==='phone' || input.action==='touch')
      if(input.action==='phone' && input.command==='install') setNotice('Installed. Open the app from the phone’s app drawer.')
      if (input.action !== 'inspect') setArmed(true)
      if (resume) controller.current?.setLive(true)
    } catch (error) {
      if (session.current === request) {
        setNotice(error instanceof Error ? error.message : 'Check the installed debug app and Logcat.')
        setArmed(false)
        setControlling(false)
      }
    } finally { if (session.current === request) setInteracting(false) }
  }
  function position(event: React.PointerEvent<HTMLImageElement>) {
    const img = event.currentTarget
    const rect = img.getBoundingClientRect()
    if (!img.naturalWidth || !img.naturalHeight || !rect.width || !rect.height) return null
    const ratio = Math.min(rect.width/img.naturalWidth,rect.height/img.naturalHeight)
    const x = Math.floor((event.clientX - rect.left - rect.width/2)/ratio + img.naturalWidth/2)
    const y = Math.floor((event.clientY - rect.top - rect.height/2)/ratio + img.naturalHeight/2)
    return x >= 0 && x < img.naturalWidth && y >= 0 && y < img.naturalHeight ? {x,y} : null
  }
  // The prop changes before effects run: never render a previous device's image.
  const frame = state.serial === serial ? state.frame : null
  const layout = frame?.layout?.packageName === packageId ? frame.layout : undefined
  const canInteract = Boolean(!frame?.layout && armed && frame && !state.busy && !interacting && rotation === 0)
  const validPackage = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/u.test(packageId)
  function send(command: Extract<AndroidInteractInput,{action:'phone'}>['command']) {
    if (phone && serial) void interact({action:'phone',command,serial,avd:phone})
  }
  return <section ref={root} popover={phone && expanded ? 'manual' : undefined} className="code-device-preview" data-phone={phone ? 'embedded':undefined} data-expanded={phone && expanded ? 'true' : undefined} aria-label={label}>
    <header className="code-device-preview-heading">
      <span><Smartphone size={15} aria-hidden="true" />{label}</span>
      <span className="code-device-preview-state" data-live={state.live && state.visible} role="status">
        {state.live ? state.visible ? text.androidPreviewLive : text.androidPreviewPaused : text.androidPreviewSnapshot}
      </span>
    </header>
    <div className="code-device-preview-toolbar">
      <button type="button" className="code-text-button" disabled={serial === null || state.busy || interacting} onClick={() => void controller.current?.refresh()}>
        {state.busy ? <LoaderCircle size={14} className="code-spin" /> : <Camera size={14} />}{text.androidScreenshot}
      </button>
      <button type="button" className="code-text-button" disabled={serial === null || interacting} aria-pressed={state.live} onClick={() => controller.current?.setLive(!state.live)}>
        {state.live ? <Pause size={14} /> : <Play size={14} />}{state.live ? text.androidPreviewPause : text.androidPreviewStart}
      </button>
      <button type="button" className="code-text-button" disabled={!frame || !!layout} title={text.androidPreviewRotate} aria-label={text.androidPreviewRotate} onClick={() => setRotation(value => (value + 90) % 360)}><RotateCw size={14} /></button>
      <button type="button" className="code-text-button" disabled={!frame && !state.live} title={text.androidScreenshotClose} aria-label={text.androidScreenshotClose} onClick={() => {disarm();pin(null);compare(null);controller.current?.clear()}}><X size={14} /></button>
    </div>
    {phone && serial && <section className="sx-phone" aria-label="Built-in Android phone">
      <header><strong>{phone.replace(/_/gu,' ')}</strong>
        <button type="button" aria-label={expanded?'Collapse phone':'Expand phone'} onClick={()=>setExpanded(!expanded)}>
          {expanded?<Shrink size={16}/>:<Expand size={16}/>}
        </button>
      </header>
      <fieldset disabled={interacting}>
        <button type="button" title="Install APKs, a device-specific .apks archive or an .xapk without expansion files" onClick={()=>send('install')}><Download size={15}/>Install APK</button>
        <button type="button" onClick={()=>send('store')}><Store size={15}/>Play Store</button>
      </fieldset>
      <fieldset disabled={interacting}>
        <button type="button" aria-label="Android Back" onClick={()=>send('back')}><ArrowLeft size={16}/></button>
        <button type="button" aria-label="Android Home" onClick={()=>send('home')}><Circle size={15}/></button>
        <button type="button" aria-label="Recent apps" onClick={()=>send('recent')}><Square size={14}/></button>
      </fieldset>
      <p role="status">{interacting?'Waiting for Android…':notice || (armed ? controlling ? 'Tap or swipe the screen. Select Auto-refresh for new frames.' : 'App input active. Select Home to control the phone.' : 'Select Home to enable touch. Install APKs or one compatible APKS/XAPK archive.')}</p>
      {armed && controlling && <button disabled={interacting} type="button" onClick={disarm}>Disable touch</button>}
    </section>}
    {serial && !serial.startsWith('emulator-') && packageHint !== undefined && <details className="sx-emulator-controls">
      <summary>Device performance</summary>
      <fieldset>
        <label>Debug application ID<input value={packageId} maxLength={180} placeholder="com.example.app"
          onChange={event=>setPackageId(event.target.value.trim())}/></label>
        <AndroidProfilePanel key={JSON.stringify([serial,packageId])} serial={serial} other={undefined}
          pkg={packageId} disabled={!validPackage}/>
        <p>Open the debug app on the selected device. Each sample needs approval.</p>
      </fieldset>
    </details>}
    {serial?.startsWith('emulator-') && packageHint !== undefined && <details className="sx-emulator-controls" onToggle={event => {
      if (!event.currentTarget.open && !controlling) disarm()
    }}>
      <summary><MousePointer2 size={15}/> Interactive preview</summary>
      <fieldset disabled={interacting}>
        <label>Debug application ID<input value={packageId} maxLength={180} placeholder="com.example.app" onChange={e=>{disarm();if(frame?.layout) controller.current?.clear();setPackageId(e.target.value.trim())}}/></label>
        <button type="button" className="code-text-button" disabled={!validPackage} onClick={()=>void interact({serial,packageName:packageId,action:'launch'})}>Launch installed app</button>
        <button type="button" className="code-text-button" disabled={!validPackage || state.busy}
          onClick={()=>void interact({serial,packageName:packageId,action:'inspect'})}>Inspect layout</button>
        <AndroidProfilePanel key={JSON.stringify([serial,comparisonSerial,packageId])} serial={serial}
          other={comparisonSerial} pkg={packageId} disabled={!validPackage || interacting}/>
        <label>Compose function<input value={component} maxLength={300} placeholder="com.example.app.HomeKt.HomePreview" onChange={e=>setComponent(e.target.value.trim())}/></label>
        <button type="button" className="code-text-button" disabled={!validPackage || !/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){2,}$/u.test(component)}
          onClick={()=>void interact({serial,packageName:packageId,action:'compose',component})}>Run Compose preview</button>
        <p>Install your debug APK first. For Compose, include ui-tooling in the debug build and enter a no-argument composable, including its Kotlin file class.</p>
        {armed && <button type="button" className="code-text-button" onClick={disarm}>Stop interaction</button>}
      </fieldset>
      <p role="status">{interacting ? 'Waiting for emulator…' : notice || (armed ? rotation ? 'Rotate back to 0° to interact.' : 'Tap or drag on the screen to control this app.' : 'Input off')}</p>
    </details>}
    {state.error && <p className="code-device-preview-error" role="alert">{state.error}</p>}
    {layout && frame ? <AndroidInspector tree={layout} key={frame.capturedAt} image={frame.base64}
      close={()=>{controller.current?.clear(); void controller.current?.refresh()}}/>
      : frame && !frame.layout ? <div className="code-device-preview-screen" data-rotation={rotation}>
      <img draggable={false} data-input={canInteract} onPointerDown={event=>{
        if (!canInteract || !frame || !event.isPrimary || event.button!==0) return
        const point = position(event)
        if (point) {
          event.currentTarget.setPointerCapture(event.pointerId)
          down.current = {...point,id:event.pointerId,stamp:frame.capturedAt}
        }
      }} onPointerCancel={()=>{down.current=null}} onPointerUp={event=>{
        const start = down.current
        down.current = null
        const end = position(event)
        if (!canInteract || !serial || !start || !end || start.id!==event.pointerId || start.stamp!==frame.capturedAt) return
        void interact({serial,...(phone && controlling ? {action:'touch' as const,avd:phone} : {action:'gesture' as const,packageName:packageId}),start:{x:start.x,y:start.y},end,
          width:event.currentTarget.naturalWidth,height:event.currentTarget.naturalHeight})
      }} src={`data:image/png;base64,${frame.base64}`} alt={text.androidScreenshotAlt} style={{ transform: `rotate(${rotation}deg)` }} />
    </div> : <div className="code-device-preview-empty"><Smartphone size={28} aria-hidden="true" /><p>{serial === null ? text.androidPreviewSelect : text.androidPreviewReady}</p></div>}
    {frame && !frame.layout && state.serial===serial && <details className="sx-frame-compare" onToggle={event=>{
      if(!event.currentTarget.open){pin(null);compare(null)}
    }}>
      <summary>Compare screen captures</summary>
      <p className="code-android-hint">Pin one frame, interact with the app, then compare. Closing this section clears both frames from memory.</p>
      <div className="code-device-preview-toolbar">
        <button className="code-text-button" type="button" disabled={interacting || state.busy}
          onClick={()=>{pin(frame);compare(null)}}>{baseline?'Replace baseline':'Pin baseline'}</button>
        <button className="code-text-button" type="button" disabled={!baseline||baseline===frame||interacting||state.busy}
          onClick={()=>compare(frame)}>Compare current frame</button>
        {baseline && <button className="code-text-button" type="button" onClick={()=>{pin(null);compare(null)}}>Clear pair</button>}
      </div>
      {baseline && <p className="code-android-hint">Baseline {new Date(baseline.capturedAt).toLocaleTimeString()}
        {after&&' · Compared '+new Date(after.capturedAt).toLocaleTimeString()}</p>}
      {baseline && after && <PixelDiff current={after.base64} baseline={baseline.base64}/>}
    </details>}
    <footer><span title={serial ?? undefined}>{serial ?? '—'}</span><time>{frame ? new Date(frame.capturedAt).toLocaleTimeString() : ''}</time></footer>
    <p className="code-android-hint">{text.androidPreviewNote}</p>
  </section>
}
