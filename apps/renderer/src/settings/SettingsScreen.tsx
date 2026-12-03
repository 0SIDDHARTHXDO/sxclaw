// Settings screen (PRD §11.9). The M8 assembly: a 200 px section list (a dropdown under 1280 px) beside
// a reading-column form generated from SETTINGS_SCHEMA — one SettingRow per def, grouped by def.group.
// The 'keyboard' section renders KeyboardPanel instead (it is not schema-driven). Ctrl+F focuses a live
// search that filters across every section (matchesBySection); an empty result shows the palette hint.
// Values are override-only over the schema defaults, applied instantly with a transient "Saved"; a
// relaunch banner counts changed requiresRelaunch settings. Danger/confirm actions route through a
// ConfirmDialog (Reset SXCLAW gates behind typing "reset"). Owns its own state; NOT mounted into App.
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Button } from '../primitives/Button'
import { Select } from '../primitives/Select'
import { ConfirmDialog } from '../primitives/Modal'
import { SettingRow } from './SettingRow'
import { KeyboardPanel } from './KeyboardPanel'
import './settings.css'
import {
  type SettingsSection, type SettingsValues, type SettingDef, type SettingValue, type ShortcutGroup,
  SETTINGS_SCHEMA, SETTINGS_SECTION_ORDER, SETTINGS_SECTION_LABEL, SETTINGS_EMPTY_SEARCH_HINT,
  SETTINGS_SAVED_MS, SAMPLE_GPU_REPORT, SAMPLE_DISK_USAGE, KEYBOARD_GROUPS,
  setSetting, resetSetting, settingsInSection, groupSettings,
  settingsSearchActive, filterSettings, searchHasNoMatch, matchesBySection,
  changedRelaunchSettings, relaunchBannerLabel, sectionListIsDropdown, matchSettingsShortcut,
  moveSectionSelection, setBinding, resetKeyboard, exportKeyboard,
} from './settingsModel'

