// Launch button (PRD §9.3, §13.5 sub-component). A 40×40 primary control at the bottom-
// right of the intent row: an arrow built from the aperture arc in text.onAccent on
// action.primary.bg, disabled (surface.pressed) while the intent is empty, pressed while
// launching. Carries the §7 pointer-proximity radial highlight (a white-8% child that
// follows the pointer). Copy/aria come from launchButtonAriaLabel in composerModel.
import { useCallback, useRef } from 'react'
import { launchButtonAriaLabel } from './composerModel'

export interface LaunchButtonProps {
  enabled: boolean
  launching?: boolean
  onLaunch: () => void
  className?: string
}

// The launch glyph: an upward arrow whose shaft springs from a shallow aperture arc.
function LaunchGlyph(): React.JSX.Element {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="ap-launch-glyph">
      <path d="M12 20V6.5" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
      <path d="M6.5 12L12 6L17.5 12" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 20a6 6 0 0 1 12 0" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" opacity={0.4} />
    </svg>
  )
}

export function LaunchButton({ enabled, launching = false, onLaunch, className }: LaunchButtonProps): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>): void => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--ap-hx', `${e.clientX - r.left}px`)
    el.style.setProperty('--ap-hy', `${e.clientY - r.top}px`)
  }, [])
  return (
    <button
      ref={ref}
      type="button"
      className={`ap-launch${launching ? ' is-launching' : ''}${className ? ` ${className}` : ''}`}
      disabled={!enabled || launching}
      aria-label={launchButtonAriaLabel(enabled, launching)}
      title="Launch (Enter)"
      onPointerMove={onPointerMove}
      onClick={onLaunch}
    >
      <span className="ap-launch-halo" aria-hidden="true" />
      <LaunchGlyph />
    </button>
  )
}
