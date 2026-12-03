import { Camera, LoaderCircle, Pause, Play, RotateCw, Smartphone, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { createDevicePreview, type DevicePreviewState } from './device-preview'

export function CodeDevicePreview({ serial, text, captureRequest = 0 }: {
  serial: string | null
  text: Record<keyof typeof en, string>
  captureRequest?: number
}): React.JSX.Element {
  const [state, setState] = useState<DevicePreviewState>({ serial: null, live: false, busy: false, visible: true, frame: null, error: null })
  const [rotation, setRotation] = useState(0)
  const root = useRef<HTMLElement>(null)
  const controller = useRef<ReturnType<typeof createDevicePreview> | null>(null)
  useEffect(() => {
    const preview = createDevicePreview(async device => {
      const result = await window.desktopApi.codeandroid.screenshot({ serial: device })
      if (!result.ok) throw new Error(result.error.message)
      return result.data
    }, setState)
    controller.current = preview
    let intersecting = true
    const visibility = (): void => preview.setVisible(document.visibilityState === 'visible' && intersecting)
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
  // The prop changes before effects run: never render a previous device's image.
  const frame = state.serial === serial ? state.frame : null
  return <section ref={root} className="code-device-preview" aria-label={text.androidDevicePreview}>
    <header className="code-device-preview-heading">
      <span><Smartphone size={15} aria-hidden="true" />{text.androidDevicePreview}</span>
      <span className="code-device-preview-state" data-live={state.live && state.visible} role="status">
        {state.live ? state.visible ? text.androidPreviewLive : text.androidPreviewPaused : text.androidPreviewSnapshot}
      </span>
    </header>
    <div className="code-device-preview-toolbar">
      <button type="button" className="code-text-button" disabled={serial === null || state.busy} onClick={() => void controller.current?.refresh()}>
        {state.busy ? <LoaderCircle size={14} className="code-spin" /> : <Camera size={14} />}{text.androidScreenshot}
      </button>
      <button type="button" className="code-text-button" disabled={serial === null} aria-pressed={state.live} onClick={() => controller.current?.setLive(!state.live)}>
        {state.live ? <Pause size={14} /> : <Play size={14} />}{state.live ? text.androidPreviewPause : text.androidPreviewStart}
      </button>
      <button type="button" className="code-text-button" disabled={!frame} title={text.androidPreviewRotate} aria-label={text.androidPreviewRotate} onClick={() => setRotation(value => (value + 90) % 360)}><RotateCw size={14} /></button>
      <button type="button" className="code-text-button" disabled={!frame && !state.live} title={text.androidScreenshotClose} aria-label={text.androidScreenshotClose} onClick={() => controller.current?.clear()}><X size={14} /></button>
    </div>
    {state.error && <p className="code-device-preview-error" role="alert">{state.error}</p>}
    {frame ? <div className="code-device-preview-screen" data-rotation={rotation}>
      <img src={`data:image/png;base64,${frame.base64}`} alt={text.androidScreenshotAlt} style={{ transform: `rotate(${rotation}deg)` }} />
    </div> : <div className="code-device-preview-empty"><Smartphone size={28} aria-hidden="true" /><p>{serial === null ? text.androidPreviewSelect : text.androidPreviewReady}</p></div>}
    <footer><span title={serial ?? undefined}>{serial ?? '—'}</span><time>{frame ? new Date(frame.capturedAt).toLocaleTimeString() : ''}</time></footer>
    <p className="code-android-hint">{text.androidPreviewNote}</p>
  </section>
}
