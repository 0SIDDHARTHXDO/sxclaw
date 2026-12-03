/**
 * Isolated designer canvas (Session I).
 *
 * The iframe is sandboxed without same-origin access; the only script inside is
 * the loopback bridge served by the preview server. Selection and selection
 * highlights cross a postMessage boundary, never a shared DOM.
 */

import { useEffect, useRef } from 'react'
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
  zoom,
  title,
  onSelect
}: {
  readonly previewUrl: string | null
  readonly selectedId: string | null
  readonly viewport: DesignerViewport
  readonly zoom: number
  readonly title: string
  readonly onSelect: (id: string) => void
}): React.JSX.Element {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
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
  const width = viewport === 'responsive' ? null : VIEWPORT_WIDTHS[viewport]
  return (
    <div className="code-designer-canvas" data-viewport={viewport} data-zoom={zoom}>
      <div className="code-designer-canvas-scroll">
        <div
          className="code-designer-canvas-frame"
          style={width === null
            ? { width: '100%', transform: `scale(${zoom})`, transformOrigin: 'top center' }
            : { width, transform: `scale(${zoom})`, transformOrigin: 'top left' }}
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
  )
}
