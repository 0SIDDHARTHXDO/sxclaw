// Keyboard-hint model (PRD 13.33). Pure key-cap formatting so the platform mapping is
// stated and tested once. Windows and Linux spell modifiers as words (Ctrl, Shift,
// Alt, Enter, Esc); macOS uses the standard keyboard SYMBOLS (not emoji) for Command,
// Option, Shift, and Control. A shortcut is a list of chords; a chord is a list of
// caps ("Ctrl+Shift+N" → ["Ctrl","Shift","N"]). Sequences like "Esc Esc" are two
// chords. Kbd.tsx renders the returned caps.

export type KbdPlatform = 'mac' | 'other'

// Canonical token → { word for win/linux, symbol for mac }.
const KEY_MAP: Record<string, { word: string; mac: string }> = {
  mod: { word: 'Ctrl', mac: '⌘' }, // "mod" = Ctrl on win/linux, ⌘ on mac
  ctrl: { word: 'Ctrl', mac: '⌃' }, // ⌃
  control: { word: 'Ctrl', mac: '⌃' },
  cmd: { word: 'Win', mac: '⌘' }, // ⌘
  command: { word: 'Win', mac: '⌘' },
  meta: { word: 'Win', mac: '⌘' },
  shift: { word: 'Shift', mac: '⇧' }, // ⇧
  alt: { word: 'Alt', mac: '⌥' }, // ⌥
  option: { word: 'Alt', mac: '⌥' },
  opt: { word: 'Alt', mac: '⌥' },
  enter: { word: 'Enter', mac: '↩' }, // ↩
  return: { word: 'Enter', mac: '↩' },
  esc: { word: 'Esc', mac: 'Esc' },
  escape: { word: 'Esc', mac: 'Esc' },
  tab: { word: 'Tab', mac: '⇥' }, // ⇥
  del: { word: 'Del', mac: '⌦' },
  delete: { word: 'Del', mac: '⌦' },
  backspace: { word: 'Backspace', mac: '⌫' }, // ⌫
  space: { word: 'Space', mac: 'Space' },
  up: { word: 'Up', mac: '↑' },
  down: { word: 'Down', mac: '↓' },
  left: { word: 'Left', mac: '←' },
  right: { word: 'Right', mac: '→' },
  pageup: { word: 'PgUp', mac: 'PgUp' },
  pagedown: { word: 'PgDn', mac: 'PgDn' },
  home: { word: 'Home', mac: 'Home' },
  end: { word: 'End', mac: 'End' },
}

/** Render one key token for the platform. Unknown tokens are upper-cased single
 * letters or passed through verbatim (e.g. "F6", "/"). */
export function formatKey(token: string, platform: KbdPlatform): string {
  const key = token.trim().toLowerCase()
  const mapped = KEY_MAP[key]
  if (mapped) return platform === 'mac' ? mapped.mac : mapped.word
  const raw = token.trim()
  return raw.length === 1 ? raw.toUpperCase() : raw
}

/**
 * Parse a shortcut into chords of caps. Chords are separated by whitespace (a
 * sequence like "Esc Esc"); caps within a chord by "+" (a combo like "Ctrl+N").
 */
export function parseShortcut(shortcut: string, platform: KbdPlatform): string[][] {
  return shortcut
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((chord) =>
      chord
        .split('+')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => formatKey(t, platform)),
    )
    .filter((chord) => chord.length > 0)
}

/** Detect the platform from the runtime, defaulting to "other" off the browser. */
export function detectKbdPlatform(): KbdPlatform {
  if (typeof navigator === 'undefined') return 'other'
  const p = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase()
  return /mac|iphone|ipad|ipod/.test(p) ? 'mac' : 'other'
}
