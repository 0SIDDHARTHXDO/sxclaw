/**
 * ShortcutSheet — the keyboard shortcut reference (PRD §49.1 #7: "? opens the
 * shortcut sheet"; §61 #26 "shortcuts are shown"). Opened by ? (outside a text
 * field) or Ctrl/⌘+/ from any non-CODE section, and from the command menu.
 *
 * RULE B: every row is a shortcut that is GENUINELY wired in the shell —
 * Ctrl+K/N/B/J/,/1–3 and the "G then letter" go-to sequences are the
 * shell-global handlers in App.tsx, and Ctrl+L / Ctrl+F / Esc / Ctrl+. are the
 * ChatPane (Agent) handlers. Key caps are shown as literal machine strings
 * (matching the command menu's own <kbd> display), so no keycap is localized;
 * only the action label and group headings come from the locale.
 */

import { X } from 'lucide-react'
import { Fragment, useRef } from 'react'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import { useDialogFocus } from '../useDialogFocus'

type LocalizedText = Record<keyof typeof en, string>

interface Shortcut {
  readonly keys: readonly string[]
  readonly label: string
}
interface ShortcutGroup {
  readonly title: string
  readonly items: readonly Shortcut[]
}

export function ShortcutSheet({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const open = useShellStore((state) => state.shortcutSheetOpen)
  const setOpen = useShellStore((state) => state.setShortcutSheet)
  const ref = useRef<HTMLDivElement | null>(null)
  const close = (): void => setOpen(false)
  useDialogFocus(open, close, ref)

  if (!open) return null

  const groups: readonly ShortcutGroup[] = [
    {
      title: text.shortcutsGroupNav,
      items: [
        { keys: ['Ctrl+K'], label: text.shortcutCommandMenu },
        { keys: ['Ctrl+N'], label: text.cmdNewTask },
        // §49.2 "⌘1–4" section-switch mapped to the sections that exist.
        // Both the keys and this sheet are non-CODE, so the rows are truthful:
        // where you can read them, Ctrl+1–2 genuinely fire (App.tsx handler).
        { keys: ['Ctrl+1'], label: text.statusSectionAgent },
        { keys: ['Ctrl+2'], label: text.statusSectionCode },
        { keys: ['Ctrl+B'], label: text.shortcutToggleSidebar },
        { keys: ['Ctrl+J'], label: text.shortcutTogglePanel },
        { keys: ['Ctrl+,'], label: text.shortcutSettings }
      ]
    },
    {
      // G-sequences (PRD §647): "G then letter" jumps to a location. Every chord
      // is genuinely wired in App.tsx (the non-CODE G-sequence handler → real
      // setPrimarySection / setRightTab calls), so each row is truthful where it
      // is read — this sheet is itself non-CODE, exactly where the chords fire
      // (RULE B / §61 #26). The "G x" keycaps are literal machine strings, like
      // every other cap here. Reuses the palette's own "Go to" label (cmdCatGo)
      // and the section/tab labels — no new locale keys.
      title: text.cmdCatGo,
      items: [
        { keys: ['G T'], label: text.statusSectionAgent },
        { keys: ['G C'], label: text.statusSectionCode },
        { keys: ['G H'], label: text.home },
        { keys: ['G E'], label: text.memory },
        { keys: ['G S'], label: text.settings }
      ]
    },
    {
      title: text.shortcutsGroupChat,
      items: [
        { keys: ['Ctrl+L'], label: text.shortcutFocusComposer },
        { keys: ['Ctrl+F'], label: text.searchChats },
        { keys: ['Ctrl+Enter'], label: text.shortcutSendBrief },
        { keys: ['↑'], label: text.shortcutRecallBrief },
        { keys: ['Esc', 'Ctrl+.'], label: text.shortcutStopTask }
      ]
    },
    {
      title: text.shortcutsGroupHelp,
      // Both ? and Ctrl+/ genuinely open this sheet (App.tsx: bareHelp / modSlash),
      // so the sheet advertises BOTH keycaps — showing only ? left the wired Ctrl+/
      // alias undiscoverable (RULE B / §61 #26 "shortcuts are shown").
      items: [{ keys: ['?', 'Ctrl+/'], label: text.shortcutShortcuts }]
    }
  ]

  return (
    <div
      className="command-overlay"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <div
        ref={ref}
        className="shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-sheet-title"
        tabIndex={-1}
      >
        <div className="shortcut-sheet-header">
          <h2 id="shortcut-sheet-title">{text.shortcutsTitle}</h2>
          <button className="shortcut-sheet-close" aria-label={text.shortcutsClose} onClick={close}>
            <X size={16} />
          </button>
        </div>
        <div className="shortcut-sheet-body">
          {groups.map((group) => (
            <section className="shortcut-group" key={group.title}>
              <h3 className="shortcut-group-title">{group.title}</h3>
              {group.items.map((item) => (
                <div className="shortcut-row" key={item.label}>
                  <span className="shortcut-label">{item.label}</span>
                  <span className="shortcut-keys">
                    {item.keys.map((key, keyIndex) => (
                      <Fragment key={key}>
                        {keyIndex > 0 && <span className="shortcut-or">{text.shortcutKeyOr}</span>}
                        <kbd className="code-palette-kbd">{key}</kbd>
                      </Fragment>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
        <div className="shortcut-sheet-footer">{text.shortcutsHint}</div>
      </div>
    </div>
  )
}
