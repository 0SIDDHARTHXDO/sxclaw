// Kbd hint (PRD 13.33). Renders a shortcut as individual key caps. Windows/Linux use
// words, macOS symbols (kbdModel). Sequences ("Esc Esc") render as separate chords
// with a small gap; combos ("Ctrl+N") render as adjacent caps. Small variant (menus,
// tooltips): 16 px, no border, text.tertiary. Icon-only names are also aria-labels
// elsewhere, so a Kbd is decorative unless given a label.
import { detectKbdPlatform, parseShortcut, type KbdPlatform } from './kbdModel'

export interface KbdProps {
  /** A shortcut string, e.g. "Ctrl+Shift+N" or "Esc Esc". */
  keys: string
  /** "small" for menus/tooltips (16 px, borderless, tertiary). */
  size?: 'default' | 'small'
  /** Force a platform mapping; defaults to the detected one. */
  platform?: KbdPlatform
  /** When set, the group is announced as one label instead of being decorative. */
  label?: string
  className?: string
}

export function Kbd({ keys, size = 'default', platform, label, className }: KbdProps): React.JSX.Element {
  const plat = platform ?? detectKbdPlatform()
  const chords = parseShortcut(keys, plat)
  const aria = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  return (
    <span className={`ap-kbd${size === 'small' ? ' ap-kbd--small' : ''}${className ? ` ${className}` : ''}`} {...aria}>
      {chords.map((chord, ci) => (
        <span className="ap-kbd-chord" key={ci}>
          {chord.map((cap, ki) => (
            <kbd className="ap-kbd-cap" key={ki}>
              {cap}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  )
}
