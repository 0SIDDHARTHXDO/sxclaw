// §12.7 global shortcut resolver (PRD 12.7). Pure + DOM-free so it stays node-testable: it takes a normalized
// key descriptor (key + modifier booleans, with the caller folding macOS Cmd→ctrl) and returns the Shell
// action to run, or null when no global shortcut matches (the event then falls through to inputs/the browser).
// It ONLY emits actions the additive shell can HONESTLY perform — navigation to a real screen (Ctrl+L → the
// Command Center that hosts the Composer), the focus-mode toggle the shell owns, Ctrl+J's jump to the next
// needs-you task (Shell resolves it against the ledger), and Back / Forward through the shell's own route
// history (Alt+Left / Alt+Right; macOS Cmd+[ / Cmd+] folded to ctrl) — never a faked run-control / zoom action.
// Ctrl+K (palette), Ctrl+B (rail) and Ctrl+Alt+I (inspector) are owned by Shell's own handlers and
// are deliberately NOT returned here (they resolve to null, so they can't double-fire).
import type { ScreenId } from './routerModel'

/** A normalized key event. `ctrl` is already Ctrl (Win/Linux) OR Cmd (macOS) — the caller folds metaKey in. */
export interface KeyChord {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
}

/** A resolved global-shortcut outcome the Shell can execute directly. */
export type ShortcutIntent =
  | { kind: 'navigate'; screen: ScreenId }
  | { kind: 'toggle-focus-mode' }
  /** Ctrl+J (§12.7 nav.needsYou): the Shell resolves the actual target task from the ledger and navigates to
   *  its detail — or does nothing when nothing needs the user. Ledger-agnostic here so this stays pure. */
  | { kind: 'jump-needs-you' }
  /** Alt+Left / Alt+Right (macOS Cmd+[ / Cmd+], §12.7 Navigation): step the Shell's own route history back /
   *  forward. The Shell owns the NavHistory (navHistoryModel), so these are genuinely performable. */
  | { kind: 'nav-back' }
  | { kind: 'nav-forward' }

/** Ctrl+1..9 → the nine Rail destinations in Rail order (§12.7 map / §4.5 Rail table). */
const DIGIT_SCREEN: Record<string, ScreenId> = {
  '1': 'command', '2': 'tasks', '3': 'computer', '4': 'files', '5': 'context',
  '6': 'automations', '7': 'skills', '8': 'agents', '9': 'models',
}

/**
 * Resolve a normalized chord into the Shell action to run, or null to let it fall through. Only the §12.7
 * shortcuts whose target the additive shell genuinely owns are mapped: Ctrl+1–9 (screens), Ctrl+, (Settings),
 * Ctrl+N (new task → Command Center / Composer), Ctrl+L (Focus the Composer → Command Center), Ctrl+J (jump
 * to the next needs-you task), Ctrl+Shift+F (Focus mode), Ctrl+Shift+W (Workspaces), and Back / Forward
 * (Alt+Left / Alt+Right, macOS Cmd+[ / Cmd+]).
 */
export function resolveShortcut(chord: KeyChord): ShortcutIntent | null {
  const { key, ctrl, shift, alt } = chord
  // Back / forward on Windows & Linux is Alt+Left / Alt+Right — the ONLY chord the resolver honours with Alt
  // held; every other Alt combination (Ctrl+Alt+…, Alt+letter) still falls through to null below.
  if (alt && !ctrl && !shift) {
    if (key === 'ArrowLeft') return { kind: 'nav-back' }
    if (key === 'ArrowRight') return { kind: 'nav-forward' }
    return null
  }
  if (!ctrl || alt) return null
  if (!shift) {
    // macOS Back / forward (Cmd+[ / Cmd+]) arrives here folded to ctrl; harmless as a secondary on Win/Linux.
    if (key === '[') return { kind: 'nav-back' }
    if (key === ']') return { kind: 'nav-forward' }
    const screen = DIGIT_SCREEN[key]
    if (screen !== undefined) return { kind: 'navigate', screen }
    if (key === ',') return { kind: 'navigate', screen: 'settings' }
    if (key.toLowerCase() === 'n') return { kind: 'navigate', screen: 'command' }
    if (key.toLowerCase() === 'l') return { kind: 'navigate', screen: 'command' }
    if (key.toLowerCase() === 'j') return { kind: 'jump-needs-you' }
    return null
  }
  if (key.toLowerCase() === 'f') return { kind: 'toggle-focus-mode' }
  if (key.toLowerCase() === 'w') return { kind: 'navigate', screen: 'workspaces' }
  return null
}
