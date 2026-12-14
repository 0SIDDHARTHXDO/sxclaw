/**
 * CodeCommandPalette — the CODE command palette (FR-CODE-062…065).
 *
 * Ctrl+Shift+P opens it. Every row is a REAL action wired to a live store, so
 * running "View: Show Search" or "File: Save" does exactly what its shortcut
 * or menu entry does. Commands that need an open folder are omitted when none
 * is open, so the palette never offers a dead action. It is keyboard-first:
 * type to fuzzy-filter, ↑/↓ to move, Enter to run, Esc to dismiss — a real
 * ARIA combobox over a listbox.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useDebugStore } from './debug-store'
import { focusedEditorPath } from './run-editor-file'
import { useCodeSettings } from './code-settings-store'
import { usePatchStore } from './patch-store'
import { useCommandPalette } from './command-palette-store'
import { buildCodeCommands, filterCommands, type CodeCommand, type CommandContext } from './command-registry'
import { useExtensionsStore } from './extensions-store'
import { paletteExtensionCommands, whenContext } from './extension-ui'
import { supportsVsCodeExtensions } from './workspace-profile'

type LocalizedText = Record<keyof typeof en, string>

/** Bolds the fuzzy-matched characters of one label span given match positions. */
function Highlighted({ text, offset, positions }: {
  readonly text: string
  readonly offset: number
  readonly positions: readonly number[]
}): React.JSX.Element {
  const hits = new Set(positions)
  return (
    <>
      {[...text].map((char, index) => (
        hits.has(index + offset)
          ? <mark key={index} className="code-palette-hit">{char}</mark>
          : <span key={index}>{char}</span>
      ))}
    </>
  )
}

