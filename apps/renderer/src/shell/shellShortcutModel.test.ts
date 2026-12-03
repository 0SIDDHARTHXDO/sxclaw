// §12.7 global shortcut resolver tests. Pure/node: asserts each owned chord maps to the honest Shell action
// and that every unowned / modifier-mismatched chord falls through to null (so it can't shadow inputs or the
// chords the Shell handles itself). No DOM, no Date.now.
import { describe, expect, it } from 'vitest'
import { resolveShortcut, type KeyChord } from './shellShortcutModel'

const chord = (key: string, mods: Partial<Omit<KeyChord, 'key'>> = {}): KeyChord => ({
  key,
  ctrl: mods.ctrl ?? true,
  shift: mods.shift ?? false,
  alt: mods.alt ?? false,
})

describe('resolveShortcut — Ctrl+1..9 navigation', () => {
  it('maps each digit to its Rail screen in order', () => {
    const expected: Record<string, string> = {
      '1': 'command', '2': 'tasks', '3': 'computer', '4': 'files', '5': 'context',
      '6': 'automations', '7': 'skills', '8': 'agents', '9': 'models',
    }
    for (const [key, screen] of Object.entries(expected)) {
      expect(resolveShortcut(chord(key))).toEqual({ kind: 'navigate', screen })
    }
  })
  it('does not treat Ctrl+0 as a screen (that is zoom-reset, not owned here)', () => {
    expect(resolveShortcut(chord('0'))).toBeNull()
  })
})

describe('resolveShortcut — the other owned chords', () => {
  it('Ctrl+, opens Settings', () => {
    expect(resolveShortcut(chord(','))).toEqual({ kind: 'navigate', screen: 'settings' })
  })
  it('Ctrl+N routes a new task to the Command Center (case-insensitive)', () => {
    expect(resolveShortcut(chord('n'))).toEqual({ kind: 'navigate', screen: 'command' })
    expect(resolveShortcut(chord('N'))).toEqual({ kind: 'navigate', screen: 'command' })
  })
  it('Ctrl+L focuses the Composer via the Command Center (case-insensitive)', () => {
    expect(resolveShortcut(chord('l'))).toEqual({ kind: 'navigate', screen: 'command' })
    expect(resolveShortcut(chord('L'))).toEqual({ kind: 'navigate', screen: 'command' })
  })
  it('Ctrl+J asks the shell to jump to the next needs-you task (case-insensitive)', () => {
    expect(resolveShortcut(chord('j'))).toEqual({ kind: 'jump-needs-you' })
    expect(resolveShortcut(chord('J'))).toEqual({ kind: 'jump-needs-you' })
  })
  it('Ctrl+Shift+F toggles Focus mode and Ctrl+Shift+W opens Workspaces', () => {
    expect(resolveShortcut(chord('f', { shift: true }))).toEqual({ kind: 'toggle-focus-mode' })
    expect(resolveShortcut(chord('w', { shift: true }))).toEqual({ kind: 'navigate', screen: 'workspaces' })
  })
  it('folds macOS Cmd into ctrl (caller passes ctrl=true for metaKey)', () => {
    expect(resolveShortcut({ key: '2', ctrl: true, shift: false, alt: false })).toEqual({ kind: 'navigate', screen: 'tasks' })
  })
})

describe('resolveShortcut — Back / forward (§12.7 Navigation)', () => {
  it('maps Alt+Left / Alt+Right to route Back / Forward (Windows & Linux binding)', () => {
    expect(resolveShortcut(chord('ArrowLeft', { ctrl: false, alt: true }))).toEqual({ kind: 'nav-back' })
    expect(resolveShortcut(chord('ArrowRight', { ctrl: false, alt: true }))).toEqual({ kind: 'nav-forward' })
  })
  it('maps Ctrl+[ / Ctrl+] to Back / Forward (macOS Cmd+[ / Cmd+] folded to ctrl)', () => {
    expect(resolveShortcut(chord('['))).toEqual({ kind: 'nav-back' })
    expect(resolveShortcut(chord(']'))).toEqual({ kind: 'nav-forward' })
  })
  it('does not fire the arrow Back/forward with an extra modifier held', () => {
    expect(resolveShortcut(chord('ArrowLeft', { alt: true }))).toBeNull()       // Ctrl+Alt+Left (ctrl defaults true)
    expect(resolveShortcut(chord('ArrowLeft', { ctrl: false, alt: true, shift: true }))).toBeNull()
    expect(resolveShortcut(chord('ArrowLeft', { ctrl: false }))).toBeNull()     // a bare arrow is list movement, not history
    expect(resolveShortcut(chord('ArrowRight', { ctrl: false }))).toBeNull()
  })
})

describe('resolveShortcut — falls through (null) when not an owned global shortcut', () => {
  it('needs Ctrl and never fires with Alt held', () => {
    expect(resolveShortcut(chord('1', { ctrl: false }))).toBeNull()
    expect(resolveShortcut(chord('i', { alt: true }))).toBeNull()
    expect(resolveShortcut(chord('1', { alt: true }))).toBeNull()
  })
  it('leaves Ctrl+K / Ctrl+B to the shell handlers (not remapped here)', () => {
    expect(resolveShortcut(chord('k'))).toBeNull()
    expect(resolveShortcut(chord('b'))).toBeNull()
  })
  it('does not fire Ctrl+J / Ctrl+L with Shift or Alt held (only the plain Ctrl chord is owned)', () => {
    expect(resolveShortcut(chord('j', { shift: true }))).toBeNull()
    expect(resolveShortcut(chord('l', { shift: true }))).toBeNull()
    expect(resolveShortcut(chord('j', { alt: true }))).toBeNull()
    expect(resolveShortcut(chord('l', { alt: true }))).toBeNull()
  })
  it('does not claim the workspace-switch chords Ctrl+Shift+1..8 (not owned)', () => {
    expect(resolveShortcut(chord('1', { shift: true }))).toBeNull()
    expect(resolveShortcut(chord('8', { shift: true }))).toBeNull()
  })
})
