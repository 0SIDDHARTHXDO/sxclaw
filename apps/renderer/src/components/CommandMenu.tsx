/**
 * CommandMenu — the GLOBAL command menu (⌘K / Ctrl+K), the app's "Command Line"
 * (PRD §P5). It is the shell counterpart to the CODE palette: every row is a
 * REAL action wired to a live store (section nav, view toggles, panel tabs), so
 * nothing here is a dead entry (RULE B). It mounts only OUTSIDE the CODE section
 * — inside CODE, ⌘K belongs to the editor and Ctrl+Shift+P opens the
 * file-scoped palette instead.
 *
 * Keyboard-first: type to fuzzy-filter, ↑/↓ to move, Enter to run, Esc to
 * dismiss — a real ARIA combobox over a listbox. The fuzzy matcher and result
 * ranking are reused verbatim from code/command-registry (no second matcher).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettings } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useShellStore, type RightTab } from '../store'
import { useCommandMenu } from './command-menu-store'
import { filterCommands, type CodeCommand, type CommandMatch } from '../code/command-registry'

type LocalizedText = Record<keyof typeof en, string>

// Panel tabs offered by the menu, in the RightPanel's own order. Typed as
// RightTab so a renamed/removed tab fails the build rather than drifting; each
// id already carries a locale label (RightPanel renders text[id]).
const PANEL_TABS: readonly RightTab[] = [
  'home', 'runs', 'profile', 'tutorial', 'memory', 'code', 'debug',
  'adapters', 'channels', 'schedules', 'skills', 'settings'
]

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
export function CommandMenu({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const open = useCommandMenu((state) => state.open)
  const closeMenu = useCommandMenu((state) => state.closeMenu)
  const theme = useShellStore((state) => state.theme)
  const language = useShellStore((state) => state.language)
  const navigatorCollapsed = useShellStore((state) => state.navigatorCollapsed)
  const rightPanelCollapsed = useShellStore((state) => state.rightPanelCollapsed)

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  // The two wired system preferences the menu can toggle (§397). Fetched when the
  // menu opens so the row labels reflect the CURRENT state, kept between opens so
  // the rows never flicker away. null until the first fetch resolves.
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null)
  // The heartbeat autopilot toggle, another genuinely-wired switch (it lives in
  // the Settings panel) — same open-fetch + null-until-loaded contract (§397).
  const [heartbeatOn, setHeartbeatOn] = useState<boolean | null>(null)
  // Whether a real auth session is active — fetched on open (null until known),
  // gates the "Sign out" row so the palette never offers signing out of a session
  // that doesn't exist (§397 superset law; same open-fetch contract as above).
  const [authSignedIn, setAuthSignedIn] = useState<boolean | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  const commands = useMemo<readonly CodeCommand[]>(() => {
    const shell = useShellStore.getState
    const go = text.cmdCatGo
    const view = text.cmdCatView
    const panel = text.cmdCatPanel
    // Opening a panel tab is only "real" if the panel is actually visible, so
    // expand it first when collapsed — the command never lands on nothing.
    const openTab = async (tab: RightTab): Promise<void> => {
      if (tab === 'code' || tab === 'debug') {
        shell().setPrimarySection('code')
        if (tab === 'debug') {
          const { useCodeStore } = await import('../code/code-store')
          useCodeStore.getState().setSidebarTab('debug')
        }
        return
      }
      shell().openPanel(tab)
    }
    const list: CodeCommand[] = [
      { id: 'go.agent', title: text.cmdGoAgent, category: go, keybinding: 'Ctrl+1', run: () => shell().setPrimarySection('agent') },
      { id: 'go.operator', title: text.statusSectionOperator, category: go, run: () => shell().setPrimarySection('operator') },
      { id: 'go.code', title: text.cmdGoCode, category: go, keybinding: 'Ctrl+2', run: () => shell().setPrimarySection('code') },
      { id: 'task.new', title: text.cmdNewTask, category: text.cmdCatTask, keybinding: 'Ctrl+N', run: () => {
        shell().setPrimarySection('agent')
        window.dispatchEvent(new Event('openassist:new-chat'))
      } },
      // "New scheduled task" — the Schedules panel's own visible "Add task" button
      // (SchedulesPanel schedule-add) is an action, so §397's superset law requires
      // the Command Line to reach it too. It opens the Schedules tab (expanding the
      // panel first, like every panel row) and raises the transient compose intent
      // the panel reads on mount to open the SAME create dialog that button opens —
      // a real wired action, not a palette-only stub (RULE B).
      { id: 'task.schedule', title: text.cmdNewSchedule, category: text.cmdCatTask, run: () => {
        openTab('schedules')
        shell().setScheduleComposeIntent(true)
      } },
      // "Install skill" — the Skills panel's visible install button (icon-square +
      // "Browse marketplace") opens the install dialog, so §397 requires the Command
      // Line to reach it. Opens the Skills tab (expanding the panel if collapsed) and
      // raises the transient intent SkillsPanel opens its SAME install dialog from on
      // mount (RULE B). Title/category reuse the panel's own labels (no new keys); the
      // "Skills" chip scopes the row.
      { id: 'skill.install', title: text.skillInstallTitle, category: text.skills, run: () => {
        openTab('skills')
        shell().setSkillInstallIntent(true)
      } },
      { id: 'view.theme', title: theme === 'dark' ? text.cmdThemeToLight : text.cmdThemeToDark, category: view, run: () => shell().toggleTheme() },
      { id: 'view.language', title: language === 'en' ? text.cmdLangToHindi : text.cmdLangToEnglish, category: view, run: () => shell().toggleLanguage() },
      { id: 'view.navigator', title: navigatorCollapsed ? text.cmdShowNavigator : text.cmdHideNavigator, category: view, keybinding: 'Ctrl+B', run: () => shell().toggleNavigator() },
      { id: 'view.panel', title: rightPanelCollapsed ? text.cmdShowPanel : text.cmdHidePanel, category: view, keybinding: 'Ctrl+J', run: () => shell().toggleRightPanel() },
      { id: 'help.shortcuts', title: text.shortcutsTitle, category: text.shortcutsGroupHelp, keybinding: '?', run: () => shell().setShortcutSheet(true) },
      // Send feedback is a visible IconRail action, so §397's superset law
      // ("nothing visible is missing from it") requires it here too. It runs the
      // SAME wired call IconRail uses (openExternal → GitHub issues), so this row
      // is real, not a palette-only stub (RULE B). The URL is a machine literal
      // (§20 law 9) mirrored from IconRail's account menu.
      { id: 'help.feedback', title: text.railSendFeedback, category: text.shortcutsGroupHelp, run: () => { void window.desktopApi.app.openExternal('https://github.com/openassist/openassist/issues') } }
    ]
    for (const tab of PANEL_TABS) {
      // The Settings tab has a real global shortcut (Ctrl+,), so surface it here —
      // the palette is the one place the app advertises its keybindings (§61 #26).
      list.push({ id: `panel.${tab}`, title: text[tab], category: panel, run: () => openTab(tab), ...(tab === 'settings' ? { keybinding: 'Ctrl+,' } : {}) })
    }
    // Two real, wired system preferences (§397 superset law: "nothing visible is
    // missing from it"). Both are toggles the user can already flip in Settings and
    // the account popover, so the Command Line must reach them too. Each runs the
    // SAME updateSettings call those surfaces use and fires the shared
    // 'openassist:settings-changed' event so the rest of the app resyncs (RULE B) —
    // no palette-only stub. Labels describe the RESULTING action and are read live
    // from the fetched settings (like the theme/language rows), so a row never lies
    // about what it will do. keepOpen holds the palette up so the label flips in
    // place as the confirmation — these prefs have no other visible effect. Hidden
    // until settings load so the label is never wrong.
    const system = text.cmdCatSystem
    if (appSettings !== null) {
      const current = appSettings
      const applySettings = (patch: Partial<AppSettings>): void => {
        void window.desktopApi.app.updateSettings(patch).then((result) => {
          if (result.ok) {
            setAppSettings(result.data)
            window.dispatchEvent(new Event('openassist:settings-changed'))
          }
        })
      }
      list.push(
        { id: 'system.launch-at-login', title: current.launchAtLogin ? text.cmdLaunchAtLoginOff : text.cmdLaunchAtLoginOn, category: system, keepOpen: true, run: () => applySettings({ launchAtLogin: !current.launchAtLogin }) },
        { id: 'system.prevent-sleep', title: current.preventSleep ? text.cmdPreventSleepOff : text.cmdPreventSleepOn, category: system, keepOpen: true, run: () => applySettings({ preventSleep: !current.preventSleep }) }
      )
    }
    // Heartbeat autopilot — the same wired toggle the Settings panel shows. The
    // backend emits 'heartbeat_changed' on setEnabled, which the Settings panel
    // already listens to, so flipping it here keeps that view in sync with no
    // manual event. Enabling it only schedules the periodic HEARTBEAT.md check;
    // any risky action it later proposes STILL routes through approval (RULE B),
    // so surfacing the switch lowers no safety gate. keepOpen for the same
    // in-place label-flip confirmation as the prefs above.
    if (heartbeatOn !== null) {
      const enabled = heartbeatOn
      list.push({ id: 'system.heartbeat', title: enabled ? text.cmdHeartbeatOff : text.cmdHeartbeatOn, category: system, keepOpen: true, run: () => {
        void window.desktopApi.heartbeat.setEnabled(!enabled).then((result) => { if (result.ok) setHeartbeatOn(result.data.enabled) })
      } })
    }
    // "Sign out" — the account popover's real wired sign-out (IconRail), the last
    // always-visible chrome action still missing from the Command Line (§397
    // superset law). Sign-IN stays out: it needs the OAuth connecting flow and is
    // really a pre-app gate affordance, not an in-app command. Shown ONLY when a
    // session is genuinely active (truthful state, fetched on open), and runs the
    // SAME window.desktopApi.auth.signOut() the popover button uses — the main
    // process emits an auth event that flips both this shell (useAuth → AuthGate,
    // back to the sign-in gate) and IconRail to signed-out, so this is a real
    // wired action, not a palette-only stub (RULE B). Reuses text.profile
    // (category) + text.profSignOut (title): zero new locale keys.
    if (authSignedIn === true) {
      list.push({ id: 'account.sign-out', title: text.profSignOut, category: text.profile, run: () => { void window.desktopApi.auth.signOut() } })
    }
    return list
  }, [text, theme, language, navigatorCollapsed, rightPanelCollapsed, appSettings, heartbeatOn, authSignedIn])

  const commandResults = useMemo(() => filterCommands(commands, query), [commands, query])
  // The Command Line's signature fallback (PRD §397/§2214/§2958): anything typed
  // can become work. Whenever the query is non-empty we append a real
  // "Start task: {query}" row — it fills the Agent composer with the query via
  // the same insertPrompt path the tutorial/task cards use (the user still
  // presses send; §62 "show the plan before the power"). When nothing else
  // matches, this row IS the result, so the palette never dead-ends on an empty
  // list. The {query} portion is literal user text and is never localized.
  const results = useMemo<readonly CommandMatch[]>(() => {
    const trimmed = query.trim()
    if (trimmed.length === 0) return commandResults
    const startTask: CommandMatch = {
      command: {
        id: 'task.start-query',
        title: `${text.cmdStartTask}: ${trimmed}`,
        category: text.cmdCatTask,
        run: () => useShellStore.getState().insertPrompt({ text: trimmed, origin: { kind: 'manual' } })
      },
      score: 0,
      positions: []
    }
    return [...commandResults, startTask]
  }, [commandResults, query, text])
  // Reset the query + selection whenever the menu opens, and focus the input.
  useEffect(() => {
    if (!open) return
    // Remember who held focus so it can be handed back when the menu closes — a
    // keyboard user returns to where they were, not to the top of the document.
    const restoreTo = document.activeElement as HTMLElement | null
    setQuery('')
    setActiveIndex(0)
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      window.cancelAnimationFrame(id)
      restoreTo?.focus?.()
    }
  }, [open])

  // Refresh the system-preference snapshot each time the menu opens so the toggle
  // rows show the live state — mirrors how IconRail reloads settings on open. The
  // value is kept between opens, so the rows stay put instead of flickering.
  useEffect(() => {
    if (!open) return
    void window.desktopApi.app.getSettings().then((result) => { if (result.ok) setAppSettings(result.data) })
    void window.desktopApi.heartbeat.get().then((result) => { if (result.ok) setHeartbeatOn(result.data.enabled) })
    void window.desktopApi.auth.getStatus().then((result) => { if (result.ok) setAuthSignedIn(result.data.state === 'signed-in') })
  }, [open])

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
    // A keepOpen toggle leaves the palette up so its label can flip in place as
    // the confirmation (§62 law 6) — everything else dismisses on run as before.
    if (match.command.keepOpen === true) {
      match.command.run()
      return
    }
    closeMenu()
    match.command.run()
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    // Handled keys stay inside the menu: stopPropagation keeps Esc from also
    // reaching shell/ChatPane window listeners (e.g. Esc-stops-a-running-chat).
    if (event.key === 'ArrowDown') {
      event.preventDefault(); event.stopPropagation()
      setActiveIndex((index) => (results.length === 0 ? 0 : (index + 1) % results.length))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation()
      setActiveIndex((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length))
    } else if (event.key === 'Enter') {
      event.preventDefault(); event.stopPropagation()
      // ⌘↩ / Ctrl+↩ is the Command Line's "promote to Task" chord (PRD §786/§2231):
      // whatever is typed becomes work, regardless of which row is highlighted, via
      // the SAME insertPrompt path the "Start task: {query}" row uses (RULE B). Plain
      // ↩ runs the selected row. With an empty query there is nothing to promote, so
      // the chord falls back to running the selection (keeps the muscle memory safe).
      const trimmed = query.trim()
      if ((event.metaKey || event.ctrlKey) && trimmed.length > 0) {
        closeMenu()
        useShellStore.getState().insertPrompt({ text: trimmed, origin: { kind: 'manual' } })
      } else {
        runAt(activeIndex)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      closeMenu()
    } else if (event.key === 'Tab') {
      // The input is this dialog's only focusable control (options are driven by
      // aria-activedescendant, not the tab order), so keep Tab/Shift+Tab from
      // leaking focus out to the page behind an aria-modal dialog.
      event.preventDefault()
    }
  }

  const activeMatch = results[activeIndex]
  const activeOptionId = activeMatch !== undefined ? `shell-cmd-${activeMatch.command.id}` : undefined
  return (
    <div
      className="command-overlay"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) closeMenu() }}
    >
      <div className="code-palette" role="dialog" aria-modal="true" aria-label={text.cmdMenuTitle}>
        <input
          ref={inputRef}
          className="code-palette-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="shell-cmd-list"
          aria-autocomplete="list"
          placeholder={text.cmdMenuPlaceholder}
          aria-label={text.cmdMenuPlaceholder}
          value={query}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          {...(activeOptionId === undefined ? {} : { 'aria-activedescendant': activeOptionId })}
        />
        <ul className="code-palette-list" id="shell-cmd-list" role="listbox" ref={listRef} aria-label={text.cmdMenuTitle}>
          {results.length === 0 ? (
            <li className="code-palette-empty" role="status">{text.cmdMenuEmpty}</li>
          ) : (
            results.map((match, index) => (
              <li
                key={match.command.id}
                id={`shell-cmd-${match.command.id}`}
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
        <div className="code-palette-footer">{text.cmdMenuHint}</div>
      </div>
    </div>
  )
}