export function CodeCommandPalette({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const open = useCommandPalette((state) => state.open)
  const closePalette = useCommandPalette((state) => state.closePalette)
  const hasWorkspace = useCodeStore((state) => state.workspace !== null)
  const hasActiveTab = useCodeStore((state) => state.activeTab !== null)
  const workspace = useCodeStore((state) => state.workspace)
  const activeTab = useCodeStore(focusedEditorPath)
  const extensionsState = useExtensionsStore((state) => state.state)
  const profile = useCodeStore((state) => state.profile)

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  const commands = useMemo(() => {
    const ctx: CommandContext = {
      hasWorkspace,
      hasActiveTab,
      showExplorer: () => useCodeStore.getState().setSidebarTab('explorer'),
      showSearch: () => useCodeStore.getState().setSidebarTab('search'),
      showSourceControl: () => useCodeStore.getState().setSidebarTab('git'),
      showDebug: () => useCodeStore.getState().setSidebarTab('debug'),
      toggleSidebar: () => useCodeStore.getState().toggleSidebar(),
      toggleBottom: () => useCodeStore.getState().toggleBottom(),
      toggleAIDock: () => useCodeStore.getState().toggleAIDock(),
      showTerminal: () => useCodeStore.getState().setBottomTab('terminal'),
      showProblems: () => useCodeStore.getState().setBottomTab('problems'),
      showTasks: () => useCodeStore.getState().setBottomTab('tasks'),
      openFolder: () => { void useCodeStore.getState().openFolder() },
      closeFolder: () => { void useCodeStore.getState().closeFolder() },
      saveActiveFile: () => useCodeStore.getState().requestSaveActive(),
      closeActiveTab: () => useCodeStore.getState().requestCloseActive(),
      openSettings: () => useCodeSettings.getState().openPanel(),
      reviewChanges: () => { void usePatchStore.getState().openPanel() },
      // The palette has no cursor, so continue/step/stop act on the store's
      // primary session and F5-start launches the active tab's file.
      startOrContinueDebug: () => { void useDebugStore.getState().startOrContinue(focusedEditorPath(useCodeStore.getState())) },
      stopDebug: () => { void useDebugStore.getState().stopActive() },
      stepOver: () => { void useDebugStore.getState().step('step-over') },
      stepInto: () => { void useDebugStore.getState().step('step-in') },
      stepOut: () => { void useDebugStore.getState().step('step-out') },
      toggleBreakpoint: () => useCodeStore.getState().requestToggleBreakpoint(),
      clearBreakpoints: () => useDebugStore.getState().clearAllBreakpoints()
    }
    const builtins = buildCodeCommands(text, ctx)
    if (!hasWorkspace || !supportsVsCodeExtensions(profile)) return builtins
    return [...builtins, {
      id: 'extensions.installLocal',
      category: text.codeExtensions,
      title: text.codeExtensionsInstallVsix,
      run: () => {
        useCodeStore.getState().setSidebarTab('extensions')
        void useExtensionsStore.getState().installVsix()
      }
    }]
  }, [text, hasWorkspace, hasActiveTab, profile])

  // Contributed commands are discoverable here even before their host runs; choosing one
  // activates the extension (after its permissions are approved) and executes for real.
  const contributed = useMemo<readonly CodeCommand[]>(() => {
    if (!supportsVsCodeExtensions(profile)) return []
    const context = whenContext({
      workspaceFolderCount: workspace === null ? 0 : 1,
      workspaceName: workspace?.name ?? null,
      resourceExtname: activeTab === null ? null : `.${activeTab.split('.').pop() ?? ''}`
    })
    return paletteExtensionCommands(extensionsState, context).map((entry) => ({
      id: `extension.${entry.extension.id}.${entry.command.id}`,
      title: entry.command.title,
      category: entry.category,
      ...(entry.keybinding === null ? {} : { keybinding: entry.keybinding }),
      run: () => {
        void useExtensionsStore.getState().runContributed(
          entry.extension.id,
          entry.command.id,
          [],
          `onCommand:${entry.command.id}`
        )
      }
    }))
  }, [extensionsState, workspace, activeTab, profile])

  const allCommands = useMemo(() => [...commands, ...contributed], [commands, contributed])
  const results = useMemo(() => filterCommands(allCommands, query), [allCommands, query])

  // Reset the query + selection whenever the palette opens, focus the input,
  // and — since this is a modal — restore focus to the element that was focused
  // before it opened (usually the editor) when it closes.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      window.cancelAnimationFrame(id)
      previouslyFocused?.focus()
    }
  }, [open])

  // Escape is a modal-level dismissal, not an input-only shortcut. A focus race
  // (the palette open + RAF focus) must not leave the dialog stuck open.
  useEffect(() => {
    if (!open) return
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closePalette()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [closePalette, open])

  // Keep the selection in range as the filtered list shrinks or grows.
  useEffect(() => {
    setActiveIndex((index) => (results.length === 0 ? 0 : Math.min(index, results.length - 1)))
  }, [results])

  // Scroll the active option into view as the selection moves.
  useEffect(() => {
    if (!open) return
    const element = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    element?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  if (!open) return null

  const runAt = (index: number): void => {
    const match = results[index]
    if (match === undefined) return
    closePalette()
    match.command.run()
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (results.length === 0 ? 0 : (index + 1) % results.length))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      runAt(activeIndex)
    } else if (event.key === 'Tab') {
      // Modal: the input is the only tabbable control (the list is navigated
      // with arrows), so keep focus here rather than let Tab fall through to
      // the shell behind the palette.
      event.preventDefault()
    }
  }

  const activeMatch = results[activeIndex]
  const activeOptionId = activeMatch !== undefined ? `code-cmd-${activeMatch.command.id}` : undefined

  return (
    <div
      className="code-palette-overlay"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) closePalette() }}
    >
      <div className="code-palette" role="dialog" aria-modal="true" aria-label={text.codePaletteTitle}>
        <input
          ref={inputRef}
          className="code-palette-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="code-palette-list"
          aria-autocomplete="list"
          placeholder={text.codePalettePlaceholder}
          aria-label={text.codePalettePlaceholder}
          value={query}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          {...(activeOptionId === undefined ? {} : { 'aria-activedescendant': activeOptionId })}
        />
        <ul className="code-palette-list" id="code-palette-list" role="listbox" ref={listRef} aria-label={text.codePaletteTitle}>
          {results.length === 0 ? (
            <li className="code-palette-empty" role="status">{text.codePaletteEmpty}</li>
          ) : (
            results.map((match, index) => (
              <li
                key={match.command.id}
                id={`code-cmd-${match.command.id}`}
                className="code-palette-option"
                role="option"
                aria-selected={index === activeIndex}
                data-active={index === activeIndex}
                onMouseMove={() => setActiveIndex(index)}
                onMouseDown={(event) => { event.preventDefault() }}
                onClick={() => runAt(index)}
              >
                <span className="code-palette-cat">
                  <Highlighted text={match.command.category} offset={0} positions={match.positions} />
                </span>
                <span className="code-palette-title">
                  <Highlighted text={match.command.title} offset={match.command.category.length + 1} positions={match.positions} />
                </span>
                {match.command.keybinding !== undefined && (
                  <kbd className="code-palette-kbd">{match.command.keybinding}</kbd>
                )}
              </li>
            ))
          )}
        </ul>
        <div className="code-palette-footer">{text.codePaletteHint}</div>
      </div>
    </div>
  )
}


