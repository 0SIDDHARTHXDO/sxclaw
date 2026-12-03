// Shortcut recorder for the Keyboard settings (PRD §11.9 point 9). Resting, it shows the current
// chord with <Kbd>. Click (or Enter/Space) puts it into "Press keys…" capture: the next non-modifier
// keydown becomes a chord via eventToChord and is reported to the parent, which runs conflict
// detection; Esc or blur cancels. Pure display + capture — the parent owns the binding + conflicts.
import { useEffect, useRef, useState } from 'react'
import { Kbd } from '../primitives/Kbd'
import { eventToChord } from './settingsModel'

export interface ShortcutRecorderProps {
  keys: string
  onCapture: (chord: string) => void
  label?: string
  disabled?: boolean
  className?: string
}

export function ShortcutRecorder(props: ShortcutRecorderProps): React.JSX.Element {
  const { keys, onCapture, label, disabled = false, className } = props
  const [recording, setRecording] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)

  useEffect(() => { if (recording) ref.current?.focus() }, [recording])

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (!recording) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRecording(true) }
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') { setRecording(false); return }
    const chord = eventToChord({
      key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey,
    })
    if (chord) { onCapture(chord); setRecording(false) }
  }

  const cls = ['ap-kbd-recorder', recording ? 'is-recording' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <button
      ref={ref}
      type="button"
      className={cls}
      disabled={disabled}
      aria-label={label ? `${label}: ${recording ? 'press keys' : (keys || 'not set')}` : undefined}
      onClick={() => !disabled && setRecording(true)}
      onKeyDown={onKeyDown}
      onBlur={() => setRecording(false)}
    >
      {recording
        ? <span className="ap-kbd-recorder-prompt t-mono-xs">Press keys…</span>
        : keys.trim()
          ? <Kbd keys={keys} size="small" />
          : <span className="ap-kbd-recorder-empty t-mono-xs">Not set</span>}
    </button>
  )
}
