import { Copy, Minus, Square, X } from 'lucide-react'
import { BrandMark } from './BrandMark'
import { useEffect, useState } from 'react'

/**
 * FRAMELESS CUSTOM TITLE BAR (titleBarStyle: 'hidden' on the BrowserWindow).
 *
 * Replaces the native white Windows title bar with a charcoal strip that blends
 * into the shell chrome: brand on the left, the three window controls on the
 * right. The whole strip drags the window; the buttons are no-drag. Closing
 * runs the SAME unsaved-editor handshake as the native close button.
 *
 * Window-chrome aria labels are intentionally plain English: this strip renders
 * before any locale context exists (it wraps the auth gate too), matching how
 * OS-drawn title bars behave for every app.
 */
export function TitleBar(): React.JSX.Element {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => window.desktopApi.window.onMaximizeState(setMaximized), [])

  return (
    <div
      className="title-bar"
      onDoubleClick={() => { void window.desktopApi.window.maximizeToggle() }}
    >
      <div className="title-bar-brand">
        <span className="title-bar-mark"><BrandMark /></span>
        <span className="title-bar-name">SXCLAW</span>
      </div>
      <div className="title-bar-controls" role="group" aria-label="Window controls">
        <button
          type="button"
          className="tb-btn"
          aria-label="Minimize"
          onClick={() => { void window.desktopApi.window.minimize() }}
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="tb-btn"
          aria-label={maximized ? 'Restore' : 'Maximize'}
          onClick={() => { void window.desktopApi.window.maximizeToggle() }}
        >
          {maximized ? <Copy size={11} /> : <Square size={11} />}
        </button>
        <button
          type="button"
          className="tb-btn tb-close"
          aria-label="Close"
          onClick={() => { void window.desktopApi.window.close() }}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