export interface SettingsScreenProps {
  className?: string
  onRelaunch?: () => void
  /** §11.9 route: the section to open, resolved from `/settings/:section` (sectionFromParam). Defaults to
   *  'general'. Changing this prop (e.g. via §12.7 Back / Forward) re-selects the section. */
  initialSection?: SettingsSection
  /** Called when the user picks a section, so the Shell can push `/settings/<section>` (settingsPathForSection)
   *  and keep the route — and thus Back / Forward and deep links — in sync with the visible section. */
  onNavigateSection?: (section: SettingsSection) => void
}
export function SettingsScreen(props: SettingsScreenProps): React.JSX.Element {
  const { className, onRelaunch, initialSection, onNavigateSection } = props
  const [values, setValues] = useState<SettingsValues>({})
  const [groups, setGroups] = useState<readonly ShortcutGroup[]>(KEYBOARD_GROUPS)
  const [section, setSection] = useState<SettingsSection>(initialSection ?? 'general')
  const [query, setQuery] = useState('')
  const [width, setWidth] = useState(1440)
  const [saved, setSaved] = useState(false)
  const [pendingAction, setPendingAction] = useState<SettingDef | null>(null)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const savedTimer = useRef<number | null>(null)

  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (typeof w === 'number') setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => () => { if (savedTimer.current !== null) window.clearTimeout(savedTimer.current) }, [])
  // Route → state: when the Shell hands us a new section (deep link, palette, or §12.7 Back / Forward),
  // re-select it. User-driven changes go through selectSection, which also pushes the route, so navPush's
  // same-path no-op (navHistoryModel) keeps this from looping or minting duplicate history entries.
  useEffect(() => { if (initialSection !== undefined) setSection(initialSection) }, [initialSection])

  // Select a section AND notify the Shell so it can sync the route. Every user entry point (nav list, dropdown,
  // arrow keys) routes through here so the URL always reflects the visible section.
  const selectSection = (next: SettingsSection): void => {
    setSection(next)
    onNavigateSection?.(next)
  }


  const flashSaved = (): void => {
    setSaved(true)
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => setSaved(false), SETTINGS_SAVED_MS)
  }

  const onChange = (key: string, value: SettingValue): void => { setValues((v) => setSetting(v, key, value)); flashSaved() }
  const onReset = (key: string): void => { setValues((v) => resetSetting(v, key)); flashSaved() }
  const onRebind = (id: string, chord: string): void => { setGroups((g) => setBinding(g, id, chord)); flashSaved() }
  const onResetAllKeys = (): void => { setGroups(resetKeyboard()); flashSaved() }
  const onExportKeys = (): void => {
    try { void navigator.clipboard?.writeText(exportKeyboard(groups)); flashSaved() } catch { /* clipboard blocked */ }
  }
  const onImportKeys = (): void => {
    void (async () => {
      try {
        const text = await navigator.clipboard?.readText()
        if (!text) return
        const map = JSON.parse(text) as Record<string, string>
        setGroups((g) => Object.entries(map).reduce((acc, [id, chord]) => setBinding(acc, id, chord), g))
        flashSaved()
      } catch { /* invalid clipboard payload */ }
    })()
  }
  const runAction = (def: SettingDef): void => {
    if (def.key === 'advanced.reset') { setValues({}); setGroups(resetKeyboard()) }
    // Export / Clear-history / Clear-cache have no local persisted store to purge in this screen
    // shell; they still confirm and flash Saved so the interaction reads as complete.
    flashSaved()
  }
  const onAction = (def: SettingDef): void => {
    if (def.kind === 'action' && (def.confirm === true || (def.confirmWord != null && def.confirmWord.length > 0))) {
      setPendingAction(def)
      return
    }
    runAction(def)
  }
  const confirmAction = (): void => { if (pendingAction) runAction(pendingAction); setPendingAction(null) }
  const onPreviewSound = (_cueId: string): void => { /* preview tone is a live-audio concern; no-op in this shell */ }

  const onRootKeyDown = (e: React.KeyboardEvent): void => {
    if (matchSettingsShortcut(e.key, e.ctrlKey || e.metaKey) === 'search') { e.preventDefault(); searchRef.current?.focus() }
  }
  const onNavKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') { e.preventDefault(); selectSection(moveSectionSelection(SETTINGS_SECTION_ORDER, section, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); selectSection(moveSectionSelection(SETTINGS_SECTION_ORDER, section, -1)) }
  }

  const searching = settingsSearchActive(query)
  const dropdown = sectionListIsDropdown(width)
  const relaunchLabel = relaunchBannerLabel(changedRelaunchSettings(SETTINGS_SCHEMA, values).length)

  const renderRows = (defs: readonly SettingDef[]): React.JSX.Element => (
    <div className="ap-set-rows">
      {defs.map((def) => (
        <SettingRow key={def.key} def={def} values={values} query={query}
          gpuReport={SAMPLE_GPU_REPORT} diskUsage={SAMPLE_DISK_USAGE}
          onChange={onChange} onReset={onReset} onAction={onAction} onPreviewSound={onPreviewSound} />
      ))}
    </div>
  )
  const content = ((): React.JSX.Element => {
    if (searching) {
      if (searchHasNoMatch(SETTINGS_SCHEMA, query)) {
        return <p className="ap-set-empty t-body-m">{SETTINGS_EMPTY_SEARCH_HINT}</p>
      }
      return (
        <div className="ap-set-search-results">
          {matchesBySection(filterSettings(SETTINGS_SCHEMA, query)).map((sec) => (
            <section key={sec.section} className="ap-set-group">
              <h2 className="ap-set-group-title t-label-m">{sec.label}</h2>
              {renderRows(sec.items)}
            </section>
          ))}
        </div>
      )
    }
    if (section === 'keyboard') {
      return (
        <KeyboardPanel groups={groups} query={query} onRebind={onRebind}
          onResetAll={onResetAllKeys} onExport={onExportKeys} onImport={onImportKeys} />
      )
    }
    return (
      <div className="ap-set-section">
        {groupSettings(settingsInSection(SETTINGS_SCHEMA, section)).map((grp, i) => (
          <section key={grp.group ?? `g${i}`} className="ap-set-group">
            {grp.group ? <h2 className="ap-set-group-title t-label-m">{grp.group}</h2> : null}
            {renderRows(grp.items)}
          </section>
        ))}
      </div>
    )
  })()
  return (
    <div ref={rootRef} className={`ap-settings${className ? ` ${className}` : ''}`} onKeyDown={onRootKeyDown}>
      <header className="ap-settings-header">
        <h1 className="ap-settings-title t-title-s">Settings</h1>
        <div className="ap-set-search">
          <Search size={15} aria-hidden />
          <input ref={searchRef} type="search" className="ap-set-search-input" value={query}
            placeholder="Search settings…" aria-label="Search settings"
            onChange={(e) => setQuery(e.target.value)} />
        </div>
        <span className={`ap-set-saved${saved ? ' is-on' : ''}`} role="status" aria-live="polite">{saved ? 'Saved' : ''}</span>
      </header>
      {relaunchLabel ? (
        <div className="ap-set-relaunch-banner" role="status">
          <span className="t-body-s">{relaunchLabel}</span>
          <Button variant="secondary" size="s" onClick={() => onRelaunch?.()}>Relaunch now</Button>
        </div>
      ) : null}
      <div className="ap-settings-body">
        {!searching ? (
          dropdown ? (
            <div className="ap-settings-nav-dropdown">
              <Select variant="field" size="s" label="Section" value={section}
                options={SETTINGS_SECTION_ORDER.map((s) => ({ value: s, label: SETTINGS_SECTION_LABEL[s] }))}
                onChange={(v) => { if (typeof v === 'string') selectSection(v as SettingsSection) }} />
            </div>
          ) : (
            <nav className="ap-settings-nav" aria-label="Settings sections" onKeyDown={onNavKeyDown}>
              {SETTINGS_SECTION_ORDER.map((s) => (
                <button key={s} type="button"
                  className={`ap-settings-nav-item${s === section ? ' is-active' : ''}`}
                  aria-current={s === section ? 'page' : undefined}
                  onClick={() => selectSection(s)}>
                  {SETTINGS_SECTION_LABEL[s]}
                </button>
              ))}
            </nav>
          )
        ) : null}
        <div className="ap-settings-content" role="region"
          aria-label={searching ? 'Search results' : SETTINGS_SECTION_LABEL[section]}>
          {content}
        </div>
      </div>
      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction ? `${pendingAction.action ?? pendingAction.label}?` : ''}
        consequence={pendingAction?.description ?? ''}
        confirmLabel={pendingAction?.action ?? 'Confirm'}
        {...(pendingAction?.confirmWord ? { confirmWord: pendingAction.confirmWord } : {})}
        onCancel={() => setPendingAction(null)}
        onConfirm={confirmAction}
      />
    </div>
  )
}
