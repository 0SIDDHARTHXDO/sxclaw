/**
 * Isolated designer canvas (Session I).
 *
 * The iframe is sandboxed without same-origin access; the only script inside is
 * the loopback bridge served by the preview server. Selection and selection
 * highlights cross a postMessage boundary, never a shared DOM.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { VIEWPORT_WIDTHS, type DesignerViewport } from './designer-store'

interface BridgeMessage {
  readonly source?: unknown
  readonly type?: unknown
  readonly id?: unknown
}

export function CodeDesignerCanvas({
  previewUrl,
  selectedId,
  viewport,
  fit = false,
  zoom,
  title,
  onSelect
}: {
  readonly previewUrl: string | null
  readonly selectedId: string | null
  readonly viewport: DesignerViewport
  readonly fit?: boolean
  readonly zoom: number
  readonly title: string
  readonly onSelect: (id: string) => void
}): React.JSX.Element {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [available, resize] = useState(0)
  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) resize(Math.floor(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [previewUrl])
  const sendHighlight = (id: string | null): void => {
    const frame = iframeRef.current?.contentWindow
    if (frame === null || frame === undefined) return
    frame.postMessage({ source: 'sxclaw-designer', type: 'highlight', id }, '*')
  }

  useEffect(() => {
    sendHighlight(selectedId)
  }, [selectedId, previewUrl])

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== iframeRef.current?.contentWindow) return
      const data = event.data as BridgeMessage | null
      if (data === null || data.source !== 'sxclaw-designer') return
      if (data.type === 'ready') sendHighlight(selectedId)
      else if (data.type === 'select' && typeof data.id === 'string') onSelect(data.id)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [onSelect, selectedId])

  if (previewUrl === null) {
    return (
      <div className="code-designer-canvas code-designer-canvas--empty" role="status">
        The designer preview is not available for this document.
      </div>
    )
  }
  const width = viewport === 'responsive' ? Math.max(1,available) : VIEWPORT_WIDTHS[viewport]
  const scale = fit && available ? Math.min(1, available/width)*zoom : zoom
  const height = viewport === 'mobile' ? 844 : viewport === 'tablet' ? 1180 : 800
  return (
    <div className="code-designer-canvas" data-viewport={viewport} data-zoom={zoom}>
      {fit && <div className="code-designer-size">{width} × {height} px · {Math.round(scale*100)}%</div>}
      <div ref={scrollRef} className="code-designer-canvas-scroll">
        <div className="code-designer-bounds" style={{width: Math.ceil(width*scale), height: Math.ceil(height*scale)}}>
        <div
          className="code-designer-canvas-frame"
          style={{width, height, transform: `scale(${scale})`, transformOrigin: 'top left'}}
        >
          <iframe
            ref={iframeRef}
            key={previewUrl}
            src={previewUrl}
            title={title}
            className="code-designer-frame"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
          />
        </div>
        </div>
      </div>
    </div>
  )
}
